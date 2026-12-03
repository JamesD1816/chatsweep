(async () => {
  const $ = id => document.getElementById(id);
  const send = m => chrome.runtime.sendMessage(m);
  const { usage = [], schedule = { enabled: false, days: 30 }, errorLog = [] } = await chrome.storage.local.get(['usage', 'schedule', 'errorLog']);
  const used = usage.filter(t => Date.now() - t < 7 * 864e5).length;
  $('left').textContent = `${Math.max(0, 25 - used)} / 25`;
  $('sched').checked = !!schedule.enabled;
  $('days').value = schedule.days || 30;

  let pro = false;
  try { pro = !!(await send({ type: 'getUser', fresh: true })).paid; } catch {}
  $('plan').textContent = pro ? 'Pro' : 'Free';
  if (pro) {
    $('left').textContent = 'Unlimited';
    $('leftLabel').textContent = 'Thanks for supporting ChatSweep!';
    $('upgrade').textContent = 'Manage subscription';
    $('login').hidden = true;
  }
  $('upgrade').onclick = () => send({ type: 'upgrade' });
  $('login').onclick = () => send({ type: 'login' });

  const save = () => chrome.storage.local.set({ schedule: { enabled: $('sched').checked, days: Math.max(1, +$('days').value || 30) } });
  $('sched').onchange = () => {
    if ($('sched').checked && !pro) { $('sched').checked = false; send({ type: 'upgrade' }); return; }
    save();
  };
  $('days').onchange = save;

  // ---------- Auto Clean ----------
  const ac = await self.ChatSweepRules.load();
  const on = ac.rules.filter(r => r.enabled).length;
  $('acTag').textContent = pro ? '' : '(Pro) 🔒';
  if (pro) $('acInfo').textContent = on ? `${on} rule${on > 1 ? 's' : ''} on${ac.autoRun ? ' · runs when you open a site' : ''}.` : 'No rules yet. Add some with Edit rules.';
  $('acRules').onclick = () => { send({ type: 'openOptions' }); window.close(); };
  $('acRun').onclick = async () => {
    if (!pro) return send({ type: 'upgrade' });
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const r = tab && await chrome.tabs.sendMessage(tab.id, { type: 'autoClean' });
      if (!r || !r.ok) throw new Error('no reply');
      window.close();
    } catch { $('acMsg').textContent = 'Open a supported AI chat site in this tab first.'; }
  };

  $('copylog').textContent = `Copy error log (${errorLog.length})`;
  $('copylog').onclick = async () => {
    await navigator.clipboard.writeText(JSON.stringify(errorLog, null, 2));
    $('copylog').textContent = 'Copied – paste it into a support email';
  };
})();
