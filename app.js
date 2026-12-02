/* Snip — the app on x.com. Knows who you are from X's own page, scans who you follow,
   lets you filter, protect and unfollow, and remembers who unfollowed you. Everything stays local. */
(() => {
  'use strict';
  if (window.top !== window || window.__snipApp) return;
  window.__snipApp = true;

  const S = self.Snip;
  const $ = (s, r = document) => r.querySelector(s);
  const rand = (a, b) => a + Math.random() * (b - a);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeout = 5000, every = 120) {
    const end = Date.now() + timeout;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) return null;
      await wait(every);
    }
  }
  const alive = () => {
    try { return !!chrome.runtime?.id; } catch (_) { return false; }
  };
  const store = {
    get: (k) => (alive() ? chrome.storage.local.get(k).catch(() => ({})) : Promise.resolve({})),
    set: (o) => (alive() ? chrome.storage.local.set(o).catch(() => {}) : Promise.resolve()),
  };

  // ------------------------------------------------------------------ state
  let me = null; // { handle, name, avatar, id, followers, following }
  let owner = ''; // lowercase handle: every account keeps its own data
  const K = (name) => `snip:${owner}:${name}`;
  let data = null; // { at, mode, activity, users }
  let byId = new Map();
  let settings = S.clone(S.DEFAULTS);
  let protectedMap = {};
  let history = [];
  let unfollowers = [];
  let snapshot = null; // { at, ids } your followers at the last quick scan
  let lastDiff = null; // { at, lost, gained }
  let daily = { day: S.dayKey(), count: 0 };
  const ui = { open: false, tab: 'review', search: '', shown: 0, list: [], sel: new Set(), justDone: new Set(), scanning: null, error: '', queue: null };
  // followers mode: the fake follower check
  const DX = self.SnipDetect;
  let fans = null; // { at, via, total, capped, users } your followers, newest first
  let fansById = new Map();
  let fanKeep = {}; // followers you keep: never flagged
  let fanGone = []; // followers Snip removed
  let judged = null; // detect.js verdicts for the whole list (batch proof needs all of it)
  let fanEngaged = new Set(); // people who liked or reposted your latest posts: never flagged
  const DEAD_STEPS = [90, 180, 365, 730]; // "dead after" slider
  const DEAD_LABEL = { 90: '3 months', 180: '6 months', 365: '1 year', 730: '2 years' };
  Object.assign(ui, { mode: 'following', ftab: 'flagged', fsel: new Set(), fdone: new Set(), ferror: '', fdiag: [] });

  const loadAccount = async () => {
    const got = await store.get(['snip:settings', K('data'), K('protected'), K('history'), K('unfollowers'), K('snapshot'), K('diff'), K('daily'), K('fans'), K('fanKeep'), K('fanGone'), K('mode')]);
    settings = S.merge(S.DEFAULTS, got['snip:settings'] || {});
    data = got[K('data')] || null;
    byId = new Map((data?.users || []).map((u) => [u.id, u]));
    protectedMap = got[K('protected')] || {};
    history = got[K('history')] || [];
    unfollowers = got[K('unfollowers')] || [];
    snapshot = got[K('snapshot')] || null;
    lastDiff = got[K('diff')] || null;
    daily = got[K('daily')]?.day === S.dayKey() ? got[K('daily')] : { day: S.dayKey(), count: 0 };
    setFans(got[K('fans')] || null);
    fanKeep = got[K('fanKeep')] || {};
    fanGone = got[K('fanGone')] || [];
    ui.mode = got[K('mode')] === 'followers' ? 'followers' : 'following';
  };
  let saveT = 0;
  const saveData = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => store.set({ [K('data')]: data }), 400);
  };
  const saveSettings = () => store.set({ 'snip:settings': settings });

  // ------------------------------------------------------------------ talking to X (through inject.js)
  let reqN = 0;
  const pending = new Map();
  let frame = null; // the hidden Following frame while it reads
  let lastSync = 0;
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || !d.__snip || e.origin !== location.origin) return;
    const fromFrame = !!frame && e.source === frame.el.contentWindow;
    if (e.source !== window && !fromFrame) return;
    if (d.__snip === 'res') {
      const done = pending.get(d.id);
      if (done) {
        pending.delete(d.id);
        done(d);
      }
    } else if (d.__snip === 'users') onUsers(d.users || [], fromFrame, d.bottom);
    else if (d.__snip === 'frame-rate' && fromFrame) frame.rate = d.reset || 1;
    else if (d.__snip === 'frame-progress' && fromFrame) frame.progress = d.count;
    else if (d.__snip === 'frame-done' && fromFrame) frame.done = true;
    else if (d.__snip === 'self') onSelf(d);
    else if (d.__snip === 'rel') onRelationship(d);
  });
  function bridge(msg) {
    return new Promise((resolve) => {
      const id = `${Date.now()}-${++reqN}`;
      const t = setTimeout(() => {
        pending.delete(id);
        resolve({ status: 0, error: 'timeout' });
      }, 60000);
      pending.set(id, (r) => {
        clearTimeout(t);
        resolve(r);
      });
      window.postMessage({ ...msg, id }, location.origin);
    });
  }
  const api = (path, { method = 'GET', query, body } = {}) => bridge({ __snip: 'req', method, path, query, body });
  class XError extends Error {
    constructor(r) {
      const code = r.json?.errors?.[0]?.code;
      super(r.error === 'no-session' ? 'Snip couldn’t find your X session. Reload x.com and try again.'
        : r.status === 429 ? 'X asked Snip to slow down. Try again in about 15 minutes.'
        : r.error === 'timeout' ? 'X took too long to answer.'
        : r.json?.errors?.[0]?.message || r.error || `X answered ${r.status}.`);
      this.status = r.status;
      this.code = code;
      this.reset = r.reset || 0;
      this.short = r.status ? `HTTP ${r.status}${code ? ` (code ${code})` : ''}` : r.error || 'no answer';
    }
  }
  const good = (r) => r.status >= 200 && r.status < 300 && r.json != null;
  async function call(path, opts) {
    const r = await api(path, opts);
    if (!good(r)) throw new XError(r);
    return r.json;
  }

  // ------------------------------------------------------------------ who am I
  function detectMe() {
    const a = $('a[data-testid="AppTabBar_Profile_Link"]');
    const handle = (a?.getAttribute('href') || '').replace(/^\//, '').split(/[/?#]/)[0];
    if (!handle) return null;
    const btn = $('[data-testid="SideNav_AccountSwitcher_Button"]');
    const img = btn?.querySelector('img');
    const name = btn?.querySelector('[dir="ltr"] span, span')?.textContent?.trim();
    const twid = (document.cookie.match(/(?:^|;\s*)twid=u%3D(\d+)/) || [])[1] || '';
    return { handle, name: name || handle, avatar: img?.src || '', id: twid };
  }
  async function setMe(found) {
    const changed = found.handle.toLowerCase() !== owner;
    me = { ...(me || {}), ...found, id: found.id || (changed ? '' : me?.id) || '' };
    owner = me.handle.toLowerCase();
    window.postMessage({ __snip: 'whoami', handle: me.handle }, location.origin);
    if (changed) {
      await loadAccount();
      ui.sel.clear();
      ui.justDone.clear();
      if (data?.me) me = { ...data.me, ...found, id: found.id || data.me.id };
    }
    await store.set({ 'snip:me': { handle: me.handle, name: me.name, avatar: me.avatar } });
    if (W) render();
  }

  // ------------------------------------------------------------------ scanning
  // Three ways to read who you follow. None of them touches the page you're on.
  //  api    X's web API: everything, incl. last activity and who unfollowed you (~20 calls for 1,000 accounts)
  //  gql    X's data feed for Following lists, 50 accounts per call
  //  frame  your Following list opened in a hidden frame: X loads it itself, Snip reads it
  const WAYS = ['api', 'gql', 'frame'];
  const WAY_LABEL = { api: 'X web API', gql: 'X data feed', frame: 'hidden Following list' };
  async function scan() {
    if (ui.scanning || ui.queue?.state === 'running') return;
    ui.scanning = { label: 'Getting ready…', done: 0, total: 0 };
    ui.error = '';
    ui.diag = [];
    render();
    const prog = (label, done, total) => {
      ui.scanning = { label, done, total };
      renderMain();
    };
    try {
      const via = (await store.get(K('via')))[K('via')];
      const order = WAYS.includes(via) ? [via, ...WAYS.filter((w) => w !== via)] : WAYS;
      let res = null;
      for (const way of order) {
        try {
          res = await SCANS[way](prog);
          res.via = way;
          break;
        } catch (e) {
          ui.diag.push(`${WAY_LABEL[way]}: ${e.short || e.message}`);
          console.warn('[Snip]', way, e);
          if (e.status === 429) throw e;
        }
      }
      if (!res) throw new Error('X refused every way Snip knows to read your list.');
      if (!res.activity) res.activity = (await addActivity(res.users, prog)).ok;
      await saveScan(res);
      await store.set({ [K('via')]: res.via });
      lastSync = Date.now();
      ui.tab = 'review';
      ui.sel.clear();
      ui.justDone.clear();
    } catch (e) {
      ui.error = e.message || String(e);
    }
    ui.scanning = null;
    syncSide();
    render();
  }

  // How many accounts you follow, according to X (to check the scan got 100%).
  const parseCount = (t) => {
    const m = String(t || '').replace(/,/g, '').match(/([\d.]+)\s*([KkMm])?/);
    return m ? Math.round(parseFloat(m[1]) * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1)) : 0;
  };
  function expected(kind = 'following') {
    if (kind === 'following' && me.following) return me.following;
    if (kind === 'followers' && me.followers) return me.followers;
    const link = $(`a[href="/${me.handle}/${kind === 'following' ? 'following' : 'verified_followers'}" i]`) || (kind === 'followers' && $(`a[href="/${me.handle}/followers" i]`));
    const n = parseCount(link?.textContent);
    if (n && kind === 'following') me.following = n; // exact on X ("1,214")
    return n;
  }
  async function myId() {
    if (me.id) return me.id;
    const fromCookie = (document.cookie.match(/(?:^|;\s*)twid=u%3D(\d+)/) || [])[1];
    if (fromCookie) return (me.id = fromCookie);
    const r = await api('/i/api/1.1/users/lookup.json', { query: { screen_name: me.handle, include_entities: 'false' } });
    if (good(r) && r.json[0]) me.id = String(r.json[0].id_str);
    if (!me.id) { // X's web API refused: ask X's data feed for your profile instead
      const g = await bridge({ __snip: 'gql', op: 'UserByScreenName', screenName: me.handle });
      const u = g.status === 200 ? (g.users || []).find((x) => String(x.handle).toLowerCase() === owner) : null;
      if (u?.id) {
        me.id = String(u.id);
        if (u.followers && !me.followers) me.followers = u.followers;
      }
    }
    return me.id || '';
  }
  // Date of each account's last post, for lists read without it (X's web API, 100 accounts per call).
  async function addActivity(users, prog) {
    const list = users.filter((u) => !u.gone && u.lastTweet == null);
    const local = new Map(list.map((u) => [u.id, u]));
    let got = 0;
    try {
      for (let i = 0; i < list.length; i += 100) {
        const j = await call('/i/api/1.1/users/lookup.json', { query: { user_id: list.slice(i, i + 100).map((u) => u.id).join(','), include_entities: 'false', tweet_mode: 'extended' } });
        for (const raw of j) {
          const v = S.fromV1(raw);
          const u = local.get(v.id);
          if (!u) continue;
          u.lastTweet = v.lastTweet;
          for (const k of ['followers', 'following', 'tweets']) if (u[k] == null) u[k] = v[k];
          if (!u.created) u.created = v.created;
          got++;
        }
        prog?.('Checking when they last posted…', Math.min(list.length, i + 100), list.length);
      }
      return { ok: true, got };
    } catch (e) {
      console.warn('[Snip] last-post dates', e);
      return { ok: got > 0, got };
    }
  }
  function finishList(map, total) {
    const users = [...map.values()].map((u, rank) => ({ ...u, rank }));
    return { users, followerIds: null, activity: false, total, complete: !total || users.length >= total - Math.max(2, total * 0.005) };
  }

  async function pagedIds(path, userId, onPage) {
    const out = [];
    let cursor = '-1';
    for (let i = 0; i < 60 && cursor && cursor !== '0'; i++) {
      const j = await call(path, { query: { user_id: userId, count: 5000, stringify_ids: 'true', cursor } });
      out.push(...(j.ids || []).map(String));
      cursor = j.next_cursor_str || '0';
      onPage(out.length);
    }
    return out;
  }
  async function lookup(ids, onPage) {
    const map = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const j = await call('/i/api/1.1/users/lookup.json', { query: { user_id: ids.slice(i, i + 100).join(','), include_entities: 'false', tweet_mode: 'extended' } });
      for (const u of j) map.set(String(u.id_str || u.id), S.fromV1(u));
      onPage?.(Math.min(ids.length, i + 100));
    }
    return map;
  }

  // Fast path: X's own web API, ~20 calls for 1,000 accounts. Gives last activity and who follows back.
  async function quickScan(prog) {
    prog('Finding your account…', 0, 0);
    const [raw] = await call('/i/api/1.1/users/lookup.json', { query: { screen_name: me.handle, include_entities: 'false' } });
    if (!raw) throw new Error('X didn’t return your account.');
    const mine = S.fromV1(raw);
    me = { ...me, id: mine.id, name: mine.name, avatar: mine.avatar || me.avatar, followers: mine.followers, following: mine.following };
    const ids = await pagedIds('/i/api/1.1/friends/ids.json', me.id, (n) => prog('Listing who you follow…', n, me.following));
    let followerIds = null;
    let back = null;
    if (me.followers <= 150000) {
      followerIds = await pagedIds('/i/api/1.1/followers/ids.json', me.id, (n) => prog('Checking who follows you back…', n, me.followers));
      back = new Set(followerIds);
    }
    const details = await lookup(ids, (n) => prog('Reading profiles and last posts…', n, ids.length));
    if (!back) { // huge accounts: ask X about each account you follow instead
      back = new Set();
      for (let i = 0; i < ids.length; i += 100) {
        const j = await call('/i/api/1.1/friendships/lookup.json', { query: { user_id: ids.slice(i, i + 100).join(',') } });
        for (const f of j) if ((f.connections || []).includes('followed_by')) back.add(String(f.id_str || f.id));
        prog('Checking who follows you back…', Math.min(ids.length, i + 100), ids.length);
      }
    }
    const users = ids.map((id, rank) => ({ ...(details.get(id) || S.goneUser(id)), rank, followsYou: back.has(id) }));
    return { users, followerIds, activity: true, total: me.following, complete: true };
  }

  // X's data feed: the same call X makes for your Following list, 50 accounts at a time.
  async function gqlScan(prog) {
    const id = await myId();
    if (!id) throw Object.assign(new Error('your account id is unknown'), { short: 'no account id' });
    const total = expected();
    const map = new Map();
    let cursor = '';
    for (let i = 0; i < 500; i++) {
      const r = await bridge({ __snip: 'gql', op: 'Following', userId: id, cursor, count: 50 });
      if (r.status !== 200) throw new XError(r);
      let fresh = 0;
      for (const u of r.users || []) {
        if (!map.has(u.id)) {
          map.set(u.id, u);
          fresh++;
        }
      }
      prog('Reading who you follow…', map.size, total);
      if (!r.bottom || r.bottom === cursor || !fresh) break;
      cursor = r.bottom;
      await wait(rand(200, 450));
    }
    if (!map.size) throw Object.assign(new Error('empty list'), { short: 'empty list' });
    return finishList(map, total);
  }

  // Hidden frame: your Following list loads out of sight, X scrolls it to the end, Snip reads it.
  async function frameScan(prog, { firstPage = false, list = 'following' } = {}) {
    const total = expected(list);
    const el = document.createElement('iframe');
    el.src = `/${encodeURIComponent(me.handle)}/${list}?snip_frame=1`;
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:900px;border:0;opacity:0.01;pointer-events:none;z-index:2147482000;';
    frame = { el, map: new Map(), done: false, last: Date.now(), progress: 0 };
    document.documentElement.appendChild(el);
    try {
      if (!firstPage) prog(`Opening your ${list === 'followers' ? 'Followers' : 'Following'} list in the background…`, 0, total);
      if (!(await waitFor(() => frame.map.size > 0, 30000, 200))) throw Object.assign(new Error('X didn’t load your list'), { short: 'nothing loaded' });
      if (!firstPage) {
        await waitFor(() => {
          prog(list === 'followers' ? 'Reading your followers…' : 'Reading who you follow…', frame.map.size, total);
          return frame.done || (total && frame.map.size >= total) || Date.now() - frame.last > 15000;
        }, 20 * 60000, 300);
      }
      return finishList(frame.map, total);
    } finally {
      el.remove();
      frame = null;
    }
  }
  const SCANS = { api: quickScan, gql: gqlScan, frame: frameScan };

  // ---- live: what X tells us while you browse
  const onMyFollowing = () => !!me && location.pathname.toLowerCase() === `/${owner}/following`;
  const minRank = () => (data?.users?.length ? Math.min(...data.users.map((u) => u.rank)) : 0);
  function absorb(fresh, { isNew = false } = {}) { // add or refresh accounts you follow
    let changed = false;
    let top = minRank();
    const add = [];
    for (const u of fresh) {
      const known = byId.get(u.id);
      if (known) {
        for (const k of ['name', 'handle', 'avatar', 'bio', 'followers', 'following', 'tweets', 'verified', 'locked', 'defaultAvatar']) if (u[k] != null && u[k] !== '') known[k] = u[k];
        if (u.followsYou != null) known.followsYou = u.followsYou;
        if (u.lastTweet != null) known.lastTweet = u.lastTweet;
        if (known.unfollowed && isNew) known.unfollowed = 0;
      } else {
        add.push({ ...u, followedAt: isNew ? Date.now() : null });
      }
      changed = true;
    }
    for (const u of add.reverse()) {
      u.rank = --top;
      data.users.unshift(u);
      byId.set(u.id, u);
    }
    if (changed) saveData();
    return add.length;
  }
  function onUsers(users, fromFrame, bottom) {
    if (fromFrame && frame) {
      if (bottom) frame.bottom = bottom;
      for (const u of users) {
        if (!frame.map.has(u.id)) {
          frame.map.set(u.id, u);
          frame.last = Date.now();
        }
      }
      return;
    }
    if (data && onMyFollowing()) { // you're scrolling your own Following list on X
      absorb(users.filter((u) => !u.owner || !me.id || u.owner === me.id));
      if (ui.open) refresh(true);
    }
  }
  function onSelf(d) {
    if (!me || String(d.handle || '').toLowerCase() !== owner) return;
    if (d.id) me.id = String(d.id);
    if (d.followers != null) me.followers = d.followers;
    if (d.following != null) me.following = d.following;
    if (data) {
      data.me = { ...me };
      saveData();
    }
    if (ui.open && W) renderStats();
  }
  // You followed or unfollowed someone on X: Snip knows right away.
  function onRelationship(d) {
    judged = null; // who you follow changed: those are never flagged
    if (!data) return;
    if (d.action === 'follow') {
      const u = d.user ? S.fromV1(d.user) : { ...S.goneUser(d.id), name: 'New follow', bio: '', gone: false };
      absorb([{ ...u, followsYou: d.user?.followed_by ?? null }], { isNew: true });
      const k = byId.get(d.id);
      if (k) k.unfollowed = 0;
    } else {
      const u = byId.get(d.id);
      if (u && !u.unfollowed) {
        u.unfollowed = Date.now();
        saveData();
      }
    }
    if (ui.open && W) render();
  }

  // On each open: catch new follows (and unfollows done elsewhere) without a full rescan.
  async function sync() {
    if (!data || ui.scanning || ui.syncing || ['running', 'paused', 'cooldown'].includes(ui.queue?.state) || Date.now() - lastSync < 60000) return;
    lastSync = Date.now();
    ui.syncing = true;
    if (W) renderHeader();
    try {
      if (data.via === 'api') {
        const j = await call('/i/api/1.1/friends/ids.json', { query: { user_id: await myId(), count: 5000, stringify_ids: 'true', cursor: '-1' } });
        const ids = (j.ids || []).map(String);
        const now = new Set(ids);
        const unknown = ids.filter((id) => !byId.has(id) || byId.get(id).unfollowed);
        if (unknown.length) {
          const details = await lookup(unknown);
          const back = snapshot?.ids ? new Set(snapshot.ids) : null;
          absorb(unknown.map((id) => ({ ...(details.get(id) || S.goneUser(id)), followsYou: back ? back.has(id) : null })), { isNew: true });
        }
        if ((j.next_cursor_str || '0') === '0') { // the whole list fits in one answer: unfollows done elsewhere too
          for (const u of data.users) if (!now.has(u.id) && !u.unfollowed) u.unfollowed = Date.now();
        }
        ids.forEach((id, i) => { const u = byId.get(id); if (u) u.rank = i; });
        me.following = ids.length;
      } else {
        const res = data.via === 'gql'
          ? await (async () => {
            const r = await bridge({ __snip: 'gql', op: 'Following', userId: await myId(), count: 50 });
            if (r.status !== 200) throw new XError(r);
            return r.users || [];
          })()
          : (await frameScan(() => {}, { firstPage: true })).users;
        absorb(res.filter((u) => !byId.has(u.id) || byId.get(u.id).unfollowed), { isNew: true });
        absorb(res.filter((u) => byId.has(u.id)));
      }
      if (!data.activity && Date.now() - (data.actTriedAt || 0) > 10 * 60000) {
        data.actTriedAt = Date.now();
        data.activity = (await addActivity(data.users)).ok;
      }
      data.syncedAt = Date.now();
      data.me = { ...me };
      saveData();
    } catch (e) {
      console.warn('[Snip] sync', e);
    }
    ui.syncing = false;
    if (W) render();
  }

  async function saveScan(res) {
    const now = Date.now();
    if (!me.following && res.total) me.following = res.total;
    if (res.followerIds) {
      const cur = new Set(res.followerIds);
      if (snapshot?.ids?.length) {
        const prev = new Set(snapshot.ids);
        const lost = snapshot.ids.filter((id) => !cur.has(id));
        const gained = res.followerIds.filter((id) => !prev.has(id)).length;
        lastDiff = { at: now, since: snapshot.at, lost: lost.length, gained };
        if (lost.length) {
          const ids = lost.slice(0, 500);
          let details = new Map();
          try { details = await lookup(ids); } catch (_) { /* keep ids only */ }
          const following = new Set(res.users.map((u) => u.id));
          const fresh = ids.map((id) => ({ ...(details.get(id) || S.goneUser(id)), at: now, stillFollowing: following.has(id) }));
          const lostSet = new Set(ids);
          unfollowers = [...fresh, ...unfollowers.filter((x) => !lostSet.has(x.id))].slice(0, 1000);
        }
      }
      snapshot = { at: now, ids: res.followerIds };
    }
    // keep what Snip already knew: when you followed them, their last post
    const prevComplete = !!data?.complete;
    let users = res.users.map((u) => {
      const p = byId.get(u.id);
      if (p) return { ...u, followedAt: p.followedAt || null, lastTweet: u.lastTweet ?? p.lastTweet ?? null };
      return { ...u, followedAt: data && prevComplete ? now : null };
    });
    if (!res.complete && data?.users?.length) { // X stopped early: keep the accounts this pass didn't reach
      const seen = new Set(users.map((u) => u.id));
      let rank = users.length;
      users = users.concat(data.users.filter((u) => !seen.has(u.id) && !u.unfollowed).map((u) => ({ ...u, rank: rank++ })));
    }
    const followingNow = new Set(users.map((u) => u.id));
    for (const x of unfollowers) x.stillFollowing = followingNow.has(x.id);
    data = { at: now, syncedAt: now, via: res.via, activity: res.activity, complete: !!res.complete, total: res.total || 0, read: res.users.length, users, me: { ...me } };
    byId = new Map(data.users.map((u) => [u.id, u]));
    await store.set({
      [K('data')]: data, [K('unfollowers')]: unfollowers, [K('diff')]: lastDiff,
      ...(snapshot ? { [K('snapshot')]: snapshot } : {}),
      'snip:me': { handle: me.handle, name: me.name, avatar: me.avatar },
    });
  }

  // ------------------------------------------------------------------ your followers: the fake follower check
  // Same three ways as for your follows. Snip reads every follower's profile (newest first, up to FAN_MAX),
  // then detect.js sorts out spam, mass followers and bought accounts, with the proof for each one.
  const FAN_MAX = 50000;
  const FAN_WAY_LABEL = { api: 'X web API', gql: 'X data feed', frame: 'hidden Followers list' };
  function setFans(f) {
    fans = f;
    fansById = new Map((f?.users || []).map((u) => [u.id, u]));
    fanEngaged = new Set(f?.engaged || []);
    judged = null;
  }
  let fanSaveT = 0;
  const saveFans = () => {
    clearTimeout(fanSaveT);
    fanSaveT = setTimeout(() => store.set({ [K('fans')]: fans }), 400);
  };
  const youFollowId = (id) => {
    const u = byId.get(id);
    return !!u && !u.unfollowed;
  };
  // Verdicts for all your followers, computed once (the batch proof needs the whole list).
  function verdicts() {
    if (!fans) return null;
    if (!judged) {
      judged = DX.judgeAll(fans.users.map((u) => {
        const engaged = fanEngaged.has(u.id);
        const follow = u.youFollow === true || youFollowId(u.id);
        return engaged || follow ? { ...u, youFollow: follow, engaged } : u;
      }), Date.now(), { deadDays: settings.fans.deadDays || 365 });
    }
    return judged;
  }
  // X asked Snip to slow down: wait for the time X gives, then go on (the scan doesn't start over).
  async function patient(fn, prog, label, done, total) {
    for (let tries = 0; ; tries++) {
      const r = await fn();
      if (r.status !== 429 || tries >= 8) return r;
      const until = r.reset ? r.reset * 1000 + 3000 : Date.now() + 15 * 60000;
      const at = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      while (Date.now() < until) {
        prog(`X asked Snip to slow down. Back to it at ${at}…`, done, total);
        await wait(1000);
      }
      prog(label, done, total);
    }
  }
  // Fast path: the whole follower list in a few calls, then 100 profiles per call.
  async function fanApi(prog) {
    const id = await myId();
    if (!id) throw Object.assign(new Error('your account id is unknown'), { short: 'no account id' });
    const total = await followerTotal();
    const ids = [];
    let cursor = '-1';
    for (let i = 0; i < 60 && cursor && cursor !== '0' && ids.length < FAN_MAX; i++) {
      const r = await patient(() => api('/i/api/1.1/followers/ids.json', { query: { user_id: id, count: 5000, stringify_ids: 'true', cursor } }), prog, 'Listing your followers…', ids.length, total);
      if (!good(r)) throw new XError(r);
      ids.push(...(r.json.ids || []).map(String));
      cursor = r.json.next_cursor_str || '0';
      prog('Listing your followers…', ids.length, total);
    }
    const list = ids.slice(0, FAN_MAX);
    const users = [];
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100);
      const r = await patient(() => api('/i/api/1.1/users/lookup.json', { query: { user_id: chunk.join(','), include_entities: 'true', tweet_mode: 'extended' } }), prog, 'Reading every follower’s profile…', i, list.length);
      if (!good(r)) throw new XError(r);
      const got = new Map(r.json.map((x) => [String(x.id_str || x.id), S.fromV1(x)]));
      for (const fid of chunk) if (got.has(fid)) users.push(got.get(fid)); // not returned = suspended or deleted
      prog('Reading every follower’s profile…', Math.min(list.length, i + 100), list.length);
    }
    if (!users.length) throw Object.assign(new Error('no followers returned'), { short: 'empty list' });
    return { users, total: total || ids.length, capped: ids.length > FAN_MAX };
  }
  // How many followers you have, according to X: on your profile the page shows it; anywhere else Snip
  // asks X for your profile, or uses the last count it saw. Without it a finished read and X holding
  // the list back look the same.
  async function followerTotal() {
    if (me.followers) return me.followers;
    const shown = expected('followers');
    if (shown) return (me.followers = shown);
    try {
      const r = await bridge({ __snip: 'gql', op: 'UserByScreenName', screenName: me.handle });
      const u = r.status === 200 ? (r.users || []).find((x) => String(x.handle).toLowerCase() === owner) : null;
      if (u?.followers) {
        if (u.id && !me.id) me.id = u.id;
        return (me.followers = u.followers);
      }
    } catch (_) { /* ask again next time */ }
    return fans?.total || data?.me?.followers || 0;
  }

  // X's data feed for your Followers list, 50 accounts per call, newest first.
  // seed = { map, cursor }: what was read so far and where X's list goes on (a read can resume from there).
  // X lets about 50 calls through every 15 minutes. Snip waits for the time X gives and carries on:
  // a short or empty answer long before the end means X is holding back, not that the list is over.
  async function fanGql(prog, seed) {
    const id = await myId();
    if (!id) throw Object.assign(new Error('your account id is unknown'), { short: 'no account id' });
    const total = await followerTotal();
    const map = seed.map;
    const t0 = Date.now();
    const n0 = map.size;
    // after a couple of minutes, Snip knows X's real pace and says how long is left
    const label = () => {
      const spent = Date.now() - t0;
      const got = map.size - n0;
      if (!total || spent < 120000 || got < 200 || map.size >= total) return 'Reading your followers…';
      return `Reading your followers · about ${S.fmtDuration(((total - map.size) / got) * spent / 1000)} left at X’s pace…`;
    };
    let stalls = 0;
    let dupes = 0;
    for (let i = 0; i < 5000 && map.size < FAN_MAX; i++) {
      const r = await patient(() => bridge({ __snip: 'gql', op: 'Followers', userId: id, cursor: seed.cursor, count: 50 }), prog, label(), map.size, total);
      if (r.error === 'no-operation') throw Object.assign(new Error('X’s Followers call isn’t known yet'), { short: 'call not found', noop: true });
      if (r.status !== 200) throw new XError(r);
      let fresh = 0;
      for (const u of r.users || []) {
        if (!map.has(u.id)) {
          map.set(u.id, u);
          fresh++;
        }
      }
      if (fresh) stalls = 0; // moving again: a later hold-up gets its own retries
      prog(label(), map.size, total);
      const more = !!r.bottom && r.bottom !== seed.cursor;
      if (more) {
        seed.cursor = r.bottom;
        dupes = fresh ? 0 : dupes + 1;
        if (dupes < 3) {
          await wait(rand(250, 500));
          continue;
        }
      }
      // the list ends here, or X keeps sending nothing new
      if ((total ? map.size < total * 0.95 : stalls < 1) && stalls < 4) { // without a count: one retry before believing it
        stalls++;
        dupes = 0;
        const until = Date.now() + stalls * 2 * 60000;
        const at = new Date(until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        while (Date.now() < until) {
          prog(`X is holding your list back. Snip asks again at ${at}…`, map.size, total);
          await wait(1000);
        }
        continue;
      }
      break;
    }
    if (!map.size) throw Object.assign(new Error('empty list'), { short: 'empty list' });
    return { users: [...map.values()], total, capped: map.size >= FAN_MAX };
  }
  // X's own Followers page in a hidden frame. X makes its Followers call there: Snip learns it,
  // closes the frame and reads the rest itself, from where the frame got to (no scrolling, and it
  // can wait out X's limits). If it can't learn it, the frame reads what X lets it.
  async function fanFrame(prog, seed) {
    const total = await followerTotal();
    const el = document.createElement('iframe');
    el.src = `/${encodeURIComponent(me.handle)}/followers?snip_frame=1`;
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:900px;border:0;opacity:0.01;pointer-events:none;z-index:2147482000;';
    frame = { el, map: seed.map, done: false, last: Date.now(), progress: 0, bottom: '', rate: 0 };
    const start = seed.map.size;
    const resumeCursor = seed.cursor; // a resumed read keeps going from where it stopped, not from the frame's top
    document.documentElement.appendChild(el);
    try {
      prog('Opening your Followers list in the background…', seed.map.size, total);
      if (!(await waitFor(() => frame.map.size > start || frame.bottom, 30000, 200))) throw Object.assign(new Error('X didn’t load your list'), { short: 'nothing loaded' });
      const id = await myId();
      for (;;) {
        await wait(1200);
        prog('Reading your followers…', frame.map.size, total);
        if (frame.bottom && id) {
          const probe = await bridge({ __snip: 'gql', op: 'Followers', userId: id, cursor: frame.bottom, count: 50 });
          if (probe.error !== 'no-operation') { // Snip knows X's call now: go on without the frame
            seed.cursor = resumeCursor || frame.bottom;
            if (probe.status === 200 && !resumeCursor) {
              for (const u of probe.users || []) if (!seed.map.has(u.id)) seed.map.set(u.id, u);
              if (probe.bottom) seed.cursor = probe.bottom;
            }
            return { learned: true };
          }
        }
        if (frame.done || frame.rate || (total && frame.map.size >= total) || Date.now() - frame.last > 15000) break;
      }
      seed.cursor = resumeCursor || frame.bottom;
      return { learned: false, rate: frame.rate };
    } finally {
      el.remove();
      frame = null;
    }
  }


  // Who liked or reposted your latest posts: your real audience. Snip never flags them.
  const ENGAGE_POSTS = 25;
  async function readEngagers(prog) {
    const id = await myId();
    const label = 'Finding who likes and reposts your posts…';
    const r = await patient(() => bridge({ __snip: 'gql', op: 'UserTweets', userId: id, count: 40 }), prog, label, 0, 0);
    if (r.status !== 200) throw new XError(r);
    const posts = (r.tweets || []).filter((t) => t.author === id && !t.rt && t.likes + t.reposts > 0)
      .sort((a, b) => b.likes + b.reposts - (a.likes + a.reposts)).slice(0, ENGAGE_POSTS);
    const seen = new Set();
    let failed = 0;
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      for (const op of ['Favoriters', 'Retweeters']) {
        if (!(op === 'Favoriters' ? p.likes : p.reposts)) continue;
        let cursor = '';
        for (let page = 0; page < 3; page++) { // up to ~300 people per post
          const x = await patient(() => bridge({ __snip: 'gql', op, tweetId: p.id, cursor, count: 100 }), prog, label, i, posts.length);
          if (x.status !== 200) {
            failed++;
            break;
          }
          for (const u of x.users || []) seen.add(u.id);
          if (!x.bottom || x.bottom === cursor || !(x.users || []).length) break;
          cursor = x.bottom;
          await wait(rand(200, 400));
        }
      }
      prog(label, i + 1, posts.length);
    }
    return { ids: [...seen], posts: posts.length, failed };
  }
  // Last-post dates for lists read without them (X's data feed), 100 accounts per call.
  async function fanActivity(users, prog) {
    const list = users.filter((u) => u.lastTweet == null && (u.tweets ?? 1) > 0);
    const local = new Map(list.map((u) => [u.id, u]));
    const label = 'Checking when your followers last posted…';
    for (let i = 0; i < list.length; i += 100) {
      const r = await patient(() => api('/i/api/1.1/users/lookup.json', { query: { user_id: list.slice(i, i + 100).map((u) => u.id).join(','), include_entities: 'false' } }), prog, label, i, list.length);
      if (!good(r)) return i > 0;
      for (const raw of r.json) {
        const v = S.fromV1(raw);
        const u = local.get(v.id);
        if (!u) continue;
        u.lastTweet = v.lastTweet;
        if (u.likes == null) u.likes = v.likes;
      }
      prog(label, Math.min(list.length, i + 100), list.length);
    }
    return true;
  }

  async function scanFans() {
    if (ui.scanning || ['running', 'paused', 'cooldown'].includes(ui.queue?.state)) return;
    ui.mode = 'followers';
    store.set({ [K('mode')]: ui.mode });
    ui.scanning = { label: 'Getting ready…', done: 0, total: 0 };
    ui.ferror = '';
    ui.fdiag = [];
    render();
    const prog = (label, done, total) => {
      ui.scanning = { label, done, total };
      renderMain();
    };
    const note = (way, e) => {
      ui.fdiag.push(`${FAN_WAY_LABEL[way]}: ${e.short || e.message}`);
      console.warn('[Snip] followers', way, e);
    };
    try {
      // an unfinished read goes on from where X stopped it
      const resume = fans?.partial?.cursor ? fans : null;
      const seed = { map: new Map((resume?.users || []).map((u) => [u.id, u])), cursor: resume?.partial.cursor || '' };
      let res = null;
      let via = resume?.via || '';
      if (!resume) {
        try {
          res = await fanApi(prog);
          via = 'api';
        } catch (e) {
          note('api', e);
        }
      }
      if (!res) {
        try {
          res = await fanGql(prog, seed);
          via = 'gql';
        } catch (e) {
          note('gql', e);
          if (e.noop) { // X's Followers call isn't in the scripts already loaded: learn it from X's own page
            let fr = null;
            try {
              fr = await fanFrame(prog, seed);
            } catch (e2) {
              note('frame', e2);
            }
            via = 'frame';
            if (fr?.learned) {
              via = 'gql';
              try {
                res = await fanGql(prog, seed);
              } catch (e3) {
                note('gql', e3);
              }
            }
          }
        }
      }
      // whatever was read counts, even if X stopped Snip on the way: the rest can be read later
      if (!res && seed.map.size) res = { users: [...seed.map.values()], total: await followerTotal(), capped: false };
      if (!res) throw new Error('X refused every way Snip knows to read your followers.');
      const complete = via === 'api' || res.capped || !res.total || res.users.length >= res.total * 0.97;
      const activity = via === 'api' || (await fanActivity(res.users, prog).catch(() => false));
      // what X shared about your followers: without counts and join dates, Snip can't judge them
      const share = (f) => (res.users.length ? res.users.filter(f).length / res.users.length : 0);
      const coverage = { posts: share((u) => u.tweets != null), likes: share((u) => u.likes != null), joined: share((u) => u.created > 0), counts: share((u) => u.followers != null && u.following != null), lastPost: share((u) => u.lastTweet != null) };
      // post and like counts per follower, kept across checks: when they stop moving, Snip knows since when
      const seenKey = K('fanSeen');
      const seen = (await store.get(seenKey))[seenKey] || {};
      const stamp = Date.now();
      for (const u of res.users) {
        if (u.tweets == null) continue;
        const likes = u.likes ?? -1;
        const was = seen[u.id];
        if (was && was[0] === u.tweets && was[1] === likes) u.lastMove = was[2];
        else seen[u.id] = [u.tweets, likes, stamp];
      }
      if (Object.keys(seen).length > 60000) {
        const here = new Set(res.users.map((u) => u.id));
        for (const id of Object.keys(seen)) if (!here.has(id)) delete seen[id];
      }
      await store.set({ [seenKey]: seen });
      let engaged = null;
      try {
        engaged = await readEngagers(prog);
      } catch (e) {
        console.warn('[Snip] engaged followers', e);
      }
      setFans({
        at: Date.now(), via, total: res.total, capped: res.capped, users: res.users, activity,
        engaged: engaged?.ids || [], engagedPosts: engaged ? engaged.posts : null,
        engagedFailed: !engaged || (engaged.posts > 0 && engaged.failed > 0 && !engaged.ids.length),
        partial: complete ? null : { cursor: seed.cursor, at: Date.now() }, diag: ui.fdiag.slice(), countUnknown: !res.total, coverage,
      });
      if (res.total && complete && !res.capped) me.followers = res.total;
      await store.set({ [K('fans')]: fans, [K('fanVia')]: via });
      ui.ftab = 'flagged';
      ui.fdone.clear();
      preselect();
    } catch (e) {
      ui.ferror = e.message || String(e);
    }
    ui.scanning = null;
    syncSide();
    render();
  }
  // Only the "certain" fakes start ticked: you choose for the rest.
  function preselect() {
    ui.fsel = new Set(fanList().filter((u) => {
      const v = judged.verdicts.get(u.id);
      return v.level === 'certain' && DX.CATS[v.cat].fake;
    }).map((u) => u.id));
  }

  // "Remove this follower", the call X's own menu makes. If X refuses it, a soft block does the same:
  // block, then unblock right away. Either way they stop following you, and X doesn't tell them.
  let removeWay = '';
  let removeFails = 0;
  async function removeOne(u) {
    if (removeWay !== 'block') {
      const r = await bridge({ __snip: 'mut', op: 'RemoveFollower', userId: u.id });
      if (good(r)) {
        removeWay = 'remove';
        removeFails = 0;
        return { ok: true, how: 'removed' };
      }
      if (r.status === 429) return { ok: false, rate: true, reset: r.reset };
      if (r.status === 401 || r.error === 'no-session') return { ok: false, fatal: true, msg: new XError(r).message };
      // this version of X has no such call, or keeps refusing it: soft block from now on
      if (r.error === 'no-operation' || ++removeFails >= 2) removeWay = 'block';
    }
    const b = await api('/i/api/1.1/blocks/create.json', { method: 'POST', body: { user_id: u.id, skip_status: 'true' } });
    if (b.status === 429) return { ok: false, rate: true, reset: b.reset };
    if (!good(b)) {
      const e = new XError(b);
      return { ok: false, fatal: b.status === 401 || b.error === 'no-session' || e.code === 326 || e.code === 64, msg: e.message };
    }
    for (let i = 0; i < 4; i++) {
      await wait(600 + i * 1500);
      const d = await api('/i/api/1.1/blocks/destroy.json', { method: 'POST', body: { user_id: u.id, skip_status: 'true' } });
      if (good(d)) return { ok: true, how: 'soft block' };
    }
    // they're gone from your followers, but X kept them blocked: Snip stops and says so
    return { ok: true, how: 'soft block', blocked: true, stop: true, msg: `@${u.handle} is removed, but X didn’t let Snip unblock them. Snip stopped here. Unblock them from the Removed tab.` };
  }
  function markRemoved(u, res = {}) {
    const now = Date.now();
    u.removed = now;
    ui.fdone.add(u.id);
    ui.fsel.delete(u.id);
    const v = verdicts()?.verdicts.get(u.id);
    fanGone = [{ id: u.id, handle: u.handle, name: u.name, avatar: u.avatar, bio: u.bio, followers: u.followers, following: u.following, verified: u.verified, cat: v?.cat || '', at: now, how: res.how || '', blocked: !!res.blocked }, ...fanGone.filter((x) => x.id !== u.id)].slice(0, 20000);
    if (me.followers) me.followers--;
    saveFans();
    store.set({ [K('fanGone')]: fanGone });
  }
  async function removeSingle(id) {
    const u = fansById.get(id);
    if (!u || u.removed || ['running', 'paused', 'cooldown'].includes(ui.queue?.state)) return;
    if ((await quotaLeft('remove')) <= 0) return toast(outOf('remove'));
    const r = await removeOne(u);
    if (r.ok) {
      spend('remove');
      markRemoved(u, r);
      celebrate();
      if (r.blocked) toast(r.msg);
    } else toast(r.rate ? 'X asked Snip to slow down. Try again in a few minutes.' : r.msg);
    render();
  }
  async function unblock(id) {
    const g = fanGone.find((x) => x.id === id);
    if (!g) return;
    const d = await api('/i/api/1.1/blocks/destroy.json', { method: 'POST', body: { user_id: id, skip_status: 'true' } });
    if (!good(d)) return toast(new XError(d).message);
    g.blocked = false;
    store.set({ [K('fanGone')]: fanGone });
    toast(`@${g.handle} is unblocked.`);
    render();
  }
  function toggleKeep(id) {
    if (fanKeep[id]) delete fanKeep[id];
    else {
      const u = fansById.get(id) || {};
      fanKeep[id] = { handle: u.handle, name: u.name, avatar: u.avatar, bio: u.bio, followers: u.followers, following: u.following, verified: u.verified, at: Date.now() };
      ui.fsel.delete(id);
    }
    store.set({ [K('fanKeep')]: fanKeep });
    refresh(true);
  }

  // The flagged followers you're looking at: your categories, your "how sure", minus the ones you keep.
  function fanList() {
    const J = verdicts();
    if (!J) return [];
    const f = settings.fans;
    const out = [];
    for (const u of fans.users) {
      if (u.removed && !ui.fdone.has(u.id)) continue;
      if (fanKeep[u.id]) continue;
      const v = J.verdicts.get(u.id);
      if (!v || !f.cats[v.cat]) continue;
      if (v.level === 'likely' && f.level !== 'likely') continue;
      if (f.keepVerified && u.verified) continue;
      if (f.keepMentioning?.length && S.findKeyword(`${u.name} ${u.bio}`, f.keepMentioning)) continue;
      out.push(u);
    }
    const rankOf = { certain: 0, likely: 1, info: 2 };
    return out.sort((a, b) => rankOf[J.verdicts.get(a.id).level] - rankOf[J.verdicts.get(b.id).level]);
  }
  // Live counts per category (what's left: removed and kept followers don't count).
  function fanCounts() {
    const J = verdicts();
    const c = {};
    for (const k of DX.CAT_ORDER) c[k] = { certain: 0, likely: 0, info: 0 };
    if (!J) return c;
    for (const u of fans.users) {
      if (u.removed || fanKeep[u.id]) continue;
      const v = J.verdicts.get(u.id);
      if (v) c[v.cat][v.level]++;
    }
    return c;
  }

  // ------------------------------------------------------------------ unfollow / follow
  async function unfollowOne(u) {
    const r = await api('/i/api/1.1/friendships/destroy.json', { method: 'POST', body: { user_id: u.id } });
    if (good(r)) return { ok: true };
    if (r.status === 429) return { ok: false, rate: true, reset: r.reset };
    const err = new XError(r);
    // last resort: X's own button, if this account is on screen
    const btn = $(`[data-testid="${u.id}-unfollow"]`);
    if (btn) {
      btn.click();
      const confirm = await waitFor(() => $('[data-testid="confirmationSheetConfirm"]'), 2500);
      if (confirm) {
        confirm.click();
        if (await waitFor(() => $(`[data-testid="${u.id}-follow"]`), 3000)) return { ok: true };
      }
    }
    const fatal = r.status === 401 || r.error === 'no-session' || err.code === 326 || err.code === 32 || err.code === 64;
    return { ok: false, fatal, msg: err.message };
  }
  async function followOne(id) {
    const r = await api('/i/api/1.1/friendships/create.json', { method: 'POST', body: { user_id: id } });
    return good(r) ? { ok: true } : { ok: false, msg: new XError(r).message };
  }

  function markUnfollowed(u) {
    const now = Date.now();
    u.unfollowed = now;
    ui.justDone.add(u.id);
    ui.sel.delete(u.id);
    history = [{ id: u.id, handle: u.handle, name: u.name, avatar: u.avatar, bio: u.bio, followers: u.followers, following: u.following, verified: u.verified, followsYou: u.followsYou, at: now }, ...history.filter((h) => h.id !== u.id)].slice(0, 5000);
    const x = unfollowers.find((y) => y.id === u.id);
    if (x) x.stillFollowing = false;
    daily = { day: S.dayKey(), count: (daily.day === S.dayKey() ? daily.count : 0) + 1 };
    saveData();
    store.set({ [K('history')]: history, [K('daily')]: daily, [K('unfollowers')]: unfollowers });
  }

  async function unfollowSingle(id) {
    const u = byId.get(id) || unfollowers.find((x) => x.id === id);
    if (!u || ui.queue?.state === 'running') return;
    if ((await quotaLeft('unfollow')) <= 0) return toast(outOf('unfollow'));
    const r = await unfollowOne(u);
    if (r.ok) {
      spend('unfollow');
      markUnfollowed(byId.get(id) || u);
      celebrate();
    } else toast(r.rate ? 'X asked Snip to slow down. Try again in a few minutes.' : r.msg);
    render();
  }
  async function refollow(id) {
    if (!pro()) return SyferPro.sheet('history');
    const r = await followOne(id);
    if (!r.ok) return toast(r.msg);
    const h = history.find((x) => x.id === id);
    if (h) h.undone = Date.now();
    const u = byId.get(id);
    if (u) {
      u.unfollowed = 0;
      ui.justDone.delete(id);
      saveData();
    }
    store.set({ [K('history')]: history });
    toast(`You follow @${h?.handle || u?.handle || ''} again.`);
    render();
  }

  const UNFOLLOW = { get: (id) => byId.get(id), skip: (u) => u.unfollowed || protectedMap[u.id], one: unfollowOne, mark: (u) => markUnfollowed(u), doing: 'Unfollowing', done: 'unfollowed' };
  const REMOVE = { get: (id) => fansById.get(id), skip: (u) => u.removed || fanKeep[u.id], one: removeOne, mark: markRemoved, doing: 'Removing', done: 'removed' };
  // Bulk queue: one account at a time, human pace, daily cap, pause/stop, waits out X's limits.
  // ---------- free plan (store builds only; unpacked builds have everything)
  const pro = () => !self.SyferPro || SyferPro.can();
  const quotaLeft = (kind) => (self.SyferPro ? SyferPro.left(kind) : Infinity);
  const spend = (kind) => self.SyferPro && SyferPro.take(kind);
  function outOf(kind) {
    SyferPro.sheet(kind);
    return `Free plan: ${SyferPro.cap(kind)} ${kind === 'remove' ? 'removals' : 'unfollows'} a day. Snip Pro has no limit.`;
  }

  async function runQueue(ids, job = UNFOLLOW) {
    const q = { job, ids, total: ids.length, done: 0, failed: 0, state: 'running', current: null, nextAt: 0, msg: '' };
    ui.queue = q;
    render();
    for (let i = 0; i < ids.length; i++) {
      while (q.state === 'paused') await wait(250);
      if (q.state === 'stopped') break;
      const u = job.get(ids[i]);
      if (!u || job.skip(u)) continue;
      q.current = u;
      q.nextAt = 0;
      renderBar();
      const kind = job === REMOVE ? 'remove' : 'unfollow';
      if ((await quotaLeft(kind)) <= 0) {
        q.state = 'error';
        q.msg = outOf(kind);
        break;
      }
      const r = await job.one(u);
      if (r.ok) {
        spend(kind);
        q.done++;
        job.mark(u, r);
        celebrate();
        if (r.stop) {
          q.state = 'error';
          q.msg = r.msg;
          break;
        }
      } else if (r.rate) {
        q.state = 'cooldown';
        const until = r.reset ? r.reset * 1000 + 5000 : Date.now() + 15 * 60000;
        q.nextAt = Math.max(until, Date.now() + 60000);
        q.msg = 'X asked Snip to slow down. Waiting, then Snip carries on.';
        renderAll();
        while (Date.now() < q.nextAt && q.state === 'cooldown') await wait(500);
        if (q.state === 'cooldown') q.state = 'running';
        i--; // retry this account
        continue;
      } else if (r.fatal) {
        q.state = 'error';
        q.msg = r.msg;
        break;
      } else {
        q.failed++;
        u.error = r.msg;
      }
      renderAll();
      if (i < ids.length - 1 && q.state !== 'stopped') {
        const p = S.PACES[settings.pace] || S.PACES.normal;
        q.nextAt = Date.now() + rand(p.min, p.max) * 1000;
        while (Date.now() < q.nextAt && q.state !== 'stopped') {
          if (q.state === 'paused') q.nextAt += 250;
          await wait(250);
          renderBar();
        }
      }
    }
    q.current = null;
    const stopped = q.state === 'stopped';
    if (['running', 'paused', 'stopped'].includes(q.state)) q.state = 'finished';
    if (!q.msg) q.msg = `${stopped ? 'Stopped' : 'Done'}: ${q.done} ${job.done}${q.failed ? `, ${q.failed} failed` : ''}.`;
    renderAll();
  }

  // ------------------------------------------------------------------ the app (shadow DOM)
  let W = null;
  function themeOf() {
    const bg = getComputedStyle(document.body).backgroundColor;
    const m = (bg.match(/[\d.]+/g) || [255, 255, 255]).map(Number);
    return m.length >= 3 && (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255 < 0.5 && !(m[3] === 0) ? 'dark' : 'light';
  }

  function mount() {
    if (W) return;
    const host = document.createElement('snip-app');
    host.style.cssText = 'all:initial;position:fixed;inset:auto;z-index:2147483000;';
    const root = host.attachShadow({ mode: 'open' });
    const f = (key, label, extra = '') => `<label class="tg"><span>${label}</span><input type="checkbox" data-f="${key}" ${extra}><i></i></label>`;
    root.innerHTML = `<style>${S.MASCOT_CSS}${self.SNIP_CSS}</style>
<div class="ov" hidden>
  <div class="dlg" role="dialog" aria-label="Snip">
    <header class="hd">
      <div class="brand"><div class="logo">${S.mascot('idle')}</div><div><b>Snip<i>.</i></b><span class="sub"></span></div></div>
      <div class="seg mode" role="tablist"><button data-mode="following">Following</button><button data-mode="followers">Followers</button></div>
      <div class="hd-r"><span class="last"></span><button class="btn ghost rescan">${S.icon('refresh', 15)}<span>Scan</span></button><button class="ib close" title="Close (Esc)">${S.icon('x', 18)}</button></div>
    </header>
    <section class="stats"></section>
    <div class="bd">
      <aside class="side">
        <div class="sec"><h4>Quick picks</h4><div class="presets">${S.PRESETS.map((p) => `<button data-preset="${p.id}" title="${S.esc(p.hint)}"><span>${S.esc(p.label)}</span><em data-pc="${p.id}"></em></button>`).join('')}</div></div>
        <div class="sec"><h4>Always keep</h4>
          ${f('keepFollowers', 'People who follow me')}
          ${f('keepVerified', 'Verified accounts')}
          <div class="fld"><span data-out="graceDays"></span><input type="range" min="0" max="30" step="1" data-f="graceDays"></div>
          <div class="fld"><span>Accounts that mention</span><input type="text" data-f="keepMentioning" data-list placeholder="friend, team, brand"></div>
        </div>
        <div class="sec"><h4>Activity</h4>
          <div class="fld"><span>No post for more than <b data-out="inactiveDays"></b></span><input type="range" min="0" max="${S.ACTIVITY_STEPS.length - 1}" step="1" data-f="inactiveDays" data-steps></div>
          <p class="note noact" hidden></p>
        </div>
        <div class="sec"><h4>Audience</h4>
          <div class="fld"><span>Their followers</span><div class="pair"><input type="number" min="0" data-f="followersMin" placeholder="0"><i>to</i><input type="number" min="0" data-f="followersMax" placeholder="∞"></div></div>
          <div class="fld"><span>They follow</span><div class="pair"><input type="number" min="0" data-f="followingMin" placeholder="0"><i>to</i><input type="number" min="0" data-f="followingMax" placeholder="∞"></div></div>
          <div class="fld"><span>Follow at least <b data-out="ratioMin"></b> more people than follow them</span><input type="range" min="0" max="10" step="0.5" data-f="ratioMin"></div>
        </div>
        <div class="sec"><h4>Profile</h4>
          ${f('egg', 'No photo or no bio')}
          <div class="fld"><span>Name or bio mentions</span><input type="text" data-f="mustMention" data-list placeholder="giveaway, airdrop, follow back"></div>
        </div>

        <button class="link reset">${S.icon('refresh', 13)} Reset filters</button>
      </aside>
      <aside class="side fside" hidden>
        <div class="sec"><h4>Quick pick</h4><div class="presets fpicks"><button data-fpick="fakes" title="Only accounts that are fake for certain"><span>Fakes only</span><em data-fpc="fakes"></em></button><button data-fpick="reach" title="Fake, likely fake, automated and dead accounts. People who engage with you are always kept."><span>Everything that hurts reach</span><em data-fpc="reach"></em></button></div></div>
        <div class="sec"><h4>Look for</h4><div class="cats">${DX.CAT_ORDER.map((c) => `<label class="cat" data-c="${c}"><input type="checkbox" data-fc="${c}"><i></i><span><b>${S.esc(DX.CATS[c].label)}</b><small>${S.esc(DX.CATS[c].hint)}</small></span><em data-fcc="${c}"></em></label>`).join('')}</div>
          <div class="fld"><span>Dead after <b data-fout="deadDays"></b> without a post</span><input type="range" min="0" max="3" step="1" data-ff="deadDays"></div></div>
        <div class="sec"><h4>How sure</h4>
          <div class="seg lv"><button data-lv="certain">Certain only</button><button data-lv="likely">+ Likely</button></div>
          <p class="note"><b>Certain</b>: several signs agree, and how they arrived confirms it (made in a batch, delivered in a row, a scam bio). <b>Likely</b>: strong signs, worth a quick look.</p>
        </div>
        <div class="sec"><h4>Always keep</h4>
          <p class="note">People you follow are never flagged.</p>
          <label class="tg"><span>Verified accounts</span><input type="checkbox" data-ff="keepVerified"><i></i></label>
          <div class="fld"><span>Accounts that mention</span><input type="text" data-ff="keepMentioning" data-list placeholder="friend, team, brand"></div>
        </div>
      </aside>
      <main class="mn">
        <nav class="tabs">
          <button class="tab" data-tab="review">To review <em data-tc="review">0</em></button>
          <button class="tab" data-tab="protected">${S.icon('shield', 14)} Protected <em data-tc="protected">0</em></button>
          <button class="tab" data-tab="history">History <em data-tc="history">0</em></button>
          <button class="tab" data-tab="unfollowers">Unfollowed you <em data-tc="unfollowers">0</em></button>
        </nav>
        <nav class="tabs ftabs" hidden>
          <button class="tab" data-ftab="flagged">Flagged <em data-ftc="flagged">0</em></button>
          <button class="tab" data-ftab="kept">${S.icon('shield', 14)} Kept <em data-ftc="kept">0</em></button>
          <button class="tab" data-ftab="removed">Removed <em data-ftc="removed">0</em></button>
        </nav>
        <div class="tools">
          <label class="search">${S.icon('search', 16)}<input type="text" placeholder="Search a name, @handle or bio" spellcheck="false"></label>
          <select class="sort">${S.SORTS.map(([v, l]) => `<option value="${v}">${S.esc(l)}</option>`).join('')}</select>
        </div>
        <div class="lhead"><label class="ck all" title="Select all"><input type="checkbox"><i></i></label><span class="count"></span><button class="link export">${S.icon('download', 14)} Export CSV</button></div>
        <div class="list"></div>
        <footer class="bar"></footer>
      </main>
    </div>
    <div class="modal" hidden></div>
  </div>
</div>
<div class="chipfloat" hidden>${S.mascot('working')}<span>Snip</span><em></em></div>`;
    document.documentElement.appendChild(host);
    const q = (s) => root.querySelector(s);
    W = {
      host, root, ov: q('.ov'), dlg: q('.dlg'), sub: q('.sub'), last: q('.last'), stats: q('.stats'), side: q('.side'),
      list: q('.list'), bar: q('.bar'), count: q('.count'), all: q('.ck.all input'), search: q('.search input'), sort: q('.sort'),
      fside: q('.fside'), ftabs: q('.ftabs'), ltabs: q('.tabs'),
      modal: q('.modal'), chip: q('.chipfloat'), logo: q('.logo .snip-crab'), rescan: q('.rescan'), lhead: q('.lhead'), tools: q('.tools'),
    };
    wire();
  }

  function wire() {
    const r = W.root;
    r.querySelector('.close').addEventListener('click', () => openApp(false));
    W.ov.addEventListener('mousedown', (e) => { if (e.target === W.ov) openApp(false); });
    W.chip.addEventListener('click', () => openApp(true));
    W.rescan.addEventListener('click', () => (ui.mode === 'followers' ? scanFans() : scan()));
    r.querySelector('.mode').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]');
      if (!b || b.dataset.mode === ui.mode) return;
      ui.mode = b.dataset.mode;
      ui.search = '';
      W.search.value = '';
      store.set({ [K('mode')]: ui.mode });
      render();
    });
    W.ftabs.addEventListener('click', (e) => {
      const t = e.target.closest('[data-ftab]');
      if (!t) return;
      ui.ftab = t.dataset.ftab;
      refresh();
    });
    W.fside.addEventListener('click', (e) => {
      const qp = e.target.closest('[data-fpick]');
      if (qp && qp.dataset.fpick === 'reach' && !pro()) return SyferPro.sheet('reach');
      if (qp && fans) {
        const reach = qp.dataset.fpick === 'reach';
        settings.fans.cats = { spam: true, bot: true, bought: true, auto: true, ghost: reach };
        settings.fans.level = reach ? 'likely' : 'certain';
        saveSettings();
        ui.ftab = 'flagged';
        ui.fpick = qp.dataset.fpick;
        if (reach) ui.fsel = new Set(fanList().filter((u) => !u.removed).map((u) => u.id));
        else preselect();
        syncFanSide();
        refresh();
        return;
      }
      const b = e.target.closest('[data-lv]');
      if (!b) return;
      ui.fpick = '';
      settings.fans.level = b.dataset.lv;
      saveSettings();
      refresh();
    });
    W.fside.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.fc) {
        ui.fpick = '';
        settings.fans.cats[el.dataset.fc] = el.checked;
        // a fake category you turn on: its certain ones get ticked, like after a check
        if (el.checked && DX.CATS[el.dataset.fc].fake && fans) {
          for (const u of fanList()) if (verdicts().verdicts.get(u.id)?.cat === el.dataset.fc && verdicts().verdicts.get(u.id).level === 'certain') ui.fsel.add(u.id);
        }
      } else if (el.dataset.ff === 'deadDays') {
        settings.fans.deadDays = DEAD_STEPS[Number(el.value)] || 365;
        judged = null;
        syncFanSide();
        // after "Everything that hurts reach", the dead accounts the new threshold adds get ticked too
        if (ui.fpick === 'reach') ui.fsel = new Set(fanList().filter((u) => !u.removed).map((u) => u.id));
      } else if (el.dataset.ff) settings.fans[el.dataset.ff] = el.type === 'checkbox' ? el.checked : S.parseList(el.value);
      else return;
      saveSettings();
      refresh();
    });

    const onEsc = (e) => {
      if (e.key !== 'Escape' || !ui.open) return;
      if (!W.modal.hidden) closeModal();
      else openApp(false);
    };
    r.addEventListener('keydown', (e) => { // X's keyboard shortcuts stay quiet while you type here
      onEsc(e);
      e.stopPropagation();
    }, true);
    document.addEventListener('keydown', onEsc);
    r.querySelector('.presets').addEventListener('click', (e) => {
      const b = e.target.closest('[data-preset]');
      if (!b) return;
      const p = S.PRESETS.find((x) => x.id === b.dataset.preset);
      settings.preset = p.id;
      settings.filters = { ...S.FILTERS, ...p.filters, keepMentioning: settings.filters.keepMentioning };
      if (ui.tab !== 'review') ui.tab = 'review';
      saveSettings();
      syncSide();
      refresh();
    });
    W.side.addEventListener('input', (e) => {
      const el = e.target;
      const k = el.dataset.f;
      if (!k) return;
      settings.filters[k] = el.type === 'checkbox' ? el.checked : 'steps' in el.dataset ? S.ACTIVITY_STEPS[Number(el.value)] || 0 : 'list' in el.dataset ? S.parseList(el.value) : Math.max(0, Number(el.value) || 0);
      settings.preset = '';
      saveSettings();
      syncOutputs();
      refresh();
    });
    r.querySelector('.reset').addEventListener('click', () => {
      settings.preset = 'notBack';
      settings.filters = { ...S.FILTERS };
      saveSettings();
      syncSide();
      refresh();
    });
    r.querySelector('.tabs').addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (!t) return;
      if (t.dataset.tab === 'unfollowers' && !pro()) return SyferPro.sheet('unfollowers');
      ui.tab = t.dataset.tab;
      refresh();
    });
    let st = 0;
    W.search.addEventListener('input', () => {
      clearTimeout(st);
      st = setTimeout(() => {
        ui.search = W.search.value;
        refresh();
      }, 120);
    });
    W.sort.addEventListener('change', () => {
      settings.sort = W.sort.value;
      saveSettings();
      refresh();
    });
    W.all.addEventListener('change', () => {
      const ids = selectable();
      if (W.all.checked) ids.forEach((id) => curSel().add(id));
      else curSel().clear();
      renderList(true);
      renderBar();
    });
    r.querySelector('.export').addEventListener('click', () => (!pro() ? SyferPro.sheet('csv') : ui.mode === 'followers' ? exportFans() : exportCSV()));
    W.list.addEventListener('scroll', () => {
      if (W.list.scrollTop + W.list.clientHeight > W.list.scrollHeight - 400 && ui.shown < ui.list.length) renderList(false);
    }, { passive: true });
    W.list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.closest('[data-id]')?.dataset.id;
      if (!id) return;
      const act = b.dataset.act;
      if (act === 'unfollow') unfollowSingle(id);
      else if (act === 'protect') toggleProtect(id);
      else if (act === 'refollow' || act === 'undo') refollow(id);
      else if (act === 'remove') removeSingle(id);
      else if (act === 'keep') toggleKeep(id);
      else if (act === 'unblock') unblock(id);
    });
    W.list.addEventListener('change', (e) => {
      const cb = e.target.closest('.ck input');
      if (!cb) return;
      const id = cb.closest('[data-id]').dataset.id;
      if (cb.checked) curSel().add(id); else curSel().delete(id);
      cb.closest('.row').classList.toggle('sel', cb.checked);
      renderBar();
      syncAll();
    });
    W.bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bar]');
      if (!b) return;
      const a = b.dataset.bar;
      const qq = ui.queue;
      if (a === 'pace') {
        settings.pace = b.dataset.v;
        saveSettings();
        renderBar();
      } else if (a === 'go') (ui.mode === 'followers' ? askRemove() : askBulk());
      else if (a === 'pause' && qq) { qq.state = qq.state === 'paused' ? 'running' : 'paused'; renderBar(); }
      else if (a === 'stop' && qq) { qq.state = 'stopped'; renderBar(); }
      else if (a === 'ok') { ui.queue = null; renderAll(); }
      else if (a === 'scan') scan();
    });
    W.list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-empty]');
      if (!b) return;
      if (b.dataset.empty === 'scan') scan();
      else if (b.dataset.empty === 'fanscan') scanFans();
    });
    // the crab watches your mouse
    W.dlg.addEventListener('pointermove', (e) => {
      for (const svg of W.root.querySelectorAll('.snip-crab')) S.gaze(svg, { x: e.clientX, y: e.clientY });
    }, { passive: true });
  }

  function openApp(open = true) {
    if (!me) return;
    mount();
    ui.open = !!open;
    W.ov.hidden = !ui.open;
    if (ui.open && fans && !ui.fsel.size && !ui.fpicked) { // the certain fakes start ticked, as after a check
      ui.fpicked = true;
      preselect();
    }
    if (ui.open) {
      W.ov.dataset.theme = themeOf();
      syncSide();
      render();
      sync();
    }
    renderChip();
  }

  // ---------- lists
  const prot = (id) => !!protectedMap[id];
  function reviewList() {
    if (!data) return [];
    const f = settings.filters;
    const opts = { activity: data.activity, search: ui.search };
    const list = data.users.filter((u) => !prot(u.id) && (!u.unfollowed || ui.justDone.has(u.id)) && (ui.justDone.has(u.id) || S.matches(u, f, opts)));
    return S.sortUsers(list, settings.sort);
  }
  const searchOk = (u) => {
    const q = ui.search.trim().toLowerCase().replace(/^@/, '');
    return !q || `${u.handle} ${u.name} ${u.bio || ''}`.toLowerCase().includes(q);
  };
  function currentList() {
    if (ui.mode === 'followers') return fanCurrentList();
    if (ui.tab === 'protected') return Object.entries(protectedMap).map(([id, p]) => ({ ...p, ...(byId.get(id) || {}), id })).filter(searchOk);
    if (ui.tab === 'history') return history.filter(searchOk);
    if (ui.tab === 'unfollowers') return unfollowers.filter(searchOk);
    return reviewList();
  }
  const selectable = () => (ui.mode === 'followers' ? (ui.ftab === 'flagged' ? ui.list.filter((u) => !u.removed).map((u) => u.id) : []) : ui.tab === 'review' ? ui.list.filter((u) => !u.unfollowed).map((u) => u.id) : []);

  function toggleProtect(id) {
    if (protectedMap[id]) delete protectedMap[id];
    else {
      const u = byId.get(id) || {};
      protectedMap[id] = { handle: u.handle, name: u.name, avatar: u.avatar, bio: u.bio, followers: u.followers, following: u.following, verified: u.verified, at: Date.now() };
      ui.sel.delete(id);
    }
    store.set({ [K('protected')]: protectedMap });
    refresh(true);
  }

  // ---------- rendering
  function render() {
    if (!W) return;
    renderHeader();
    renderStats();
    refresh(true);
    renderChip();
  }
  function renderAll() {
    renderStats();
    refresh(true);
    renderChip();
  }
  function refresh(keepScroll = false) {
    if (!W) return;
    const top = W.list.scrollTop;
    ui.list = currentList();
    renderTabs();
    renderMain();
    if (keepScroll) W.list.scrollTop = top;
  }
  function renderHeader() {
    for (const b of W.root.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === ui.mode);
    if (ui.mode === 'followers') {
      W.sub.innerHTML = `Fake follower check for <a href="/${S.esc(me.handle)}">@${S.esc(me.handle)}</a><span class="ver">v${S.VERSION}</span>`;
      W.last.textContent = lastLabel();
      W.rescan.querySelector('span').textContent = fans?.partial ? 'Continue' : fans ? 'Check again' : 'Check';
      W.rescan.disabled = !!ui.scanning || ['running', 'paused', 'cooldown'].includes(ui.queue?.state);
      return;
    }
    W.sub.innerHTML = `Unfollow cleaner for <a href="/${S.esc(me.handle)}">@${S.esc(me.handle)}</a><span class="ver">v${S.VERSION}</span>`;
    W.last.textContent = lastLabel();
    W.rescan.querySelector('span').textContent = data ? 'Rescan' : 'Scan';
    W.rescan.disabled = !!ui.scanning || ui.queue?.state === 'running';
  }
  const lastLabel = () => (ui.mode === 'followers' ? (fans ? 'Checked ' + S.fmtAgo(fans.at) : '') : ui.syncing ? 'Checking for new follows…' : data ? `Up to date · ${S.fmtAgo(data.syncedAt || data.at)}` : '');
  function renderStats() {
    if (ui.mode === 'followers') return renderFanStats();
    if (!data) {
      W.stats.innerHTML = '';
      W.stats.hidden = true;
      return;
    }
    W.stats.hidden = false;
    const users = data.users.filter((u) => !u.unfollowed);
    const notBack = users.filter((u) => u.followsYou === false).length;
    const ghosts = data.activity ? users.filter((u) => u.gone || (u.lastTweet != null && Date.now() - u.lastTweet > 90 * S.DAY)).length : null;
    const mutuals = users.filter((u) => u.followsYou).length;
    const used = daily.day === S.dayKey() ? daily.count : 0;
    const total = data.total || me.following || 0; // what X says you follow
    const short = total && data.complete === false;
    const followers = me.followers || data.me?.followers || expected('followers');
    const card = (ic, label, val, cls = '') => `<div class="st ${cls}"><span>${S.icon(ic, 13)}${label}</span><b>${val}</b></div>`;
    W.stats.innerHTML = [
      card('users', 'Following', `${S.fmtInt(users.length)}${total ? `<small> / ${S.fmtInt(total)}</small>` : ''}`, short ? 'warn' : ''),
      card('users', 'Followers', followers ? S.fmtInt(followers) : '–'),
      card('userX', 'Don’t follow back', S.fmtInt(notBack), 'hot'),
      ghosts == null ? card('check', 'Mutuals', S.fmtInt(mutuals)) : card('ghost', 'Ghosts · 90d+', S.fmtInt(ghosts)),
      card('scissors', 'Unfollowed today', S.fmtInt(used)),
    ].join('') + (short ? `<div class="diff">${S.icon('alert', 13)}<span>X stopped at <b>${S.fmtInt(data.read)}</b> of your <b>${S.fmtInt(total)}</b> follows this time. Snip kept what it knew about the rest. <b>Rescan</b> to finish.</span></div>` : '') + (lastDiff && Date.now() - lastDiff.at < 3 * S.DAY && (lastDiff.lost || lastDiff.gained)
      ? `<div class="diff">${S.icon('clock', 13)}<span>Since your scan ${S.fmtAgo(lastDiff.since)}: <b class="pos">+${S.fmtInt(lastDiff.gained)}</b> new followers, <b class="neg">−${S.fmtInt(lastDiff.lost)}</b> unfollowed you.</span></div>` : '');
  }
  function renderTabs() {
    const fm = ui.mode === 'followers';
    W.ltabs.hidden = fm;
    W.ftabs.hidden = !fm;
    W.side.hidden = fm;
    W.fside.hidden = !fm;
    W.sort.hidden = fm;
    for (const b of W.root.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === ui.mode);
    if (fm) return renderFanTabs();
    const counts = {
      review: data ? reviewList().filter((u) => !u.unfollowed).length : 0,
      protected: Object.keys(protectedMap).length,
      history: history.filter((h) => !h.undone).length,
      unfollowers: unfollowers.length,
    };
    for (const t of W.root.querySelectorAll('[data-tab]')) t.classList.toggle('on', t.dataset.tab === ui.tab);
    for (const e of W.root.querySelectorAll('[data-tc]')) e.textContent = S.fmtInt(counts[e.dataset.tc]);
    // preset counts
    if (data) {
      const base = data.users.filter((u) => !u.unfollowed && !prot(u.id));
      for (const e of W.root.querySelectorAll('[data-pc]')) {
        const p = S.PRESETS.find((x) => x.id === e.dataset.pc);
        const fl = { ...S.FILTERS, ...p.filters, keepMentioning: settings.filters.keepMentioning };
        const na = fl.inactiveDays && !data.activity;
        e.textContent = na ? '–' : S.fmtInt(base.filter((u) => S.matches(u, fl, { activity: data.activity })).length);
        e.closest('button').disabled = !!na;
        e.closest('button').title = na ? 'Needs last-activity data, which X didn’t give this time' : p.hint;
      }
    }
    for (const b of W.root.querySelectorAll('[data-preset]')) b.classList.toggle('on', b.dataset.preset === settings.preset);
    W.side.classList.toggle('off', !data);
  }
  function renderMain() {
    const showList = !!(ui.mode === 'followers' ? fans : data) && !ui.scanning;
    W.tools.hidden = !showList;
    W.lhead.hidden = !showList;
    if (ui.scanning) {
      const s = ui.scanning;
      const pct = s.total ? Math.min(100, (s.done / s.total) * 100) : 0;
      W.list.innerHTML = `<div class="empty">${S.mascot('working')}<h3>${S.esc(s.label)}</h3>
        <div class="prog"><div class="pbar ${s.total ? '' : 'indet'}"><i style="width:${pct}%"></i></div><div class="ptxt"><span>${s.total ? `${S.fmtInt(s.done)} / ${S.fmtInt(s.total)}` : 'Talking to X'}</span><span>${s.total ? `${Math.round(pct)}%` : ''}</span></div></div>
        </div>`;
      renderBar();
      return;
    }
    if (ui.mode === 'followers') {
      if (fans) renderList(true);
      else renderFanEmpty();
      renderBar();
      return;
    }
    if (!data) {
      W.list.innerHTML = ui.error
        ? `<div class="empty err">${S.mascot('error')}<h3>Scan failed</h3><p>${S.esc(ui.error)}</p>${ui.diag?.length ? `<small>${ui.diag.map(S.esc).join('<br>')}</small>` : ''}<button class="btn red big" data-empty="scan">${S.icon('refresh', 16)} Try again</button></div>`
        : `<div class="empty">${S.mascot('idle')}<h3>Let’s clean up your following</h3><p>Snip looks at everyone you follow and shows who doesn’t follow back, who went quiet and who’s worth keeping.</p><button class="btn red big" data-empty="scan">${S.icon('scissors', 16)} Scan who I follow</button><small>${expected() ? `${S.fmtInt(expected())} accounts` : ''}</small></div>`;
      renderBar();
      return;
    }
    renderList(true);
    renderBar();
  }

  function rowHTML(u) {
    const t = ui.tab;
    const name = S.esc(u.name || u.handle || 'Unknown');
    const handle = u.handle ? `@${S.esc(u.handle)}` : '';
    const link = u.handle ? `https://x.com/${encodeURIComponent(u.handle)}` : '#';
    const chips = [
      u.followsYou ? '<span class="chip fy">Follows you</span>' : '',
      u.gone ? '<span class="chip gone">Deleted or suspended</span>' : '',
      u.locked ? `<span class="chip dn">${S.icon('lock', 11)} Private</span>` : '',
    ].join('');
    let act = '';
    if (u.lastTweet === 0) act = ' · <span class="old">never posted</span>';
    else if (u.lastTweet) {
      const days = (Date.now() - u.lastTweet) / S.DAY;
      act = ` · last post <span class="${days > 90 ? 'old' : ''}">${S.fmtAgo(u.lastTweet)}</span>`;
    }
    const counts = [u.followers != null ? `<b>${S.fmtNum(u.followers)}</b> follower${u.followers === 1 ? '' : 's'}` : '', u.following != null ? `<b>${S.fmtNum(u.following)}</b> following` : ''].filter(Boolean).join(' · ');
    const fresh = u.followedAt && Date.now() - u.followedAt < 14 * S.DAY ? `${counts || act ? ' · ' : ''}<span>followed ${S.fmtAgo(u.followedAt)}</span>` : '';
    const meta = u.gone ? 'X no longer shows this account' : `${counts}${counts ? act : act.replace(/^ · /, '')}${fresh}` || (u.handle ? `@${S.esc(u.handle)}` : '');
    let right = '';
    let check = '';
    if (t === 'review') {
      if (u.unfollowed) right = `<span class="when">Unfollowed</span><button class="pill soft" data-act="undo">${S.icon('undo', 14)} Undo</button>`;
      else {
        const on = ui.sel.has(u.id);
        check = `<label class="ck"><input type="checkbox" ${on ? 'checked' : ''}><i></i></label>`;
        right = `<button class="shield" data-act="protect" title="Protect: never suggest this account">${S.icon('shield', 17)}</button><button class="pill unf" data-act="unfollow">Unfollow</button>`;
      }
    } else if (t === 'protected') right = `<button class="pill soft" data-act="protect">${S.icon('shield', 14)} Unprotect</button>`;
    else if (t === 'history') {
      right = u.undone ? '<span class="when">Following again</span>' : `<span class="when">${S.fmtAgo(u.at)}</span><button class="pill soft" data-act="refollow">${S.icon('undo', 14)} Follow again</button>`;
    } else if (t === 'unfollowers') {
      right = `<span class="when">left ${S.fmtAgo(u.at)}</span>${u.stillFollowing ? '<button class="pill unf" data-act="unfollow">Unfollow back</button>' : '<span class="chip dn">You don’t follow</span>'}`;
    }
    const sel = t === 'review' && ui.sel.has(u.id) ? ' sel' : '';
    return `<div class="row${check ? '' : ' nock'}${sel}${u.unfollowed && t === 'review' ? ' done' : ''}" data-id="${S.esc(u.id)}">${check}
${u.avatar ? `<img class="av" src="${S.esc(u.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="av ph">${S.icon('userX', 20)}</div>`}
<div class="who"><div class="l1"><a class="nm" href="${link}" target="_blank" rel="noopener">${name}</a>${u.verified ? S.VERIFIED : ''}<span class="hdl">${handle}</span>${chips}</div>
<div class="l2">${meta}</div>${u.bio && !u.gone ? `<div class="bio">${S.esc(u.bio.replace(/\s+/g, ' '))}</div>` : ''}</div>
<div class="acts">${right}</div></div>`;
  }

  const EMPTY = {
    review: () => (settings.filters.inactiveDays && data && !data.activity
      ? `<div class="empty">${S.mascot('thinking')}<h3>Last-post dates missing</h3><p>X didn’t give Snip the date of each account’s last post this time, so it can’t tell who’s inactive. Snip asks again each time you open it. Meanwhile, set the activity filter to off.</p></div>`
      : `<div class="empty">${S.mascot('happy')}<h3>Nothing to clean here</h3><p>No account matches these filters. Try another quick pick on the left.</p></div>`),
    protected: () => `<div class="empty">${S.mascot('idle')}<h3>No protected accounts</h3><p>Click the shield next to an account to keep it forever. Snip will never suggest it again.</p></div>`,
    history: () => `<div class="empty">${S.mascot('idle')}<h3>No unfollows yet</h3><p>Everyone you unfollow with Snip lands here, with a button to follow them again.</p></div>`,
    unfollowers: () => (data?.via !== 'api' && !snapshot
      ? `<div class="empty">${S.mascot('thinking')}<h3>Needs the quick scan</h3><p>Snip tracks who unfollows you by comparing your followers between quick scans.</p></div>`
      : `<div class="empty">${S.mascot('idle')}<h3>${snapshot ? 'Nobody left since your last scan' : 'Your first scan is the starting point'}</h3><p>${snapshot ? `Snip compares your followers at every scan. Last check: ${S.fmtAgo(snapshot.at)}.` : 'Scan again tomorrow or next week: Snip will show here who unfollowed you.'}</p></div>`),
  };
  function renderList(reset) {
    const list = ui.list;
    const fm = ui.mode === 'followers';
    const pick = fm ? ui.ftab === 'flagged' : ui.tab === 'review';
    const sel = curSel();
    const noun = fm ? 'followers' : 'accounts';
    const picked = pick ? list.filter((u) => sel.has(u.id)).length : 0;
    W.count.innerHTML = pick
      ? `<b>${S.fmtInt(list.filter((u) => !u.unfollowed && !u.removed).length)}</b> ${noun}${picked ? ` · <b>${S.fmtInt(picked)}</b> selected` : ''}`
      : `<b>${S.fmtInt(list.length)}</b> ${noun}`;
    W.all.closest('.ck').hidden = !pick;
    const rowOf = fm ? fanRow : rowHTML;
    syncAll();
    if (!list.length) {
      W.list.innerHTML = ui.mode === 'followers' ? FAN_EMPTY[ui.ftab]() : EMPTY[ui.tab]();
      ui.shown = 0;
      return;
    }
    if (reset) {
      ui.shown = Math.min(list.length, Math.max(80, ui.shown || 0));
      W.list.innerHTML = list.slice(0, ui.shown).map(rowOf).join('') + (ui.shown < list.length ? '<div class="more">Scroll for more</div>' : '');
    } else {
      const from = ui.shown;
      ui.shown = Math.min(list.length, from + 80);
      W.list.querySelector('.more')?.remove();
      W.list.insertAdjacentHTML('beforeend', list.slice(from, ui.shown).map(rowOf).join('') + (ui.shown < list.length ? '<div class="more">Scroll for more</div>' : ''));
    }
  }
  function syncAll() {
    const ids = selectable();
    const n = ids.filter((id) => curSel().has(id)).length;
    W.all.checked = !!ids.length && n === ids.length;
    W.all.indeterminate = n > 0 && n < ids.length;
  }

  function renderBar() {
    if (!W) return;
    const q = ui.queue;
    W.bar.classList.remove('warn');
    W.bar.hidden = !(ui.mode === 'followers' ? fans : data) && !q;
    if (q) {
      if (['running', 'paused', 'cooldown'].includes(q.state)) {
        const left = q.total - q.done - q.failed;
        const p = S.PACES[settings.pace] || S.PACES.normal;
        const eta = left * ((p.min + p.max) / 2 + 1);
        const nextIn = q.nextAt ? Math.max(0, Math.ceil((q.nextAt - Date.now()) / 1000)) : 0;
        const what = q.state === 'cooldown' ? `X asked to slow down · back in ${S.fmtDuration(nextIn)}`
          : q.state === 'paused' ? 'Paused'
          : q.current && !q.nextAt ? `${q.job.doing} @${S.esc(q.current.handle || q.current.id)}…`
          : nextIn ? `Next in ${nextIn}s` : 'Working…';
        W.bar.innerHTML = `<div class="run">${S.mascot(q.state === 'running' ? 'working' : q.state === 'paused' ? 'sleep' : 'thinking')}<div class="rt"><p><b>${S.fmtInt(q.done)}</b> / ${S.fmtInt(q.total)} ${q.job.done} · ${what} <small>· about ${S.fmtDuration(eta)} left</small></p>
          <div class="pbar"><i style="width:${((q.done + q.failed) / Math.max(1, q.total)) * 100}%"></i></div></div></div>
          <button class="btn ghost" data-bar="pause">${S.icon(q.state === 'paused' ? 'play' : 'pause', 14, true)}${q.state === 'paused' ? 'Resume' : 'Pause'}</button>
          <button class="btn ghost" data-bar="stop">${S.icon('stop', 13, true)}Stop</button>`;
      } else {
        if (q.state === 'error' || q.state === 'capped') W.bar.classList.add('warn');
        W.bar.innerHTML = `<div class="info">${S.esc(q.msg)}</div><button class="btn red" data-bar="ok">OK</button>`;
      }
      return;
    }
    if (ui.mode === 'followers') return renderFanBar();
    if (!data || ui.scanning) {
      W.bar.innerHTML = `<div class="info">${ui.scanning ? 'Scanning…' : ''}</div>`;
      return;
    }
    if (ui.tab !== 'review') {
      W.bar.innerHTML = `<div class="info">${ui.tab === 'protected' ? 'Protected accounts never show up in your results.' : ui.tab === 'history' ? 'Changed your mind? Follow them again in one click.' : 'People who unfollowed you since you started using Snip.'}</div>`;
      return;
    }
    const n = ui.list.filter((u) => ui.sel.has(u.id) && !u.unfollowed).length;
    const p = S.PACES[settings.pace] || S.PACES.normal;
    W.bar.innerHTML = `<div class="info">${n ? `<b>${S.fmtInt(n)}</b> selected · about ${S.fmtDuration(n * ((p.min + p.max) / 2 + 1))}` : 'Tick accounts, or use the box at the top to select them all.'}</div>
      <div class="seg" title="Time between two unfollows">${Object.entries(S.PACES).map(([k, v]) => `<button data-bar="pace" data-v="${k}" class="${settings.pace === k ? 'on' : ''}" title="${v.hint}">${v.label}</button>`).join('')}</div>
      <button class="btn red" data-bar="go" ${n ? '' : 'disabled'}>${S.icon('scissors', 15)} Unfollow ${n ? S.fmtInt(n) : ''}</button>`;
  }

  function renderChip() {
    if (!W) return;
    const q = ui.queue;
    const show = !ui.open && q && ['running', 'paused', 'cooldown'].includes(q.state);
    W.chip.hidden = !show;
    if (show) W.chip.querySelector('em').textContent = `${q.done} / ${q.total}`;
  }

  function syncSide() {
    if (!W) return;
    const f = settings.filters;
    for (const el of W.side.querySelectorAll('[data-f]')) {
      const v = f[el.dataset.f];
      if (el.type === 'checkbox') el.checked = !!v;
      else if ('list' in el.dataset) el.value = (v || []).join(', ');
      else if ('steps' in el.dataset) el.value = S.stepOf(v || 0);
      else el.value = v ? v : el.type === 'range' ? 0 : '';
    }
    W.sort.value = settings.sort;
    syncFanSide();
    const noact = W.side.querySelector('.noact');
    noact.hidden = !data || !!data.activity;
    noact.textContent = 'X didn’t give the last-post dates this time, so Snip can’t tell who’s inactive yet. It asks again by itself.';
    syncOutputs();
  }
  function syncOutputs() {
    const f = settings.filters;
    W.side.querySelector('[data-out="inactiveDays"]').textContent = f.inactiveDays ? S.spanLabel(f.inactiveDays) : 'off';
    W.side.querySelector('[data-out="graceDays"]').innerHTML = f.graceDays ? `New follows get <b>${f.graceDays} day${f.graceDays > 1 ? 's' : ''}</b> to follow back` : 'New follows: <b>no grace period</b>';
    W.side.querySelector('[data-out="ratioMin"]').textContent = f.ratioMin ? `${f.ratioMin}×` : '(off)';
    for (const el of W.side.querySelectorAll('input[type=range]')) el.style.setProperty('--p', `${(Number(el.value) / Number(el.max)) * 100}%`);
  }

  function celebrate() {
    if (!W) return;
    S.react(W.logo);
    renderChip();
  }

  let toastT = 0;
  function toast(msg) {
    if (!W) return;
    W.bar.classList.add('warn');
    const prev = W.bar.innerHTML;
    W.bar.innerHTML = `<div class="info">${S.esc(msg)}</div>`;
    void prev;
    clearTimeout(toastT);
    toastT = setTimeout(renderBar, 4000);
  }

  // ---------- followers mode: rendering
  const LEVEL = { certain: 'Certain', likely: 'Likely' };
  const fanTab = () => ui.mode === 'followers' && ui.ftab === 'flagged';
  const curSel = () => (ui.mode === 'followers' ? ui.fsel : ui.sel);
  function fanCurrentList() {
    if (ui.ftab === 'kept') return Object.entries(fanKeep).map(([id, p]) => ({ ...p, ...(fansById.get(id) || {}), id })).filter(searchOk);
    if (ui.ftab === 'removed') return fanGone.filter(searchOk);
    return fanList().filter(searchOk);
  }
  function renderFanStats() {
    if (!fans) {
      W.stats.innerHTML = '';
      W.stats.hidden = true;
      return;
    }
    W.stats.hidden = false;
    const c = fanCounts();
    const fake = (lv) => DX.CAT_ORDER.filter((k) => DX.CATS[k].fake).reduce((n, k) => n + c[k][lv], 0);
    const engagedFans = fans.users.filter((u) => !u.removed && fanEngaged.has(u.id)).length;
    const left = fans.users.filter((u) => !u.removed).length;
    const today = fanGone.filter((g) => S.dayKey(new Date(g.at)) === S.dayKey()).length;
    const card = (ic, label, val, cls = '') => `<div class="st ${cls}"><span>${S.icon(ic, 13)}${label}</span><b>${val}</b></div>`;
    const share = left ? (fake('certain') / left) * 100 : 0;
    const shareL = left ? ((fake('certain') + fake('likely')) / left) * 100 : 0;
    const pc = (x) => (x > 0 && x < 1 ? '<1%' : `${Math.round(x)}%`);
    W.stats.innerHTML = [
      card('users', 'Followers read', `${S.fmtInt(left)}${fans.total && fans.total > left ? `<small> / ${S.fmtInt(fans.total)}</small>` : ''}`, fans.capped || fans.partial ? 'warn' : ''),
      card('alert', 'Fake · certain', S.fmtInt(fake('certain')), 'hot'),
      card('search', 'Likely fake', S.fmtInt(fake('likely'))),
      card('ghost', 'Dead accounts', S.fmtInt(c.ghost.info)),
      card('userMinus', 'Removed today', S.fmtInt(today)),
    ].join('') + (fans.countUnknown && !fans.partial ? `<div class="diff warn">${S.icon('alert', 13)}<span><b>X didn’t say how many followers you have</b>, so Snip can’t check it read them all (${S.fmtInt(left)} read). Open your profile on X, then click <b>Check again</b>.</span></div>` : '') + (fans.partial ? `<div class="diff warn">${S.icon('alert', 13)}<span><b>X stopped Snip at ${S.fmtInt(left)} of your ${S.fmtInt(fans.total)} followers.</b> Click <b>Continue</b> and keep this tab open: Snip carries on from there, and waits whenever X asks it to slow down (X lets it read about 2,500 followers every 15 minutes).${fans.diag?.length ? ` <small>(${S.esc(fans.diag.join(' · '))})</small>` : ''}</span></div>` : '') + `<div class="diff">${S.icon('shieldCheck', 13)}<span><b>${pc(share)}</b> of ${fans.partial || fans.countUnknown ? 'the followers read' : 'your followers'} are fake for certain${shareL > share ? `, <b>${pc(shareL)}</b> counting the likely ones` : ''}.${fans.capped ? ` Snip read your newest ${S.fmtInt(left)}.` : ''}${fans.engagedFailed ? ' Snip couldn’t read who liked your posts this time.' : fans.engagedPosts ? ` <b>${S.fmtInt(engagedFans)}</b> followers liked or reposted your last ${fans.engagedPosts} posts: never flagged.` : ''} Checked ${S.fmtAgo(fans.at)}.</span></div>` + coverageHTML();
  }
  // Which facts X gave about your followers. Most of the detection needs posts, likes, join dates and counts.
  function coverageHTML() {
    const c = fans.coverage;
    if (!c) return '';
    const pc = (x) => `${Math.round(x * 100)}%`;
    const weak = [['post counts', c.posts], ['join dates', c.joined], ['follow counts', c.counts], ['like counts', c.likes]].filter(([, v]) => v < 0.8).map(([k]) => k);
    const line = `What X gave about them: posts ${pc(c.posts)} · likes ${pc(c.likes)} · join date ${pc(c.joined)} · follow counts ${pc(c.counts)} · last post ${pc(c.lastPost)}`;
    return weak.length
      ? `<div class="diff warn">${S.icon('alert', 13)}<span><b>X left out ${weak.join(', ')} for many of your followers</b>, so Snip can't judge them properly. ${line}.</span></div>`
      : `<div class="diff"><span class="muted">${line}${c.lastPost < 0.5 ? '. Without last-post dates, dead accounts are judged on their activity over the years, then on what changes between your checks' : ''}.</span></div>`;
  }
  function renderFanTabs() {
    const flagged = fans ? fanList().filter((u) => !u.removed).length : 0;
    const counts = { flagged, kept: Object.keys(fanKeep).length, removed: fanGone.length };
    for (const t of W.root.querySelectorAll('[data-ftab]')) t.classList.toggle('on', t.dataset.ftab === ui.ftab);
    for (const e of W.root.querySelectorAll('[data-ftc]')) e.textContent = S.fmtInt(counts[e.dataset.ftc]);
    const c = fanCounts();
    for (const e of W.root.querySelectorAll('[data-fcc]')) {
      const k = e.dataset.fcc;
      const n = k === 'ghost' ? c.ghost.info : c[k].certain + (settings.fans.level === 'likely' ? c[k].likely : 0);
      e.textContent = fans ? S.fmtInt(n) : '';
    }
    for (const el of W.fside.querySelectorAll('.cat')) el.classList.toggle('on', !!settings.fans.cats[el.dataset.c]);
    for (const b of W.fside.querySelectorAll('[data-lv]')) b.classList.toggle('on', b.dataset.lv === settings.fans.level);
    W.fside.classList.toggle('off', !fans);
    const fk = DX.CAT_ORDER.filter((k) => DX.CATS[k].fake);
    const pc = { fakes: fk.reduce((n, k) => n + c[k].certain, 0), reach: fk.reduce((n, k) => n + c[k].certain + c[k].likely, 0) + c.ghost.info };
    for (const e of W.fside.querySelectorAll('[data-fpc]')) e.textContent = fans ? S.fmtInt(pc[e.dataset.fpc]) : '';
    const deadHint = W.fside.querySelector('.cat[data-c="ghost"] small');
    if (deadHint) deadHint.textContent = fans && !fans.activity ? 'No last-post dates from X: judged on years of activity and on your checks' : DX.CATS.ghost.hint;
  }
  const FAN_EMPTY = {
    flagged: () => `<div class="empty">${S.mascot('happy')}<h3>No fake followers here</h3><p>Nothing left in these categories. Turn on more categories, or switch to “+ Likely”.</p></div>`,
    kept: () => `<div class="empty">${S.mascot('idle')}<h3>No kept followers</h3><p>Tap the shield on a follower to keep them: Snip never flags them again.</p></div>`,
    removed: () => `<div class="empty">${S.mascot('sleep')}<h3>Nothing removed yet</h3><p>The followers you remove show up here.</p></div>`,
  };
  function renderFanEmpty() {
    const n = me.followers || expected('followers');
    W.list.innerHTML = ui.ferror
      ? `<div class="empty err">${S.mascot('error')}<h3>Couldn’t read your followers</h3><p>${S.esc(ui.ferror)}</p>${ui.fdiag?.length ? `<small>${ui.fdiag.map(S.esc).join('<br>')}</small>` : ''}<button class="btn red big" data-empty="fanscan">${S.icon('refresh', 16)} Try again</button></div>`
      : `<div class="empty">${S.mascot('idle')}<h3>Find your fake followers</h3><p>Snip reads every follower’s profile and flags spam, mass followers and bought accounts, with the proof for each one. You check, then remove them in one click.</p><button class="btn red big" data-empty="fanscan">${S.icon('search', 16)} Check my followers</button><small>${n ? `${S.fmtInt(n)} followers` : ''}</small></div>`;
  }
  const CAT_CLS = { spam: 'c-spam', bot: 'c-bot', bought: 'c-bought', ghost: 'c-ghost' };
  function fanRow(u) {
    const t = ui.ftab;
    const v = t === 'removed' ? null : verdicts()?.verdicts.get(u.id);
    const cat = t === 'removed' ? u.cat : v?.cat;
    const name = S.esc(u.name || u.handle || 'Unknown');
    const handle = u.handle ? `@${S.esc(u.handle)}` : '';
    const link = u.handle ? `https://x.com/${encodeURIComponent(u.handle)}` : '#';
    const chips = [
      cat ? `<span class="chip ${CAT_CLS[cat]}">${S.esc(DX.CATS[cat].label)}</span>` : '',
      v && LEVEL[v.level] ? `<span class="lvl ${v.level}">${LEVEL[v.level]}</span>` : '',
      u.locked ? `<span class="chip dn">${S.icon('lock', 11)} Private</span>` : '',
    ].join('');
    const meta = [
      u.followers != null ? `<b>${S.fmtNum(u.followers)}</b> follower${u.followers === 1 ? '' : 's'}` : '',
      u.following != null ? `follows <b>${S.fmtNum(u.following)}</b>` : '',
      u.tweets != null ? `${S.fmtNum(u.tweets)} post${u.tweets === 1 ? '' : 's'}` : '',
      u.created ? `joined ${new Date(u.created).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : '',
    ].filter(Boolean).join(' · ');
    const why = v ? `<div class="why">${v.why.map((w) => `<span>${S.esc(w)}</span>`).join('')}</div>` : '';
    let right = '';
    let check = '';
    if (t === 'flagged') {
      if (u.removed) right = '<span class="when">Removed</span>';
      else {
        check = `<label class="ck"><input type="checkbox" ${ui.fsel.has(u.id) ? 'checked' : ''}><i></i></label>`;
        right = `<button class="shield" data-act="keep" title="Keep: never flag this follower">${S.icon('shield', 17)}</button><button class="pill unf" data-act="remove">Remove</button>`;
      }
    } else if (t === 'kept') right = `<button class="pill soft" data-act="keep">${S.icon('shield', 14)} Stop keeping</button>`;
    else right = `<span class="when">${S.fmtAgo(u.at)}</span>${u.blocked ? '<button class="pill unf" data-act="unblock">Unblock</button>' : ''}`;
    const sel = t === 'flagged' && ui.fsel.has(u.id) ? ' sel' : '';
    return `<div class="row${check ? '' : ' nock'}${sel}${u.removed && t === 'flagged' ? ' done' : ''}" data-id="${S.esc(u.id)}">${check}
${u.avatar ? `<img class="av" src="${S.esc(u.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="av ph">${S.icon('userX', 20)}</div>`}
<div class="who"><div class="l1"><a class="nm" href="${link}" target="_blank" rel="noopener">${name}</a>${u.verified ? S.VERIFIED : ''}<span class="hdl">${handle}</span>${chips}</div>
<div class="l2">${meta}</div>${u.bio ? `<div class="bio">${S.esc(u.bio.replace(/\s+/g, ' '))}</div>` : ''}${why}</div>
<div class="acts">${right}</div></div>`;
  }
  function renderFanBar() {
    if (!fans || ui.scanning) {
      W.bar.innerHTML = `<div class="info">${ui.scanning ? 'Reading your followers…' : ''}</div>`;
      return;
    }
    if (ui.ftab !== 'flagged') {
      W.bar.innerHTML = `<div class="info">${ui.ftab === 'kept' ? 'Kept followers are never flagged.' : 'Removed followers stop following you. X doesn’t tell them.'}</div>`;
      return;
    }
    const n = ui.list.filter((u) => ui.fsel.has(u.id) && !u.removed).length;
    const p = S.PACES[settings.pace] || S.PACES.normal;
    W.bar.innerHTML = `<div class="info">${n ? `<b>${S.fmtInt(n)}</b> selected · about ${S.fmtDuration(n * ((p.min + p.max) / 2 + 1))}` : 'Tick followers, or use the box at the top to select them all.'}</div>
      <div class="seg" title="Time between two removals">${Object.entries(S.PACES).map(([k, v]) => `<button data-bar="pace" data-v="${k}" class="${settings.pace === k ? 'on' : ''}" title="${v.hint}">${v.label}</button>`).join('')}</div>
      <button class="btn red" data-bar="go" ${n ? '' : 'disabled'}>${S.icon('userMinus', 15)} Remove ${n ? S.fmtInt(n) : ''}</button>`;
  }
  function askRemove() {
    const ids = ui.list.filter((u) => ui.fsel.has(u.id) && !u.removed).map((u) => u.id);
    if (!ids.length) return;
    const p = S.PACES[settings.pace] || S.PACES.normal;
    const J = verdicts();
    const per = {};
    let likely = 0;
    for (const id of ids) {
      const v = J.verdicts.get(id);
      per[v.cat] = (per[v.cat] || 0) + 1;
      if (v.level !== 'certain') likely++;
    }
    const parts = DX.CAT_ORDER.filter((c) => per[c]).map((c) => `<b>${S.fmtInt(per[c])}</b> ${S.esc(DX.CATS[c].label.toLowerCase())}`).join(', ');
    W.modal.innerHTML = `<div class="box">${S.mascot('thinking')}<h3>Remove ${S.fmtInt(ids.length)} follower${ids.length > 1 ? 's' : ''}?</h3>
      <p>${parts}.${likely ? ` <b>${S.fmtInt(likely)}</b> of them are only “likely”.` : ''}</p>
      <p>They stop following you and X doesn’t tell them. There’s no undo: they’d have to follow you again. At ${p.label} pace this takes about <b>${S.fmtDuration(ids.length * ((p.min + p.max) / 2 + 1))}</b>. Keep this X tab open, you can pause or stop anytime.</p>
      <div class="row2"><button class="btn ghost" data-m="no">Cancel</button><button class="btn red" data-m="yes">${S.icon('userMinus', 15)} Remove ${S.fmtInt(ids.length)}</button></div></div>`;
    W.modal.hidden = false;
    W.modal.onclick = (e) => {
      const b = e.target.closest('[data-m]');
      if (e.target === W.modal || b?.dataset.m === 'no') closeModal();
      else if (b?.dataset.m === 'yes') {
        closeModal();
        runQueue(ids, REMOVE);
      }
    };
    W.modal.querySelector('[data-m="yes"]').focus();
  }
  function exportFans() {
    const J = verdicts();
    const rows = ui.list;
    const csv = S.toCSV(rows, [
      ['name', (u) => u.name], ['handle', (u) => u.handle && `@${u.handle}`], ['id', (u) => u.id], ['followers', (u) => u.followers], ['following', (u) => u.following], ['posts', (u) => u.tweets],
      ['joined', (u) => (u.created ? new Date(u.created).toISOString().slice(0, 10) : '')],
      ['category', (u) => { const c = J?.verdicts.get(u.id)?.cat || u.cat; return c ? DX.CATS[c].label : ''; }],
      ['confidence', (u) => J?.verdicts.get(u.id)?.level || ''], ['why', (u) => (J?.verdicts.get(u.id)?.why || []).join(' · ')],
      ['bio', (u) => u.bio], ['url', (u) => (u.handle ? `https://x.com/${u.handle}` : '')],
    ]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `snip-${owner}-followers-${ui.ftab}-${S.dayKey()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function syncFanSide() {
    const f = settings.fans;
    for (const el of W.fside.querySelectorAll('[data-fc]')) el.checked = !!f.cats[el.dataset.fc];
    for (const el of W.fside.querySelectorAll('[data-ff]')) {
      const v = f[el.dataset.ff];
      if (el.dataset.ff === 'deadDays') {
        el.value = Math.max(0, DEAD_STEPS.indexOf(v || 365));
        el.style.setProperty('--p', `${(Number(el.value) / 3) * 100}%`);
        W.fside.querySelector('[data-fout="deadDays"]').textContent = DEAD_LABEL[v || 365];
      } else if (el.type === 'checkbox') el.checked = !!v;
      else el.value = (v || []).join(', ');
    }
  }

  // ---------- confirm & bulk
  function closeModal() {
    W.modal.hidden = true;
    W.modal.innerHTML = '';
  }
  function askBulk() {
    const ids = ui.list.filter((u) => ui.sel.has(u.id) && !u.unfollowed).map((u) => u.id);
    if (!ids.length) return;
    const p = S.PACES[settings.pace] || S.PACES.normal;
    const mutual = ids.filter((id) => byId.get(id)?.followsYou).length;
    W.modal.innerHTML = `<div class="box">${S.mascot('thinking')}<h3>Unfollow ${S.fmtInt(ids.length)} account${ids.length > 1 ? 's' : ''}?</h3>
      <p>At ${p.label} pace this takes about <b>${S.fmtDuration(ids.length * ((p.min + p.max) / 2 + 1))}</b>. Keep this X tab open. You can pause or stop anytime, and follow anyone again from History.</p>
      ${mutual ? `<p><b>${S.fmtInt(mutual)}</b> of them follow you.</p>` : ''}
      <div class="row2"><button class="btn ghost" data-m="no">Cancel</button><button class="btn red" data-m="yes">${S.icon('scissors', 15)} Unfollow ${S.fmtInt(ids.length)}</button></div></div>`;
    W.modal.hidden = false;
    W.modal.onclick = (e) => {
      const b = e.target.closest('[data-m]');
      if (e.target === W.modal || b?.dataset.m === 'no') closeModal();
      else if (b?.dataset.m === 'yes') {
        closeModal();
        runQueue(ids);
      }
    };
    W.modal.querySelector('[data-m="yes"]').focus();
  }

  function exportCSV() {
    const rows = ui.list;
    const csv = S.toCSV(rows, [
      ['name', (u) => u.name], ['handle', (u) => u.handle && `@${u.handle}`], ['id', (u) => u.id], ['followers', (u) => u.followers], ['following', (u) => u.following],
      ['follows_you', (u) => (u.followsYou == null ? '' : u.followsYou ? 'yes' : 'no')], ['last_post', (u) => (u.lastTweet ? new Date(u.lastTweet).toISOString().slice(0, 10) : u.lastTweet === 0 ? 'never' : '')],
      ['verified', (u) => (u.verified ? 'yes' : 'no')], ['bio', (u) => u.bio], ['url', (u) => (u.handle ? `https://x.com/${u.handle}` : '')],
      ...(ui.tab === 'history' || ui.tab === 'unfollowers' ? [['date', (u) => new Date(u.at).toISOString()]] : []),
    ]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `snip-${owner}-${ui.tab}-${S.dayKey()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ------------------------------------------------------------------ button on your profile
  let btnHost = null;
  function placeProfileButton() {
    if (!me) return;
    const onMine = location.pathname.toLowerCase() === `/${owner}`;
    if (!onMine) {
      btnHost?.remove();
      btnHost = null;
      return;
    }
    if (btnHost?.isConnected) return;
    const link = $(`a[href="/${me.handle}/following" i], a[href="/${me.handle}/verified_followers" i]`);
    const row = link?.parentElement?.parentElement;
    if (!row) return;
    btnHost = document.createElement('snip-button');
    // measure the word "Followers" itself (the link can be bigger than its text), then stay a notch under it
    const words = [...link.querySelectorAll('span')].filter((x) => !x.children.length && x.textContent.trim());
    const cs = getComputedStyle(words[words.length - 1] || link);
    const fs = Math.max(11, (parseFloat(cs.fontSize) || 14) - 1);
    btnHost.style.cssText = `all:initial;display:inline-flex;align-items:center;margin-left:${Math.round(fs * 1.3)}px;vertical-align:middle;--fs:${fs}px;--ff:${cs.fontFamily};`;
    const sr = btnHost.attachShadow({ mode: 'open' });
    sr.innerHTML = `<style>${S.MASCOT_CSS}
