'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createStaticServer } = require('../scripts/serve');
const { readFileSync } = require('node:fs');

const server = createStaticServer();
const screens = [
  ['/overview', '#overview', 'Overview'],
  ['/workbench', '#check', 'Workbench'],
  ['/workbench?tool=ablation', '#ablation', 'Step-removal comparison'],
  ['/workbench?tool=examples', '#examples', 'Examples'],
  ['/reports', '#pilot', 'Reports'],
  ['/reports?view=labels', '#label', 'Reports'],
  ['/reports?view=methods', '#about', 'Reports'],
  ['/reports?view=saved', '#saved-reports', 'Reports'],
  ['/settings', '#settings', 'Settings'],
];
const legacyPaths = [
  ['/', '/overview'], ['/index.html', '/overview'], ['/#/', '/overview'],
  ['/#check?report=WP-20770', '/workbench?report=WP-20770'],
  ['/#/app', '/workbench'], ['/#/app/check?report=WP-20770', '/workbench?report=WP-20770'],
  ['/#/check?report=WP-20770', '/workbench?report=WP-20770'],
  ['/#/draft?report=WP-20770', '/workbench?report=WP-20770'],
  ['/workbench?tool=draft&report=WP-20770', '/workbench?report=WP-20770'],
  ['/#/app/draft', '/workbench'], ['/#/examples?app=AP', '/workbench?tool=examples&app=AP'],
  ['/#/app/examples', '/workbench?tool=examples'],
  ['/#/ablation?report=WP-20770', '/workbench?tool=ablation&report=WP-20770'],
  ['/ablation?report=WP-20770', '/workbench?tool=ablation&report=WP-20770'],
  ['/#/research', '/reports'], ['/#pilot', '/reports'], ['/statistics', '/reports'],
  ['/reports?view=statistics', '/reports'], ['/reports?view=results', '/reports'],
  ['/#label', '/reports?view=labels'], ['/#/research/labels', '/reports?view=labels'],
  ['/#about', '/reports?view=methods'], ['/#/research/methods?report=WP-20770', '/reports?view=methods&report=WP-20770'],
  ['/#/app/research/methods', '/reports?view=methods'], ['/#/saved-reports', '/reports?view=saved'],
  ['/#/profile', '/settings'], ['/#/saved', '/settings'], ['/#/settings', '/settings'],
  ['/#/login', '/workbench'], ['/#/signup', '/workbench'], ['/#/system', '/settings'],
  ['/#/not-a-screen', '/not-found'],
];

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  try {
    for (const [old, canonical] of legacyPaths) {
      const context = await browser.newContext({serviceWorkers:'block'});
      const page = await context.newPage();
      await page.goto(base + old);
      await page.waitForURL(base + canonical);
      await page.locator('main h1:visible').waitFor();
      assert.equal(new URL(page.url()).hash, '', old);
      if (canonical === '/workbench?report=WP-20770') {
        assert.equal(await page.locator('#ex-select').inputValue(), 'WP-20770');
      }
      await context.close();
    }
    const context = await browser.newContext({serviceWorkers:'block'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
    let scans = 0;
    for (const width of [320,768,1440]) {
      await page.setViewportSize({width,height:900});
      for (const [url, panel, heading] of screens) {
        const response = await page.goto(base + url);
        assert.equal(response.status(), 200);
        assert.equal(page.url(), base + url);
        assert.equal(await page.locator('main h1:visible').textContent(), heading);
        assert(await page.locator(panel).isVisible());
        assert.doesNotMatch(await page.locator(panel).innerText(), /Server endpoint unavailable|Server storage|health endpoint|log in|create (?:an? )?account|sign in to/iu, url);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        const active = page.locator('.canonical-nav [aria-current="page"]');
        assert.equal(await active.count(), 1);
        assert.equal(await active.getAttribute('href'), url.split('?')[0]);
        const sidebar = page.locator('.canonical-nav a');
        assert.deepEqual(await sidebar.allTextContents(), ['Overview','Workbench','Reports','Settings']);
        assert.equal(await page.locator('.wordmark').getAttribute('href'), '/overview');
        for (const navigation of [sidebar, page.locator('main nav:visible a')]) {
          const links = await navigation.evaluateAll(anchors => anchors.map(a => a.getAttribute('href')));
          assert.equal(new Set(links).size, links.length);
          for (const link of links) assert(screens.some(([route]) => route === link), link);
        }
        await page.evaluate(axe);
        const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(rule => ({id:rule.id,nodes:rule.nodes.map(node => node.target)})));
        assert.deepEqual(violations, [], url + ' at ' + width);
        scans++;
        if (panel === '#examples') {
          assert.equal(await page.locator('#ex-list details[open]').count(), 0);
          assert(await page.evaluate(() => document.documentElement.scrollHeight < 1500));
          await page.locator('#ex-list summary').first().press('Enter');
          assert.equal(await page.locator('#ex-list details[open]').count(), 1);
          const link = page.locator('#ex-list details[open] a').first();
          await link.press('Enter');
          assert.match(page.url(), /\/workbench\?report=/);
          assert(await page.locator('#in-body').isVisible());
          assert.equal(await page.evaluate(() => document.activeElement.id), 'h-check');
        }
      }
    }
    assert.equal(await page.locator('#launch-menu').count(), 1);
    for (const [url] of screens) {
      await page.goto(base + url);
      assert.equal(await page.locator('#launch-menu:visible').count(), url === '/settings' ? 1 : 0);
    }
    await page.goto(base + '/workbench');
    await page.locator('#btn-review').press('Enter');
    assert.equal(page.url(), base + '/workbench');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'h-draft');
    assert.equal(await page.locator('#btn-copy-tpl:visible').count(), 1);
    assert.equal((await page.request.get(base + '/system')).status(), 404);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({legacyRedirects:legacyPaths.length, screens:screens.length, axeScans:scans, violations:0, pageErrors:0}));
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
