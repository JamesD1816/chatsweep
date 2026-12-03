# Manual test checklist

Use **throwaway test accounts** on each AI site (ChatGPT, Grok, Claude, Gemini, DeepSeek, Perplexity, Copilot) — never your real history.
Load the extension unpacked first (SETUP.md step 2). If anything fails, open the ChatSweep popup → "Copy error log" and give it to Claude Code.

Automatic check (fake ChatGPT, no account needed): `npm run build && npm run smoke` → should print `ALL PASSED`.

## Full test on ChatGPT and Grok (do ChatGPT first, then Grok)

Setup
- [ ] Create 10 throwaway chats titled "Test 1" … "Test 10" (one short message each).
- [ ] Pin one of them. On Grok, also create a Project with 1 chat in it. On ChatGPT, create a Project with 1 chat.
- [ ] Open the site, click **ChatSweep** (bottom-right). The list loads with your chats.
- [ ] The pinned chat and the Project chat are **not** in the list. Tick "Include pinned & Project chats" → they appear with a tag. Untick it again.
- [ ] Works in both light and dark theme (switch the site's theme, reopen the panel).

Select & filter
- [ ] Type `Test` in the keyword box → only test chats show.
- [ ] Click one checkbox, then shift-click another 4 rows down → 5 selected.
- [ ] "Select all visible" ticks everything shown; clicking again clears it.
- [ ] "Older than 1 days" → today's chats disappear from the list.

Archive (ChatGPT only — Grok has no Archive button)
- [ ] Select 5 → **Archive** → confirm. Progress bar moves ~1 chat every 1–2 s.
- [ ] Status says "Archive: 5 done". In ChatGPT Settings → Archived chats, the 5 are there.
- [ ] Popup shows 5 fewer free actions left.

Delete
- [ ] Select 5 → **Delete**. The Delete button stays greyed out until you type `DELETE`.
- [ ] Type DELETE → confirm. Press **Pause** midway → it stops; **Resume** → it continues.
- [ ] Status says "Delete: 5 done". Refresh the site: the chats are gone from the sidebar.
- [ ] Start another delete and press **Stop** → it stops after the current chat.

Export
- [ ] Open one chat. **Export → Markdown** downloads a `.md` file with both sides of the conversation.
- [ ] **Export → PDF** opens a clean page and the print dialog; "Save as PDF" works.
- [ ] (Free) **ZIP of selected** shows the Upgrade box.

Free limit
- [ ] Keep archiving/deleting test chats until 25 actions have been used this week (popup shows 0 / 25).
      Tip: create more throwaway chats, or count what you already used above.
- [ ] Next Delete/Archive shows "You've used your 25 free bulk actions for this week" + Upgrade.
- [ ] If you select more than you have left, you're offered "Do N" for the remaining number.

Pro (ExtensionPay test mode, card 4242 4242 4242 4242)
- [ ] Upgrade → pay → popup shows "Pro", panel footer shows "Pro · unlimited".
- [ ] ZIP of 3 selected chats downloads; each chat has a `.md` and a `.json`.
- [ ] Grok: **Library** tab lists your Imagine images/videos. Filter Images / Videos / dates works.
- [ ] Grok Library: select a few → **Download** → files appear in `Downloads/ChatSweep/Grok Library <date>/`.
- [ ] Grok Library: select 1 → **Delete** → type DELETE → it disappears from Grok.
- [ ] ChatGPT: popup → turn on Weekly cleanup with "1 day". Reload chatgpt.com, wait 20 s → chats older than 1 day get archived (pinned/Project untouched).

Safety
- [ ] Sign out of the site, open the panel → "Please sign in to … first", nothing is deleted.
- [ ] (Optional) Turn off Wi-Fi mid-delete → it stops after 3 failures and shows "This site changed. An update is coming." Delete stays disabled until you click ↻.

## Quick test on the new sites (Claude, Gemini, DeepSeek, Perplexity, Copilot)

Signed in with a throwaway account, on each site:
- [ ] Click **ChatSweep** → the list loads with your chats.
- [ ] Keyword box and "Older than N days" filter the list correctly.
- [ ] Open one chat → **Export → Markdown** and **Export → PDF** work. (Pro) **ZIP of selected** downloads.
- [ ] Select 1 test chat → **Delete** → type DELETE → it's gone after refreshing the site.
      **Gemini:** Delete should now work. Delete one throwaway chat and confirm it disappears from
      ChatSweep's list and from Gemini's own sidebar after refreshing. (Each Gemini delete takes a few
      seconds longer because ChatSweep re-loads the whole chat list to check it.)

## Auto Clean (v1.2.0, Pro)

Use a test Chrome profile and an account with throwaway chats.
- [ ] Free plan: the bar shows **Auto Clean 🔒**; clicking it shows the Pro upgrade box. The rules page (popup → **Edit rules**) is greyed out with an Upgrade button.
- [ ] Pro: popup → **Edit rules** → add *Protect* (a word in one test chat's title, plus pinned), and *Delete chats older than X days* limited to one site. Rules survive closing and reopening the page.
- [ ] On that site press **Auto Clean**: the preview lists exactly the chats you expect, with a count; the protected chat is not listed. **Cancel** deletes nothing.
- [ ] **Export before deleting** downloads a ZIP, then the same preview comes back. **Delete N chats** deletes them; refresh the site to confirm.
- [ ] On a site the rule doesn't cover, Auto Clean says nothing to delete (or asks you to set up rules).
- [ ] Turn on **Clean automatically when I open this site**, reload the site: after ~6 s the preview opens by itself and still waits for your click. **Not now** stops it asking on that site for 12 hours.
- [ ] Popup → **Run Auto Clean** on a supported site opens the same preview; on any other tab it says to open a supported site.

## Live-site check (v1.3.0) — do this first on each site

On each of the 7 sites, signed in: click the ChatSweep icon → **Check this site**. It reads the chat list and opens your newest chat, changes nothing, and shows OK / CHECK / FAIL lines. When you've done all of them, popup → **Copy site checks** and paste the result to Claude. Then, on each site, delete one throwaway chat with the normal **Delete** button to test delete.

## v1.3.0 additions
- [ ] Rules & settings → **Add recommended rules** adds 3 rules; each delete rule shows "Would delete now: N on …" once you've opened that site.
- [ ] Junk rule: an old "New chat", an older copy of a duplicate title and a one-question chat show in the preview; anything used today does not. The open chat is never listed.
- [ ] **Always export before deleting** on: the button reads "Export & delete N"; a ZIP downloads, then the chats are deleted.
- [ ] Export style **Notes for Obsidian / Notion**: the ZIP has folders like `ChatGPT/2026-11/` with properties at the top of each note.
- [ ] Popup search box → Enter opens the search page with results from every site you've opened; links open the right chat.
- [ ] After deleting, the popup shows "N AI chats cleaned so far".

## Not verified yet (important)

I couldn't open the real sites while building, so these site requests are based on how the sites worked as far as I know, and they still need checking. The list above tests all of them. Flag anything that fails:
- ChatGPT: list `/backend-api/conversations`, delete/archive `PATCH /backend-api/conversation/<id>`, pinned and Project detection.
- Grok: list `/rest/app-chat/conversations`, delete `/rest/app-chat/conversations/soft/<id>`, Project detection via `/rest/workspaces`, chat export (`response-node` + `load-responses`).
- Grok Library: `/rest/media/post/list` + `/rest/media/post/delete`, and `/rest/assets`. **This is the least certain part.**
- Gemini: delete RPC `GzXR5e` with payload `[chatId]`, verified by re-listing chats (`MaZiqc`, pinned + unpinned).
