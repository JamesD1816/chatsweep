// Renders one chat as clean HTML (text only, no remote content), then opens the print dialog.
(async () => {
  const { printDoc: c } = await chrome.storage.session.get('printDoc');
  await chrome.storage.session.remove('printDoc'); // don't keep chat content around
  const out = document.getElementById('out');
  if (!c) { out.textContent = 'Nothing to print. Export the chat again.'; return; }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  document.title = c.title;
  out.append(el('h1', '', c.title), el('div', 'meta', `${c.site} · exported ${new Date().toLocaleString()}`));
  for (const m of c.messages) {
    const d = el('div', 'msg');
    d.append(el('div', 'who ' + m.role, m.role === 'user' ? 'You' : c.site), el('div', 'txt', m.text));
    out.append(d);
  }
  setTimeout(() => window.print(), 300);
})();
