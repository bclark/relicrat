import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&!['3000','3010','8000','56742'].includes(new URL(base).port),'Use a disposable loopback stack');
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});});
after(async()=>{await browser?.close();});

async function fixture(t,width){
 const context=await browser.newContext({viewport:{width,height:1050}});
 t.after(()=>context.close());
 const post=async(path,data)=>{const response=await context.request.post(`${base}/api/v1/${path}`,{headers:{Origin:base},data});assert.ok(response.ok(),await response.text());return response.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});
 const box=await post('storage-locations',{name:`Synthetic contents ${width} ${randomUUID().slice(0,8)}`});
 const create=async(data)=>{const copy=await post('inventory',data);await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});return copy;};
 const get=async(path)=>{const response=await context.request.get(`${base}/api/v1/${path}`);assert.ok(response.ok(),await response.text());return response.json();};
 const page=await context.newPage();page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
 const open=async()=>{await page.goto(`${base}/?location=${box.id}`);await page.getByRole('button',{name:'Check contents',exact:true}).click();return page.getByRole('region',{name:'Check location contents',exact:true});};
 return {page,post,get,box,create,open,context,path:`storage-locations/${box.id}/audits`,key:`relicrat.audit-draft.v1:${box.id}`};
}

for(const width of [1440,390])test(`contents names, clickable wrapping labels and snapshot review at ${width}px`,async t=>{
 const f=await fixture(t,width),{page,post,get,box,create,path}=f;
 const longTitle='Synthetic adventures of the extraordinarily well travelled collector across the seven seas';
 const comic=await create({title:longTitle,collection_type:'comic',comic_details:{issue_number:'300'}});
 const second=await create({title:longTitle,collection_type:'comic',comic_details:{issue_number:'#301'}});
 const album=await create({title:'Synthetic album',collection_type:'record',record_details:{artist:'Synthetic artist'}});
 const duplicate=await create({title:'Synthetic album',collection_type:'record',record_details:{artist:'Synthetic artist'}});
 let audit=await f.open();
 const name=`${longTitle} #300`,checkbox=audit.getByRole('checkbox',{name,exact:true});
 await checkbox.waitFor();
 assert.ok((await page.locator(`#copy-row-${comic.id}`).innerText()).includes(name));
 await audit.getByRole('checkbox',{name:`${longTitle} #301`,exact:true}).waitFor();
 for(const copy of [album,duplicate])await audit.getByRole('checkbox',{name:`Synthetic artist — Synthetic album · Copy ${copy.id.slice(0,8)}`,exact:true}).waitFor();
 const label=checkbox.locator('..');await label.locator('span').click();assert.equal(await checkbox.isChecked(),true);
 await checkbox.focus();await page.keyboard.press('Space');assert.equal(await checkbox.isChecked(),false);
 const geometry=await label.evaluate(el=>{const a=el.querySelector('input').getBoundingClientRect(),b=el.querySelector('span').getBoundingClientRect(),c=el.getBoundingClientRect();return {gap:b.left-a.right,height:c.height,input:a.width,text:b.width,textHeight:b.height,lineHeight:parseFloat(getComputedStyle(el.querySelector('span')).lineHeight)};});
 assert.ok(geometry.gap>=8&&geometry.gap<=16);assert.ok(geometry.height>=44);assert.equal(geometry.input,20);
 if(width===390)assert.ok(geometry.textHeight>geometry.lineHeight,'Long names wrap');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.RELICRAT_SCREENSHOTS,`contents-${width}.png`),fullPage:true});}
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();
 await audit.getByRole('heading',{name:'Missing copies (4)',exact:true}).waitFor();
 assert.ok((await audit.innerText()).includes(name));
 const movements=await get(`inventory/${comic.id}/locations`);
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.deepEqual(await get(`inventory/${comic.id}/locations`),movements);
 await audit.getByRole('button',{name:`Resolve ${name}`,exact:true}).click();await audit.getByRole('heading',{name:`Resolve ${name}`,exact:true}).waitFor();
 await audit.getByRole('button',{name:'Leave unresolved',exact:true}).click();
 await audit.getByRole('button',{name:'Start a fresh check',exact:true}).click();
 await audit.getByRole('checkbox',{name,exact:true}).check();
 await post(`inventory/${comic.id}/details`,{title:comic.title,edition_label:null,expected_details_revision:0,expected_identification_revision:0,comic_details:{issue_number:'302'}});
 const added=await create({title:'New synthetic album',collection_type:'record',record_details:{artist:'New synthetic artist'}});
 await post(`inventory/${second.id}/location`,{storage_location_id:null,expected_storage_revision:1});
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();
 const changes=audit.getByRole('region',{name:'Review box changes'});await changes.waitFor();
 for(const text of [`${longTitle} #301`,`${longTitle} #302`,'New synthetic artist — New synthetic album'])assert.ok((await changes.innerText()).includes(text));
 await changes.getByRole('button',{name:'Review current checklist',exact:true}).click();
 assert.equal(await audit.getByRole('checkbox',{name:`${longTitle} #302`,exact:true}).isChecked(),false);
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();
 await post(`inventory/${added.id}/location`,{storage_location_id:null,expected_storage_revision:1});
 const response=page.waitForResponse(r=>r.url()===`${base}/api/v1/${path}`&&r.request().method()==='POST');
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();assert.equal((await response).status(),409);
 await audit.getByRole('region',{name:'Review box changes'}).waitFor();
 assert.equal((await get(`inventory/${comic.id}`)).storage_location_id,box.id);
});

