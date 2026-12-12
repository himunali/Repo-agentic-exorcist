# How this project was significantly updated

## The rule

The Open Agentic Web Challenge rules (Devpost) say a project must be newly
created by the entrant or, if it existed before the Submission Period, must
have been significantly updated after the start of the Submission Period
(**11 November 2026, 8:00 pm Pacific Time** – 11 January 2027, 8:00 am
Pacific Time). This note states the timeline honestly and lists exactly what
changed.

## Timeline (verified)

- **26 November 2026** — Repo Exorcist work started, as the Kiroween 2026
  entry (Frankenstein category): haunted-codebase inspector built with Kiro.
  First files 26 Nov; first git commit 27 Nov 2026.
- **27 November 2026** — Submitted to Kiroween on Devpost (submission
  1322474). The Kiroween submission locked on 5 December 2026 and is
  untouched; this challenge entry is a separate copy in a new repository.
- **5–6 December 2026** — All of the agentic work below was built, inside
  the Submission Period.

So, strictly, this project was **created during the Submission Period, not
before it**: the Kiroween build began 26 November 2026, two weeks after the
period opened on 11 November 2026. It therefore qualifies as a newly created
project for this challenge. The list below documents everything that was
added or changed relative to the Kiroween version anyway, so the scale of
the update is visible even if the Kiroween version is treated as the
baseline.

## The baseline: what the Kiroween version already had (27 Nov 2026)

- The analysis engine: dead-code detection via the real TypeScript compiler
  API, zombie-dependency detection, haunted-TODO detection via `git blame`
  (180+ days), ghost-file detection, the 0–100 hauntedness score, and the
  exorcism-patch builder.
- A CLI (`--json` output) and a Vite + React dashboard: analyze a **local
  repo path**, score gauge, ghost list with type/severity filters, Download
  patch button, Open PR form (visitor's GitHub token).
- A Vercel serverless deploy of the dashboard + API (`/api/analyze`,
  `/api/patch`, `/api/pr`).
- No agent, no chat UI, no network or discovery files, no way to analyze a
  repo by URL, no page object shared with anything else.

## What is NEW for this challenge (5–6 Dec 2026)

1. **An agent network.** `repo-exorcist`, with one front agent,
   `exorcist_assistant`, defined in `apps/web/public/repo-exorcist.hocon`
   (source of truth) and generated into `repo-exorcist.network.json` by the
   network builder. Default model `alibaba/qwen3.8-flash` via hosted Otari
   BYOK, max 12 model/tool steps per invocation, plus grounding rules that
   restrict the agent to facts from its tools and make it refuse repos that
   are not loaded.
2. **A browser runtime + assistant chat UI.** The nsDeploy-based browser
   runtime (`apps/web/public/runtime/`, vendored verbatim) boots in the page
   and renders the "Ask Repo Exorcist" section below the dashboard: chat,
   an agents panel, and AI model settings (connect with Otari or OpenRouter,
   or paste any provider key; the key stays in the visitor's browser and is
   never sent to the site's server). Without a key it shows "API key
   required" and the dashboard still works.
3. **Four read-only site actions, wired to the live page.** `site-actions.js`
   exposes `website_get_report`, `website_list_ghosts`,
   `website_explain_ghost`, and `website_get_patch`. They call the same
   methods the dashboard's own buttons call, through a new framework-free
   page object (`apps/web/src/page.ts`, published as
   `window.__repoExorcistPage`), so the assistant and the UI can never
   disagree. Opening a PR is deliberately **not** exposed to the agent.
   `site.js` mounts the assistant, with a greeting, confirmation review,
   and consent handling for partner sites.
4. **GitHub-URL analysis.** A new endpoint, `POST /api/analyze-github`
   (`api/analyze-github.ts`, plus the same route in the local server), and
   Analyze-form routing that sends a `https://github.com/owner/repo` URL
   there and anything else to `/api/analyze`. Public repos only, no tokens:
   tarball ≤ 50 MB, ≤ 5,000 files, ≤ 200 MB extracted, 20 s fetch timeout,
   unsafe tarballs refused, temp dir always cleaned up. Verified live
   locally 6 Dec 2026: `himunali/repo-exorcist` → score 31, 84 ghosts.
   The known limit is stated in the UI/docs: GitHub-loaded reports refuse
   Download patch / Open PR (they need a local path).
5. **Discovery and interop files.** `agent-manifest.json` (network,
   front agent, llm_router, deployment, peer policy),
   `repo-exorcist.network.json`, `agent-mcp.json` (no public MCP facade —
   this is a static bundle), `links.json` (no partners: the site imports no
   partner networks), `.well-known/nsdeploy.json` and
   `.well-known/nsdeploy-agent.json`, and `bridge/action-bridge.html` +
   `bridge/agent-manifest.json` (the bridge shares no actions, so a
   visiting agent gets none of this site's `website_*` tools).
6. **Tests for the agentic layer.** `tests-agentified/` — 14/14 passing
   (re-run 6 Dec 2026) — covering the page object, the four site actions,
   and the assistant mount's dialog words; plus `build_network.mjs --check`
   clean and `check_partner.mjs` reporting the network callable from other
   sites (verified locally 6 Dec 2026).
7. **Docs rewritten for this project.** `README.md` rewritten around the
   agent network, the GitHub flow, and the deploy status; `PRIVACY.md`
   rewritten for the agentic website (BYOK key handling, transient
   analysis, no tracking).

## What is NOT new (not claimed here)

- The engine's detectors, scoring formula, patch builder, CLI, and the
  dashboard's layout and ghost filters are the Kiroween work, carried over
  unchanged in substance.
- The KAN-1 detector fix (3 Dec 2026, framework routes recognised as
  entrypoints) was made to the Kiroween codebase before this challenge's
  agentic work began; it is not listed as a change for this challenge.
