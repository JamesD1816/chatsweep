// ChatSweep background: payments (ExtensionPay), downloads, PDF print page.
// No chat content is ever sent anywhere; ExtensionPay only sees payment status.
if (typeof ExtPay === 'undefined' && typeof importScripts === 'function') importScripts('vendor/ExtPay.js');

const EXTPAY_ID = 'chatsweepers'; // <-- your ExtensionPay extension id (see SETUP.md)
const extpay = ExtPay(EXTPAY_ID);
extpay.startBackground();
try { extpay.onPaid.addListener(() => chrome.storage.local.set({ proCache: { paid: true, at: Date.now() } })); } catch (e) { console.warn(e); }

async function getUser(fresh) {
  const { proCache } = await chrome.storage.local.get('proCache');
  if (!fresh && proCache && Date.now() - proCache.at < 3600e3) return proCache;
  try {
    const u = await extpay.getUser();
    const v = { paid: !!u.paid, at: Date.now(), plan: (u.plan && u.plan.nickname) || null };
    await chrome.storage.local.set({ proCache: v });
    return v;
  } catch (e) {
    // Offline or ExtensionPay down: keep the last known status.
    return proCache || { paid: false, error: String(e) };
  }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const clean = s => s.replace(/[\\:*?"<>|\x00-\x1f]+/g, '_');

async function handle(m) {
  switch (m && m.type) {
    case 'getUser': return getUser(m.fresh);
    case 'upgrade': extpay.openPaymentPage(m.plan); return {};
    case 'login': extpay.openLoginPage(); return {};
    case 'openOptions': await chrome.runtime.openOptionsPage(); return {};
    case 'print':
      await chrome.storage.session.set({ printDoc: m.doc });
      await chrome.tabs.create({ url: chrome.runtime.getURL('print.html') });
      return {};
    case 'download': {
      const errors = [];
      for (const it of m.items || []) {
        try {
          await chrome.downloads.download({ url: it.url, filename: clean(m.folder) + '/' + clean(it.filename), conflictAction: 'uniquify', saveAs: false });
        } catch (e) { errors.push(String(e)); }
        await wait(300);
      }
      return errors.length ? { error: errors.slice(0, 3).join('; ') } : { ok: true };
    }
  }
  return { error: 'unknown message' };
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  handle(m).then(reply, e => reply({ error: String(e) }));
  return true;
});
