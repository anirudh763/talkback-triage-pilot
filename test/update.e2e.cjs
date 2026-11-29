'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const docs = path.resolve(__dirname, '../docs');
const index = fs.readFileSync(path.join(docs, 'index.html'), 'utf8');
const worker = fs.readFileSync(path.join(docs, 'sw.js'), 'utf8');
const source = JSON.parse(fs.readFileSync(path.join(docs, 'offline-manifest.json')));
const updated = index.replace('</body>', '<template id="build-b"></template></body>');
const hash = createHash('sha256').update(updated).digest('hex');
const manifest = {...source, version:'second-build', files: source.files.map(file => file.path === 'index.html' ? {...file,sha256:hash} : file)};
const nextWorker = worker.replace(/^const BUILD = .*;$/m, 'const BUILD = ' + JSON.stringify(manifest) + ';');
assert.notEqual(nextWorker, worker);
let html = index;
let script = worker;
const files = new Map(source.files.map(file => [file.path, file.mime]));
const server = createServer((request, response) => {
  const route = new URL(request.url, 'http://localhost').pathname;
  const entry = ['/', '/index.html', '/overview', '/workbench', '/reports', '/settings'].includes(route);
  if (entry) { response.writeHead(200, {'content-type':'text/html'}).end(html); return; }
  if (route === '/sw.js') { response.writeHead(200, {'content-type':'text/javascript','cache-control':'no-store'}).end(script); return; }
  const file = route.slice(1);
  if (!files.has(file)) { response.writeHead(404).end(); return; }
  response.writeHead(200, {'content-type':files.get(file)}).end(fs.readFileSync(path.join(docs,file)));
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  try {
    const context = await browser.newContext();
    const original = await context.newPage();
    await original.goto(origin + '/workbench');
    const firstKey = 'cuereport_pwa_' + source.version;
    const secondKey = 'cuereport_pwa_' + manifest.version;
    await original.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
    assert(await original.evaluate(async key => (await caches.keys()).includes(key), firstKey));
    await original.locator('#in-body').fill('Keep the open tab and this draft.');
    await original.evaluate(async () => {
      const other = await caches.open('demo_pwa_other');
      await other.put('/shared-asset', new Response('keep'));
      const anotherScope = await caches.open('cuereport_pwa_different-installation');
      await anotherScope.put('/different/index.html', new Response('keep'));
      const sharedOldBuild = await caches.open('cuereport_pwa_shared-old-build');
      await sharedOldBuild.put('/index.html', new Response('remove'));
      await sharedOldBuild.put('/different/index.html', new Response('keep'));
    });

    // The old installed worker is actively controlling this page. Serve new HTML before a new worker is offered.
    html = updated;
    const returned = await context.newPage();
    await returned.goto(origin + '/reports');
    assert.equal(await returned.locator('#build-b').count(), 1, 'the first online return must load the latest HTML');
    assert(await returned.evaluate(async key => (await caches.keys()).includes(key), firstKey), 'the original worker still has the old cache');

    script = nextWorker;
    await returned.evaluate(async () => {
      window.previousWorker = navigator.serviceWorker.controller;
      await (await navigator.serviceWorker.getRegistration()).update();
    });
    await returned.waitForFunction(() => navigator.serviceWorker.controller !== window.previousWorker &&
      navigator.serviceWorker.controller?.state === 'activated');
    const activeKeys = await returned.evaluate(() => caches.keys());
    assert(activeKeys.includes(secondKey));
    assert(!activeKeys.includes(firstKey));
    assert.equal(await original.locator('#in-body').inputValue(), 'Keep the open tab and this draft.');
    assert.equal(await original.locator('#build-b').count(), 0, 'activation never reloads an open draft');
    const cacheKeys = await returned.evaluate(() => caches.keys());
    assert.equal(cacheKeys.includes('demo_pwa_other'), true);
    assert.equal(cacheKeys.includes('cuereport_pwa_different-installation'), true);
    assert.deepEqual(await returned.evaluate(async () => {
      const cache = await caches.open('cuereport_pwa_shared-old-build');
      return (await cache.keys()).map(request => new URL(request.url).pathname);
    }), ['/different/index.html'], 'a shared build cache retains only the other installation');
    await context.setOffline(true);
    await returned.goto(origin + '/reports?view=methods');
    assert.equal(await returned.locator('#build-b').count(), 1, 'offline navigations use the newly activated shell');
    assert(await returned.locator('#about').isVisible());
    console.log('PASS returning online navigation, cache activation and isolation, open draft safety, offline current build');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
