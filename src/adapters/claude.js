// ChatSweep adapter for claude.ai
// Everything site-specific lives here. If Claude.ai changes, fix this file only.
// Uses the same same-origin requests the claude.ai web app makes, with the user's own session cookie.
(() => {
  const BASE = '/api/organizations';
  const PAGE = 100; // conversations per list request
  const MAX = 5000; // hard cap on how many chats we list
  const ROOT = '00000000-0000-4000-8000-000000000000'; // parent id of the first message in a tree

  let org = null, orgAt = 0;

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  const cookie = n => { const m = document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : null; };
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }

  const req = (path, opts = {}) => fetch(path, {
    ...opts, credentials: 'include',
    headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });

  // The organization (account/workspace) whose chats we manage: must have the "chat" capability.
  async function orgId(force) {
    if (org && !force && Date.now() - orgAt < 5 * 60e3) return org;
    const r = await req(BASE);
    if (!r.ok) throw httpErr(r, 'organizations');
    const j = await r.json();
    if (!Array.isArray(j)) throw shapeErr('organizations');
    const chat = j.filter(o => o && o.uuid && Array.isArray(o.capabilities) && o.capabilities.includes('chat'));
    if (!chat.length) { const e = new Error('Not signed in to Claude (no chat organization)'); e.auth = true; throw e; }
    // Prefer the org the web app is currently using, if it is one of the chat orgs.
    const active = cookie('lastActiveOrg');
    org = (chat.find(o => o.uuid === active) || chat[0]).uuid;
    orgAt = Date.now();
    return org;
  }

  async function api(path, opts = {}, retry = true) {
    const o = await orgId();
    const r = await req(`${BASE}/${encodeURIComponent(o)}${path}`, opts);
    // Org may have changed (switched account/workspace): refresh once.
    if ((r.status === 401 || r.status === 403) && retry) { org = null; return api(path, opts, false); }
    return r;
  }

  const convPath = id => '/chat_conversations/' + encodeURIComponent(id);

  window.ChatSweepAdapter = {
    id: 'claude',
    name: 'Claude',
    canArchive: false, // claude.ai has no archive; only delete
    canDelete: true,
    canExport: true,
    projectDetection: true, // project_uuid comes with every conversation in the list

    async listChats() {
      const out = [], seen = new Set();
      for (let off = 0; off < MAX; off += PAGE) {
        const r = await api(`/chat_conversations?limit=${PAGE}&offset=${off}`);
        if (!r.ok) throw httpErr(r, 'list');
        const j = await r.json();
        if (!Array.isArray(j)) throw shapeErr('list');
        let fresh = 0;
        for (const c of j) {
          if (!c || !c.uuid) throw shapeErr('list item');
          if (seen.has(c.uuid)) continue;
          seen.add(c.uuid); fresh++;
          out.push({
            id: c.uuid,
            title: c.name || 'Untitled',
            created: ts(c.created_at),
            updated: ts(c.updated_at || c.created_at),
            pinned: !!c.is_starred,
            project: !!(c.project_uuid || (c.project && c.project.uuid)),
            archived: false,
          });
        }
        // Stop on a short page, or if the server ignored offset and sent the same items again.
        if (j.length < PAGE || !fresh) break;
      }
      return out;
    },

    async deleteChat(id) {
      const r = await api(convPath(id), { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw httpErr(r, 'delete');
    },

    archiveChat() { throw new Error('archive: not supported on Claude'); },

    // true only when the chat is really gone (404)
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on Claude`);
      const r = await api(convPath(id));
      if (r.status === 404) return true;
      if (!r.ok) throw httpErr(r, 'verify');
      return false;
    },

    getOpenChatId() {
      const m = location.pathname.match(/^\/chat\/([0-9a-fA-F-]{36})/);
      return m ? m[1] : null;
    },

    async getChat(id) {
      const r = await api(convPath(id) + '?tree=True&rendering_mode=messages');
      if (!r.ok) throw httpErr(r, 'get');
      const j = await r.json();
      if (!j || !Array.isArray(j.chat_messages)) throw shapeErr('get');
      const byId = new Map();
      for (const m of j.chat_messages) {
        if (!m || !m.uuid) throw shapeErr('get message');
        byId.set(m.uuid, m);
      }
      // Walk the branch the user currently sees: from the current leaf up to the root.
      let chain = [];
      let n = j.current_leaf_message_uuid;
      if (n && byId.has(n)) {
        const seen = new Set();
        while (n && n !== ROOT && byId.has(n) && !seen.has(n)) {
          seen.add(n);
          chain.unshift(byId.get(n));
          n = byId.get(n).parent_message_uuid;
        }
      } else {
        // No leaf pointer: fall back to message order.
        chain = [...j.chat_messages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      }
      const messages = [];
      for (const m of chain) {
        const role = m.sender === 'human' ? 'user' : m.sender === 'assistant' ? 'assistant' : null;
        if (!role) continue;
        const parts = Array.isArray(m.content)
          ? m.content.filter(p => p && p.type === 'text' && typeof p.text === 'string').map(p => p.text)
          : [];
        const text = parts.join('\n') || (typeof m.text === 'string' ? m.text : '');
        if (text.trim()) messages.push({ role, text, time: ts(m.created_at) });
      }
      return { id, site: 'Claude', title: j.name || 'Untitled', created: ts(j.created_at), messages };
    },

    library: null, // no media library support for Claude
  };
})();