// Reproduce the exact old digest (Python sort_keys=True) and the retained v1 shape.
function oldDraft(preview){
 const copies=preview.copies.map(({id,title,edition,storage_revision,title_is_description})=>({id,title:title_is_description?'Untitled copy':title,edition,storage_revision}));
 const canonical=JSON.stringify(copies.map(c=>({edition:c.edition,id:c.id,storage_revision:c.storage_revision,title:c.title})));
 return {copies,snapshot:createHash('sha256').update(canonical).digest('hex'),found:copies.map(copy=>copy.id),extras:['Synthetic retained extra'],extra:'Synthetic unfinished extra'};
}
for(const pending of ['none','not-saved','saved'])test(`old v1 draft with ${pending} pending submission survives without automatic save`,async t=>{
 const f=await fixture(t,390),{page,create,get,path,key}=f;
 await create({title:'Synthetic legacy series',collection_type:'comic',comic_details:{issue_number:'7'}});
 await create({title:'Synthetic legacy album',collection_type:'record',record_details:{artist:'Synthetic legacy artist'}});
 await create({description:'Synthetic description without a title',collection_type:'other'});
 await create({title:'Synthetic unchanged plain copy',collection_type:'other'});
 const preview=await get(path),draft=oldDraft(preview);
 let posts=0;
 if(pending==='saved')draft.found=[];
 if(pending!=='none')draft.pending={request_id:randomUUID(),snapshot:draft.snapshot,found_ids:draft.found,extras:draft.extras};
 const saved={id:draft.pending?.request_id,created_at:'2026-12-01T12:00:00Z',copies:draft.copies.map(c=>({...c,found:false})),extras:draft.extras,resolutions:{}};
 await page.addInitScript(({key,draft})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(draft));},{key,draft});
 await page.route(`**/api/v1/${path}`,async route=>{
  if(route.request().method()==='POST'){posts++;assert.deepEqual(route.request().postDataJSON(),draft.pending);if(pending==='saved'){await route.fulfill({json:saved});return;}}
  if(route.request().method()==='GET'&&pending==='saved'){await route.fulfill({json:{...preview,latest:saved}});return;}
  await route.continue();
 });
 let audit=await f.open();await audit.getByRole('button',{name:'Resume audit',exact:true}).waitFor();
 assert.equal(posts,0);
 assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),draft);
 await page.reload();await page.getByRole('button',{name:'Check contents',exact:true}).click();audit=page.getByRole('region',{name:'Check location contents',exact:true});
 await audit.getByRole('button',{name:'Resume audit',exact:true}).click();assert.equal(posts,0);
 if(pending==='none'){
  await audit.getByRole('checkbox',{name:'Synthetic legacy series #7',exact:true}).waitFor();
  assert.equal(await audit.getByRole('region',{name:'Review box changes'}).count(),0);
  assert.equal(await audit.getByRole('checkbox').count(),4);
  for(const checkbox of await audit.getByRole('checkbox').all())assert.equal(await checkbox.isChecked(),true);
  assert.equal(await audit.getByLabel('Extra item',{exact:true}).inputValue(),draft.extra);
  assert.ok((await audit.innerText()).includes(draft.extras[0]));
 }else{
  if(pending==='saved'){
   await audit.getByText(/Last checked/).click();
   await audit.getByRole('button',{name:'Resolve Synthetic legacy series',exact:true}).click();
   await audit.getByRole('heading',{name:'Resolve Synthetic legacy series',exact:true}).waitFor();
   await audit.getByRole('button',{name:'Leave unresolved',exact:true}).click();
  }
  const response=page.waitForResponse(r=>r.url()===`${base}/api/v1/${path}`&&r.request().method()==='POST');
  await audit.getByRole('button',{name:'Retry same audit',exact:true}).click();assert.equal((await response).status(),pending==='saved'?200:409);assert.equal(posts,1);
  if(pending==='saved'){
   await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
  }else{
   await audit.getByRole('checkbox',{name:'Synthetic legacy series #7',exact:true}).waitFor();
   assert.equal(await audit.getByRole('region',{name:'Review box changes'}).count(),0);
   await audit.getByRole('alert').filter({hasText:'This check was not saved. Your answers are kept. Review and save again.'}).waitFor();
   for(const checkbox of await audit.getByRole('checkbox').all())assert.equal(await checkbox.isChecked(),true);
   const retained=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);assert.deepEqual(retained.found,draft.found);assert.deepEqual(retained.extras,draft.extras);assert.equal(retained.extra,draft.extra);assert.equal(retained.pending,undefined);assert.equal(retained.snapshot,draft.snapshot);
  }
 }
});

