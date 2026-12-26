/**
 * github.ts — Analyze a public GitHub repo from its URL, without git.
 *
 * Flow: validate the URL → resolve the ref (explicit /tree/<ref>, else the
 * repo's default branch via the GitHub API, else "main" then "master") →
 * download the public tarball from codeload.github.com → extract it into
 * a fresh mkdtemp dir with strict safety checks → analyze() → return the
 * Report with `repo` set to the canonical GitHub URL.
 *
 * The temp dir is ALWAYS removed (try/finally), on success and on failure.
 * No auth is used anywhere: public repos only. Nothing secret is logged
 * or returned.
 *
 * Limits (see GITHUB_LIMITS): max tarball 50 MB, max 5,000 extracted
 * files, max 200 MB extracted bytes, 20 s tarball fetch timeout. The
 * limits are overridable through AnalyzeGithubOptions for tests.
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { analyze } from './analyze.js';
import { buildPatch } from './patch.js';
import type { PatchResult } from './patch.js';
import type { Report } from './types.js';

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

export const GITHUB_LIMITS = {
  /** Largest tarball we will download (compressed bytes). */
  maxTarballBytes: 50 * 1024 * 1024,
  /** Largest decompressed tar stream we will hold in memory. */
  maxDecompressedBytes: 300 * 1024 * 1024,
  /** Largest total of regular-file bytes extracted. */
  maxExtractedBytes: 200 * 1024 * 1024,
  /** Largest number of file entries (regular files + links) extracted. */
  maxExtractedFiles: 5_000,
  /** Largest total number of tar entries (files + dirs + headers). */
  maxTarEntries: 20_000,
  /** Timeout for the tarball download. */
  fetchTimeoutMs: 20_000,
  /** Timeout for the (optional) GitHub API default-branch lookup. */
  defaultBranchTimeoutMs: 5_000,
} as const;

export type GithubLimits = { [K in keyof typeof GITHUB_LIMITS]: number };

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** An error that maps directly onto an HTTP status for the API handlers. */
export class GithubRepoError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GithubRepoError';
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// URL validation
// ---------------------------------------------------------------------------

const SEGMENT_RE = /^[A-Za-z0-9_.-]+$/;

export interface ParsedGithubUrl {
  owner: string;
  repo: string;
  /** Ref from /tree/<ref>, if the URL carried one. */
  ref?: string;
}

type ParseResult = ParsedGithubUrl | { error: string; status: number };

function bad(message: string): { error: string; status: number } {
  return { error: message, status: 400 };
}

/**
 * Strictly validate a GitHub repo URL.
 *
 * Accepts only `https://github.com/<owner>/<repo>`, with an optional
 * `/tree/<ref>` suffix (ref may contain slashes, e.g. `feature/foo`) and
 * an optional `.git` suffix / trailing slash. Rejects http, any other
 * host, credentials in the URL, extra path segments, and `..` segments.
 * Query strings and fragments are ignored.
 */
export function parseGithubRepoUrl(input: unknown): ParseResult {
  if (typeof input !== 'string' || !input.trim()) {
    return bad('Missing required field: repoUrl (expected https://github.com/<owner>/<repo>)');
  }
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return bad('repoUrl must be a valid URL: https://github.com/<owner>/<repo>');
  }
  if (url.protocol !== 'https:') {
    return bad('Only https:// GitHub URLs are supported');
  }
  if (url.hostname !== 'github.com') {
    return bad('Only github.com URLs are supported');
  }
  if (url.username || url.password) {
    return bad('URLs with embedded credentials are not supported');
  }
  let pathname = url.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('.git')) pathname = pathname.slice(0, -'.git'.length);
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    return bad('Expected https://github.com/<owner>/<repo> (optionally /tree/<ref>)');
  }
  const [owner, repo, ...rest] = segments as [string, string, ...string[]];
  for (const seg of [owner, repo]) {
    if (!SEGMENT_RE.test(seg) || seg === '.' || seg === '..') {
      return bad(`Invalid owner/repo segment: "${seg}"`);
    }
  }
  if (rest.length === 0) {
    return { owner, repo };
  }
  if (rest[0] !== 'tree' || rest.length < 2) {
    return bad(
      'Unsupported GitHub URL shape: expected https://github.com/<owner>/<repo> ' +
        'or https://github.com/<owner>/<repo>/tree/<ref>',
    );
  }
  const refSegments = rest.slice(1);
  for (const seg of refSegments) {
    if (!SEGMENT_RE.test(seg) || seg === '.' || seg === '..') {
      return bad(`Invalid ref segment in URL: "${seg}"`);
    }
  }
  return { owner, repo, ref: refSegments.join('/') };
}

