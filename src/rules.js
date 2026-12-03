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
  };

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
    return out;
  }

  async function load() {
    const v = (await chrome.storage.sync.get(KEY))[KEY] || {};
    return { autoRun: !!v.autoRun, rules: (Array.isArray(v.rules) ? v.rules : []).map(normalize).filter(Boolean) };
  }
  async function save(cfg) {
    const v = { autoRun: !!cfg.autoRun, rules: (cfg.rules || []).map(normalize).filter(Boolean) };
    await chrome.storage.sync.set({ [KEY]: v });
    return v;
  }

  function describe(r) {
    const where = r.platforms && r.platforms.length ? r.platforms.map(siteName).join(', ') : 'all sites';
    let what;
    if (r.type === 'olderThan') what = `Delete chats not updated in ${r.days} day${r.days === 1 ? '' : 's'}`;
    else if (r.type === 'titleHas') what = `Delete chats whose title contains: ${r.words.join(', ')}`;
    else if (r.type === 'keepNewest') what = `Keep only the newest ${r.n} chat${r.n === 1 ? '' : 's'}, delete the rest`;
    else {
      const p = [];
      if (r.words.length) p.push(`titles containing ${r.words.join(', ')}`);
      if (r.pinned) p.push('pinned / starred chats');
      if (r.project) p.push('Project chats');
      what = `Never delete ${p.join(', ')}`;
    }
    return `${what} (${where})`;
  }

  // chats: adapter listChats() output. Returns { del: [{chat, reasons}], protectedCount, rules }.
  // Protect rules always win. Chats without a known date are never deleted by age-based rules.
  function plan(chats, rules, site, now = Date.now()) {
    const active = rules.map(normalize).filter(r => r && r.enabled && appliesTo(r, site));
    const prot = active.filter(r => r.type === 'protect');
    const isProtected = c => prot.some(r => (r.pinned && c.pinned) || (r.project && c.project) || (r.words.length && hasWord(c.title, r.words)));
    const live = chats.filter(c => c && c.id && !c.archived);
    const open = live.filter(c => !isProtected(c));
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
      }
    }
    const del = open.filter(c => reasons.has(c.id))
      .sort((a, b) => (a.updated || 0) - (b.updated || 0))
      .map(chat => ({ chat, reasons: reasons.get(chat.id) }));
    return { del, protectedCount: live.length - open.length, rules: active };
  }

  self.ChatSweepRules = { KEY, SITES, TYPES, load, save, plan, describe, normalize, siteName, appliesTo };
})();
