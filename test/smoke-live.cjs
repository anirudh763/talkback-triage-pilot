'use strict';

// Smoke test of a hosted copy of docs/ (Vercel production or preview, or `vercel dev`).
//   CUEREPORT_LIVE_URL=https://talkback-triage-pilot.vercel.app node test/smoke-live.cjs
// Not part of the local gates: it needs the URL and network access.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');

const BASE = (process.env.CUEREPORT_LIVE_URL || '').replace(/\/$/, '');
const headers = process.env.CUEREPORT_SMOKE_HEADERS ? JSON.parse(process.env.CUEREPORT_SMOKE_HEADERS) : {};
const results = [];
async function step(name, run) {
  try { await run(); results.push('PASS ' + name); } catch (error) { results.push('FAIL ' + name + ': ' + error.message.split('\n')[0]); }
}

(async () => {
  assert.ok(BASE, 'set CUEREPORT_LIVE_URL');
  const get = path => fetch(BASE + path, { headers, redirect: 'manual' });

  await step('every app route returns the page on refresh', async () => {
    for (const path of ['/', '/overview', '/workbench', '/reports', '/settings', '/ablation', '/statistics', '/not-found']) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('content-type'), /^text\/html/, path);
      assert.match(await response.text(), /<title>[^<]*CueReport/, path);
    }
  });

  await step('missing assets and server-only routes return 404', async () => {
    for (const path of ['/missing.js', '/system', '/api/system', '/workbench/extra']) assert.equal((await get(path)).status, 404, path);
  });

  await step('assets are served with their MIME types', async () => {
    const types = { '/sw.js': /javascript/, '/manifest.webmanifest': /application\/manifest\+json/, '/icon.svg': /image\/svg\+xml/,
      '/icon-192.png': /image\/png/, '/inter-variable.ttf': /font\/ttf|application\/x-font-ttf|application\/font-sfnt/,
      '/atkinson-hyperlegible-latin-400-normal.woff2': /font\/woff2/, '/offline-manifest.json': /application\/json/ };
    for (const [path, type] of Object.entries(types)) {
      const response = await get(path);
      assert.equal(response.status, 200, path);
      assert.match(response.headers.get('content-type') || '', type, path);
    }
  });

  // The offline worker refuses to install when any listed file comes back with another type (a font as
  // application/octet-stream, say), and Settings then reports that offline preparation failed.
  await step('every offline file is served with the type the offline worker checks', async () => {
    const manifest = await (await get('/offline-manifest.json')).json();
    for (const file of manifest.files) {
      const response = await get('/' + file.path);
      assert.equal(response.status, 200, file.path);
      assert((response.headers.get('content-type') || '').toLowerCase().includes(file.mime), file.path + ' is ' + response.headers.get('content-type') + ', not ' + file.mime);
    }
  });

  await step('security headers from vercel.json are present', async () => {
    const response = await get('/workbench');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'none'");
  });

  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  await step('a first visit prepares the offline copy', async () => {
    const context = await browser.newContext({ extraHTTPHeaders: headers });
    const page = await context.newPage();
    try {
      await page.goto(BASE + '/settings');
      await page.waitForFunction(() => /Offline copy ready|Offline preparation failed|not supported/.test(document.body.innerText), null, { timeout: 30000 });
      assert.match(await page.evaluate(() => document.body.innerText), /Offline copy ready/);
    } finally { await context.close(); }
  });
  for (const width of [320, 1440]) {
    await step(`${width} px: report to downloaded draft with no console errors`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true, extraHTTPHeaders: headers });
      const page = await context.newPage();
      const errors = [];
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto(BASE + '/overview');
        await page.getByRole('link', { name: 'Open Workbench' }).first().click();
        await page.waitForURL(/\/workbench$/);
        await page.locator('#btn-clear').click();
        await page.fill('#in-title', 'Play button is silent');
        await page.fill('#in-body', 'In the episode screen.\n\nSteps:\n1. Turn on TalkBack.\n2. Open an episode.\n3. Swipe right to Play.');
        await page.waitForFunction(() => /of 6 found/.test(document.querySelector('#chk-score').textContent));
        for (const [key, value] of [['appVersion', '3.4.1'], ['device', 'Pixel 7, Android 14'], ['expectedActual', 'Expected: TalkBack says "Play, button". Actual: TalkBack says "Button".']]) {
          if (!(await page.locator('#gap-' + key).count())) continue;
          await page.fill('#gap-' + key, value);
          await page.locator(`#gaps .gap[data-key="${key}"] button`).click();
        }
        assert.equal(await page.locator('#chk-score').textContent(), '6 of 6 found');
        await page.locator('#btn-review').click();
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-dl-tpl').click()]);
        const markdown = readFileSync(await download.path(), 'utf8');
        assert.doesNotMatch(markdown, /\[ADD:/);
        assert.match(markdown, /3\.4\.1/);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }
  await browser.close();
  console.log(results.join('\n'));
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  console.log(JSON.stringify({ base: BASE, passed: results.length - failed, failed }));
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
