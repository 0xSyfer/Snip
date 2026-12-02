# Snip: unfollow cleaner for X

Your own Chrome extension to clean up your X account, both ways:
- **Following**: who doesn't follow you back, who went quiet, who unfollowed you. Unfollow in one click.
- **Followers**: the fake accounts that follow you (spam, mass followers, bought, automated) and the dead ones, with the proof for each one. Remove them in one click.

## Get it

- **Chrome Web Store** (coming soon): a free plan, and [Snip Pro](https://syfer.fun/snip/#pricing) for no daily limits. More on [syfer.fun/snip](https://syfer.fun/snip/).
- **From this repository**: load the folder unpacked, as below. An unpacked build has every Pro feature: it's there for developers and for your own use.

## Install (1 minute)

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this `Snip` folder.
4. Pin the crab in the toolbar (puzzle icon → pin).

Snip recognizes your account from X's page: nothing to type, no login.
After an update, click the reload arrow on Snip in `chrome://extensions`, then reload your X tab.

## Using Snip

Open it with the red **Clean with Snip** button on your X profile (next to Following / Followers), or from the crab in the toolbar.

1. **Scan.**
   - Snip reads everyone you follow without leaving the page you're on.
   - It checks it got all of them against your profile count ("1,214 / 1,214").
   - If X stops early, Snip says so and keeps what it already knew.
2. **Pick.** Quick picks on the left, each with its count:
   - **Don't follow back**
   - **Ghosts**: no post in 90+ days
   - **Eggs**: no photo or no bio
   - **Follow-for-follow**
   - **Big accounts**
   - **Deleted** (suspended or deleted)
   - **Everyone**

   Then filters, search and 6 sorts.
3. **Unfollow.**
   - One by one, or tick accounts (or all of them) and click **Unfollow**.
   - Snip goes one account at a time at the pace you pick (Safe, Normal or Fast), with Pause and Stop.
   - No daily cap. If X asks to slow down, Snip waits, then carries on.

## Fake followers

Switch to **Followers** at the top of Snip, then click **Check my followers**.

1. **Snip reads every follower's profile**, newest first (up to 50,000), the same three ways as for your follows.
   - If it read them through X's data feed, it then asks X for their last-post dates (for dead accounts). If X refuses, “Dead accounts” only counts accounts that never posted, and says so.
   - Then it reads who liked or reposted your latest posts.
   - X lets Snip read about 2,500 followers every 15 minutes. When X asks to slow down, Snip waits the time X gives and carries on where it stopped: a big account takes a while, keep the tab open.
   - If X's Followers call isn't in the scripts X already loaded, Snip opens your Followers page in a hidden frame just long enough to learn it, then reads the rest itself.
   - If X stops Snip anyway, it keeps what it read, says so in red, and **Continue** picks up exactly where it stopped.
2. **It sorts them into categories:**

   | Category | What it is |
   |---|---|
   | **Spam & scams** | Adult spam, “account recovery”, forex, crypto giveaway bait, Telegram or WhatsApp contacts |
   | **Mass followers** | Follow thousands of accounts, almost nobody follows them, almost never post or like |
   | **Bought accounts** | Empty accounts made in the same few days and delivered to you one after another |
   | **Automated** | Post day and night since day one (36+ a day for their whole life, 72+ for “certain”): run by software |
   | **Dead accounts** | Real, but no post for longer than you choose (3 months to 2 years). When X gives no last-post dates: fewer than 12 posts and likes a year for 2+ years, or post and like counts that haven't moved between your checks for longer than you choose. Not fake, they just rarely see you. Off by default |

   Accounts that never post but like a lot are readers: never counted as dead. Big accounts (10K+ followers) are never flagged as automated.

   Under the stats, Snip shows what X gave about your followers (posts, likes, join date, follow counts, last post). If X left facts out for many of them, it says so in red: it can't judge those followers properly.

3. **Each follower gets a level and its proof.**
   - **Certain**: several signs agree, and how they arrived confirms it (made in a batch, delivered in a row, a scam bio).
   - **Likely**: strong signs, worth a quick look. Shown with **+ Likely**.
   - The proof shows under each follower, for example: “created the same days as 303 other empty followers · followed you in a row with 25 others like it · never posted or liked · default @handle”.
4. **Remove.**
   - Only the certain ones start ticked.
   - Snip removes them one at a time at your pace, the way X's own “Remove this follower” does. They stop following you and X doesn't tell them.
   - If X refuses that call, Snip blocks and unblocks right away (a “soft block”), which also removes them.
   - If X won't unblock someone, Snip stops, says so, and shows an **Unblock** button in **Removed**.

**Quick picks:** **Fakes only** (the certain fakes), or **Everything that hurts reach** (fake, likely fake, automated and dead accounts, all ticked).

**Never flagged:** people who liked or reposted your last 25 posts (Snip reads them at each check), people you follow, accounts with a real audience (listed by others, or many followers for few follows), X's business and government accounts, and followers you keep with the shield (**Kept** tab). You can also always keep verified accounts, or accounts that mention some words.

**Why not the numbers of sites like notpeople.ai?** They don't list fake accounts: they estimate how many of your followers see and engage with your posts, from your views, your engagement and how often you post. Posting a lot lowers that estimate, however real your followers are. Most of their “not real” followers are real, silent people: removing them wouldn't raise your reach.

**How precise.** On test audiences of 15,000 followers with known answers, including the hard cases (new users with a default @handle and no photo, people who never post, influencers with “DM for promo”, airdrop hunters, follow-back networkers):
- **Certain**: 2 real accounts out of about 19,000 flagged across 10 audiences (99.99%), and 0 out of 1,880 in the full scan on the test X page.
- **Likely**: about 98% right.
- Certain finds about 86% of the fakes, and **+ Likely** about 93%.

One empty account on its own is never “certain”: someone who signed up yesterday looks the same. It takes proof from the group it arrived with.

## What X Unfollower doesn't do

- **Always up to date.**
  - Each time you open Snip, it checks for new follows, and for unfollows done elsewhere.
  - When you follow or unfollow someone with X's own buttons, Snip knows right away.
  - No need to rescan or open your Following list.
- **Grace period.** Accounts you followed less than 3 days ago (adjustable) are kept out of the results, so they have time to follow you back.
- **Who unfollowed you.**
  - At each scan, Snip compares your followers with the previous scan.
  - It lists who left, with **Unfollow back** if you still follow them.
- **History with Follow again.** Every unfollow is kept, and you can undo it in one click.
- **Protected forever.** Click the shield next to an account and Snip never suggests it again. Or keep accounts that mention some words.
- **Free to start.** The full scan, every quick pick and the fake follower check are free. Pro adds unlimited unfollows and removals, who unfollowed you, Follow again and CSV export.
- **Ghosts, Eggs, Deleted accounts and Follow-for-follow** found automatically.

## How it reads X

Snip never changes the page you're on. It tries, in this order, and remembers what worked:

1. **X's web API.** About 20 calls for 1,000 accounts. Gives everything: last post, who follows back, who unfollowed you.
2. **X's data feed.** The call X makes for your Following list, 50 accounts at a time.
3. **A hidden Following list.**
   - X opens your list in an invisible frame and loads it to the end.
   - Snip reads it, then closes it.

After methods 2 and 3, Snip asks X for each account's last-post date, 100 accounts at a time. That's what the inactivity filter needs.
If X refuses, the filter explains it, and Snip asks again each time you open it.

**Inactivity filter steps:** 24 hours, 48 hours, 72 hours, 1 week, 2 weeks, 1 month, 2 months, 3 months, 6 months, 1 year.

Snip reuses your X web session, the same requests X makes when you click yourself. The session stays in your X tab: it's never stored or sent anywhere else. Data (scan, protected accounts, history) lives in `chrome.storage.local`, per X account.

## Files

| File | Role |
|---|---|
| `manifest.json` | Chrome MV3 extension |
| `rules.json` | Lets X open inside Snip's hidden frame (that frame only) |
| `inject.js` | Runs in X's page: session, API calls, Following and Followers lists, follower removal, your counts, live follows and unfollows |
| `detect.js` | Fake follower detection: categories, levels, proof (pure functions, testable) |
| `app.js` | The app on X: scan, sync, filters, lists, unfollow and remove queue, history, unfollowers, fake followers |
| `ui-css.js` | App styles (shadow DOM, light and dark) |
| `shared.js` | Data model, filters, formatting, Snip the crab, icons |
| `popup.*` | Toolbar popup |
| `background.js` | Opens X after install, Pro license renewals |
| `syfer-pro.js` | Free plan and Pro: daily limits in store builds, license keys (copied from syfer-pay) |
| `icons/` | Crab icon (SVG + PNG) |

## Free plan and Pro

The Chrome Web Store version of Snip has a free plan with daily limits, and Snip Pro without them ([pricing](https://syfer.fun/snip/#pricing), or every Syfer app with the [Syfer Suite](https://syfer.fun/apps/#suite)).
A build loaded unpacked from this repository has everything, with no Pro screens.

This repository holds no key, password or secret. Pro keys are signed by Syfer Pay (Stripe checkout) and checked in the extension with a public key, so nothing private is needed to build or run it. `syfer-pro.js` is copied from `syfer-pay/client/` by `npm run configure`: change it there, not here.

Privacy: [syfer.fun/apps/privacy](https://syfer.fun/apps/privacy/#snip). Not affiliated with X Corp.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free for personal and other noncommercial use, including running it from this repository. Selling it, or using it in a commercial product or service, needs a separate license from Syfer.
