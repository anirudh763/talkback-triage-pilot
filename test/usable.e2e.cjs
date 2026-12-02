'use strict';

// Acceptance walk: first load to a finished Markdown draft, plus a crawl of every canonical screen at phone and
// desktop width in light and dark. Failures are collected and reported together so one run lists every problem.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');
const { createStaticServer } = require('../scripts/serve');

const routes = ['/overview', '/workbench', '/workbench?tool=ablation', '/workbench?tool=examples', '/reports', '/reports?view=labels', '/reports?view=methods', '/reports?view=saved', '/settings'];
const narration = /Pick a sample|Dismiss guide|Interactive Demo|issues\.opened/g;
const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };

async function crawl(browser, base, width, theme, links) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  if (theme === 'dark') await context.addInitScript(() => { try { localStorage.setItem('cuereport_theme_v1', 'dark'); } catch {} });
  const page = await context.newPage();
  const where = route => `${route} at ${width}px ${theme}`;
  page.on('pageerror', error => failures.push(`page error on ${page.url()}: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') failures.push(`console error on ${page.url()}: ${message.text()}`); });
  page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()} for ${response.url()}`); });
  for (const route of routes) {
    await page.goto(base + route);
    await page.locator('main h1:visible').first().waitFor();
    // Open every disclosure on the screen so the crawl sees the controls a person can reach.
    await page.evaluate(() => document.querySelectorAll('.screen:not([hidden]) details').forEach(d => { d.open = true; }));
    const seen = await page.evaluate(() => {
      const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden'; };
      const name = el => (el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ');
      const links = [...document.querySelectorAll('a[href]')].filter(visible).map(a => ({ name: name(a), href: a.href }));
      const crumbs = [...document.querySelectorAll('.crumbs li > *')].filter(visible).map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
      const ranges = [...document.querySelectorAll('.screen:not([hidden]) input[type=range]')].filter(visible).map(i => getComputedStyle(i).accentColor);
      const primaries = [...document.querySelectorAll('.screen:not([hidden]) .primary')].filter(visible).map(name);
      // A button stretched across a wide card reads as a banner, not an action.
      const stretched = innerWidth >= 1000 ? [...document.querySelectorAll('.screen:not([hidden]) button')].filter(visible).filter(b => b.getBoundingClientRect().width > 400).map(name) : [];
      const wrappedTabs = [...document.querySelectorAll('.context-tabs a')].filter(visible).filter(a => a.getBoundingClientRect().height > 48).map(name);
      // Spine conventions, Accessibility: a control that stands on its own (no sentence text around it) is at least 44 px tall; links inside a sentence are exempt.
      const inSentence = el => [...el.parentElement.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      const smallTargets = [...document.querySelectorAll('a[href], button, summary, select, input:not([type=hidden])')].filter(visible).filter(el => !inSentence(el) && el.getBoundingClientRect().height < 44).map(el => name(el) + ' ' + Math.round(el.getBoundingClientRect().height) + 'px');
      const tabRows = new Set([...document.querySelectorAll('.context-tabs a')].filter(visible).map(a => Math.round(a.getBoundingClientRect().top))).size;
      const h1Top = Math.round([...document.querySelectorAll('main h1')].find(visible)?.getBoundingClientRect().top ?? 99);
      return { links, crumbs, ranges, primaries, stretched, smallTargets, wrappedTabs, h1Top, tabRows, text: document.querySelector('.screen:not([hidden])').innerText, scrollWidth: document.documentElement.scrollWidth,
        endpoint: document.querySelector('meta[name="early-access-endpoint"]')?.content || '' };
    });
    check(seen.scrollWidth <= width, `${where(route)}: page scrolls sideways (${seen.scrollWidth}px)`);
    const counts = new Map();
    for (const link of seen.links) {
      const key = link.name + ' -> ' + link.href;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (link.href.startsWith(base)) links.set(link.href.split('#')[0], where(route) + ' "' + link.name + '"');
    }
    for (const [key, n] of counts) check(n === 1, `${where(route)}: ${n} visible links "${key}"`);
    const narrated = seen.text.match(narration) || [];
    check(!narrated.length, `${where(route)}: text narrates the interface: ${narrated.join(', ')}`);
    check(!seen.stretched.length, `${where(route)}: buttons stretched across the card: ${seen.stretched.join(', ')}`);
    check(!seen.smallTargets.length, `${where(route)}: targets under 44 px: ${[...new Set(seen.smallTargets)].slice(0, 6).join(', ')}`);
    check(!seen.wrappedTabs.length, `${where(route)}: tab labels wrap onto two lines: ${seen.wrappedTabs.join(', ')}`);
    if (width >= 390) check(seen.tabRows <= 1, `${where(route)}: tabs spread over ${seen.tabRows} rows`);
    check(seen.h1Top >= 24, `${where(route)}: heading touches the top edge (${seen.h1Top}px)`);
    check(seen.primaries.length <= 1, `${where(route)}: ${seen.primaries.length} primary actions: ${seen.primaries.join(', ')}`);
    check(!seen.crumbs.length || Math.max(...seen.crumbs) - Math.min(...seen.crumbs) <= 2, `${where(route)}: breadcrumb items are not aligned`);
    for (const accent of seen.ranges) check(accent !== 'auto', `${where(route)}: range input uses the browser default colour`);
    if (route === '/settings' && !seen.endpoint) {
      check(await page.getByRole('button', { name: 'Team early access' }).count() === 0, `${where(route)}: early-access form shown with no delivery endpoint`);
    }
    await page.evaluate(axe);
    const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(v => v.id + ' ' + v.nodes.map(n => n.target).join(',')));
    check(violations.length === 0, `${where(route)}: axe ${violations.join('; ')}`);
  }
  await context.close();
}

