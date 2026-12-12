# 👻 Repo Exorcist — Agentic Website

**Open Agentic Web Challenge entry.** Repo Exorcist as an open agentic
website: the same haunted-codebase inspector, now with an assistant in the
page that answers from the dashboard's real data.

Point it at a local repo folder — or paste a public GitHub repo URL
(`https://github.com/owner/repo`) into the same Analyze box. Get a
**hauntedness score** (0–100), a list of ghosts with epitaphs, and an
**exorcism patch** (or a pull request) that removes the safe ones. Then
ask the assistant — in the chat below the dashboard — about the report:
its score, its ghosts, what each ghost is, and the patch. The assistant
runs in your browser, uses your own LLM key (BYOK), and reads only this
page's data through four tools: `website_get_report`,
`website_list_ghosts`, `website_explain_ghost`, `website_get_patch`. It
cannot open pull requests, cannot fetch a repository itself, and cannot
analyze a repository other than the one loaded in the dashboard — the
visitor loads a repo by pasting its URL (or a local path) into the
Analyze form.

## The ghosts it hunts

| Ghost | What it is |
|---|---|
| 💀 Dead code | Exported/local functions nothing ever calls (real AST, not regex) |
| 🧟 Zombie dependency | A `package.json` dep no file ever imports |
| 👻 Haunted TODO | A `TODO`/`FIXME` rotting for 180+ days (via `git blame`) |
| 🕸️ Ghost file | A source file nothing imports and no entrypoint claims |

## Quick start

```bash
npm install
npm run build

# Web dashboard — two terminals:
# 1) API server (port 3001)
npx tsx apps/web/server.ts
# 2) dashboard (port 5173, proxies /api to :3001)
npm run dev
```

The dashboard loads the haunted fixture on its own — just wait for the
report (score 36, 12 ghosts) — or type another repo path and hit Analyze,
or paste a public GitHub repo URL (`https://github.com/owner/repo`, with
an optional `/tree/<ref>`) into the same box. The GitHub flow downloads
the repo tarball from codeload.github.com, analyzes it, and loads the
report into the dashboard; the assistant can then discuss that report
exactly like a local one.

## Analyzing a public GitHub repo (`POST /api/analyze-github`)

- **URL shape:** `https://github.com/<owner>/<repo>`, optional
  `/tree/<ref>` (branch, tag, or commit) and optional `.git` suffix.
  Only `https://github.com` is accepted — no `http`, no other hosts.
- **Ref:** an explicit `/tree/<ref>` wins; otherwise the repo's default
  branch is read from the GitHub API (unauthenticated, 5 s timeout),
  falling back to `main` then `master`. A 404 means "not found or
  private" — the API never claims a repo is private.
- **Limits (enforced server-side):** tarball ≤ 50 MB, ≤ 5,000 extracted
  files, ≤ 200 MB extracted bytes, 20 s download timeout, 60 s function
  budget on Vercel Hobby. Extraction refuses unsafe tarballs outright:
  absolute paths, `..` traversal, links escaping the temp dir, and
  unsupported entry types (devices, fifos). The temp dir is always
  removed, on success and on failure. No auth is used — public repos
  only, no tokens anywhere.
- **Known limitation:** the report for a GitHub-loaded repo names the
  GitHub URL as its repo, so Download patch / Open PR (which need a
  local path) refuse it with a clear error. The four assistant tools
  read the GitHub report normally.

## The agent network

- Network: `repo-exorcist`, front agent `exorcist_assistant`
  (one agent, four read tools, no writes, no irreversible actions).
- Network URL: the folder that holds `agent-manifest.json`, then the network
  name — for example `http://127.0.0.1:8080/repo-exorcist` locally.
- Files the agentification adds (all under `apps/web/public/`, copied into
  `apps/web/dist/` by the build): `runtime/` (the browser runtime, copied
  unchanged from the agentify-website skill), `site.js` (boots the
  assistant), `site-actions.js` (the four tools), `repo-exorcist.hocon`
  (source of truth), `repo-exorcist.network.json` (generated — never edit
  by hand), `agent-manifest.json`, `links.json`, `agent-mcp.json`,
  `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json`,
  `bridge/action-bridge.html` + `bridge/agent-manifest.json` (written by the
  network build; the bridge shares no actions with other sites in this
  phase). Tests live in `tests-agentified/` (not served as site files).
- Other agent sites that call this network get no `website_*` tools, so
  their assistant points to this site's page; their visitor also gets no
  partner cards, because this site calls no partner sites.
