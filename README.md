# ChatSweep

Chrome/Edge/Firefox extension (Manifest V3): bulk delete, archive and export for ChatGPT, Grok, Claude, Gemini, DeepSeek, Perplexity and Copilot, plus Grok Library bulk download/delete. No server, no analytics.

## Supported AIs

| Site | Delete | Archive | Export | Notes |
|---|---|---|---|---|
| ChatGPT (chatgpt.com) | ✓ | ✓ | ✓ | Weekly auto-archive (Pro) |
| Grok (grok.com) | ✓ | – | ✓ | Library download/delete (Pro) |
| Claude (claude.ai) | ✓ | – | ✓ | |
| Gemini (gemini.google.com) | ✓ | – | ✓ | Delete verified by re-checking the chat list; Gem chats not marked |
| DeepSeek (chat.deepseek.com) | ✓ | – | ✓ | |
| Perplexity (perplexity.ai) | ✓ | – | ✓ | Space threads treated like Projects |
| Copilot (copilot.com / copilot.microsoft.com) | ✓ | – | ✓ | |

– = the site has no archive.

**v1.3.0 adds:** junk-chat rule (untitled, one-message, duplicate titles; skips anything used in the last 24 h), "Always export before deleting", automatic preview on open or weekly, recommended starter rules and Duplicate, per-rule "would delete now" counts, a cleaned-chats counter, a free cross-site title search (`search.html`, from a local cache of each site's list), Obsidian/Notion export style, and a read-only **Site check** (panel footer or popup "Check this site") that reports whether an adapter still reads the site; popup "Copy site checks" copies every site's report at once. The open chat is never deleted by Auto Clean.

**Auto Clean (Pro, all sites, since v1.2.0):** user rules in `chrome.storage.sync` (delete older than X days, delete titles containing words, protect titles/pinned/Project chats, keep only the newest N; each rule for all sites or chosen ones; protect always wins). **Auto Clean** on the bar (or **Run Auto Clean** in the popup) lists the chats, shows a preview with a count, offers *Export before deleting*, and deletes only after a click, using each adapter's own delete + verify. Optional "Clean automatically when I open this site" (off by default) only opens the preview; *Not now* snoozes it for 12 hours on that site. Rules page: `options.html`.

- `src/` – extension source (plain JS, no framework)
  - `adapters/*.js` (grok, chatgpt, claude, gemini, deepseek, perplexity, copilot) – **all** site-specific endpoints; flags `canArchive`/`canDelete`/`canExport`/`library`; fix these when a site changes
  - `core.js` – toolbar, list, paced queue, free limit, export, Auto Clean run (preview/confirm/delete)
  - `rules.js` – Auto Clean rule storage and planner (which chats a rule set deletes), chat links per site; `options.html/js` – settings (rules, automatic mode, export style); `search.html/js` – search all cached chat titles
  - `background.js` – ExtensionPay, downloads, PDF print page
- `scripts/` – `build.mjs` (zips), `assets.mjs` (icons/screenshots via Playwright), `smoke.mjs` (mocked end-to-end test)
- `store/` – Web Store listing + images · `docs/` – GitHub Pages site

`npm install && npm run assets && npm run build && npm run smoke`

See SETUP.md and TESTING.md.
