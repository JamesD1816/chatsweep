// ChatSweep Auto Clean: rule storage (chrome.storage.sync) and the pure planner that decides
// which chats a set of rules would delete. Loaded by every content script and by options.html.
(() => {
  'use strict';
  if (self.ChatSweepRules) return;

  const DAY = 864e5;
  const KEY = 'autoClean';
  // Every site with an adapter. Keep in sync with manifest.json content_scripts.
  const SITES = [
    ['chatgpt', 'ChatGPT'], ['claude', 'Claude'], ['gemini', 'Gemini'], ['copilot', 'Copilot'],
    ['deepseek', 'DeepSeek'], ['grok', 'Grok'], ['perplexity', 'Perplexity'],
  ];
  const TYPES = {
    olderThan: 'Delete chats older than X days',
    titleHas: 'Delete chats whose title contains…',
    protect: 'Never delete (protect)…',
    keepNewest: 'Keep only the newest N chats',
    junk: 'Delete junk chats (untitled, one-message, duplicates)',
  };
  const MODES = { off: 'Only when I press Auto Clean', open: 'Every time I open a supported site', weekly: 'Once a week, while a supported site is open' };
  const GRACE = DAY; // junk rules never touch chats used in the last 24 hours
  const UNTITLED = new Set(['', 'untitled', 'new chat', 'new conversation', 'untitled chat', 'new thread']);
  const isUntitled = t => UNTITLED.has(String(t || '').trim().toLowerCase());
  // Link to a chat on its own site (for the search page).
  const URLS = {
    chatgpt: id => `https://chatgpt.com/c/${id}`, claude: id => `https://claude.ai/chat/${id}`,
    gemini: id => `https://gemini.google.com/app/${String(id).replace(/^c_/, '')}`, copilot: id => `https://copilot.microsoft.com/chats/${id}`,
    deepseek: id => `https://chat.deepseek.com/a/chat/s/${id}`, grok: id => `https://grok.com/c/${id}`,
    perplexity: id => `https://www.perplexity.ai/search/${encodeURIComponent(id)}`,
  };
  const chatUrl = (site, id) => URLS[site] ? URLS[site](id) : '';

  const words = v => (Array.isArray(v) ? v : String(v || '').split(','))
    .map(w => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 50);
  const hasWord = (title, ws) => { const t = (title || '').toLowerCase(); return ws.some(w => t.includes(w)); };
  const siteName = id => (SITES.find(s => s[0] === id) || [id, id])[1];
  const appliesTo = (r, site) => !r.platforms || !r.platforms.length || r.platforms.includes(site);

  // Clean up anything read from storage so a bad value can never widen what gets deleted.
  function normalize(r) {
    if (!r || !TYPES[r.type]) return null;
    const out = {
      id: String(r.id || Math.random().toString(36).slice(2)),
      type: r.type,
      enabled: r.enabled !== false,
      platforms: Array.isArray(r.platforms) ? r.platforms.filter(p => SITES.some(s => s[0] === p)) : [],
    };
    if (r.type === 'olderThan') { out.days = Math.floor(+r.days); if (!(out.days >= 1)) return null; }
    if (r.type === 'keepNewest') { out.n = Math.floor(+r.n); if (!(out.n >= 1)) return null; }
    if (r.type === 'titleHas') { out.words = words(r.words); if (!out.words.length) return null; }
    if (r.type === 'protect') {
      out.words = words(r.words); out.pinned = !!r.pinned; out.project = !!r.project;
      if (!out.words.length && !out.pinned && !out.project) return null;
    }
    if (r.type === 'junk') {
      out.untitled = !!r.untitled; out.short = !!r.short; out.dupes = !!r.dupes;
      if (!out.untitled && !out.short && !out.dupes) return null;
    }
    return out;
  }

  async function load() {
    const v = (await chrome.storage.sync.get(KEY))[KEY] || {};
    return settings(v);
  }
  function settings(v) {
    const mode = MODES[v.mode] ? v.mode : (v.autoRun ? 'open' : 'off'); // autoRun = v1.2.0 setting
    return {
      mode, exportFirst: !!v.exportFirst, exportStyle: v.exportStyle === 'notes' ? 'notes' : 'zip',
      rules: (Array.isArray(v.rules) ? v.rules : []).map(normalize).filter(Boolean),
    };
  }
  async function save(cfg) {
    const v = settings(cfg);
    await chrome.storage.sync.set({ [KEY]: v });
    return v;
  }

  function describe(r) {
    const where = r.platforms && r.platforms.length ? r.platforms.map(siteName).join(', ') : 'all sites';
    let what;
    if (r.type === 'olderThan') what = `Delete chats not updated in ${r.days} day${r.days === 1 ? '' : 's'}`;
    else if (r.type === 'titleHas') what = `Delete chats whose title contains: ${r.words.join(', ')}`;
    else if (r.type === 'keepNewest') what = `Keep only the newest ${r.n} chat${r.n === 1 ? '' : 's'}, delete the rest`;
    else if (r.type === 'protect') {
      const p = [];
      if (r.words.length) p.push(`titles containing ${r.words.join(', ')}`);
      if (r.pinned) p.push('pinned / starred chats');
      if (r.project) p.push('Project chats');
      what = `Never delete ${p.join(', ')}`;
    } else if (r.type === 'junk') {
      const p = [];
      if (r.untitled) p.push('untitled / "New chat"');
      if (r.short) p.push('one-message');
      if (r.dupes) p.push('duplicate titles (keeps the newest)');
      what = `Delete junk chats: ${p.join(', ')}; skips chats used in the last day`;
    }
    return `${what} (${where})`;
  }

  // chats: adapter listChats() output. Returns { del: [{chat, reasons}], protectedCount, rules }.
  // Protect rules always win. Chats without a known date are never deleted by age-based rules.
  // extra.skip: ids never to delete (the open chat). extra.counts: { id: messageCount } for the one-message rule.
  function plan(chats, rules, site, now = Date.now(), extra = {}) {
    const skip = new Set(extra.skip || []), counts = extra.counts || {};
    const active = rules.map(normalize).filter(r => r && r.enabled && appliesTo(r, site));
    const prot = active.filter(r => r.type === 'protect');
    const isProtected = c => prot.some(r => (r.pinned && c.pinned) || (r.project && c.project) || (r.words.length && hasWord(c.title, r.words)));
    const live = chats.filter(c => c && c.id && !c.archived);
    const open = live.filter(c => !isProtected(c) && !skip.has(c.id));
    const reasons = new Map();
    const add = (c, why) => { if (!reasons.has(c.id)) reasons.set(c.id, []); reasons.get(c.id).push(why); };
    for (const r of active) {
      if (r.type === 'olderThan') {
        const cutoff = now - r.days * DAY;
        for (const c of open) if (c.updated && c.updated < cutoff) add(c, `older than ${r.days} days`);
      } else if (r.type === 'titleHas') {
        for (const c of open) if (hasWord(c.title, r.words)) add(c, 'title match');
      } else if (r.type === 'keepNewest') {
        const dated = open.filter(c => c.updated).sort((a, b) => b.updated - a.updated);
        for (const c of dated.slice(r.n)) add(c, `beyond newest ${r.n}`);
      } else if (r.type === 'junk') {
        const settled = open.filter(c => c.updated && c.updated < now - GRACE);
        if (r.untitled) for (const c of settled) if (isUntitled(c.title)) add(c, 'untitled');
        if (r.short) for (const c of settled) if (counts[c.id] != null && counts[c.id] <= 2) add(c, 'one message');
        if (r.dupes) {
          const groups = new Map();
          for (const c of open) {
            if (isUntitled(c.title) || !c.updated) continue;
            const k = c.title.trim().toLowerCase().replace(/\s+/g, ' ');
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(c);
          }
          for (const g of groups.values()) {
            if (g.length < 2) continue;
            g.sort((a, b) => b.updated - a.updated);
            for (const c of g.slice(1)) if (c.updated < now - GRACE) add(c, 'duplicate title');
          }
        }
      }
    }
    const del = open.filter(c => reasons.has(c.id))
      .sort((a, b) => (a.updated || 0) - (b.updated || 0))
      .map(chat => ({ chat, reasons: reasons.get(chat.id) }));
    return { del, protectedCount: live.length - open.length, rules: active };
  }

  // Rules a new user can add in one click.
  const STARTER = [
    { type: 'protect', pinned: true, project: true, words: [] },
    { type: 'olderThan', days: 90 },
    { type: 'junk', untitled: true, short: true, dupes: false },
  ];
  // True when some active rule needs message counts (one-message junk rule).
  const needsCounts = (rules, site) => rules.some(r => r.enabled && r.type === 'junk' && r.short && appliesTo(r, site));

  self.ChatSweepRules = { KEY, SITES, TYPES, MODES, STARTER, load, save, plan, describe, normalize, siteName, appliesTo, chatUrl, isUntitled, needsCounts };
})();