test('past findings and Resolve use full names with codes only for visible duplicates',async t=>{
 const f=await fixture(t,390),{page,post,get,create,path}=f;
 const comic=await create({title:'Synthetic twins',collection_type:'comic',comic_details:{issue_number:'42'}});
 const twin=await create({title:comic.title,collection_type:'comic',comic_details:{issue_number:'42'}});
 const candidates=[],albumTitle=`Synthetic resolve album ${f.box.id.slice(0,8)}`;
 for(const artist of ['Synthetic ensemble','Synthetic ensemble','Another synthetic ensemble'])candidates.push(await post('inventory',{title:albumTitle,collection_type:'record',record_details:{artist}}));
 const audit=await f.open();
 await audit.getByRole('checkbox',{name:`Synthetic twins #42 · Copy ${twin.id.slice(0,8)}`,exact:true}).check();
 await audit.getByLabel('Extra item',{exact:true}).fill(albumTitle);await audit.getByRole('button',{name:'Add extra item',exact:true}).click();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();
 await audit.getByRole('heading',{name:'Missing copies (1)',exact:true}).waitFor();
 assert.equal(await audit.getByText(`Synthetic twins #42 · Copy ${comic.id.slice(0,8)}`,{exact:true}).count(),0);
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 const first=(await get(path)).latest;
 await audit.getByRole('button',{name:'Start a fresh check',exact:true}).click();
 for(const copy of [comic,twin])await audit.getByRole('checkbox',{name:`Synthetic twins #42 · Copy ${copy.id.slice(0,8)}`,exact:true}).check();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 await audit.getByText('Audit history',{exact:true}).click();await audit.getByRole('button',{name:/^Past audit.*1 found.*1 missing.*1 extra/}).click();
 await audit.getByRole('button',{name:'Resolve Synthetic twins #42',exact:true}).click();await audit.getByRole('heading',{name:'Resolve Synthetic twins #42',exact:true}).waitFor();
 await audit.getByRole('button',{name:'Leave unresolved',exact:true}).click();await audit.getByRole('button',{name:`Resolve ${albumTitle}`,exact:true}).click();
 const resolution=audit.getByRole('region',{name:'Resolve discrepancy'});
 await resolution.getByRole('button',{name:'Add as a new copy',exact:true}).click();
 assert.equal(await resolution.getByRole('option',{name:'Other finds',exact:true}).getAttribute('value'),'other');
 await resolution.getByRole('button',{name:'Match existing copy',exact:true}).click();
 await resolution.getByRole('button',{name:'Search inventory',exact:true}).click();
 const labels=candidates.map((copy,index)=>`${copy.record_details.artist} — ${albumTitle} · No assigned location${index<2?` · Copy ${copy.id.slice(0,8)}`:''}`);
 for(const name of labels)await resolution.getByRole('button',{name,exact:true}).waitFor();
 await resolution.getByRole('button',{name:labels[0],exact:true}).click();await resolution.getByText(`Assign ${labels[0]} to ${f.box.name}.`,{exact:true}).waitFor();
 await resolution.getByRole('button',{name:'Confirm match and assignment',exact:true}).click();await audit.getByText(`Resolved · Matched Synthetic ensemble — ${albumTitle} and assigned it to ${f.box.name}`,{exact:true}).waitFor();
 const stored=await get(`${path}/${first.id}`);assert.equal(stored.copies.find(c=>c.id===comic.id).found,false);assert.equal((await get(`inventory/${comic.id}`)).storage_revision,1);
});