- Rebuild the network after editing the `.hocon` or the manifest:
  `node vendor/agentify-website/scripts/build_network.mjs apps/web/public/repo-exorcist.hocon --manifest apps/web/public/agent-manifest.json`
  (add `--check` to verify without writing). Run the agent tests with
  `node --import tsx --test "tests-agentified/*.test.mjs"`.

## Trying the assistant

The assistant sends your messages, and the page data it reads, to the LLM
provider you choose. Open the site, expand **⚙ AI model settings**, paste
an API key for the default provider (hosted Otari), and select **Save and
start**. Afterwards, select **Delete setup** under **Advanced settings
(optional)** and close the tab: the tab keeps using the key until it is
closed.

To serve just the static bundle (no API — analysis needs the API server or
Vercel, so the dashboard shows an error until one is up, but the agent
files can still be checked):

```bash
node vendor/agentify-website/scripts/serve_site.mjs apps/web/dist --port 8080
node vendor/agentify-website/scripts/check_partner.mjs http://127.0.0.1:8080/repo-exorcist
```

## Deploy (Vercel Hobby, free tier — no card)

`vercel.json` at the repo root deploys the dashboard as a static site
(`apps/web/dist`) plus the API as serverless functions (`api/analyze.ts`,
`api/patch.ts`, `api/pr.ts`, `api/analyze-github.ts` — the same routes as
`apps/web/server.ts`, which stays for local single-port use). Vercel
Hobby is free with no credit card and no expiry. The analyze-github
function runs with `maxDuration` 60 s (the Hobby max) because fetching
plus analyzing a real repo does not fit in the 10 s the other functions
use; it needs no fixture `includeFiles` (it analyzes an extracted temp
dir, not the fixture).

Deploy: [vercel.com](https://vercel.com) → sign up with GitHub → Add New →
Project → import this repo → Deploy. No settings to change: the build
command, output directory, and function file includes all come from
`vercel.json`.

## Deploy status (6 Dec 2026, Phase 3)

**BLOCKED — not deployed yet.** The Vercel connector on this VM is not
connected (`vercel status` → `not_connected`, "no vercel config found");
there is no Vercel CLI login and no `VERCEL_TOKEN` on this machine, so
no deployment could be created from here. To deploy, either connect
Vercel at https://agent.meta.ai/connectors/connect/vercel or create a
**new** project in the Vercel dashboard (name suggestion:
`repo-exorcist-agentic`) and import this repo — never deploy this code
to the existing `repo-exorcist-web` project, which belongs to the locked
Kiroween submission. After deploy, still to verify live: that
`api/analyze-github.ts` actually got `maxDuration` 60 (the
`vercel.json` entry is written but pattern precedence vs the
`api/*.ts` glob's 10 s is unverified), and a keyed end-to-end chat
test (needs the visitor's own LLM key).

Why serverless needs one extra file: the functions run without git, so the
TODO detector reads precomputed blame ages from
`packages/engine/fixtures/haunted/.exorcist-blame.json` (generated from the
fixture's backdated 2020-01-01 commit). The fixture reports the same
numbers on Vercel as locally — verified end to end before this deploy.

Try it on the live app: the path box comes prefilled with
`packages/engine/fixtures/haunted` — the dashboard analyzes it on load
(score 36, 12 ghosts). Serverless functions cold-start in a few seconds
after idle.

## Limitations

- GitHub-URL analysis is public repos only, within the limits above
  (50 MB tarball, 5,000 files, 200 MB extracted); very large repos can
  exceed the 60 s Vercel Hobby function budget. TODO ages for
  GitHub-loaded repos are "age unknown" (no git history ships in the
  tarball), so every TODO in them counts as haunted.
- The Download patch / Open PR buttons need a local repo path and refuse
  a GitHub-loaded report; clone the repo locally for those.
- The TODO detector only reports TODO/FIXME/HACK/XXX when the keyword is
  the first token of a comment — prose that merely mentions one
  mid-sentence is ignored.
- Epitaph rewrites via LLM are optional (OpenRouter free models); without a
  key the built-in templates are used.
- The assistant's `website_*` tools are read-only. Downloading the patch
  and opening a PR stay on the page's own buttons; the assistant never
  opens a PR.

## Status

Open Agentic Web Challenge entry (MVP Profile 0.3), built on the Repo
Exorcist engine. JS/TS repos in v1.

## Origin

This project started as Repo Exorcist, built for Kiroween 2026
(Frankenstein category) from the TypeScript compiler API, git history
archaeology, the GitHub API, an LLM séance, and a spooky web dashboard.
That submission is locked and untouched; this is a separate copy, rebuilt
as an agentic website for the Open Agentic Web Challenge.
