# ChatSweep – setup guide for James

Plain-English steps, in order. You don't need to write any code.
"Terminal" below means PowerShell opened in the `chatsweep` folder.

---

## 1. Build the extension

```
npm install
npm run build
```

This makes:
- `dist/chatsweep/` – the unpacked extension (for testing)
- `dist/chatsweep.zip` – upload this to Chrome Web Store and Edge
- `dist/chatsweep-firefox.zip` – upload this to Firefox

Other commands: `npm run smoke` (automatic test against a fake ChatGPT, touches no real account), `npm run assets` (re-draws icons and store images).

## 2. Load it in Chrome to test

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** (top-right switch).
3. Click **Load unpacked** and pick the folder `dist\chatsweep`.
4. Pin the ChatSweep icon (puzzle piece → pin).
5. Open any supported site, signed in: chatgpt.com, grok.com, claude.ai, gemini.google.com, chat.deepseek.com, perplexity.ai or copilot.microsoft.com. A **ChatSweep** bar appears bottom-right.
6. After every `npm run build`, click the ↻ reload arrow on the ChatSweep card in `chrome://extensions`, then refresh the AI site's tab.

Then follow **TESTING.md** with throwaway test accounts.

## 3. ExtensionPay + Stripe (payments)

1. Go to https://extensionpay.com and sign up (free; they take a small % of sales).
2. Click **Add extension**. For the extension id, type `chatsweep`.
   - If `chatsweep` is taken, pick another (e.g. `chatsweep-pro`) and change ONE line:
     `src/background.js` → `const EXTPAY_ID = 'chatsweep';` → your id. Then `npm run build` again.
3. In ExtensionPay, **Connect Stripe** and follow Stripe's sign-up (bank account, ID check).
4. Create two plans:
   - **Monthly**: $4.99, recurring every month.
   - **Lifetime**: $29.99, one-time.
5. The "7-day pass" ($2.99) is **not included**: ExtensionPay one-time payments unlock Pro forever and it has no built-in expiry, so a 7-day pass can't be done cleanly. Skip it for v1.
6. Test: in ExtensionPay turn on test mode, click **Upgrade** in the extension, pay with Stripe's test card `4242 4242 4242 4242`, any future date, any CVC. The popup should switch to "Pro".

## 4. Publish on the Chrome Web Store

1. Go to https://chrome.google.com/webstore/devconsole and pay the one-time **$5** developer fee.
2. **New item** → upload `dist/chatsweep.zip`.
3. **Store listing** tab – copy from `store/listing.md`:
   - Title, short and long description.
   - Category: Productivity.
   - Icon: `store/icon-128.png`. Screenshots: `store/screenshot-1.png` … `-5.png`. Small promo tile: `store/promo-440x280.png`.
   - Website: `https://jamesd1816.github.io/chatsweep/`
   - Support: `https://jamesd1816.github.io/chatsweep/support.html`
4. **Privacy** tab – paste the answers from the bottom of `store/listing.md`:
   - Single purpose description.
   - A justification for each permission (`storage`, `downloads`, host permissions).
   - "Are you using remote code?" → **No**.
   - Data usage: tick **nothing** in the data-type list, then tick the three certification boxes.
   - Privacy policy URL: `https://jamesd1816.github.io/chatsweep/privacy.html`
5. **Distribution**: Public, all regions. Price: free (payments go through ExtensionPay).
6. **Submit for review**. Review usually takes 1–7 days. Reviewers may ask why it needs access to the 7 AI sites; the justification text covers it.

## 5. Microsoft Edge Add-ons (free)

1. https://partner.microsoft.com/dashboard/microsoftedge → sign up (free).
2. **Create new extension** → upload the same `dist/chatsweep.zip`.
3. Re-use the listing text, images and privacy URL. Submit.

## 6. Firefox Add-ons (free)

1. https://addons.mozilla.org/developers → sign in → **Submit a New Add-on** → "On this site".
2. Upload `dist/chatsweep-firefox.zip`.
3. If asked for source code: upload a zip of this whole folder **without** `node_modules` and `dist`, and say "run `npm install` then `npm run build`".
4. Re-use the listing text. Submit.

## 7. Before you submit: fill in the placeholders

- `docs/support.html`: replace `SUPPORT_EMAIL` (twice) with a support email address. A new free address just for ChatSweep is a good idea, so your personal email isn't public.
- `docs/index.html`: once the store pages are live, replace the three `href="#"` install links.

## 8. When a site changes (it will)

The AI sites (ChatGPT, Grok, Claude, Gemini, DeepSeek, Perplexity, Copilot) change their websites often. When ChatSweep shows "This site changed. An update is coming.":
1. Ask Claude Code: "<Site> changed. Open the site, check the network requests, and fix `src/adapters/<site>.js`." All site-specific bits are in `src/adapters/` (one file per site).
2. Bump `"version"` in `src/manifest.json` (e.g. 1.0.0 → 1.0.1), `npm run build`, upload the new zip in each store.

## GitHub & website

- Code: private repo `JamesD1816/chatsweep`.
- Website: GitHub Pages serves the `docs/` folder at https://jamesd1816.github.io/chatsweep/.
- **Note:** GitHub Pages on a *private* repo needs a paid GitHub plan (Pro, $4/month). Options: upgrade, or make the repo public (no secrets are in it), or put just the `docs/` folder in a separate public repo.
