// ChatSweep adapter for grok.com
// Everything site-specific lives here. If Grok changes, fix this file only.
// Uses the same same-origin requests the Grok web app makes (cookie session).
(() => {
  const CHAT = '/rest/app-chat';
  const PAGE = 100;
  const MAX_PAGES = 50;

  const ts = v => v == null ? 0 : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || 0);
  function httpErr(r, what) {
    const e = new Error(`${what}: HTTP ${r.status}`);
    e.status = r.status;
    if (r.status === 401 || r.status === 403) e.auth = true;
    return e;
  }
  const shapeErr = what => new Error(`${what}: unexpected response shape`);
  const api = (path, opts = {}) => fetch(path, {
    credentials: 'include', ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });

  // Ids of chats that live inside a Grok Project ("workspace"). Best effort:
  // returns null if Grok's projects endpoint can't be read.
  async function projectChatIds() {
    try {
      const r = await api('/rest/workspaces?pageSize=100');
      if (!r.ok) return null;
      const j = await r.json();
      const ws = j.workspaces || j.items;
      if (!Array.isArray(ws)) return null;
      const ids = new Set();
      for (const w of ws) {
        const wid = w.workspaceId || w.id;
        if (!wid) continue;
        const r2 = await api(`${CHAT}/conversations?pageSize=${PAGE}&workspaceId=${encodeURIComponent(wid)}`);
        if (!r2.ok) return null;
        const j2 = await r2.json();
        if (!Array.isArray(j2.conversations)) return null;
        j2.conversations.forEach(c => ids.add(c.conversationId));
      }
      return ids;
    } catch { return null; }
  }

  async function listChats() {
    const out = [];
    let token = '';
    for (let p = 0; p < MAX_PAGES; p++) {
      const r = await api(`${CHAT}/conversations?pageSize=${PAGE}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
      if (!r.ok) throw httpErr(r, 'list');
      const j = await r.json();
      if (!j || !Array.isArray(j.conversations)) throw shapeErr('list');
      for (const c of j.conversations) {
        if (!c || !c.conversationId) throw shapeErr('list item');
        out.push({
          id: c.conversationId,
          title: c.title || 'Untitled',
          created: ts(c.createTime),
          updated: ts(c.modifyTime || c.createTime),
          pinned: !!(c.starred || c.pinned),
          project: !!((Array.isArray(c.workspaces) && c.workspaces.length) || c.workspaceId || c.projectId),
          archived: false,
        });
      }
      token = j.nextPageToken;
      if (!token) break;
    }
    return out;
  }

  // ---- Library (Grok Imagine images & videos) ----
  const LIB_SOURCES = [
    { // Imagine posts
      name: 'post',
      async list() {
        const out = []; let cursor;
        for (let p = 0; p < MAX_PAGES; p++) {
          const r = await api('/rest/media/post/list', { method: 'POST', body: JSON.stringify({ limit: 40, ...(cursor ? { cursor } : {}) }) });
          if (!r.ok) throw httpErr(r, 'library list');
          const j = await r.json();
          if (!j || !Array.isArray(j.posts)) throw shapeErr('library list');
          const add = x => {
            if (!x || !x.id || !x.mediaUrl) return;
            const video = /video/i.test(x.mimeType || '') || /VIDEO/.test(x.mediaType || '');
            out.push({ id: x.id, url: x.mediaUrl, type: video ? 'video' : 'image', created: ts(x.createTime), name: x.prompt || '', mime: x.mimeType || '', src: 'post' });
          };
          j.posts.forEach(x => { add(x); (x.childPosts || []).forEach(add); });
          cursor = j.nextCursor;
          if (!cursor) break;
        }
        return out;
      },
      async remove(item) {
        const r = await api('/rest/media/post/delete', { method: 'POST', body: JSON.stringify({ id: item.id }) });
        if (!r.ok) throw httpErr(r, 'library delete');
      },
    },
    { // Files / assets
      name: 'asset',
      async list() {
        const out = []; let token = '';
        for (let p = 0; p < MAX_PAGES; p++) {
          const r = await api(`/rest/assets?pageSize=50${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
          if (!r.ok) throw httpErr(r, 'assets list');
          const j = await r.json();
          if (!j || !Array.isArray(j.assets)) throw shapeErr('assets list');
          for (const a of j.assets) {
            const mt = a.mimeType || '';
            if (!/^(image|video)\//.test(mt) || !a.key) continue;
            out.push({ id: a.assetId, url: 'https://assets.grok.com/' + a.key, type: mt.startsWith('video') ? 'video' : 'image', created: ts(a.createTime), name: a.name || '', mime: mt, src: 'asset' });
          }
          token = j.nextPageToken;
          if (!token) break;
        }
        return out;
      },
      async remove(item) {
        const r = await api('/rest/assets/' + encodeURIComponent(item.id), { method: 'DELETE' });
        if (!r.ok) throw httpErr(r, 'asset delete');
      },
    },
  ];

  async function libraryList() {
    let lastErr, any = false;
    const all = [];
    for (const s of LIB_SOURCES) {
      try { all.push(...await s.list()); any = true; } catch (e) { if (e.auth) throw e; lastErr = e; }
    }
    if (!any) throw lastErr || new Error('library: no source worked');
    return all;
  }

  window.ChatSweepAdapter = {
    id: 'grok',
    name: 'Grok',
    canArchive: false, // Grok has no archive; only delete

    async listChats() {
      const [list, proj] = await Promise.all([listChats(), projectChatIds()]);
      if (proj) list.forEach(c => { if (proj.has(c.id)) c.project = true; });
      this.projectDetection = !!proj;
      return list;
    },

    async deleteChat(id) {
      // Soft delete first (what the Grok UI uses); hard delete only if that route doesn't exist.
      let r = await api(`${CHAT}/conversations/soft/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (r.status === 404 || r.status === 405) r = await api(`${CHAT}/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!r.ok) throw httpErr(r, 'delete');
    },
    archiveChat() { throw new Error('Grok does not support archive'); },

    async verify(id) {
      const list = await listChats();
      return !list.some(c => c.id === id);
    },

    getOpenChatId() {
      const m = location.pathname.match(/\/c(?:hat)?\/([0-9a-zA-Z-]{8,})/) || location.search.match(/[?&]conversation=([0-9a-zA-Z-]{8,})/);
      return m ? m[1] : null;
    },

    async getChat(id, titleHint) {
      const r = await api(`${CHAT}/conversations/${encodeURIComponent(id)}/response-node?includeThreads=true`);
      if (!r.ok) throw httpErr(r, 'get');
      const j = await r.json();
      if (!j || !Array.isArray(j.responseNodes)) throw shapeErr('get');
      const ids = j.responseNodes.map(n => n.responseId).filter(Boolean);
      let responses = [];
      if (ids.length) {
        const r2 = await api(`${CHAT}/conversations/${encodeURIComponent(id)}/load-responses`, { method: 'POST', body: JSON.stringify({ responseIds: ids }) });
        if (!r2.ok) throw httpErr(r2, 'get responses');
        const j2 = await r2.json();
        if (!j2 || !Array.isArray(j2.responses)) throw shapeErr('get responses');
        const order = new Map(ids.map((x, i) => [x, i]));
        responses = j2.responses.slice().sort((a, b) => (order.get(a.responseId) ?? 0) - (order.get(b.responseId) ?? 0));
      }
      let title = titleHint;
      if (!title) title = (document.title || '').replace(/\s*[-|]\s*Grok\s*$/i, '').trim() || 'Untitled';
      return {
        id, site: 'Grok', title,
        created: responses[0] ? ts(responses[0].createTime) : 0,
        messages: responses.filter(x => x.message).map(x => ({
          role: /human|user/i.test(x.sender || '') ? 'user' : 'assistant',
          text: x.message, time: ts(x.createTime),
        })),
      };
    },

    library: {
      list: libraryList,
      async remove(item) {
        const s = LIB_SOURCES.find(x => x.name === item.src);
        await s.remove(item);
      },
      async verify(item) {
        const s = LIB_SOURCES.find(x => x.name === item.src);
        const list = await s.list();
        return !list.some(x => x.id === item.id);
      },
    },
  };
})();
