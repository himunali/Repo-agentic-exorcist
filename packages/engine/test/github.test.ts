/**
 * github.test.ts — unit tests for the GitHub-URL analysis flow
 * (packages/engine/src/github.ts).
 *
 * Covers: URL validation (valid forms accepted, bad hosts/shapes rejected),
 * size-limit refusal (mocked oversized tarball), extraction safety (a
 * ".." entry and an escaping symlink are refused), temp-dir cleanup on
 * success and on failure, and the ref-resolution fallbacks (explicit ref,
 * API default branch, main → master).
 *
 * No real network is used: fetch is stubbed with in-memory Response
 * objects carrying tiny tarballs built by hand below.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import {
  GithubRepoError,
  analyzeGithubRepo,
  analyzeGithubRepoWithPatch,
  parseGithubRepoUrl,
} from '../src/github.js';

// ---------------------------------------------------------------------------
// Tiny tar builder (writes real 512-byte ustar headers by hand)
// ---------------------------------------------------------------------------

function tarEntry(name: string, content: string | Buffer, type = '0', linkname = ''): Buffer {
  const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
  const header = Buffer.alloc(512);
  header.write(name, 0, 'utf8');
  header.write('0000644\0', 100); // mode
  header.write('0000000\0', 108); // uid
  header.write('0000000\0', 116); // gid
  header.write(data.length.toString(8).padStart(11, '0') + '\0', 124); // size
  header.write('00000000000\0', 136); // mtime
  header.write('        ', 148); // checksum placeholder (spaces)
  header.write(type, 156);
  if (linkname) header.write(linkname, 157, 'utf8');
  header.write('ustar\0', 257);
  header.write('00', 263);
  let sum = 0;
  for (const b of header) sum += b;
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512);
  return Buffer.concat([header, data, pad]);
}

function makeTarball(entries: Buffer[]): Buffer {
  const end = Buffer.alloc(1024); // two zero blocks
  return gzipSync(Buffer.concat([...entries, end]));
}

/** A minimal repo tarball: top-level wrapper dir + two JS files. */
function tinyRepoTarball(): Buffer {
  return makeTarball([
    tarEntry('tiny-main/', '', '5'),
    tarEntry(
      'tiny-main/package.json',
      JSON.stringify({ name: 'tiny', version: '1.0.0', dependencies: { leftpad: '^1.0.0' } }),
    ),
    tarEntry(
      'tiny-main/lib.js',
      'export function used() { return 1; }\nexport function unused() { return 2; }\n',
    ),
    tarEntry('tiny-main/main.js', "import { used } from './lib.js';\nconsole.log(used());\n"),
  ]);
}

// ---------------------------------------------------------------------------
// Mock fetch
// ---------------------------------------------------------------------------

type FetchStub = typeof fetch;

function stubFetch(handlers: {
  api?: (url: string) => Response | null;
  codeload?: (url: string) => Response | null;
}): { fetchImpl: FetchStub; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (url: unknown) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://api.github.com/')) {
      return handlers.api?.(u) ?? new Response('{"message":"Not Found"}', { status: 404 });
    }
    if (u.startsWith('https://codeload.github.com/')) {
      return handlers.codeload?.(u) ?? new Response('Not Found', { status: 404 });
    }
    throw new Error(`unexpected fetch URL: ${u}`);
  }) as FetchStub;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// ---------------------------------------------------------------------------
// parseGithubRepoUrl
// ---------------------------------------------------------------------------

