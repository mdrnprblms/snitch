# SNITCH: milestones to go-live

Status key: [ ] not started, [~] in progress, [x] done and review passed.
Rule: a milestone is done only when every box is ticked **and** its review gate passes.

## Decisions so far

- Footage is **strictly private**: shared peer to peer, never shown on the map, never stored on our servers.
- Livestreams are moderated the way streaming platforms do it (reports, mod tools, bans).
- Footage of a crime needs a **crime reference number** before it is shared.
- Naming or identifying people is bannable and is in the rules.
- Doorbell footage must comply with the terms of the product that captured it. That is the owner's responsibility.
- The made-up stories **stay as demo data** while building. They go behind a demo switch (M0) and are removed at M11 (done: local preview or ?demo=1 only).
- Build as far as possible on free tiers. Paid items are held back: Apple developer account, escrow and payments, SMS verification.

## The loop

Builder and reviewer alternate, one milestone at a time.

1. **Build.** Take the next unticked milestone. Small commits to `main`, each with the secrets check from `AGENTS.md`.
2. **Review.** A separate pass (Hermes, or a fresh review run) checks the milestone against its checklist and the standing gate below. It writes findings to `reviews/M<n>.md`. It does not edit the build.
3. **Fix.** The builder fixes anything marked "must fix", then asks for a re-check.
4. **Advance.** Tick the milestone and move on. If the same finding comes back twice, stop and ask the owner.

Standing gate for every review: Apple HIG basics (44px targets, 11px minimum text, labels on icon buttons, reduced motion), no colour-only meaning, no secrets in the diff, nothing stored that we say we do not store, copy matches the privacy notice, works at 375x740 and 430x932 and on desktop.

## M0 Foundations

- [x] `reviews/` folder and review template
- [x] Demo switch: all made-up stories and Ring streaks load only when `demo` is on (Map options > Demo data)
- [x] Split `index.html` into styles.css, app.js, streets.js, policy.js, backend.js
- [ ] Decide naming for post types and categories (bike theft, hit and run, lost property, car damage, other)
- Review gate: demo mode looks identical to today; real mode shows an empty, inviting map

## M1 Rules and policy pages

- [x] Terms of use, privacy notice, community rules as in-app pages (Account > Community rules, Privacy notice, Terms of use; draft text in policy.js)
- [~] Naming ban, police-first, doorbell terms clause, 18+ only done; takedown contact needs a real support address
- [x] Data retention and deletion promises written down (they become requirements for M5 and M10)
- Review gate: every promise in the copy has a matching feature or a ticket

## M2 Accounts and backend (free tier)

- [x] Free backend: Supabase project live, schema and grants run
- [x] Email magic-link sign-in works live (Account > Sign in)
- [x] Profiles and row-level security in place, checked with two accounts; rate limits still to do (M6)
- [~] `store` (balance, saved, purchases) is still in localStorage; posts and sign-in are on the backend. Moving the rest is optional until payments exist
- Review gate: row-level security tested with two accounts; no key beyond the public anon key in the page

## M3 Real posts

- [x] Create, edit (title), mark done, delete and 30-day expiry of posts, tested live
- [x] Map shows real posts when signed in, demo posts only when Demo data is on; day and time picker now reaches back a year
- [x] Crime reference check on the page and in the database (bike theft, hit and run, car damage)
- [x] Locations rounded to about 100 m by the database; exact location is never stored
- Review gate: a post by one account shows on another account's map; reference rule enforced on the server

## M4 Replies and matching

- [~] Reply to a post, accept or decline, chat once accepted: built (inbox.js, supabase/m4.sql); m4.sql run; owner replied to a post live (7 Dec 2026)
- [~] In-app inbox with unread dot, checked every 20 seconds while the app is open: built, needs live test
- [ ] Web push notifications (when the app is closed): needs an Edge Function in Supabase and, on iPhone, the installed app from M9. Owner decision
- [~] Block (both directions) and mute: built, needs live test
- Review gate: no way to message someone you have blocked; no contact details leak before acceptance

## M5 Private peer-to-peer footage transfer

- [~] Both people connect directly (WebRTC data channel), signalling over the backend: built (footage.js, supabase/m5.sql); m5.sql run; photo and video arrived between two real devices on Wi-Fi (owner test, 7 Dec 2026). Failed with one device on mobile data until the relay was added; owner reports it working (7 Dec 2026)
- [~] Encrypted between the two devices (WebRTC), no footage stored server-side, offer expires after 15 minutes. The database keeps a record of the offer only; the handshake is not stored
- [~] Fallback when direct connection fails: clear message, and an optional relay switched on by a `TURN_SERVERS` repository secret (files over 50 MB are not relayed). Metered relay switched on 7 Dec 2026. The relay login is visible in the page, so anyone could use up the free quota
- [~] Sender previews exactly what is sent (location tags removed); receiver agrees first and gets a rules reminder and a watermark. **Limit:** photos are watermarked in the file, videos only on screen
- Review gate: network trace shows no footage going through our servers; failure cases handled

