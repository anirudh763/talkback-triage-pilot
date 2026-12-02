'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createStaticServer } = require('../scripts/serve.js');
const {chromium} = require('playwright');
const T=require('../src/core.js'), Checker=require('../src/platform-checks.js');
const {loadReports}=require('../scripts/lib.js');
const publicReports = loadReports();
const publicSample = publicReports.find(report => report.id === 'WP-20770');
const locationSample = publicReports.find(report => report.id === 'AP-7139');
const evidence=process.env.EVIDENCE_DIR||path.join(__dirname,'../artifacts/verification/browser-tests/repair');
fs.mkdirSync(evidence,{recursive:true});
(async () => {
let browser, server;
const checks = [];
let failures = 0;
try {
let base = process.env.CUEREPORT_BASE_URL?.replace(/\/$/, '');
if (!base) {
  server = createStaticServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
}
browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
async function check(name,fn){try{await fn();checks.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){failures++;checks.push({name,status:'FAIL',reason:e.message.slice(0,300)});console.log('FAIL '+name+' '+e.message.slice(0,180));}}
await check('private Copy link never generates report URLs',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/workbench');await p.fill('#in-title','PRIVATE_ALPHA_TITLE');await p.fill('#in-body','PRIVATE_ALPHA_BODY');if(!(await p.locator('#btn-link').isVisible()))await p.locator('#report-options>summary').press('Enter');await p.locator('#btn-link').click();assert(!p.url().includes('text='));assert.match(await p.textContent('#link-status'),/private|copy|download/i);await ctx.close();});
await check('fresh third tab never hydrates another tab private report',async()=>{const ctx=await browser.newContext();const a=await ctx.newPage(),b=await ctx.newPage();await a.goto(base+'/workbench');await a.fill('#in-title','PRIVATE_ALPHA_TITLE');await a.fill('#in-body','PRIVATE_ALPHA_BODY');await a.waitForTimeout(500);await b.goto(base+'/workbench');await b.fill('#in-title','PRIVATE_BETA_TITLE');await b.fill('#in-body','PRIVATE_BETA_BODY');await b.waitForTimeout(500);const c=await ctx.newPage();await c.goto(base+'/workbench');assert(!/PRIVATE_(ALPHA|BETA)/.test(await c.inputValue('#in-body')));await a.reload();await b.reload();assert.equal(await a.inputValue('#in-body'),'PRIVATE_ALPHA_BODY');assert.equal(await b.inputValue('#in-body'),'PRIVATE_BETA_BODY');await ctx.close();});
await check('ablation compares actual original and modified completeness',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/ablation?report=WP-20770');assert(await p.locator('#ablation-original').count());assert(await p.locator('#ablation-modified').count());assert(await p.locator('#ablation-findings [data-key]').count());await ctx.close();});

await check('public sample copy reproduces immutable report; edits disable public sharing', async () => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const copyLink = page.locator('#btn-link');
  const reportOptions = page.locator('#report-options > summary');
  try {
    await page.goto(base + '/?report=WP-20770');
    if (!(await copyLink.isVisible())) await reportOptions.press('Enter');
    await copyLink.click();
    await page.locator('#link-status').filter({ hasText: 'copied' }).waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert(!copied.includes('text='));
    assert(copied.includes('report=WP-20770'));
    const fresh = await context.newPage();
    await fresh.goto(copied);
    assert.equal(await fresh.inputValue('#in-body'), publicSample.body);

    await page.fill('#in-title', 'Edited public sample');
    if (!(await copyLink.isVisible())) await reportOptions.press('Enter');
    await copyLink.click();
    assert(!page.url().includes('report='));
    assert.match(await page.textContent('#link-status'), /Private or edited/);

    await page.getByRole('button', {name:'Go to draft',exact:true}).click();
    assert.equal(new URL(page.url()).pathname, '/workbench');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'h-draft');
    const url = await page.locator('#btn-open-github-issue').getAttribute('href');
    assert.equal(url, 'https://github.com/wordpress-mobile/WordPress-Android/issues/new');
    const download = page.waitForEvent('download');
    await page.locator('#btn-dl-tpl').click();
    assert.equal(fs.readFileSync(await (await download).path(), 'utf8'), await page.textContent('#tpl'));
  } finally {
    await context.close();
  }
});
await check('GitHub issue repair keeps the full location in the Markdown download', async () => {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const location = 'Episode screen > Show notes > links, with dynamic colors enabled in Preferences.';
  try {
    await page.route('https://api.github.com/repos/AntennaPod/AntennaPod/issues/7139', route =>
      route.fulfill({ json: { title: locationSample.title, body: locationSample.body } }));
    await page.goto(base + '/workbench');
    await page.locator('#report-options > summary').press('Enter');
    await page.getByText('Import a public GitHub issue', { exact: true }).press('Enter');
    await page.getByLabel('Public issue URL').fill('https://github.com/AntennaPod/AntennaPod/issues/7139');
    await page.getByRole('button', { name: 'Import issue', exact: true }).press('Enter');
    await page.locator('#import-status').filter({ hasText: 'Issue imported.' }).waitFor();
    const checks = page.locator('#chk-score');
    await checks.filter({ hasText: '4 of 5 found' }).waitFor();
    await page.getByLabel('Screen or element Not found').fill(location);
    await page.getByRole('button', { name: 'Add to report', exact: true }).press('Enter');
    await checks.filter({ hasText: '5 of 5 found' }).waitFor();
    await page.getByRole('button', { name: 'Go to draft', exact: true }).press('Enter');
    const status = page.locator('#copy-tpl-status');
    assert.equal(await status.getAttribute('role'), 'status');
    assert.notEqual(await status.evaluate(node => getComputedStyle(node).display), 'none',
      'The status must be available before the download adds its first message.');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download Markdown', exact: true }).press('Enter'),
    ]);
    const markdown = fs.readFileSync(await download.path(), 'utf8');
    await status.filter({ hasText: 'Draft downloaded as talkback-report-draft.md.' }).waitFor();
    assert.equal(markdown, await page.textContent('#tpl'));
    assert.equal(markdown.split('### Where in the app\n')[1].split('\n')[0], location);
  } finally {
    await context.close();
  }
});
await check('GitHub issue-form import round-trips every edited field to Markdown near 30,000 characters', async () => {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  // Synthetic issue in the GitHub issue-form layout; no real issue text.
  const location = 'Inbox > Episode «Café 東京» row > `Play` button (second from left), only in landscape';
  const issue = { title: 'Synthetic: Play button unlabeled', body: '### Steps to reproduce\n\n1. Open the app\n2. Swipe right to the Play button\n\n### Location\n\n' + location + '\n\n### Expected behavior\n\nTalkBack says "Play, button".\n\n### Actual behavior\n\nTalkBack says "Button".' };
  try {
    await page.route('https://api.github.com/repos/synthetic-owner/synthetic-app/issues/42', route => route.fulfill({ json: issue }));
    await page.goto(base + '/workbench');
    await page.locator('#report-options > summary').press('Enter');
    await page.getByText('Import a public GitHub issue', { exact: true }).press('Enter');
    await page.getByLabel('Public issue URL').fill('https://github.com/synthetic-owner/synthetic-app/issues/42');
    await page.getByRole('button', { name: 'Import issue', exact: true }).press('Enter');
    await page.locator('#import-status').filter({ hasText: 'Issue imported.' }).waitFor();
    const fills = { appVersion: '9.9.9', device: 'Pixel 8, Android 14', srSteps: 'Turn on TalkBack\nSwipe right to Play' };
    for (const [key, value] of Object.entries(fills)) {
      const gap = page.locator('.gap[data-key="' + key + '"]');
      if (!(await gap.count())) continue;
      await gap.locator('input, textarea').fill(value);
      await gap.getByRole('button', { name: 'Add to report', exact: true }).press('Enter');
    }
    const edited = await page.inputValue('#in-body');
    const filler = ('Synthetic note ' + 'x'.repeat(64) + '\n').repeat(400);
    const body = edited + '\n\nNotes:\n' + filler.slice(0, 30000 - edited.length - 9);
    assert.equal(body.length, 30000);
    await page.fill('#in-body', body);
    await page.fill('#in-title', issue.title + ' (edited)');
    await page.getByRole('button', { name: 'Go to draft', exact: true }).press('Enter');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download Markdown', exact: true }).press('Enter'),
    ]);
    const markdown = fs.readFileSync(await download.path(), 'utf8');
    const section = name => markdown.split('### ' + name + '\n')[1].split('\n\n### ')[0];
    assert.equal(section('Summary'), issue.title + ' (edited)');
    assert.equal(section('Where in the app'), location);
    assert.equal(section('Environment'), '- App version: 9.9.9\n- Device: Pixel 8\n- Android version: Android 14\n- Screen reader: TalkBack\n- Screen-reader settings: [ADD IF RELEVANT: speech rate, verbosity, font or display size]');
    assert.equal(section('Steps to reproduce'), '1. Open the app\n2. Swipe right to the Play button');
    assert.equal(section('Expected behavior'), 'TalkBack says "Play, button".');
    assert.ok(section('Actual behavior').startsWith('TalkBack says "Button".'));
    const original = section('Original report').replace(/\n$/, '').split('\n').map(line => line === '>' ? '' : line.replace(/^> /, '')).join('\n');
    assert.equal(original, body.trim());
    assert.equal(markdown, await page.textContent('#tpl'));
  } finally {
    await context.close();
  }
});
await check('legacy private import scrubs address; public source import never fetches silently',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();let githubCalls=0;p.on('request',req=>{if(req.url().startsWith('https://api.github.com/'))githubCalls++;});const code=require('../src/checker.js').encodeState('Legacy private title','Legacy private report');await p.goto(base+'/#check?text='+code);assert.equal(await p.inputValue('#in-body'),'Legacy private report');assert(!p.url().includes('text='));await p.reload();assert.equal(await p.inputValue('#in-body'),'Legacy private report');await p.goto(base+'/#/check?text=AAAA');await p.waitForFunction(()=>document.querySelector('#ex-source').textContent.includes("couldn't be read"));assert.equal(await p.inputValue('#in-body'),'Legacy private report');await p.reload();assert.equal(await p.inputValue('#in-body'),'Legacy private report');await p.goto(base+'/#/check?source='+encodeURIComponent('https://github.com/AntennaPod/AntennaPod/issues/6598'));assert.equal(await p.inputValue('#github-issue-url'),'https://github.com/AntennaPod/AntennaPod/issues/6598');assert.equal(githubCalls,0);await ctx.close();});
await check('mixed legacy links scrub text on report source and auth routes',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();const code=require('../src/checker.js').encodeState('Private mixed','Private mixed body');for(const prefix of ['/#/check?report=WP-21127&text=','/#/check?source=https%3A%2F%2Fgithub.com%2FAntennaPod%2FAntennaPod%2Fissues%2F6598&text=','/#/login?text=','/#/saved?text=','/#/research?text=','/#/login?return=%2Fapp%2Fcheck%3Ftext%3D']){await p.goto(base+prefix+code);await p.waitForFunction(()=>!location.href.includes('text=')&&!new URLSearchParams(location.hash.split('?')[1]).get('return')?.includes('text='));assert(!p.url().includes('text='));assert(!p.url().includes(code));}await ctx.close();});
await check('legacy local recovery is explicit and preserves backup',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/workbench');await p.evaluate(()=>localStorage.setItem('cuereport_guest_draft_v1',JSON.stringify({version:1,title:'Old device backup',body:'Old device backup body'})));const fresh=await ctx.newPage();await fresh.goto(base+'/workbench');assert.notEqual(await fresh.inputValue('#in-body'),'Old device backup body');assert(await fresh.locator('#recover-legacy-draft').isVisible());fresh.once('dialog',d=>d.accept());await fresh.locator('#recover-legacy-draft').click();assert.equal(await fresh.inputValue('#in-body'),'Old device backup body');assert(await fresh.evaluate(()=>localStorage.getItem('cuereport_guest_draft_v1')));await fresh.reload();assert.equal(await fresh.inputValue('#in-body'),'Old device backup body');await ctx.close();});
await check('both documented demo scenarios run real checks and reset',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base+'/workbench');if(!(await p.locator('#sample-scenario').evaluate(el=>el.open)))await p.locator('#sample-scenario>summary').press('Enter');await p.locator('#run-demo').click();await p.waitForFunction(()=>document.querySelector('#demo-status').textContent.startsWith('Check complete'));assert.equal(await p.inputValue('#in-body'),publicSample.body);for(const item of Checker.analyze(publicSample).items)assert.equal(await p.locator('#checklist [data-key='+item.key+']').getAttribute('data-status'),item.status);await p.selectOption('#demo-scenario','missing');if(!(await p.locator('#sample-scenario').evaluate(el=>el.open)))await p.locator('#sample-scenario>summary').press('Enter');await p.locator('#run-demo').click();await p.waitForFunction(()=>document.querySelector('#demo-status').textContent.startsWith('Check complete'));const modified=T.variant(publicSample,'no_steps');assert.equal(await p.inputValue('#in-body'),modified);assert.notEqual(modified,publicSample.body);for(const item of Checker.analyze({...publicSample,body:modified}).items)assert.equal(await p.locator('#checklist [data-key='+item.key+']').getAttribute('data-status'),item.status);assert(!p.url().includes('report='));assert.equal(await p.locator('#workflow-guide').count(),0);if(!(await p.locator('#btn-reset-draft').isVisible()))await p.locator('#report-options>summary').press('Enter');await p.locator('#btn-reset-draft').click();assert.equal(await p.inputValue('#in-body'),'');assert.match(await p.textContent('#chk-score'),/No report/);assert.deepEqual(errors,[]);await p.screenshot({path:path.join(evidence,'reset-state.png')});await ctx.close();});
await check('current private comparison retains original and reports exact changed and unchanged findings', async () => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const requests = [];
  const origin = new URL(base).origin;
  page.on('request', request => {
    const requestOrigin = new URL(request.url()).origin;
    if (requestOrigin !== origin) requests.push(requestOrigin);
  });
  const report = {
    title: 'Private reproduction',
    body: [
      'TalkBack save issue.',
      '',
      '### Steps to reproduce',
      '1. Turn on TalkBack',
      '2. Open Settings',
      '3. Swipe right to Save',
      '',
      'Expected: Save is spoken.',
      'Actual: Button is spoken.',
    ].join('\n'),
  };
  const original = report.title + '\n\n' + report.body;
  try {
    await page.goto(base + '/workbench');
    await page.fill('#in-title', report.title);
    await page.fill('#in-body', report.body);
    const compare = page.getByRole('link', { name: 'Compare current report', exact: true });
    assert(await compare.isHidden());
    await page.locator('#sample-scenario > summary').press('Enter');
    await compare.waitFor();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    assert(await compare.evaluate(element => element === document.activeElement));
    await page.keyboard.press('Enter');
    await page.locator('#ablation-original').waitFor();
    assert.equal(await page.textContent('#ablation-original'), original);

    const cut = T.variant(report, 'no_steps');
    const modified = report.title + '\n\n' + cut;
    assert.equal(await page.textContent('#ablation-modified'), modified);
    assert.notEqual(cut, report.body);
    await page.locator('#ablation-copy').click();
    await page.locator('#ablation-status').filter({ hasText: 'copied' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), modified);

    const before = Checker.analyze(report);
    const after = Checker.analyze({ ...report, body: cut });
    for (const item of before.items) {
      const row = page.locator('#ablation-findings [data-key=' + item.key + ']');
      assert.equal(await row.getAttribute('data-before'), item.status);
      assert.equal(await row.getAttribute('data-after'), after.items.find(candidate => candidate.key === item.key).status);
    }
    assert.equal(await page.locator('#ablation-findings [data-key=device]').getAttribute('data-before'), 'notfound');
    await page.getByText('Archived model answers', { exact: true }).click();
    assert.match(await page.textContent('#ablation-verdicts'), /No archived answer matches/);
    await page.locator('#ablation-reset').click();
    assert.equal(await page.textContent('#ablation-modified'), original);
    assert.match(await page.textContent('#ablation-summary'), /unchanged/);
    await page.reload();
    assert.equal(await page.textContent('#ablation-original'), original);
    assert(!page.url().includes('text='));
    await page.goto(base + '/workbench');
    assert.equal(await page.inputValue('#in-body'), report.body);
    assert.deepEqual(requests, []);
  } finally {
    await context.close();
  }
});
await check('comparison error explains retry and recovers without fabricated output',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/ablation?report=WP-20770');await p.evaluate(()=>{window.__originalAnalyze=PlatformChecks.analyze;PlatformChecks.analyze=()=>{throw Error('deliberate checker failure');};});await p.locator('#ablation-run').click();await p.waitForFunction(()=>document.querySelector('#ablation-status').textContent.includes('failed'));assert.match(await p.textContent('#ablation-status'),/retry/);await p.screenshot({path:path.join(evidence,'comparison-retry.png')});await p.evaluate(()=>{PlatformChecks.analyze=window.__originalAnalyze;delete window.__originalAnalyze;});await p.locator('#ablation-run').click();await p.waitForFunction(()=>document.querySelector('#ablation-status').textContent.includes('complete'));assert.equal(await p.locator('#ablation-run').isEnabled(),true);await ctx.close();});
await check('authenticated save in another tab preserves unsaved editor',async()=>{const ctx=await browser.newContext();const a=await ctx.newPage(),b=await ctx.newPage();await a.goto(base+'/workbench');await a.evaluate(()=>ProductSurface.profiles.signup('RepairTester','long disposable password'));await a.fill('#in-title','Unsaved current report');await a.fill('#in-body','Unsaved body in authenticated tab');await b.goto(base+'/workbench');await b.evaluate(()=>ProductSurface.profiles.login('RepairTester','long disposable password'));await b.evaluate(()=>ProductSurface.profiles.save('Other tab entry',{version:1,title:'Different entry',body:'Other tab saved body'}));await a.waitForTimeout(250);assert.equal(await a.inputValue('#in-body'),'Unsaved body in authenticated tab');assert.equal(await a.evaluate(()=>ProductSurface.profiles.list().length),1);await ctx.close();});
await check('50 KiB report stays local; oversized report has bounded visible checks',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/workbench');const body=('I/logcat: '+ 'sample '.repeat(13)+'\n').repeat(600).slice(0,51200);await p.fill('#in-body',body);await p.waitForTimeout(350);assert.equal(await p.inputValue('#in-body'),body);assert.match(await p.textContent('#input-size'),/51,200 bytes/);if(!(await p.locator('#btn-link').isVisible()))await p.locator('#report-options>summary').press('Enter');await p.locator('#btn-link').click();assert(!p.url().includes('text='));await p.fill('#in-body','x'.repeat(64001));await p.waitForFunction(()=>document.querySelector('#chk-score').textContent.includes('64,000'));assert.match(await p.textContent('#draft-save-status'),/Autosave paused/);assert.equal((await p.inputValue('#in-body')).length,64001);await ctx.close();});
await check('responsive comparison axe and keyboard at 320 375 768 1024 1440',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));for(const width of [320,375,768,1024,1440]){await p.setViewportSize({width,height:900});await p.goto(base+'/ablation?report=WP-20770');assert(await p.locator('#ablation-diff .gone').count()>0);await p.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8'));assert.deepEqual(await p.evaluate(async()=> (await axe.run(document)).violations.map(v=>v.id)),[]);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await p.locator('#ablation-remove').focus();await p.keyboard.press('Space');assert.equal(await p.locator('#ablation-remove').isChecked(),false);assert.match(await p.textContent('#ablation-summary'),/unchanged/);const outline=await p.locator('#ablation-remove').evaluate(el=>getComputedStyle(el).outlineStyle);assert.notEqual(outline,'none');await p.keyboard.press('Space');await p.screenshot({path:path.join(evidence,'comparison-'+width+'.png'),fullPage:true});}assert.deepEqual(errors,[]);await ctx.close();});
await check('paired statistics show independently verified cached counts',async()=>{const ctx=await browser.newContext();const p=await ctx.newPage();await p.goto(base+'/statistics');assert.match(await p.textContent('#results'),/32 paired reports/);assert.match(await p.textContent('#results'),/12 to needs more evidence, 1 to enough/);assert.match(await p.textContent('#results'),/p = 0.003/);await p.screenshot({path:path.join(evidence,'statistics.png'),fullPage:true});await ctx.close();});
fs.writeFileSync(path.join(evidence,'product-repair-results.json'),JSON.stringify({checks,failures},null,2));console.log(JSON.stringify({checks,failures},null,2));if(failures)process.exitCode=1;
} finally {
  try {
    await browser?.close();
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
  }
}
})().catch(error => { console.error(error); process.exitCode = 1; });
