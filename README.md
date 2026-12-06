# snitch

HTML recreation of the SNITCH Figma design. A single static file with no build step: open `index.html` in a browser.

| Screen | URL |
| --- | --- |
| Explore the heat (20:00) | `index.html` |
| Explore the heat (18:00) | `index.html?t=18:00` |
| Submit a snitch | `index.html#submit` |
| Find a snitch | `index.html#find` |

Prototype only: nothing is uploaded or stored.

## Google map

The map needs a Google Maps key:

1. In Google Cloud, enable the **Maps JavaScript API** (billing must be set up) and create an API key.
2. Restrict the key to that API and to the web addresses you serve the page from.
3. Paste it into `config.js` (copy `config.example.js` if it is missing).

The hotspots cover London and change hour by hour. They come from a made-up model of petty crime frequency, not real or live data.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` publishes the page on every push to `main`.

1. **Settings → Secrets and variables → Actions:** add a repository secret named `GOOGLE_MAPS_KEY`.
2. **Settings → Pages → Source:** choose **GitHub Actions**.
3. **Actions → Deploy to GitHub Pages → Run workflow.**
4. In Google Cloud, add `https://mdrnprblms.github.io/*` to the key's website restrictions.

The site is public, and visitors can read the key in it, so keep the key restricted.
