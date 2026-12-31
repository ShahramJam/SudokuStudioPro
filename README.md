# Sudoku Studio Pro V26

A multi-file, dependency-free browser project refactored from the original single HTML file.

## Run

Open `index.html` in a browser, or serve the folder with any static web server (recommended). No build step or package installation is needed.

## Files

- `index.html`: page markup and script/style references
- `css/base.css`: game layout, themes and responsive styling
- `css/dial-lens.css`, `css/journey.css`, `css/replay.css`, `css/ghost.css`: feature styling
- `js/core.js`: Sudoku logic, state, rendering, storage, controls
- `js/dial-lens.js`, `js/journey.js`, `js/replay.js`, `js/ghost.js`: optional features

**Compatibility:** Scripts remain classic scripts and load in their original order because the feature files depend on global functions and state from `core.js`. Local-storage keys remain unchanged. This is a structure-only refactor; it does not rewrite the game's internals or fix pre-existing bugs.