async function walk(browser, base, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const at = `${width}px`;
  page.on('pageerror', error => failures.push(`page error on ${page.url()}: ${error.message}`));
  page.on('dialog', dialog => dialog.accept());
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.textContent.trim());

  // First load to the Workbench with the keyboard only.
  await page.goto(base + '/overview');
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) { await page.keyboard.press('Tab'); reached = (await focused()) === 'Open Workbench'; }
  assert(reached, `${at}: Open Workbench is not reachable by Tab`);
  await page.keyboard.press('Enter');
  await page.waitForURL(base + '/workbench');

  // Paste a report of one's own, then supply each missing detail.
  await page.locator('#btn-clear').focus(); await page.keyboard.press('Enter');
  await page.locator('#in-title').focus(); await page.keyboard.type('Play button is not announced');
  await page.locator('#in-body').focus();
  await page.keyboard.type('In the episode screen the play button has no label.\n\nSteps:\n1. Turn on TalkBack.\n2. Open an episode.\n3. Swipe right to the play button.');
  await page.waitForFunction(() => /of 6 found/.test(document.querySelector('#chk-score').textContent));
  // Each Add to report button must say which detail it adds to a screen-reader user.
  const addNames = await page.locator('#gaps .gap button').evaluateAll(buttons => buttons.map(b => b.textContent.trim() + ' ' + (b.getAttribute('aria-describedby') || '').split(' ').map(id => document.getElementById(id)?.textContent.trim() || '').join(' ')));
  check(new Set(addNames).size === addNames.length, `${at}: Add to report buttons are indistinguishable: ${addNames.join(' | ')}`);
  const answers = { appVersion: '3.4.1', device: 'Pixel 7, Android 14', expectedActual: 'Expected: TalkBack says "Play, button". Actual: TalkBack says "Button".' };
  for (let i = 0; i < 6; i++) {
    const field = page.locator('#gaps :is(input,textarea):visible').first();
    if (!(await field.count())) break;
    const key = (await field.getAttribute('id')).replace(/^gap-/, '');
    const label = (await page.locator(`#gaps .gap[data-key="${key}"] .gap-name`).textContent()).trim();
    assert(answers[key], `${at}: unexpected required detail ${key}`);
    await field.focus(); await page.keyboard.type(answers[key]);
    await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    await page.waitForFunction(k => !document.querySelector('#gap-' + k), key);
    const status = await page.locator('#gap-status').textContent();
    check(/^Added |All required/.test(status), `${at}: adding ${key} said "${status}"`);
    for (const name of label.match(/\b(?:Android|[A-Za-z]*[a-z][A-Z]\w*)\b/g) || []) check(status.includes(name), `${at}: status changes the name ${name}: "${status}"`);
  }
  assert.equal(await page.locator('#chk-score').textContent(), '6 of 6 found', `${at}: report is not complete after adding details`);
  assert.equal(await focused(), 'btn-review', `${at}: focus does not move to Go to draft`);
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'h-draft', `${at}: Go to draft does not reach the draft`);

  // Finished output: the downloaded Markdown carries the reporter's words and no required gap.
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-dl-tpl').press('Enter')]);
  const markdown = readFileSync(await download.path(), 'utf8');
  check(download.suggestedFilename().endsWith('.md'), `${at}: download is not Markdown`);
  check(!/\[ADD:/.test(markdown), `${at}: finished draft still has a required [ADD:] gap`);
  for (const value of ['3.4.1', 'Pixel 7', 'TalkBack says "Button"']) check(markdown.includes(value), `${at}: draft misses "${value}"`);
  await page.locator('#btn-copy-tpl').press('Enter');
  await page.waitForFunction(() => document.querySelector('#copy-tpl-status').textContent === 'Draft copied.');

  // Settings import names only controls that exist on this host.
  await page.goto(base + '/settings');
  await page.locator('#import-browser-draft').click();
  const imported = (await page.locator('#browser-import-status').textContent()) + (await page.locator('#gap-status').textContent());
  check(!/server|Save current run/i.test(imported), `${at}: import status names a missing control: "${imported}"`);

  // The sample with its steps removed, compared, shows what removing the steps changed.
  await page.goto(base + '/workbench');
  await page.locator('#sample-scenario summary').click();
  await page.selectOption('#demo-scenario', 'missing');
  await page.locator('#run-demo').click();
  await page.waitForFunction(() => /found/.test(document.querySelector('#demo-status').textContent));
  await page.locator('#compare-current').click();
  await page.waitForURL(/tool=ablation/);
  await page.locator('#ablation-check').waitFor();
  const compared = await page.locator('#ablation-check').textContent();
  check(!/No steps removed/.test(compared), `${at}: comparing the steps-removed sample removes nothing ("${compared}")`);
  await context.close();
}

(async () => {
  const server = createStaticServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const links = new Map();
  try {
    for (const width of [320, 390, 1440]) {
      for (const theme of ['light', 'dark']) await crawl(browser, base, width, theme, links);
      await walk(browser, base, width);
    }
    const request = await browser.newContext();
    for (const [href, from] of links) {
      const status = (await request.request.get(href)).status();
      check(status === 200, `${status} for ${href} linked from ${from}`);
    }
    await request.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) {
    console.error([...new Set(failures)].map(f => 'FAIL ' + f).join('\n'));
    throw Error(new Set(failures).size + ' usability failures');
  }
  console.log(JSON.stringify({ screens: routes.length, crawls: 6, walks: 3, links: links.size, failures: 0 }));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
