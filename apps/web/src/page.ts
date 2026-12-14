// page.ts — framework-free page object for the Repo Exorcist dashboard.
//
// This module is the single source of truth for the dashboard's data and
// operations. App.tsx renders from it (via useSyncExternalStore) and the
// agent actions module (apps/web/public/site-actions.js) calls the same
// methods through window.__repoExorcistPage, so the assistant and the page's
// own buttons always follow one set of rules.
//
// Types are mirrored from the engine (packages/engine/src/types.ts) — the
// browser bundle never imports the engine itself.
//
// Operations return { ok: true, ...data } on success and
// { ok: false, reason } when they refuse, without throwing: the agent
// runtime reports a throw as outcome "unknown" ("may have happened"), so
// refusals must come back as data.

export type GhostType = 'dead-code' | 'zombie-dep' | 'haunted-todo' | 'ghost-file';
export type Severity = 'low' | 'medium' | 'high';

export interface Ghost {
  id: string;
  type: GhostType;
  severity: Severity;
  file: string;
  line?: number;
  symbol?: string;
  ageDays?: number;
  epitaph: string;
  safeToRemove: boolean;
}

export interface Report {
  repo: string;
  analyzedAt: string;
  score: number;
  filesAnalyzed: number;
  loc: number;
  ghosts: Ghost[];
  counts: Record<GhostType, number>;
  /** Prebuilt patch diff for GitHub-URL reports ('' = nothing safe). */
  patchDiff?: string;
}

export interface PageSnapshot {
  repoPath: string;
  report: Report | null;
  loading: boolean;
  error: string | null;
  downloading: boolean;
}

export type Refusal = { ok: false; reason: string };

export const GHOST_TYPES: GhostType[] = ['dead-code', 'zombie-dep', 'haunted-todo', 'ghost-file'];
export const SEVERITIES: Severity[] = ['low', 'medium', 'high'];

/** The repo path the dashboard offers first: the engine's haunted fixture. */
export const DEFAULT_REPO_PATH = 'packages/engine/fixtures/haunted';

/**
 * Lightweight client-side check: does this input look like a GitHub repo
 * URL? Only used to route the Analyze form to the right method — the
 * server re-validates strictly, so this never has to be exact.
 */
export function looksLikeGithubUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com') return false;
  const segments = url.pathname.split('/').filter(Boolean);
  return segments.length >= 2;
}

const NO_REPORT = 'No report is loaded yet. Analyze a repository on the page first (the Analyze button), then ask again.';