for(const pending of [false,true])test(`a mixed legacy draft clears only a real title change with pending=${pending}`,async t=>{
 const f=await fixture(t,390),{page,create,post,get,key,path}=f;
 await create({title:'Legacy mixed series',collection_type:'comic',comic_details:{issue_number:'9'}});
 await create({title:'Legacy mixed album',collection_type:'record',record_details:{artist:'Legacy mixed artist'}});
 const untitled=await create({description:'Legacy mixed description',collection_type:'other'});
 await create({title:'Legacy mixed plain',collection_type:'other'});
 const draft=oldDraft(await get(path));
 if(pending)draft.pending={request_id:randomUUID(),snapshot:draft.snapshot,found_ids:draft.found,extras:draft.extras};
 let posts=0;
 page.on('request',request=>{if(request.method()==='POST'&&request.url()===`${base}/api/v1/${path}`){posts++;assert.deepEqual(request.postDataJSON(),draft.pending);}});
 await post(`inventory/${untitled.id}/details`,{title:'New explicit title',edition_label:null,expected_details_revision:0,expected_identification_revision:0});
 await page.addInitScript(({key,draft})=>localStorage.setItem(key,JSON.stringify(draft)),{key,draft});
 const audit=await f.open();await audit.getByRole('button',{name:'Resume audit',exact:true}).click();
 assert.equal(posts,0);
 if(pending){
  const response=page.waitForResponse(r=>r.url()===`${base}/api/v1/${path}`&&r.request().method()==='POST');
  await audit.getByRole('button',{name:'Retry same audit',exact:true}).click();assert.equal((await response).status(),409);assert.equal(posts,1);
 }
 const changes=audit.getByRole('region',{name:'Review box changes'});await changes.waitFor();
 assert.equal(await changes.getByRole('listitem').count(),1);assert.ok((await changes.innerText()).includes('New explicit title'));
 await changes.getByRole('button',{name:'Review current checklist',exact:true}).click();
 assert.equal(await audit.getByRole('checkbox',{name:'New explicit title',exact:true}).isChecked(),false);
 for(const name of ['Legacy mixed series #9','Legacy mixed artist — Legacy mixed album','Legacy mixed plain'])assert.equal(await audit.getByRole('checkbox',{name,exact:true}).isChecked(),true);
 const retained=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
 assert.deepEqual(retained.found,draft.found.filter(id=>id!==untitled.id));assert.deepEqual(retained.extras,draft.extras);assert.equal(retained.extra,draft.extra);
});

test('a snapshot-only naming change quietly keeps the checklist and proceeds to review',async t=>{
 const f=await fixture(t,390),{page,create,post,get,key,path}=f;
 const copy=await create({title:'Synthetic normalized issue',collection_type:'comic',comic_details:{issue_number:'7'}});
 const audit=await f.open();await audit.getByRole('checkbox',{name:'Synthetic normalized issue #7',exact:true}).check();
 const before=(await get(path)).snapshot;
 await post(`inventory/${copy.id}/details`,{title:copy.title,edition_label:null,expected_details_revision:0,expected_identification_revision:0,comic_details:{issue_number:'#7'}});
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 assert.equal(await audit.getByRole('region',{name:'Review box changes'}).count(),0);
 const retained=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);assert.equal(retained.snapshot,before);assert.deepEqual(retained.found,[copy.id]);
 await audit.getByRole('button',{name:'Back to checklist',exact:true}).click();
 assert.equal(await audit.getByRole('checkbox',{name:'Synthetic normalized issue #7',exact:true}).isChecked(),true);
});

