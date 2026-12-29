// Windows: Playwright + Edge. Hold only weak references to closed panes.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(require.resolve('../ui/index.html')).href);
    const cdp = await page.context().newCDPSession(page);
    await page.waitForSelector('.tab');
    await page.evaluate(() => { window.closedRefs = []; });
    for (let round = 0; round < 5; round++) {
      for (let i = 1; i < 8; i++) await page.click('#new-tab');
      await page.waitForFunction(() => window.__debug.tabs.at(-1).focus.webgl != null);
      await page.evaluate(() => {
        for (const p of [...window.__debug.panes.values()].slice(1)) {
          window.closedRefs.push(new WeakRef(p));
        }
      });
      for (let i = 1; i < 8; i++) await page.locator('.tab').last().click({ button: 'middle' });
    }
    // Close synchronously before the mock backend finishes opening the PTY.
    await page.evaluate(() => {
      document.querySelector('#new-tab').click();
      document.querySelector('.tab.active').dispatchEvent(new MouseEvent('mousedown', { button: 1 }));
    });
    await page.waitForTimeout(1200);
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const result = await page.evaluate(() => ({
      retained: window.closedRefs.filter(ref => ref.deref()).length,
      sessions: Object.keys(window.__mockPty).length,
      panes: window.__debug.panes.size,
    }));
    console.log(result);
    assert.deepEqual(result, { retained: 0, sessions: 1, panes: 1 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
