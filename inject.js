/* Snip — runs in X's own page (MAIN world), and in Snip's hidden frame.
   - Notes the session headers X's web app sends with its API calls (kept in this tab only, never stored).
   - Makes the few calls Snip needs (allow-list), on x.com only.
   - Reads the accounts X loads in your Following list, your own counts, and the follows / unfollows
     you do on X, so Snip stays up to date without rescanning.
   - In the hidden frame (?snip_frame=1), scrolls the Following list by itself until the end. */
(() => {
  if (window.__snipInjected) return;
  window.__snipInjected = true;

  const FRAME = window.top !== window && /[?&]snip_frame=1/.test(location.search);
  const post = (msg) => {
    try { (FRAME ? window.top : window).postMessage(msg, location.origin); } catch (_) { /* ignore */ }
  };
  let selfHandle = FRAME ? (location.pathname.split('/')[1] || '').toLowerCase() : '';

  // ---- session headers + GraphQL operation ids / feature flags seen in X's own calls
  const H = {};
  const KEEP = ['authorization', 'x-csrf-token', 'x-twitter-active-user', 'x-twitter-auth-type', 'x-twitter-client-language'];
  const take = (k, v) => {
    k = String(k).toLowerCase();
    if (v && KEEP.includes(k)) H[k] = String(v);
  };
  const readHeaders = (hs) => {
    if (!hs) return;
    if (typeof Headers !== 'undefined' && hs instanceof Headers) hs.forEach((v, k) => take(k, v));
    else if (Array.isArray(hs)) hs.forEach(([k, v]) => take(k, v));
    else for (const k of Object.keys(hs)) take(k, hs[k]);
  };
  const OPS = {}; // operationName → queryId
  const OPFEAT = {}; // operationName → features object X sent
  const FEAT = {}; // every feature flag value X sent
  function noteGraphql(url) {
    const m = url.match(/\/graphql\/([\w-]+)\/(\w+)/);
    if (!m) return;
    OPS[m[2]] = m[1];
    if (FRAME) setTimeout(() => post({ __snip: 'ops', ops: { [m[2]]: m[1] }, feat: { [m[2]]: OPFEAT[m[2]] || null } }), 0);
    try {
      const f = new URL(url, location.origin).searchParams.get('features');
      if (f) {
        const o = JSON.parse(f);
        OPFEAT[m[2]] = o;
        Object.assign(FEAT, o);
      }
    } catch (_) { /* ignore */ }
  }

  // ---- reading X's responses
  const num = (...v) => {
    for (const x of v) if (typeof x === 'number' && Number.isFinite(x)) return x;
    return null;
  };
  // A field by name, wherever X keeps it this week (it moves them between releases). Stays inside the user:
  // never descends into their pinned post or the people they're affiliated with.
  const SKIP = new Set(['pinned_tweet', 'tweet_results', 'affiliates_highlighted_label', 'highlighted_label', 'professional', 'legacy_extended_profile', 'entities']);
  function dig(n, names, kind = 'number', depth = 0) {
    if (!n || typeof n !== 'object' || depth > 3) return null;
    for (const k of names) {
      const v = n[k];
      if (kind === 'number' && typeof v === 'number' && Number.isFinite(v)) return v;
      if (kind === 'number' && typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
      if (kind === 'string' && typeof v === 'string' && v) return v;
      if (kind === 'bool' && typeof v === 'boolean') return v;
    }
    for (const [k, v] of Object.entries(n)) {
      if (SKIP.has(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      const r = dig(v, names, kind, depth + 1);
      if (r != null) return r;
    }
    return null;
  }
  function pick(n) {
    const L = n.legacy || {}, c = n.core || {}, rp = n.relationship_perspectives || {}, rc = n.relationship_counts || {};
    const avatar = n.avatar?.image_url || L.profile_image_url_https || dig(n, ['image_url', 'profile_image_url_https'], 'string') || '';
    const bannerUrl = L.profile_banner_url || n.banner?.image_url || dig(n, ['profile_banner_url', 'banner_url'], 'string');
    return {
      id: n.rest_id,
      handle: c.screen_name || L.screen_name || dig(n, ['screen_name'], 'string') || '',
      name: c.name || L.name || '',
      avatar,
      bio: n.profile_bio?.description ?? L.description ?? dig(n, ['description'], 'string') ?? '',
      followers: num(L.followers_count, rc.followers, n.followers_count) ?? dig(n, ['followers_count', 'normal_followers_count']),
      following: num(L.friends_count, rc.following, n.friends_count, n.following_count) ?? dig(n, ['friends_count', 'following_count']),
      tweets: num(L.statuses_count, n.tweet_counts?.tweets, n.statuses_count) ?? dig(n, ['statuses_count', 'tweets_count', 'tweet_count']),
      created: Date.parse(c.created_at || L.created_at || dig(n, ['created_at'], 'string') || '') || 0,
      verified: !!(n.is_blue_verified || L.verified || n.verification?.verified),
      locked: !!(n.privacy?.protected ?? L.protected),
      defaultAvatar: !!(L.default_profile_image ?? dig(n, ['default_profile_image'], 'bool') ?? /default_profile/.test(avatar)),
      followsYou: rp.followed_by ?? L.followed_by ?? null,
      youFollow: rp.following ?? L.following ?? null,
      likes: num(L.favourites_count, n.favourites_count) ?? dig(n, ['favourites_count', 'likes_count']),
      listed: num(L.listed_count, n.listed_count) ?? dig(n, ['listed_count']),
      banner: bannerUrl ? true : n.legacy || n.core ? false : null,
      url: L.entities?.url?.urls?.[0]?.display_url || L.url || '',
      location: n.location?.location ?? L.location ?? '',
      verifiedType: n.verification?.verified_type || L.verified_type || '',
      lastTweet: null,
    };
  }
  function parseList(json) {
    const users = [];
    let bottom = '';
    (function walk(n, d) {
      if (!n || typeof n !== 'object' || d > 45) return;
      if (Array.isArray(n)) {
        for (const x of n) walk(x, d + 1);
        return;
      }
      if (n.__typename === 'User' && n.rest_id && (n.legacy || n.core)) {
        users.push(pick(n));
        return;
      }
      if (n.cursorType === 'Bottom' && n.value) bottom = n.value;
      for (const k of Object.keys(n)) walk(n[k], d + 1);
    })(json, 0);
    return { users, bottom };
  }
  const ownerOf = (url) => {
    try { return String(JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}').userId || ''); } catch (_) { return ''; }
  };

  const profiles = new Map(); // profiles X loaded, by handle (yours tells Snip your exact counts)
  const postSelf = () => {
    const me = selfHandle && profiles.get(selfHandle);
    if (me) post({ __snip: 'self', id: me.id, handle: me.handle, name: me.name, avatar: me.avatar, followers: me.followers, following: me.following });
  };
  const buf = [];
  let frameSeen = 0;
  let frameLast = 0;
  function onGraphql(url, json) {
    const op = (url.match(/\/graphql\/[\w-]+\/(\w+)/) || [])[1];
    if (op === 'Following' || op === 'Followers') {
      const { users, bottom } = parseList(json);
      const owner = ownerOf(url);
      for (const u of users) u.owner = owner;
      if (users.length) {
        buf.push(...users);
        if (buf.length > 20000) buf.splice(0, buf.length - 20000);
        frameSeen += users.length;
        frameLast = Date.now();
      }
      post({ __snip: 'users', op, users, owner, bottom, end: !bottom || !users.length, frame: FRAME });
    }
    if (/UserBy|Viewer/.test(op || '')) {
      for (const u of parseList(json).users) profiles.set(u.handle.toLowerCase(), u);
      postSelf();
    }
  }
  // Follows / unfollows you do yourself on X (Snip's own calls don't go through these hooks).
  function onRelationship(url, body, json) {
    const action = /friendships\/create/.test(url) ? 'follow' : 'unfollow';
    let id = '';
    try { id = new URLSearchParams(typeof body === 'string' ? body : '').get('user_id') || ''; } catch (_) { /* ignore */ }
    id = id || json?.id_str || '';
    if (id) post({ __snip: 'rel', action, id, user: json && json.id_str ? json : null });
  }
  const isApi = (u) => /\/i\/api\//.test(u);
  const isGraphql = (u) => /\/i\/api\/graphql\//.test(u);
  const isRel = (u) => /\/i\/api\/1\.1\/friendships\/(create|destroy)\.json/.test(u);
  const wantBody = (u) => /\/graphql\/[\w-]+\/(Following|Followers|UserBy\w+|Viewer\w*)(\?|$)/.test(u);

  const ofetch = window.fetch;
  window.fetch = function (input, init) {
    const p = ofetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input?.url || String(input || '');
      if (isApi(url)) {
        readHeaders(init?.headers);
        if (typeof Request !== 'undefined' && input instanceof Request) readHeaders(input.headers);
      }
      if (isGraphql(url)) {
        noteGraphql(url);
        if (FRAME) p.then((r) => r.status === 429 && post({ __snip: 'frame-rate', reset: Number(r.headers.get('x-rate-limit-reset')) || 0 })).catch(() => {});
      }
      if (wantBody(url)) p.then((r) => r.clone().json()).then((j) => onGraphql(url, j)).catch(() => {});
      if (isRel(url)) p.then((r) => (r.ok ? r.clone().json() : null)).then((j) => j && onRelationship(url, init?.body, j)).catch(() => {});
    } catch (_) { /* never break X */ }
    return p;
  };
  const XO = XMLHttpRequest.prototype.open;
  const XH = XMLHttpRequest.prototype.setRequestHeader;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) {
    this.__snipUrl = String(url || '');
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    try { if (isApi(this.__snipUrl || '')) take(k, v); } catch (_) { /* ignore */ }
    return XH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__snipUrl || '';
    if (isGraphql(url)) noteGraphql(url);
    if (FRAME && isGraphql(url)) this.addEventListener('load', () => { if (this.status === 429) post({ __snip: 'frame-rate', reset: Number(this.getResponseHeader('x-rate-limit-reset')) || 0 }); });
    if (wantBody(url) || isRel(url)) {
      this.addEventListener('load', () => {
        try {
          const j = typeof this.response === 'object' && this.response ? this.response : JSON.parse(this.responseText);
          if (isRel(url)) { if (this.status < 300) onRelationship(url, body, j); } else onGraphql(url, j);
        } catch (_) { /* ignore */ }
      });
    }
    return XS.apply(this, arguments);
  };

  // ---- hidden frame: scroll the Following list to the end, then say so
  if (FRAME) {
    let idle = 0;
    let lastCount = 0;
    const timer = setInterval(() => {
      if (!frameSeen) return; // wait for the first page
      const el = document.scrollingElement || document.documentElement;
      el.scrollTop = el.scrollHeight;
      window.dispatchEvent(new Event('scroll'));
      if (frameSeen === lastCount && Date.now() - frameLast > 1500) idle++;
      else idle = 0;
      lastCount = frameSeen;
      post({ __snip: 'frame-progress', count: frameSeen });
      if (idle >= 12) {
        clearInterval(timer);
        post({ __snip: 'frame-done', count: frameSeen });
      }
    }, 500);
  }

  // ---- calls for Snip's content script
  // read-only GraphQL operations Snip may call, and what they take: a user id or a post id
  const GQL_OPS = { Following: 'user', Followers: 'user', UserTweets: 'user', Favoriters: 'tweet', Retweeters: 'tweet', UserByScreenName: 'name' };
  // posts in a timeline: id, author, counts (to know which of your posts people engaged with)
  function parseTweets(json) {
    const out = new Map();
    (function walk(n, d) {
      if (!n || typeof n !== 'object' || d > 50) return;
      if (Array.isArray(n)) {
        for (const x of n) walk(x, d + 1);
        return;
      }
      const L = n.legacy;
      if (n.rest_id && L && typeof L.full_text === 'string' && !out.has(n.rest_id)) {
        out.set(n.rest_id, { id: n.rest_id, author: L.user_id_str || '', rt: !!L.retweeted_status_result || /^RT @/.test(L.full_text), reply: !!L.in_reply_to_status_id_str, likes: L.favorite_count || 0, reposts: L.retweet_count || 0, at: Date.parse(L.created_at) || 0 });
      }
      for (const k of Object.keys(n)) if (k !== 'retweeted_status_result') walk(n[k], d + 1);
    })(json, 0);
    return [...out.values()];
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ALLOW = /^\/i\/api\/1\.1\/(friends\/ids|followers\/ids|users\/lookup|friendships\/(destroy|create|lookup)|blocks\/(create|destroy))\.json$/;
  async function session() {
    for (let i = 0; i < 80 && !H.authorization; i++) await sleep(100); // X sends its first calls within a second
    if (!H.authorization) return null;
    const ct0 = (document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/) || [])[1] || H['x-csrf-token'] || '';
    return {
      authorization: H.authorization,
      'x-csrf-token': ct0,
      'x-twitter-active-user': 'yes',
      'x-twitter-auth-type': H['x-twitter-auth-type'] || 'OAuth2Session',
      'x-twitter-client-language': H['x-twitter-client-language'] || 'en',
    };
  }
  async function send(url, init) {
    try {
      const r = await ofetch.call(window, url, init);
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch (_) { /* not json */ }
      return { status: r.status, json, reset: Number(r.headers.get('x-rate-limit-reset')) || 0 };
    } catch (err) {
      return { status: 0, error: String(err?.message || err) };
    }
  }
  // queryId + required feature flags of an operation, from X's calls or from its JS bundle
  const bundles = new Map();
  async function operation(name) {
    if (OPS[name]) return { qid: OPS[name], switches: null };
    const urls = new Set();
    for (const s of document.scripts) if (/client-web/.test(s.src || '')) urls.add(s.src);
    for (const e of performance.getEntriesByType('resource')) if (/abs\.twimg\.com\/responsive-web\/client-web.*\.js/.test(e.name)) urls.add(e.name);
    const re = new RegExp(`queryId:"([\\w-]+)",operationName:"${name}",operationType:"\\w+",metadata:\\{featureSwitches:\\[([^\\]]*)\\]`);
    for (const u of [...urls].sort((a, b) => /\/main\./.test(b) - /\/main\./.test(a))) {
      let text = bundles.get(u);
      if (text == null) {
        try { text = await (await ofetch.call(window, u)).text(); } catch (_) { text = ''; }
        bundles.set(u, text);
      }
      const m = text.match(re);
      if (m) {
        OPS[name] = m[1];
        return { qid: m[1], switches: m[2].split(',').map((s) => s.replace(/["\s]/g, '')).filter(Boolean) };
      }
    }
    return null;
  }

  if (!FRAME) {
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.__snip !== 'ops' || e.origin !== location.origin || e.source === window || e.source?.parent !== window) return;
      for (const [name, qid] of Object.entries(d.ops || {})) {
        if (!GQL_OPS[name] || !/^[\w-]{6,64}$/.test(String(qid))) continue;
        OPS[name] = String(qid);
        const f = d.feat?.[name];
        if (!f || typeof f !== 'object') continue;
        const clean = {};
        for (const [k, v] of Object.entries(f)) if (typeof v === 'boolean' && /^\w{1,80}$/.test(k)) clean[k] = v;
        OPFEAT[name] = clean;
        Object.assign(FEAT, clean);
      }
    });
  }
  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || FRAME) return;
    const d = e.data;
    if (d.__snip === 'whoami') {
      selfHandle = String(d.handle || '').toLowerCase();
      postSelf();
      return;
    }
    if (d.__snip === 'hello') {
      if (buf.length) post({ __snip: 'users', users: buf.slice(), replay: true });
      return;
    }
    if (d.__snip !== 'req' && d.__snip !== 'gql' && d.__snip !== 'mut') return;
    const reply = (o) => window.postMessage({ __snip: 'res', id: d.id, ...o }, location.origin);
    const headers = await session();
    if (!headers) return reply({ status: 0, error: 'no-session' });

    if (d.__snip === 'mut') { // "Remove this follower", the call X's own menu makes
      if (d.op !== 'RemoveFollower' || !/^\d{1,25}$/.test(String(d.userId || ''))) return reply({ status: 0, error: 'blocked' });
      const op = await operation('RemoveFollower');
      if (!op) return reply({ status: 0, error: 'no-operation' });
      const r = await send(`/i/api/graphql/${op.qid}/RemoveFollower`, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ variables: { target_user_id: String(d.userId) }, queryId: op.qid }),
      });
      return reply(r.status === 200 && r.json?.errors?.length ? { status: 400, json: r.json, error: r.json.errors[0].message || 'refused' } : r);
    }

    if (d.__snip === 'gql') { // one page of a list from X's own data feed (read-only operations only)
      const kind = GQL_OPS[d.op];
      const target = String(kind === 'tweet' ? d.tweetId : kind === 'name' ? d.screenName : d.userId || '');
      if (!kind || !(kind === 'name' ? /^\w{1,15}$/ : /^\d{1,25}$/).test(target)) return reply({ status: 0, error: 'blocked' });
      const op = await operation(d.op);
      if (!op) return reply({ status: 0, error: 'no-operation' });
      const features = op.switches ? Object.fromEntries(op.switches.map((k) => [k, FEAT[k] ?? false])) : OPFEAT[d.op] || OPFEAT.Following || FEAT;
      const base = { count: Math.min(100, Number(d.count) || 50), includePromotedContent: false, ...(d.cursor ? { cursor: String(d.cursor) } : {}) };
      const variables = kind === 'name' ? { screen_name: target, withSafetyModeUserFields: true }
        : kind === 'tweet' ? { tweetId: target, ...base }
        : d.op === 'UserTweets' ? { userId: target, ...base, withQuickPromoteEligibilityTweetFields: false, withVoice: true }
        : { userId: target, ...base };
      const url = `/i/api/graphql/${op.qid}/${d.op}?${new URLSearchParams({ variables: JSON.stringify(variables), features: JSON.stringify(features) })}`;
      const r = await send(url, { headers: { ...headers, 'content-type': 'application/json' }, credentials: 'include' });
      if (r.status === 200 && r.json) {
        const { users, bottom } = parseList(r.json);
        const errs = r.json.errors || [];
        if (!users.length && !bottom && errs.length && !r.json.data) {
          const rate = errs.some((x) => x.code === 88 || /rate.?limit/i.test(x.message || ''));
          return reply({ status: rate ? 429 : 400, reset: r.reset, error: errs[0].message || 'refused' });
        }
        return reply({ status: 200, users, bottom, ...(d.op === 'UserTweets' ? { tweets: parseTweets(r.json) } : {}) });
      }
      return reply({ status: r.status, reset: r.reset, error: r.json?.errors?.[0]?.message || r.error || '' });
    }

    if (!ALLOW.test(d.path || '')) return reply({ status: 0, error: 'blocked' });
    const init = { method: d.method || 'GET', headers, credentials: 'include' };
    if (d.body) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      init.body = new URLSearchParams(d.body).toString();
    }
    reply(await send(d.path + (d.query ? `?${new URLSearchParams(d.query)}` : ''), init));
  });
})();
