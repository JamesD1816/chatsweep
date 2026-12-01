// ChatSweep adapter for perplexity.ai (www.perplexity.ai and perplexity.ai)
// Everything site-specific lives here. If Perplexity changes, fix this file only.
// Uses the same same-origin /rest endpoints the Perplexity web app calls, with the user's own session cookie,
// plus the web app's x-app-apiclient / x-app-apiversion headers.
//   list:   POST   /rest/thread/list_ask_threads              {limit, offset, ascending, search_term}
//   read:   GET    /rest/thread/{slug}?with_parent_info=true&with_schematized_response=true&...&limit=50&offset=0&from_first=true
//           (paged with has_next_page / next_cursor -> &cursor=)
//   delete: DELETE /rest/thread/delete_thread_by_entry_uuid   {entry_uuid, read_write_token}  (both from the list)
//   verify: re-run the full list and confirm the slug is gone. The thread GET is NOT used for verify: it returned
//           HTTP 400 in live tests, which aborted deletes that had probably succeeded.
// Errors carry a short, token-scrubbed snippet of the response body ("delete: HTTP 400 — ...") for diagnosis.
(() => {
  const API_VERSION = '2.18';
  const Q = `version=${API_VERSION}&source=default`;
  const THREAD_Q = `with_parent_info=true&with_schematized_response=true&${Q}&limit=50&offset=0&from_first=true`;
  const PAGE = 100; // threads per list request
  const MAX = 5000; // hard cap on how many chats we list
  const MAX_ENTRY_PAGES = 50; // safety cap when a thread is paginated
  const VERIFY_TRIES = 3;
  const VERIFY_WAIT = 1500; // ms between verify re-lists

  // slug -> { uuid, token } from the list; delete needs these and they only come from the list
  const keys = new Map();

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Perplexity sends ISO times without a zone ("2025-01-02T03:04:05.678"); they are UTC.
  const ts = v => {
    if (v == null) return 0;
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    const s = String(v);
    return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z') || Date.parse(s) || 0;
  };
  const str = v => typeof v === 'string' && v ? v : null;

  // Short body snippet for error messages. Anything that looks like a token (long hex/base64/uuid-ish run) is removed.
  function scrub(text) {
    return String(text || '')
      .slice(0, 4000)
      .replace(/[A-Za-z0-9+/=_-]{24,}/g, '[…]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  }
  async function httpErr(r, what) {
    let snip = '';
    try { snip = scrub(await r.text()); } catch { /* body unreadable */ }
    const e = new Error(`${what}: HTTP ${r.status}${snip ? ' — ' + snip : ''}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }

  function api(path, opts = {}) {
    const h = { Accept: 'application/json', 'x-app-apiclient': 'default', 'x-app-apiversion': API_VERSION };
    if (opts.body) h['Content-Type'] = 'application/json';
    const url = /[?&]version=/.test(path) ? path : path + (path.includes('?') ? '&' : '?') + Q;
    return fetch(url, { ...opts, headers: h, credentials: 'include' });
  }

  async function listPage(offset, limit, what) {
    const r = await api('/rest/thread/list_ask_threads', {
      method: 'POST',
      body: JSON.stringify({ limit, offset, ascending: false, search_term: '' }),
    });
    if (!r.ok) throw await httpErr(r, what);
    const j = await r.json().catch(() => null);
    const items = Array.isArray(j) ? j : j && Array.isArray(j.threads) ? j.threads : null;
    if (!items) throw shapeErr(what);
    for (const t of items) if (!t || !str(t.slug)) throw shapeErr(what + ' item');
    return items;
  }

  // Every thread in the list (deduped by slug). complete=false when we stopped at the MAX cap, not at the end.
  async function listAll(what) {
    const out = [], seen = new Set();
    for (let off = 0; off < MAX; off += PAGE) {
      const items = await listPage(off, PAGE, what);
      let fresh = 0;
      for (const t of items) {
        if (seen.has(t.slug)) continue;
        seen.add(t.slug); fresh++; out.push(t);
      }
      const last = items[items.length - 1];
      if (items.length < PAGE || !fresh || (last && last.has_next_page === false)) return { threads: out, complete: true };
    }
    return { threads: out, complete: false };
  }

  // Delete keys for a list item. The list normally carries uuid + read_write_token; fall back to other entry-uuid
  // fields only if they are present.
  function keyOf(t) {
    const uuid = str(t.uuid) || str(t.thread && t.thread.uuid) || str(t.context_uuid) || str(t.backend_uuid);
    return uuid ? { uuid, token: str(t.read_write_token) } : null;
  }

  // GET /rest/thread/{slug} with the web app's full param set. 404/410 -> { gone: true }.
  async function fetchThread(slug, cursor) {
    const r = await api('/rest/thread/' + encodeURIComponent(slug) + '?' + THREAD_Q + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    if (r.status === 404 || r.status === 410) return { gone: true };
    if (!r.ok) throw await httpErr(r, 'get');
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== 'object') throw shapeErr('get');
    return { j };
  }

  // Answer text: newer responses carry blocks[].markdown_block (answer string, or chunks[]); older ones a JSON
  // string in `text` holding steps, the FINAL step's content.answer being another JSON string with an `answer` field.
  function answerOf(e) {
    if (Array.isArray(e.blocks)) {
      const md = e.blocks.filter(b => b && b.markdown_block && typeof b.markdown_block === 'object');
      const textOf = b => {
        const m = b.markdown_block;
        if (typeof m.answer === 'string' && m.answer.trim()) return m.answer;
        if (Array.isArray(m.chunks)) return m.chunks.filter(c => typeof c === 'string').join('');
        return '';
      };
      const main = md.find(b => b.intended_usage === 'ask_text' && textOf(b).trim()) || md.find(b => textOf(b).trim());
      if (main) return textOf(main);
    }
    let t = e.text;
    if (typeof t === 'string') { try { t = JSON.parse(t); } catch { return t; } }
    if (Array.isArray(t)) {
      const fin = t.find(s => s && s.step_type === 'FINAL');
      let a = fin && fin.content && fin.content.answer;
      if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return a; } }
      if (a && typeof a.answer === 'string') return a.answer;
    } else if (t && typeof t.answer === 'string') return t.answer;
    if (typeof e.answer === 'string') return e.answer;
    return '';
  }

  window.ChatSweepAdapter = {
    id: 'perplexity',
    name: 'Perplexity',
    canArchive: false, // Perplexity has no archive; only delete
    canDelete: true,
    canExport: true,
    projectDetection: true, // threads in Spaces are marked from the list's `collection` field

    async listChats() {
      const { threads } = await listAll('list');
      return threads.map(t => {
        const k = keyOf(t);
        if (k) keys.set(t.slug, k); else keys.delete(t.slug);
        const when = ts(t.last_query_datetime || t.updated_datetime || t.created_datetime);
        return {
          id: t.slug,
          title: (str(t.title) || str(t.first_query) || 'Untitled').slice(0, 200),
          created: ts(t.created_datetime) || when,
          updated: when,
          pinned: !!(t.is_pinned || t.pinned),
          project: !!(t.collection && (t.collection.uuid || t.collection.slug)), // thread lives in a Space
          archived: false,
        };
      });
    },

    async deleteChat(id) {
      const k = keys.get(id);
      if (!k) throw new Error('delete: no entry uuid for this thread in the list response (reload the list)');
      const body = { entry_uuid: k.uuid };
      if (k.token) body.read_write_token = k.token;
      const r = await api('/rest/thread/delete_thread_by_entry_uuid', { method: 'DELETE', body: JSON.stringify(body) });
      if (!r.ok) throw await httpErr(r, 'delete');
      const raw = await r.text().catch(() => '');
      let j = null;
      try { j = raw ? JSON.parse(raw) : null; } catch { /* non-JSON 2xx body: rely on verify */ }
      if (j && typeof j === 'object' && (j.status === 'failed' || j.status === 'error' || j.success === false || j.error)) {
        const snip = scrub(raw);
        throw new Error('delete: site refused' + (snip ? ' — ' + snip : ''));
      }
    },

    archiveChat() { throw new Error('archive: not supported on Perplexity'); },

    // true only when the slug is absent from a complete, successful re-list. List errors throw; never true on error.
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on Perplexity`);
      for (let i = 0; i < VERIFY_TRIES; i++) {
        if (i) await sleep(VERIFY_WAIT);
        const { threads, complete } = await listAll('verify');
        if (!threads.some(t => t.slug === id)) {
          if (!complete) throw new Error('verify: list too long to confirm deletion');
          keys.delete(id);
          return true;
        }
      }
      return false;
    },

    getOpenChatId() {
      const m = location.pathname.match(/^\/search\/([^/?#]+)/);
      return m ? decodeURIComponent(m[1]) : null;
    },

    async getChat(id, hint) {
      const entries = [], seenE = new Set();
      let cursor = null;
      for (let p = 0; p < MAX_ENTRY_PAGES; p++) {
        const { gone, j } = await fetchThread(id, cursor);
        if (gone) throw new Error('get: thread not found');
        if (!Array.isArray(j.entries)) throw shapeErr('get');
        let fresh = 0;
        for (const e of j.entries) {
          if (!e || typeof e !== 'object') throw shapeErr('get entry');
          const k = e.uuid || e.backend_uuid || e.frontend_uuid || `${p}:${entries.length}`;
          if (seenE.has(k)) continue;
          seenE.add(k); fresh++; entries.push(e);
        }
        // Stop unless the site says there is more AND hands us a new cursor that actually yields new entries.
        if (!j.has_next_page || !str(j.next_cursor) || j.next_cursor === cursor || !fresh) break;
        cursor = j.next_cursor;
      }
      const messages = [];
      for (const e of entries) {
        const time = ts(e.updated_datetime || e.created_datetime || e.entry_updated_datetime);
        const q = str(e.query_str) || str(e.query) || '';
        if (q.trim()) messages.push({ role: 'user', text: q, time });
        const a = answerOf(e);
        if (a.trim()) messages.push({ role: 'assistant', text: a, time });
      }
      if (entries.length && !messages.length) throw shapeErr('get messages');
      const first = entries[0] || {};
      const title = str(hint) || str(first.thread_title) || str(first.query_str) || 'Untitled';
      return { id, site: 'Perplexity', title: title.slice(0, 200), created: ts(first.created_datetime || first.updated_datetime), messages };
    },

    library: null, // no media library on Perplexity
  };
})();
