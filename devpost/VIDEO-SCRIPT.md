# Agentic demo video — self-narration script (< 2 min)

Drafted 2026-12-06 (evening) from the verified live site
https://repo-exorcist-agentic.vercel.app — no new claims beyond what
`devpost/DESCRIPTION.md` and the 6 Dec live verification already establish.
The entrant reads this himself on camera (no TTS — the rules forbid AI
narration). Target ~90 seconds, ~230 words at a natural pace.

## Before recording (do these off-camera)

1. **Warm up the API first.** The first `/api/analyze-github` call after
   the 6 Dec deploy hung ~10 minutes (cold start); the retry took 2.3 s.
   Run one analyze before you start recording so the on-camera analyze
   is the fast one.
2. **Enter your own LLM key** in the site's AI model settings first.
   Without a key the assistant shows "API key required" and cannot answer
   on camera. The key stays in your browser (BYOK).
3. **Record screen + voice together**, one take if possible. Keep the
   whole video under 2 minutes.
4. Do **not** reuse footage from the Kiroween video (locked — untouched)
   or the Codegeist video (different submission, flagged as non-live).

## Script

**[0:00–0:08 — dashboard, fixture report visible]**
"Hi, I'm Himun. This is Repo Exorcist — an agentic website that finds the
ghosts haunting a codebase: dead code, zombie dependencies, haunted TODOs,
and ghost files."

**[0:08–0:25 — paste the GitHub URL, click Analyze]**
"The page loads with a demo report — score 36 out of 100, 12 ghosts. But
I can analyze any public GitHub repo. Let me paste in my own repo,
himunali/repo-exorcist, and hit Analyze."

**[0:25–0:45 — report loads: 31/100, 84 ghosts; scroll the ghost list]**
"The server downloads the repo, runs the real TypeScript compiler
analysis, and loads the report. Score: 31 out of 100, 84 ghosts. Every
ghost has an epitaph — what it is, where it lives, and whether it's safe
to remove."

**[0:45–1:10 — scroll to "Ask Repo Exorcist", ask a question]**
"Below the dashboard is the assistant. It runs in the browser and talks
to the page through four read-only actions — it can only read the report
that's loaded. Let me ask it: which ghost should I remove first? ...
It answers from the report — and says 'I don't know' rather than
guessing."

**[1:10–1:25 — model settings / manifest files, quick glance]**
"The site is open and discoverable as an agent network — manifest,
network file, and links are all public with CORS open — and it's
bring-your-own-key, so your key never leaves your browser."

**[1:25–1:35 — back to dashboard, close]**
"Repo Exorcist, live at repo-exorcist-agentic.vercel.app. Thanks for
watching."

## Fact check (all verified 6 Dec 2026)

- Fixture report: score 36/100, 12 ghosts (4 dead code / 3 zombie deps /
  3 haunted TODOs / 2 ghost files) — verified live 6 Dec 12:14 WIB.
- `himunali/repo-exorcist` via GitHub URL: score 31/100, 84 ghosts —
  verified live 6 Dec (2.3 s on retry).
- Assistant: 4 read-only site actions (`website_get_report`,
  `website_list_ghosts`, `website_explain_ghost`, `website_get_patch`);
  grounding rules say "I don't know" rather than guess.
- BYOK: default Otari `alibaba/qwen3.8-flash`, or OpenRouter; key stays
  in the visitor's browser, never sent to the server.
- Agent files public with `Access-Control-Allow-Origin: *`, verified live.
- Honest limit, do NOT demo on camera: reports loaded from a GitHub URL
  cannot download a patch or open a PR (needs a local repo path) — the
  script above does not claim otherwise.
