# Repo Exorcist — an agentic website that exorcises haunted codebases

> **Live site:** <https://repo-exorcist-agentic.vercel.app>

**Repo Exorcist** is a haunted-codebase inspector for JavaScript / TypeScript
repositories, rebuilt as an open agentic website. It finds the ghosts haunting
a repo — dead code, zombie dependencies, haunted TODOs and ghost files —
scores how haunted the repo is, and offers an exorcism patch that removes the
safe ones. An assistant built into the page answers questions about the
report, reading only the live data on the page.

## What the visitor can do

- **Analyze a repository.** The page loads with a demo report already
  analyzed (the engine's haunted fixture: score **36/100**, **12 ghosts**
  across 4 files and 48 lines of code). Or paste a **public GitHub repo URL**
  (`https://github.com/owner/repo`, with an optional `/tree/<ref>`) into the
  same Analyze box — the server downloads the repo tarball, analyzes it, and
  loads the report into the dashboard. (Running the site locally, a local
  repo path works too.) One real example, verified 6 December 2026:
  `himunali/repo-exorcist` scores **31/100** with **84 ghosts**.
- **Read the report.** A score gauge (0–100), counts by ghost type, and a
  ghost list with filters by type and severity. Every ghost has an epitaph —
  what it is, where it lives, and whether it is safe to remove.
- **Download the exorcism patch.** A unified diff of the safe removals,
  saved as `exorcism.patch` for the visitor to review and apply. For a
  local-path report, the page can also open a pull request with the patch
  (via its own form, using the visitor's GitHub token).
- **Ask the assistant.** In the "Ask Repo Exorcist" section below the
  dashboard, chat with the assistant about the report that is currently
  loaded: its score, its ghosts, what any ghost is, and the patch.

## How the agent works

The site is one agent network, **`repo-exorcist`**, with one front agent,
**`exorcist_assistant`**, defined in `repo-exorcist.hocon` (the source of
truth; `repo-exorcist.network.json` is generated from it). The agent runs in
the visitor's browser on a Neuro SAN (nsDeploy-based) browser runtime, and
talks to the page through four **read-only** site actions:

| Tool | What it reads |
|---|---|
| `website_get_report` | The loaded report: score, ghost counts, files, lines of code |
| `website_list_ghosts` | Ghosts, optionally filtered by type and/or severity |
| `website_explain_ghost` | One ghost by id: file, line, symbol, epitaph, safe-to-remove |
| `website_get_patch` | The exorcism patch text for the loaded report |

The assistant answers **only from the loaded report** — its grounding rules
say to answer "I don't know" rather than guess, and to refuse plainly when
asked about a repository that is not loaded. It cannot open a pull request,
cannot fetch a repository itself, and cannot analyze anything other than the
report in the dashboard; the visitor loads a repo through the Analyze form.
It never changes anything on the page: all four tools are reads, and
downloading the patch or opening a PR stays on the page's own buttons.

The agent is **bring-your-own-key (BYOK)**. The default provider is hosted
Otari with model `alibaba/qwen3.8-flash`; the visitor can also connect
OpenRouter or another provider in the AI model settings. The visitor's key
stays in their browser and is never sent to this site's server. Without a
key the assistant shows "API key required" and cannot answer yet — the
dashboard still works.

The site is discoverable as an agent network: `agent-manifest.json`,
`repo-exorcist.network.json`, `links.json`, and
`.well-known/nsdeploy.json` / `.well-known/nsdeploy-agent.json`. It imports
no partner networks (`links.json` is empty) and its bridge shares no actions
with other sites, so a visiting agent gets no `website_*` tools and is
pointed at this page instead.

## How the analysis works

The engine uses the real TypeScript compiler API (not regex) to find
unreferenced exports and locals, checks `package.json` dependencies against
actual imports, ages TODOs with `git blame` (180+ days counts as haunted),
and flags source files nothing imports and no entrypoint claims. The score
is `min(100, round(weighted ghosts / √LOC × 10))`, weighted dead code 3,
zombie dep 2, ghost file 2, haunted TODO 1. There is **no demo data**: every
number on the page comes from the real engine running on the loaded repo.

## Honest limits

- Reports loaded from a GitHub URL can download the exorcism patch
  (the diff is built server-side during analysis). Opening a PR still
  needs a local repo path — clone the repo locally for that.
- The assistant only discusses the report already loaded in the dashboard.
  Asking about another repo gets a plain refusal and a pointer to the
  Analyze form.
- GitHub analysis is **public repos only** (no tokens used; a private or
  missing repo is reported as "not found or private"), within server limits:
  tarball ≤ 50 MB, ≤ 5,000 extracted files, ≤ 200 MB extracted, with unsafe
  tarballs refused outright. TODO ages are "age unknown" for GitHub-loaded
  repos (no git history ships in the tarball), so every TODO in them counts
  as haunted.
- JavaScript / TypeScript repos only, in this version.
- No accounts, no tracking cookies, no analytics. Repository contents are
  analyzed transiently — the temporary directory is always deleted
  afterwards, on success and on failure — and nothing is stored server-side.
  See `PRIVACY.md` in the repository.

## Built with

Vite + React dashboard, Vercel serverless API (`/api/analyze`,
`/api/analyze-github`, `/api/patch`, `/api/pr`), the Repo Exorcist engine
(TypeScript compiler API + git history archaeology), and the open agentic
web specification (MVP Profile 0.3). The project started as Repo Exorcist
for Kiroween 2026; see `SIGNIFICANTLY_UPDATED.md` for everything that is
new in this challenge entry.
