# Privacy Policy — Repo Exorcist (Agentic Website)

Last updated: 6 December 2026

Repo Exorcist is a public website by Moh Himmun Aliyil Karim
(individual developer, Indonesia). Contact: lrdvldmort@gmail.com.
It is an entry in the Open Agentic Web Challenge, built on the Repo
Exorcist code-analysis engine.

## What the site does

The site analyses a repository and reports a "hauntedness" score,
lists dead code, zombie dependencies, haunted TODOs and ghost files,
and offers an exorcism patch (a unified diff) for safe removals. You
load a repository in one of two ways:

- **Local path** — on the hosted site, the demo fixture is analysed on
  load. A local path only works when you run the site yourself.
- **Public GitHub URL** — paste `https://github.com/owner/repo` into
  the Analyze box. The server downloads that repo's tarball from
  codeload.github.com, analyses it, and shows the report. Only public
  repos work; no tokens are used and no GitHub account is needed.

The page also has an assistant (chat) that answers questions about
the report currently loaded in the dashboard — its score, its ghosts,
and the patch.

## What goes to your LLM provider

The assistant runs in your browser and uses **your own API key**
(bring your own key, BYOK). When you chat with it, your messages and
the page data it reads (the loaded report, its ghosts, and the patch)
are sent to the LLM provider **you choose** in the AI model settings
(the default is hosted Otari). Your key is stored only in your
browser (local storage / session storage) and is never sent to this
site's server. The assistant's tools are read-only: it cannot open a
pull request, cannot fetch a repository itself, and cannot analyse a
repository other than the one loaded in the dashboard.

## What the server keeps

**Nothing beyond the transient analysis.**

- Repository contents are analysed in memory / in a temporary
  directory that is always deleted afterwards, on success and on
  failure. No repository is stored server-side.
- The GitHub tarball fetch happens only when you submit a GitHub URL,
  and only from codeload.github.com.
- The site sets no tracking cookies, runs no analytics, and loads no
  third-party trackers.

## What the site does not do

- It does not open pull requests from the assistant. Download patch /
  Open PR are buttons on the page itself, and they need a local repo
  path, so they refuse a GitHub-loaded report with a clear error.
- It does not collect, sell, or share personal data with anyone except
  the LLM provider you choose, as described above.

## Changes

If this policy changes, the updated version will replace this file in
the repository. Questions: lrdvldmort@gmail.com.
