// ChatSweep adapter for consumer Copilot (copilot.microsoft.com, now also copilot.com)
// Everything site-specific lives here. If Copilot changes, fix this file only.
// Uses the same same-origin /c/api/ requests the Copilot web app makes, with the user's own session:
// cookies first, then (on 401/403) the access token the web app itself keeps in localStorage. No API keys.
//
// These endpoints are undocumented, so every parse below is defensive: anything that does not look
// as expected throws instead of guessing, and paging that makes no progress fails instead of
// returning a partial list or a partial chat.
//
// Supported: list chats, delete (verified), export (Markdown/PDF/ZIP).
// Not supported: archive (canArchive:false) — Copilot has no archive.
(() => {
  const BASE = '/c/api';
  const MAX = 5000; // hard cap on how many chats we list
  const PAGES = 200; // hard cap on pages per paged request
  const ID = /^[A-Za-z0-9_-]{6,}$/;

  let token = null, tokenAt = 0, useToken = false;

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

  // ---------- auth ----------
  // The signed-in web app keeps an MSAL access token in localStorage. Only take an unexpired
  // AccessToken entry whose scope is clearly Copilot's; otherwise rely on cookies alone.
  function findToken() {
    if (token && Date.now() - tokenAt < 5 * 60e3) return token;
    let best = null;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const raw = localStorage.getItem(localStorage.key(i));
        if (!raw || raw[0] !== '{' || !/accesstoken/i.test(raw)) continue;
        let v; try { v = JSON.parse(raw); } catch { continue; }
        if (!isObj(v) || !/^accesstoken$/i.test(v.credentialType || '') || typeof v.secret !== 'string') continue;
        if (!/copilot|chatai/i.test(v.target || '')) continue;
        const exp = Number(v.expiresOn || v.expires_on || 0) * 1000;
        if (exp && exp < Date.now() + 60e3) continue;
        if (!best || exp > best.exp) best = { secret: v.secret, exp };
      }
    } catch { /* storage blocked */ }
    token = best ? best.secret : null; tokenAt = Date.now();
    return token;
  }

  async function api(path, opts = {}) {
    const go = bearer => {
      const h = { Accept: 'application/json' };
      if (opts.body) h['Content-Type'] = 'application/json';
      if (bearer) h.Authorization = 'Bearer ' + bearer;
      return fetch(BASE + path, { ...opts, headers: h, credentials: 'include' });
    };
    let r = await go(useToken ? findToken() : null);
    if (r.status === 401 || r.status === 403) {
      token = null;
      const t = findToken();
      if (t) { r = await go(t); if (r.ok) useToken = true; }
    }
    return r;
  }

  async function json(r, what) {
    if (!r.ok) throw httpErr(r, what);
    if (!/json/i.test(r.headers.get('content-type') || '')) throw shapeErr(what);
    try { return await r.json(); } catch { throw shapeErr(what); }
  }

  // Responses are either a bare array or an object holding one array plus an optional cursor.
  const LIST_KEYS = ['results', 'conversations', 'items', 'value', 'data', 'messages'];
  const CURSOR_KEYS = ['next', 'nextCursor', 'cursor', 'continuationToken', 'nextPageToken'];
  function page(j, what) {
    if (Array.isArray(j)) return { items: j, next: null };
    if (!isObj(j)) throw shapeErr(what);
    const k = LIST_KEYS.find(k => Array.isArray(j[k]));
    if (!k) throw shapeErr(what);
    let next = null;
    for (const c of CURSOR_KEYS) {
      const v = j[c];
      if (v == null || v === '' || v === false) continue;
      if (typeof v !== 'string' && typeof v !== 'number') throw shapeErr(what + ' (cursor)');
      next = String(v); break;
    }
    return { items: j[k], next };
  }

  // Fetch every page. If the site says there is more but the next page brings nothing new,
  // throw: a partial list could hide chats, a partial history would export a truncated chat.
  async function all(path, what, key, cap = Infinity) {
    const out = [], seen = new Set(), cursors = new Set();
    let cursor = null;
    for (let n = 0; n < PAGES; n++) {
      const q = cursor ? (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : '';
      const p = page(await json(await api(path + q), what), what);
      let fresh = 0;
      for (const it of p.items) {
        if (!isObj(it)) throw shapeErr(what + ' item');
        const k = key(it);
        if (seen.has(k)) continue;
        seen.add(k); out.push(it); fresh++;
        if (out.length >= cap) return { items: out, complete: false };
      }
      if (!p.next) return { items: out, complete: true };
      if (cursors.has(p.next) || !fresh) throw new Error(`${what}: could not read every page`);
      cursors.add(p.next);
      cursor = p.next;
    }
    throw new Error(`${what}: too many pages`);
  }

  const convId = c => typeof c.id === 'string' && ID.test(c.id) ? c.id : (() => { throw shapeErr('list item'); })();
  const listAll = cap => all('/conversations', 'list', convId, cap);

  // ---------- messages ----------
  function role(m) {
    const a = typeof m.author === 'string' ? m.author : isObj(m.author) ? (m.author.role || m.author.type) : (m.role || m.sender);
    if (typeof a !== 'string') return null;
    if (/^(human|user)$/i.test(a)) return 'user';
    if (/^(ai|bot|assistant|copilot)$/i.test(a)) return 'assistant';
    return null; // system / tool / unknown authors are not exported
  }
  function text(m) {
    const c = m.content;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) {
      return c.map(p => typeof p === 'string' ? p : isObj(p) && (p.type == null || /text/i.test(p.type)) && typeof p.text === 'string' ? p.text : '')
        .filter(Boolean).join('\n');
    }
    return typeof m.text === 'string' ? m.text : '';
  }
  const msgKey = m => typeof m.id === 'string' || typeof m.id === 'number' ? String(m.id) : `${m.createdAt || m.timestamp}|${JSON.stringify(m.content || m.text || '')}`;

  window.ChatSweepAdapter = {
    id: 'copilot',
    name: 'Copilot',
    canArchive: false, // Copilot has no archive
    canDelete: true,
    canExport: true,
    projectDetection: false, // consumer Copilot has no projects in the conversation list

    async listChats() {
      const { items } = await listAll(MAX);
      return items.map(c => {
        if (c.title != null && typeof c.title !== 'string') throw shapeErr('list item');
        const created = ts(c.createdAt || c.created_at || c.createTime);
        return {
          id: c.id,
          title: (c.title || '').trim() || 'Untitled',
          created,
          updated: ts(c.updatedAt || c.updated_at || c.updateTime || c.lastActivity) || created,
          pinned: !!(c.isPinned || c.pinned || c.pinnedAt),
          project: false,
          archived: false,
        };
      });
    },

    async deleteChat(id) {
      if (!ID.test(id)) throw new Error('delete: bad chat id');
      const r = await api('/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
      if (!r.ok) throw httpErr(r, 'delete');
      const j = await r.json().catch(() => null);
      if (isObj(j) && (j.success === false || j.error)) throw new Error('delete: site refused');
    },

    archiveChat() { throw new Error('archive: not supported on Copilot'); },

    // true only when the chat is provably gone
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on Copilot`);
      const r = await api('/conversations/' + encodeURIComponent(id) + '/history');
      if (r.status === 404 || r.status === 410) return true;
      if (r.ok) {
        const p = page(await json(r, 'verify'), 'verify');
        if (p.items.some(m => isObj(m) && role(m))) return false; // messages still readable
      } else if (r.status !== 400) throw httpErr(r, 'verify');
      // Ambiguous (empty history or 400): the chat must be absent from a complete conversation list.
      const { items, complete } = await listAll(Infinity);
      if (!complete) throw new Error('verify: could not read the whole chat list');
      return !items.some(c => c.id === id);
    },

    getOpenChatId() {
      const m = location.pathname.match(/\/chats?\/(?:conversation\/)?([A-Za-z0-9_-]{6,})/);
      return m ? m[1] : null;
    },

    async getChat(id, hint) {
      if (!ID.test(id)) throw new Error('get: bad chat id');
      const { items } = await all('/conversations/' + encodeURIComponent(id) + '/history', 'get', msgKey);
      const msgs = [];
      for (const m of items) {
        const r = role(m);
        if (!r) continue;
        const t = text(m);
        if (t.trim()) msgs.push({ role: r, text: t, time: ts(m.createdAt || m.created_at || m.timestamp) });
      }
      if (!msgs.length) throw new Error('get: no messages found');
      // Keep server order unless every message has a time, then sort oldest first.
      if (msgs.every(m => m.time)) msgs.sort((a, b) => a.time - b.time);
      return { id, site: 'Copilot', title: hint || 'Untitled', created: msgs[0].time, messages: msgs };
    },

    library: null, // no media library on Copilot
  };
})();