describe('parseGithubRepoUrl', () => {
  it.each([
    ['https://github.com/owner/repo', { owner: 'owner', repo: 'repo' }],
    ['https://github.com/owner/repo/', { owner: 'owner', repo: 'repo' }],
    ['https://github.com/owner/repo.git', { owner: 'owner', repo: 'repo' }],
    ['https://github.com/owner/repo/tree/main', { owner: 'owner', repo: 'repo', ref: 'main' }],
    ['https://github.com/owner/repo/tree/feature/foo', { owner: 'owner', repo: 'repo', ref: 'feature/foo' }],
    ['https://github.com/owner/repo/tree/v1.2.3', { owner: 'owner', repo: 'repo', ref: 'v1.2.3' }],
    ['https://github.com/owner/repo?tab=readme#readme', { owner: 'owner', repo: 'repo' }],
    ['  https://github.com/owner-name/repo_name.js  ', { owner: 'owner-name', repo: 'repo_name.js' }],
  ])('accepts %s', (input, expected) => {
    expect(parseGithubRepoUrl(input)).toEqual(expected);
  });

  it.each([
    ['http://github.com/owner/repo', 'Only https://'],
    ['https://gitlab.com/owner/repo', 'Only github.com'],
    ['https://www.github.com/owner/repo', 'Only github.com'],
    ['https://github.com/owner', 'Expected https://github.com/<owner>/<repo>'],
    ['https://github.com/', 'Expected https://github.com/<owner>/<repo>'],
    ['https://github.com/owner/repo/issues/1', 'Unsupported GitHub URL shape'],
    ['https://github.com/owner/repo/tree/', 'Unsupported GitHub URL shape'],
    // The URL parser normalizes dot segments away before they reach the
    // segment check, so traversal collapses into a shape error instead.
    ['https://github.com/owner/repo/tree/../main', 'Unsupported GitHub URL shape'],
    ['https://github.com/../repo', 'Expected https://github.com/<owner>/<repo>'],
    ['https://github.com/owner/re..po/x', 'Unsupported GitHub URL shape'],
    ['https://github.com/ow ner/repo', 'Invalid owner/repo segment'],
    ['https://user:pass@github.com/owner/repo', 'embedded credentials'],
    ['not a url', 'repoUrl must be a valid URL'],
    ['', 'Missing required field'],
    [undefined, 'Missing required field'],
    [null, 'Missing required field'],
    [42, 'Missing required field'],
  ])('rejects %s', (input, messagePart) => {
    const result = parseGithubRepoUrl(input);
    expect(result).toHaveProperty('error');
    expect((result as { error: string }).error).toContain(messagePart);
    expect((result as { status: number }).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// analyzeGithubRepo — success path + ref resolution + cleanup
// ---------------------------------------------------------------------------

describe('analyzeGithubRepo', () => {
  // These run the real engine (TS program + git blame subprocesses),
  // which is slow under parallel test workers — allow 30 s each.
  it('analyzes a tiny repo tarball and reports the canonical URL', async () => {
    const tarball = tinyRepoTarball();
    const { fetchImpl, calls } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(tarball, { status: 200 }),
    });
    const tempDirs: string[] = [];
    const report = await analyzeGithubRepo('https://github.com/acme/tiny', {
      fetchImpl,
      onTempDir: (dir) => tempDirs.push(dir),
    });
    expect(report.repo).toBe('https://github.com/acme/tiny/tree/main');
    expect(report.filesAnalyzed).toBe(2);
    expect(report.ghosts.some((g) => g.type === 'dead-code' && g.symbol === 'unused')).toBe(true);
    expect(report.ghosts.some((g) => g.type === 'zombie-dep')).toBe(true);
    expect(calls).toContain('https://codeload.github.com/acme/tiny/tar.gz/main');
    // Temp dir is gone after success.
    expect(tempDirs).toHaveLength(1);
    expect(fs.existsSync(tempDirs[0]!)).toBe(false);
  }, 30_000);

  it('uses an explicit /tree/<ref> and never calls the API', async () => {
    const { fetchImpl, calls } = stubFetch({
      codeload: () => new Response(tinyRepoTarball(), { status: 200 }),
    });
    const report = await analyzeGithubRepo('https://github.com/acme/tiny/tree/v1.0.0', { fetchImpl });
    expect(report.repo).toBe('https://github.com/acme/tiny/tree/v1.0.0');
    expect(calls.some((c) => c.startsWith('https://api.github.com/'))).toBe(false);
    expect(calls).toContain('https://codeload.github.com/acme/tiny/tar.gz/v1.0.0');
  }, 30_000);

  it('falls back to main then master when the API is rate-limited', async () => {
    const { fetchImpl, calls } = stubFetch({
      api: () => new Response('rate limited', { status: 403 }),
      codeload: (url) =>
        url.endsWith('/tar.gz/main')
          ? new Response('Not Found', { status: 404 })
          : new Response(tinyRepoTarball(), { status: 200 }),
    });
    const report = await analyzeGithubRepo('https://github.com/acme/tiny', { fetchImpl });
    expect(report.repo).toBe('https://github.com/acme/tiny/tree/master');
    expect(calls).toContain('https://codeload.github.com/acme/tiny/tar.gz/main');
    expect(calls).toContain('https://codeload.github.com/acme/tiny/tar.gz/master');
  }, 30_000);

  it('reports 404 as "not found or private" and never claims it is private', async () => {
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response('Not Found', { status: 404 }),
    });
    await expect(
      analyzeGithubRepo('https://github.com/acme/nope', { fetchImpl }),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Repository not found or private: https://github.com/acme/nope',
    });
  });

  it('refuses an oversized tarball from Content-Length without downloading', async () => {
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () =>
        new Response('x', { status: 200, headers: { 'Content-Length': '999999999' } }),
    });
    await expect(
      analyzeGithubRepo('https://github.com/acme/big', {
        fetchImpl,
        limits: { maxTarballBytes: 1000 },
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it('refuses an oversized tarball mid-stream when Content-Length lies', async () => {
    const bigBody = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(600)));
        controller.enqueue(new TextEncoder().encode('x'.repeat(600)));
        controller.close();
      },
    });
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(bigBody, { status: 200 }),
    });
    await expect(
      analyzeGithubRepo('https://github.com/acme/big', {
        fetchImpl,
        limits: { maxTarballBytes: 1000 },
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it('refuses a tarball with a ".." entry and cleans up the temp dir', async () => {
    const evil = makeTarball([
      tarEntry('tiny-main/', '', '5'),
      tarEntry('../evil.js', 'console.log("pwned");'),
    ]);
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(evil, { status: 200 }),
    });
    const tempDirs: string[] = [];
    await expect(
      analyzeGithubRepo('https://github.com/acme/evil', {
        fetchImpl,
        onTempDir: (dir) => tempDirs.push(dir),
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(tempDirs).toHaveLength(1);
    expect(fs.existsSync(tempDirs[0]!)).toBe(false);
    expect(fs.existsSync(path.join(os.tmpdir(), 'evil.js'))).toBe(false);
  });

  it('refuses a tarball with a symlink escaping the repo', async () => {
    const evil = makeTarball([
      tarEntry('tiny-main/', '', '5'),
      tarEntry('tiny-main/link', '', '2', '../../etc/passwd'),
    ]);
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(evil, { status: 200 }),
    });
    await expect(
      analyzeGithubRepo('https://github.com/acme/evil', { fetchImpl }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('accepts an internal relative symlink with ".." segments (jest pattern)', async () => {
    // Regression: facebook/jest was refused because pass 1 rejected any
    // link target containing "..", even though the target resolves
    // inside the repo. Pass 2 containment is the authority now.
    const tarball = makeTarball([
      tarEntry('tiny-main/', '', '5'),
      tarEntry(
        'tiny-main/package.json',
        JSON.stringify({ name: 'tiny', version: '1.0.0' }),
      ),
      tarEntry('tiny-main/package/index.js', 'export const value = 1;\n'),
      tarEntry('tiny-main/main.js', "import { value } from './package/index.js';\nconsole.log(value);\n"),
      tarEntry('tiny-main/e2e/linked/symlink.js', '', '2', '../../package/index.js'),
    ]);
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(tarball, { status: 200 }),
    });
    const report = await analyzeGithubRepo('https://github.com/acme/linked', { fetchImpl });
    expect(report.repo).toBe('https://github.com/acme/linked/tree/main');
    expect(report.filesAnalyzed).toBeGreaterThan(0);
  }, 30_000);

  it('attaches a non-empty patchDiff when the repo has safe ghosts', async () => {
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(tinyRepoTarball(), { status: 200 }),
    });
    const report = await analyzeGithubRepo('https://github.com/acme/tiny', { fetchImpl });
    // tinyRepoTarball has an unused export → a safe dead-code ghost.
    expect(typeof report.patchDiff).toBe('string');
    expect(report.patchDiff!.length).toBeGreaterThan(0);
    expect(report.patchDiff).toContain('unused');
  }, 30_000);

  it('analyzeGithubRepoWithPatch returns the full PatchResult matching patchDiff', async () => {
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(tinyRepoTarball()),
    });
    const { report, patch } = await analyzeGithubRepoWithPatch('https://github.com/acme/tiny', {
      fetchImpl,
    });
    expect(patch.diff).toBe(report.patchDiff);
    expect(patch.diff.length).toBeGreaterThan(0);
    expect(patch.fileEdits.has('lib.js')).toBe(true);
    expect(patch.fileEdits.get('lib.js')).not.toContain('unused');
    expect(patch.fileDeletions).toEqual([]);
    const plain = await analyzeGithubRepo('https://github.com/acme/tiny', { fetchImpl });
    expect({ ...plain, analyzedAt: report.analyzedAt }).toEqual(report);
  }, 30_000);

  it('attaches an empty patchDiff when nothing is safe to patch', async () => {
    const tarball = makeTarball([
      tarEntry('tiny-main/', '', '5'),
      tarEntry(
        'tiny-main/package.json',
        JSON.stringify({ name: 'tiny', version: '1.0.0' }),
      ),
      tarEntry('tiny-main/lib.js', 'export function used() { return 1; }\n'),
      tarEntry('tiny-main/main.js', "import { used } from './lib.js';\nconsole.log(used());\n"),
    ]);
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(tarball, { status: 200 }),
    });
    const report = await analyzeGithubRepo('https://github.com/acme/clean', { fetchImpl });
    expect(report.patchDiff).toBe('');
  }, 30_000);

  it('refuses a tarball that is not valid gzip and cleans up the temp dir', async () => {
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(Buffer.from('this is not gzip'), { status: 200 }),
    });
    const tempDirs: string[] = [];
    await expect(
      analyzeGithubRepo('https://github.com/acme/broken', {
        fetchImpl,
        onTempDir: (dir) => tempDirs.push(dir),
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(tempDirs).toHaveLength(1);
    expect(fs.existsSync(tempDirs[0]!)).toBe(false);
  });

  it('refuses a repo with too many files (limit override)', async () => {
    const entries = [tarEntry('tiny-main/', '', '5')];
    for (let i = 0; i < 5; i++) {
      entries.push(tarEntry(`tiny-main/f${i}.js`, `export const v${i} = ${i};\n`));
    }
    const { fetchImpl } = stubFetch({
      api: () => json({ default_branch: 'main' }),
      codeload: () => new Response(makeTarball(entries), { status: 200 }),
    });
    await expect(
      analyzeGithubRepo('https://github.com/acme/many', {
        fetchImpl,
        limits: { maxExtractedFiles: 3 },
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it('throws GithubRepoError with a 400 status for an invalid URL', async () => {
    await expect(analyzeGithubRepo('https://gitlab.com/a/b')).rejects.toBeInstanceOf(
      GithubRepoError,
    );
    await expect(analyzeGithubRepo('https://gitlab.com/a/b')).rejects.toMatchObject({
      status: 400,
    });
  });
});
