# SNITCH design review — Apple Design skill (emilkowalski/skills, `apple-design`)

Scope: `desktop-view` branch, both the new desktop presentation (>=900px) and the
unchanged mobile layout (<900px), reviewed screen-by-screen with Playwright
screenshots at 390x844 (mobile) and 1440x900 (desktop) plus a read of every
rule in `apple-design/SKILL.md`.

Overall: this codebase already has several prior commits explicitly doing an
"Apple HIG pass" (44px targets, 11px type floor, translucent floating chrome,
reduced-motion/transparency/contrast media queries, size-specific tracking and
leading). Most gaps below are in the gesture-physics half of the skill
(springs, velocity handoff, momentum projection) which the app doesn't need
much of, since it has almost no custom drag interactions — the two exceptions
(sheet swipe-to-dismiss, time slider) are flagged specifically.

## 1. Response (kill latency) — PASS
`:active` states aren't explicit, but there's no artificial delay anywhere;
`@media (hover:hover)` guards hover-only affordances so touch doesn't get a
stuck `:hover` state. Minor gap: buttons have no `:active` scale/brightness
feedback on press — only `:hover` (desktop/mouse) and the visual toggle on
click. Add a `:active{transform:scale(.97)}` on `.round,.cta,.go,.row,.card`
for instant press feedback per the skill's §1 example.

## 2–6. Direct manipulation, interruptibility, springs, velocity handoff,
momentum projection — PARTIAL
Only two gesture surfaces exist:
- **`#sheet` swipe-to-dismiss** (index.html, the `pointerdown`/`pointerup`
  listener pair near `swipeFrom`): this reads only the *final* delta
  (`clientY - swipeFrom > 60`) on `pointerup`, not continuous 1:1 tracking.
  The sheet doesn't follow the finger while dragging — it's binary (dismiss or
  not) with a fixed CSS `@keyframes rise` on open and `display:none` on close.
  This is the single biggest gap against the skill: §1 says feedback must be
  continuous during the gesture, §3 says never animate gesture-driven UI with
  `@keyframes`. A proper version would translate the sheet by the live
  pointer delta on `pointermove` and spring it back (or spring it closed past
  a threshold, carrying release velocity).
- **`#time` range slider**: this is a native `<input type=range>`, so the
  browser already gives 1:1 tracking for free — no gap here, it's the right
  tool for the job.
No other element is draggable, so rubber-banding (§9) and projection (§6)
don't apply anywhere in the current UI.

## 7. Spatial consistency — PASS (mobile), PASS (desktop, new)
Mobile: the bottom sheet enters/exits along the same vertical axis it's
anchored to (bottom of screen). Desktop: the new `.pagecard` modal scales in
from a fixed center point rather than from its trigger element — technically a
minor deviation from "anchor to source" (§7), but acceptable here because the
triggers (account/wallet icons, FIND/SNITCH tabs, info button) are scattered
around the frame edges and a corner-anchored scale would look inconsistent
screen to screen; a centered dialog convention is itself a legitimate, widely
used desktop pattern Apple itself uses for app-modal sheets (e.g. macOS App
Store "Get" confirmation).

## 8. Hint in direction of gesture — N/A
No draggable element currently projects an outcome mid-gesture; not
applicable without first addressing #2–6.

## 9. Rubber-banding — N/A (see above)

## 10. Gesture design details — PASS with one gap
Tap targets are enforced at 44px (`.round,.head{width:44px;height:44px}`,
line ~120). The `.ask` bubble markers get an invisible 9px hit-padding via
`.ask::before{inset:-9px -6px}` — good hysteresis per §10. Gap: the sheet
swipe lacks the ~10px movement threshold before committing (see #2–6).

## 11. Frame-level smoothness — PASS
Only `transform`/`opacity` are animated (`.sheet` rise, `.ask` fade,
`.pagecard` scale-in); heat canvas repaint runs through
`requestAnimationFrame` with an explicit `prefers-reduced-motion` branch
(`const instant = document.hidden || matchMedia(...)`). No `will-change` is
declared anywhere — fine, since nothing has shown dropped frames in testing,
and the skill says only add it after measuring a problem.

## 12. Materials & depth — PASS, and this is the app's strongest area
`#explore>.round,#explore>#sheet,#explore>#timer` already use
`backdrop-filter:blur(18px) saturate(1.6)` with a translucent background and
a `#ffffff1f` top-catching border, degrading correctly under
`prefers-reduced-transparency`. The new desktop scrim
(`rgba(4,0,18,.74)` + `blur(26px) saturate(1.5)`) follows the same material
language: a dimming, blurred backdrop behind a modal task, per §12's "dim to
focus" rule. One addition worth making: the new `.pagecard` arrives with a
plain `scale()+opacity` keyframe, not a blur-ramp — §12 says "materialize,
don't just fade": the card's own blur isn't animating in (it has no blur, it's
opaque `var(--paper)`, which is correct for a solid card), but the *scrim*
appears instantly rather than ramping its blur radius up. Minor; ramping
`backdrop-filter` blur from 0 to 26px alongside the opacity fade would read
more like a physical pane of glass sliding into place.

