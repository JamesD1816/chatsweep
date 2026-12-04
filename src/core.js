// ChatSweep content script: floating toolbar, chat list, paced queue, limits, export.
// Site-specific code is in adapters/*.js (window.ChatSweepAdapter).
(() => {
  'use strict';
  if (window.__chatsweep) return;
  window.__chatsweep = true;
  const A = window.ChatSweepAdapter;
  if (!A) return;
  const R = window.ChatSweepRules; // Auto Clean rules (rules.js)

  const FREE_LIMIT = 25, WEEK = 7 * 864e5, DAY = 864e5;
  const GUIDE = 'https://jamesd1816.github.io/chatsweep/';
  const BROKEN = 'This site changed. An update is coming.';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const pace = () => sleep(1000 + Math.random() * 1000); // 1 item every 1–2 s
  const get = async k => (await chrome.storage.local.get(k))[k];
  const set = (k, v) => chrome.storage.local.set({ [k]: v });
  const send = msg => chrome.runtime.sendMessage(msg);
  // After ChatSweep is updated or reloaded, bars in tabs opened before it can't save or check Pro any more.
  const alive = () => { try { return !!chrome.runtime.id; } catch { return false; } };
  function stale() {
    if (alive()) return false;
    S.broken = true; setBanner('ChatSweep was updated. Refresh this page (F5) to keep using it.', true); updateButtons();
    return true;
  }
  const fmtDate = t => t ? new Date(t).toLocaleDateString() : '';
  const today = () => new Date().toISOString().slice(0, 10);
  const slug = s => (s || 'untitled').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'untitled';

  // ---------- storage helpers ----------
  async function logError(where, err) {
    const log = (await get('errorLog')) || [];
    log.push({
      t: new Date().toISOString(), site: A.id, where,
      msg: String((err && err.message) || err).slice(0, 300),
      status: err && err.status, path: location.pathname.replace(/[0-9a-zA-Z-]{16,}/g, ':id'),
    });
    await set('errorLog', log.slice(-50));
    console.warn('[ChatSweep]', where, err);
  }
  let pro = null;
  async function isPro(fresh) {
    if (pro !== null && !fresh) return pro;
    try { const r = await send({ type: 'getUser', fresh }); pro = !!(r && r.paid); } catch { if (pro === null) pro = false; }
    return pro;
  }
  const recentUse = async () => ((await get('usage')) || []).filter(t => Date.now() - t < WEEK);
  async function usageLeft() { return (await isPro()) ? Infinity : Math.max(0, FREE_LIMIT - (await recentUse()).length); }
  async function recordUse() { const u = await recentUse(); u.push(Date.now()); await set('usage', u); }
  async function addStat() {
    const st = (await get('stats')) || { total: 0, sites: {} };
    st.total = (st.total || 0) + 1; st.sites = st.sites || {}; st.sites[A.id] = (st.sites[A.id] || 0) + 1;
    await set('stats', st);
  }
  // Compact copy of this site's chat list for the search page and the rule match counts. Stays on this device.
  async function cacheList(chats) {
    try {
      const all = (await get('acCache')) || {};
      all[A.id] = { at: Date.now(), chats: chats.filter(c => !c.archived).slice(0, 5000).map(c => ({
        id: c.id, t: String(c.title || '').slice(0, 150), u: c.updated || 0, ...(c.pinned ? { p: 1 } : {}), ...(c.project ? { j: 1 } : {}) })) };
      await set('acCache', all);
    } catch (e) { logError('cache', e); }
  }

  // ---------- state ----------
  const S = {
    tab: 'chats', chats: [], media: [], selected: new Set(), last: null,
    broken: false, busy: false, paused: false, stopped: false, loaded: { chats: false, library: false },
  };

  // ---------- UI ----------
  const host = document.createElement('div');
  host.id = 'chatsweep-root';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
:host{all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483646;font:13px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
 --bg:#fff;--fg:#1d1f23;--mut:#6b7280;--bd:#e3e5e8;--hov:#f3f4f6;--acc:#0f766e;--accfg:#fff;--red:#b42318;--sh:0 8px 30px rgba(0,0,0,.15)}
:host(.dark){--bg:#1f2125;--fg:#eceef1;--mut:#9aa0a8;--bd:#34373d;--hov:#2a2d32;--acc:#2dd4bf;--accfg:#05201d;--red:#f97066;--sh:0 8px 30px rgba(0,0,0,.5)}
*{box-sizing:border-box;font:inherit;color:inherit}
.wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.bar,.panel,.modal>div{background:var(--bg);color:var(--fg);border:1px solid var(--bd);border-radius:12px;box-shadow:var(--sh)}
.bar{display:flex;gap:2px;padding:4px;align-items:center}
button{cursor:pointer;border:0;background:none;padding:6px 9px;border-radius:8px;color:var(--fg)}
button:hover:not(:disabled){background:var(--hov)}button:disabled{opacity:.4;cursor:not-allowed}
.brand{font-weight:650;color:var(--acc)}
.pri{background:var(--acc);color:var(--accfg)!important}.pri:hover:not(:disabled){background:var(--acc);filter:brightness(1.08)}
.danger{color:var(--red)!important}
.up{border:1px solid var(--acc);color:var(--acc)!important}
.panel{width:380px;max-height:70vh;display:flex;flex-direction:column;overflow:hidden}
.banner{background:#fef3c7;color:#7a4b00;padding:8px 12px;font-weight:600}
.banner.err{background:#fde8e8;color:#9b1c1c}
.tabs{display:flex;border-bottom:1px solid var(--bd)}.tabs button{flex:1;border-radius:0;padding:9px}.tabs .on{box-shadow:inset 0 -2px var(--acc);font-weight:600}
.f{display:flex;flex-wrap:wrap;gap:6px 10px;padding:8px 12px;border-bottom:1px solid var(--bd);align-items:center}
input[type=search],input[type=number],input[type=date],select,input[type=text]{background:var(--bg);border:1px solid var(--bd);border-radius:7px;padding:5px 7px}
input[type=search]{flex:1;min-width:140px}input[type=number]{width:58px}
.lh{display:flex;gap:8px;align-items:center;padding:6px 12px;color:var(--mut)}.lh .cnt{margin-left:auto}
ul{list-style:none;margin:0;padding:0 4px;overflow:auto;flex:1;min-height:80px}
li label{display:flex;gap:8px;align-items:center;padding:5px 8px;border-radius:7px;cursor:pointer}li label:hover{background:var(--hov)}
li .t{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}li .d{color:var(--mut);font-size:12px}
.tag{font-size:11px;border:1px solid var(--bd);border-radius:5px;padding:0 4px;color:var(--mut)}
li img{width:36px;height:36px;object-fit:cover;border-radius:5px;background:var(--hov)}
.vid{width:36px;height:36px;display:grid;place-items:center;border-radius:5px;background:var(--hov)}
.prog{padding:8px 12px;border-top:1px solid var(--bd);display:flex;gap:8px;align-items:center}
.pb{flex:1;height:6px;background:var(--hov);border-radius:3px;overflow:hidden}.pb i{display:block;height:100%;width:0;background:var(--acc);transition:width .3s}
.foot{padding:7px 12px;border-top:1px solid var(--bd);color:var(--mut);display:flex;gap:8px}.foot a{color:var(--acc)}
.status{padding:4px 12px;color:var(--mut);min-height:22px}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.35);display:grid;place-items:center}
.modal>div{width:360px;padding:18px}.modal h3{margin:0 0 8px;font-size:15px;font-weight:650}.modal p{margin:0 0 12px;color:var(--mut);white-space:pre-line}
.modal>div.wide{width:460px;max-width:94vw}
.ml{max-height:260px;overflow:auto;border:1px solid var(--bd);border-radius:8px;margin:0 0 12px;padding:4px}
.ml div{display:flex;gap:8px;padding:3px 6px;border-radius:6px}.ml div:nth-child(odd){background:var(--hov)}
.ml .t{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.ml .d{color:var(--mut);font-size:12px;white-space:nowrap}
.pri.del{background:var(--red);color:#fff!important}
.modal input{width:100%;margin-bottom:12px}.mb{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
[hidden]{display:none!important}
</style>
<div class="wrap">
 <div class="panel" hidden>
  <div class="banner" hidden></div>
  <div class="tabs"><button data-tab="chats" class="on">Chats</button><button data-tab="library" hidden>Library</button></div>
  <div class="f fc">
   <input type="search" data-f="q" placeholder="Filter by title keyword">
   <label>Older than <input type="number" min="0" data-f="days" placeholder="–"> days</label>
   <label><input type="checkbox" data-f="prot"> Include pinned &amp; Project chats</label>
  </div>
  <div class="f fl" hidden>
   <select data-f="lt"><option value="">Images &amp; videos</option><option value="image">Images</option><option value="video">Videos</option></select>
   <label>From <input type="date" data-f="from"></label><label>To <input type="date" data-f="to"></label>
  </div>
  <div class="lh"><label><input type="checkbox" data-a="all"> Select all visible</label><span class="cnt"></span><button data-a="refresh" title="Reload list">↻</button></div>
  <ul></ul>
  <div class="status"></div>
  <div class="prog" hidden><div class="pb"><i></i></div><span class="pt"></span><button data-a="pause">Pause</button><button data-a="stop" class="danger">Stop</button></div>
  <div class="foot"><span class="use"></span><span style="margin-left:auto"><button data-a="sitecheck" title="Read-only test of ChatSweep on this site" style="padding:0;color:var(--acc)">Site check</button> · <a href="${GUIDE}" target="_blank" rel="noopener">Guide</a></span></div>
 </div>
 <div class="bar">
  <button class="brand" data-a="toggle" title="Show / hide ChatSweep">ChatSweep</button>
  <span class="bb">
   <button data-a="select">Select</button><button data-a="filter">Filter</button>
   <button data-a="archive">Archive</button><button data-a="delete" class="danger">Delete</button>
   <button data-a="export">Export</button><button data-a="autoclean" title="Delete chats by your Auto Clean rules (Pro)">Auto Clean</button><button data-a="upgrade" class="up">Upgrade</button>
  </span>
 </div>
</div>
<div class="modal" hidden><div><h3></h3><p></p><div class="ml" hidden></div><input type="text" hidden><div class="mb"></div></div></div>`;

  const $ = s => root.querySelector(s);
  const panel = $('.panel'), list = $('ul'), banner = $('.banner');
  const f = n => $(`[data-f="${n}"]`);

  function applyTheme() {
    let dark = null;
    for (const el of [document.body, document.documentElement]) {
      const c = el && getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
      if (c && (c.length < 4 || +c[3] > 0)) { dark = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 128; break; }
    }
    if (dark === null) dark = document.documentElement.classList.contains('dark') || matchMedia('(prefers-color-scheme: dark)').matches;
    host.classList.toggle('dark', dark);
  }

  const status = t => { $('.status').textContent = t || ''; };
  function setBanner(text, err) { banner.hidden = !text; banner.textContent = text || ''; banner.classList.toggle('err', !!err); }
  function setBroken(e) {
    S.broken = true;
    setBanner(BROKEN, true);
    updateButtons();
    if (e) logError('broken', e);
  }

  async function refreshUsage() {
    const p = await isPro();
    $('[data-a="upgrade"]').hidden = p;
    $('[data-a="autoclean"]').textContent = p ? 'Auto Clean' : 'Auto Clean 🔒';
    $('.use').textContent = p ? 'Pro · unlimited' : `Free · ${await usageLeft()} of ${FREE_LIMIT} bulk actions left this week`;
  }

  // Adapter capability flags (default true): canDelete, canExport. Library actions are unaffected.
  const NOT_SUPPORTED = `Not supported on ${A.name} yet`;
  const canDelete = A.canDelete !== false, canExport = A.canExport !== false;

  function updateButtons() {
    const lib = S.tab === 'library';
    $('[data-a="archive"]').hidden = lib || !A.canArchive;
    $('[data-a="archive"]').disabled = S.broken || S.busy;
    const del = $('[data-a="delete"]'), noDel = !lib && !canDelete;
    del.disabled = S.broken || S.busy || noDel;
    del.title = noDel ? NOT_SUPPORTED : '';
    const ac = $('[data-a="autoclean"]');
    ac.hidden = lib || !canDelete;
    ac.disabled = S.broken || S.busy;
    const exp = $('[data-a="export"]'), noExp = !lib && !canExport;
    exp.textContent = lib ? 'Download' : 'Export';
    exp.disabled = S.busy || (lib && S.broken) || noExp;
    exp.title = noExp ? NOT_SUPPORTED : '';
  }

  // ---------- modal ----------
  // list: optional rows [{ t, d }] shown in a scrolling box (Auto Clean preview).
  function modal({ title, text, input, buttons, list }) {
    const m = $('.modal');
    m.querySelector('h3').textContent = title;
    m.querySelector('p').textContent = text || '';
    const ml = m.querySelector('.ml'); ml.textContent = ''; ml.hidden = !list;
    m.firstElementChild.classList.toggle('wide', !!list);
    for (const row of list || []) {
      const d = document.createElement('div'), t = document.createElement('span'), w = document.createElement('span');
      t.className = 't'; t.textContent = t.title = row.t; w.className = 'd'; w.textContent = row.d || '';
      d.append(t, w); ml.append(d);
    }
    const inp = m.querySelector('input');
    inp.hidden = !input; inp.value = ''; inp.placeholder = input ? `Type ${input}` : '';
    const mb = m.querySelector('.mb'); mb.textContent = '';
    m.hidden = false;
    return new Promise(res => {
      const done = v => { m.hidden = true; ml.textContent = ''; res(v); };
      for (const [label, value, cls] of buttons) {
        const b = document.createElement('button');
        b.textContent = label; if (cls) b.className = cls;
        if (input && value === 'ok') { b.disabled = true; inp.oninput = () => { b.disabled = inp.value.trim() !== input; }; }
        b.onclick = () => done(value);
        mb.append(b);
      }
      if (input) setTimeout(() => inp.focus(), 0);
    });
  }
  async function paywall(reason) {
    if (stale()) return; // a leftover bar can't reach ChatSweep: say refresh, not upgrade
    const v = await modal({
      title: 'ChatSweep Pro',
      text: `${reason}\n\nPro: unlimited bulk actions, Auto Clean rules (junk, schedule, export-first), ZIP and Obsidian/Notion export, Grok Library download & delete, weekly auto-archive.\n$4.99/month or $29.99 once.`,
      buttons: [['Not now', ''], ['Upgrade', 'up', 'pri']],
    });
    if (v === 'up') send({ type: 'upgrade' }).catch(() => stale());
  }

  // ---------- list ----------
  function visible() {
    if (S.tab === 'library') {
      const t = f('lt').value, from = f('from').valueAsNumber, to = f('to').valueAsNumber;
      return S.media.filter(m => (!t || m.type === t) && (!from || m.created >= from) && (!to || m.created < to + DAY));
    }
    const q = f('q').value.trim().toLowerCase(), days = +f('days').value, prot = f('prot').checked;
    return S.chats.filter(c => !c.archived && (prot || (!c.pinned && !c.project)) &&
      (!q || c.title.toLowerCase().includes(q)) && (!days || (c.updated && c.updated < Date.now() - days * DAY)));
  }

  function render() {
    const items = visible();
    const ids = new Set(items.map(x => x.id));
    for (const id of [...S.selected]) if (!ids.has(id)) S.selected.delete(id); // only act on what's visible
    const scroll = list.scrollTop;
    list.textContent = '';
    const frag = document.createDocumentFragment();
    items.forEach((x, i) => {
      const li = document.createElement('li'), lb = document.createElement('label'), cb = document.createElement('input');
      cb.type = 'checkbox'; cb.dataset.i = i; cb.checked = S.selected.has(x.id);
      lb.append(cb);
      if (S.tab === 'library') {
        if (x.type === 'image') { const im = document.createElement('img'); im.loading = 'lazy'; im.src = x.url; im.alt = ''; lb.append(im); }
        else { const v = document.createElement('span'); v.className = 'vid'; v.textContent = '▶'; lb.append(v); }
      }
      const t = document.createElement('span'); t.className = 't';
      t.textContent = S.tab === 'library' ? (x.name || (x.type === 'video' ? 'Video' : 'Image')) : x.title;
      t.title = t.textContent;
      lb.append(t);
      if (x.pinned) { const g = document.createElement('span'); g.className = 'tag'; g.textContent = 'pinned'; lb.append(g); }
      if (x.project) { const g = document.createElement('span'); g.className = 'tag'; g.textContent = 'project'; lb.append(g); }
      const d = document.createElement('span'); d.className = 'd'; d.textContent = fmtDate(x.updated || x.created); lb.append(d);
      li.append(lb); frag.append(li);
    });
    list.append(frag);
    list.scrollTop = scroll;
    if (!items.length) { const li = document.createElement('li'); li.className = 'status'; li.textContent = S.loaded[S.tab] ? 'Nothing matches.' : 'Loading…'; list.append(li); }
    $('[data-a="all"]').checked = items.length > 0 && items.every(x => S.selected.has(x.id));
    $('.cnt').textContent = `${S.selected.size} selected · ${items.length} shown`;
  }

  list.addEventListener('click', e => {
    const cb = e.target.closest('input[type=checkbox]');
    if (!cb) return;
    const items = visible(), i = +cb.dataset.i;
    if (e.shiftKey && S.last !== null) {
      const [a, b] = [Math.min(S.last, i), Math.max(S.last, i)];
      for (let k = a; k <= b; k++) cb.checked ? S.selected.add(items[k].id) : S.selected.delete(items[k].id);
    } else cb.checked ? S.selected.add(items[i].id) : S.selected.delete(items[i].id);
    S.last = i;
    render();
  });

  async function load(tab = S.tab) {
    if (stale()) return;
    status('Loading…');
    try {
      if (tab === 'library') S.media = await A.library.list();
      else {
        S.chats = await A.listChats();
        cacheList(S.chats);
        if (A.id === 'grok' && A.projectDetection === false && !S.broken)
          setBanner('Could not read your Grok Projects. Chats inside Projects may not be marked — check before deleting.');
      }
      S.loaded[tab] = true;
      if (!S.broken && !(A.id === 'grok' && A.projectDetection === false)) setBanner('');
      status('');
    } catch (e) {
      if (e.auth) { setBanner(`Please sign in to ${A.name} first.`, true); status(''); logError('load', e); }
      else setBroken(e);
      S.loaded[tab] = true;
    }
    render();
  }

  function setTab(t) {
    S.tab = t; S.selected.clear(); S.last = null;
    root.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $('.fc').hidden = t !== 'chats'; $('.fl').hidden = t !== 'library';
    updateButtons();
    if (!S.loaded[t]) load(t); else render();
  }

  function openPanel(focus) {
    applyTheme();
    if (panel.hidden) {
      panel.hidden = false;
      if (stale()) return;
      isPro(true).then(refreshUsage);
      if (!S.loaded[S.tab]) load();
    }
    if (focus) setTimeout(() => focus.focus(), 0);
  }

  // ---------- paced queue ----------
  async function runQueue(items, label, doOne, verifyOne, countUse, stat) {
    S.busy = true; S.paused = false; S.stopped = false;
    updateButtons();
    const prog = $('.prog'), bar = $('.pb i'), pt = $('.pt');
    prog.hidden = false; $('[data-a="pause"]').textContent = 'Pause';
    let done = 0, failed = 0, streak = 0;
    for (let i = 0; i < items.length; i++) {
      if (S.stopped || S.broken) break;
      while (S.paused && !S.stopped) await sleep(300);
      if (S.stopped) break;
      const it = items[i];
      for (let attempt = 0; ; attempt++) {
        try {
          await doOne(it);
          await sleep(500);
          if (!(await verifyOne(it))) throw new Error(`${label}: item still there after request`);
          done++; streak = 0;
          if (countUse) await recordUse();
          if (stat) await addStat();
          S.chats = S.chats.filter(c => c.id !== it.id);
          S.media = S.media.filter(m => m.id !== it.id);
          S.selected.delete(it.id);
          break;
        } catch (e) {
          if (e.status === 429 && attempt < 2) { pt.textContent = 'Site is rate-limiting, waiting 30 s…'; await sleep(30000); continue; }
          failed++; streak++;
          await logError(label, e);
          if (e.auth) { S.stopped = true; setBanner(`Signed out of ${A.name}. Sign in and try again.`, true); }
          else if (streak >= 3) setBroken(e); // 3 failures in a row: stop and lock
          break;
        }
      }
      bar.style.width = `${Math.round(((i + 1) / items.length) * 100)}%`;
      pt.textContent = `${i + 1}/${items.length}`;
      render();
      if (i < items.length - 1 && !S.stopped && !S.broken) await pace();
    }
    S.busy = false;
    prog.hidden = true; bar.style.width = '0';
    status(`${label}: ${done} done${failed ? `, ${failed} failed (see popup → error log)` : ''}${S.stopped ? ' · stopped' : ''}.`);
    updateButtons(); refreshUsage();
    if (done && stat) cacheList(S.chats);
    return done;
  }

  // ---------- actions ----------
  async function bulk(action) {
    openPanel();
    if (S.broken) return status(BROKEN);
    if (S.busy) return;
    const lib = S.tab === 'library';
    if (!lib && action === 'delete' && !canDelete) return status(NOT_SUPPORTED);
    if (!lib && action === 'archive' && !A.canArchive) return status(NOT_SUPPORTED);
    if (lib && !(await isPro(true))) return paywall('Grok Library bulk delete is a Pro feature.');
    let items = (lib ? S.media : S.chats).filter(x => S.selected.has(x.id));
    if (!items.length) return status('Tick some items in the list first.');
    if (!lib) {
      const left = await usageLeft();
      if (left <= 0) return paywall(`You've used your ${FREE_LIMIT} free bulk actions for this week.`);
      if (items.length > left) {
        const v = await modal({
          title: 'Free weekly limit',
          text: `You have ${left} of ${FREE_LIMIT} free actions left this week. Do the first ${left} now, or upgrade for unlimited.`,
          buttons: [['Cancel', ''], ['Upgrade', 'up'], [`Do ${left}`, 'go', 'pri']],
        });
        if (v === 'up') return send({ type: 'upgrade' });
        if (v !== 'go') return;
        items = items.slice(0, left);
      }
    }
    const n = items.length, what = lib ? 'item' : 'chat';
    if (action === 'delete') {
      const v = await modal({
        title: `Permanently delete ${n} ${what}${n > 1 ? 's' : ''}?`,
        text: 'This cannot be undone. Type DELETE to confirm.',
        input: 'DELETE', buttons: [['Cancel', ''], ['Delete', 'ok', 'pri']],
      });
      if (v !== 'ok') return;
    } else {
      const v = await modal({ title: `Archive ${n} chat${n > 1 ? 's' : ''}?`, text: `They move to ${A.name}'s archive and can be restored there.`, buttons: [['Cancel', ''], ['Archive', 'ok', 'pri']] });
      if (v !== 'ok') return;
    }
    if (S.broken) return status(BROKEN);
    if (lib) return runQueue(items, 'Delete', m => A.library.remove(m), m => A.library.verify(m), false);
    return runQueue(items, action === 'delete' ? 'Delete' : 'Archive',
      c => action === 'delete' ? A.deleteChat(c.id) : A.archiveChat(c.id),
      c => A.verify(c.id, action), true, true);
  }

  const isoDay = t => t ? new Date(t).toISOString().slice(0, 10) : '';
  // style 'notes': properties block for Obsidian / Notion (YAML front matter).
  function toMarkdown(c, style, updated) {
    const who = r => r === 'user' ? 'You' : c.site;
    let md = '';
    if (style === 'notes') {
      const url = R ? R.chatUrl(A.id, c.id) : '';
      md += `---\ntitle: ${JSON.stringify(c.title || 'Untitled')}\nsite: ${c.site}\n` +
        (c.created ? `created: ${isoDay(c.created)}\n` : '') + (updated ? `updated: ${isoDay(updated)}\n` : '') +
        (url ? `url: ${url}\n` : '') + `tags: [ai-chat, ${A.id}]\nsource: ChatSweep\n---\n\n`;
    }
    md += `# ${c.title}\n\n_Exported from ${c.site} with ChatSweep on ${new Date().toLocaleString()}_\n\n`;
    for (const m of c.messages) md += `## ${who(m.role)}${m.time ? ` · ${new Date(m.time).toLocaleString()}` : ''}\n\n${m.text}\n\n`;
    return md;
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  async function exportMenu() {
    openPanel();
    if (S.busy) return;
    if (S.tab === 'library') return downloadLibrary();
    if (!canExport) return status(NOT_SUPPORTED);
    const openId = A.getOpenChatId();
    const v = await modal({
      title: 'Export',
      text: (openId ? 'Open chat: save as Markdown or PDF.\n' : 'Open a chat to export it as Markdown or PDF.\n') + `Selected chats (${S.selected.size}): ZIP of Markdown + JSON (Pro).`,
      buttons: [['Cancel', ''], ...(openId ? [['Markdown', 'md'], ['PDF', 'pdf']] : []), ['ZIP of selected', 'zip', 'pri']],
    });
    if (!v) return;
    try {
      if (v === 'zip') return await exportZip();
      status('Exporting…');
      const hint = (S.chats.find(c => c.id === openId) || {}).title;
      const c = await A.getChat(openId, hint);
      const style = R ? (await R.load()).exportStyle : 'zip';
      if (v === 'md') saveBlob(new Blob([toMarkdown(c, style, (S.chats.find(x => x.id === openId) || {}).updated)], { type: 'text/markdown' }), `${slug(c.title)}.md`);
      else await send({ type: 'print', doc: c });
      status('Exported.');
    } catch (e) { logError('export', e); status(e.auth ? `Please sign in to ${A.name}.` : 'Export failed. ' + BROKEN); }
  }

  // Returns the ids of the chats that were exported ([] on failure or paywall).
  async function exportZip(items = S.chats.filter(c => S.selected.has(c.id))) {
    if (!(await isPro(true))) { paywall('Bulk export to ZIP is a Pro feature.'); return []; }
    if (!items.length) { status('Tick some chats first.'); return []; }
    const style = R ? (await R.load()).exportStyle : 'zip';
    const ids = [];
    S.busy = true; S.stopped = false; updateButtons();
    const zip = new JSZip(), names = new Set();
    let ok = 0;
    for (const [i, it] of items.entries()) {
      if (S.stopped) break;
      status(`Exporting ${i + 1}/${items.length}…`);
      try {
        const c = await A.getChat(it.id, it.title);
        const day = new Date(it.updated || Date.now()).toISOString().slice(0, 10);
        let base = (style === 'notes' ? `${A.name}/${day.slice(0, 7)}/` : '') + `${day} ${slug(c.title)}`;
        while (names.has(base)) base += '_';
        names.add(base);
        zip.file(base + '.md', toMarkdown(c, style, it.updated));
        if (style !== 'notes') zip.file(base + '.json', JSON.stringify(c, null, 2));
        ok++; ids.push(it.id);
      } catch (e) { logError('zip', e); }
      await sleep(400 + Math.random() * 400);
    }
    S.busy = false; updateButtons();
    if (!ok) { status('Export failed. ' + BROKEN); return []; }
    saveBlob(await zip.generateAsync({ type: 'blob' }), `ChatSweep ${A.name} ${today()}${style === 'notes' ? ' notes' : ''}.zip`);
    status(`Exported ${ok} of ${items.length} chats.`);
    return ids;
  }

  // ---------- Auto Clean (Pro): user rules (chrome.storage.sync, see rules.js) -> preview -> confirm -> delete ----------
  // Never deletes without a click on the preview, and never the chat that is open. auto = 'open' | 'weekly' for the
  // automatic runs: they stay quiet unless there is something to delete. 'open' + "Not now" snoozes 12 hours.
  const SNOOZE = 12 * 3600e3, COUNT_MAX = 200;

  // Message counts for the one-message junk rule. Each chat is opened once and remembered until it changes.
  async function messageCounts(chats, max) {
    const all = (await get('acCounts')) || {}, mine = all[A.id] || {};
    const need = chats.filter(c => c.updated && c.updated < Date.now() - DAY && !(mine[c.id] && mine[c.id][1] === c.updated))
      .sort((a, b) => a.updated - b.updated);
    const todo = need.slice(0, max);
    S.busy = true; S.stopped = false; updateButtons();
    for (const [i, c] of todo.entries()) {
      if (S.stopped) break;
      status(`Auto Clean: checking message counts ${i + 1}/${todo.length}…`);
      try { const full = await A.getChat(c.id, c.title); mine[c.id] = [full.messages.length, c.updated]; }
      catch (e) { await logError('count', e); if (e.auth) break; }
      await sleep(300 + Math.random() * 400);
    }
    S.busy = false; updateButtons();
    const ids = new Set(chats.map(c => c.id));
    for (const k of Object.keys(mine)) if (!ids.has(k)) delete mine[k];
    all[A.id] = mine; await set('acCounts', all);
    return { counts: Object.fromEntries(Object.entries(mine).map(([k, v]) => [k, v[0]])), left: Math.max(0, need.length - todo.length) };
  }

  async function autoClean(auto) {
    if (!R) return;
    if (!auto) openPanel();
    const quiet = msg => { if (!auto) status(msg); };
    if (S.busy || !$('.modal').hidden) return quiet('Busy. Wait for the current job to finish.');
    if (!canDelete) return quiet(NOT_SUPPORTED);
    if (S.broken) return quiet(BROKEN);
    if (!(await isPro(true))) return auto ? undefined : paywall('Auto Clean is a Pro feature. Set your own rules once, then clean any AI chat site in one click.');
    const cfg = await R.load();
    const rules = cfg.rules.filter(r => r.enabled && R.appliesTo(r, A.id));
    if (!rules.some(r => r.type !== 'protect')) {
      if (auto) return;
      const v = await modal({ title: 'Auto Clean', text: `You have no delete rules turned on for ${A.name} yet.`, buttons: [['Close', ''], ['Set up rules', 'opt', 'pri']] });
      if (v === 'opt') send({ type: 'openOptions' });
      return;
    }
    quiet('Auto Clean: reading your chats…');
    let chats;
    try { chats = await A.listChats(); }
    catch (e) {
      if (auto) return logError('autoclean', e);
      if (e.auth) { setBanner(`Please sign in to ${A.name} first.`, true); status(''); return logError('autoclean', e); }
      return setBroken(e);
    }
    S.chats = chats; S.loaded.chats = true; render(); cacheList(chats);
    if (auto === 'weekly') { const lw = (await get('acLastWeekly')) || {}; lw[A.id] = Date.now(); await set('acLastWeekly', lw); }
    let counts = {}, left = 0;
    if (R.needsCounts(rules, A.id) && canExport) ({ counts, left } = await messageCounts(chats, auto ? 50 : COUNT_MAX));
    const p = R.plan(chats, rules, A.id, Date.now(), { counts, skip: [A.getOpenChatId()].filter(Boolean) });
    const kept = p.protectedCount ? ` ${p.protectedCount} protected chat${p.protectedCount > 1 ? 's are' : ' is'} kept.` : '';
    const more = left ? `\n${left} more chats still need a message count; run Auto Clean again to check them.` : '';
    if (!p.del.length) return quiet(`Auto Clean: nothing to delete on ${A.name}.${kept}${more.replace('\n', ' ')}`);
    if (auto) openPanel();
    status('');
    let items = p.del.map(x => x.chat);
    const n = items.length, s = n > 1 ? 's' : '';
    const rows = p.del.map(({ chat, reasons }) => ({ t: chat.title, d: `${fmtDate(chat.updated) || 'no date'} · ${reasons.join(', ')}` }));
    const exportFirst = cfg.exportFirst && canExport;
    let note = '';
    for (;;) {
      const v = await modal({
        title: `Auto Clean: delete ${n} chat${s} on ${A.name}?`,
        text: `${n} chat${s} match${s ? '' : 'es'} your rules and will be permanently deleted.${kept}${more}${note}` +
          (exportFirst ? '\nThey will be exported to a ZIP first.' : '\nThis cannot be undone.'),
        list: rows,
        buttons: [[auto ? 'Not now' : 'Cancel', ''], ...(canExport && !exportFirst && !note ? [['Export before deleting', 'exp']] : []),
          [exportFirst ? `Export & delete ${n} chat${s}` : `Delete ${n} chat${s}`, 'ok', 'pri del']],
      });
      if (v === 'exp') {
        const ids = await exportZip(items);
        note = ids.length ? `\nExported ${ids.length} of ${n} to a ZIP in your Downloads.` : '\nExport did not finish, so nothing was exported.';
        continue;
      }
      if (v !== 'ok') {
        status('Auto Clean cancelled. Nothing was deleted.');
        if (auto === 'open') { const sn = (await get('acSnooze')) || {}; sn[A.id] = Date.now(); await set('acSnooze', sn); }
        return;
      }
      break;
    }
    if (exportFirst) {
      const ids = new Set(await exportZip(items));
      if (!ids.size) return status('Export failed, so nothing was deleted.');
      if (ids.size < n) {
        const v = await modal({
          title: 'Some chats could not be exported',
          text: `${ids.size} of ${n} chats were exported. Delete only those ${ids.size}? The others are kept.`,
          buttons: [['Cancel', ''], [`Delete ${ids.size}`, 'ok', 'pri del']],
        });
        if (v !== 'ok') return status('Auto Clean cancelled. Nothing was deleted.');
      }
      items = items.filter(c => ids.has(c.id));
    }
    if (S.broken || S.busy) return status(S.broken ? BROKEN : 'Busy. Nothing was deleted.');
    S.selected.clear();
    return runQueue(items, 'Auto Clean', c => A.deleteChat(c.id), c => A.verify(c.id, 'delete'), false, true);
  }
  async function autoCleanOnOpen() {
    if (!R || !canDelete || S.busy) return;
    const { mode } = await R.load();
    if (mode === 'off') return;
    const [key, gap] = mode === 'weekly' ? ['acLastWeekly', WEEK] : ['acSnooze', SNOOZE];
    if (Date.now() - (((await get(key)) || {})[A.id] || 0) < gap) return;
    autoClean(mode);
  }

  // ---------- Site check: read-only test of this site's adapter (for checking a site after it changes) ----------
  async function siteCheck() {
    openPanel();
    if (S.busy || !$('.modal').hidden) return status('Busy. Wait for the current job to finish.');
    const L = [`ChatSweep ${chrome.runtime.getManifest().version} · ${A.name} · ${new Date().toISOString()}`,
      `Turned on here: delete ${canDelete ? 'yes' : 'no'}, archive ${A.canArchive ? 'yes' : 'no'}, export ${canExport ? 'yes' : 'no'}${A.library ? ', Library yes' : ''}`];
    let ok = true;
    S.busy = true; updateButtons();
    status('Site check: reading your chat list… (nothing will be changed)');
    try {
      const t0 = performance.now();
      const chats = await A.listChats();
      S.chats = chats; S.loaded.chats = true; render(); cacheList(chats);
      const n = chats.length, count = f => chats.filter(f).length, dated = count(c => c.updated);
      L.push(`${n ? 'OK' : 'CHECK'}  Chat list: ${n} chats in ${((performance.now() - t0) / 1000).toFixed(1)} s${n ? '' : ' (if you do have chats here, the list request is wrong)'}`);
      L.push(`${dated === n ? 'OK' : 'CHECK'}  Dates: ${dated} of ${n} have a date`);
      L.push(`      Pinned/starred ${count(c => c.pinned)}, Project ${count(c => c.project)}, archived ${count(c => c.archived)}, untitled ${count(c => R && R.isUntitled(c.title))}, duplicate ids ${n - new Set(chats.map(c => c.id)).size}`);
      if (A.id === 'grok' && A.projectDetection === false) { ok = false; L.push('CHECK  Grok Projects could not be read'); }
      const newest = [...chats].sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
      if (newest && canExport) {
        status('Site check: opening your newest chat…');
        try {
          const c = await A.getChat(newest.id, newest.title);
          const mine = c.messages.filter(m => m.role === 'user').length;
          L.push(`${c.messages.length ? 'OK' : 'CHECK'}  Read newest chat: ${c.messages.length} messages (${mine} from you)`);
          if (!c.messages.length) ok = false;
        } catch (e) { ok = false; L.push(`FAIL  Reading a chat: ${String(e.message || e).slice(0, 160)}`); }
      }
      if (!n || dated < n) ok = false;
    } catch (e) {
      ok = false;
      L.push(e.auth ? `FAIL  Not signed in to ${A.name}` : `FAIL  Chat list: ${String(e.message || e).slice(0, 160)}`);
    }
    if (A.library) {
      try { const m = await A.library.list(); L.push(`OK    Library: ${m.length} images/videos`); }
      catch (e) { ok = false; L.push(`FAIL  Library: ${String(e.message || e).slice(0, 160)}`); }
    }
    const errs = ((await get('errorLog')) || []).filter(e => e.site === A.id).slice(-3);
    if (errs.length) L.push('Recent errors here:', ...errs.map(e => `      ${e.t.slice(0, 16)} ${e.where}: ${e.msg.slice(0, 120)}`));
    L.push('Nothing was changed or deleted. To test delete, delete one throwaway chat with the Delete button.');
    S.busy = false; updateButtons(); status('');
    const text = L.join('\n');
    const all = (await get('siteChecks')) || {}; all[A.id] = { at: Date.now(), ok, text }; await set('siteChecks', all);
    const v = await modal({ title: `Site check: ${A.name} ${ok ? 'looks OK' : 'needs a look'}`, text, buttons: [['Close', ''], ['Copy report', 'copy', 'pri']] });
    if (v === 'copy') {
      try { await navigator.clipboard.writeText(text); status('Report copied.'); }
      catch { status('Could not copy here. Use the popup: Copy site checks.'); }
    }
  }

  // Messages from the toolbar popup
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !m) return;
    if (m.type === 'autoClean') { autoClean(false); reply({ ok: true }); }
    else if (m.type === 'siteCheck') { siteCheck(); reply({ ok: true }); }
  });

  async function downloadLibrary() {
    if (!(await isPro(true))) return paywall('Grok Library bulk download is a Pro feature.');
    const items = S.media.filter(m => S.selected.has(m.id));
    if (!items.length) return status('Tick some images or videos first.');
    const folder = `ChatSweep/Grok Library ${today()}`;
    const ext = m => (m.mime.split('/')[1] || (m.url.match(/\.(\w{3,4})(?:\?|$)/) || [])[1] || (m.type === 'video' ? 'mp4' : 'jpg')).replace('jpeg', 'jpg');
    const files = items.map((m, i) => ({
      url: m.url,
      filename: `${new Date(m.created || Date.now()).toISOString().slice(0, 10)} ${slug(m.name).slice(0, 40)} ${String(i + 1).padStart(4, '0')}.${ext(m)}`,
    }));
    S.busy = true; S.stopped = false; S.paused = false; updateButtons();
    $('.prog').hidden = false;
    for (let i = 0; i < files.length; i += 50) {
      if (S.stopped) break;
      while (S.paused && !S.stopped) await sleep(300);
      const r = await send({ type: 'download', folder, items: files.slice(i, i + 50) });
      if (r && r.error) logError('download', r.error);
      const n = Math.min(i + 50, files.length);
      $('.pb i').style.width = `${Math.round((n / files.length) * 100)}%`;
      $('.pt').textContent = `${n}/${files.length}`;
      if (n < files.length) { status('Pausing between batches…'); await sleep(5000); }
    }
    S.busy = false; $('.prog').hidden = true; updateButtons();
    status(`Sent ${files.length} files to your Downloads/${folder} folder.`);
  }

  // ---------- wiring ----------
  root.addEventListener('click', e => {
    const b = e.target.closest('button[data-a], input[data-a], button[data-tab]');
    if (!b) return;
    if (b.dataset.tab) return setTab(b.dataset.tab);
    if (b.dataset.a !== 'toggle' && stale()) { panel.hidden = false; return; } // left over from before an update
    switch (b.dataset.a) {
      case 'toggle': panel.hidden ? openPanel() : (panel.hidden = true); break;
      case 'select': openPanel(); break;
      case 'filter': openPanel(S.tab === 'library' ? f('lt') : f('q')); break;
      case 'archive': bulk('archive'); break;
      case 'delete': bulk('delete'); break;
      case 'export': exportMenu(); break;
      case 'autoclean': autoClean(false); break;
      case 'sitecheck': siteCheck(); break;
      case 'upgrade': send({ type: 'upgrade' }).catch(() => stale()); break;
      case 'refresh': if (!S.busy) { S.broken = false; setBanner(''); updateButtons(); load(); } break;
      case 'pause': S.paused = !S.paused; b.textContent = S.paused ? 'Resume' : 'Pause'; break;
      case 'stop': S.stopped = true; S.paused = false; break;
      case 'all': {
        const items = visible();
        items.forEach(x => b.checked ? S.selected.add(x.id) : S.selected.delete(x.id));
        render(); break;
      }
    }
  });
  root.addEventListener('input', e => { if (e.target.dataset.f) render(); });
  root.addEventListener('keydown', e => e.stopPropagation()); // keep site shortcuts from firing while typing

  if (A.library) $('[data-tab="library"]').hidden = false;
  updateButtons();
  const mount = () => { if (!host.isConnected) document.documentElement.append(host); };
  mount();
  setInterval(mount, 3000); // SPA re-renders sometimes wipe injected nodes
  applyTheme();
  refreshUsage();

  // ---------- scheduled cleanup (Pro, archive only, while a tab is open) ----------
  async function scheduled() {
    if (!A.canArchive || S.busy || S.broken || !$('.modal').hidden) return;
    const s = await get('schedule');
    if (!s || !s.enabled) return;
    const last = (await get('scheduleLast')) || {};
    if (Date.now() - (last[A.id] || 0) < WEEK) return;
    if (!(await isPro(true))) return;
    let chats;
    try { chats = await A.listChats(); } catch (e) { return logError('schedule', e); }
    last[A.id] = Date.now(); await set('scheduleLast', last);
    const cutoff = Date.now() - (s.days || 30) * DAY;
    const items = chats.filter(c => !c.pinned && !c.project && !c.archived && c.updated && c.updated < cutoff);
    if (!items.length) return;
    openPanel();
    status(`Weekly cleanup: archiving ${items.length} chats older than ${s.days || 30} days…`);
    await runQueue(items, 'Weekly archive', c => A.archiveChat(c.id), c => A.verify(c.id, 'archive'), false, true);
  }
  // Keep the search list fresh without opening the bar: a quiet list read, at most every 5 min per site.
  async function quietCache() {
    if (S.busy || S.broken || !alive()) return;
    const c = ((await get('acCache')) || {})[A.id];
    if (c && Date.now() - c.at < 5 * 60e3) return; // at most one quiet read per site every 5 minutes
    try { cacheList(await A.listChats()); } catch (e) { logError('cache', e); }
  }
  setTimeout(quietCache, 4000);
  // New chats made after the page opened: read again when the tab comes back into view, and every 10 min.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') quietCache(); });
  setInterval(() => { if (document.visibilityState === 'visible') quietCache(); }, 10 * 60e3);
  setTimeout(autoCleanOnOpen, 6000);
  setInterval(autoCleanOnOpen, 3600e3); // weekly mode while the tab stays open
  setTimeout(scheduled, 15000);
  setInterval(scheduled, 3600e3);
})();
