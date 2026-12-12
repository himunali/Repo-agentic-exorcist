/**
 * api/analyze-github.ts — Vercel serverless function: POST /api/analyze-github
 *
 *   { repoUrl: string } → 200 Report | 400 { error } | 404 { error }
 *                         | 413 { error } | 502 { error } | 504 { error }
 *
 * Analyzes a PUBLIC GitHub repo by URL: downloads its tarball from
 * codeload.github.com, extracts it to a temp dir (always cleaned up),
 * and runs the engine on it. No auth is used — private repos are not
 * reachable and a 404 is reported as "not found or private".
 *
 * Mirrors the /api/analyze-github route in apps/web/server.ts.
 * maxDuration is 60 s (see vercel.json) — fetching + analyzing a real
 * repo does not fit in the 10 s the other functions use.
 */

import { analyzeGithubRepo, GithubRepoError } from '@repo-exorcist/engine';
import { readJsonBody, sendJson } from './_lib.js';
import type { HandlerReq, HandlerRes } from './_lib.js';

export default async function handler(req: HandlerReq, res: HandlerRes): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  try {
    const report = await analyzeGithubRepo(body['repoUrl']);
    sendJson(res, 200, report);
  } catch (err) {
    if (err instanceof GithubRepoError) {
      sendJson(res, err.status, { error: err.message });
      return;
    }
    const msg = (err as Error).message ?? String(err);
    console.error('[/api/analyze-github] Analysis failed:', msg);
    sendJson(res, 500, { error: `Analysis failed: ${msg}` });
  }
}