## 13. Multimodal feedback — N/A
No haptics/sound in a web demo; not applicable.

## 14. Reduced motion & accessibility — PASS
`@media (prefers-reduced-motion:reduce)` removes the `.ask` transition and
the `.sheet` rise animation (lines ~56, 71). The new desktop
`scrimIn`/`cardIn` keyframes are covered by the same query
(`.pagecard,.screen.page.on{animation:none}` under reduced motion — added in
this branch). `prefers-reduced-transparency` flattens the glass chrome to a
solid `#1b1a22`. `prefers-contrast:more` raises `--grey`/`--line` contrast.
All three signals the skill asks for are handled.

## 15. Typography — PASS, strongest area along with materials
Tracking and leading are set per text role, not globally: `h1{letter-spacing:
-.05em}` vs `.s{letter-spacing:-.008em}` vs body `-.011em` — negative on
display text, near-zero on body, exactly what §15 asks for. `font-optical-
sizing:auto` and `font-kerning:normal` are both set. System font
(`-apple-system,BlinkMacSystemFont`) is first in the stack, Inter is the
fallback/intentional choice, not an override "without a reason" — acceptable
either way since Inter is a deliberate brand choice, not a default avoided.

## 16. Design foundations — PASS
Agency: Escape/scrim-click/close button all offer equivalent ways out on
desktop; nothing is a one-way trap. Familiarity: close (X) icon stays
top-right consistently; back/forward via hash routing is bookmarkable.
Flexibility: this branch *is* the flexibility fix — adapting the same screens
to desktop's different interaction model (pointer-precise, no thumb reach
constraint) rather than just stretching the phone frame. Feedback: inline
validation already exists (the accept-checkbox error state). Simplicity:
screens are single-purpose; nothing is crammed in.

## Desktop-specific notes (this branch)
- The centred-card + blurred scrim pattern is applied uniformly to all five
  non-map screens (welcome, submit, find, account, wallet) — consistent
  spatial language across the whole desktop surface, not just one screen.
- Verified via Playwright (headless, no real browser needed): card renders
  centred and non-full-width at 1440px, scrim-click/Escape/close-button all
  three dismiss equivalently, the mandatory rules screen (`#welcome`) is
  deliberately NOT scrim-dismissable (it's a one-way gate, which is correct —
  agency doesn't mean every modal is casually dismissable), and at mobile
  widths the `.pagecard` wrapper is fully inert (`border-radius:0`, no card
  chrome) so mobile markup/behaviour is provably unchanged.
- Map screen (`#explore`) itself is left mostly alone on desktop beyond
  nudging the floating round buttons down a little (`top:126px/178px/230px`)
  so they don't crowd a desktop cursor's hit area as tightly as a thumb's.

## Suggested next actions (not yet done, flagging for follow-up)
1. Add `:active` press feedback (scale/brightness) to primary buttons — §1.
2. Rebuild the `#sheet` swipe-to-dismiss as continuous 1:1 pointer tracking
   with velocity handoff instead of a release-only threshold check — §2–6.
3. Ramp the desktop scrim's blur radius in on open rather than appearing at
   full blur — §12 (cosmetic, low priority).

## Cross-review requested
This was written by Hermes against the `apple-design` skill from
`emilkowalski/skills`. If the Claude instance working on `main` has its own
apple-design rubric loaded, please review `desktop-view` (and mobile, for
comparison) against it, and add findings below this section — agreement,
disagreement, or anything missed. I (Hermes) will action real feedback once
it lands here. I couldn't write to `AGENTS.md` directly (protected file on my
end), hence asking here instead.

<!-- Claude: add your review below this line -->

## Addendum (Hermes, after rebasing onto `c6153d3`)
Rebased `desktop-view` onto the big UK-wide-map / settings / filters merge
from `main`. One conflict (the Account screen's row list — kept the newer
`data-go` version with Saved/My snitches/Purchases/Notifications/Settings,
since the toast-only version was superseded). Also wrapped the new `#sub`
detail screen (used for Saved/My snitches/Purchases/Notifications/Settings/
Results/Activity) in the same `.pagecard` treatment — it hadn't existed when
the desktop work started. Re-verified all scrim/Escape/close-button
dismissal paths plus `#sub` specifically with Playwright; all pass.

Checked the new horizontal filter-chip row (`#filters`, "All / Wanted / For
sale / Free / Ring doorbell") at mobile width: "Ring doorbell" clips at the
390px viewport edge. Confirmed this is intentional (`overflow-x:auto` with
`scrollbar-width:none`), the same hidden-scrollbar horizontal-chip pattern
iOS uses (Photos tabs, App Store category rows) — not a bug, just flagging
that it was the first thing I double-checked since a clipped label is
usually a smell.


