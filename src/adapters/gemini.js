// ChatSweep adapter for gemini.google.com
// Everything site-specific lives here. If Gemini changes, fix this file only.
// Uses the same same-origin "batchexecute" RPCs the Gemini web app makes, with the user's own session
// (the page's SNlM0e "at" token, read from WIZ_global_data in the app HTML). No API keys.
//
// These RPCs are undocumented and positional (arrays, not named fields), so every parse below is
// defensive: anything that does not look exactly as expected throws instead of guessing.
//
// Supported: list chats, export (Markdown/PDF/ZIP), delete.
// Delete uses the delete RPC (GzXR5e, payload [chatId]). It returns no useful confirmation, so a delete
// only counts as done when verify() re-lists ALL chats (pinned + unpinned, every page) and the id is gone.
// An empty chat read is NOT treated as proof (the read RPC returns nothing for many failure modes), and
// a list that errors, hits the cap or stops paging early is treated as "not verified".
// Gems: list rows carry no reliable Gem marker, so project is always false (projectDetection:false).
// Gemini has no archive.
(() => {
  const RPC = { list: 'MaZiqc', read: 'hNvQHb', del: 'GzXR5e' };
  const VERIFY_TRIES = 3, VERIFY_WAIT = 1500;
  const MAX = 5000; // hard cap on how many chats we list
  const TURNS = 1000; // turns requested per chat read
  const CHAT_ID = /^c_[0-9a-f]{6,}$/i;

  // Multi-account: /u/1/app/... -> every endpoint lives under /u/1
  const prefix = () => { const m = location.pathname.match(/^\/u\/\d+(?=\/)/); return m ? m[0] : ''; };

  let ctx = null, ctxAt = 0, reqid = 1000 + Math.floor(Math.random() * 9000);

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  // Google protobuf timestamps arrive as [seconds, nanos]
  const isStamp = v => Array.isArray(v) && typeof v[0] === 'number' && v[0] > 1e9 && v[0] < 1e10 &&
    (v.length === 1 || typeof v[1] === 'number' || v[1] == null);
  const stamp = v => isStamp(v) ? v[0] * 1000 + Math.floor((v[1] || 0) / 1e6) : 0;
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  function shapeErr(what) { return new Error(`${what}: unexpected response shape`); }
  function authErr() { const e = new Error('Not signed in to Gemini'); e.auth = true; return e; }

  // ---------- session context (at token, build label, session id) ----------
  const pick = (html, key) => { const m = html.match(new RegExp('"' + key + '":"((?:[^"\\\\]|\\\\.)*)"')); return m ? JSON.parse('"' + m[1] + '"') : null; };

  async function context(force) {
    if (ctx && !force && Date.now() - ctxAt < 5 * 60e3) return ctx;
    const r = await fetch(prefix() + '/app', { credentials: 'include' });
    if (!r.ok) throw httpErr(r, 'session');
    if (!/^https:\/\/gemini\.google\.com\//.test(r.url)) throw authErr(); // redirected to the sign-in page
    const html = await r.text();
    const at = pick(html, 'SNlM0e');
    if (!at) throw authErr(); // signed-out pages carry no SNlM0e
    ctx = { at, bl: pick(html, 'cfb2h'), sid: pick(html, 'FdrFJe') };
    ctxAt = Date.now();
    return ctx;
  }

  // ---------- batchexecute ----------
  // Response: ")]}'" then length-prefixed chunks, each one JSON line such as
  // [["wrb.fr","<rpcid>","<payload json>",null,null,null,"generic"],["di",42],...]
  // allowNull: a null payload WITHOUT an error code is accepted (some write RPCs answer that way).
  function parseEnvelope(text, rpcid, what, allowNull) {
    const body = text.replace(/^\)\]\}'\s*/, '');
    let found = null;
    for (const line of body.split('\n')) {
      const s = line.trim();
      if (!s.startsWith('[')) continue;
      let chunk;
      try { chunk = JSON.parse(s); } catch { continue; }
      if (!Array.isArray(chunk)) continue;
      for (const e of chunk) {
        if (!Array.isArray(e)) continue;
        if (e[0] === 'er') throw new Error(`${what}: site error ${JSON.stringify(e.slice(1, 4))}`);
        if (e[0] === 'wrb.fr' && e[1] === rpcid) found = e;
      }
    }
    if (!found) throw shapeErr(what);
    if (typeof found[2] !== 'string') {
      // null payload = RPC rejected; an error code sits at index 5, e.g. [7] permission / [16] unauthenticated
      const code = Array.isArray(found[5]) ? found[5][0] : found[5];
      if (allowNull && found[2] == null && code == null) return null;
      const e = new Error(`${what}: site refused${code != null ? ` (${code})` : ''}`);
      if (code === 16 || code === 7) e.auth = true;
      throw e;
    }
    try { return JSON.parse(found[2]); } catch { throw shapeErr(what); }
  }

  async function rpc(rpcid, payload, what, retry = true, allowNull = false) {
    const c = await context(!retry);
    const q = new URLSearchParams({
      rpcids: rpcid,
      'source-path': location.pathname.replace(/^\/u\/\d+/, '') || '/app',
      hl: document.documentElement.lang || 'en',
      _reqid: String(reqid += 100000),
      rt: 'c',
    });
    if (c.bl) q.set('bl', c.bl);
    if (c.sid) q.set('f.sid', c.sid);
    const body = new URLSearchParams({
      'f.req': JSON.stringify([[[rpcid, JSON.stringify(payload), null, 'generic']]]),
      at: c.at,
    });
    const r = await fetch(`${prefix()}/_/BardChatUi/data/batchexecute?${q}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Same-Domain': '1' },
      body: body.toString(),
    });
    // A stale "at" token gives 400/401: refresh it once and retry.
    if ((r.status === 400 || r.status === 401) && retry) { ctx = null; return rpc(rpcid, payload, what, false, allowNull); }
    if (!r.ok) throw httpErr(r, what);
    return parseEnvelope(await r.text(), rpcid, what, allowNull);
  }

  // ---------- list ----------
  const isChatRow = v => Array.isArray(v) && typeof v[0] === 'string' && CHAT_ID.test(v[0]);

  // Find the array of chat rows anywhere in the (small) top of the response, plus a next-page token.
  function parseListPage(j, what) {
    if (j == null) return { rows: [], next: null };
    if (!Array.isArray(j)) throw shapeErr(what);
    let rows = null, next = null;
    for (const v of j) {
      if (Array.isArray(v) && v.length && v.every(isChatRow)) {
        if (rows) throw shapeErr(what + ' (two chat lists)');
        rows = v;
      } else if (typeof v === 'string' && v && !CHAT_ID.test(v)) next = v;
    }
    if (!rows) {
      // No chat list: only acceptable when the response carries nothing at all (no chats).
      if (j.some(v => Array.isArray(v) && v.length)) throw shapeErr(what);
      return { rows: [], next: null };
    }
    return { rows, next };
  }

  // strict: used by verify. Throws instead of returning a list that may be partial
  // (cap reached, paging loop, or "more pages" with an empty page).
  async function listFilter(pinnedFlag, what, strict) {
    const out = [], seenTokens = new Set();
    let token = null;
    for (;;) {
      if (out.length >= MAX) { if (strict) throw new Error(`${what}: too many chats to check the full list`); break; }
      const page = parseListPage(await rpc(RPC.list, [13, token, [pinnedFlag, null, 1]], what), what);
      out.push(...page.rows);
      if (!page.next) break;
      if (!page.rows.length || seenTokens.has(page.next)) { if (strict) throw new Error(`${what}: list paging stopped early`); break; }
      seenTokens.add(page.next);
      token = page.next;
    }
    return out;
  }

  // Ids from the last full listChats(), used to spot a suspiciously empty list during verify.
  let known = new Set();

  async function listAllIds(strict) {
    const pinned = await listFilter(1, 'list pinned', strict);
    const rest = await listFilter(0, 'list', strict);
    return { pinned, rest };
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function toChat(row, pinned) {
    if (typeof row[1] !== 'string' && row[1] != null) throw shapeErr('list item');
    const t = row.find(isStamp);
    return {
      id: row[0],
      title: row[1] || 'Untitled',
      created: stamp(t),
      updated: stamp(t),
      pinned: pinned || row[2] === true,
      project: false,
      archived: false,
    };
  }

  // ---------- read ----------
  // A turn looks like: [[cid, rid], [cid, rid, rcid], [[userText, ...], ...], [[candidate, ...], ...], [sec, nanos], ...]
  // and a candidate: [rcid, [text, ...], ...]
  const isTurn = t => Array.isArray(t) && Array.isArray(t[0]) && typeof t[0][0] === 'string' && CHAT_ID.test(t[0][0]);

  function parseTurn(t, cid) {
    if (t[0][0] !== cid) throw shapeErr('get turn (wrong chat)');
    const rid = typeof t[0][1] === 'string' ? t[0][1] : null;
    const user = Array.isArray(t[2]) && Array.isArray(t[2][0]) && typeof t[2][0][0] === 'string' ? t[2][0][0] : null;
    let reply = null;
    const cands = Array.isArray(t[3]) && Array.isArray(t[3][0]) ? t[3][0].filter(c => Array.isArray(c) && Array.isArray(c[1]) && typeof c[1][0] === 'string') : [];
    if (cands.length) {
      const chosen = Array.isArray(t[1]) && typeof t[1][2] === 'string' ? cands.find(c => c[0] === t[1][2]) : null;
      reply = (chosen || cands[0])[1][0];
    }
    if (user == null && reply == null) throw shapeErr('get turn');
    return { rid, user, reply, time: stamp(t.find(isStamp)) };
  }

  function parseReadPage(j, cid) {
    if (!Array.isArray(j) || !Array.isArray(j[0])) throw shapeErr('get');
    if (!j[0].every(isTurn)) throw shapeErr('get turns');
    const next = j.slice(1).find(v => typeof v === 'string' && v) || null;
    return { turns: j[0].map(t => parseTurn(t, cid)), next };
  }

  async function readAll(cid) {
    const turns = [], rids = new Set(), tokens = new Set();
    let token = null;
    for (;;) {
      const page = parseReadPage(await rpc(RPC.read, [cid, TURNS, token, 1, [0], [4], null, 1], 'get'), cid);
      let fresh = 0;
      for (const t of page.turns) {
        const key = t.rid || `${t.time}|${t.user}`;
        if (rids.has(key)) continue;
        rids.add(key); turns.push(t); fresh++;
      }
      if (!page.next) break;
      // The site says there is more; if paging makes no progress we must not hand back a partial chat.
      if (tokens.has(page.next) || !fresh) throw new Error('get: could not read the whole chat');
      tokens.add(page.next);
      token = page.next;
    }
    return turns;
  }

  window.ChatSweepAdapter = {
    id: 'gemini',
    name: 'Gemini',
    canArchive: false, // Gemini has no archive
    canDelete: true, // verified by re-listing all chats, see top of file
    canExport: true,
    projectDetection: false, // Gemini chat rows carry no reliable project/Gem marker

    async listChats() {
      // The web app lists pinned and unpinned chats with separate calls (filter flag 1 / 0).
      const { pinned, rest } = await listAllIds(false);
      known = new Set([...pinned, ...rest].map(r => r[0]));
      const out = [], seen = new Set();
      for (const [rows, isPinned] of [[pinned, true], [rest, false]]) {
        for (const row of rows) {
          if (seen.has(row[0])) continue;
          seen.add(row[0]);
          out.push(toChat(row, isPinned));
          if (out.length >= MAX) return out;
        }
      }
      return out;
    },

    async deleteChat(id) {
      if (!CHAT_ID.test(id)) throw new Error('delete: bad chat id');
      // Throws on HTTP errors, "er" envelopes and rejected RPCs (auth codes 7/16 set e.auth).
      // The answer carries no confirmation; verify() is what proves the delete.
      await rpc(RPC.del, [id], 'delete', true, true);
    },
    archiveChat() { throw new Error('archive: not supported on Gemini'); },

    // Returns true only when a complete, successful list of all chats no longer contains id.
    // Never returns true on error; rethrows the last error (keeps e.auth / e.status) if every try failed.
    async verify(id, action) {
      if (action !== 'delete') throw new Error(`verify ${action}: not supported on Gemini`);
      let lastErr = null;
      for (let i = 0; i < VERIFY_TRIES; i++) {
        if (i) await sleep(VERIFY_WAIT);
        try {
          const { pinned, rest } = await listAllIds(true);
          const ids = new Set([...pinned, ...rest].map(r => r[0]));
          if (ids.has(id)) { lastErr = null; continue; } // still listed: maybe not propagated yet
          // An empty list while we know of other chats looks like a failed read, not a delete.
          if (!ids.size && [...known].some(k => k !== id)) { lastErr = new Error('verify delete: chat list came back empty'); continue; }
          known.delete(id);
          return true;
        } catch (e) {
          if (e.auth) throw e;
          lastErr = e;
        }
      }
      if (lastErr) throw lastErr;
      return false;
    },

    getOpenChatId() {
      const m = location.pathname.match(/\/app\/([0-9a-f]{6,})/i);
      return m ? 'c_' + m[1] : null;
    },

    async getChat(id, hint) {
      if (!CHAT_ID.test(id)) throw new Error('get: bad chat id');
      const turns = await readAll(id);
      if (!turns.length) throw new Error('get: no messages found');
      // Turns come newest first; sort by time when every turn has one, otherwise just reverse.
      if (turns.every(t => t.time)) turns.sort((a, b) => a.time - b.time); else turns.reverse();
      const messages = [];
      for (const t of turns) {
        if (t.user && t.user.trim()) messages.push({ role: 'user', text: t.user, time: t.time });
        if (t.reply && t.reply.trim()) messages.push({ role: 'assistant', text: t.reply, time: t.time });
      }
      if (!messages.length) throw new Error('get: no messages found');
      return { id, site: 'Gemini', title: hint || 'Untitled', created: turns[0].time, messages };
    },

    library: null, // no media library on Gemini
  };
})();
