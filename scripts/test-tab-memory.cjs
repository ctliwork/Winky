// Windows: run with Playwright and Edge. Pass a baseline ui directory for comparison.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

async function run(dir, baseline) {
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    const session = await browser.newBrowserCDPSession();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => { window.__mockOs = 'windows'; });
    await page.goto(pathToFileURL(require('node:path').resolve(dir, 'index.html')).href);
    await page.waitForSelector('.tab');
    const cdp = await page.context().newCDPSession(page);
    async function sample(label, count, expected) {
      await page.waitForTimeout(700);
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(400);
      const stats = await page.evaluate(() => {
        const panes = [...window.__debug.panes.values()];
        return [panes.length, panes.filter(p => p.webgl).length, document.querySelectorAll('canvas').length];
      });
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      const ids = processInfo.map(p => p.id);
      assert(ids.every(Number.isInteger));
      const bytes = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        '(Get-Process -Id ' + ids.join(',') + ' -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum']);
      assert(Number(bytes) > 0);
      console.log(dir, label, stats, Math.round(Number(bytes) / 1048576), 'MiB');
      assert.equal(stats[0], count);
      if (!baseline) assert.equal(stats[1], expected);
    }
    await sample('one', 1, 1);
    for (let i = 1; i < 8; i++) await page.click('#new-tab');
    await sample('eight', 8, 1);
    await page.evaluate(() => new Promise(resolve => {
      const first = window.__debug.tabs[0].focus;
      first.xt.write('\r\nbackground-marker\r\n', resolve);
    }));
    const tabs = page.locator('.tab');
    await tabs.first().click();
    await page.waitForFunction(() => window.__debug.tabs[0].focus.webgl != null);
    assert(await page.evaluate(() => {
      const p = window.__debug.tabs[0].focus;
      const b = p.xt.buffer.active;
      return p.webgl && p.el.offsetWidth && Array.from({length:b.length}, (_, i) => b.getLine(i).translateToString()).join('').includes('background-marker');
    }));
    await page.keyboard.press('Alt+Shift+Equal');
    await sample('split', 9, 2);
    for (let i = 0; i < 10; i++) {
      await tabs.last().click();
      await tabs.first().click();
    }
    await sample('switched', 9, 2);
    await page.keyboard.press('Control+Shift+w');
    for (let i = 1; i < 8; i++) await tabs.last().click({ button: 'middle' });
    await sample('closed', 1, 1);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

(async () => {
  if (process.argv[2]) await run(process.argv[2], true);
  await run('ui', false);
})().catch(e => { console.error(e); process.exitCode = 1; });
