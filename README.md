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

## Files

- `index.html`, `favicon.svg`, `manifest.webmanifest`: page markup, icon, and web app manifest
- `css/base.css`: game layout, themes and responsive styling
- `css/dial-lens.css`, `css/journey.css`, `css/replay.css`, `css/ghost.css`: feature styling
- `js/core.js`: Sudoku logic, state, rendering, render hooks, storage, controls
- `js/dial-lens.js`, `js/journey.js`, `js/replay.js`, `js/ghost.js`: optional features
- `tests/smoke.js`: Node smoke tests for peers, solver, generator, daily determinism, and practice isolation

**Compatibility:** Scripts remain classic scripts and load in their original order. Feature modules register with `onBeforeRender` / `onAfterRender` hooks provided by `core.js`, and local-storage keys remain unchanged.