button{all:initial;cursor:pointer;display:inline-flex;align-items:center;gap:calc(var(--fs) * .2);height:calc(var(--fs) * 1.5);padding:0 calc(var(--fs) * .55) 0 calc(var(--fs) * .25);border-radius:999px;font-family:var(--ff);font-size:var(--fs);font-weight:500;line-height:1;letter-spacing:0;color:#fff;background:#F4212E;background:linear-gradient(180deg,#FF4757,#E8243A);transition:filter .15s,transform .1s}
button:hover{filter:brightness(1.06)}button:active{transform:scale(.97)}
.snip-crab{width:calc(var(--fs) * 1.15);height:calc(var(--fs) * 1.15)}</style><button title="Open Snip: see who doesn’t follow you back">${S.mascot('idle')}<span>Clean with Snip</span></button>`;
    sr.querySelector('button').addEventListener('click', () => openApp(true));
    row.appendChild(btnHost);
  }

  // ------------------------------------------------------------------ boot
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type === 'snip:open') {
      openApp(true);
      reply({ ok: !!me, me });
    } else if (msg?.type === 'snip:ping') reply({ ok: true, me });
    return false;
  });

  async function boot() {
    let found = null;
    for (let i = 0; i < 120 && !(found = detectMe()); i++) await wait(500);
    if (!found) return; // logged out
    await setMe(found);
    mount();
    setInterval(async () => {
      const f = detectMe();
      if (f && f.handle.toLowerCase() !== owner) await setMe(f); // switched account
      placeProfileButton();
      if (ui.open && W) W.last.textContent = lastLabel();
    }, 1000);
    placeProfileButton();
    const got = await store.get(['snip:open']);
    if (got['snip:open'] && Date.now() - got['snip:open'] < 60000) {
      await store.set({ 'snip:open': 0 });
      openApp(true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
