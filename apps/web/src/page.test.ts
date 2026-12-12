/**
 * page.test.ts — tests for the page object's GitHub-URL wiring
 * (apps/web/src/page.ts): analyzeGithub() posts to /api/analyze-github,
 * loads the returned Report into the same state the four agent tools
 * read, and shows the GitHub URL as the repo path. Also covers
 * looksLikeGithubUrl() routing and the unchanged /api/analyze path.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { page, looksLikeGithubUrl } from './page.js';
import type { Report } from './page.js';

const FAKE_REPORT: Report = {
  repo: 'https://github.com/acme/tiny/tree/main',
  analyzedAt: '2026-12-06T00:00:00.000Z',
  score: 42,
  filesAnalyzed: 2,
  loc: 10,
  ghosts: [
    {
      id: 'dead-code-0',
      type: 'dead-code',
      severity: 'medium',
      file: 'index.js',
      line: 2,
      symbol: 'unused',
      epitaph: 'Unused export.',
      safeToRemove: true,
    },
  ],
  counts: { 'dead-code': 1, 'zombie-dep': 0, 'haunted-todo': 0, 'ghost-file': 0 },
};

function stubFetch(
  impl: (url: string, init: { body?: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>,
): { calls: { url: string; body: unknown }[] } {
  const calls: { url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init: { body?: string }) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : undefined });
    return impl(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
}

const okJson = (data: unknown) => ({
  ok: true,
  status: 200,
  json: async () => data,
});

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('looksLikeGithubUrl', () => {
  it('accepts https github.com owner/repo URLs', () => {
    expect(looksLikeGithubUrl('https://github.com/owner/repo')).toBe(true);
    expect(looksLikeGithubUrl('https://github.com/owner/repo/tree/main')).toBe(true);
    expect(looksLikeGithubUrl('https://github.com/owner/repo.git')).toBe(true);
  });

  it('rejects local paths, other hosts, and http', () => {
    expect(looksLikeGithubUrl('packages/engine/fixtures/haunted')).toBe(false);
    expect(looksLikeGithubUrl('/home/user/repo')).toBe(false);
    expect(looksLikeGithubUrl('https://gitlab.com/owner/repo')).toBe(false);
    expect(looksLikeGithubUrl('http://github.com/owner/repo')).toBe(false);
    expect(looksLikeGithubUrl('https://github.com/owner')).toBe(false);
    expect(looksLikeGithubUrl('garbage')).toBe(false);
    expect(looksLikeGithubUrl('')).toBe(false);
  });
});

describe('page.analyzeGithub', () => {
  it('posts { repoUrl } to /api/analyze-github and loads the report', async () => {
    const { calls } = stubFetch(async () => okJson(FAKE_REPORT));
    const result = await page.analyzeGithub('https://github.com/acme/tiny');
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([
      { url: '/api/analyze-github', body: { repoUrl: 'https://github.com/acme/tiny' } },
    ]);
    const state = page.getState();
    expect(state.repoPath).toBe('https://github.com/acme/tiny');
    expect(state.report).toEqual(FAKE_REPORT);
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    // The four agent tools read the same loaded report.
    expect(page.getReport()).toEqual({ ok: true, report: FAKE_REPORT });
    expect(page.listGhosts({})).toMatchObject({ ok: true, total: 1, shown: 1 });
    expect(page.explainGhost({ id: 'dead-code-0' })).toMatchObject({
      ok: true,
      ghost: { id: 'dead-code-0' },
    });
  });

  it('returns the server error as a refusal and keeps no report', async () => {
    stubFetch(async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Repository not found or private: https://github.com/acme/nope' }),
    }));
    const result = await page.analyzeGithub('https://github.com/acme/nope');
    expect(result).toEqual({
      ok: false,
      reason: 'Repository not found or private: https://github.com/acme/nope',
    });
    const state = page.getState();
    expect(state.report).toBeNull();
    expect(state.error).toBe('Repository not found or private: https://github.com/acme/nope');
    expect(page.getReport()).toMatchObject({ ok: false });
  });

  it('returns a network failure as a refusal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('Failed to fetch');
    }));
    const result = await page.analyzeGithub('https://github.com/acme/tiny');
    expect(result).toEqual({ ok: false, reason: 'Network error: Failed to fetch' });
  });

  it('refuses an empty URL', async () => {
    const result = await page.analyzeGithub('   ');
    expect(result.ok).toBe(false);
  });
});

describe('page.analyze (local path, unchanged)', () => {
  it('still posts { repoPath } to /api/analyze', async () => {
    const { calls } = stubFetch(async () => okJson(FAKE_REPORT));
    const result = await page.analyze('packages/engine/fixtures/haunted');
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([
      { url: '/api/analyze', body: { repoPath: 'packages/engine/fixtures/haunted' } },
    ]);
    expect(page.getState().repoPath).toBe('packages/engine/fixtures/haunted');
  });
});
