// ChatSweep adapter for perplexity.ai (www.perplexity.ai and perplexity.ai)
// Everything site-specific lives here. If Perplexity changes, fix this file only.
// Uses the same same-origin /rest endpoints the Perplexity web app calls, with the user's own session cookie.
(() => {
  const Q = 'version=2.18&source=default';
  const PAGE = 100; // threads per list request
  const MAX = 5000; // hard cap on how many chats we list
  const MAX_ENTRY_PAGES = 50; // safety cap when a thread is paginated

  // slug -> { uuid, token } from the list; delete needs both and they only come from the list
  const keys = new Map();

  // Perplexity sends ISO times without a zone ("2025-01-02T03:04:05.678"); they are UTC.
  const ts = v => {
    if (v == null) return 0;
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    const s = String(v);
    return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z') || Date.parse(s) || 0;
  };
  const str = v => typeof v === 'string' && v ? v : null;
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }

  function api(path, opts = {}) {
    const h = { Accept: 'application/json' };
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch(path + (path.includes('?') ? '&' : '?') + Q, { ...opts, headers: h, credentials: 'include' });
  }

  async function listPage(offset, limit, what) {
    const r = await api('/rest/thread/list_ask_threads', {
      method: 'POST',
      body: JSON.stringify({ limit, offset, ascending: false, search_term: '' }),
    });
    if (!r.ok) throw httpErr(r, what);
    const j = await r.json().catch(() => null);
    const items = Array.isArray(j) ? j : j && Array.isArray(j.threads) ? j.threads : null;
    if (!items) throw shapeErr(what);
    for (const t of items) if (!t || !str(t.slug)) throw shapeErr(what + ' item');
    return items;
  }

  // GET /rest/thread/{slug}. Returns { status, j } without throwing on 404 so verify can use it.
  async function fetchThread(slug, cursor) {
    const r = await api('/rest/thread/' + encodeURIComponent(slug) + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
    if (r.status === 404 || r.status === 410) return { gone: true };
    if (!r.ok) throw httpErr(r, 'get');
    const j = await r.json().catch(() => null);
    if (!j || typeof j !== 'object') throw shapeErr('get');
    return { j };
  }

  // Answer text: newer responses carry blocks[].markdown_block.answer; older ones a JSON string in `text`
  // holding steps, the FINAL step's content.answer being another JSON string with an `answer` field.
  function answerOf(e) {
    if (Array.isArray(e.blocks)) {
      const md = e.blocks.filter(b => b && b.markdown_block && typeof b.markdown_block.answer === 'string');
      const main = md.find(b => b.intended_usage === 'ask_text') || md[0];
      if (main && main.markdown_block.answer.trim()) return main.markdown_block.answer;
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
      const out = [], seen = new Set();
      for (let off = 0; off < MAX; off += PAGE) {
        const items = await listPage(off, PAGE, 'list');
        let fresh = 0;
        for (const t of items) {
          if (seen.has(t.slug)) continue;
          seen.add(t.slug); fresh++;
          if (str(t.uuid) && str(t.read_write_token)) keys.set(t.slug, { uuid: t.uuid, token: t.read_write_token });
          else keys.delete(t.slug);
          const when = ts(t.last_query_datetime || t.updated_datetime || t.created_datetime);
          out.push({
            id: t.slug,
            title: (str(t.title) || str(t.first_query) || 'Untitled').slice(0, 200),
            created: ts(t.created_datetime) || when,
            updated: when,
            pinned: !!(t.is_pinned || t.pinned),
            project: !!(t.collection && (t.collection.uuid || t.collection.slug)), // thread lives in a Space
            archived: false,
          });
        }
        const last = items[items.length - 1];
        if (items.length < PAGE || !fresh || (last && last.has_next_page === false)) break;
      }
      return out;
    },

    async deleteChat(id) {
      const k = keys.get(id);
      if (!k) throw new Error('delete: thread id/token missing from list response (reload the list)');
      const r = await api('/rest/thread/delete_thread_by_entry_uuid', {
        method: 'DELETE',
        body: JSON.stringify({ entry_uuid: k.uuid, read_write_token: k.token }),
      });
      if (!r.ok) throw httpErr(r, 'delete');
      const j = await r.json().catch(() => ({}));
      if (j && (j.status === 'failed' || j.status === 'error' || j.success === false)) throw new Error('delete: site refused');
    },

    archiveChat() { throw new Error('archive: not supported on Perplexity'); },

    // true only when the thread can no longer be read; anything ambiguous throws instead of guessing
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on Perplexity`);
      const { gone, j } = await fetchThread(id);
      if (gone) { keys.delete(id); return true; }
      if (Array.isArray(j.entries)) {
        if (j.entries.length) return false;
        keys.delete(id); return true;
      }
      throw new Error('verify: could not confirm deletion (unexpected response shape)');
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
