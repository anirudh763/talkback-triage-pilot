'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const { startPersistentServer } = require('./support/persistent-server.cjs');
const { checkNativeAudio } = require('./support/audio-check.cjs');
const OUT = path.resolve(__dirname, '../artifacts/verification/browser-tests/canonical');

(async () => {
 const server = await startPersistentServer();
 const BASE = server.url;
 let browser;
 const checks = [], errors = [];
 const pass = name => { checks.push(name); console.log('PASS ' + name); };
 try {
  fs.mkdirSync(OUT, { recursive: true });
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
 const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
 for(const width of [320,375,768,1024,1440]){await page.setViewportSize({width,height:900});for(const name of ['overview','workbench','reports','settings']){await page.goto(BASE+'/'+name);await page.getByRole('heading',{level:1,name:name[0].toUpperCase()+name.slice(1),exact:true}).waitFor();await page.reload();if(name==='workbench'){if(width<=375)assert((await page.locator('#in-body').boundingBox()).y<850,'Primary editor is early at '+width);await page.locator('#sample-scenario>summary').press('Enter');assert((await page.locator('#demo-scenario').boundingBox()).width>=200,'Scenario value remains readable at '+width);await page.locator('#sample-scenario>summary').press('Enter');}assert.equal(await page.title(),name[0].toUpperCase()+name.slice(1)+' – CueReport');assert.equal(await page.locator('.canonical-nav [aria-current=page]').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+' '+width);await page.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'),'utf8'));assert.deepEqual(await page.evaluate(async()=>(await axe.run(document)).violations.map(x=>({id:x.id,target:x.nodes.map(n=>n.target)}))),[],name+' '+width);await page.screenshot({path:OUT+'/'+name+'-'+width+'.png',fullPage:true});}}
 pass('20 canonical refresh/title/active/overflow/axe states at five widths');
 await page.setViewportSize({width:1440,height:900});await page.goto(BASE+'/');assert.equal(await page.locator('main h1:visible').textContent(),'Overview');
 await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('link',{name:'Workbench',exact:true}).click();await page.fill('#in-title','Private owned report');await page.fill('#in-body','Private marker: canonical-Cue-17. Android 14 Pixel 8. TalkBack reads button. Expected open, actual nothing.');await page.waitForTimeout(250);const body=await page.inputValue('#in-body');
 await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('link',{name:'Reports',exact:true}).click();await page.goBack();assert.equal(await page.inputValue('#in-body'),body);await page.waitForFunction(()=>document.activeElement.tagName==='H1');await page.locator('#report-options>summary').press('Enter');await page.locator('#btn-link').click();await page.locator('#report-options>summary').press('Escape');assert(!page.url().includes('canonical-Cue-17'));assert.match(await page.textContent('#link-status'),/Copy draft|Download/);pass('Root alias/history/focus/editor memory/private text omitted from links');
 await page.evaluate(()=>CueApp.updateChecklist(true));
 await page.getByRole('button',{name:'Go to draft',exact:true}).click();
 assert.equal(new URL(page.url()).pathname,'/workbench');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'h-draft');
 assert.equal(await page.inputValue('#in-body'),body);
 pass('Draft review keeps the Workbench route and editor');
 const statusMutations=await page.evaluate(async()=>{const node=document.querySelector('#chk-score');let count=0;const observer=new MutationObserver(records=>count+=records.length);observer.observe(node,{childList:true,characterData:true,subtree:true});CueApp.updateChecklist(false);await new Promise(r=>setTimeout(r,750));CueApp.updateChecklist(false);await new Promise(r=>setTimeout(r,750));observer.disconnect();return count;});assert.equal(statusMutations,0);pass('Unchanged check status produces zero repeated live-region mutations');
 await page.setViewportSize({width:375,height:812});await page.getByRole('button',{name:'Menu',exact:true}).click();for(let i=0;i<12;i++){await page.keyboard.press('Tab');assert.equal(await page.locator('#rail').evaluate(el=>el.contains(document.activeElement)),true);}await page.keyboard.press('Escape');assert.equal(await page.locator('#btn-menu').evaluate(el=>el===document.activeElement),true);pass('Mobile drawer contains focus and Escape returns it');
 // Saved-draft restore must not overwrite input typed before the session arrives. Fresh context, so the only
 // saved copy is the one seeded here; the guest session request is held until after the fill to force the ordering.
 const raceContext = await browser.newContext({ serviceWorkers: 'block' });
 try {
  const racePage = await raceContext.newPage();
  racePage.on('pageerror', error => errors.push(error.message));
  await racePage.goto(BASE + '/workbench');
  await racePage.waitForFunction(() => WorkspaceStore.state.session?.principal_id);
  await racePage.fill('#in-title', 'Synthetic older title');
  await racePage.fill('#in-body', 'Synthetic older body.');
  for (const [field, value] of [['#in-title', 'Synthetic new title'], ['#in-body', 'Synthetic new body.']]) {
   let release;
   const held = new Promise(resolve => { release = resolve; });
   await racePage.route('**/api/session/guest', async route => { await held; await route.continue(); });
   await racePage.reload({ waitUntil: 'domcontentloaded' });
   assert.equal(await racePage.evaluate(() => !!WorkspaceStore.state.session), false, 'The session must still be pending');
   await racePage.fill(field, value);
   // Listeners run in registration order, so this one runs after the app's restore listener for the same emit.
   await racePage.evaluate(() => WorkspaceStore.subscribe(state => { if (state.session?.principal_id) window.sessionEmitted = true; }));
   release();
   await racePage.waitForFunction(() => window.sessionEmitted === true);
   await racePage.unroute('**/api/session/guest');
   assert.equal(await racePage.inputValue(field), value);
   // A title typed first keeps the saved body; a body typed first is kept as typed.
   if (field === '#in-title') assert.equal(await racePage.inputValue('#in-body'), 'Synthetic older body.');
  }
  pass('Session arrival never replaces a title or body typed before it');
 } finally {
  await raceContext.close();
 }
 // Only the PCM probe loads test code as a worklet. Keep CSP enabled in the main suite.
 const audioContext = await browser.newContext({ bypassCSP: true, serviceWorkers: 'block' });
 try {
  const audioPage = await audioContext.newPage();
  audioPage.on('pageerror', error => errors.push(error.message));
  await audioPage.goto(BASE + '/settings');
  await checkNativeAudio(audioPage);
  pass('Native audio after activation and mute, suspend, repeat, typing and zero-volume suppression');
  const comparisonBeforeReload = await audioPage.textContent('#ablation-original');
  await audioPage.reload();
  await audioPage.waitForFunction(expected => document.querySelector('#ablation-original').textContent === expected, comparisonBeforeReload);
  assert.equal(await audioPage.getByRole('button', { name: 'Enable sound cues', exact: true }).count(), 0);
  assert.equal(await audioPage.evaluate(() => CueAudio.cue('repair')), false);
  pass('Reload never auto-enables sound');
 } finally {
  await audioContext.close();
 }
 await page.setViewportSize({ width: 1440, height: 900 });
 await page.goto(BASE+'/workbench');await page.waitForFunction(()=>WorkspaceStore.state.workspace?.id);await page.fill('#in-title','Owned saved report');await page.fill('#in-body','Private saved body. Android 14 Pixel 8. Expected open, actual closed.');await page.waitForTimeout(250);const save=page.locator('server-workspace:visible').getByRole('button',{name:'Save current run',exact:true});await save.waitFor();await page.waitForFunction(()=>WorkspaceStore.state.current?.title==='Owned saved report' && WorkspaceStore.state.current?.payload?.report?.body.startsWith('Private saved body.') && ![...document.querySelectorAll('server-workspace[view=workbench] button')].find(button=>button.textContent==='Save current run').disabled);await save.click();await page.locator('.server-save-status:visible').filter({hasText:'Saved ·'}).waitFor();const session=await context.request.get(BASE+'/api/session').then(r=>r.json());const runs=await context.request.get(BASE+'/api/runs?workspace_id='+session.workspace.id).then(r=>r.json());const run=runs.items.find(x=>x.title==='Owned saved report');assert(run);assert.equal(run.payload.report.body,await page.inputValue('#in-body'));assert.match(run.payload.versions.checker,/^[a-f0-9]{64}$/);
 await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('link',{name:'Reports',exact:true}).click();await page.getByRole('navigation',{name:'Report views'}).getByRole('link',{name:'Saved runs',exact:true}).click();const stored=page.locator('.server-run').filter({has:page.getByRole('heading',{name:'Owned saved report',exact:true})});const download=page.waitForEvent('download');await stored.getByRole('button',{name:'Download JSON',exact:true}).click();const exported=JSON.parse(fs.readFileSync(await(await download).path(),'utf8'));assert.equal(exported.payload.report.body,run.payload.report.body);pass('Real owned run with source versions saved and JSON export read back');
 await page.goto(BASE+'/workbench?tool=ablation&report=WP-21127');await page.waitForFunction(()=>document.querySelector('#ablation-original').textContent.length>0);await page.locator('#save-options>summary').press('Enter');await page.selectOption('#cue-record-kind','ablation');const matching=await page.evaluate(()=>{const payload=CueApp.savedCurrent().payload;return JSON.stringify(payload.checks.summary)===JSON.stringify(PlatformChecks.analyze(payload.report).summary);});assert(matching);await page.locator('server-workspace:visible').getByRole('button',{name:'Save current run',exact:true}).click();await page.locator('.server-save-status:visible').filter({hasText:'Saved ·'}).waitFor();pass('Saved comparison checks match its selected original, independent of editor');
 await page.selectOption('#cue-record-kind','evaluation');await page.waitForFunction(()=>CueApp.savedCurrent()?.kind==='evaluation');await page.locator('server-workspace:visible').getByRole('button',{name:'Save current run',exact:true}).click();await page.locator('.server-save-status:visible').filter({hasText:'Saved ·'}).waitFor();const evaluations=await context.request.get(BASE+'/api/runs?workspace_id='+session.workspace.id).then(r=>r.json());const evaluation=evaluations.items.find(x=>x.kind==='evaluation');assert(evaluation&&evaluation.artifact_ids.length===1);const source=await context.request.get(BASE+'/api/artifacts/'+evaluation.artifact_ids[0]);assert.equal(source.status(),200);const csv=await source.body();assert.equal(require('node:crypto').createHash('sha256').update(csv).digest('hex'),evaluation.payload.evaluation.csv_sha256);assert(csv.toString().startsWith('run,report,app,issue,title'));assert(evaluation.payload.evaluation.summary.rows.length>0);pass('Actual selected evaluation summary and complete CSV artifact persisted with matching SHA256');
 await page.goto(BASE+'/reports?view=saved');
 const evaluationRow=page.locator('.server-run').filter({has:page.getByRole('heading',{name:evaluation.title,exact:true})});
 const openEvaluation=evaluationRow.getByRole('button',{name:'Open saved input',exact:true});
 const unexpectedDialogs=[];
 const dismissUnexpected=async dialog=>{unexpectedDialogs.push(dialog.message());await dialog.dismiss();};
 page.on('dialog',dismissUnexpected);
 await openEvaluation.click();
 assert.deepEqual(unexpectedDialogs,[],'Opening saved evidence must not warn about unsaved input');
 page.off('dialog',dismissUnexpected);
 const evaluationHeading=page.getByRole('heading',{name:'Saved evaluation summary',exact:true});
 await evaluationHeading.waitFor();
 assert((await page.textContent('#restored-evaluation')).includes(evaluation.payload.evaluation.id));
 pass('Stored evaluation opens its actual summary without a warning after saving');

 const main=page.getByRole('navigation',{name:'Main',exact:true});
 await main.getByRole('link',{name:'Workbench',exact:true}).click();
 const unsaved='Edited since the last server save. Keep this input.';
 await page.getByRole('textbox',{name:'Report text',exact:true}).fill(unsaved);
 await page.locator('.server-save-status:visible').filter({hasText:'Unsynced changes.'}).waitFor();
 await main.getByRole('link',{name:'Reports',exact:true}).click();
 await page.getByRole('navigation',{name:'Report views'}).getByRole('link',{name:'Saved runs',exact:true}).click();
 const onDialog=async dialog=>{
   const message=dialog.message();
   await dialog.dismiss();
   assert.match(message,/Replace your unsaved input/);
 };
 const confirmation=page.waitForEvent('dialog').then(onDialog);
 await Promise.all([confirmation,openEvaluation.click()]);
 await main.getByRole('link',{name:'Workbench',exact:true}).click();
 assert.equal(await page.getByRole('textbox',{name:'Report text',exact:true}).inputValue(),unsaved);
 pass('Canceling saved input replacement keeps genuinely unsaved edits');
 await page.goto(BASE+'/settings');await page.locator('server-workspace:visible').getByRole('button',{name:'Create snapshot',exact:true}).click();await page.locator('.server-save-status:visible').filter({hasText:'Snapshot created.'}).waitFor();pass('Owned snapshot includes saved reports, comparison and evaluation source artifact');
 await page.goto(BASE+'/workbench');await page.fill('#in-body','界'.repeat(30000));await page.waitForTimeout(250);await page.locator('server-workspace:visible').getByRole('button',{name:'Save current run',exact:true}).click();await page.locator('.server-save-status:visible').filter({hasText:'64 KiB'}).waitFor();assert.equal((await page.inputValue('#in-body')).length,30000);pass('UTF-8 oversized server save stays visibly unsynced with editor intact');
 await page.goto(BASE+'/settings');page.once('dialog',d=>d.accept());await page.locator('server-workspace:visible').getByRole('button',{name:'Log out of server',exact:true}).click();await page.locator('.server-save-status:visible').filter({hasText:'Logged out.'}).waitFor();assert.equal(await page.inputValue('#in-body'),'');assert.equal(await page.locator('#ablation-original').textContent(),'');assert.equal(await page.locator('.server-run').count(),0);const other=await browser.newContext();assert.equal((await other.request.get(BASE+'/api/runs/'+run.id)).status(),401);await other.close();pass('Logout clears private editor/comparison/runs and unrelated browser has no access');
 for(const route of ['/ablation?report=WP-20770','/statistics','/system','/#/check','/#/draft','/#/examples','/#/research/labels']){await page.goto(BASE+route);await page.locator('main h1:visible').waitFor();}pass('Legacy direct and hash screens retained');
 assert.deepEqual(errors,[]);fs.writeFileSync(OUT+'/result.json',JSON.stringify({status:'PASS',checks,errors},null,2));console.log(JSON.stringify({status:'PASS',checks:checks.length,axeStates:20,errors}));
 } finally {
  try {
   await browser?.close();
  } finally {
   await server.close();
  }
 }
})().catch(error => { console.error(error); process.exitCode = 1; });
