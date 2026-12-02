/* Snip — shared code (popup, background, X page): data model, filters, formatting, mascot, icons. */
(function (root) {
  'use strict';

  const VERSION = '1.5.0';
  const DAY = 86400000;

  // Delay between two unfollows, in seconds.
  const PACES = {
    safe: { label: 'Safe', min: 20, max: 40, hint: '≈ 2 per minute' },
    normal: { label: 'Normal', min: 8, max: 15, hint: '≈ 5 per minute' },
    fast: { label: 'Fast', min: 3, max: 6, hint: '≈ 13 per minute' },
  };

  const FILTERS = {
    keepFollowers: true, // never list people who follow you
    keepVerified: false,
    graceDays: 3, // accounts you followed less than N days ago get time to follow back
    inactiveDays: 0, // 0 = off
    followersMin: 0,
    followersMax: 0, // 0 = no max
    followingMin: 0,
    followingMax: 0,
    ratioMin: 0, // following / followers
    egg: false, // no profile photo or empty bio
    gone: false, // only suspended or deleted accounts
    mustMention: [], // name or bio must contain one of these
    keepMentioning: [], // never list accounts whose name or bio contains one of these
  };

  const PRESETS = [
    { id: 'notBack', label: 'Don’t follow back', hint: 'You follow them, they don’t follow you', filters: {} },
    { id: 'ghosts', label: 'Ghosts', hint: 'No post in 90+ days', filters: { keepFollowers: false, inactiveDays: 90 } },
    { id: 'eggs', label: 'Eggs', hint: 'No photo or no bio', filters: { egg: true } },
    { id: 'f4f', label: 'Follow-for-follow', hint: 'Follow 2× more people than follow them', filters: { ratioMin: 2, followingMin: 500 } },
    { id: 'big', label: 'Big accounts', hint: '100K+ followers who don’t follow back', filters: { followersMin: 100000 } },
    { id: 'gone', label: 'Deleted', hint: 'Suspended or deleted accounts', filters: { keepFollowers: false, gone: true } },
    { id: 'all', label: 'Everyone', hint: 'Your whole following list', filters: { keepFollowers: false, graceDays: 0 } },
  ];

  // Inactivity slider stops: 24h, 48h, 72h, 1 week … 1 year
  const ACTIVITY_STEPS = [0, 1, 2, 3, 7, 14, 30, 60, 90, 180, 365];
  const SPAN = { 1: '24 hours', 2: '48 hours', 3: '72 hours', 7: '1 week', 14: '2 weeks', 30: '1 month', 60: '2 months', 90: '3 months', 180: '6 months', 365: '1 year' };
  const spanLabel = (d) => SPAN[d] || `${d} days`;
  const stepOf = (d) => ACTIVITY_STEPS.reduce((best, v, i) => (Math.abs(v - d) < Math.abs(ACTIVITY_STEPS[best] - d) ? i : best), 0);

  const SORTS = [
    ['recent', 'Followed recently'],
    ['oldest', 'Followed long ago'],
    ['inactive', 'Least active first'],
    ['followers', 'Most followers'],
    ['fewest', 'Fewest followers'],
    ['ratio', 'Follow-for-follow first'],
  ];

  // fans = the fake follower check: categories shown, how sure ('certain' or 'likely'), who to always keep
  const DEFAULTS = { preset: 'notBack', filters: { ...FILTERS }, sort: 'recent', pace: 'normal', fans: { cats: { spam: true, bot: true, bought: true, auto: true, ghost: false }, level: 'certain', deadDays: 365, keepVerified: false, keepMentioning: [] } };

  // ---------- small utils
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function merge(base, over) {
    const out = Array.isArray(base) ? base.slice() : { ...base };
    if (!isObj(over)) return out;
    for (const k of Object.keys(over)) out[k] = isObj(base?.[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k];
    return out;
  }
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parseList = (t) => String(t || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function fmtNum(n) {
    if (n == null || Number.isNaN(n)) return '–';
    const a = Math.abs(n);
    if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace('.0', '')}M`;
    if (a >= 1e4) return `${Math.round(n / 1e3)}K`;
    if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace('.0', '')}K`;
    return String(n);
  }
  const fmtInt = (n) => Number(n || 0).toLocaleString('en-US');
  function fmtAgo(ms, now = Date.now()) {
    const s = Math.max(0, (now - ms) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    const d = Math.round(s / 86400);
    if (d < 60) return `${d}d ago`;
    if (d < 730) return `${Math.round(d / 30)}mo ago`;
    return `${Math.round(d / 365)}y ago`;
  }
  function fmtDuration(sec) {
    if (sec < 90) return `${Math.max(1, Math.round(sec))}s`;
    const m = Math.round(sec / 60);
    if (m < 90) return `${m} min`;
    const h = Math.floor(m / 60);
    return `${h}h${String(m % 60).padStart(2, '0')}`;
  }
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function findKeyword(text, list) {
    if (!list || !list.length) return null;
    const hay = String(text || '');
    for (const raw of list) {
      const k = String(raw).trim();
      if (k && new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRe(k)}(?=$|[^\\p{L}\\p{N}_])`, 'iu').test(hay)) return k;
    }
    return null;
  }

  // ---------- users
  // From X's v1.1 user object (users/lookup).
  function fromV1(u) {
    return {
      id: u.id_str || String(u.id),
      handle: u.screen_name || '',
      name: u.name || u.screen_name || '',
      avatar: u.profile_image_url_https || '',
      bio: u.description || '',
      followers: u.followers_count ?? 0,
      following: u.friends_count ?? 0,
      tweets: u.statuses_count ?? 0,
      created: Date.parse(u.created_at) || 0,
      verified: !!(u.verified || u.ext_is_blue_verified || u.is_blue_verified),
      locked: !!u.protected,
      defaultAvatar: !!u.default_profile_image,
      likes: u.favourites_count ?? null,
      listed: u.listed_count ?? null,
      banner: !!u.profile_banner_url,
      url: u.entities?.url?.urls?.[0]?.display_url || u.url || '',
      location: u.location || '',
      youFollow: u.following ?? null,
      // ms of their last post, 0 = never posted, null = unknown
      lastTweet: u.status?.created_at ? Date.parse(u.status.created_at) || null : u.statuses_count === 0 ? 0 : null,
      followsYou: null,
    };
  }
  // Suspended or deleted: X no longer returns them, but you still follow them.
  const goneUser = (id) => ({ id, handle: '', name: 'Unavailable account', avatar: '', bio: 'Suspended or deleted', followers: 0, following: 0, tweets: 0, created: 0, verified: false, locked: false, defaultAvatar: true, lastTweet: null, followsYou: false, gone: true });

  const ratio = (u) => (u.following || 0) / Math.max(1, u.followers || 0);
  const isEgg = (u) => !!(u.defaultAvatar || !String(u.bio || '').trim());

  /** Does this account belong in the results? f = filters, opts = { activity, search } */
  function matches(u, f, opts = {}) {
    if (f.gone) return !!u.gone;
    if (f.keepFollowers && u.followsYou) return false;
    if (f.keepVerified && u.verified) return false;
    if (f.graceDays > 0 && u.followedAt && Date.now() - u.followedAt < f.graceDays * DAY) return false;
    if (f.inactiveDays > 0 && opts.activity === false) return false; // activity unknown: never guess
    if (f.inactiveDays > 0) {
      if (u.gone) return true;
      if (u.lastTweet == null) return false; // unknown: never guess
      if (u.lastTweet && Date.now() - u.lastTweet < f.inactiveDays * DAY) return false;
    }
    if (!u.gone) {
      if (f.followersMin > 0 && !(u.followers >= f.followersMin)) return false;
      if (f.followersMax > 0 && !(u.followers <= f.followersMax)) return false;
      if (f.followingMin > 0 && !(u.following >= f.followingMin)) return false;
      if (f.followingMax > 0 && !(u.following <= f.followingMax)) return false;
      if (f.ratioMin > 0 && (u.followers == null || u.following == null || ratio(u) < f.ratioMin)) return false;
      if (f.egg && !isEgg(u)) return false;
      const hay = `${u.name} ${u.bio}`;
      if (f.mustMention?.length && !findKeyword(hay, f.mustMention)) return false;
      if (f.keepMentioning?.length && findKeyword(hay, f.keepMentioning)) return false;
    }
    const q = String(opts.search || '').trim().toLowerCase().replace(/^@/, '');
    if (q && !`${u.handle} ${u.name} ${u.bio}`.toLowerCase().includes(q)) return false;
    return true;
  }

  function sortUsers(list, sort) {
    const by = {
      recent: (a, b) => a.rank - b.rank,
      oldest: (a, b) => b.rank - a.rank,
      inactive: (a, b) => (a.lastTweet ?? Infinity) - (b.lastTweet ?? Infinity),
      followers: (a, b) => (b.followers ?? -1) - (a.followers ?? -1),
      fewest: (a, b) => (a.followers ?? Infinity) - (b.followers ?? Infinity),
      ratio: (a, b) => ratio(b) - ratio(a),
    }[sort] || ((a, b) => a.rank - b.rank);
    return list.slice().sort(by);
  }

  function toCSV(rows, cols) {
    const cell = (v) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [cols.map((c) => cell(c[0])).join(','), ...rows.map((r) => cols.map((c) => cell(c[1](r))).join(','))].join('\n');
  }

  // ---------- mascot: Snip the crab
  let uid = 0;
  function mascot(mood = 'idle', cls = '') {
    const id = `sn${(++uid).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    // a pincer: two jaws around (18,46), open at the top
    const claw = `<path d="M33 73Q19 70 18 57" fill="none" stroke="url(#${id}a)" stroke-width="7" stroke-linecap="round"/>
<g class="sc-claw"><path class="sc-ja" d="M18 46L24.5 34.7A13 13 0 0 1 18 59Z" fill="url(#${id}b)"/><path class="sc-jb" d="M18 46L18 59A13 13 0 0 1 11.5 34.7Z" fill="url(#${id}b)"/></g>`;
    return `<svg class="snip-crab mood-${mood} ${cls}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs>
<linearGradient id="${id}b" x1=".2" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#FF7A7F"/><stop offset=".5" stop-color="#FF3347"/><stop offset="1" stop-color="#D4183A"/></linearGradient>
<linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF5A64"/><stop offset="1" stop-color="#E0213F"/></linearGradient>
<radialGradient id="${id}g" cx="50%" cy="60%" r="50%"><stop offset="0" stop-color="#FF3347" stop-opacity=".28"/><stop offset="1" stop-color="#FF3347" stop-opacity="0"/></radialGradient>
</defs>
<ellipse class="sc-glow" cx="60" cy="74" rx="54" ry="40" fill="url(#${id}g)"/>
<g class="sc-bob">
<g fill="none" stroke="#D4183A" stroke-width="4.2" stroke-linecap="round"><path d="M35 88l-11 8"/><path d="M40 94l-8 11"/><path d="M85 88l11 8"/><path d="M80 94l8 11"/></g>
<g class="sc-arm sc-l">${claw}</g>
<g class="sc-fixed" transform="translate(120 0) scale(-1 1)"><g class="sc-arm sc-r">${claw}</g></g>
<path d="M49 58L46 42M71 58L74 42" stroke="#E0213F" stroke-width="5" stroke-linecap="round"/>
<ellipse class="sc-body" cx="60" cy="76" rx="35" ry="25" fill="url(#${id}b)"/>
<ellipse class="sc-fixed" cx="49" cy="65" rx="14" ry="5.5" fill="#fff" opacity=".3" transform="rotate(-12 49 65)"/>
<g class="sc-eyes"><circle cx="46" cy="36" r="10.5" fill="#fff" stroke="#E0213F" stroke-width="2.2"/><circle cx="74" cy="36" r="10.5" fill="#fff" stroke="#E0213F" stroke-width="2.2"/>
<g class="sc-gaze"><circle cx="47" cy="37" r="5.2" fill="#17111C"/><circle cx="75" cy="37" r="5.2" fill="#17111C"/><circle cx="48.8" cy="35" r="1.8" fill="#fff"/><circle cx="76.8" cy="35" r="1.8" fill="#fff"/></g></g>
<g class="sc-closed" fill="none" stroke="#17111C" stroke-width="2.8" stroke-linecap="round"><path d="M40 37q6 4 12 0"/><path d="M68 37q6 4 12 0"/></g>
<g class="sc-happy" fill="none" stroke="#17111C" stroke-width="2.8" stroke-linecap="round"><path d="M40 39q6-7 12 0"/><path d="M68 39q6-7 12 0"/></g>
<ellipse cx="44" cy="82" rx="5" ry="3" fill="#FFC2CC" opacity=".75"/><ellipse cx="76" cy="82" rx="5" ry="3" fill="#FFC2CC" opacity=".75"/>
<path class="sc-mouth" d="M55 80q5 5 10 0" fill="none" stroke="#6E0B1F" stroke-width="2.6" stroke-linecap="round"/>
</g>
<g class="sc-z" fill="#FF8A93" font-family="ui-rounded,system-ui,sans-serif" font-weight="800"><text x="92" y="30" font-size="13">z</text><text x="102" y="18" font-size="9">z</text></g>
</svg>`;
  }
  function setMood(svg, mood) {
    if (!svg) return;
    const cls = svg.getAttribute('class').replace(/\bmood-\w+/, `mood-${mood}`);
    if (cls !== svg.getAttribute('class')) svg.setAttribute('class', cls);
  }
  function react(svg) {
    if (!svg) return;
    svg.classList.remove('react');
    void svg.getBoundingClientRect();
    svg.classList.add('react');
    clearTimeout(svg._t);
    svg._t = setTimeout(() => svg.classList.remove('react'), 800);
  }
  function gaze(svg, p) {
    if (!svg) return;
    let gx = 0, gy = 0;
    if (p) {
      const r = svg.getBoundingClientRect();
      const dx = p.x - (r.left + r.width / 2), dy = p.y - (r.top + r.height * 0.3);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 140);
      gx = (dx / d) * 3.4 * k;
      gy = (dy / d) * 3 * k;
    }
    svg.style.setProperty('--gx', `${gx.toFixed(2)}px`);
    svg.style.setProperty('--gy', `${gy.toFixed(2)}px`);
  }
  const MASCOT_CSS = `
.snip-crab{overflow:visible}
.snip-crab *{transform-box:fill-box;transform-origin:center}
.snip-crab .sc-fixed{transform-box:view-box;transform-origin:0 0}
.snip-crab .sc-bob{animation:sc-bob 3.4s ease-in-out infinite}
.snip-crab .sc-eyes{animation:sc-blink 5s infinite}
.snip-crab .sc-gaze{transform:translate(var(--gx,0px),var(--gy,0px));transition:transform .3s cubic-bezier(.2,.8,.3,1)}
.snip-crab .sc-arm{transform-origin:100% 100%;animation:sc-wave 2.8s ease-in-out infinite}
.snip-crab .sc-r{animation-delay:-1.4s}
.snip-crab .sc-ja{transform-origin:0% 50%}
.snip-crab .sc-jb{transform-origin:100% 50%}
.snip-crab .sc-glow{animation:sc-glow 3.4s ease-in-out infinite}
.snip-crab .sc-closed,.snip-crab .sc-happy,.snip-crab .sc-z{display:none}
.snip-crab.mood-working .sc-ja{animation:sc-snip-a .32s ease-in-out infinite alternate}
.snip-crab.mood-working .sc-jb{animation:sc-snip-b .32s ease-in-out infinite alternate}
.snip-crab.mood-working .sc-r .sc-ja,.snip-crab.mood-working .sc-r .sc-jb{animation-delay:-.16s}
.snip-crab.mood-working .sc-arm{animation-duration:1.1s}
.snip-crab.mood-working .sc-bob{animation-duration:1.4s}
.snip-crab.mood-thinking .sc-gaze{transform:translate(2px,-3px)}
.snip-crab.mood-thinking .sc-arm{animation-duration:1.6s}
.snip-crab.mood-sleep .sc-eyes,.snip-crab.mood-happy .sc-eyes,.snip-crab.react .sc-eyes{display:none}
.snip-crab.mood-sleep .sc-closed,.snip-crab.mood-sleep .sc-z{display:inline}
.snip-crab.mood-sleep .sc-z text{animation:sc-zz 2.4s ease-in-out infinite}
.snip-crab.mood-sleep .sc-z text+text{animation-delay:-1.2s}
.snip-crab.mood-sleep .sc-arm{animation:none}
.snip-crab.mood-happy .sc-happy,.snip-crab.react .sc-happy{display:inline}
.snip-crab.react .sc-bob{animation:sc-hop .7s cubic-bezier(.3,1.4,.5,1)}
.snip-crab.react .sc-ja{animation:sc-snip-a .14s ease-in-out 4 alternate}
.snip-crab.react .sc-jb{animation:sc-snip-b .14s ease-in-out 4 alternate}
.snip-crab.mood-error .sc-body{filter:saturate(.3)}
.snip-crab.mood-error .sc-mouth{transform:scaleY(-1)}
@keyframes sc-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes sc-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@keyframes sc-wave{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}
@keyframes sc-snip-a{from{transform:rotate(0)}to{transform:rotate(-27deg)}}
@keyframes sc-snip-b{from{transform:rotate(0)}to{transform:rotate(27deg)}}
@keyframes sc-glow{0%,100%{opacity:.6}50%{opacity:1}}
@keyframes sc-hop{0%{transform:translateY(0) scale(1)}20%{transform:translateY(1px) scale(1.06,.92)}50%{transform:translateY(-10px) scale(.96,1.05)}80%{transform:translateY(0) scale(1.04,.96)}100%{transform:none}}
@keyframes sc-zz{0%,100%{opacity:.2;transform:translateY(2px)}50%{opacity:1;transform:translateY(-2px)}}
@media (prefers-reduced-motion:reduce){.snip-crab *{animation:none!important}}`;

  // ---------- icons (24px stroke set)
  const ICONS = {
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
    userMinus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 11h-6"/>',
    userX: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    ghost: '<path d="M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/>',
    sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
    external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
  };
  function icon(name, size = 18, filled = false) {
    return `<svg class="ic ic-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }
  const VERIFIED = '<svg class="vf" viewBox="0 0 22 22" width="16" height="16" aria-label="Verified"><path fill="#1D9BF0" d="M20.4 11c0-1.3-.8-2.5-2-3 .3-1.3 0-2.7-.9-3.6-.9-.9-2.3-1.2-3.6-.9-.5-1.2-1.7-2-3-2s-2.5.8-3 2c-1.3-.3-2.7 0-3.6.9-.9.9-1.2 2.3-.9 3.6-1.2.5-2 1.7-2 3s.8 2.5 2 3c-.3 1.3 0 2.7.9 3.6.9.9 2.3 1.2 3.6.9.5 1.2 1.7 2 3 2s2.5-.8 3-2c1.3.3 2.7 0 3.6-.9.9-.9 1.2-2.3.9-3.6 1.2-.5 2-1.7 2-3z"/><path fill="#fff" d="m9.6 14.6-3.2-3.2 1.4-1.4 1.8 1.8 4.6-4.6 1.4 1.4z"/></svg>';

  root.Snip = {
    VERSION, DAY, PACES, FILTERS, PRESETS, SORTS, DEFAULTS, ACTIVITY_STEPS, spanLabel, stepOf,
    clone, merge, dayKey, parseList, esc, fmtNum, fmtInt, fmtAgo, fmtDuration, findKeyword,
    fromV1, goneUser, ratio, isEgg, matches, sortUsers, toCSV,
    mascot, setMood, react, gaze, MASCOT_CSS, icon, VERIFIED,
  };
})(typeof self !== 'undefined' ? self : globalThis);
