# Chrome Web Store listing

## Title (≤75 chars — this one is 41)
ChatSweep – Bulk Delete & Export AI Chats

## Short description (≤132 chars — this one is 123)
Clean up AI chats in bulk or by your own rules, export them, and search them all in one place. Nothing leaves your browser.

## Category
Productivity → Tools

## Long description
Clean up your AI chat history in seconds instead of hours.

Most AI chat sites only let you delete chats one at a time, or wipe everything at once. ChatSweep adds what's missing: tick the chats you want, then delete, archive or export them together — or set your own Auto Clean rules once and clean any AI site in one click.

Works on: ChatGPT, Grok, Claude, Gemini, DeepSeek, Perplexity and Copilot.

FREE
• Multi-select: click, shift-click a range, or "select all visible"
• Filter by keyword in the title, or "older than X days"
• Bulk delete on every supported site, and bulk archive where the site offers archiving
• Safe by design: type DELETE to confirm, a paced queue (one chat every 1–2 seconds) with a progress bar, pause and stop, and every chat checked afterwards to make sure it is really gone
• Pinned chats and Project chats are skipped by default, so your Project chats stay safe
• Export the open chat to Markdown or PDF
• Search all your AI chats in one place: titles from every supported site, with links straight back to each chat
• "Check this site": a read-only test that shows ChatSweep is working on a site
• See how many AI chats you've cleaned
• 25 bulk deletes/archives every 7 days

PRO ($4.99/month or $29.99 once)
• Unlimited bulk actions
• Auto Clean: your own rules — delete chats older than X days, chats whose title contains certain words, junk chats (untitled, one-message, duplicate titles), or keep only the newest N. Protect rules (keywords, pinned, Project chats) always win. Rules can cover every site or just some.
• Auto Clean always shows exactly which chats will go, with a count, and waits for your click. Optional: export everything first, every time, so nothing is ever really lost
• Optional automatic preview when you open a site, or once a week
• Export many chats at once as a ZIP of Markdown + JSON, or as notes for Obsidian / Notion (properties, folders by site and month)
• Grok Library: select all, filter images/videos/date, bulk download to a named folder, bulk delete
• Weekly auto-cleanup: archive ChatGPT chats older than 30 days

PRIVATE BY DESIGN
• Your chats never leave your browser. No servers, no analytics, no tracking.
• ChatSweep talks only to the supported AI sites, using your own signed-in session — the same requests the sites make when you click their buttons.
• Payments are handled by ExtensionPay/Stripe; ChatSweep never sees your card.

If a supported site changes, ChatSweep stops and shows "This site changed. An update is coming." — it never deletes anything while in that state.

ChatSweep is an independent tool and is not affiliated with OpenAI, xAI, Anthropic, Google, DeepSeek, Perplexity or Microsoft.

## Assets in this folder
- icon-128.png — store icon
- promo-440x280.png — small promo tile
- screenshot-1.png … screenshot-5.png — 1280×800 screenshots
- src/ — HTML sources; re-render with `npm run assets`

## Privacy tab answers
- Single purpose: "Helps users clean up and organize their AI chat history on chatgpt.com, grok.com, claude.ai, gemini.google.com, chat.deepseek.com, perplexity.ai and copilot.com (also copilot.microsoft.com): select chats or set cleanup rules to delete, archive or export them in bulk, search chat titles across these sites, and bulk download/delete Grok Library media."
- storage: "Saves settings and Auto Clean rules (rules in sync storage), the weekly free-usage counter, a cleaned-chats counter, a local list of chat titles/dates/ids for cross-site search and rule previews, and a local error log. Nothing is sent to the developer."
- downloads: "Saves exported chats and Grok Library images/videos the user selected to their Downloads folder."
- Host permissions (grok.com, chatgpt.com, claude.ai, chat.deepseek.com, perplexity.ai / www.perplexity.ai, gemini.google.com, copilot.com / www.copilot.com / copilot.microsoft.com): "Needed to list the user's chats and perform the delete/archive/export the user requests, using the user's existing session on those sites."
- Remote code: No.
- Data collected: none of the categories. Tick the three certification boxes (no selling, no unrelated use, no creditworthiness).
- Privacy policy URL: https://jamesd1816.github.io/chatsweep/privacy.html
