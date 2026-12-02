/* Snip — fake follower detection. Pure functions, no DOM: loaded in the X page and in tests.
   Built for precision: an account is only flagged when several independent signs agree, and
   "certain" needs proof that doesn't rest on one profile alone (a batch, a delivery run, a scam text,
   a follow count no person has). Accounts you follow and accounts with a real audience are never flagged. */
(function (root) {
  'use strict';
  const DAY = 86400000;

  // The kinds of followers Snip flags. `fake: false` = real people, shown apart.
  const CATS = {
    spam: { label: 'Spam & scams', hint: 'Adult spam, “account recovery”, forex, crypto bait', fake: true },
    bot: { label: 'Mass followers', hint: 'Follow thousands of accounts so people follow back', fake: true },
    bought: { label: 'Bought accounts', hint: 'Empty accounts made and delivered in batches', fake: true },
    auto: { label: 'Automated', hint: 'Post day and night since day one: run by software', fake: true },
    ghost: { label: 'Dead accounts', hint: 'Silent for long, or almost never active: they rarely see you', fake: false },
  };
  const CAT_ORDER = ['spam', 'bot', 'bought', 'auto', 'ghost'];

  // Scam and spam wording in a name, bio, link or location. `weak` = common on real accounts too.
  const SPAM = [
    { re: /\bonly ?fans\b|\bfansly\b|🔞|\b(?:18|21) ?\+|\bnsfw\b|\bnudes?\b|\bhorny\b|\bsexting\b|\bsugar ?(?:daddy|baby|mommy)\b|\bhook ?ups?\b|\bescort\b|\bwebcam\b/i, why: 'adult spam' },
    { re: /\b(?:account|accounts|hacked|lost|stolen|crypto|funds?|wallet|scam)\s+recovery\b|\brecover (?:your|lost|hacked|stolen|scammed)\b|\bhack(?:er|ing)? (?:services?|for hire)\b|\bunban (?:service|your)\b|\bget your (?:account|funds) back\b/i, why: '“recovery” scam' },
    { re: /\bforex\b|\bbinary options?\b|\b(?:trading|forex|crypto|vip) signals?\b|\binvestment (?:manager|expert|coach|adviser|advisor|consultant)\b|\bguaranteed (?:profits?|returns?|income|gains?)\b|\b(?:\d{2,4}%|double your (?:money|crypto|investment))\b.{0,20}\b(?:daily|weekly|profit|returns?)\b/i, why: 'investment scam' },
    { re: /\b(?:t\.me|telegram\.me|wa\.me|chat\.whatsapp\.com)\/\S+|\bwhats ?app\b.{0,6}\+?\d[\d\s-]{7,}|\+\d{1,3}[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{3,4}/i, why: 'Telegram or WhatsApp contact' },
    { re: /\bclaim (?:your )?(?:free )?(?:airdrop|nft|tokens?|rewards?|bonus)\b|\bconnect (?:your )?wallet\b|\bfree (?:eth|btc|bitcoin|sol|usdt|crypto|nft)s?\b|\bairdrop is (?:live|open)\b|\bsend \d+ ?(?:eth|btc|sol|usdt)\b/i, why: 'crypto giveaway bait' },
    { re: /\b(?:dm|message|inbox) (?:me )?(?:for|4) (?:paid )?(?:promo(?:tion)?s?|shout ?outs?|ads|collab(?:oration)?s?)\b|\bpromote your\b|\bpaid promo/i, why: 'sells promotion', weak: true },
  ];
  const F4F = /\bfollow ?back\b|#?\bf4f\b|#?\bifb\b|\bfollow ?train\b|\bi follow (?:all|everyone|back)\b|\bfollow (?:me )?(?:&|and) i(?:'ll| will)? follow\b/i;
  // X's default @handle for new accounts: a name plus a long number (Emily12345678)
  const AUTO_HANDLE = /^[A-Za-z]{2,15}_?\d{6,}$/;

  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const fmt = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace('.0', '')}M` : v >= 1e4 ? `${Math.round(v / 1e3)}K` : v >= 1e3 ? `${(v / 1e3).toFixed(1).replace('.0', '')}K` : String(v));
  function ago(days) {
    if (days < 1) return 'today';
    if (days < 60) return `${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'} ago`;
    if (days < 730) return `${Math.round(days / 30.4)} months ago`;
    return `${Math.round(days / 365)} years ago`;
  }

  // What Snip reads in one profile.
  function traits(u, now = Date.now()) {
    const followers = n(u.followers) ?? 0;
    const following = n(u.following) ?? 0;
    const tweets = n(u.tweets);
    const likes = n(u.likes);
    const text = [u.name, u.bio, u.url, u.location].filter(Boolean).join(' \n ');
    return {
      age: u.created ? Math.max(0, (now - u.created) / DAY) : null,
      followers,
      following,
      tweets,
      likes,
      listed: n(u.listed) ?? 0,
      ratio: following / Math.max(1, followers),
      egg: !!u.defaultAvatar,
      noBio: !String(u.bio || '').trim(),
      noBanner: u.banner === false,
      auto: AUTO_HANDLE.test(u.handle || ''),
      spam: SPAM.filter((s) => s.re.test(text)),
      f4f: F4F.test(text),
      quiet: n(u.lastTweet) != null && u.lastTweet > 0 ? (now - u.lastTweet) / DAY : null,
      // days since their post and like counts last moved, seen by Snip across checks (null = unknown yet)
      still: n(u.lastMove) != null && u.lastMove > 0 ? (now - u.lastMove) / DAY : null,
    };
  }
  // Almost nothing in it: the profile of a bought follower (or of someone who just signed up).
  const isEmpty = (t) => (t.tweets ?? 99) <= 2 && (t.likes == null || t.likes <= 3) && t.followers <= 10;
  // Signs of a real audience: never flagged as bot or bought.
  const isEstablished = (t) => (t.followers >= 1000 && t.ratio < 1.5) || t.listed >= 10 || (t.followers >= 300 && t.ratio < 3 && (t.tweets ?? 0) >= 300);

  // Group proof, computed once over all your followers (newest first):
  //  batch: empty accounts created within the same 3 days as many others like them
  //  run:   empty accounts that followed you one after another
  function groups(users, now = Date.now()) {
    const cand = [];
    users.forEach((u, i) => {
      if (u.youFollow || u.engaged || u.gone) return;
      const t = traits(u, now);
      if (isEmpty(t) && t.age != null && t.age < 730) cand.push({ u, i, t });
    });
    const batchOf = new Map();
    const need = Math.max(5, Math.ceil(cand.length * 0.015));
    const by = new Map();
    for (const c of cand) {
      const k = Math.floor(c.u.created / (3 * DAY));
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(c);
    }
    for (const [k, list] of by) {
      // a window counts with its neighbours, so a batch cut in two by the grid still shows
      const around = list.length + (by.get(k - 1)?.length || 0) * 0.5 + (by.get(k + 1)?.length || 0) * 0.5;
      if (list.length >= 3 && around >= need) for (const c of list) batchOf.set(c.u.id, { size: Math.round(around), from: k * 3 * DAY });
    }
    const runOf = new Map();
    const order = new Map(cand.map((c) => [c.i, c]));
    let run = [];
    // a member only counts if it was created around the same time as others in the run
    // (a real newcomer who followed you between two deliveries doesn't)
    const flush = () => {
      if (run.length >= 5) {
        for (const c of run) {
          const near = run.filter((o) => o !== c && Math.abs(o.u.created - c.u.created) <= 7 * DAY).length;
          if (near >= Math.max(2, Math.ceil((run.length - 1) * 0.2))) runOf.set(c.u.id, run.length);
        }
      }
      run = [];
    };
    for (let i = 0; i < users.length; i++) {
      const c = order.get(i);
      if (c) run.push(c);
      else if (!users[i].youFollow && !users[i].engaged) flush(); // accounts you follow don't break a run
    }
    flush();
    return { batchOf, runOf, candidates: cand.length };
  }

  /** One follower → null, or { cat, level: 'certain'|'likely'|'info', why: [..] }
   *  opts.deadDays: how long without a post makes a dead account (default 1 year) */
  function judge(u, g = { batchOf: new Map(), runOf: new Map() }, now = Date.now(), opts = {}) {
    if (!u || u.gone || u.youFollow || u.engaged) return null;
    if (u.verifiedType === 'Business' || u.verifiedType === 'Government') return null;
    const t = traits(u, now);
    const est = isEstablished(t);
    const reach = `${fmt(t.followers)} follower${t.followers === 1 ? '' : 's'}`;
    const lowReach = t.followers < 500 || t.ratio > 3 || (t.age != null && t.age < 120);

    const perDay = t.tweets != null && t.age != null && t.age >= 30 ? t.tweets / t.age : 0;

    // 1. Spam & scams: their own words give them away
    const strong = t.spam.filter((s) => !s.weak);
    if (strong.length && lowReach && !(est && t.followers >= 2000)) {
      const why = [...new Set(strong.map((s) => s.why))].map((w) => `bio: ${w}`);
      const counted = u.followers != null && u.following != null; // without counts, one sign alone stays "likely"
      const certain = strong.length >= 2 || (counted && (t.followers < 200 || t.ratio > 5)) || (t.age != null && t.age < 60) || t.egg;
      if (t.age != null && t.age < 120) why.push(`created ${ago(t.age)}`);
      return { cat: 'spam', level: certain ? 'certain' : 'likely', why };
    }
    if (t.spam.length && t.followers < 200 && t.ratio > 3 && !est) {
      return { cat: 'spam', level: 'likely', why: [`bio: ${t.spam[0].why}`, reach, `follows ${fmt(t.following)}`] };
    }

    // 1b. Automated: posting day and night for their whole life is software, not a person
    //     (big accounts are left alone: news feeds and brands, nothing to gain by removing them)
    if (perDay >= 36 && (t.tweets ?? 0) >= 1500 && t.followers < 10000) {
      const why = [`about ${Math.round(perDay)} posts a day for ${t.age < 730 ? `${Math.round(t.age / 30.4)} months` : `${Math.round(t.age / 365)} years`}`];
      if (t.followers < 1000) why.push(reach);
      return { cat: 'auto', level: perDay >= 72 && (t.tweets ?? 0) >= 3000 ? 'certain' : 'likely', why };
    }

    // 2. Bought accounts: empty, and made or delivered together with many others like them.
    //    One empty profile alone is never "certain": someone who signed up yesterday looks the same.
    const batch = g.batchOf.get(u.id);
    const run = g.runOf.get(u.id);
    const empty = isEmpty(t) && !est && t.age != null && !(t.age > 730 && t.following <= 400); // old + quiet = a real lurker
    let boughtWhy = null;
    let look = 0;
    if (empty) {
      boughtWhy = [];
      if (batch) boughtWhy.push(`created the same days as ${batch.size - 1} other empty followers`);
      if (run) boughtWhy.push(`followed you in a row with ${run - 1} others like it`);
      boughtWhy.push(t.tweets === 0 && t.likes === 0 ? 'never posted or liked' : t.tweets === 0 ? 'never posted' : `${t.tweets} post${t.tweets === 1 ? '' : 's'}`);
      look = (t.egg ? 1 : 0) + (t.noBio ? 1 : 0) + (t.auto ? 1 : 0);
      if (t.egg && t.noBio) boughtWhy.push('no photo, no bio');
      else if (t.egg) boughtWhy.push('no photo');
      else if (t.noBio) boughtWhy.push('no bio');
      if (t.auto) boughtWhy.push('default @handle');
      if (t.age < 365) boughtWhy.push(`created ${ago(t.age)}`);
      if (t.following >= 100) boughtWhy.push(`follows ${fmt(t.following)}, ${t.followers ? reach : 'no followers'}`);
      if ((batch || run) && look >= 1 && t.age < 730) {
        const certain = !!run && (!!batch || look >= 2);
        return { cat: 'bought', level: certain ? 'certain' : 'likely', why: boughtWhy };
      }
    }

    // 3. Mass followers: follow thousands, nobody follows them back, and almost never post or like
    const lowActivity = (t.tweets ?? 0) <= 200 && (t.likes == null || t.likes <= 150);
    const follows = `follows ${fmt(t.following)}, ${t.followers ? `only ${reach}` : 'no followers'}`;
    const posts = t.tweets ? `${fmt(t.tweets)} posts` : 'never posted';
    if (!est && lowActivity && ((t.following >= 2000 && t.ratio >= 40) || (t.following >= 4000 && t.followers < 150))) {
      // an account that is years old and has posted for real is more likely a person who follows a lot
      const veteran = t.age != null && t.age > 1825 && (t.tweets ?? 0) >= 30;
      return { cat: 'bot', level: veteran ? 'likely' : 'certain', why: [follows, posts, ...(t.age != null && t.age < 365 ? [`created ${ago(t.age)}`] : [])] };
    }

    // single empty accounts that look bought, without group proof
    if (empty && t.age < 365 && t.tweets === 0 && t.likes === 0 && t.following >= 100 && t.followers <= 2 && look >= 2) {
      return { cat: 'bought', level: 'likely', why: boughtWhy };
    }
    const silent = t.quiet != null && t.quiet > 365;
    if (!est && !silent && t.following >= 800 && t.ratio >= 20 && (t.tweets ?? 99) <= 20 && (t.likes == null || t.likes <= 50)) {
      return { cat: 'bot', level: 'likely', why: [follows, posts] };
    }
    if (!est && t.f4f && t.following >= 1000 && t.ratio >= 1.5 && t.followers < 3000 && (t.tweets ?? 0) < 1000) {
      return { cat: 'bot', level: 'likely', why: ['bio: follow-for-follow', `follows ${fmt(t.following)}, ${reach}`] };
    }

    // 4. Dead accounts: real, but silent for longer than you allow (not fake: they just never see you).
    //    Someone who never posts but likes a lot is a reader, not dead.
    const dead = opts.deadDays || 365;
    if (t.quiet != null && t.quiet > dead) return { cat: 'ghost', level: 'info', why: [`last post ${ago(t.quiet)}`] };
    if (t.quiet == null && t.still != null && t.still > dead) {
      return { cat: 'ghost', level: 'info', why: [`no post or like since ${new Date(now - t.still * DAY).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`] };
    }
    // without last-post dates: someone who posted or liked less than once a month, on average, for 2+ years
    // hardly ever opens X (readers are not caught: one like a month is enough to stay)
    if (t.quiet == null && t.tweets != null && t.likes != null && t.age != null && t.age > 730 && t.followers < 1000) {
      const perYear = (t.tweets + t.likes) / (t.age / 365);
      if (perYear < 12 && t.tweets + t.likes > 0) return { cat: 'ghost', level: 'info', why: [`about ${Math.max(1, Math.round(perYear))} post${Math.round(perYear) > 1 ? 's' : ''} or like${Math.round(perYear) > 1 ? 's' : ''} a year since ${new Date(now - t.age * DAY).getFullYear()}`] };
    }
    if (t.tweets === 0 && (t.likes == null || t.likes <= 10) && t.age != null && t.age > Math.max(dead, 365)) return { cat: 'ghost', level: 'info', why: [`never posted in ${Math.round(t.age / 365)} year${t.age < 548 ? '' : 's'}`] };
    return null;
  }

  /** All your followers (newest first) → Map id → verdict, plus counts per category and level. */
  function judgeAll(users, now = Date.now(), opts = {}) {
    const g = groups(users, now);
    const out = new Map();
    const counts = {};
    for (const c of CAT_ORDER) counts[c] = { certain: 0, likely: 0, info: 0 };
    for (const u of users) {
      const v = judge(u, g, now, opts);
      if (!v) continue;
      out.set(u.id, v);
      counts[v.cat][v.level]++;
    }
    return { verdicts: out, counts, groups: g };
  }

  root.SnipDetect = { CATS, CAT_ORDER, SPAM, traits, groups, judge, judgeAll, AUTO_HANDLE };
})(typeof self !== 'undefined' ? self : globalThis);
