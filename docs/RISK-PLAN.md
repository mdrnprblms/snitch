# Plan for the M10 risks (A to I)

Written 7 December 2026. The risks are listed in reviews/M10.md and were accepted for now; this is how to reduce them.
Nothing here is built yet. "Closed" means the risk goes away; "reduced" means some of it stays however it is built.
Existing features are all kept.

| Risk | In short | Result | Stage | Needs from the owner |
|---|---|---|---|---|
| I | Someone runs up the Maps key | reduced | 1, today | Google Cloud settings |
| E | No content security policy | reduced | 2 | nothing |
| B | Finding out who blocked you | reduced | 2 | run SQL |
| G | Collecting and grouping all posts | reduced | 2 | run SQL |
| A | Signed in to someone else's account | closed (see note) | 3 | email sender, DNS records |
| C | No CAPTCHA | closed | 3 | Cloudflare account |
| D | Relay login is public | reduced to signed-in members | 4 | Cloudflare account, one function deployed |
| F | Getting round a ban | reduced | 5 | run SQL |
| H | Fake crime reference numbers | reduced | 5 | a decision on process |

## Stage 1: settings only (today)

### I. Maps key
1. In Google Cloud: Google Maps Platform > Quotas > Maps JavaScript API, set a per-day cap on map loads
   (start around 1,000 and raise it for the pilot). If only per-minute limits are listed, lower those.
2. Add a budget alert in Billing.
3. Confirm the key still allows only https://imgoingtosnit.ch/* and only the Maps JavaScript API (checked in M10).
4. Later, only if abuse shows up: Firebase App Check for Maps.

Left over: anyone faking the website address can still use the key up to the cap, which would blank the map for the day.

## Stage 2: code and database only

**Built 7 December 2026.** Needs supabase/m10-risks.sql run in the Supabase SQL editor. Two differences from below:
- The map is not limited to the visible area, because a scraper could simply ask for the whole UK. Instead it is capped
  at the newest 1,000 posts and 200 loads an hour. Loading by area is for when there are more posts than that.
- Replying to a post, or blocking its writer, still reveals that one member's code, within the limits of 20 replies an
  hour and 20 blocks a day. Live stream lists show the streamer's code.

The same file records that each account accepted the rules and Terms of use (version 2026-12-07), and refuses posts,
replies, messages, footage offers and streams without it. Stage 5's wording and tick box for crime references (H, steps 3
and 4 in part) were also done early, at the owner's request.

### E. Content security policy and pinned deployment
1. Add a `Content-Security-Policy` meta tag to index.html listing only what the app uses: itself, Google Maps,
   Google Fonts, cdn.jsdelivr.net, the Supabase project (https and wss), and later the CAPTCHA address.
2. Move the one inline `onload` (the font stylesheet) into a script file.
3. In .github/workflows/pages.yml pin each action to a full commit id, and add Dependabot to propose updates.

Test: map, sign-in, footage transfer and a livestream with no policy errors in the browser console.
Left over: GitHub Pages cannot send headers, so the policy cannot stop the site being framed, and Google Maps needs
a fairly loose policy. Putting Cloudflare in front would fix the framing part; not needed for the pilot.

### B. Block detection
1. `blocked_with(other)` is a public function any signed-in user can call with another member's id. Move it to a
   private schema the API does not expose, and point the policies and functions at it (new supabase/m11.sql).
2. Check that refusals caused by a block use the same message as "this post is closed".

Left over: the blocker's posts still disappear for the blocked person, so someone comparing two accounts can work it
out. Keeping posts hidden is the safer choice for the person who blocked.

### G. Scraping and grouping posts
1. Stop returning `author` with the map list. Posts get a `mine` flag; replying, blocking and reporting work from
   the post id, and the database looks up the author itself.
2. Serve the list through a function that returns only posts inside the visible map area, with a maximum number
   and a per-member rate limit, and take away direct table reads.

Test: database checks that a member cannot read `author` or list the table.
Left over: a patient scraper can still move around the map, but cannot reliably tie posts to one person.

## Stage 3: sign-in (before the pilot)

Both need a real email sender first. Supabase's built-in sender is very limited, and newer free projects cannot edit
its email wording. Set up a free tier sender (for example Resend or Brevo) on imgoingtosnit.ch, add its DNS records,
enter it under Supabase > Authentication > SMTP, and name the provider in the privacy policy and DPIA.

### A. Sign-in links
1. Email a 6 digit code instead of a link (`{{ .Token }}` in both the sign-up and sign-in templates).
2. Add a code box to the sign-in screen (`verifyOtp`), and stop the app accepting sessions from the address bar.
3. Shorten the code's lifetime to 10 minutes.

This also fixes links opening in the wrong browser, including for the home screen app.
Note: someone could still talk a person into typing another account's email and code, which takes real persuasion.

### C. CAPTCHA
1. Create a Cloudflare Turnstile widget (free). The secret key goes into Supabase only.
2. Add the widget to the sign-in screen and pass its token with the request; add the stand-in to the dev mock.
3. Deploy the app change first, then switch protection on in Supabase, or sign-in breaks in between.

## Stage 4: relay (before the pilot is widened)

### D. Short-lived relay logins
1. Add a Supabase Edge Function that checks the caller is a signed-in, unbanned member, applies a daily limit, and
   returns a relay login that expires (enough to cover one transfer or a 10 minute stream).
2. Use Cloudflare Realtime TURN, which issues expiring logins and has a free monthly allowance (1,000 GB when
   checked). Its key is a secret held by the function only.
3. footage.js and live.js ask for a login just before connecting. Then delete the `TURN_SERVERS` GitHub secret and
   the Metered login.

Left over: a member can still use their own login until it expires, within the daily limit.

## Stage 5: abuse (before public launch)

### F. Ban evasion
1. Treat aliases as one address in the ban fingerprint (case, `+tag`, and dots for Gmail).
2. Refuse throwaway email domains with Supabase's "before user created" hook and a block list.
3. Check the fingerprint when an email address is changed, or turn email changes off.
4. New accounts get lower daily limits and cannot ask to livestream for their first days.
5. The M11 invite codes make a new account cost an invite during the pilot.

Left over: a brand new genuine email address still works. Only identity checks would stop that, which costs money
and collects far more personal data; not recommended.

### H. Crime reference numbers
There is no public service for checking a number, so it cannot be verified automatically.
1. Check the shape more strictly (digits and a year or date, not any 6 characters), allowing for forces' differences.
2. Flag to moderators a number reused by different members, or many different numbers from one member.
3. State in the rules that a false reference means a ban, and make the sender tick that it is genuine.
4. Before sharing crime footage, show advice to give it to the police first.
5. Longer term: ask a police force or solicitor whether any confirmation route exists.

Left over: a well made fake will pass. The camera owner decides whether to send.

## Order of work

1. Stage 1 now.
2. Stage 2 can be built at once.
3. Stage 3 with M11, before anyone outside is invited.
4. Stage 4 before inviting more than a handful of people.
5. Stage 5 before M12.

Each stage gets the usual checks: dev/db-test.html, a live probe, and a review pass for the database changes.
