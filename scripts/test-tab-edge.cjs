// Run with Playwright installed and Microsoft Edge available.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => { window.__mockOs = 'windows'; });
    await page.goto(pathToFileURL(require.resolve('../ui/index.html')).href);
    await page.waitForSelector('.tab');
    await page.click('#new-tab');
    await page.evaluate(() => {
      window.bytes = [];
      for (const pane of window.__debug.panes.values()) {
        pane.xt.onData(data => window.bytes.push(...new TextEncoder().encode(data)));
      }
    });
    const failures = [];
    for (const maximized of [false, true]) {
      for (const scale of [1, 0.8, 1.5]) {
        await page.evaluate(([max, size]) => {
          document.documentElement.classList.toggle('maximized', max);
          document.documentElement.style.setProperty('--ui-scale', size);
        }, [maximized, scale]);
        const tab = page.locator('.tab').first();
        const box = await tab.boundingBox();
        await page.mouse.click(box.x + box.width / 2, 0);
        const active = await tab.evaluate(el => el.classList.contains('active'));
        console.log({ maximized, scale, top: box.y, active });
        if (!active) failures.push({ maximized, scale });
        await page.locator('.tab').last().click();
      }
    }
    assert.deepEqual(await page.evaluate(() => window.bytes), []);
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
