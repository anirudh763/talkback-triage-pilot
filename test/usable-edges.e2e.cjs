'use strict';

// Edge cases for the flows the usability walk covers: empty, huge and malformed input, unknown and old
// addresses, Back/Forward and reload mid-flow, offline, and 320 px dark with reduced motion by keyboard.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');
const { createStaticServer } = require('../scripts/serve');

let passed = 0;
async function edge(name, browser, options, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  try {
    await run(page, context);
    assert.deepEqual(errors, [], name + ': page errors');
    passed++;
    console.log('ok ' + name);
  } finally {
    await context.close();
  }
}
// The summary updates 700 ms after typing; wait for the one that matches the current text, not the one left from Clear.
const summary = page => page.waitForFunction(() => (document.querySelector('#in-body').value.trim() ? /found/ : /No report/).test(document.querySelector('#chk-score').textContent));

(async () => {
  const server = createStaticServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    await edge('empty report: draft says so, empty Add is refused, import finds nothing', browser, {}, async page => {
      await page.goto(base + '/settings');
      await page.locator('#import-browser-draft').click();
      assert.match(await page.locator('#browser-import-status').textContent(), /^No previous browser draft found/);
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      assert(await page.locator('#draft-empty').isVisible());
      await page.fill('#in-body', 'The play button is silent.');
      await summary(page);
      const button = page.locator('#gaps .gap button').first();
      const field = await button.getAttribute('aria-describedby');
      await button.click();
      const input = field.replace(/-name$/, '');
      assert.equal(await page.locator('#' + input).getAttribute('aria-invalid'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement.id), input);
    });

    await edge('gap wording keeps names such as TalkBack', browser, { viewport: { width: 390, height: 844 } }, async page => {
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await page.fill('#in-body', 'when i use talkback the checkout button just says button');
      await summary(page);
      await page.locator('#gaps .gap[data-key="srSteps"] button').click();
      assert.equal(await page.locator('#gap-srSteps-err').textContent(), 'Enter TalkBack steps.');
      await page.fill('#gap-srSteps', 'Turn on TalkBack\nSwipe right to Checkout');
      await page.locator('#gaps .gap[data-key="srSteps"] button').click();
      assert.equal(await page.locator('#gap-status').textContent(), 'Added TalkBack steps.');
    });

    await edge('messy report: gap wording keeps names, finished draft has no leaks or repeats', browser, { viewport: { width: 390, height: 844 } }, async page => {
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await page.fill('#in-title', 'button dont talk');
      await page.fill('#in-body', 'hey so when i use talkback on my samsung the checkout btn just says "button" lol. pls fix. happens every time since the last update');
      await summary(page);
      await page.locator('#gaps .gap[data-key="srSteps"] button').click();
      assert.equal(await page.locator('#gap-srSteps-err').textContent(), 'Enter TalkBack steps.');
      const answers = { steps: 'Open app\nGo to cart\nSwipe to checkout', srSteps: 'Turn on TalkBack\nSwipe right to Checkout', appVersion: '5.2', device: 'Samsung Galaxy S23, Android 14', expectedActual: 'Expected: TalkBack says "Checkout, button". Actual: TalkBack says "Button".', where: 'Cart > Checkout button', srSettings: 'TalkBack 15.0' };
      for (let i = 0; i < 9; i++) {
        const field = page.locator('#gaps :is(input,textarea):visible').first();
        if (!(await field.count())) break;
        const key = (await field.getAttribute('id')).replace(/^gap-/, '');
        await field.fill(answers[key] || 'x');
        await page.locator('#gaps .gap[data-key="' + key + '"] button').click();
        if (key === 'srSteps') assert.equal(await page.locator('#gap-status').textContent(), 'Added TalkBack steps.');
      }
      const draft = await page.locator('#tpl').textContent();
      const actual = draft.split('### Actual behavior')[1].split('###')[0];
      assert.doesNotMatch(actual, /Screen:/, 'Actual behavior holds only what happens');
      assert.match(draft, /### Where in the app\nCart > Checkout button/);
      assert.equal((draft.match(/Android 14/g) || []).length - (draft.split('### Original report')[1].match(/Android 14/g) || []).length, 1, 'Android version appears once in the draft');
      assert.match(draft, /- Device: Samsung Galaxy S23\n- Android version: Android 14/);
    });

    await edge('a pasted device line lists the Android version once in the draft', browser, {}, async page => {
      // A version set off at the end of the line is removed; any other line stays as written (the checker keeps 40 characters).
      const cases = { 'Pixel 8, Android 14': 'Pixel 8', 'Pixel 8 (Android 14)': 'Pixel 8', 'Pixel 8 on Android 14': 'Pixel 8',
        'Android 14, Pixel 8': 'Android 14, Pixel 8', 'Pixel 8 running Android 14 with One UI': 'Pixel 8 running Android 14 with One UI',
        'Samsung Galaxy S23, Android 14 (One UI 6.1)': 'Samsung Galaxy S23, Android 14 (One UI 6', 'Pixel 8 Pro, Android 14 QPR2, TalkBack 14.1': 'Pixel 8 Pro, Android 14 QPR2, TalkBack 1' };
      for (const [line, device] of Object.entries(cases)) {
        await page.goto(base + '/workbench');
        await page.locator('#btn-clear').click();
        await page.fill('#in-body', 'TalkBack says Button.\nDevice: ' + line);
        await summary(page);
        const draft = (await page.locator('#tpl').textContent()).split('### Original report')[0];
        assert.equal(draft.match(/- Device: ([^\n]*)\n/)[1], device, line);
        assert.match(draft, /- Android version: Android 14\n/, line);
      }
    });

    await edge('a pasted draft keeps each label once, and a new detail goes below its Summary', browser, { viewport: { width: 390, height: 844 } }, async page => {
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await page.fill('#in-title', 'button dont talk');
      await page.fill('#in-body', '### Summary\nbutton dont talk\n\n### Environment\n- App version: 5.2\n- Device: Samsung Galaxy S23\n- Android version: Android 14\n- Screen reader: TalkBack\n- Screen-reader settings: TalkBack 15.0\n\n### Steps to reproduce\n1. Open app\n2. Go to cart\n\n### Expected behavior\nTalkBack says "Checkout, button".\n\n### Actual behavior\nTalkBack says "Button".');
      await summary(page);
      const draft = (await page.locator('#tpl').textContent()).split('### Original report')[0];
      assert.match(draft, /- App version: 5\.2\n/);
      assert.match(draft, /- Screen-reader settings: TalkBack 15\.0\n/);
      await page.fill('#gap-where', 'Cart > Checkout button');
      await page.locator('#gaps .gap[data-key="where"] button').click();
      assert.match(await page.inputValue('#in-body'), /^### Summary\nbutton dont talk\n\nScreen: Cart > Checkout button\n/);
      await page.fill('#in-body', 'TalkBack says Button.\nVoiceOver settings: speech rate 50%');
      await page.waitForFunction(() => /speech rate/.test(document.querySelector('#tpl').textContent));
      assert.match(await page.locator('#tpl').textContent(), /- Screen-reader settings: speech rate 50%\n/);
    });

    await edge('an issue-form report: details go after the Summary paragraph and come out cleanly', browser, { viewport: { width: 390, height: 844 } }, async page => {
      const original = '### Summary\n\nThe checkout control is silent when TalkBack is on.\n\n### Steps to reproduce\n\n1. Open the app\n2. Go to the cart';
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await page.fill('#in-title', 'Checkout is silent');
      await page.fill('#in-body', original);
      await summary(page);
      await page.evaluate(() => document.querySelectorAll('details.gaps-opt').forEach(d => { d.open = true; }));
      for (const [key, value] of [['device', 'Pixel 8, Android 14'], ['where', 'Cart > Checkout button']]) {
        await page.fill('#gap-' + key, value);
        await page.locator('#gaps .gap[data-key="' + key + '"] button').click();
      }
      const body = await page.inputValue('#in-body');
      assert.match(body, /^### Summary\n\nThe checkout control is silent when TalkBack is on\.\n\nDevice: Pixel 8, Android 14\nScreen: Cart > Checkout button\n/, 'details follow the Summary paragraph after a blank line');
      assert.equal(body.replace('Device: Pixel 8, Android 14\n', '').replace('Screen: Cart > Checkout button\n', '').replace(/\s+$/, ''), original, 'removing the details restores the original');
    });

    await edge('huge and malformed input stays inert and inside the page', browser, {}, async page => {
      await page.goto(base + '/workbench');
      await page.fill('#in-title', '<img src=x onerror="window.pwned=1">');
      await page.fill('#in-body', ('Steps: open TalkBack and swipe right <script>window.pwned=1</script>. ').repeat(3000));
      await summary(page);
      assert.equal(await page.evaluate(() => window.pwned), undefined);
      assert.equal(await page.locator('#preview img, #preview script, #gaps img').count(), 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.match(await page.locator('#chk-score').textContent(), /of [0-9]+ found/);
    });

    await edge('unknown and old addresses land somewhere useful', browser, {}, async page => {
      assert.equal((await page.request.get(base + '/system')).status(), 404);
      assert.equal((await page.request.get(base + '/missing.js')).status(), 404);
      await page.goto(base + '/#/not-a-screen');
      await page.waitForURL(base + '/not-found');
      assert(await page.locator('#notfound').isVisible());
      await page.goto(base + '/#/ablation?report=WP-20770');
      await page.waitForURL(base + '/workbench?tool=ablation&report=WP-20770');
      await page.goto(base + '/workbench?tool=ablation&report=NOPE-1');
      await page.locator('#ablation-check').waitFor();
      assert.match(await page.locator('#ablation-check').textContent(), /^Report not found/);
    });

    await edge('reload and Back/Forward in the middle of the flow keep the work', browser, {}, async page => {
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await page.fill('#in-title', 'Play button is silent');
      await page.fill('#in-body', 'Steps:\n1. Turn on TalkBack.\n2. Open an episode.');
      await summary(page);
      await page.fill('#gap-appVersion', '3.4.1');
      await page.locator('#gaps .gap[data-key="appVersion"] button').click();
      await page.reload();
      assert.match(await page.inputValue('#in-body'), /App version: 3\.4\.1/);
      assert.equal(await page.locator('#gap-appVersion').count(), 0);
      await page.locator('#sample-scenario summary').click();
      await page.selectOption('#demo-scenario', 'missing');
      await page.locator('#run-demo').click();
      await page.waitForFunction(() => /found/.test(document.querySelector('#demo-status').textContent));
      const body = await page.inputValue('#in-body');
      await page.locator('#compare-current').click();
      await page.waitForURL(/tool=ablation/);
      await page.goBack();
      await page.waitForURL(base + '/workbench');
      assert.equal(await page.inputValue('#in-body'), body);
      await page.goForward();
      await page.waitForURL(/tool=ablation/);
      assert.doesNotMatch(await page.locator('#ablation-check').textContent(), /No steps removed/);
    });

    await edge('steps-removed sample compares with its original from the tab and after reload', browser, {}, async page => {
      await page.goto(base + '/workbench');
      await page.locator('#sample-scenario summary').click();
      await page.selectOption('#demo-scenario', 'missing');
      await page.locator('#run-demo').click();
      await page.waitForFunction(() => /found/.test(document.querySelector('#demo-status').textContent));
      for (const reload of [false, true]) {
        await page.goto(base + '/workbench');
        if (reload) await page.reload();
        await page.locator('.context-tabs a', { hasText: 'Compare steps' }).click();
        await page.locator('#ablation-check').waitFor();
        assert.doesNotMatch(await page.locator('#ablation-check').textContent(), /No steps removed/, reload ? 'after reload' : 'from the tab');
      }
    });

    await edge('offline after load: details can be added and the draft downloaded', browser, {}, async (page, context) => {
      await page.goto(base + '/workbench');
      await page.locator('#btn-clear').click();
      await context.setOffline(true);
      await page.fill('#in-body', 'Steps:\n1. Turn on TalkBack.\n2. Swipe to Play.');
      await summary(page);
      await page.fill('#gap-appVersion', '3.4.1');
      await page.locator('#gaps .gap[data-key="appVersion"] button').click();
      await page.locator('#btn-review').click();
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-dl-tpl').click()]);
      assert.match(readFileSync(await download.path(), 'utf8'), /App version: 3\.4\.1/);
    });

    await edge('320 px, dark, reduced motion, keyboard only', browser, { viewport: { width: 320, height: 700 }, reducedMotion: 'reduce' }, async page => {
      await page.addInitScript(() => { try { localStorage.setItem('cuereport_theme_v1', 'dark'); } catch {} });
      await page.goto(base + '/workbench');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      await page.locator('#btn-clear').focus(); await page.keyboard.press('Enter');
      await page.locator('#in-body').focus();
      await page.keyboard.type('Steps:\n1. Turn on TalkBack.\n2. Swipe to Play.');
      await summary(page);
      await page.locator('#gap-appVersion').focus();
      await page.keyboard.type('3.4.1');
      await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
      await page.waitForFunction(() => !document.querySelector('#gap-appVersion'));
      assert.match(await page.locator('#gap-status').textContent(), /^Added app version\./);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= 320));
      const moving = await page.evaluate(() => [...document.querySelectorAll('*')].filter(el => parseFloat(getComputedStyle(el).transitionDuration) > 0.01 || getComputedStyle(el).animationName !== 'none').length);
      assert.equal(moving, 0, 'reduced motion still animates');
    });
  } finally {
    await browser.close();
    server.close();
  }
  console.log(JSON.stringify({ edges: passed }));
})().catch(error => { console.error(error); process.exitCode = 1; });
