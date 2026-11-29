const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),docs=path.join(root,'docs'),table='cuereport'.replaceAll('-','_')+'_workspaces',user='00000000-0000-0000-0000-00000000000a',token='owned-fixture-token-memory-only';
let base,row=null,hold=false,releaseRead,reads=0,writes=0,browser;
const calls=[];const json=(res,status,data)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
const server=http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://local');let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null;
if(url.pathname.startsWith('/auth/')||url.pathname.startsWith('/rest/')){calls.push({method:req.method,path:url.pathname,auth:req.headers.authorization});assert.equal(req.headers.apikey,'publishable-owned-fixture');}
if(url.pathname==='/auth/v1/token'){assert.equal(body.email,'cloud@example.test');assert.equal(req.headers.authorization,undefined);return json(res,200,{access_token:token,user:{id:user,email:body.email}});}
if(url.pathname==='/auth/v1/logout'){assert.equal(req.headers.authorization,'Bearer '+token);res.writeHead(204).end();return;}
if(url.pathname==='/rest/v1/'+table){assert.equal(req.headers.authorization,'Bearer '+token);
if(req.method==='GET'){reads++;assert.equal(url.searchParams.get('user_id'),'eq.'+user);assert.equal(url.searchParams.get('limit'),'2');if(hold){hold=false;await new Promise(r=>releaseRead=r);}return json(res,200,row?[row]:[]);}
if(req.method==='POST'){assert.equal(body.user_id,user);if(row)return json(res,409,{});row=body;writes++;return json(res,201,[row]);}
if(req.method==='PATCH'){assert.equal(url.searchParams.get('user_id'),'eq.'+user);if(!row||url.searchParams.get('revision')!=='eq.'+row.revision)return json(res,200,[]);assert.equal(body.revision,row.revision+1);row={...row,...body};writes++;return json(res,200,[row]);}}
const file=path.join(docs,url.pathname==='/'?'index.html':url.pathname);const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};let bytes=fs.readFileSync(file);if(file.endsWith('index.html'))bytes=Buffer.from(bytes.toString().replace('</head>',`<meta name="workspace-sync-origin" content="${base}"><meta name="workspace-sync-public-key" content="publishable-owned-fixture"></head>`));res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}).end(bytes);
}catch(error){json(res,500,{error:error.message});}});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
  const context = await browser.newContext({serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/#/app');
  await page.evaluate(async origin => {
    await ProductSurface.profiles.signup('CloudAlice', 'owned local password');
    await ProductSurface.profiles.save('保存', {version:1, title:'保存', body:'VoiceOver says “ボタン”'});
    window.testCloud = new PortableSync.SupabaseRlsProvider(origin, 'publishable-owned-fixture', 'cuereport');
  }, base);
  assert.equal(await page.getByRole('button', {name:'Cloud sync', exact:true}).count(), 0);
  assert.equal(await page.locator('#cloud-connect').count(), 0);
  assert.deepEqual(calls, []);

  await page.evaluate(() => testCloud.signIn('cloud@example.test', 'owned cloud password'));
  assert.equal(reads, 0);
  assert.equal(writes, 0);
  const inserted = await page.evaluate(() => testCloud.sync(PortableWorkspace.capture()));
  assert.equal(inserted.revision, 1);
  assert.equal(row.data.entries[0].name, '保存');
  const original = JSON.stringify(row);

  const conflict = await page.evaluate(async () => {
    const profiles = ProductSurface.profiles;
    await profiles.save('second', profiles.list()[0].value);
    return testCloud.sync(PortableWorkspace.capture());
  });
  assert.equal(conflict.conflict, true);
  assert.equal(JSON.stringify(row), original);
  assert.equal(conflict.remote.data.entries[0].name, '保存');
  assert.equal(await page.evaluate(() => ProductSurface.profiles.list().length), 2);

  const update = await page.evaluate(revision => testCloud.write(PortableWorkspace.capture(), revision), conflict.remote.revision);
  assert.equal(update.revision, 2);
  assert.equal(row.data.entries.length, 2);
  const deletion = await page.evaluate(() => testCloud.deleteRemote(2));
  assert.equal(deletion.revision, 3);
  assert.equal(typeof row.deleted_at, 'string');
  assert.deepEqual(row.data, {});
  assert.equal(await page.evaluate(() => ProductSurface.profiles.list().length), 2);
  await page.evaluate(() => testCloud.logout());
  await assert.rejects(page.evaluate(() => testCloud.read()), /Sign in/);

  await page.evaluate(() => testCloud.signIn('cloud@example.test', 'owned cloud password'));
  hold = true;
  const oldReads = reads;
  const lateRead = page.evaluate(() => testCloud.read()).then(
    () => false, () => true
  );
  await page.waitForFunction(() => testCloud.controllers.size > 0);
  while (reads === oldReads) await new Promise(resolve => setTimeout(resolve, 10));
  await page.evaluate(() => { ProductSurface.profiles.logout(); testCloud.logoutLocal(); });
  releaseRead();
  assert.equal(await lateRead, true);
  assert.equal(await page.evaluate(() => ProductSurface.profiles.current()), null);
  assert.equal(await page.evaluate(secret => Object.values(localStorage).some(value => value.includes(secret)), token), false);
  assert.deepEqual(errors, []);
  console.log('Public cloud form absent; owned HTTP fixture passed authentication, insert, conflict, revision-checked update, deletion, disconnect, stale-read cancellation and memory-only session. Writes: ' + writes);
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
})().catch(async error => {
  console.error(error);
  releaseRead?.();
  await browser?.close();
  server.close();
  process.exit(1);
});
