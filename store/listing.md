# Snip: Chrome Web Store listing

Paste each field into the [Developer Dashboard](https://chrome.google.com/webstore/devconsole). The images are in this
folder (`npm run store` in syfer-pay renders them again; `npm run listings` rewrites this file).

## Package
- Upload: `syfer-pay/release/snip-1.5.0.zip` (`npm run pack` in syfer-pay)

## Store listing
- **Name** (from the manifest): Snip: unfollow cleaner for X
- **Summary** (112/132): Unfollow who doesn’t follow back, ghosts and eggs, see who unfollowed you, and remove fake followers with proof.
- **Category**: Lifestyle › Social Networking
- **Language**: English
- **Icon**: icon-128.png
- **Screenshots** (1280×800): screenshot-1.png, screenshot-2.png, screenshot-3.png
- **Small promo tile** (440×280): promo-small.png
- **Marquee promo tile** (1400×560): promo-marquee.png
- **Official URL / Homepage**: https://syfer.fun/snip/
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
Want every Syfer app? The Syfer Suite unlocks Aurora, Flock, Snip, Sniff and Pyre: $24/month or $199 once.

PRIVATE BY DESIGN
• No login: Snip reads your X tab
• Never changes the page you’re on
• Your lists stay in your browser
• No account, no analytics, no ads, no trackers.

More: https://syfer.fun/snip/
Privacy: https://syfer.fun/apps/privacy/#snip

Not affiliated with X Corp.
```

## Privacy practices
- **Single purpose**: Snip cleans the user’s X account: it lists who they follow and who follows them, and unfollows or removes the accounts they pick.
- **storage**: Saves the settings, lists and results on the user’s computer, and the Pro license key if they buy one.
- **unlimitedStorage**: Large accounts produce large local lists and histories; they stay on the user’s computer instead of being trimmed.
- **declarativeNetRequest**: One rule, limited to x.com frames opened by the extension inside the user’s own X tab (marked with a query flag), lets that hidden x.com frame load. It changes nothing else.
- **https://x.com/***: The extension works on X: it reads the pages the user opens and acts in their own logged-in X tab.
- **https://twitter.com/***: Same as x.com, for users still on the twitter.com address.
- **externally_connectable (https://syfer.fun/*)**: lets the Syfer checkout page hand the Pro key to the extension after payment. Only that site can talk to it, and only to activate a key or ask the plan.
- **Remote code**: No, I am not using remote code.
- **Data usage**: tick *Website content* (the extension reads the X pages the user opens, and keeps the results on the user’s computer) and *Personally identifiable information* (only the email the user types to restore a lost Pro key, used once to find the purchase at Stripe, never stored).
- **Certify**: not sold to third parties · not used for purposes unrelated to the single purpose · not used for creditworthiness or lending.
- **Privacy policy URL**: https://syfer.fun/apps/privacy/#snip
