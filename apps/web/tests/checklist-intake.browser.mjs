import {chooseCollection,showIntake,showTools,skipSetup} from './journey-test-helpers.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
const base=process.env.RELICRAT_TEST_WEB_URL;assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
const template=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));
async function setup(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.RELICRAT_TEST_CHROME});try{const context=await browser.newContext({viewport:{width:1440,height:1000}});assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}})).status(),200);await skipSetup(context.request,base);
 const suffix=crypto.randomUUID().slice(0,8),raw=structuredClone(template);raw.type_definition.id='intake-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='goal-'+suffix;raw.collection.name='Synthetic checklist intake '+suffix;
 const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(response.status(),200);const collection=await response.json();const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await showTools(page);await chooseCollection(page,'custom:'+collection.id);const main=page.locator('.collection'),progress=main.getByRole('region',{name:'Checklist progress',exact:true});await progress.getByText('0 of 10 collected',{exact:true}).waitFor();await progress.getByText('View checklist and missing entries',{exact:true}).click();
 return {browser,context,page,collection,main,progress,errors,async copies(){return (await context.request.get(base+'/api/v1/inventory?custom_collection_id='+collection.id)).json();}};
 }catch(error){await browser.close();throw error;}
}

async function back(page){await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();}
async function captureIntake(page,name){const dir=process.env.RELICRAT_TEST_ARTIFACTS;if(!dir)return;await mkdir(dir,{recursive:true});for(const width of [1440,390]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.locator('.item-intake').screenshot({path:`${dir}/${name}-${width}.png`});}await page.setViewportSize({width:1440,height:1000});}

