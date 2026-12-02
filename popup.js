/* Snip — toolbar popup: who you are, your numbers, and a button that opens Snip on X. */
const S = self.Snip;
const $ = (id) => document.getElementById(id);
const X_URL = /^https:\/\/(x|twitter)\.com\//;

const style = document.createElement('style');
style.textContent = S.MASCOT_CSS;
document.head.appendChild(style);
$('ver').textContent = `v${S.VERSION}`;
$('crab').innerHTML = S.mascot('idle');
const crab = () => document.querySelector('#crab .snip-crab');
$('crab').addEventListener('click', () => S.react(crab()));
document.addEventListener('pointermove', (e) => S.gaze(crab(), { x: e.clientX, y: e.clientY }), { passive: true });

let me = null;

async function load() {
  const got = await chrome.storage.local.get('snip:me');
  me = got['snip:me'] || null;
  $('open').innerHTML = `${S.icon('scissors', 16)}<span>${me ? 'Open Snip on X' : 'Open X'}</span>`;
  if (!me) {
    $('hello').textContent = 'Clean up your X following';
    return;
  }
  $('hello').textContent = `Hi @${me.handle}`;
  const owner = me.handle.toLowerCase();
  const k = (n) => `snip:${owner}:${n}`;
  const d = await chrome.storage.local.get([k('data'), k('unfollowers'), k('daily')]);
  const data = d[k('data')];
  if (!data) {
    $('lead').textContent = 'Open Snip on X and scan who you follow. It takes seconds.';
    return;
  }
  const users = data.users.filter((u) => !u.unfollowed);
  const daily = d[k('daily')];
  const set = (key, v) => { document.querySelector(`[data-k="${key}"]`).textContent = v; };
  set('notBack', S.fmtInt(users.filter((u) => u.followsYou === false).length));
  if (data.activity) set('ghosts', S.fmtInt(users.filter((u) => u.gone || (u.lastTweet != null && Date.now() - u.lastTweet > 90 * S.DAY)).length));
  else {
    set('ghosts', S.fmtInt(users.filter((u) => u.followsYou).length));
    document.querySelector('[data-k="ghosts"] + span').textContent = 'Mutuals';
  }
  set('left', S.fmtInt((d[k('unfollowers')] || []).length));
  set('today', S.fmtInt(daily?.day === S.dayKey() ? daily.count : 0));
  $('stats').hidden = false;
  $('lead').textContent = `${S.fmtInt(users.length)} accounts followed · scanned ${S.fmtAgo(data.at)}`;
}

$('open').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && X_URL.test(tab.url || '')) {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'snip:open' }).catch(() => null);
    if (r?.ok) return window.close();
    if (r && !r.ok) {
      const n = $('notice');
      n.hidden = false;
      n.textContent = 'Log in to X in this tab first, then open Snip again.';
      return;
    }
    await chrome.storage.local.set({ 'snip:open': Date.now() }); // tab opened before Snip was installed
    await chrome.tabs.reload(tab.id);
    return window.close();
  }
  await chrome.storage.local.set({ 'snip:open': Date.now() });
  await chrome.tabs.create({ url: me ? `https://x.com/${me.handle}` : 'https://x.com/home' });
  window.close();
});

load();

// Store builds: which plan, and the way to Pro. Unpacked builds show nothing new.
self.SyferPro?.ready().then(async (s) => {
  if (s.tier === 'dev') return;
  const b = document.getElementById('plan');
  b.hidden = false;
  if (s.tier === 'pro') {
    b.textContent = `Snip ${SyferPro.label()}`;
    b.disabled = true;
    return;
  }
  b.innerHTML = `Free plan · ${await SyferPro.left('unfollow')} unfollows left today · <b>Go Pro</b>`;
  b.addEventListener('click', () => SyferPro.sheet());
});
