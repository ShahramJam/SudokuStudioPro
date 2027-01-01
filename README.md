# Sudoku Studio Pro V26

A multi-file, dependency-free browser Sudoku game with Easy to Extreme puzzles, Daily Challenge, step-by-step logic hints, practice mode, replay, and ghost racing.

**Live site:** https://shahramjam.github.io/SudokuStudioPro/

## Run

Open `index.html` in a browser, or serve the folder with any static web server (recommended). No build step or package installation is needed.

## Tests & CI

Run the dependency-free Node smoke tests locally:

```sh
node tests/smoke.js
```

- `.github/workflows/ci.yml`: runs on pull requests and pushes to `main` (JS syntax check, HTML asset reference check, `manifest.webmanifest` check, CSS brace check, and `tests/smoke.js`).
- `.github/workflows/pages.yml`: runs on pushes to `main` and deploys the static site to GitHub Pages.

## Hosting on Azure Static Web Apps (Free)

The app is 100% client-side with zero backend or paid Azure services required:

1. Create a **Free** Azure Static Web App connected to this repository (or using a deployment token).
2. Add the repository secret `AZURE_STATIC_WEB_APPS_API_TOKEN` in **Settings → Secrets and variables → Actions**.
3. Pushes to `main` automatically run `.github/workflows/azure-static-web-apps.yml` (if the secret is not set yet, the workflow skips deployment cleanly).
4. Once you attach a custom domain, update the base URLs in `robots.txt` and `sitemap.xml`.

## Advertising Setup

Advertising is scaffolded and **disabled by default** so the app stays clean offline and before approval:

1. After approval from Google AdSense (or another client-side ad network), replace the placeholder line in `ads.txt`.
2. In `js/ads.js`, set `enabled: true`, fill in `clientId` (`ca-pub-...`), and set `slots.footer`.
3. For visitors in the EEA/UK/Switzerland, enable a certified consent banner (e.g., AdSense Privacy & Messaging) before serving personalized ads.

## Files

- `index.html`, `about.html`, `privacy.html`: game and compliance pages
- `favicon.svg`, `manifest.webmanifest`, `ads.txt`, `robots.txt`, `sitemap.xml`, `staticwebapp.config.json`: PWA, SEO, ad, and Azure SWA metadata
- `css/base.css`: game layout, themes and responsive styling
- `css/dial-lens.css`, `css/journey.css`, `css/replay.css`, `css/ghost.css`, `css/ads.css`: feature and ad/footer styling
- `js/core.js`: Sudoku logic, state, rendering, render hooks, storage, controls
- `js/dial-lens.js`, `js/journey.js`, `js/replay.js`, `js/ghost.js`, `js/ads.js`: optional features and ad scaffold
- `tests/smoke.js`: Node smoke tests for peers, solver, generator, daily determinism, and practice isolation

**Compatibility:** Scripts remain classic scripts and load in their original order. Feature modules register with `onBeforeRender` / `onAfterRender` hooks provided by `core.js`, and local-storage keys remain unchanged.
