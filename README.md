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
| Copilot (copilot.microsoft.com) | ✓ | – | ✓ | |

– = the site has no archive.

- `src/` – extension source (plain JS, no framework)
  - `adapters/*.js` (grok, chatgpt, claude, gemini, deepseek, perplexity, copilot) – **all** site-specific endpoints; flags `canArchive`/`canDelete`/`canExport`/`library`; fix these when a site changes
  - `core.js` – toolbar, list, paced queue, free limit, export
  - `background.js` – ExtensionPay, downloads, PDF print page
- `scripts/` – `build.mjs` (zips), `assets.mjs` (icons/screenshots via Playwright), `smoke.mjs` (mocked end-to-end test)
- `store/` – Web Store listing + images · `docs/` – GitHub Pages site

`npm install && npm run assets && npm run build && npm run smoke`

See SETUP.md and TESTING.md.
