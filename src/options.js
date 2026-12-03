// ChatSweep Auto Clean options page: create, edit, enable/disable and delete rules (chrome.storage.sync).
(async () => {
  'use strict';
  const R = self.ChatSweepRules;
  const $ = id => document.getElementById(id);
  const send = m => chrome.runtime.sendMessage(m);
  let cfg = await R.load();
  let editing = null; // rule id being edited, or 'new'
  let pro = false;

  for (const [k, v] of Object.entries(R.TYPES)) $('type').append(new Option(v, k));
  for (const [id, name] of R.SITES) {
    const l = document.createElement('label'), cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = id; l.append(cb, ' ' + name); $('sites').append(l);
  }
  const siteBoxes = () => [...$('sites').querySelectorAll('input')];

  async function persist() { cfg = await R.save(cfg); render(); }

  function render() {
    $('autoRun').checked = cfg.autoRun;
    const ul = $('rules'); ul.textContent = '';
    $('empty').hidden = cfg.rules.length > 0;
    // Protect rules first: they always win.
    const sorted = [...cfg.rules].sort((a, b) => (b.type === 'protect') - (a.type === 'protect'));
    for (const r of sorted) {
      const li = document.createElement('li'); li.classList.toggle('off', !r.enabled);
      const on = document.createElement('input'); on.type = 'checkbox'; on.checked = r.enabled; on.title = 'Enable / disable';
      on.onchange = () => { r.enabled = on.checked; persist(); };
      const d = document.createElement('span'); d.className = 'd';
      const k = document.createElement('span'); k.className = 'kind' + (r.type === 'protect' ? ' p' : ''); k.textContent = r.type === 'protect' ? 'protect' : 'delete';
      d.append(k, R.describe(r));
      const ed = document.createElement('button'); ed.textContent = 'Edit'; ed.onclick = () => openForm(r);
      const del = document.createElement('button'); del.textContent = 'Delete'; del.className = 'danger';
      del.onclick = () => { if (confirm('Delete this rule?\n\n' + R.describe(r))) { cfg.rules = cfg.rules.filter(x => x.id !== r.id); persist(); } };
      li.append(on, d, ed, del); ul.append(li);
    }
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
  $('form').onsubmit = async e => {
    e.preventDefault();
    if (!pro) return send({ type: 'upgrade' });
    const platforms = $('allSites').checked ? [] : siteBoxes().filter(b => b.checked).map(b => b.value);
    if (!$('allSites').checked && !platforms.length) { $('err').textContent = 'Pick at least one site, or tick All supported sites.'; return; }
    const old = cfg.rules.find(x => x.id === editing);
    const rule = R.normalize({
      id: old ? old.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      enabled: old ? old.enabled : true, type: $('type').value, platforms,
      days: $('days').value, n: $('n').value, words: $('words').value, pinned: $('pinned').checked, project: $('project').checked,
    });
    if (!rule) {
      const t = $('type').value;
      $('err').textContent = t === 'olderThan' ? 'Enter a number of days (1 or more).'
        : t === 'keepNewest' ? 'Enter how many chats to keep (1 or more).'
        : t === 'titleHas' ? 'Enter at least one word.' : 'Enter a word, or tick pinned or Projects.';
      return;
    }
    cfg.rules = old ? cfg.rules.map(x => x.id === old.id ? rule : x) : [...cfg.rules, rule];
    closeForm();
    await persist();
  };
  $('autoRun').onchange = () => {
    if (!pro) { $('autoRun').checked = false; return send({ type: 'upgrade' }); }
    cfg.autoRun = $('autoRun').checked; persist();
  };
  $('upgrade').onclick = () => send({ type: 'upgrade' });
  $('login').onclick = () => send({ type: 'login' });

  render();
  try { pro = !!(await send({ type: 'getUser', fresh: true })).paid; } catch { pro = false; }
  $('plan').textContent = pro ? 'Pro' : 'Free';
  $('lock').hidden = pro;
  document.body.classList.toggle('locked', !pro);
})();
