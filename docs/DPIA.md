# SNITCH: data protection impact assessment (DRAFT)

Drafted 7 December 2026 from the code and database rules. It is not legal advice and is not finished:
the items under "For the owner" are open, and a solicitor must review it before launch (M12).

## Why one is needed
SNITCH handles footage of people in public places, records connected to possible crimes, and approximate
locations. Misuse could lead to someone being identified, accused, followed or harassed.

## Who and what
- **Controller:** to be named by the owner.
- **Users:** adults (18+), self-declared. Guests see sample data only.
- **Other people affected:** anyone who appears in footage or a stream. They are not users and cannot see what was captured.

## What is processed

| Data | Where | Why | Kept |
|---|---|---|---|
| Email address | Supabase sign-in | account and one-time sign-in links | until the account is deleted |
| Posts: title, type, time, location rounded to about 100 m | database | the map | off the map after 30 days; deleted 12 months later |
| Crime reference numbers | database, not readable by other users | police first rule | with the post or offer |
| Replies and chat messages | database | matching | with the post, or until an account is deleted |
| Footage offer record: time, photo or video, size, crime flag | database | consent and rules | with the conversation |
| Footage itself | **not held**: device to device | sharing | on the two devices only |
| Live stream video | **not held**: device to viewers | streaming | not recorded by SNITCH |
| Stream title, rounded location, times, who joined | database | limits and moderation | 30 days (longer if reported) |
| Reports, with a copy of the reported words | database, moderators only | safety | 12 months |
| Warnings, moderators' log | database | fairness and accountability | 24 months |
| Fingerprint (SHA-256) of the email, with any warnings, when a banned, warned or reported account is deleted | database, no user can read it | stop bans and reports being shaken off | up to 24 months |
| Date and version of the rules and terms accepted | database, with the account | evidence of agreement | until the account is deleted |
| Appeals | database | fairness | 24 months |
| Alert areas (name, rounded centre, radius) | database, only the owner | alerts the member asked for | until removed or account deleted |
| Mobile number, confirmed by code | database; sent to Brevo to deliver texts | text alerts | until removed or account deleted |
| Alert list (which request, which area, whether sent) | database, only the owner | show and limit alerts | 30 days |
| Record of messages sent (scrambled address or number) | database, no user can read it | daily limits and spending cap | 2 days |
| Feedback and support messages | database, moderators | support | 12 months |
| Post figures with no member in them | database, moderators see totals | judge the pilot | 24 months |
| Email fingerprint beside recent activity counts, for any deleted account | database, no user can read it | daily limits cannot be reset | about 2 days |
| Settings, sign-in token, offline copy | the user's browser | the app working | until cleared |

Old rows are cleared when someone next posts (or, for streams and reports, when the lists are next opened),
so on a quiet service they can outlast the period above.

## Who else sees data
| Company | Sees | Role |
|---|---|---|
| Supabase | everything in the database; connection handshakes | processor |
| GitHub Pages | visitors' IP addresses | hosting |
| Google (Maps, Fonts) | IP address, map area viewed | own terms |
| Cloudflare (STUN) | IP addresses while two devices find each other | connection service |
| Metered (TURN relay) | IP addresses and encrypted traffic | processor |
| jsDelivr | IP address | serves one pinned code library |
| Transport for London | IP address, only if public transport is turned on | open data |
| Police | only where the law requires it or to prevent serious harm | |

## Lawful basis (proposed)
- Account, posts, replies: contract.
- Moderation, reports, ban fingerprint, rate limits: legitimate interests (an assessment is still to be written).
- Crime-related information: may be **criminal offence data** (UK GDPR Article 10), which needs a condition in
  Schedule 1 of the Data Protection Act 2018 and a written policy. This needs a solicitor.

## Necessity and proportionality
Footage and streams are deliberately never stored. Locations are rounded before saving. Other users see a short
member code, not a name or email. People can download and delete their data in the app. The design still
collects an email address and approximate locations, both needed to run it.

## Risks

| # | Risk to people | Likelihood | Harm | Measures in place | What is left |
|---|---|---|---|---|---|
| 1 | Someone in footage is identified or accused | medium | high | naming is bannable; automatic flags; police-first; no public footage; watermark | flags miss plain names; a recipient can screen-record or repost |
| 2 | One person is filmed or followed repeatedly | medium | high | rules, reports, bans, block | relies on someone reporting it |
| 3 | Footage is used unlawfully (e.g. doorbell footage beyond its terms) | medium | medium | sender confirms they may share; terms put this on the owner of the camera | cannot be checked by SNITCH |
| 4 | A false crime reference number is given | medium | medium | format check; number kept for the police | SNITCH cannot verify it |
| 5 | A harmful live stream | medium | high | approval to go live; 5 viewers, 10 minutes; 8 second delay; moderator cut-off; report | no recording; may run with no moderator watching; a modified app could skip the delay |
| 6 | Someone's routine is worked out from their posts | low | high | rounded location; member codes | a signed-in user can collect all open posts and group them by author |
| 7 | IP addresses exposed between users | medium | medium | streams use the relay only; footage warns first | footage tries a direct connection first |
| 8 | A user reads another's private data | low | high | row level security and column permissions, with automated tests | depends on the SQL files having been run as written |
| 9 | Account taken over through email | low | medium | one-time links, no passwords | as secure as the person's email |
| 10 | A child uses it | medium | high | 18+ rule | no age check |
| 11 | A banned person returns with a new email | high | medium | fingerprint stops the same email | a new address, an alias or changing the email first gets round it |
| 12 | A sign-in link made by someone else signs a person into that person's account | low | medium | none | the stricter sign-in method would break links opened in another browser |
| 13 | The app's own code is tampered with, or injected script reads the sign-in token | low | high | user text is never treated as code; the one outside library is pinned and checked | no content security policy |

## For the owner (open)
1. Name the controller and give a contact address for requests and takedowns.
2. Register with the ICO and pay the fee.
3. Accept data processing terms with Supabase and Metered, and note the Supabase region (is data leaving the UK?).
4. Decide on risks 5, 6, 10 and 11: fix, or accept in writing.
5. Write the legitimate interests assessment and the criminal offence data policy (with the solicitor).
6. Decide who answers police requests, and how a person who appears in footage can complain.
8. Confirm that leaving open reports out of the data download is covered by an exemption (solicitor).
7. Plan for a breach: who is told, within 72 hours where required.