function copy<T>(value: T): T {
  return value === null || value === undefined
    ? value
    : (JSON.parse(JSON.stringify(value)) as T);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

type Listener = () => void;

class Page {
  private repoPath = DEFAULT_REPO_PATH;
  private report: Report | null = null;
  private patch: { repo: string; diff: string } | null = null;
  private loading = false;
  private error: string | null = null;
  private downloading = false;
  private listeners = new Set<Listener>();
  private snapshot: PageSnapshot = this.buildSnapshot();
  private initialAnalysisStarted = false;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PageSnapshot => this.snapshot;

  private buildSnapshot(): PageSnapshot {
    return {
      repoPath: this.repoPath,
      report: copy(this.report),
      loading: this.loading,
      error: this.error,
      downloading: this.downloading,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  // -- page state ----------------------------------------------------------

  setRepoPath(path: string): void {
    if (path === this.repoPath) return;
    this.repoPath = path;
    this.emit();
  }

  /** Plain-JSON copy of the page state. Never returns live objects. */
  getState(): PageSnapshot {
    return copy(this.getSnapshot());
  }

  /** Analyze the fixture once, on first mount, so the page (and the
   * assistant's sample queries) has a real report without a click. Runs at
   * most once per page load; later analyses come from the Analyze button. */
  startInitialAnalysis(): void {
    if (this.initialAnalysisStarted) return;
    this.initialAnalysisStarted = true;
    void this.analyze();
  }

  /**
   * POST a report request and return the Report, or throw with the
   * server's error message. Shared by analyze() and analyzeGithub().
   */
  private async fetchReport(endpoint: string, body: Record<string, string>): Promise<Report> {
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new Error(`Network error: ${(e as Error).message}`);
    }
    const data: unknown = await res.json();
    if (!res.ok || (isRecord(data) && 'error' in data)) {
      throw new Error(
        isRecord(data) && typeof data['error'] === 'string' ? data['error'] : `HTTP ${res.status}`,
      );
    }
    return data as Report;
  }

  /**
   * Analyze the repo at `path` (or the current repoPath) via /api/analyze.
   * Replaces the current report and clears any cached patch.
   */
  async analyze(path?: string): Promise<{ ok: true } | Refusal> {
    const target = (path ?? this.repoPath).trim();
    if (!target) {
      return { ok: false, reason: 'Give a repository path to analyze.' };
    }
    this.repoPath = target;
    this.loading = true;
    this.error = null;
    this.report = null;
    this.patch = null;
    this.emit();
    try {
      this.report = await this.fetchReport('/api/analyze', { repoPath: target });
      this.loading = false;
      this.emit();
      return { ok: true };
    } catch (e) {
      const message = (e as Error).message;
      this.error = message;
      this.loading = false;
      this.emit();
      return { ok: false, reason: message };
    }
  }

  /**
   * Analyze a PUBLIC GitHub repo by URL via /api/analyze-github. Loads
   * the returned Report into the same page state the four agent tools
   * read, and shows the GitHub URL as the repo path. The agent has no
   * tool for this — the visitor loads the repo by pasting its URL here.
   */
  async analyzeGithub(url: string): Promise<{ ok: true } | Refusal> {
    const target = url.trim();
    if (!target) {
      return { ok: false, reason: 'Give a GitHub repo URL to analyze, e.g. https://github.com/owner/repo.' };
    }
    this.repoPath = target;
    this.loading = true;
    this.error = null;
    this.report = null;
    this.patch = null;
    this.emit();
    try {
      this.report = await this.fetchReport('/api/analyze-github', { repoUrl: target });
      this.loading = false;
      this.emit();
      return { ok: true };
    } catch (e) {
      const message = (e as Error).message;
      this.error = message;
      this.loading = false;
      this.emit();
      return { ok: false, reason: message };
    }
  }

  // -- agent operations (read-only; none of them changes page state) ------

  /** The current report: score, counts, size, and which repo it is for. */
  getReport(): { ok: true; report: Report } | Refusal {
    if (!this.report) return { ok: false, reason: NO_REPORT };
    return { ok: true, report: copy(this.report) };
  }

  /**
   * Ghosts from the current report, optionally filtered by type and/or
   * severity. Refuses unknown filter values and refuses when no report is
   * loaded. Never changes anything.
   */
  listGhosts(args: { type?: string; severity?: string }): {
    ok: true;
    ghosts: Ghost[];
    total: number;
    shown: number;
    repo: string;
  } | Refusal {
    if (!this.report) return { ok: false, reason: NO_REPORT };
    const type = args.type;
    if (type !== undefined && type !== 'all' && !(GHOST_TYPES as string[]).includes(type)) {
      return { ok: false, reason: `Unknown ghost type "${type}". Use one of: ${GHOST_TYPES.join(', ')}.` };
    }
    const severity = args.severity;
    if (severity !== undefined && severity !== 'all' && !(SEVERITIES as string[]).includes(severity)) {
      return { ok: false, reason: `Unknown severity "${severity}". Use one of: ${SEVERITIES.join(', ')}.` };
    }
    const ghosts = this.report.ghosts.filter((g) => {
      if (type !== undefined && type !== 'all' && g.type !== type) return false;
      if (severity !== undefined && severity !== 'all' && g.severity !== severity) return false;
      return true;
    });
    return {
      ok: true,
      ghosts: copy(ghosts),
      total: this.report.ghosts.length,
      shown: ghosts.length,
      repo: this.report.repo,
    };
  }

  /** One ghost from the current report, with everything known about it. */
  explainGhost(args: { id: string }): { ok: true; ghost: Ghost } | Refusal {
    if (!this.report) return { ok: false, reason: NO_REPORT };
    const id = typeof args.id === 'string' ? args.id.trim() : '';
    if (!id) return { ok: false, reason: 'Give a ghost id, for example "dead-code-0". Use website_list_ghosts to see the ids.' };
    const ghost = this.report.ghosts.find((g) => g.id === id);
    if (!ghost) {
      return { ok: false, reason: `No ghost with id "${id}" in the current report. Use website_list_ghosts to see the ids.` };
    }
    return { ok: true, ghost: copy(ghost) };
  }

  /**
   * The exorcism patch (unified diff) for the current report, fetched from
   * /api/patch and cached per report. A download, not a state change: it
   * removes nothing by itself.
   */
  async getPatch(): Promise<{ ok: true; patch: string; bytes: number; repo: string } | Refusal> {
    if (!this.report) return { ok: false, reason: NO_REPORT };
    if (this.patch && this.patch.repo === this.report.repo) {
      return { ok: true, patch: this.patch.diff, bytes: this.patch.diff.length, repo: this.report.repo };
    }
    // GitHub-URL reports carry a prebuilt patchDiff: /api/patch needs a
    // local repo path, which a GitHub report does not have (its repo is
    // the canonical GitHub URL), so never POST for those.
    if (typeof this.report.patchDiff === 'string') {
      if (!this.report.patchDiff) {
        return { ok: false, reason: 'Nothing in this report is safe to patch automatically.' };
      }
      this.patch = { repo: this.report.repo, diff: this.report.patchDiff };
      this.emit();
      return { ok: true, patch: this.report.patchDiff, bytes: this.report.patchDiff.length, repo: this.report.repo };
    }
    try {
      const res = await fetch('/api/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoPath: this.report.repo }),
      });
      const data: unknown = await res.json();
      if (!res.ok || (isRecord(data) && 'error' in data)) {
        const message = isRecord(data) && typeof data['error'] === 'string'
          ? data['error']
          : `HTTP ${res.status}`;
        return { ok: false, reason: message };
      }
      if (!isRecord(data) || typeof data['diff'] !== 'string') {
        return { ok: false, reason: 'The patch endpoint returned an unexpected response.' };
      }
      this.patch = { repo: this.report.repo, diff: data['diff'] };
      this.emit();
      return { ok: true, patch: data['diff'], bytes: data['diff'].length, repo: this.report.repo };
    } catch (e) {
      return { ok: false, reason: `Network error: ${(e as Error).message}` };
    }
  }

  /** The page's own "Download patch" button: same fetch as getPatch, then a
   * browser download of exorcism.patch. */
  async downloadPatch(): Promise<{ ok: true } | Refusal> {
    const result = await this.getPatch();
    if (!result.ok) return result;
    if (typeof document === 'undefined') {
      return { ok: false, reason: 'Downloading a patch needs a browser.' };
    }
    this.downloading = true;
    this.emit();
    try {
      const blob = new Blob([result.patch], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'exorcism.patch';
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true };
    } finally {
      this.downloading = false;
      this.emit();
    }
  }
}

export type RepoExorcistPage = Page;

/** The one page object. main.tsx publishes it as window.__repoExorcistPage
 * so the agent actions module (a plain script outside the Vite bundle) can
 * call the same methods the page's own buttons call. */
export const page = new Page();

declare global {
  interface Window {
    __repoExorcistPage?: RepoExorcistPage;
  }
}