test('review and past findings wrap unbroken names and keep Resolve buttons short at 390px',async t=>{
 const f=await fixture(t,390),{page,create}=f;
 const title='X'.repeat(240),description='Synthetic long description '.repeat(130);
 await create({title,collection_type:'other'});await create({description,collection_type:'other'});
 const twins=[];
 for(let i=0;i<2;i++)twins.push(await create({title,collection_type:'comic',comic_details:{issue_number:'7'}}));
 const audit=await f.open();await audit.getByRole('checkbox',{name:title,exact:true}).waitFor();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (4)',exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 for(const name of [title,description.trim(),...twins.map(copy=>`${title} #7 \u00b7 Copy ${copy.id.slice(0,8)}`)]){
  const button=audit.getByRole('button',{name:`Resolve ${name}`,exact:true});await button.waitFor();
  assert.ok((await button.innerText()).length<=108);assert.ok((await button.innerText()).endsWith(name.slice(-40)));assert.ok((await button.locator('..').innerText()).includes(name));
 }
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.RELICRAT_SCREENSHOTS,'long-past-390.png'),fullPage:true});}
});

const notSavedMessage='This check was not saved. Your answers are kept. Review and save again.';
test('a refused save with an invisible change stays announced after the finished read',async t=>{
 const f=await fixture(t,390),{page,create,post,get,path}=f;
 const copy=await create({title:'Synthetic refused normalized issue',collection_type:'comic',comic_details:{issue_number:'7'}});
 const audit=await f.open();await audit.getByRole('checkbox',{name:'Synthetic refused normalized issue #7',exact:true}).check();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 await post(`inventory/${copy.id}/details`,{title:copy.title,edition_label:null,expected_details_revision:0,expected_identification_revision:0,comic_details:{issue_number:'#7'}});
 const response=page.waitForResponse(r=>r.url()===`${base}/api/v1/${path}`&&r.request().method()==='POST');
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();assert.equal((await response).status(),409);
 await audit.getByRole('checkbox',{name:'Synthetic refused normalized issue #7',exact:true}).waitFor();
 await audit.getByRole('alert').filter({hasText:notSavedMessage}).waitFor();
 assert.equal(await audit.getByRole('region',{name:'Review box changes'}).count(),0);
 assert.equal((await get(`${path}/history`)).length,0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await audit.getByRole('alert').filter({hasText:notSavedMessage}).isVisible(),true);
 if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.RELICRAT_SCREENSHOTS,'refused-save-390.png'),fullPage:true});}
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 assert.equal(await audit.getByRole('alert').filter({hasText:notSavedMessage}).count(),0);
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.equal((await get(`${path}/history`)).length,1);
});

