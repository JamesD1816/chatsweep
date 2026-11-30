# Day 1 kickoff prompt for Claude Code
Paste into Claude Code (interactive, or `claude -p`) from a NEW empty folder, e.g. C:\Users\mcint\code\chatsweep . Don't touch any other repo or Supabase project. This product needs NO server, NO database, NO paid API.

---

You are building "ChatSweep" (working name), a paid Chrome extension (Manifest V3) that adds what Grok and ChatGPT are missing on the web: picking many chats and deleting, archiving or exporting them at once, plus bulk download and bulk delete of the Grok Library (Imagine images and videos). I (James) can't code, so you do all of it. Ship a working v1 today. Keep it small and reliable, and use as few tokens as you can: no frameworks unless they're needed, plain TypeScript + Vite (or vanilla JS), and no backend.

## Sites (v1)
- grok.com (chat history sidebar + Library page)
- chatgpt.com
Use host permissions for these two sites only. Nothing else.

## Features
Free:
- Multi-select checkboxes on the chat list (click, shift-click range, select all visible), "older than X days" filter, keyword filter on titles.
- Bulk delete or archive. Archive is the default where the site supports it. Typed confirmation ("DELETE") before permanent deletes. Paced queue (1 item every 1–2 s) with a progress bar, pause and stop, and each item checked to make sure it's really gone.
- Skips Projects and pinned chats by default. On Grok, keep Project chats safe, since the native "Delete all" wipes them.
- Export the open chat to Markdown and PDF (print-to-PDF of a clean HTML render).
- Limit: 25 deletes or archives per rolling 7 days, counted in chrome.storage.

Pro (via ExtensionPay):
- Unlimited bulk actions.
- Bulk export of selected chats as a ZIP of Markdown + JSON (use JSZip, bundled locally).
- Grok Library: select-all, filter by images, videos or date, then bulk download (to a named folder via chrome.downloads, in batches of 50 with pauses) and bulk delete.
- Scheduled cleanup ("archive chats older than 30 days every week" while a tab is open).

## Implementation notes
- First, inspect how each site lists, deletes and archives chats. Prefer the site's own same-origin requests made from a content script (using the user's existing session) over clicking DOM buttons. Put all site-specific selectors and endpoints in one adapter file per site (`adapters/grok.ts`, `adapters/chatgpt.ts`) so they're quick to fix when the site changes.
- Never collect, send or store chat content anywhere but the user's own browser. No analytics, no remote code (MV3 bans it anyway).
- Payments: ExtensionPay (`ExtPay.js`, bundled). Extension id placeholder `chatsweep`. Plans: $4.99/month, $29.99 lifetime. Also add a $2.99 one-time "7-day pass" if ExtensionPay supports it, otherwise leave it out. `extpay.getUser()` gates Pro features, and there's an "Upgrade" button in the popup and in the paywall modal.
- UI: a small floating toolbar injected on the chat list with Select, Filter, Delete, Archive, Export and Upgrade, and a popup showing usage left plus links to the guide and privacy policy. Clean, neutral styling that works in light and dark mode.
- Error handling: if a site's adapter breaks, show "This site changed. An update is coming." and log the details locally. Never delete anything while it's in a broken state.

## Also produce
1. `store/` folder: a Chrome Web Store listing with the title "Bulk Delete & Export for Grok and ChatGPT – ChatSweep" (keep the searchable words first), a short description (132 characters or fewer), a long description, five 1280x800 screenshot mockups (HTML you render to PNG with Playwright, if available), a 128px icon, and a 440x280 promo tile.
2. `docs/` folder for GitHub Pages: a one-page site (index.html) with a how-to, pricing, an FAQ ("Does my data leave my browser? No."), `privacy.html` (required by the store) and `support.html`.
3. `SETUP.md` in plain English for James: how to load the extension unpacked to test it, create an ExtensionPay account and connect Stripe, put the extension id into the code, zip and upload to the Chrome Web Store ($5 one-time developer fee), fill in the privacy questions (single purpose, host permissions justification, no data collected), and submit to Microsoft Edge Add-ons and Firefox (both free).
4. A `npm run build` that outputs `dist/chatsweep.zip`.
5. Push to a new private GitHub repo `JamesD1816/chatsweep`, and turn on GitHub Pages from `/docs`.

## Test before you finish
Write a short manual test checklist in `TESTING.md`: on a test Grok account and a test ChatGPT account, create 10 throwaway chats, then select 5, archive, confirm, delete, confirm, export one, and check the free limit trips at 25.

At the end, print a SHORT summary: what works, what James must click next, and any open questions. Don't ask questions along the way. Make sensible choices and list them.
