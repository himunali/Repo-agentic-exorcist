# Phase 4 — submission checklist (6 Dec 2026)

## Done

- [x] **Devpost text description draft** — `devpost/DESCRIPTION.md`
  (English; every claim grounded in the built site: fixture score 36 /
  12 ghosts and the `himunali/repo-exorcist` GitHub check, score 31 /
  84 ghosts, both re-verified live locally 6 Dec 2026).
- [x] **"Significantly updated" draft** — `devpost/SIGNIFICANTLY_UPDATED.md`
  (timeline + precise list of what is new since the Kiroween version).
- [x] **Screenshots (local renders)** — `devpost/screenshots/`:
  - `01-dashboard.png` — 1280×900, 125,280 bytes: score gauge 36
    "Mildly Haunted", counts (4 dead code / 3 zombie deps / 3 haunted
    TODOs / 2 ghost files), Download patch / Open PR, filters, ghost cards.
  - `02-assistant.png` — 1280×900, 96,793 bytes: "Ask Repo Exorcist",
    "Assistant needs your AI provider key", "4 website actions connected",
    "API key required" badge, no-key state.
  - `03-full-page.png` — 1280×3240, 434,061 bytes: whole page — dashboard
    (all 12 ghost cards) + assistant chat input + AI model settings panel
    ("In use: no key yet", Otari / OpenRouter connect, API key field).
  - Captured with local Chromium over CDP (Playwright chromium-1255),
    production build + local API server on `localhost:3001`, fixture
    report loaded. **0 page errors** in the final run. Visually inspected:
    real renders, not blank/black.
- [x] **Gates re-verified locally 6 Dec 2026** — agentified tests 14/14
  pass; `build_network.mjs --check` clean; `check_partner.mjs`:
  "OK: http://127.0.0.1:3001/repo-exorcist can be called from other sites";
  `POST /api/analyze` fixture → score 36, 12 ghosts (4/3/3/2);
  `POST /api/analyze-github` himunali/repo-exorcist → score 31, 84 ghosts.
- [x] **Two local-server bugs found and fixed while screenshotting**
  (both in `apps/web/server.ts` only — Vercel does not run this file):
  1. `.mjs` files were served as `application/octet-stream`, so strict
     MIME checking rejected `runtime/generated/*.gen.mjs` and the assistant
     failed to load ("The assistant could not load", 3 page errors).
     Fix: `.mjs` → `text/javascript`.
  2. Static files sent no `Access-Control-Allow-Origin`, so
     `check_partner.mjs` failed on the manifest/network/links files.
     Fix: `Access-Control-Allow-Origin: *` on static responses, matching
     `serve_site.mjs`. Both fixes verified by re-running the checks above.
  - `npm run build` still passes after these edits.

## Still open after the deploy (live 2026-12-06)

- [x] **Live URL** — https://repo-exorcist-agentic.vercel.app (deployed 2026-12-06; project `repo-exorcist-agentic`). `repo-exorcist-web` untouched.
- [x] **Live-URL screenshots** — retaken 2026-12-06 12:18 WIB on the live URL (01-dashboard, 02-assistant, 03-full-page; dimensions match the originals 1280×900 / 1280×900 / 1280×3240).
- [ ] **Keyed chat test** — needs the visitor's own LLM key (BYOK): enter
  a key in AI model settings, ask the assistant for the score and one
  ghost explanation, confirm the answers match the loaded report.
- [ ] **`maxDuration` 60 confirmation** — verify live that
  `api/analyze-github.ts` actually runs with 60 s (the `vercel.json`
  entry is written, but pattern precedence vs the `api/*.ts` glob's 10 s
  is unverified). Test with a real, larger public repo URL.
- [x] **Live-browser visual check** — done 2026-12-06 12:14 WIB: dashboard (36/100 fixture, 12 ghosts), assistant section, and model settings panel all render; no visible errors.
- [x] **CORS `*` on public agent files, on Vercel** — verified live 2026-12-06: `agent-manifest.json`, `repo-exorcist.network.json`, `links.json` and the rest all return `Access-Control-Allow-Origin: *`; `check_partner.mjs` passes against the live URL.
- [x] **Live URL in the description** — done 2026-12-06: `devpost/DESCRIPTION.md` now links https://repo-exorcist-agentic.vercel.app.

## User's steps (not done by agents)

- [ ] **Create the GitHub repo** — a NEW public repo for this challenge
  entry (not the locked Kiroween `himunali/repo-exorcist` repo). Push the
  `~/workspace/agentic-web-exorcist/` contents there.
- [ ] **Connect / deploy Vercel** — connect Vercel at
  <https://agent.meta.ai/connectors/connect/vercel> (or create the project
  in the Vercel dashboard and import the new repo). No settings to change:
  build command, output directory, and function includes come from
  `vercel.json`.
- [ ] **Record the demo video (< 2 min)** — self-narrated by the entrant
  (no AI narration, per the rules), public on YouTube: show the dashboard
  analyzing a GitHub repo URL and asking the assistant about the report.
- [ ] **Devpost registration + submission** — register on the Open
  Agentic Web Challenge page, submit before **11 Jan 2027 23:00 WIB**
  (11 Jan 2027 8:00 am PT / 16:00 UTC): live site URL, text description
  (`DESCRIPTION.md`), screenshots, demo video, and the
  significantly-updated explanation (`SIGNIFICANTLY_UPDATED.md`).

## Notes / decisions for the parent

- **Timeline correction:** the task brief said the project "existed before
  11 Nov 2026". The record says otherwise — Kiroween work started
  26 Nov 2026 (first files 26 Nov, first git commit 27 Nov, Devpost
  submission 27 Nov 2026, submission 1322474), while the challenge
  Submission Period opened 11 Nov 2026 8:00 pm PT. So the project was
  created *during* the period and qualifies as newly created;
  `SIGNIFICANTLY_UPDATED.md` says exactly that and still lists everything
  new since the Kiroween version, in case judges treat that as the
  baseline. Do not submit a claim of pre-11-Nov existence — it is not
  supported by the record.
- **No keyed chat test was attempted** — it needs the user's own key, per
  the brief. The no-key assistant render is verified (screenshots 02–03).
- **No GitHub repo created, no Devpost submission, no deploy, no spend,
  no video work** — all are user/parent steps, per the brief.
- Minor observation (not a blocker): in the assistant's "Agents working
  for you" card, the agent name renders in pale text on a light chip
  ("Repo Exorcist Assist…") and is hard to read. That is the runtime's
  own rendering, not this project's CSS; leave it unless the coordinator
  wants to restyle it.
