// Real-browser smoke checks for gameplay and responsive layout.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');

const port = 8765;
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { stdio: 'ignore' });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const siteUrl = ['http:', '', `127.0.0.1:${port}`, 'index.html'].join('/');

(async () => {
  let browser;
  try {
    await delay(800);
    browser = await chromium.launch({ headless: true });
    for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 812 }, { width: 320, height: 700 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const response = await page.goto(siteUrl, { waitUntil: 'load' });
      assert.equal(response.status(), 200);
      await page.locator('#board .cell').first().waitFor({ timeout: 15000 });
      assert.equal(await page.locator('#board .cell').count(), 81, 'Sudoku board must have 81 cells');
      assert.equal(await page.locator('#diffTabs button[data-diff="Easy"]').count(), 1);
      await page.locator('#diffTabs button[data-diff="Easy"]').click();
      await page.locator('#board .cell').first().waitFor();
      assert.equal(await page.locator('#board .cell').count(), 81);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
      assert.equal(overflow, false, `Horizontal overflow at ${viewport.width}px`);
      assert.deepEqual(errors, [], `JavaScript errors at ${viewport.width}px`);
      await page.close();
    }
    console.log('Chromium gameplay initialization and responsive checks passed');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