for(const readMode of ['slow','failed','ready'])for(const reachedServer of [false,true])test(`two tabs preserve pending bytes with ${readMode} read and reachedServer=${reachedServer}`,async t=>{
 const f=await fixture(t,390),{page,context,create,get,key,path}=f;
 await create({title:'Synthetic shared series',collection_type:'comic',comic_details:{issue_number:'7'}});
 const draft=oldDraft(await get(path));draft.extra='';draft.extras=['Extra one'];
 await page.goto(base);await page.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key,raw:JSON.stringify(draft)});
 const second=await context.newPage();second.setDefaultTimeout(10000);
 const secondPosts=[];second.on('request',request=>{if(request.method()==='POST'&&request.url()===`${base}/api/v1/${path}`)secondPosts.push(request.postData());});
 const errors=[];second.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await second.addInitScript(key=>{
  window.auditDraftWrites=[];
  for(const method of ['setItem','removeItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(...args){if(args[0]===key)window.auditDraftWrites.push(method);return original.apply(this,args);};}
 },key);
 let releaseRead,readStarted;
 const gate=new Promise(resolve=>{releaseRead=resolve;}),started=new Promise(resolve=>{readStarted=resolve;});
 t.after(()=>releaseRead());
 let reads=0;
 await second.route(`**/api/v1/${path}`,async route=>{
  if(route.request().method()!=='GET'||reads++>0){await route.continue();return;}
  if(readMode==='failed'){await route.fulfill({status:503,json:{detail:'Synthetic contents read failed'}});return;}
  if(readMode==='slow'){const response=await route.fetch();readStarted();await gate;await route.fulfill({response});return;}
  await route.continue();
 });
 await second.goto(`${base}/?location=${f.box.id}`);await second.getByRole('button',{name:'Check contents',exact:true}).click();
 let other=second.getByRole('region',{name:'Check location contents',exact:true});
 if(readMode==='slow')await started;
 if(readMode==='failed')await other.getByRole('alert').filter({hasText:'Synthetic contents read failed'}).waitFor();
 if(readMode==='ready'){await other.getByRole('button',{name:'Resume audit',exact:true}).click();await other.getByRole('checkbox',{name:'Synthetic shared series #7',exact:true}).waitFor();}
 const audit=await f.open();await audit.getByRole('button',{name:'Resume audit',exact:true}).click();
 await audit.getByLabel('Extra item',{exact:true}).fill('Extra two');await audit.getByRole('button',{name:'Add extra item',exact:true}).click();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 let originalRequest='',posts=0;
 await page.route(`**/api/v1/${path}`,async route=>{
  if(route.request().method()!=='POST'){await route.continue();return;}
  posts++;originalRequest=route.request().postData();
  if(reachedServer){const response=await route.fetch();assert.ok(response.ok(),await response.text());}
  await route.abort('failed');
 });
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('button',{name:'Retry same audit',exact:true}).waitFor();
 await audit.getByRole('alert').filter({hasText:'Save could not be confirmed'}).waitFor();
 const pendingBytes=await page.evaluate(key=>localStorage.getItem(key),key);
 assert.equal(JSON.stringify(JSON.parse(pendingBytes).pending),originalRequest);
 assert.deepEqual(JSON.parse(pendingBytes).extras,['Extra one','Extra two']);assert.equal(posts,1);
 if(readMode==='slow')releaseRead();
 if(readMode==='failed')await other.getByRole('button',{name:'Reload expected copies',exact:true}).click();
 if(readMode==='ready')await other.getByLabel('Extra item',{exact:true}).fill('Stale tab text');
 else{await other.getByRole('button',{name:'Resume audit',exact:true}).waitFor();assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),pendingBytes);await other.getByRole('button',{name:'Resume audit',exact:true}).click();}
 // This action adopts the other tab's exact request; it cannot write the stale answers.
 await other.getByRole('button',{name:'Resume audit',exact:true}).waitFor();
 assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),pendingBytes);
 assert.deepEqual(await second.evaluate(()=>window.auditDraftWrites),[]);assert.deepEqual(secondPosts,[]);
 assert.equal((await get(`${path}/history`)).length,reachedServer?1:0);
 await other.getByRole('button',{name:'Resume audit',exact:true}).click();
 await other.getByRole('button',{name:'Retry same audit',exact:true}).waitFor();
 assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),pendingBytes);
 assert.deepEqual(secondPosts,[]);
 if(process.env.RELICRAT_SCREENSHOTS&&readMode==='slow'&&reachedServer){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await second.screenshot({path:join(process.env.RELICRAT_SCREENSHOTS,'pending-recovery-390.png'),fullPage:true});}
 await other.getByRole('button',{name:'Retry same audit',exact:true}).click();await other.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.deepEqual(secondPosts,[originalRequest]);assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),null);
 const history=await get(`${path}/history`);assert.equal(history.length,1);
 assert.deepEqual((await get(`${path}/${history[0].id}`)).extras,['Extra one','Extra two']);
 // The stale originating tab cannot recreate the draft after the other tab confirmed it.
 await audit.getByRole('button',{name:'Retry same audit',exact:true}).click();
 assert.equal(posts,1);assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);
 await page.close();await second.close();
 const reopened=await context.newPage();await reopened.goto(`${base}/?location=${f.box.id}`);await reopened.getByRole('button',{name:'Check contents',exact:true}).click();
 await reopened.getByRole('region',{name:'Check location contents',exact:true}).getByText(/Last checked/).waitFor();
 assert.equal(await reopened.getByRole('button',{name:'Resume audit',exact:true}).count(),0);assert.equal((await get(`${path}/history`)).length,1);
});

