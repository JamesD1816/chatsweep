// ChatSweep adapter for chatgpt.com
// Everything site-specific lives here. If ChatGPT changes, fix this file only.
// Uses the same same-origin requests the ChatGPT web app makes, with the user's own session.
(() => {
  const BASE = '/backend-api';
  const PAGE = 100; // conversations per list request
  const MAX = 5000; // hard cap on how many chats we list

  let token = null, tokenAt = 0;

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  const cookie = n => { const m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : null; };
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }

  async function auth(force) {
    if (token && !force && Date.now() - tokenAt < 5 * 60e3) return token;
    const r = await fetch('/api/auth/session', { credentials: 'include' });
    if (!r.ok) throw httpErr(r, 'session');
    const j = await r.json();
    if (!j || !j.accessToken) { const e = new Error('Not signed in to ChatGPT'); e.auth = true; throw e; }
    token = j.accessToken; tokenAt = Date.now();
    return token;
  }

  async function api(path, opts = {}, retry = true) {
    const h = { Authorization: 'Bearer ' + await auth(), 'Content-Type': 'application/json' };
    const did = cookie('oai-did');
    if (did) h['oai-device-id'] = did;
    const r = await fetch(BASE + path, { ...opts, headers: h, credentials: 'include' });
    if (r.status === 401 && retry) { token = null; return api(path, opts, false); }
    return r;
  }

  async function patch(id, body, what) {
    const r = await api('/conversation/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(body) });
    if (!r.ok) throw httpErr(r, what);
    const j = await r.json().catch(() => ({}));
    if (j && j.success === false) throw new Error(what + ': site refused');
  }

  window.ChatSweepAdapter = {
    id: 'chatgpt',
    name: 'ChatGPT',
    canArchive: true,

    async listChats() {
      const out = [];
      for (let off = 0; off < MAX; off += PAGE) {
        const r = await api(`/conversations?offset=${off}&limit=${PAGE}&order=updated`);
        if (!r.ok) throw httpErr(r, 'list');
        const j = await r.json();
        if (!j || !Array.isArray(j.items)) throw shapeErr('list');
        for (const c of j.items) {
          if (!c || !c.id) throw shapeErr('list item');
          out.push({
            id: c.id,
            title: c.title || 'Untitled',
            created: ts(c.create_time),
            updated: ts(c.update_time || c.create_time),
            pinned: !!(c.pinned_time || c.is_starred || c.is_pinned),
            // Project chats have a gizmo id starting with "g-p-"
            project: /^g-p-/.test(c.gizmo_id || c.conversation_template_id || ''),
            archived: !!c.is_archived,
          });
        }
        if (j.items.length < PAGE || (typeof j.total === 'number' && off + PAGE >= j.total)) break;
      }
      return out;
    },

    deleteChat: id => patch(id, { is_visible: false }, 'delete'),
    archiveChat: id => patch(id, { is_archived: true }, 'archive'),

    // true when the action really took effect
    async verify(id, action) {
      const r = await api('/conversation/' + encodeURIComponent(id));
      if (action === 'delete') {
        if (r.status === 404) return true;
        if (!r.ok) throw httpErr(r, 'verify');
        const j = await r.json().catch(() => ({}));
        return j.is_visible === false;
      }
      if (!r.ok) throw httpErr(r, 'verify');
      const j = await r.json();
      return j.is_archived === true;
    },

    getOpenChatId() {
      const m = location.pathname.match(/\/c\/([0-9a-zA-Z-]{16,})/);
      return m ? m[1] : null;
    },

    async getChat(id) {
      const r = await api('/conversation/' + encodeURIComponent(id));
      if (!r.ok) throw httpErr(r, 'get');
      const j = await r.json();
      if (!j || !j.mapping) throw shapeErr('get');
      const messages = [];
      let n = j.current_node;
      const seen = new Set();
      while (n && j.mapping[n] && !seen.has(n)) {
        seen.add(n);
        const m = j.mapping[n].message;
        if (m && m.author && (m.author.role === 'user' || m.author.role === 'assistant') &&
            !(m.metadata && m.metadata.is_visually_hidden_from_conversation)) {
          const parts = ((m.content && m.content.parts) || [])
            .map(p => typeof p === 'string' ? p : (p && p.text) || '').filter(Boolean);
          const text = parts.join('\n') || (m.content && m.content.text) || '';
          if (text.trim()) messages.unshift({ role: m.author.role, text, time: ts(m.create_time) });
        }
        n = j.mapping[n].parent;
      }
      return { id, site: 'ChatGPT', title: j.title || 'Untitled', created: ts(j.create_time), messages };
    },

    library: null, // ChatGPT has no media library support in v1
  };
})();
