// End-to-end browser test of docs/index.html with a fake AI and a fake shared store, served over http so
// browser storage works. Covers: the owner running a pilot and labelling, a guest who can't save to the
// shared store (their labels must survive a reload), and the standalone page (GitHub Pages) on a phone in dark mode.
// Needs Playwright: npm install && npx playwright install chromium && npm run test:e2e
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const http = require('http');
const built = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
const mock = (mode) => `<script>
window.__calls=0;
const mockDb=(readOnly)=>{const S=new Map();const L=[];const notify=()=>L.forEach(f=>f());
 const parent=p=>p.split('/').slice(0,-1).join('/');
 const snapDoc=(p)=>({id:p.split('/').pop(),exists:S.has(p),data:()=>S.get(p),metadata:{fromCache:false,hasPendingWrites:false}});
 const deny=()=>Promise.reject({code:'invalid_argument',message:'below minimum level'});
 const doc=(p)=>({id:p.split('/').pop(),path:p,get:async()=>snapDoc(p),set:async(d)=>{if(readOnly)return deny();S.set(p,JSON.parse(JSON.stringify(d)));setTimeout(notify,5)},update:async(d)=>{if(readOnly)return deny();if(!S.has(p))throw{code:'invalid_argument'};S.set(p,Object.assign({},S.get(p),d));setTimeout(notify,5)},delete:async()=>{if(readOnly)return deny();S.delete(p);setTimeout(notify,5)},onSnapshot:(n)=>{const f=()=>n(snapDoc(p));L.push(f);setTimeout(f,5);return()=>{}}});
 const coll=(c,ord)=>({path:c,doc:(id)=>doc(c+'/'+id),orderBy:(f,d)=>coll(c,[f,d]),limit:()=>coll(c,ord),get:async()=>q(c,ord),onSnapshot:(n)=>{const f=()=>n(q(c,ord));L.push(f);setTimeout(f,5);return()=>{}}});
 const q=(c,ord)=>{let docs=[...S.keys()].filter(k=>parent(k)===c).map(snapDoc);if(ord){docs.sort((a,b)=>String(a.data()[ord[0]]).localeCompare(String(b.data()[ord[0]]))*(ord[1]==='desc'?-1:1))}return{docs,size:docs.length,empty:!docs.length,docChanges:()=>[],metadata:{fromCache:false,hasPendingWrites:false}}};
 window.__S=S; return {doc,collection:(c)=>coll(c)}};
const MODE='${mode}';
if(MODE!=='none'){const DB=mockDb(MODE==='guest');
window.claude={use:async(n)=>{
 if(n==='sample'){const f=async(input,opts)=>{window.__calls++;await new Promise(r=>setTimeout(r,window.__delay || 10));
   if(MODE==='apifail'&&!window.__fixed)throw{code:'rate_limited'};
   if((MODE==='broken'||(MODE==='flaky'&&window.__calls%3===0))&&!window.__fixed)return{text:'Sorry, I cannot help with that.',truncated:false,modelTierApplied:opts.modelTier};
   const body=(input.split('<<<')[1]||'');const steps=/\\n\\s*(\\d+[.)]|-)\\s/.test(body);const ver=/\\d+\\.\\d+/.test(body);
   const a={task_impact:/crash|can't|cannot|unable|skips/i.test(input)?'blocks_task':'slows_task',evidence:steps?'actionable':'needs_more_evidence',missing:[...(steps?[]:['talkback_steps']),...(ver?[]:['app_version'])],reason:'Mock reason.',ask_reporter:steps?'':'What steps did you take with TalkBack on?'};
   return{text:JSON.stringify(a),truncated:false,modelTierApplied:opts.modelTier}};return f}
 if(n==='user')return{me:async()=>({id:MODE==='guest'?'u_guest':'u_me',name:MODE==='guest'?'Guest':'Anirudh',isOwner:MODE!=='guest'}),profiles:async(ids)=>Object.fromEntries([].concat(ids).map(i=>[i,{id:i,name:''}])),isOwner:async()=>window.__holdLabel?new Promise(resolve=>window.__releaseLabel=()=>resolve(true)):MODE!=='guest'};
 if(n==='downloads'&&MODE==='heldready')return new Promise(resolve=>window.__releaseReady=()=>resolve({save:async()=>{window.__downloadCalls=(window.__downloadCalls||0)+1;}}));
 if(n==='downloads'&&MODE==='rejectdownload')return {save:()=>new Promise((resolve,reject)=>window.__rejectDownload=()=>reject(Error('deliberate rejection')))};
 if(n==='db')return DB;
 return null}};}
</script>`;
const go = async (page, hash) => { await page.evaluate((x) => { location.hash = x; }, hash); await page.waitForTimeout(80); };
const openArchivedDetails = async (page) => {
  const summary = page.locator('#archived-details:not([open]) > summary');
  if (await summary.isVisible()) await summary.press('Enter');
};
const wrap = (mode) => built.replace('<head>', '<head>' + mock(mode));
const server = http.createServer((req, res) => {
  // the page's own files (fonts, icons, manifest, service worker), served as GitHub Pages would
  const TYPES = { woff2: 'font/woff2', ttf: 'font/ttf', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json', js: 'text/javascript' };
  const own = req.url.match(/^\/([\w-]+\.(woff2|ttf|svg|png|webmanifest|js))$/);
  if (own && fs.existsSync(path.join(__dirname, '../docs', own[1]))) { res.writeHead(200, { 'content-type': TYPES[own[2]] }); res.end(fs.readFileSync(path.join(__dirname, '../docs', own[1]))); return; }
  const mode = (req.url.match(/mode=(\w+)/) || [, 'owner'])[1]; res.writeHead(200, { 'content-type': 'text/html' }); res.end(wrap(mode)); });
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port + '/?mode=';
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const errors = [];
  const watch = (page, tag) => { page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(tag + ' console: ' + m.text()); }); };
  const block = async (ctx) => { await ctx.route('https://fonts.googleapis.com/**', r => r.abort()); await ctx.route('https://fonts.gstatic.com/**', r => r.abort()); };

  // Long report consent is checked against the owned fake provider, never an external model.
  {
    const ctx = await browser.newContext(); const page = await ctx.newPage(); watch(page, 'long-report-consent');
    await page.goto(base + 'owner#/check');
    const body = 'TalkBack report. ' + 'Local log entry. '.repeat(400);
    await page.fill('#in-body', body); await go(page, '#/draft');
    page.once('dialog', dialog => dialog.dismiss()); await page.click('#btn-triage');
    await page.waitForFunction(() => document.querySelector('#triage-status').textContent.includes('cancelled'));
    if (await page.evaluate(() => window.__calls) !== 0 || await page.inputValue('#in-body') !== body) errors.push('long-report-consent: cancellation sent data or changed original');
    page.once('dialog', dialog => dialog.accept()); await page.click('#btn-triage');
    await page.waitForFunction(() => document.querySelector('#triage-status').textContent.startsWith('Done.'));
    if (await page.evaluate(() => window.__calls) !== 1 || !/first 6,000 characters/.test(await page.textContent('#triage-status')) || await page.inputValue('#in-body') !== body) errors.push('long-report-consent: accepted bounded request result was incorrect');
    console.log('[long-report-consent] cancel sends zero calls; explicit accept sends one bounded fake-provider request; original preserved');
    await ctx.close();
  }

  // ---- owner ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await block(ctx);
    const page = await ctx.newPage(); watch(page, 'owner');
    await page.goto(base + 'owner#/check'); await page.waitForTimeout(300);
    console.log('[owner] checklist:', await page.textContent('#chk-score'));
    await go(page, '#/draft');
    await page.click('#btn-compare'); await page.waitForFunction(() => document.querySelectorAll('.verdict').length === 2);
    console.log('[owner] compare:', await page.textContent('#triage-status'), '| struck lines:', await page.locator('.report .gone').count(), '| confidence shown:', await page.locator('text=Confidence').count());
    await page.screenshot({ path: path.join(__dirname, 'shot-check.png'), fullPage: true });
    await go(page, '#/research');
    await openArchivedDetails(page);
    await page.locator('#cond-opts input[value=no_steps]').check(); await page.locator('#cond-opts input[value=no_version]').check();
    console.log('[owner] planned:', await page.textContent('#run-calls'));
    await page.evaluate(()=>{window.__cueEvents=[];const original=CueAudio.cue;CueAudio.cue=e=>{__cueEvents.push(e);return original(e);};});
    await page.click('#btn-run');
    await page.waitForFunction(() => /Finished/.test(document.querySelector('#run-status').textContent), null, { timeout: 60000 });
    console.log('[owner] run:', await page.textContent('#run-status'));
    if(await page.evaluate(()=>__cueEvents.filter(e=>e==='evaluation').length)!==1)errors.push('evaluation: expected exactly one terminal cue');
    if(await page.evaluate(()=>__cueEvents.some(e=>e==='typing'||e==='progress')))errors.push('evaluation: progress emitted sound');
    // The finished bar fills its track, and it moves by transform, never by animating width (DESIGN.md motion rule).
    await page.waitForFunction(() => /^matrix\(1, 0, 0, 1/.test(getComputedStyle(document.querySelector('#run-bar')).transform), null, { timeout: 2000 }).catch(() => {}); // let the 200ms transition end
    const bar = await page.$eval('#run-bar', (i) => { const s = getComputedStyle(i), r = i.getBoundingClientRect(), t = i.parentElement.getBoundingClientRect(); return { tf: s.transform, tp: s.transitionProperty, full: Math.abs(r.width - t.width) < 1 }; });
    console.log('[owner] progress bar:', JSON.stringify(bar));
    if (!bar.full || !/^matrix\(1, 0, 0, 1/.test(bar.tf) || /width|all/.test(bar.tp)) errors.push('owner: progress bar is not a full scaleX transform without a width transition: ' + JSON.stringify(bar));
    console.log('[owner] finding:', (await page.textContent('#results')).match(/Exploratory[^.]*\.[^.]*\./)?.[0]);
    console.log('[owner] method saved:', await page.evaluate(() => [...window.__S.entries()].filter(([k]) => /^runs\/[^/]+$/.test(k)).map(([, v]) => v.method + '/' + v.status).join(',')));
    await page.screenshot({ path: path.join(__dirname, 'shot-pilot.png'), fullPage: false });
    await go(page, '#/research/labels');
    console.log('[owner] label set default:', await page.inputValue('#lab-set'), '| first report:', await page.textContent('#lab-card h2'));
    for (let i = 0; i < 2; i++) { await page.check('input[name=lab-evid][value=actionable]'); await page.check('input[name=lab-impact][value=blocks_task]'); await page.click('text=Save and next'); await page.waitForTimeout(80); }
    console.log('[owner] where:', await page.textContent('#lab-where'));
    await page.selectOption('#lab-cond', 'no_steps'); await page.waitForTimeout(50);
    console.log('[owner] no_steps version shows struck/removed text?', await page.locator('#lab-card .report').textContent().then(t => /Steps to reproduce/.test(t)));
    await page.check('input[name=lab-evid][value=needs_more_evidence]'); await page.check('input[name=lab-impact][value=blocks_task]'); await page.click('text=Save and next'); await page.waitForTimeout(80);
    const imp = JSON.stringify({ labels: { 'WP-20770': { impact: 'blocks_task', evidence: 'actionable' }, 'WP-20150': { impact: 'slows_task', evidence: 'actionable' }, 'WP-20770~no_steps': { impact: 'blocks_task', evidence: 'needs_more_evidence' } } });
    if (await page.isVisible('#btn-import')) throw new Error('rater import controls must be collapsed for a guest rater');
    await page.click('#combine-raters > summary');
    await page.fill('#imp-name', 'Second rater'); await page.fill('#imp-json', imp); await page.click('#btn-import'); await page.waitForTimeout(150);
    console.log('[owner] import:', await page.textContent('#lab-status'));
    const agreeText = (await page.textContent('#lab-agree')).replace(/\s+/g, ' ');
    console.log('[owner] agree:', agreeText.slice(0, 260));
    // across both versions the two raters used two categories, so kappa is defined (1.00 here)
    if (!/Enough to start reproducing100% agree · κ = 1\.00/.test(agreeText)) errors.push('two-category kappa should be 1.00: ' + agreeText.slice(0, 200));
    await go(page, '#/research'); await page.waitForTimeout(100);
    const agreeTable = await page.locator('caption:has-text("same version")').locator('xpath=..').textContent().catch(() => 'MISSING');
    for (const v of ['#/check', '#/draft', '#/examples', '#/research', '#/research/labels', '#/research/methods']) { await go(page, v); if (await page.evaluate(() => document.body.innerText.split('\n').some((l) => l.trim() === 'null'))) errors.push('stray "null" text on the ' + v + ' tab'); }
    console.log('[owner] agreement table:', agreeTable.replace(/\s+/g, ' ').slice(0, 300));
    // as filed, Claude and the people all said "enough to start reproducing": one category, so kappa is undefined, not 1.00
    if (!/As filed100% · κ undefined \(all labels in one category\) \(2\)/.test(agreeTable.replace(/\s+/g, ' '))) errors.push('one-category kappa should be shown as undefined: ' + agreeTable.replace(/\s+/g, ' ').slice(0, 300));
    await ctx.close();
  }

  // ---- imported labels retain rater identity and reject malformed files ----
  {
    const ctx = await browser.newContext(); await block(ctx);
    const page = await ctx.newPage(); watch(page, 'label-import');
    await page.goto(base + 'owner#label'); await page.waitForSelector('#btn-import', { state: 'attached' }); await page.click('#combine-raters > summary');
    const label = { impact: 'blocks_task', evidence: 'actionable' };
    const add = async (name, data) => {
      await page.fill('#imp-name', name); await page.fill('#imp-json', JSON.stringify(data));
      await page.click('#btn-import');
      await page.waitForFunction(() => !document.querySelector('#btn-import').disabled);
    };
    await add('Rater A', { tool: 'talkback-triage-pilot', version: 2, labels: { 'WP-20770': label } });
    await add('Rater-A', { tool: 'talkback-triage-pilot', version: 2, labels: { 'AP-6598': label } });
    const imported = await page.evaluate(() => [...window.__S.entries()].filter(([k]) => k.startsWith('labels/imported-')).map(([, v]) => v));
    if (imported.length !== 2 || !imported.some(v => v.labels['WP-20770']) || !imported.some(v => v.labels['AP-6598'])) errors.push('import: distinct rater names must retain both original label sets');
    await add('Timestamp rater', { tool: 'talkback-triage-pilot', version: 2, labels: { 'WP-20150': { ...label, at: '2026-11-14T12:00:00.000Z' } } });
    if (!/^Added 1 labels/.test(await page.textContent('#lab-status'))) errors.push('import: valid canonical timestamp must be accepted');
    for (const [name, data] of [
      ['Unknown version', { tool: 'talkback-triage-pilot', version: 999, labels: { 'WP-20770': label } }],
      ['Malformed key', { labels: { 'WP-20770~full~junk': label } }],
      ['Unknown report', { labels: { constructor: label } }],
      ['Invalid category', { labels: { 'WP-20770': { impact: 'constructor', evidence: 'actionable' } } }],
      ['Invalid date', { labels: { 'WP-20770': { ...label, at: '2026-02-31T12:00:00.000Z' } } }],
      ['Incomplete date', { labels: { 'WP-20770': { ...label, at: '2026' } } }],
      ['Rater A', { labels: { 'WP-20150': label } }],
    ]) {
      await add(name, data);
      if (/^Added /.test(await page.textContent('#lab-status'))) errors.push('import: must reject ' + name);
    }
    await ctx.close();
  }

  // ---- storage can become unavailable after a successful startup probe ----
  {
    const ctx = await browser.newContext(); await block(ctx);
    const page = await ctx.newPage(); watch(page, 'label-quota');
    await page.goto(base + 'guest#label'); await page.waitForSelector('input[name=lab-evid]');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === 'cuereport_guest_labels_v2') throw new DOMException('Full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    });
    await page.check('input[name=lab-evid][value=actionable]');
    await page.check('input[name=lab-impact][value=blocks_task]');
    await page.click('text=Save and next'); await page.waitForTimeout(100);
    if (!/isn't keeping|not saved|unavailable/i.test(await page.textContent('#lab-where'))) errors.push('label save: late quota failure must not claim local persistence');
    await ctx.close();
  }

  // ---- guest: can read but not write the page's store; labels must survive a reload ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] }); await block(ctx);
    const page = await ctx.newPage(); watch(page, 'guest');
    await page.goto(base + 'guest#label'); await page.waitForTimeout(300);
    await page.check('input[name=lab-evid][value=actionable]'); await page.check('input[name=lab-impact][value=slows_task]'); await page.click('text=Save and next'); await page.waitForTimeout(150);
    if (await page.evaluate(() => document.body.innerText.split('\n').some((l) => l.trim() === 'null'))) errors.push('stray "null" text on the guest label tab');
    console.log('[guest] after save:', await page.textContent('#lab-where'));
    await page.reload(); await page.waitForTimeout(300);
    await page.click('#btn-copy-labels'); await page.waitForTimeout(100);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    console.log('[guest] after reload, copied:', clip.slice(0, 160), '| status:', await page.textContent('#lab-status'));
    await ctx.close();
  }

  // Late replies must not reintroduce a report after editing or logging out.
  {
    const ctx = await browser.newContext(); const page = await ctx.newPage(); watch(page, 'stale-triage');
    await page.goto(base + 'owner#/draft'); await page.waitForTimeout(200);
    await page.evaluate(() => { window.__delay = 400; });
    await page.click('#btn-triage');
    await go(page, '#/check');
    await page.fill('#in-body', 'New report: expected Save, actual Button.');
    await page.waitForTimeout(600);
    if ((await page.textContent('#triage-out')).trim()) errors.push('stale-triage: late reply replaced edited report evidence');
    if (await page.isDisabled('#btn-triage')) errors.push('stale-triage: old request left the action disabled');
    await go(page, '#/draft');
    await page.click('#btn-triage');
    await page.evaluate(() => window.ProductSurface.profiles.logout());
    await page.waitForTimeout(600);
    if ((await page.textContent('#triage-out')).trim()) errors.push('stale-triage: late reply reappeared after session reset');
    if ((await page.inputValue('#in-body')).trim()) errors.push('stale-triage: report survived session reset');
    console.log('[stale-triage] edit and logout discard delayed replies; actions recover');
    await ctx.close();
  }
  // ---- standalone file (no Claude) and phone + dark ----
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' }); await block(ctx);
    const page = await ctx.newPage(); watch(page, 'standalone');
    await page.goto(base + 'none#/check'); await page.waitForTimeout(400);
    console.log('[standalone] overflow px:', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
    await page.screenshot({ path: path.join(__dirname, 'shot-mobile-dark.png') });
    await go(page, '#/research'); await page.waitForTimeout(100);
    console.log('[standalone] results:', (await page.textContent('#results')).slice(0, 120));
    await go(page, '#/research/labels'); await page.waitForTimeout(100);
    console.log('[standalone] label overflow px:', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth));
    await page.screenshot({ path: path.join(__dirname, 'shot-mobile-label.png') });
    await ctx.close();
  }
  // ---- error states: unreadable AI replies (all, or some) and an API failure ----
  for (const mode of ['broken', 'flaky']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(); watch(page, mode);
    await page.goto(base + mode + '#pilot'); await page.waitForTimeout(300);
    await openArchivedDetails(page);
    await page.click('#btn-run');
    await page.waitForFunction(() => /Finished|stopped|calls finished/i.test(document.querySelector('#run-status').textContent), null, { timeout: 60000 });
    const st = await page.textContent('#run-status'), prog = await page.textContent('#run-progress');
    console.log('[' + mode + '] run:', st, '| progress:', prog);
    if (!/Finished with failures/.test(st)) errors.push(mode + ': a run with failed calls was reported as finished cleanly: ' + st);
    if (!(await page.isVisible('#btn-resume'))) errors.push(mode + ': Finish this run is hidden although calls failed');
    if (mode === 'broken' && !/^0 of \d+ calls answered · \d+ failed/.test(prog)) errors.push('broken: progress counts errors as answers: ' + prog);
    if (mode === 'flaky' && !/^[1-9]\d* of \d+ calls answered · [1-9]\d* failed/.test(prog)) errors.push('flaky: progress wrong: ' + prog);
    // the failures were temporary: retrying finishes the run
    if (!(await page.isVisible('#btn-resume'))) { await ctx.close(); continue; }
    await page.evaluate(() => { window.__fixed = true; });
    await page.click('#btn-resume');
    await page.waitForFunction(() => /^Finished: /.test(document.querySelector('#run-status').textContent), null, { timeout: 60000 });
    const after = await page.textContent('#run-progress');
    console.log('[' + mode + '] after retry:', after, '| resume visible:', await page.isVisible('#btn-resume'));
    const m = after.match(/^(\d+) of (\d+) calls answered/);
    if (!m || m[1] !== m[2] || /failed/.test(after) || (await page.isVisible('#btn-resume'))) errors.push(mode + ': retry did not complete the run: ' + after);
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(); watch(page, 'apifail');
    await page.goto(base + 'apifail#/check'); await page.waitForTimeout(300);
    await go(page, '#/draft');
    await page.click('#btn-triage');
    await page.waitForFunction(() => document.querySelector('#triage-status').classList.contains('err'));
    const st = await page.textContent('#triage-status');
    console.log('[apifail] triage:', st);
    if (!/Too many Claude calls/.test(st)) errors.push('apifail: API failure not explained: ' + st);
    await go(page, '#/research'); await openArchivedDetails(page); await page.click('#btn-run');
    await page.waitForFunction(() => document.querySelector('#run-status').classList.contains('err'), null, { timeout: 30000 });
    const rs = await page.textContent('#run-status');
    console.log('[apifail] run:', rs, '| resume visible:', await page.isVisible('#btn-resume'));
    if (!/Finish this run/.test(rs) || !(await page.isVisible('#btn-resume'))) errors.push('apifail: run failure offers no way to continue: ' + rs);
    await ctx.close();
  }

  for(const mode of ['heldready','rejectdownload']){
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'export-'+mode);
    await page.goto(base+mode+'#/draft');await page.waitForTimeout(200);
    await page.evaluate(()=>{window.__blobExports=0;const original=URL.createObjectURL;URL.createObjectURL=value=>{__blobExports++;return original.call(URL,value);};});
    await page.click('#btn-dl-tpl');
    await page.waitForFunction(name=>typeof window[name]==='function',mode==='heldready'?'__releaseReady':'__rejectDownload');
    await page.evaluate(()=>{ProductSurface.reset();if(window.__S)__S.set('runs/private-late-capability',{created:'2026-11-16',status:'done',conds:['full'],scope:'all',method:2});});
    await page.evaluate(name=>window[name](),mode==='heldready'?'__releaseReady':'__rejectDownload');await page.waitForTimeout(150);
    if(await page.evaluate(()=>window.__downloadCalls||window.__blobExports))errors.push('export-'+mode+': old private draft downloaded after reset');
    if(mode==='heldready'&&await page.locator('#run-pick option[value=private-late-capability]').count())errors.push('heldready: stale initial capability installed old subscriptions');
    console.log('[export-'+mode+'] no post-reset provider call, Blob fallback or old capability subscription');await ctx.close();
  }
  {
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'stale-label');
    await page.goto(base+'owner#/research/labels');await page.waitForTimeout(200);await page.evaluate(()=>{window.__holdLabel=true;});
    await page.click('#combine-raters > summary');await page.fill('#imp-name','Private held rater');await page.fill('#imp-json',JSON.stringify({labels:{'WP-20770':{impact:'blocks_task',evidence:'actionable'}}}));
    await page.click('#btn-import');await page.waitForFunction(()=>typeof window.__releaseLabel==='function');await page.evaluate(()=>ProductSurface.reset());await page.evaluate(()=>__releaseLabel());await page.waitForTimeout(100);
    if(await page.evaluate(()=>[...__S.keys()].some(k=>k.startsWith('labels/imported-'))))errors.push('stale-label: label DB write began after reset');
    if((await page.textContent('#lab-agree')).includes('Private held rater')||(await page.textContent('#lab-status')).includes('Private held rater'))errors.push('stale-label: old rater returned to UI');
    console.log('[stale-label] held ownership result cannot write or display old import');await ctx.close();
  }
  {
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'stale-file');
    await page.goto(base+'none#/check');await page.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){const file=this;return new Promise(resolve=>window.__releaseFile=async()=>resolve(await original.call(file)));};});
    await page.setInputFiles('#report-file',{name:'private.csv',mimeType:'text/csv',buffer:Buffer.from('title,body\nPrivate staged title,Private staged body')});await page.waitForFunction(()=>typeof window.__releaseFile==='function');await page.evaluate(()=>ProductSurface.reset());await page.evaluate(()=>__releaseFile());await page.waitForTimeout(100);
    if(await page.locator('#report-row option').count()||await page.locator('#report-map select').count()||(await page.textContent('#report-row-preview')).trim())errors.push('stale-file: old CSV rows/preview/map returned after reset');
    if(!(await page.isDisabled('#report-load')))errors.push('stale-file: old record load action enabled');console.log('[stale-file] pending file read cannot restore staged private collection');await ctx.close();
  }
  {
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'auxiliary-reset');
    await page.goto(base+'none#/check');await page.fill('#in-title','Private auxiliary draft');await page.fill('#in-body','Private auxiliary body');await go(page,'#/draft');
    await page.click('#pwa-share');await page.evaluate(()=>{Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:()=>new Promise((resolve,reject)=>window.__rejectShare=()=>reject(Error('held copy rejection')))});});await page.click('#share-copy');await page.evaluate(()=>ProductSurface.reset());await page.evaluate(()=>__rejectShare());await page.waitForTimeout(50);
    if((await page.textContent('#launch-content')).trim()||await page.locator('#share-text').count())errors.push('auxiliary-reset: private share text or callbacks survived');
    await page.evaluate(()=>PortableWorkspace.review({schema:1,profileName:'Private backup owner',entries:[{name:'Private backup',value:{version:1,title:'Private title',body:'Private body'}}]}));
    await page.fill('#backup-passphrase','private disposable passphrase');await page.fill('#restore-password','private restore password');await page.evaluate(()=>ProductSurface.reset());
    if(await page.inputValue('#backup-passphrase')||await page.inputValue('#restore-password')||(await page.textContent('#backup-preview')).trim()||!(await page.isDisabled('#backup-commit')))errors.push('auxiliary-reset: decrypted backup/passphrases survived');
    await page.locator('.local-work:not([open]) > summary').press('Enter');
    if (await page.getByRole('button', { name: 'Cloud sync', exact: true }).count() || await page.locator('#cloud-email, #cloud-password').count()) errors.push('legacy workspace: public tools still expose cloud sign-in');
    console.log('[auxiliary-reset] share callbacks and backup plaintext/passphrases clear; original files retained');await ctx.close();
  }
  for(const route of ['ablation','research/labels']){
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'copy-reset-'+route);
    await page.goto(base+'none#/check');await page.fill('#in-body','Private copy body with TalkBack steps.\n1. Open report');await go(page,'#/'+route);
    await page.evaluate(()=>{Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:()=>new Promise((resolve,reject)=>window.__rejectCopy=()=>reject(Error('held rejection')))});});
    await page.click(route==='ablation'?'#ablation-copy':'#btn-copy-labels');await page.evaluate(()=>ProductSurface.reset());await page.evaluate(()=>__rejectCopy());await page.waitForTimeout(100);
    if(await page.locator('.copybox').count()||(await page.textContent('#ablation-diff')).trim())errors.push('copy-reset-'+route+': private copy fallback or diff survived');console.log('[copy-reset-'+route+'] late rejection cannot recreate copybox or private removed lines');await ctx.close();
  }
  // A provider that ignores cancellation must not repopulate private runs after logout.
  {
    const ctx=await browser.newContext(),page=await ctx.newPage();watch(page,'stale-batch');
    await page.goto(base+'owner#/research');await page.waitForTimeout(200);
    await page.evaluate(()=>{window.__delay=450;});
    await openArchivedDetails(page);
    await page.click('#btn-run');await page.waitForFunction(()=>window.__calls>0);
    const run=await page.inputValue('#run-pick');
    await page.evaluate(()=>ProductSurface.profiles.logout());await page.waitForTimeout(700);
    if(await page.locator('#run-pick option[value="'+run+'"]').count())errors.push('stale-batch: old run returned after logout');
    if((await page.textContent('#run-status')).trim())errors.push('stale-batch: old terminal status returned after logout');
    if(await page.evaluate(()=>WorkspaceStore.state.current!==null))errors.push('stale-batch: private save evidence survived logout');
    console.log('[stale-batch] ignored-abort reply cannot restore private run/status/save state');await ctx.close();
  }
  await browser.close(); server.close();
  console.log('\nERRORS:', errors.length ? errors.join('\n') : 'none');
  process.exitCode = errors.length ? 1 : 0;
})();