/** Canonical display URL for a repo (and ref, when known). */
export function canonicalGithubUrl(owner: string, repo: string, ref?: string): string {
  return `https://github.com/${owner}/${repo}${ref ? `/tree/${ref}` : ''}`;
}

// ---------------------------------------------------------------------------
// Default-branch resolution (unauthenticated GitHub API; best effort)
// ---------------------------------------------------------------------------

async function resolveDefaultBranch(
  owner: string,
  repo: string,
  fetchImpl: typeof fetch,
  limits: GithubLimits,
): Promise<string | null> {
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'repo-exorcist',
      },
      signal: AbortSignal.timeout(limits.defaultBranchTimeoutMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { default_branch?: unknown };
    return typeof data.default_branch === 'string' && data.default_branch
      ? data.default_branch
      : null;
  } catch {
    // Any failure (rate limit, timeout, network) → fall back to main/master.
    return null;
  }
}

// ---------------------------------------------------------------------------
// Tarball download
// ---------------------------------------------------------------------------

async function downloadTarball(
  owner: string,
  repo: string,
  ref: string,
  fetchImpl: typeof fetch,
  limits: GithubLimits,
): Promise<{ status: number; buffer?: Buffer }> {
  const refPath = ref.split('/').map(encodeURIComponent).join('/');
  const url = `https://codeload.github.com/${owner}/${repo}/tar.gz/${refPath}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { 'User-Agent': 'repo-exorcist' },
      signal: AbortSignal.timeout(limits.fetchTimeoutMs),
    });
  } catch (err) {
    if ((err as Error).name === 'TimeoutError') {
      throw new GithubRepoError(
        `Timed out downloading the repo tarball after ${limits.fetchTimeoutMs / 1000}s`,
        504,
      );
    }
    throw new GithubRepoError(`Could not reach codeload.github.com: ${(err as Error).message}`, 502);
  }
  if (res.status === 404) return { status: 404 };
  if (!res.ok) {
    throw new GithubRepoError(`GitHub returned HTTP ${res.status} for the repo tarball`, 502);
  }
  const declared = res.headers.get('content-length');
  if (declared !== null && Number(declared) > limits.maxTarballBytes) {
    throw new GithubRepoError(
      `Repo tarball is larger than the ${limits.maxTarballBytes / (1024 * 1024)} MB limit`,
      413,
    );
  }
  if (!res.body) {
    throw new GithubRepoError('GitHub returned an empty tarball response', 502);
  }
  // Stream with a running byte count so an oversized tarball is refused
  // without buffering all of it first.
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > limits.maxTarballBytes) {
          await reader.cancel().catch(() => undefined);
          throw new GithubRepoError(
            `Repo tarball is larger than the ${limits.maxTarballBytes / (1024 * 1024)} MB limit`,
            413,
          );
        }
        chunks.push(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
  }
  return { status: res.status, buffer: Buffer.concat(chunks) };
}

// ---------------------------------------------------------------------------
// gzip (capped) + tar parsing
// ---------------------------------------------------------------------------

function gunzipCapped(buf: Buffer, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = zlib.createGunzip();
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    gunzip.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        fail(
          new GithubRepoError(
            `Decompressed tarball is larger than the ${maxBytes / (1024 * 1024)} MB limit`,
            413,
          ),
        );
        gunzip.destroy();
        return;
      }
      chunks.push(chunk);
    });
    gunzip.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    gunzip.on('error', (err: Error) => {
      fail(
        err instanceof GithubRepoError
          ? err
          : new GithubRepoError(`Tarball is not valid gzip data: ${err.message}`, 400),
      );
    });
    gunzip.end(buf);
  });
}

interface TarEntry {
  name: string;
  /** '0' regular file, '5' directory, '1' hard link, '2' symlink. */
  type: string;
  size: number;
  linkname: string;
  data: Buffer;
}

function readTarString(buf: Buffer, offset: number, length: number): string {
  const end = buf.indexOf(0, offset);
  const stop = end === -1 || end > offset + length ? offset + length : end;
  return buf.toString('utf8', offset, stop);
}

function parseTarOctal(buf: Buffer, offset: number, length: number): number {
  const text = buf.toString('utf8', offset, offset + length).replace(/\0/g, '').trim();
  if (!/^[0-7]*$/.test(text)) {
    throw new GithubRepoError('Tarball has a malformed header (bad octal size)', 400);
  }
  const value = parseInt(text || '0', 8);
  if (!Number.isFinite(value) || value < 0) {
    throw new GithubRepoError('Tarball has a malformed header (bad size)', 400);
  }
  return value;
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  const text = data.toString('utf8');
  let i = 0;
  while (i < text.length) {
    const space = text.indexOf(' ', i);
    if (space === -1) break;
    const len = parseInt(text.slice(i, space), 10);
    if (!Number.isFinite(len) || len <= 0 || i + len > text.length) break;
    const record = text.slice(space + 1, i + len - 1); // drop trailing \n
    const eq = record.indexOf('=');
    if (eq !== -1) out[record.slice(0, eq)] = record.slice(eq + 1);
    i += len;
  }
  return out;
}

function hasDotDotSegment(p: string): boolean {
  return p.split('/').some((seg) => seg === '..');
}

/**
 * Parse a tar buffer into entries, enforcing the size/entry limits and
 * the extraction-safety rules. Refuses (throws GithubRepoError) on:
 * absolute paths, `..` traversal, unsupported entry types (devices,
 * fifos, ...), truncated data, and limit breaches. Nothing is skipped
 * silently.
 */
function parseTar(buf: Buffer, limits: GithubLimits): TarEntry[] {
  const entries: TarEntry[] = [];
  let offset = 0;
  let pendingLongName: string | null = null;
  let pendingLongLink: string | null = null;
  let pendingPax: Record<string, string> = {};
  let fileCount = 0;
  let totalBytes = 0;

  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break; // end-of-archive zero blocks
    const nameRaw = readTarString(header, 0, 100);
    const size = parseTarOctal(header, 124, 12);
    const typeflag = String.fromCharCode(header[156] ?? 0x30);
    const linknameRaw = readTarString(header, 157, 100);
    const prefix = readTarString(header, 345, 155);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > buf.length) {
      throw new GithubRepoError('Tarball is truncated', 400);
    }
    const data = buf.subarray(dataStart, dataEnd);
    offset = dataStart + Math.ceil(size / 512) * 512;

    // GNU long name / long link and pax extended headers apply to the
    // NEXT entry; they carry no file content of their own.
    if (typeflag === 'L') {
      pendingLongName = data.toString('utf8').replace(/\0.*$/s, '');
      continue;
    }
    if (typeflag === 'K') {
      pendingLongLink = data.toString('utf8').replace(/\0.*$/s, '');
      continue;
    }
    if (typeflag === 'x' || typeflag === 'g') {
      if (typeflag === 'x') pendingPax = parsePaxRecords(data);
      continue;
    }

    let name = prefix ? `${prefix}/${nameRaw}` : nameRaw;
    let linkname = linknameRaw;
    if (pendingLongName !== null) {
      name = pendingLongName;
      pendingLongName = null;
    }
    if (pendingLongLink !== null) {
      linkname = pendingLongLink;
      pendingLongLink = null;
    }
    if (pendingPax['path']) name = pendingPax['path'];
    if (pendingPax['linkpath']) linkname = pendingPax['linkpath'];
    pendingPax = {};

    if (!['0', '\0', '5', '1', '2'].includes(typeflag)) {
      throw new GithubRepoError(
        `Tarball contains an unsupported entry type "${typeflag}" for "${name}" — refusing the repo`,
        400,
      );
    }
    if (!name || name.startsWith('/') || hasDotDotSegment(name) || name.includes('\0')) {
      throw new GithubRepoError(
        `Tarball contains an unsafe path "${name}" — refusing the repo`,
        400,
      );
    }
    // Link targets: pass 1 refuses only empty or absolute targets. A
    // relative target with ".." segments (e.g. "../package/index.js") is
    // fine as long as it resolves inside the extraction root — pass 2's
    // containment check in extractEntries is the single authority for
    // that, for both symlinks and hard links.
    if ((typeflag === '1' || typeflag === '2') && (!linkname || linkname.startsWith('/'))) {
      throw new GithubRepoError(
        `Tarball contains an unsafe link target "${linkname}" for "${name}" — refusing the repo`,
        400,
      );
    }

    entries.push({ name, type: typeflag, size, linkname, data: Buffer.from(data) });
    if (entries.length > limits.maxTarEntries) {
      throw new GithubRepoError(
        `Repo has more than ${limits.maxTarEntries} tar entries — refusing the repo`,
        413,
      );
    }
    if (typeflag === '0' || typeflag === '\0' || typeflag === '1' || typeflag === '2') {
      fileCount += 1;
      if (fileCount > limits.maxExtractedFiles) {
        throw new GithubRepoError(
          `Repo has more than ${limits.maxExtractedFiles} files — refusing the repo`,
          413,
        );
      }
    }
    if (typeflag === '0' || typeflag === '\0') {
      totalBytes += size;
      if (totalBytes > limits.maxExtractedBytes) {
        throw new GithubRepoError(
          `Repo extracts to more than ${limits.maxExtractedBytes / (1024 * 1024)} MB — refusing the repo`,
          413,
        );
      }
    }
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Safe extraction
// ---------------------------------------------------------------------------

/**
 * Extract parsed entries under `root`. GitHub tarballs wrap everything in
 * one top-level `<repo>-<ref>/` directory; when every entry shares that
 * single top-level directory it is stripped so `root` IS the repo root.
 * Symlinks/hardlinks are created only after every regular file exists,
 * and only when their resolved target stays inside `root`.
 */
async function extractEntries(entries: TarEntry[], root: string): Promise<string> {
  // Strip the common single top-level directory (the codeload wrapper).
  let strip = '';
  if (entries.length > 0) {
    const first = entries[0]!.name.split('/')[0]!;
    if (entries.every((e) => e.name === first || e.name.startsWith(`${first}/`))) {
      strip = `${first}/`;
    }
  }
  const stripped = (name: string): string => (strip && name.startsWith(strip) ? name.slice(strip.length) : name);

  const inside = (abs: string): boolean => abs === root || abs.startsWith(root + path.sep);

  // Pass 1: directories + regular files.
  const regularNames = new Set<string>();
  for (const entry of entries) {
    const rel = stripped(entry.name);
    if (!rel) continue; // the top-level dir entry itself
    const dest = path.resolve(root, rel);
    if (!inside(dest)) {
      throw new GithubRepoError(`Tarball path escapes the extraction directory: "${entry.name}"`, 400);
    }
    if (entry.type === '5') {
      await fsp.mkdir(dest, { recursive: true });
    } else if (entry.type === '0' || entry.type === '\0') {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, entry.data);
      regularNames.add(rel);
    }
  }

  // Pass 2: links. The analyzer never follows symlinks (see collect.ts),
  // so these only exist for fidelity; each target must resolve inside root.
  for (const entry of entries) {
    if (entry.type !== '1' && entry.type !== '2') continue;
    const rel = stripped(entry.name);
    if (!rel) continue;
    const dest = path.resolve(root, rel);
    if (!inside(dest)) {
      throw new GithubRepoError(`Tarball path escapes the extraction directory: "${entry.name}"`, 400);
    }
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    if (entry.type === '2') {
      const targetAbs = path.resolve(path.dirname(dest), entry.linkname);
      if (!inside(targetAbs)) {
        throw new GithubRepoError(
          `Tarball symlink "${entry.name}" points outside the repo — refusing the repo`,
          400,
        );
      }
      try {
        await fsp.symlink(entry.linkname, dest);
      } catch (err) {
        throw new GithubRepoError(`Could not extract symlink "${entry.name}": ${(err as Error).message}`, 400);
      }
    } else {
      // Hard link: target is another entry in the same archive.
      const targetRel = stripped(entry.linkname);
      const targetAbs = path.resolve(root, targetRel);
      if (!inside(targetAbs) || !regularNames.has(targetRel)) {
        throw new GithubRepoError(
          `Tarball hard link "${entry.name}" points outside the repo or at a missing file — refusing the repo`,
          400,
        );
      }
      try {
        await fsp.link(targetAbs, dest);
      } catch (err) {
        throw new GithubRepoError(`Could not extract hard link "${entry.name}": ${(err as Error).message}`, 400);
      }
    }
  }
  return root;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface AnalyzeGithubOptions {
  /** fetch implementation (defaults to global fetch). Injectable for tests. */
  fetchImpl?: typeof fetch;
  /** Override any of the GITHUB_LIMITS (tests use small limits). */
  limits?: Partial<GithubLimits>;
  /** Test hook: called with the temp dir path right after it is created. */
  onTempDir?: (dir: string) => void;
}

/**
 * Analyze a public GitHub repo by URL. Returns the Report with `repo`
 * set to the canonical GitHub URL. The extraction temp dir is always
 * removed before returning or throwing.
 *
 * Throws GithubRepoError (with .status) on validation failure, a
 * missing/private repo (404), a limit breach (413), a download timeout
 * (504), or an upstream failure (502). Never logs or returns tokens —
 * no auth is used at all.
 */
export async function analyzeGithubRepo(
  repoUrl: unknown,
  options: AnalyzeGithubOptions = {},
): Promise<Report> {
  return (await analyzeGithubRepoWithPatch(repoUrl, options)).report;
}

/**
 * Same as analyzeGithubRepo, but also returns the full PatchResult
 * (diff, fileEdits, fileDeletions) built while the temp dir exists.
 * `report.patchDiff` equals `patch.diff`. If patch building fails the
 * patch is empty.
 */
export async function analyzeGithubRepoWithPatch(
  repoUrl: unknown,
  options: AnalyzeGithubOptions = {},
): Promise<{ report: Report; patch: PatchResult }> {
  const parsed = parseGithubRepoUrl(repoUrl);
  if ('error' in parsed) {
    throw new GithubRepoError(parsed.error, parsed.status);
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const limits: GithubLimits = { ...GITHUB_LIMITS, ...options.limits };

  // Resolve the ref: explicit /tree/<ref> wins; else the repo's default
  // branch from the GitHub API; else try "main", then "master".
  let ref = parsed.ref;
  if (!ref) {
    ref = (await resolveDefaultBranch(parsed.owner, parsed.repo, fetchImpl, limits)) ?? undefined;
  }
  const refsToTry = ref ? [ref] : ['main', 'master'];

  let tarball: Buffer | null = null;
  let usedRef = '';
  for (const candidate of refsToTry) {
    const dl = await downloadTarball(parsed.owner, parsed.repo, candidate, fetchImpl, limits);
    if (dl.status === 404) continue; // not found under this ref — try the next
    tarball = dl.buffer!;
    usedRef = candidate;
    break;
  }
  if (!tarball) {
    // A 404 means "not found or private" — never claim a repo is private.
    throw new GithubRepoError(
      `Repository not found or private: https://github.com/${parsed.owner}/${parsed.repo}`,
      404,
    );
  }

  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'repo-exorcist-'));
  options.onTempDir?.(tmpRoot);
  try {
    const tar = await gunzipCapped(tarball, limits.maxDecompressedBytes);
    const entries = parseTar(tar, limits);
    const repoRoot = await extractEntries(entries, tmpRoot);
    const report = await analyze({ repoRoot });
    // Build the exorcism patch now, while the extracted files still
    // exist: after this function returns the temp dir is gone and
    // /api/patch (which needs a local repo path) cannot rebuild it.
    // A patch failure must not sink the analysis itself.
    let patch: PatchResult;
    try {
      patch = buildPatch(report, repoRoot);
    } catch {
      patch = { diff: '', fileDeletions: [], fileEdits: new Map() };
    }
    return {
      report: {
        ...report,
        repo: canonicalGithubUrl(parsed.owner, parsed.repo, usedRef),
        patchDiff: patch.diff,
      },
      patch,
    };
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
}
