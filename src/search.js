// ChatSweep cross-site search: titles from the chat lists cached on this device (chrome.storage.local acCache).
(async () => {
  'use strict';
  const R = self.ChatSweepRules;
  const $ = id => document.getElementById(id);
  const SHOW = 500;
  let all = [];

  for (const [id, name] of R.SITES) $('site').append(new Option(name, id));
  const params = new URLSearchParams(location.search);
  $('q').value = params.get('q') || '';

  async function loadCache() {
    const { acCache = {} } = await chrome.storage.local.get('acCache');
    all = [];
    const src = [];
    for (const [site, name] of R.SITES) {
      const c = acCache[site];
      if (!c) continue;
      src.push(`${name} ${c.chats.length} (${new Date(c.at).toLocaleDateString()})`);
      for (const x of c.chats) all.push({ site, id: x.id, title: x.t || 'Untitled', updated: x.u, pinned: !!x.p, project: !!x.j, lc: (x.t || '').toLowerCase() });
    }
    $('sources').textContent = src.length ? 'Lists: ' + src.join(' · ') : 'No chat lists yet. Open ChatGPT, Claude or another supported site with ChatSweep installed, then come back.';
  }

  function render() {
    const words = $('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const site = $('site').value, sort = $('sort').value;
    let hits = all.filter(c => (!site || c.site === site) && words.every(w => c.lc.includes(w)));
    hits.sort(sort === 'az' ? (a, b) => a.title.localeCompare(b.title) : sort === 'old' ? (a, b) => (a.updated || 0) - (b.updated || 0) : (a, b) => (b.updated || 0) - (a.updated || 0));
    $('count').textContent = `${hits.length.toLocaleString()} chat${hits.length === 1 ? '' : 's'}${hits.length > SHOW ? ` · showing the first ${SHOW}` : ''}`;
    const ul = $('list'); ul.textContent = '';
    for (const c of hits.slice(0, SHOW)) {
      const li = document.createElement('li'), a = document.createElement('a');
      a.href = R.chatUrl(c.site, c.id); a.target = '_blank'; a.rel = 'noopener';
      const s = document.createElement('span'); s.className = 'site'; s.textContent = R.siteName(c.site);
      const t = document.createElement('span'); t.className = 't'; t.title = c.title;
      highlight(t, c.title, words);
      a.append(s, t);
      if (c.pinned || c.project) { const g = document.createElement('span'); g.className = 'tag'; g.textContent = c.pinned ? 'pinned' : 'project'; a.append(g); }
      const d = document.createElement('span'); d.className = 'd'; d.textContent = c.updated ? new Date(c.updated).toLocaleDateString() : ''; a.append(d);
      li.append(a); ul.append(li);
    }
  }
  // Wrap matched words in <mark> using text nodes only.
  function highlight(el, text, words) {
    if (!words.length) { el.textContent = text; return; }
    const lc = text.toLowerCase(), marks = [];
    for (const w of words) { let i = -1; while ((i = lc.indexOf(w, i + 1)) !== -1) marks.push([i, i + w.length]); }
    marks.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [s, e] of marks) {
      if (s < pos) continue;
      el.append(text.slice(pos, s));
      const m = document.createElement('mark'); m.textContent = text.slice(s, e); el.append(m);
      pos = e;
    }
    el.append(text.slice(pos));
  }

  $('q').oninput = render; $('site').onchange = render; $('sort').onchange = render;
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.acCache) loadCache().then(render); });
  await loadCache();
  render();
})();
