'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createStaticServer } = require('../scripts/serve');

const server = createStaticServer();

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  try {
    const context = await browser.newContext({viewport:{width:375,height:812}, reducedMotion:'reduce'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + '/#/');
    await page.waitForURL(base + '/overview');
    assert.equal(await page.locator('h1:visible').textContent(), 'Overview');
    assert.equal(await page.locator('[data-slide]').count(), 0, 'Overview has no rotating preview');
    await page.locator('#btn-menu').click();
    await page.getByRole('navigation', {name:'Main',exact:true}).getByRole('link', {name:'Workbench',exact:true}).focus();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#btn-menu').getAttribute('aria-expanded'), 'false');
    assert(await page.locator('#btn-menu').evaluate(el => el === document.activeElement));

    await page.evaluate(() => location.hash = '#/signup');
    await page.waitForURL(base + '/workbench');
    assert.equal(await page.locator('#profile-form').count(), 0);
    await page.evaluate(() => ProductSurface.profiles.signup('Alice', 'correct horse battery'));
    const text = 'Expected: Save. Actual: Button.';
    await page.fill('#in-body', text);
    await page.evaluate(() => CueNavigation.saved());
    await page.locator('#save-work').click();
    await page.fill('#save-work-name', 'Saved A');
    await page.locator('#save-work-form button[type=submit]').click();
    await page.getByRole('button', {name:'Restore Saved A',exact:true}).waitFor();

    await page.evaluate(() => location.hash = '#/app/draft');
    await page.fill('#github-repo', 'private-owner/private-project');
    await page.evaluate(() => location.hash = '#/saved');
    await page.waitForURL(base + '/settings');

    const second = await context.newPage();
    await second.goto(base + '/#/login');
    await second.waitForURL(base + '/workbench');
    assert.equal(await second.locator('#profile-form').count(), 0);
    await second.evaluate(() => ProductSurface.profiles.login('Alice', 'correct horse battery'));
    await page.locator('#close-saved-work').click();
    await second.waitForFunction(() => ProductSurface.profiles.current() === null);
    assert.equal(await page.inputValue('#github-repo'), '');
    await page.evaluate(() => ProductSurface.profiles.signup('Bobby', 'different strong password'));
    assert.equal(await page.locator('#saved-work-list li').count(), 0);

    await page.locator('#close-saved-work').click();
    await page.evaluate(() => location.hash = '#/login?return=https://evil.example');
    await page.waitForURL(base + '/workbench');
    assert.equal(await page.locator('#profile-form').count(), 0);
    await assert.rejects(page.evaluate(() => ProductSurface.profiles.login('Alice', 'wrong long password')), /incorrect/);
    await page.evaluate(() => ProductSurface.profiles.login('Alice', 'correct horse battery'));
    assert.equal(new URL(page.url()).origin, base);
    await page.evaluate(() => CueNavigation.saved());
    await page.getByRole('button', {name:'Restore Saved A',exact:true}).click();
    assert.equal(await page.inputValue('#in-body'), text);
    await page.reload();
    assert.equal(await page.evaluate(() => ProductSurface.profiles.current()), null);
    assert.notEqual(await page.inputValue('#in-body'), text);
    await assert.rejects(page.evaluate(() => ProductSurface.profiles.signup('Alice', 'correct horse battery')), /already exists/);

    await page.goto(base + '/overview');
    await page.locator('#overview').getByRole('link', {name:'Open Workbench',exact:true}).click();
    await page.waitForURL(base + '/workbench');
    assert.equal(await page.evaluate(() => ProductSurface.profiles.current()), null);
    assert.deepEqual(errors, []);
    console.log('PASS Overview, mobile menu and Escape, legacy profile links, saved work, reload isolation, guest Workbench');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
