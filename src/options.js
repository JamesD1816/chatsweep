// ChatSweep settings page: Auto Clean rules (chrome.storage.sync), automatic mode, export style,
// cleaned counter and per-rule match counts from the cached chat lists (chrome.storage.local).
(async () => {
  'use strict';
  const R = self.ChatSweepRules;
  const $ = id => document.getElementById(id);
  const send = m => chrome.runtime.sendMessage(m);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let cfg = await R.load();
  let editing = null; // rule id being edited, or 'new'
  let pro = false;
  let cache = {}, counts = {};

  for (const [k, v] of Object.entries(R.TYPES)) $('type').append(new Option(v, k));
  for (const [k, v] of Object.entries(R.MODES)) $('mode').append(new Option(v, k));
  for (const [id, name] of R.SITES) {
    const l = document.createElement('label'), cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = id; l.append(cb, ' ' + name); $('sites').append(l);
  }
  const siteBoxes = () => [...$('sites').querySelectorAll('input')];

  async function persist() { cfg = await R.save(cfg); render(); }

  // Cached lists are written by the content script each time it reads a site's chats.
  async function loadLocal() {
    const v = await chrome.storage.local.get(['acCache', 'acCounts', 'stats']);
    cache = v.acCache || {}; counts = v.acCounts || {};
    const st = v.stats || { total: 0, sites: {} };
    $('cleaned').textContent = (st.total || 0).toLocaleString();
    const by = Object.entries(st.sites || {}).filter(([, n]) => n).map(([s, n]) => `${R.siteName(s)} ${n.toLocaleString()}`);
    $('cleanedSites').textContent = by.length ? '· ' + by.join(' · ') : '';
  }
  const ago = t => { const h = Math.round((Date.now() - t) / 3600e3); return h < 1 ? 'just now' : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`; };
  const expand = c => ({ id: c.id, title: c.t, updated: c.u, pinned: !!c.p, project: !!c.j });
  const flatCounts = site => Object.fromEntries(Object.entries(counts[site] || {}).map(([id, v]) => [id, v[0]]));

  // "≈ 42 on ChatGPT, 3 on Claude" for one rule, counted together with the protect rules (they always win).
  function matchText(r) {
    if (r.type === 'protect' || !r.enabled) return '';
    const prot = cfg.rules.filter(x => x.type === 'protect');
    const parts = [];
    for (const [site] of R.SITES) {
      const c = cache[site];
      if (!c || !R.appliesTo(r, site)) continue;
      const n = R.plan(c.chats.map(expand), [...prot, r], site, Date.now(), { counts: flatCounts(site) }).del.length;
      parts.push(`${n} on ${R.siteName(site)}`);
    }
    return parts.length ? `Would delete now: ${parts.join(', ')}` : '';
  }

  function render() {
    $('mode').value = cfg.mode;
    $('exportFirst').checked = cfg.exportFirst;
    document.querySelectorAll('input[name=style]').forEach(r => { r.checked = r.value === cfg.exportStyle; });
    const ul = $('rules'); ul.textContent = '';
    $('empty').hidden = cfg.rules.length > 0;
    // Protect rules first: they always win.
    const sorted = [...cfg.rules].sort((a, b) => (b.type === 'protect') - (a.type === 'protect'));
    for (const r of sorted) {
      const li = document.createElement('li'); li.classList.toggle('off', !r.enabled);
      const on = document.createElement('input'); on.type = 'checkbox'; on.checked = r.enabled; on.title = 'Turn this rule on or off';
      on.onchange = () => { r.enabled = on.checked; persist(); };
      const d = document.createElement('span'); d.className = 'd';
      const k = document.createElement('span'); k.className = 'kind' + (r.type === 'protect' ? ' p' : ''); k.textContent = r.type === 'protect' ? 'protect' : 'delete';
      const m = document.createElement('span'); m.className = 'm'; m.textContent = matchText(r);
      d.append(k, R.describe(r), m);
      const ed = document.createElement('button'); ed.textContent = 'Edit'; ed.onclick = () => openForm(r);
      const dup = document.createElement('button'); dup.textContent = 'Duplicate';
      dup.onclick = () => { if (!pro) return send({ type: 'upgrade' }); cfg.rules.push({ ...r, id: newId() }); persist(); };
      const del = document.createElement('button'); del.textContent = 'Delete'; del.className = 'danger';
      del.onclick = () => { if (confirm('Delete this rule?\n\n' + R.describe(r))) { cfg.rules = cfg.rules.filter(x => x.id !== r.id); persist(); } };
      li.append(on, d, ed, dup, del); ul.append(li);
    }
    const seen = R.SITES.filter(([s]) => cache[s]).map(([s, n]) => `${n} ${ago(cache[s].at)}`);
    $('matchNote').textContent = seen.length
      ? `Counts use the chat lists ChatSweep last read: ${seen.join(', ')}. Open a site to refresh it.`
      : 'Open a supported site with ChatSweep once to see how many chats each rule would delete.';
  }

  function showFields() {
    const t = $('type').value;
    document.querySelectorAll('[data-for]').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(t); });
    $('wordsLabel').textContent = t === 'protect'
      ? 'Protect titles containing any of these words (comma separated, optional)'
      : 'Delete titles containing any of these words (comma separated)';
  }
  function syncSites() { siteBoxes().forEach(b => { b.disabled = $('allSites').checked; }); }

  function openForm(r) {
    editing = r ? r.id : 'new';
    $('type').value = r ? r.type : 'olderThan';
    $('days').value = (r && r.days) || 90;
    $('n').value = (r && r.n) || 50;
    $('words').value = r && r.words ? r.words.join(', ') : '';
    $('pinned').checked = r ? !!r.pinned : true;
    $('project').checked = r ? !!r.project : true;
    $('untitled').checked = r ? !!r.untitled : true;
    $('short').checked = r ? !!r.short : false;
    $('dupes').checked = r ? !!r.dupes : false;
    const ps = (r && r.platforms) || [];
    $('allSites').checked = !ps.length;
    siteBoxes().forEach(b => { b.checked = ps.includes(b.value); });
    $('err').textContent = '';
    $('form').hidden = false; $('add').hidden = true;
    showFields(); syncSites();
    $('form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function closeForm() { editing = null; $('form').hidden = true; $('add').hidden = false; }

  $('type').onchange = showFields;
  $('allSites').onchange = syncSites;
  $('add').onclick = () => openForm(null);
  $('cancel').onclick = closeForm;
  $('starter').onclick = () => {
    if (!pro) return send({ type: 'upgrade' });
    cfg.rules = [...cfg.rules, ...R.STARTER.map(r => ({ ...r, id: newId() + r.type }))];
    persist();
  };
  $('form').onsubmit = async e => {
    e.preventDefault();
    if (!pro) return send({ type: 'upgrade' });
    const platforms = $('allSites').checked ? [] : siteBoxes().filter(b => b.checked).map(b => b.value);
    if (!$('allSites').checked && !platforms.length) { $('err').textContent = 'Pick at least one site, or tick All supported sites.'; return; }
    const old = cfg.rules.find(x => x.id === editing);
    const rule = R.normalize({
      id: old ? old.id : newId(), enabled: old ? old.enabled : true, type: $('type').value, platforms,
      days: $('days').value, n: $('n').value, words: $('words').value, pinned: $('pinned').checked, project: $('project').checked,
      untitled: $('untitled').checked, short: $('short').checked, dupes: $('dupes').checked,
    });
    if (!rule) {
      const t = $('type').value;
      $('err').textContent = t === 'olderThan' ? 'Enter a number of days (1 or more).'
        : t === 'keepNewest' ? 'Enter how many chats to keep (1 or more).'
        : t === 'titleHas' ? 'Enter at least one word.'
        : t === 'junk' ? 'Tick at least one kind of junk chat.' : 'Enter a word, or tick pinned or Projects.';
      return;
    }
    cfg.rules = old ? cfg.rules.map(x => x.id === old.id ? rule : x) : [...cfg.rules, rule];
    closeForm();
    await persist();
  };
  $('mode').onchange = () => {
    if (!pro) { $('mode').value = cfg.mode; return send({ type: 'upgrade' }); }
    cfg.mode = $('mode').value; persist();
  };
  $('exportFirst').onchange = () => {
    if (!pro) { $('exportFirst').checked = cfg.exportFirst; return send({ type: 'upgrade' }); }
    cfg.exportFirst = $('exportFirst').checked; persist();
  };
  document.querySelectorAll('input[name=style]').forEach(r => { r.onchange = () => { cfg.exportStyle = r.value; persist(); }; });
  $('upgrade').onclick = () => send({ type: 'upgrade' });
  $('login').onclick = () => send({ type: 'login' });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && (ch.acCache || ch.acCounts || ch.stats)) loadLocal().then(render);
  });

  await loadLocal();
  render();
  try { pro = !!(await send({ type: 'getUser', fresh: true })).paid; } catch { pro = false; }
  $('plan').textContent = pro ? 'Pro' : 'Free';
  $('lock').hidden = pro;
  document.body.classList.toggle('locked', !pro);
})();
