// npm run smoke -> loads dist/chatsweep in Chromium against a MOCKED chatgpt.com (no real account touched)
// and checks select / archive / typed-delete / verify / free-limit / broken-site handling.
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { mkdtempSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';

const ext = resolve('dist/chatsweep');
const chats = Array.from({ length: 40 }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `Test chat ${i}`,
  update_time: (Date.now() - i * 864e5) / 1000, create_time: (Date.now() - i * 864e5) / 1000,
  is_archived: false, visible: true, pinned_time: i === 1 ? '2026-01-01' : null, gizmo_id: i === 2 ? 'g-p-abc' : null,
}));
let broken = false;

const ctx = await chromium.launchPersistentContext(mkdtempSync(resolve(tmpdir(), 'cs-')), {
  headless: true, channel: 'chromium',
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await ctx.route('https://extensionpay.com/**', r => r.abort());
await ctx.route('https://chatgpt.com/**', async route => {
  const req = route.request(), u = new URL(req.url()), p = u.pathname;
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  if (p === '/api/auth/session') return json({ accessToken: 't' });
  if (p === '/backend-api/conversations') {
    if (broken) return json({ weird: true });
    const off = +u.searchParams.get('offset'), lim = +u.searchParams.get('limit');
    const vis = chats.filter(c => c.visible && !c.is_archived);
    return json({ items: vis.slice(off, off + lim), total: vis.length });
  }
  const m = p.match(/^\/backend-api\/conversation\/(.+)$/);
  if (m) {
    const c = chats.find(x => x.id === m[1]);
    if (!c || !c.visible) return json({ detail: 'not found' }, 404);
    if (req.method() === 'PATCH') { Object.assign(c, JSON.parse(req.postData()).is_visible === false ? { visible: false } : { is_archived: true }); return json({ success: true }); }
    // short chats: one question + one answer; others have two exchanges
    return json({ title: c.title, is_archived: c.is_archived, current_node: c.short ? 'b' : 'd', mapping: {
      a: { message: { author: { role: 'user' }, content: { parts: ['Hello'] } }, parent: null },
      b: { message: { author: { role: 'assistant' }, content: { parts: ['Hi there'] } }, parent: 'a' },
      c: { message: { author: { role: 'user' }, content: { parts: ['More'] } }, parent: 'b' },
      d: { message: { author: { role: 'assistant' }, content: { parts: ['Sure'] } }, parent: 'c' } } });
  }
  return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body style="background:#fff"><h1>Mock ChatGPT</h1></body></html>' });
});

const page = await ctx.newPage();
await page.goto('https://chatgpt.com/');
const cs = (s, o) => page.locator('#chatsweep-root').locator(s, o);
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
const statusIs = async (re, t = 30000) => { try { await cs('.status').filter({ hasText: re }).waitFor({ timeout: t }); return true; } catch { return false; } };

await cs('[data-a="toggle"]').click();
await cs('ul li label').first().waitFor();
check(await cs('ul li').count() === 38, 'pinned + project chats hidden by default (38 of 40 shown)');

// select 3 with click + shift-click, archive
const boxes = cs('ul li input');
await boxes.nth(0).click(); await boxes.nth(2).click({ modifiers: ['Shift'] });
check((await cs('.cnt').textContent()).startsWith('3 selected'), 'shift-click range selects 3');
await cs('[data-a="archive"]').click();
await cs('.modal button', { hasText: 'Archive' }).click();
check(await statusIs(/Archive: 3 done/), 'archived 3 and verified');
check(chats.filter(c => c.is_archived).length === 3, 'server state: 3 archived');

// typed DELETE
await boxes.nth(0).click(); await boxes.nth(1).click();
await cs('[data-a="delete"]').click();
const del = cs('.modal .mb button', { hasText: 'Delete' });
check(await del.isDisabled(), 'Delete disabled until DELETE typed');
await cs('.modal input').fill('DELETE');
await del.click();
check(await statusIs(/Delete: 2 done/), 'deleted 2 and verified');
check(chats.filter(c => !c.visible).length === 2, 'server state: 2 deleted');

// free limit: 5 used, 20 left; select all and expect the limit dialog
await cs('[data-a="all"]').click();
await cs('[data-a="archive"]').click();
check(await cs('.modal h3', { hasText: 'Free weekly limit' }).isVisible(), 'free limit dialog appears');
check(await cs('.modal button', { hasText: 'Do 20' }).isVisible(), '20 left after 5 actions');
await cs('.modal button', { hasText: 'Cancel' }).click();

// keyword + age filter
await cs('[data-f="q"]').fill('chat 3');
check((await cs('ul li').count()) >= 1 && (await cs('ul li .t').allTextContents()).every(t => t.includes('chat 3')), 'keyword filter');
await cs('[data-f="q"]').fill('');
await cs('[data-f="days"]').fill('30');
check((await cs('ul li .t').allTextContents()).length === 10, 'older-than-30-days filter (chats 30-39)');

// Auto Clean: locked for free users
await cs('[data-f="days"]').fill('');
await cs('[data-a="autoclean"]').click();
check(await cs('.modal h3', { hasText: 'ChatSweep Pro' }).isVisible(), 'Auto Clean shows paywall for free users');
await cs('.modal button', { hasText: 'Not now' }).click();

// Auto Clean as Pro: protect wins, platform-limited rule ignored, preview + cancel + confirm
const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
await sw.evaluate(() => Promise.all([
  // a key makes ExtPay try the (blocked) server, so the background falls back to this cached Pro status
  chrome.storage.local.set({ proCache: { paid: true, at: Date.now() }, extensionpay_api_key: 'test' }),
  chrome.storage.sync.set({ extensionpay_api_key: 'test', autoClean: { autoRun: false, rules: [
    { id: 'p', type: 'protect', words: ['chat 35'], pinned: true, project: true },
    { id: 'o', type: 'olderThan', days: 30 },
    { id: 'c', type: 'titleHas', words: ['chat 1'], platforms: ['claude'] },
    { id: 'x', type: 'keepNewest', n: 1, enabled: false },
  ] } }),
]));
await cs('[data-a="autoclean"]').click();
const acTitle = cs('.modal h3', { hasText: 'Auto Clean: delete 9 chats' });
check(await acTitle.waitFor({ timeout: 10000 }).then(() => true, () => false), 'preview shows 9 chats (10 old, 1 protected)');
const rows = await cs('.modal .ml .t').allTextContents();
check(rows.length === 9 && !rows.includes('Test chat 35'), 'preview lists exactly the 9, protected chat not listed');
check(await cs('.modal button', { hasText: 'Export before deleting' }).isVisible(), 'Export before deleting offered');
await cs('.modal button', { hasText: 'Cancel' }).click();
check(await statusIs(/Nothing was deleted/) && chats.filter(c => !c.visible).length === 2, 'cancel deletes nothing');
await cs('[data-a="autoclean"]').click();
await acTitle.waitFor({ timeout: 10000 });
await cs('.modal button', { hasText: 'Delete 9 chats' }).click();
check(await statusIs(/Auto Clean: 9 done/, 60000), 'Auto Clean deleted 9 and verified');
check(chats.filter(c => !c.visible).length === 11 && chats.find(c => c.title === 'Test chat 35').visible, 'server state: 11 deleted, protected chat kept');

// v1.3: junk rules + always export first (Obsidian/Notion style), cleaned counter, search page, site check
const D = 864e5, ago = d => (Date.now() - d * D) / 1000;
const junk = (n, title, days, short) => ({ id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`, title,
  update_time: ago(days), create_time: ago(days), is_archived: false, visible: true, short });
chats.push(junk(1, 'New chat', 2), junk(2, 'New chat', 0.01), junk(3, 'Dup', 3), junk(4, 'Dup', 5), junk(5, 'Quick q', 4, true));
await sw.evaluate(() => chrome.storage.sync.set({ autoClean: { mode: 'off', exportFirst: true, exportStyle: 'notes', rules: [
  { id: 'p', type: 'protect', pinned: true, project: true, words: [] },
  { id: 'j', type: 'junk', untitled: true, short: true, dupes: true },
] } }));
await cs('[data-a="autoclean"]').click();
const jt = cs('.modal h3', { hasText: 'Auto Clean: delete 3 chats' });
check(await jt.waitFor({ timeout: 60000 }).then(() => true, () => false), 'junk preview: 3 chats (old untitled, older duplicate, one-message)');
const jrows = await cs('.modal .ml .t').allTextContents();
check(jrows.sort().join('|') === 'Dup|New chat|Quick q', 'junk preview lists Dup, New chat, Quick q');
check(!(await cs('.modal button', { hasText: 'Export before deleting' }).count()), 'export-first: no separate export button');
const dl = page.waitForEvent('download', { timeout: 60000 });
await cs('.modal button', { hasText: 'Export & delete 3 chats' }).click();
const zipPath = await (await dl).path();
const z = await JSZip.loadAsync(readFileSync(zipPath));
const names = Object.keys(z.files).filter(n => n.endsWith('.md'));
const md = names.length ? await z.file(names[0]).async('string') : '';
check(names.length === 3 && names.every(n => n.startsWith('ChatGPT/20')) && md.startsWith('---\ntitle:') && md.includes('tags: [ai-chat, chatgpt]'), 'notes ZIP: 3 files in ChatGPT/<month>/ with properties');
check(await statusIs(/Auto Clean: 3 done/, 60000), 'export-first then deleted 3');
check(chats.find(c => c.id.endsWith('9000-000000000002')).visible && chats.find(c => c.id.endsWith('9000-000000000003')).visible && chats.filter(c => c.id.includes('9000') && !c.visible).length === 3, 'recent "New chat" and newest Dup kept');
const st = await sw.evaluate(() => chrome.storage.local.get('stats'));
check(st.stats && st.stats.total === 17, `cleaned counter = 17 (3 archived + 2 + 9 + 3 deleted), got ${st.stats && st.stats.total}`);
const extId = sw.url().split('/')[2];
const sp = await ctx.newPage();
await sp.goto(`chrome-extension://${extId}/search.html?q=dup`);
check(await sp.locator('#count', { hasText: /^1 chat$/ }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'search page finds the remaining Dup');
check((await sp.locator('#list a').first().getAttribute('href')).startsWith('https://chatgpt.com/c/'), 'search result links to the chat');
await sp.close();
await cs('[data-a="sitecheck"]').click();
check(await cs('.modal h3', { hasText: 'Site check: ChatGPT looks OK' }).waitFor({ timeout: 30000 }).then(() => true, () => false), 'site check passes on healthy site');
check((await cs('.modal p').textContent()).includes('Nothing was changed'), 'site check is read-only');
await cs('.modal button', { hasText: 'Close' }).click();

// broken site: list returns unexpected shape -> banner, delete disabled
broken = true;
await cs('[data-a="refresh"]').click();
check(await cs('.banner', { hasText: 'This site changed' }).isVisible({ timeout: 5000 }).catch(() => false) || await cs('.banner', { hasText: 'This site changed' }).waitFor({ timeout: 5000 }).then(() => true, () => false), 'broken banner shown');
check(await cs('[data-a="delete"]').isDisabled(), 'delete disabled while broken');

await ctx.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
