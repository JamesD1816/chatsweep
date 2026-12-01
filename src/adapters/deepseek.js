// ChatSweep adapter for chat.deepseek.com
// Everything site-specific lives here. If DeepSeek changes, fix this file only.
// Uses the same same-origin requests the DeepSeek web app makes, with the user's own session token
// (localStorage "userToken", sent as a Bearer header exactly like the web app does).
// Delete: POST /chat_session/delete. The site's success reply does not always carry the usual
// biz_data object, so delete only fails on HTTP errors or a real non-zero code / biz_code.
// Verify: re-lists ALL chats (same paging as listChats, up to 3 tries ~1.5s apart) and returns true only
// when the id is absent from a complete, successful list. List errors or a capped list throw; never true on error.
(() => {
  const BASE = '/api/v0';
  const PAGE = 100; // sessions per list request
  const MAX = 5000; // hard cap on how many chats we list
  const VERIFY_TRIES = 3;
  const VERIFY_WAIT = 1500; // ms between verify re-lists
  const AUTH_CODES = new Set([40001, 40002, 40003]); // missing / invalid / expired token

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Short body snippet for diagnostics. Anything that looks like a token (24+ char run) is removed.
  function scrub(text) {
    return String(text || '')
      .slice(0, 4000)
      .replace(/[A-Za-z0-9+/=_-]{24,}/g, '[…]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  }
  // code / biz_code count as "ok" when missing or zero
  const okCode = c => c == null || c === 0 || c === '0';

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

  // Pages through the whole chat list. complete=false when the MAX cap was hit or paging stalled with more left.
  async function listAll(what) {
    const sessions = [], seen = new Set();
    let cur = null, complete = false;
    while (sessions.length < MAX) {
      const b = await fetchPage(PAGE, cur, what);
      let fresh = 0;
      for (const s of b.chat_sessions) {
        if (seen.has(s.id)) continue; // "lte" cursor repeats the boundary item
        seen.add(s.id); fresh++;
        sessions.push(s);
      }
      const more = typeof b.has_more === 'boolean' ? b.has_more : b.chat_sessions.length >= PAGE;
      if (!more || !b.chat_sessions.length) { complete = true; break; }
      if (!fresh) break; // site says more but returned nothing new: not complete
      const last = b.chat_sessions[b.chat_sessions.length - 1];
      cur = { pinned: !!last.pinned, updated_at: last.updated_at };
    }
    return { sessions, complete };
  }

  window.ChatSweepAdapter = {
    id: 'deepseek',
    name: 'DeepSeek',
    canArchive: false, // DeepSeek has no archive; only delete
    canDelete: true,
    canExport: true,
    projectDetection: true, // DeepSeek has no Projects, so none can be missed

    async listChats() {
      const { sessions } = await listAll('list');
      return sessions.map(s => ({
        id: s.id,
        title: s.title || 'Untitled',
        created: ts(s.inserted_at),
        updated: ts(s.updated_at || s.inserted_at),
        pinned: !!s.pinned,
        project: false,
        archived: false,
      }));
    },

    // Accepted on HTTP 2xx unless the body carries a real error code. Odd/empty bodies only warn;
    // verify() is what confirms the chat is actually gone.
    async deleteChat(id) {
      const r = await api('/chat_session/delete', { method: 'POST', body: JSON.stringify({ chat_session_id: id }) });
      let raw = '';
      try { raw = await r.text(); } catch { /* body unreadable */ }
      if (!r.ok) {
        const snip = scrub(raw);
        const e = new Error(`delete: HTTP ${r.status}${snip ? ' — ' + snip : ''}`);
        e.status = r.status;
        if (r.status === 401 || r.status === 403) e.auth = true;
        throw e;
      }
      let j = null;
      try { j = raw ? JSON.parse(raw) : null; } catch { j = null; }
      if (!j || typeof j !== 'object') {
        if (raw.trim()) console.warn('ChatSweep DeepSeek delete: non-JSON reply —', scrub(raw));
        return;
      }
      if (!okCode(j.code)) {
        const e = new Error(`delete: site error ${j.code}${j.msg ? ' ' + j.msg : ''}`);
        if (AUTH_CODES.has(Number(j.code))) e.auth = true;
        throw e;
      }
      const d = j.data;
      if (d && typeof d === 'object') {
        if (!okCode(d.biz_code)) throw new Error(`delete: site refused (${d.biz_code}${d.biz_msg ? ' ' + d.biz_msg : ''})`);
      } else if (d != null) {
        console.warn('ChatSweep DeepSeek delete: unexpected reply —', scrub(raw));
      }
    },

    archiveChat() { throw new Error('archive: not supported on DeepSeek'); },

    // true only when the id is absent from a complete, successful re-list. List errors throw; never true on error.
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on DeepSeek`);
      for (let i = 0; i < VERIFY_TRIES; i++) {
        if (i) await sleep(VERIFY_WAIT);
        const { sessions, complete } = await listAll('verify');
        if (!sessions.some(s => s.id === id)) {
          if (!complete) throw new Error('verify: list too long to confirm deletion');
          return true;
        }
      }
      return false;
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