for(const mode of ['reads','all','null','damaged','shape'])test(`complete a check in memory with storage ${mode}`,async t=>{
 const f=await fixture(t,390),{page,create,get,key,path}=f;
 const copy=await create({title:'Synthetic memory-only copy',collection_type:'other'});
 const raw=mode==='damaged'?'{':mode==='shape'?JSON.stringify({snapshot:'a'.repeat(64),copies:[null],found:[],extras:[],extra:''}):JSON.stringify(oldDraft(await get(path)));
 await page.addInitScript(({mode,key,raw})=>{
  const storage=window.localStorage,get=Storage.prototype.getItem,set=Storage.prototype.setItem;
  set.call(storage,key,raw);window.auditStorage=storage;window.auditStorageGet=get;window.auditDraftWrites=[];
  for(const method of ['setItem','removeItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(...args){if(args[0]===key)window.auditDraftWrites.push(method);return original.apply(this,args);};}
  if(mode==='reads')Storage.prototype.getItem=function(name){if(name===key)throw new DOMException('Synthetic blocked read','SecurityError');return get.call(this,name);};
  if(mode==='all')Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Synthetic blocked storage','SecurityError');}});
  if(mode==='null')Object.defineProperty(window,'localStorage',{configurable:true,value:null});
 },{mode,key,raw});
 const audit=await f.open();
 await audit.getByRole('alert').filter({hasText:'This browser could not read the saved draft. You can still complete an audit in this tab.'}).waitFor();
 await audit.getByRole('checkbox',{name:copy.title,exact:true}).check();
 await audit.getByLabel('Extra item',{exact:true}).fill('Synthetic memory extra');await audit.getByRole('button',{name:'Add extra item',exact:true}).click();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.auditDraftWrites),[]);
 assert.equal(await page.evaluate(key=>window.auditStorageGet.call(window.auditStorage,key),key),raw);
 const history=await get(`${path}/history`);assert.equal(history.length,1);
 const saved=await get(`${path}/${history[0].id}`);assert.equal(saved.copies[0].found,true);assert.deepEqual(saved.extras,['Synthetic memory extra']);
});

test('both tabs confirm the same successful save when the first reply is late',async t=>{
 const f=await fixture(t,390),{page,context,create,get,key,path}=f;
 await create({title:'Synthetic shared successful save',collection_type:'other'});
 const audit=await f.open();await audit.getByRole('checkbox',{name:'Synthetic shared successful save',exact:true}).check();
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
 let release,committed;
 const gate=new Promise(resolve=>{release=resolve;}),saved=new Promise(resolve=>{committed=resolve;});t.after(()=>release());
 let original='';
 await page.route(`**/api/v1/${path}`,async route=>{
  if(route.request().method()!=='POST'){await route.continue();return;}
  original=route.request().postData();const response=await route.fetch();assert.ok(response.ok(),await response.text());committed();await gate;await route.fulfill({response});
 });
 await audit.getByRole('button',{name:'Save audit',exact:true}).click();await saved;
 const raw=await page.evaluate(key=>localStorage.getItem(key),key);
 const second=await context.newPage();await second.goto(`${base}/?location=${f.box.id}`);await second.getByRole('button',{name:'Check contents',exact:true}).click();
 const other=second.getByRole('region',{name:'Check location contents',exact:true});await other.getByRole('button',{name:'Resume audit',exact:true}).click();
 assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),raw);
 const sent=[];second.on('request',request=>{if(request.method()==='POST'&&request.url()===`${base}/api/v1/${path}`)sent.push(request.postData());});
 await other.getByRole('button',{name:'Retry same audit',exact:true}).click();await other.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.deepEqual(sent,[original]);assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),null);
 release();await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
 assert.equal(await audit.getByRole('alert').filter({hasText:'Another tab changed this check'}).count(),0);
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null);assert.equal((await get(`${path}/history`)).length,1);
});

