(async () => {
  const $ = id => document.getElementById(id);
  const send = m => chrome.runtime.sendMessage(m);
  const { usage = [], schedule = { enabled: false, days: 30 }, errorLog = [], stats = {}, siteChecks = {} } =
    await chrome.storage.local.get(['usage', 'schedule', 'errorLog', 'stats', 'siteChecks']);
  $('cleaned').textContent = stats.total ? `🧹 ${stats.total.toLocaleString()} AI chats cleaned so far` : '';
  $('q').onkeydown = e => {
    if (e.key !== 'Enter') return;
    chrome.tabs.create({ url: 'search.html' + ($('q').value.trim() ? '?q=' + encodeURIComponent($('q').value.trim()) : '') });
    window.close();
  };
  // Ask the ChatSweep bar on the current tab to do something; false when this tab isn't a supported site.
  async function toTab(type) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const r = tab && await chrome.tabs.sendMessage(tab.id, { type });
      return !!(r && r.ok);
    } catch { return false; }
  }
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
  const when = { off: '', open: ' · preview opens with each site', weekly: ' · preview weekly' }[ac.mode];
  if (pro) $('acInfo').textContent = on ? `${on} rule${on > 1 ? 's' : ''} on${when}${ac.exportFirst ? ' · exports first' : ''}.` : 'No rules yet. Add some in Rules & settings.';
  $('acRules').onclick = () => { send({ type: 'openOptions' }); window.close(); };
  $('acRun').onclick = async () => {
    if (!pro) return send({ type: 'upgrade' });
    if (await toTab('autoClean')) window.close();
    else $('acMsg').textContent = 'Open a supported AI chat site in this tab first.';
  };
  $('sitecheck').onclick = async () => {
    if (await toTab('siteCheck')) window.close();
    else $('sitecheck').textContent = 'Open a supported AI site first';
  };
  const checks = Object.values(siteChecks);
  $('copychecks').hidden = !checks.length;
  $('copychecks').textContent = `Copy site checks (${checks.length})`;
  $('copychecks').onclick = async () => {
    await navigator.clipboard.writeText(checks.sort((a, b) => b.at - a.at).map(c => c.text).join('\n\n'));
    $('copychecks').textContent = 'Copied';
  };

  // Unpacked developer copy only: Test Pro for filming and testing. Store copies never show this.
  let dev = false; try { dev = (await chrome.management.getSelf()).installType === 'development'; } catch {}
  if (dev) {
    const { devPro } = await chrome.storage.local.get('devPro');
    $('devpro').hidden = false;
    $('devpro').textContent = devPro ? 'Test Pro: on (turn off)' : 'Test Pro: off (turn on)';
    $('devpro').onclick = async () => {
      await chrome.storage.local.set({ devPro: !devPro, proCache: null });
      $('devpro').textContent = 'Done. Reload the AI site tabs (F5).';
    };
  }

  $('copylog').textContent = `Copy error log (${errorLog.length})`;
  $('copylog').onclick = async () => {
    await navigator.clipboard.writeText(JSON.stringify(errorLog, null, 2));
    $('copylog').textContent = 'Copied – paste it into a support email';
  };
})();
