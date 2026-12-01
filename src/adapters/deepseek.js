// ChatSweep adapter for chat.deepseek.com
// Everything site-specific lives here. If DeepSeek changes, fix this file only.
// Uses the same same-origin requests the DeepSeek web app makes, with the user's own session token
// (localStorage "userToken", sent as a Bearer header exactly like the web app does).
(() => {
  const BASE = '/api/v0';
  const PAGE = 100; // sessions per list request
  const MAX = 5000; // hard cap on how many chats we list
  const AUTH_CODES = new Set([40001, 40002, 40003]); // missing / invalid / expired token

  // id -> { pinned, updated_at } exactly as the server sent them; used as a list cursor when verifying deletes
  const cursors = new Map();

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }
  function authErr() { const e = new Error('Not signed in to DeepSeek'); e.auth = true; return e; }

  function token() {
    let raw;
    try { raw = localStorage.getItem('userToken'); } catch { raw = null; }
    if (!raw) throw authErr();
    let v;
    try { const j = JSON.parse(raw); v = j && typeof j === 'object' ? j.value : j; } catch { v = raw; }
    if (typeof v !== 'string' || !v) throw authErr();
    return v;
  }

  async function api(path, opts = {}) {
    const h = { Authorization: 'Bearer ' + token(), Accept: 'application/json', 'x-client-platform': 'web' };
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch(BASE + path, { ...opts, headers: h, credentials: 'include' });
  }

  // Envelope: { code, msg, data: { biz_code, biz_msg, biz_data } }. Returns biz_data; throws on any error.
  async function call(path, what, opts) {
    const r = await api(path, opts);
    if (!r.ok) throw httpErr(r, what);
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== 'object') throw shapeErr(what);
    if (j.code !== 0) {
      const e = new Error(`${what}: site error ${j.code}${j.msg ? ' ' + j.msg : ''}`);
      if (AUTH_CODES.has(j.code)) e.auth = true;
      throw e;
    }
    if (!j.data || typeof j.data !== 'object') throw shapeErr(what);
    if (j.data.biz_code !== 0) throw new Error(`${what}: site refused (${j.data.biz_code}${j.data.biz_msg ? ' ' + j.data.biz_msg : ''})`);
    if (!j.data.biz_data || typeof j.data.biz_data !== 'object') throw shapeErr(what);
    return j.data.biz_data;
  }

  const pageUrl = (count, cur) => `/chat_session/fetch_page?count=${count}` +
    (cur ? `&lte_cursor.pinned=${cur.pinned ? 'true' : 'false'}&lte_cursor.updated_at=${encodeURIComponent(cur.updated_at)}` : '');

  async function fetchPage(count, cur, what) {
    const b = await call(pageUrl(count, cur), what);
    if (!Array.isArray(b.chat_sessions)) throw shapeErr(what);
    for (const s of b.chat_sessions) {
      if (!s || typeof s.id !== 'string' || !s.id || typeof s.updated_at !== 'number') throw shapeErr(what + ' item');
    }
    // Pinned sessions come first, then newest first. With a cursor, every item must sort at or after it;
    // otherwise the server ignored the cursor and we must not trust the page.
    if (cur) {
      const ok = b.chat_sessions.every(s => (cur.pinned && !s.pinned) || (!!s.pinned === !!cur.pinned && s.updated_at <= cur.updated_at));
      if (!ok) throw new Error(`${what}: list cursor ignored by site`);
    }
    return b;
  }

  async function sessionStillReadable(id) {
    const r = await api('/chat/history_messages?chat_session_id=' + encodeURIComponent(id));
    if (r.status === 404) return false;
    if (!r.ok) throw httpErr(r, 'verify');
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== 'object') throw shapeErr('verify');
    if (j.code !== 0) {
      if (AUTH_CODES.has(j.code)) throw authErr();
      return false;
    }
    const b = j.data && j.data.biz_data;
    return !!(j.data && j.data.biz_code === 0 && b && b.chat_session && b.chat_session.id === id);
  }

  window.ChatSweepAdapter = {
    id: 'deepseek',
    name: 'DeepSeek',
    canArchive: false, // DeepSeek has no archive; only delete
    canDelete: true,
    canExport: true,
    projectDetection: true, // DeepSeek has no Projects, so none can be missed

    async listChats() {
      const out = [], seen = new Set();
      let cur = null;
      while (out.length < MAX) {
        const b = await fetchPage(PAGE, cur, 'list');
        let fresh = 0;
        for (const s of b.chat_sessions) {
          if (seen.has(s.id)) continue; // "lte" cursor repeats the boundary item
          seen.add(s.id); fresh++;
          cursors.set(s.id, { pinned: !!s.pinned, updated_at: s.updated_at });
          out.push({
            id: s.id,
            title: s.title || 'Untitled',
            created: ts(s.inserted_at),
            updated: ts(s.updated_at || s.inserted_at),
            pinned: !!s.pinned,
            project: false,
            archived: false,
          });
        }
        const more = typeof b.has_more === 'boolean' ? b.has_more : b.chat_sessions.length >= PAGE;
        if (!more || !fresh || !b.chat_sessions.length) break;
        const last = b.chat_sessions[b.chat_sessions.length - 1];
        cur = { pinned: !!last.pinned, updated_at: last.updated_at };
      }
      return out;
    },

    async deleteChat(id) {
      await call('/chat_session/delete', 'delete', { method: 'POST', body: JSON.stringify({ chat_session_id: id }) });
    },

    archiveChat() { throw new Error('archive: not supported on DeepSeek'); },

    // true only when the chat is gone from the chat list at its own position AND its messages can no longer be read
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on DeepSeek`);
      const cur = cursors.get(id);
      if (!cur) throw new Error('verify: chat not in loaded list');
      const b = await fetchPage(20, cur, 'verify');
      if (b.chat_sessions.some(s => s.id === id)) return false;
      if (await sessionStillReadable(id)) return false;
      cursors.delete(id);
      return true;
    },

    getOpenChatId() {
      const m = location.pathname.match(/\/chat\/s\/([0-9a-zA-Z-]{16,})/);
      return m ? m[1] : null;
    },

    async getChat(id) {
      const b = await call('/chat/history_messages?chat_session_id=' + encodeURIComponent(id), 'get');
      const s = b.chat_session;
      if (!s || typeof s !== 'object' || !Array.isArray(b.chat_messages)) throw shapeErr('get');
      const byId = new Map();
      for (const m of b.chat_messages) {
        if (!m || m.message_id == null) throw shapeErr('get message');
        byId.set(m.message_id, m);
      }
      // Walk the branch the user currently sees: from the current message up through parents.
      let chain = [];
      let n = s.current_message_id;
      if (n != null && byId.has(n)) {
        const seen = new Set();
        while (n != null && byId.has(n) && !seen.has(n)) {
          seen.add(n);
          chain.unshift(byId.get(n));
          n = byId.get(n).parent_id;
        }
      } else {
        chain = [...b.chat_messages].sort((a, c) => (a.message_id ?? 0) - (c.message_id ?? 0));
      }
      const messages = [];
      for (const m of chain) {
        const r = String(m.role || '').toUpperCase();
        const role = r === 'USER' ? 'user' : r === 'ASSISTANT' ? 'assistant' : null;
        if (!role) continue;
        let text = typeof m.content === 'string' ? m.content : '';
        if (!text.trim() && Array.isArray(m.fragments)) {
          // Newer format: content split into fragments; skip reasoning ("THINK") and search fragments.
          text = m.fragments
            .filter(f => f && typeof f.content === 'string' && /^(REQUEST|RESPONSE)$/i.test(f.type || ''))
            .map(f => f.content).join('\n');
        }
        if (text.trim()) messages.push({ role, text, time: ts(m.inserted_at) });
      }
      return { id, site: 'DeepSeek', title: s.title || 'Untitled', created: ts(s.inserted_at), messages };
    },

    library: null, // no media library on DeepSeek
  };
})();