for(const failReload of [false,true])test(`adopt a newer draft after adding a copy with reload failure=${failReload}`,async t=>{
 const f=await fixture(t,390),{page,context,create,get,key,path}=f;
 const first=await create({title:'Synthetic original adopted copy',collection_type:'other'});
 const audit=await f.open();await audit.getByRole('checkbox',{name:first.title,exact:true}).check();
 const second=await context.newPage();
 await second.addInitScript(key=>{window.auditDraftWrites=[];for(const method of ['setItem','removeItem']){const original=Storage.prototype[method];Storage.prototype[method]=function(...args){if(args[0]===key)window.auditDraftWrites.push(method);return original.apply(this,args);};}},key);
 await second.goto(`${base}/?location=${f.box.id}`);await second.getByRole('button',{name:'Check contents',exact:true}).click();
 const other=second.getByRole('region',{name:'Check location contents',exact:true});await other.getByRole('button',{name:'Resume audit',exact:true}).click();
 await other.getByRole('checkbox',{name:first.title,exact:true}).waitFor();
 const added=await create({title:'Synthetic newly added adopted copy',collection_type:'other'});
 await audit.getByRole('button',{name:'Review audit',exact:true}).click();
 await audit.getByRole('region',{name:'Review box changes'}).getByRole('button',{name:'Review current checklist',exact:true}).click();
 await audit.getByRole('checkbox',{name:added.title,exact:true}).check();
 if(failReload){
  await audit.getByRole('button',{name:'Review audit',exact:true}).click();await audit.getByRole('heading',{name:'Missing copies (0)',exact:true}).waitFor();
  await page.route(`**/api/v1/${path}`,async route=>{if(route.request().method()==='POST')await route.abort('failed');else await route.continue();});
  await audit.getByRole('button',{name:'Save audit',exact:true}).click();await audit.getByRole('alert').filter({hasText:'Save could not be confirmed'}).waitFor();
 }else await audit.getByLabel('Extra item',{exact:true}).fill('Newest unfinished extra');
 const raw=await page.evaluate(key=>localStorage.getItem(key),key);assert.equal(JSON.parse(raw).found.length,2);
 let release,started;const gate=new Promise(resolve=>{release=resolve;}),loading=new Promise(resolve=>{started=resolve;});t.after(()=>release());
 let reads=0;
 await second.route(`**/api/v1/${path}`,async route=>{
  if(route.request().method()!=='GET'||reads++>0){await route.continue();return;}
  started();
  if(failReload){await route.fulfill({status:503,json:{detail:'Synthetic adopted contents unavailable'}});return;}
  const response=await route.fetch();await gate;await route.fulfill({response});
 });
 const posts=[];second.on('request',request=>{if(request.method()==='POST'&&request.url()===`${base}/api/v1/${path}`)posts.push(request.postData());});
 await other.getByLabel('Extra item',{exact:true}).fill('Stale second-tab edit');await loading;
 assert.equal(await other.getByRole('button',{name:'Review audit',exact:true}).count(),0);
 assert.equal(await other.getByRole('button',{name:'Save audit',exact:true}).count(),0);
 assert.equal(await other.getByRole('button',{name:'Retry same audit',exact:true}).count(),0);
 assert.equal(await other.getByRole('checkbox').count(),0);assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),raw);
 if(failReload){
  await other.getByRole('alert').filter({hasText:'Synthetic adopted contents unavailable'}).waitFor();
  await other.getByRole('button',{name:'Reload expected copies',exact:true}).click();
 }else release();
 await other.getByRole('button',{name:'Resume audit',exact:true}).click();
 assert.equal(await second.evaluate(key=>localStorage.getItem(key),key),raw);assert.deepEqual(await second.evaluate(()=>window.auditDraftWrites),[]);assert.deepEqual(posts,[]);
 assert.equal(await other.getByRole('region',{name:'Review box changes'}).count(),0);
 if(failReload){
  await other.getByRole('button',{name:'Retry same audit',exact:true}).click();await other.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
  assert.deepEqual(posts,[JSON.stringify(JSON.parse(raw).pending)]);
  const history=await get(`${path}/history`);assert.equal(history.length,1);
  const saved=await get(`${path}/${history[0].id}`);assert.equal(saved.copies.length,2);assert.equal(saved.copies.every(copy=>copy.found),true);
 }else{
  for(const title of [first.title,added.title])assert.equal(await other.getByRole('checkbox',{name:title,exact:true}).isChecked(),true);
  assert.equal(await other.getByLabel('Extra item',{exact:true}).inputValue(),'Newest unfinished extra');
 }
});