## M6 Moderation and safety

- [~] Report buttons on posts, conversations and footage: built (moderation.js, supabase/m6.sql); m6.sql run; owner reports it working live (7 Dec 2026)
- [~] Moderator page (Account > Moderation): queue, warn, remove, ban, unban, appeals from Account notices
- [~] Post titles and first replies that look like names, plates, postcodes, addresses or accounts are flagged. A plain first name alone is not caught: reports cover that
- [~] Audit log of moderator actions; limits (10 posts a day, 20 replies an hour, 20 messages a minute, 20 footage offers an hour, 20 reports a day) and no repeat posts
- Review gate: a reported post can be removed and its author banned end to end

## M7 Livestreams (moderated)

- [~] Go live and watch live: built (live.js, supabase/m7.sql), device to device, nothing recorded. Viewers are 8 seconds behind, moderators are not. Tested locally with a drawn picture; needs m7.sql run and a test with real phones
- [~] Report, block, remove a viewer and end-stream controls; three rules to tick before going live
- [~] Limits: 5 viewers, 10 minutes, 5 streams a day, and only accounts a moderator has approved (moderators are approved already). Change them in stream_limits() in m7.sql
- **Free-tier limits:** with the relay on, all stream video goes through it, at about 500 kbit/s: roughly 40 MB or more of the relay allowance per viewer for a full 10 minutes. The streamer's phone uploads once per viewer
- **Limits of the design:** the delay and the cut-off are done by the app on each device, so a modified app on the streamer's side could skip the delay (viewers still drop when a moderator ends it). Streams run whether or not a moderator is watching. No server-side recording, so a report is judged by what the moderator sees live
- Review gate: moderator can end a live stream within seconds; free-tier limits documented

## M8 Rewards, placeholder only

- [~] Reward amounts shown as "coming soon", no money moves: done, awaiting review
- [~] Wallet, Activity and Received labelled as a preview: done, awaiting review
- Held back: escrow and payments, until the owner funds it

## M9 App polish and accessibility

- [~] Installable web app (PWA) with offline shell: built (manifest.webmanifest, sw.js, icons); needs installing on a real phone
- [~] Open items in `DESIGN_REVIEW.md`: press feedback, sheet follows the finger, desktop blur fades in
- [~] Keyboard and screen reader pass done in code (see reviews/M9.md); a manual screen reader run is still needed
- [~] Performance: images and map drawing improved (see reviews/M9.md); Lighthouse still to run
- Review gate: Lighthouse and a manual screen reader run recorded in `reviews/M9.md`

## M10 Security and privacy hardening

- [x] Data export and account deletion, tested live (7 Dec 2026)
- [x] Draft DPIA written: docs/DPIA.md; its owner items and the solicitor review are still open
- [x] Cookie and storage notice
- [x] Abuse tests: 191 database checks and a live probe; fake references cannot be verified (accepted, risk H)
- [x] Secrets scan clean across 66 commits; Maps key restrictions confirmed
- Independent review in reviews/M10.md: must-fix findings closed; risks A to I accepted by the owner (7 Dec 2026)
- Review gate: independent security checklist pass; every finding closed or accepted in writing

## M11 Closed pilot

- [x] Remove demo data from the live site
- [~] Invite codes for one small area: built; needs m11.sql run, then switch on and pick the area
- [~] Analytics that respect the privacy notice: match rate within 48 hours, time to first reply (Pilot page)
- [~] Feedback button and a support inbox
- [~] Area alerts, the main passive feature: in the app once m11.sql is run; email and text need Brevo (docs/ALERTS.md)
- Go/no-go: match rate and safety reports reviewed with the owner

## M12 Go-live checklist

- [ ] Solicitor review of terms, privacy notice and the reference-number rule (needs budget)
- [ ] ICO registration
- [ ] Turn on CAPTCHA for sign-in emails (reviews/M10.md, risk C)
- [ ] Daily quota on the Maps key (reviews/M10.md, risk I)
- [ ] Moderator on call and an escalation path to the police
- [ ] Domain, status page, backups, monitoring
- [ ] Decide on native app and payments (needs budget): Apple developer account, escrow provider
- Review gate: owner sign-off on every item above

## What needs money or a person

| Item | When |
|---|---|
| Solicitor review | before M12 |
| ICO fee | before M12 |
| SMS verification | optional, after M2 |
| Escrow and payments provider | after the pilot |
| Apple developer account | after the pilot |