test('missing checklist action prefills the right collection, saves explicitly and leaves qualification for review',async()=>{
 const f=await setup();const {page,collection,progress}=f;try{
  await progress.getByRole('button',{name:'Add this figure: Leonardo',exact:true}).click();
  const intake=page.locator('.item-intake'),title=intake.getByLabel('Figure name',{exact:true});
  await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Leonardo');
  await intake.getByRole('heading',{name:'Add to '+collection.name,exact:true}).waitFor();assert.equal(await page.locator('#intake-destination').count(),0);assert.equal((await f.copies()).length,0);
  await intake.getByLabel('Notes (optional)',{exact:true}).fill('Synthetic reviewed personal details');await captureIntake(page,'checklist-title-first');
  await intake.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Leonardo added.',exact:true}).waitFor();
  const copies=await f.copies();assert.equal(copies.length,1);assert.equal(copies[0].title,'Leonardo');assert.equal(copies[0].description,'Synthetic reviewed personal details');assert.equal(copies[0].custom_collection_id,collection.id);
  const result=await(await f.context.request.get(base+`/api/v1/custom-collections/${collection.id}/progress`)).json();assert.equal(result.completed,0);assert.equal(result.unassigned_copies,1);
  await back(page,collection);await progress.getByRole('button',{name:'Add this figure: Donatello',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Donatello');assert.equal((await f.copies()).length,1);assert.deepEqual(f.errors,[]);
 }finally{await f.browser.close();}
});

test('unfinished and unclear figure drafts survive checklist actions without resending a save',async()=>{
 const f=await setup();const {page,collection,progress}=f;try{
  await progress.getByRole('button',{name:'Add this figure: Leonardo',exact:true}).click();const intake=page.locator('.item-intake'),title=intake.getByLabel('Figure name',{exact:true});
  await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Leonardo');await title.fill('Keep edited draft');await intake.getByLabel('Accessories (optional)',{exact:true}).fill('Keep accessories');await intake.getByLabel('Notes (optional)',{exact:true}).fill('Keep notes');
  await back(page,collection);await progress.getByRole('button',{name:'Add this figure: Donatello',exact:true}).click();
  assert.equal(await title.inputValue(),'Keep edited draft');assert.equal(await intake.getByLabel('Notes (optional)',{exact:true}).inputValue(),'Keep notes');assert.equal(await intake.getByLabel('Accessories (optional)',{exact:true}).inputValue(),'Keep accessories');assert.equal((await f.copies()).length,0);
  await title.fill('');await back(page,collection);await progress.getByRole('button',{name:'Add this figure: Raphael',exact:true}).click();
  // The shared form may prefill an empty title, but never clears the other draft fields.
  await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Raphael');assert.equal(await intake.getByLabel('Notes (optional)',{exact:true}).inputValue(),'Keep notes');assert.equal(await intake.getByLabel('Accessories (optional)',{exact:true}).inputValue(),'Keep accessories');await title.fill('Keep edited draft');
  const payloads=[];await page.route(`**/api/v1/custom-collections/${collection.id}/copies`,async route=>{payloads.push(route.request().postDataJSON());const response=await route.fetch();assert.ok(response.ok());await route.abort('failed');});
  await intake.getByRole('button',{name:'Save item',exact:true}).click();await intake.getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();
  await back(page,collection);await progress.getByRole('button',{name:'Add this figure: Raphael',exact:true}).click();assert.equal(await title.inputValue(),'Keep edited draft');assert.equal(await intake.getByRole('button',{name:'Save item',exact:true}).isDisabled(),true);assert.equal(await intake.getByRole('button',{name:'Retry same save',exact:true}).count(),0);assert.equal(payloads.length,1);assert.equal((await f.copies()).length,1);assert.deepEqual(f.errors,[]);
 }finally{await f.browser.close();}
});

test('collected/pending entries have no add action; stale or oversized checklist names never prefill or save',async()=>{
 const f=await setup();const {page,collection,progress}=f;try{
  const entries=template.collection.checklist.map((e,i)=>({...e,confirmed_copies:i===0?1:0,pending_copies:i===1?1:0}));await page.route(`**/api/v1/custom-collections/${collection.id}/progress`,route=>route.fulfill({json:{completed:1,total:10,unassigned_copies:0,entries}}));
  await page.reload();await chooseCollection(page,'custom:'+collection.id);await progress.getByText('1 of 10 collected',{exact:true}).waitFor();await progress.getByText('View checklist and missing entries',{exact:true}).click();assert.equal(await progress.getByRole('button',{name:'Add this figure: Leonardo',exact:true}).count(),0);assert.equal(await progress.getByRole('button',{name:'Add this figure: Donatello',exact:true}).count(),0);
  let mode='missing';await page.route(`**/api/v1/custom-collections/${collection.id}`,async route=>{if(mode==='error')return route.fulfill({status:502,json:{detail:'Synthetic read failure'}});const response=await route.fetch(),value=await response.json();value.proposal.collection.checklist=mode==='missing'?[]:value.proposal.collection.checklist.map(e=>({...e,title:'x'.repeat(value.proposal.type_definition.title.max_length+1)}));return route.fulfill({json:value});});
  const intake=page.locator('.item-intake');
  for(const failure of ['missing','long','error']){mode=failure;await progress.getByRole('button',{name:'Add this figure: Raphael',exact:true}).click();await intake.getByRole('alert').filter({hasText:failure==='error'?'Synthetic read failure':'The checklist entry is unavailable or its title is too long.'}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),'');assert.equal((await f.copies()).length,0);await back(page,collection);}
  await page.unroute(`**/api/v1/custom-collections/${collection.id}`);await progress.getByRole('button',{name:'Add this figure: Raphael',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Raphael');await page.locator('#find-title').fill('Manual after failed suggestion');await intake.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Manual after failed suggestion added.',exact:true}).waitFor();assert.equal((await f.copies()).length,1);assert.deepEqual(f.errors,[]);
 }finally{await f.browser.close();}
});

test('a checklist title is used once per opening, even after an unclear or overtaking save',async()=>{
 const f=await setup();const {page,collection,progress}=f;try{
  const intake=page.locator('.item-intake'),title=page.locator('#find-title'),path=`**/api/v1/custom-collections/${collection.id}`;
  const answered=()=>page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}`);
  const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  // Clear inspected draft rereads the fields, which must not bring the title back.
  await page.route(path+'/copies',r=>r.fulfill({status:503,json:{detail:'Synthetic unclear save'}}));
  await progress.getByRole('button',{name:'Add this figure: Leonardo',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Leonardo');
  await intake.getByRole('button',{name:'Save item',exact:true}).click();await intake.getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();
  page.once('dialog',dialog=>dialog.accept());let read=answered();await intake.getByRole('button',{name:'Clear inspected draft',exact:true}).click();await read;await settled();
  assert.equal(await title.inputValue(),'');await page.unroute(path+'/copies');
  // A save that finishes before the recheck uses the entry up as well.
  await back(page);let release;const gate=new Promise(r=>{release=r;});await page.route(path,async r=>{const response=await r.fetch();await gate;await r.fulfill({response});});
  await progress.getByRole('button',{name:'Add this figure: Donatello',exact:true}).click();await title.fill('Typed first');
  await intake.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Typed first added.',exact:true}).waitFor();
  read=answered();release();await read;await settled();
  await intake.getByRole('button',{name:'Add another item',exact:true}).click();assert.equal(await title.inputValue(),'');assert.equal((await f.copies()).length,1);
  // A new opening offers the entry again.
  await back(page);await progress.getByRole('button',{name:'Add this figure: Donatello',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#find-title')?.value==='Donatello');assert.deepEqual(f.errors,[]);
 }finally{await f.browser.close();}
});
