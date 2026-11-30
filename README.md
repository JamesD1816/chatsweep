# ChatSweep

Chrome/Edge/Firefox extension (Manifest V3): bulk delete, archive and export for Grok and ChatGPT, plus Grok Library bulk download/delete. No server, no analytics.

- `src/` – extension source (plain JS, no framework)
  - `adapters/grok.js`, `adapters/chatgpt.js` – **all** site-specific endpoints; fix these when a site changes
  - `core.js` – toolbar, list, paced queue, free limit, export
  - `background.js` – ExtensionPay, downloads, PDF print page
- `scripts/` – `build.mjs` (zips), `assets.mjs` (icons/screenshots via Playwright), `smoke.mjs` (mocked end-to-end test)
- `store/` – Web Store listing + images · `docs/` – GitHub Pages site

`npm install && npm run assets && npm run build && npm run smoke`

See SETUP.md and TESTING.md.
