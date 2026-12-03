# Snip: Chrome Web Store listing

Paste each field into the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). The images are in this
folder (`npm run store` in syfer-pay renders them again; `npm run listings` rewrites this file).

## Package
- Upload: `syfer-pay/release/snip-1.5.0.zip` (`npm run pack` in syfer-pay)

## Store listing
- **Name** (from the manifest): Snip: unfollow cleaner for X
- **Summary** (from the manifest, read-only in the dashboard): See who doesn’t follow you back, who went quiet and who unfollowed you, and remove the fake accounts that follow you.
- **Category**: Lifestyle › Social Networking
- **Language**: English
- **Icon**: icon-128.png
- **Screenshots** (1280×800): screenshot-1.png, screenshot-2.png, screenshot-3.png
- **Small promo tile** (440×280): promo-small.png
- **Marquee promo tile** (1400×560): promo-marquee.png
- **Homepage URL**: https://syfer.fun/snip/
- **Official URL**: syfer.fun, once the site is verified in Google Search Console (optional: leave it empty until then)
- **Mature content**: No
- **Support URL**: https://github.com/0xSyfer/Snip/issues

### Description
```
Snip shows who doesn’t follow you back, who went quiet and who unfollowed you. Then it finds the fake accounts following you, with the proof for each one, and removes them at a safe pace.

★ Who doesn’t follow back: Your whole following list, read without leaving the page you’re on, and checked against your profile’s count.
★ Ghosts, eggs, deleted: No post in 90+ days, no photo or bio, suspended or deleted accounts: found and counted for you.
★ Fake followers, with proof: Spam, mass followers, bought batches, automated and dead accounts: “created the same days as 303 other empty followers”.
★ Who unfollowed you: Every check compares your followers with the last one, and lists who left, with Unfollow back.
★ A safe queue: One account at a time at the pace you pick, with Pause and Stop. When X asks to slow down, Snip waits and carries on.
★ Protected forever: Shield an account and Snip never suggests it again. People who like or repost you are never flagged.

FREE: Full scan of who you follow · Every quick pick: non-followers, ghosts, eggs · Fake follower check with proof · 25 unfollows and 10 removals a day.
PRO ($6/month or $39 once): Unlimited unfollows and removals · Everything that hurts reach, in one click · Who unfollowed you · History with Follow again · CSV export of every list.
Want every Syfer app? Fusion unlocks Pro in Aurora, Flock and Snip, plus Sniff and Pyre as they arrive: $24/month or $199 once.

PRIVATE BY DESIGN
• No login: Snip reads your X tab
• Never changes the page you’re on
• Your lists stay in your browser
• No account, no analytics, no ads, no trackers.

More: https://syfer.fun/snip/
Privacy: https://syfer.fun/apps/privacy/#snip

Not affiliated with X Corp.
```

## Privacy (the dashboard's Privacy tab, in its order)

**Single purpose description**
```
Snip cleans the user’s X account: it lists who they follow and who follows them, and unfollows or removes the accounts they pick.
```

**storage justification**
```
Saves the settings, lists and results on the user’s computer, and the Pro license key if they buy one.
```

**unlimitedStorage justification**
```
Large accounts produce large local lists and histories; they stay on the user’s computer instead of being trimmed.
```

**declarativeNetRequest justification**
```
One static rule. For x.com pages that the extension itself opens in a hidden frame inside the user’s own X tab (their address carries the extension’s flag), it removes the X-Frame-Options and Content-Security-Policy response headers so that x.com page can load in the frame. It applies to no other request and no other site.
```

**Host permission justification**
```
x.com: The extension works on X: it reads the pages the user opens and acts in their own logged-in X tab. twitter.com: Same as x.com, for users still on the twitter.com address.
```

**Data usage**: tick these boxes, and only these:
- **Personally identifiable information**: only the email the user types to restore a lost Pro key, sent once to Syfer Pay to find the purchase at Stripe, never stored.
- **Financial and payment information**: only the Stripe receipt number typed with that email, for the same lookup. Payment itself happens on Stripe’s page, never in the extension.
- **Website content**: the extension reads the X pages the user opens, and keeps the results on the user’s computer.

Leave the others empty: health, personal communications, location, web history, user activity.

**Certifications**: tick all three (not sold or transferred to third parties · not used for anything unrelated to the single purpose · not used for creditworthiness or lending).

**Privacy policy URL**
```
https://syfer.fun/apps/privacy/#snip
```

If the dashboard asks about remote code: No, the extension runs only the code in its package.
