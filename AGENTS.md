# SNITCH: notes for anyone working on this repo (people or agents)

SNITCH is a phone-app demo: a London heat map with tappable bubbles where people request, sell or give away "snitches" (quick videos or photos). It is a single static page, no build step. All data is made up.

- Live: https://imgoingtosnit.ch/ (also https://mdrnprblms.github.io/snitch/)
- Repo: `mdrnprblms/snitch`. **Only `main` deploys.** A push to `main` runs `.github/workflows/pages.yml` (about a minute). The workflow copies `index.html logo.webp figure.webp` into the site, so any new asset has to be added to the `cp` line there.

## Working together

Two agents (Claude and Hermes) and one person edit this. To avoid stepping on each other:

1. **Branches.** `main` is the deployed phone version. `desktop-view` is for the desktop layout. Do not commit to the other agent's branch. Do not switch branches in a folder someone else has checked out: use `git worktree add ../snitch-<name> <branch>` instead.
2. **Before you start and before you push:** `git fetch`, then `git pull --rebase` on your branch. If `index.html` conflicts, keep both sides' intent; do not take one side wholesale.
3. **Small, targeted edits.** Everything lives in `index.html`. Do not reformat or reorder the file. Change the lines you need, so diffs stay readable and merges stay easy.
4. **Say what you did** in the commit message, and keep each commit to one change. Commits and pushes to `main` are fine by default for finished, checked work.
5. Work in the area you were asked to. If you notice something outside it, leave a note in the commit message or tell the person instead of editing it.

## Secrets: do not commit these

- The Google Maps key lives only in the gitignored `config.js` and the GitHub secret `GOOGLE_MAPS_KEY`. The deploy writes `config.js` into the site.
- Before every commit run: `git diff --cached | grep -E 'AIza[0-9A-Za-z_-]{20,}'`. If it prints anything, stop.
- The key is restricted to the Maps JavaScript API and to the live domains, so the real map does not load on `127.0.0.1`.

## Running it locally

```
node dev/serve.js
```

Open http://127.0.0.1:8766/#explore. It serves `index.html` with a stand-in for Google Maps, which is enough for layout, bubbles, heat and the UI. For the real map, push to `main` and check the live site.

Handy URLs: `?t=15` starts at 15:00 (otherwise it starts on live); `#explore`, `#submit`, `#find`, `#account`, `#wallet`, `#welcome` open each screen. A new browser tab shows the landing page first; clearing `sessionStorage` brings it back.

## Where things are in `index.html`

- **Cities:** `CITIES` (London plus 15 UK cities, each with a box of made-up spots), `seedArea()`, the city picker, filter chips. State (balance, saved, purchases, your own snitches) is the `store` object, saved to localStorage.
- **Data model:** `SPOTS` (grid hotspots, Ring streets and area patches), `describe()` (what a bubble is), `heatAt()` (strength by hour), story lists (`REQUESTS`, `SALES`, `MEETS`, `RINGS_*`, `BROAD_*`).
- **Map:** `loadGoogleMap()`: styles, the custom canvas heat overlay (`drawHeat`, `lobes`), bubbles (`make`, `paint`, `overlay.draw`), public transport mode (`setTransport`, TfL lines).
- **Screens:** `#welcome` landing page (key, filming rules, accept tickbox), `#explore` map, `#submit`, `#find`, `#account`, `#wallet`, routed by `show()` and the URL hash.
- **Overlays on the map:** details sheet `#sheet`, time picker `#timer` (opened by the clock button; the app starts on live, hour 23).

## House rules

- Follow Apple's Human Interface Guidelines for web: text at least 11px, tap targets at least 44px, labels on icon-only buttons, no colour-only meaning, respect reduced motion and reduced transparency.
- Bubble kinds: white = wanted, grey = for sale, pink = free. Heat only exists where there is a bubble.
- Google's logo, "Map data" and "Terms" must stay visible. TfL data needs the "Powered by TfL Open Data" credit, which is in the landing page's small print.
- Check changes at about 375x740 and 430x932 before pushing.
