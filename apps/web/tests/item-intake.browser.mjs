import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {chooseCollection,skipSetup} from './journey-test-helpers.mjs';
const base=process.env.RELICRAT_TEST_WEB_URL;assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
async function setup(t,width=1440){const browser=await chromium.launch({executablePath:process.env.RELICRAT_TEST_CHROME});t.after(()=>browser.close());const context=await browser.newContext({viewport:{width,height:1100}});assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}})).status(),200);await skipSetup(context.request,base);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));await page.goto(base);await page.locator('.collection-sidebar [data-collection="movie"]').waitFor({state:'attached'});return {page,context};}
async function add(page,target){await chooseCollection(page,target);await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.locator('.item-intake').waitFor();}
async function code(page){const summary=page.locator('.intake-barcode-options > summary');if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();await page.getByLabel('Barcode',{exact:true}).fill('012345678905');await page.getByRole('button',{name:'Use barcode',exact:true}).click();}
const data={provider:'musicbrainz',provider_label:'MusicBrainz',candidates:[{id:'00000000-0000-0000-0000-000000000001',title:'Synthetic Album',description:'Synthetic Artist · Vinyl',source_url:'https://musicbrainz.org/release/00000000-0000-0000-0000-000000000001',cover_url:null,fields:{title:'Synthetic Album',artist:'Synthetic Artist',format:'Vinyl'}}]};

for(const width of [1440,390]){
 for(const outcome of ['matches','no matches','lookup failure','owned failure','owned copy','another copy'])for(const field of ['Title','other field'])
 test(`last: late ${outcome} preserves typing in ${field} at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),game=outcome.startsWith('owned')||outcome==='another copy';
  const owned=game?await(await context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title:'Synthetic held owner',collection_type:'game'}})).json():null;
  let release,started;const gate=new Promise(r=>{release=r;}),began=new Promise(r=>{started=r;});t.after(()=>release());
  const heldOwned=outcome==='owned failure'||outcome==='owned copy';
  if(game)await page.route('**/api/v1/inventory?**',async r=>{if(!new URL(r.request().url()).searchParams.has('barcode'))return r.continue();if(heldOwned){started();await gate;}return r.fulfill(outcome==='owned failure'?{status:503,json:{detail:'Synthetic owned check failure'}}:{json:[owned]});});
  await page.route('**/api/v1/barcode-lookups/**',async r=>{if(!heldOwned){started();await gate;}return r.fulfill(outcome==='lookup failure'?{status:503,json:{detail:'Synthetic late lookup failure'}}:{json:{...data,candidates:outcome==='no matches'?[]:data.candidates}});});
  await add(page,game?'game':'record');await page.locator('#find-title').fill('Initial title');await code(page);
  if(outcome==='another copy'){await page.getByRole('heading',{name:'Already in your collection',exact:true}).waitFor();await page.getByRole('button',{name:'Add another copy',exact:true}).click();}
  await began;
  if(game&&field==='other field')await page.getByText('More details (optional)',{exact:true}).click();
  const input=page.locator(field==='Title'?'#find-title':game?'#find-notes':'#find-artist');await input.fill('');await input.focus();await page.keyboard.type('Typing ',{delay:5});let saves=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory')saves++;});
  release();
  if(outcome==='owned copy')await page.getByRole('heading',{name:'Already in your collection',exact:true}).waitFor();
  else if(outcome==='lookup failure')await page.getByRole('alert').filter({hasText:'Synthetic late lookup failure'}).waitFor();
  else if(outcome==='no matches')await page.getByRole('status').filter({hasText:'No matching releases found'}).waitFor();
  else await page.getByRole('heading',{name:'Possible matches from MusicBrainz',exact:true}).waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await input.evaluate(e=>e===document.activeElement),true);await page.keyboard.type('while waiting',{delay:5});
  assert.equal(await input.inputValue(),'Typing while waiting');assert.equal(await input.evaluate(e=>e===document.activeElement),true);assert.equal(saves,0);
 });
 for(const control of ['format','picker','button'])test(`last: late matches leave the ${control} control focused at ${width}px`,async t=>{
  const {page}=await setup(t,width);let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route('**/api/v1/barcode-lookups/record',async r=>{await gate;return r.fulfill({json:data});});await add(page,'');await page.locator('#intake-destination').selectOption('record');await page.locator('#find-title').fill('Control draft');await code(page);
  const focus=control==='format'?page.locator('#find-format'):control==='picker'?page.locator('#intake-destination'):page.getByRole('button',{name:'Remove barcode from draft',exact:true});await focus.focus();release();await page.getByRole('heading',{name:'Possible matches from MusicBrainz',exact:true}).waitFor();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await focus.evaluate(e=>e===document.activeElement),true);
 });
 test(`last: empty results have no accessible region for custom or barcode-only intake at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),collection=await customCollection(context,'no-results');await page.reload();await add(page,'custom:'+collection.id);await page.getByLabel('Figure name',{exact:true}).waitFor();assert.equal(await page.getByRole('region',{name:'Barcode results',exact:true}).count(),0);await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await add(page,'comic');await code(page);assert.equal(await page.getByRole('region',{name:'Barcode results',exact:true}).count(),0);
 });
 test(`last: missing settings handle a replacement at Add rather than on reload at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();let ready=false;await page.route('**/api/v1/collection-settings',r=>r.fulfill(ready?{json:settings}:{status:503,json:{detail:'Synthetic missing settings'}}));await page.reload();await page.getByRole('button',{name:'Reload settings',exact:true}).waitFor();await add(page,'record');await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill('Keep pending choice');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();let dialogs=0;page.on('dialog',async d=>{dialogs++;await d.dismiss();});await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(dialogs,1);
  ready=true;const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/collection-settings');await page.getByRole('button',{name:'Reload settings',exact:true}).click();await response;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(dialogs,1);await add(page,'');assert.equal(await page.locator('#find-title').inputValue(),'Keep pending choice');
 });
}

async function lastManage(page,collection){const manage=page.getByRole('button',{name:'Manage collections',exact:true});if(!await manage.isVisible())await page.getByRole('button',{name:'Menu',exact:true}).click();await manage.click();const row=page.locator('.management-list>li').filter({has:page.getByRole('heading',{name:collection.name,exact:true})});await row.getByRole('button',{name:'Field controls',exact:true}).click();await page.getByLabel('Control for Finish',{exact:true}).waitFor();}
async function lastLeaveManagement(page){await page.locator('#collection-management').getByRole('button',{name:'Back to collections',exact:true}).click();await page.locator('#collection-management').getByRole('button',{name:'Back to inventory',exact:true}).click();}
const lastField=(id,label)=>({id,label,input:'text',max_length:100});
for(const width of [1440,390])for(const draft of [false,true])for(const change of ['add','remove','rename','unchanged'])for(const read of change==='unchanged'?['slow']:['slow','failed'])
test(`last: ${change} fields after management with ${draft?'a draft':'no draft'} and ${read} recheck at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await customCollection(context,'fresh-fields',[lastField('finish','Finish'),lastField('stand','Stand')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).waitFor();if(draft){await page.locator('#find-title').fill('Retained title');await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('.item-intake').getByLabel('Stand (optional)',{exact:true}).fill('Display');}await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await lastManage(page,collection);
 const definition=structuredClone(collection.proposal.type_definition);if(change==='add')definition.optional_fields.push(lastField('serial','Serial'));if(change==='remove')definition.optional_fields=definition.optional_fields.filter(f=>f.id!=='stand');if(change==='rename')definition.optional_fields[0].label='Surface';
 if(change!=='unchanged'){const saved=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{headers:{Origin:base},data:{expected_revision:collection.type_revision,definition}});assert.equal(saved.status(),200,await saved.text());}
 await lastLeaveManagement(page);let release,reads=0;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{reads++;const response=await r.fetch();await gate;try{return await r.fulfill(read==='failed'?{status:503,json:{detail:'Synthetic recheck failed'}}:{response});}catch{}});
 await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(reads,1);assert.equal(await page.locator('#find-title').inputValue(),draft?'Retained title':'');await page.locator('#find-title').fill(draft?'Retained title / checking':'Typed while checking');const title=await page.locator('#find-title').inputValue();assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);assert.equal(await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).inputValue(),draft?'Matte':'');
 const finished=page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}`);release();await finished;
 if(read==='failed')await page.getByRole('alert').filter({hasText:'Synthetic recheck failed'}).waitFor();else if(change==='add')await page.locator('.item-intake').getByLabel('Serial (optional)',{exact:true}).waitFor();else if(change==='remove')await page.locator('.item-intake').getByLabel('Stand (optional)',{exact:true}).waitFor({state:'detached'});else if(change==='rename')await page.locator('.item-intake').getByLabel('Surface (optional)',{exact:true}).waitFor();else await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal(await page.locator('.item-intake').getByLabel(change==='rename'&&read!=='failed'?'Surface (optional)':'Finish (optional)',{exact:true}).inputValue(),draft?'Matte':'');
 let writes=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}/copies`)writes++;});assert.equal(writes,0);const saving=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}/copies`);await page.getByRole('button',{name:'Save item',exact:true}).click();const response=await saving;assert.equal(response.status(),read==='failed'?412:200,await response.text());assert.equal(writes,1);
 const copies=await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json();assert.equal(copies.length,read==='failed'?0:1);if(read==='failed'){assert.equal(await page.locator('#find-title').inputValue(),title);await page.getByRole('button',{name:'Reload field controls',exact:true}).waitFor();}else if(draft){assert.equal(copies[0].custom_details.finish,'Matte');assert.equal(copies[0].custom_details.stand,change==='remove'?undefined:'Display');}
});
for(const width of [1440,390])test(`last: a real management control save refreshes a retained draft at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await customCollection(context,'control-refresh',[lastField('finish','Finish')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('#find-title').fill('Keep management draft');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await lastManage(page,collection);await page.getByLabel('Control for Finish',{exact:true}).selectOption('select');await page.getByLabel('Choices for Finish (one per line)',{exact:true}).fill('Matte\nGloss');await page.getByRole('button',{name:'Review field changes',exact:true}).click();await page.getByRole('checkbox',{name:/I reviewed the field changes/}).check();const saved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/definition'));await page.getByRole('button',{name:'Apply field controls',exact:true}).click();assert.equal((await saved).status(),200);await lastLeaveManagement(page);await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.item-intake select')?.tagName==='SELECT');const finish=page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true});await page.waitForFunction(()=>Array.from(document.querySelectorAll('.item-intake select')).some(e=>Array.from(e.options).some(o=>o.value==='Gloss')));assert.equal(await finish.inputValue(),'Matte');assert.equal(await page.locator('#find-title').inputValue(),'Keep management draft');
});
for(const width of [1440,390])test(`last: a pending custom recheck cannot change an unclear draft at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await customCollection(context,'unclear-recheck',[lastField('finish','Finish')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('#find-title').fill('Locked custom draft');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();
 const definition=structuredClone(collection.proposal.type_definition);definition.optional_fields[0].label='Late surface';assert.equal((await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{headers:{Origin:base},data:{expected_revision:collection.type_revision,definition}})).status(),200);let release,reads=0,writes=0;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{reads++;const response=await r.fetch();await gate;try{await r.fulfill({response});}catch{}});await page.route(`**/api/v1/custom-collections/${collection.id}/copies`,r=>{writes++;return r.fulfill({status:503,json:{detail:'Synthetic unclear save'}});});
 await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(reads,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();release();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).inputValue(),'Matte');assert.equal(await page.locator('.item-intake').getByLabel('Late surface (optional)',{exact:true}).count(),0);assert.equal(await page.locator('#find-title').inputValue(),'Locked custom draft');assert.equal(writes,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isDisabled(),true);
});

for(const control of ['barcode box','Use barcode'])for(const keys of ['second Enter','held Enter'])
test(`review: ${keys} from ${control} never submits a titled item`,async t=>{
 const {page,context}=await setup(t);await add(page,'comic');const title='Synthetic repeated Enter '+crypto.randomUUID();await page.locator('#find-title').fill(title);
 let saves=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory')saves++;});
 await page.locator('.intake-barcode-options > summary').click();await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();await page.locator('#typed-barcode').fill('012345678905');
 await(control==='barcode box'?page.locator('#typed-barcode'):page.getByRole('button',{name:'Use barcode',exact:true})).focus();
 if(keys==='held Enter'){await page.keyboard.down('Enter');await page.waitForTimeout(500);for(let i=0;i<4;i++)await page.keyboard.down('Enter');await page.keyboard.up('Enter');}
 else{await page.keyboard.press('Enter');await page.waitForTimeout(50);await page.keyboard.press('Enter');}
 await page.waitForTimeout(100);assert.equal(saves,0);assert.equal((await(await context.request.get(base+'/api/v1/inventory?q='+encodeURIComponent(title))).json()).length,0);
 assert.equal(await page.getByRole('region',{name:'Kept barcode',exact:true}).evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('#find-title').inputValue(),title);
});

async function reviewState(t,status){
 const f=await setup(t);assert.equal((await f.context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title:'Synthetic setup witness '+crypto.randomUUID()}})).status(),201);
 const settings=await(await f.context.request.get(base+'/api/v1/collection-settings')).json();const state={...settings,status,default_type:'record',records_enabled:true,comics_enabled:true,movies_enabled:false};
 await f.page.route('**/api/v1/collection-settings',async r=>{if(r.request().method()==='POST'){const {expected_revision,...values}=r.request().postDataJSON();Object.assign(state,values,{revision:expected_revision+1});}return r.fulfill({json:state});});
 await f.page.reload();return {...f,state};
}
test('control: an explicit picker choice stays remembered when reopening its own scoped collection',async t=>{
 const {page}=await reviewState(t,'skipped');await add(page,'');await page.locator('#intake-destination').selectOption('comic');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await add(page,'comic');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await add(page,'');assert.equal(await page.locator('#intake-destination').inputValue(),'comic');
});
for(const status of ['skipped','not_started','configured']){
 for(const savedFirst of [false,true])test(`review: All items recomputes ${status} setup after scoped Comics ${savedFirst?'save':'empty entry'}`,async t=>{
  const {page}=await reviewState(t,status);await add(page,'comic');
  if(savedFirst){await page.locator('#find-title').fill('Synthetic scoped comic');await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('button',{name:'Add another item',exact:true}).waitFor();}
  await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await add(page,'');
  await page.waitForFunction(value=>document.querySelector('#intake-destination')?.value===value,status==='configured'?'record':'');assert.equal(await page.locator('#find-title').inputValue(),'');
 });
 test(`review: Manage collections updates the next All items default during ${status} visit`,async t=>{
  const {page}=await reviewState(t,status);await add(page,'');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();
  await page.getByRole('button',{name:'Manage collections',exact:true}).click();
  await page.getByRole('button',{name:status==='not_started'?'Set up your collection':'New-item defaults and supported types',exact:true}).click();
  await page.locator('#default-type').selectOption('comic');await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await page.getByRole('status').filter({hasText:status==='not_started'?'Your collection is set up.':'New-item defaults saved.'}).waitFor();
  const back=page.locator('#collection-management').getByRole('button',{name:/^Back to /});await back.click();if(await page.locator('#collection-management').isVisible())await page.locator('#collection-management').getByRole('button',{name:'Back to inventory',exact:true}).click();
  await add(page,'');await page.waitForFunction(()=>document.querySelector('#intake-destination')?.value==='comic');
 });
 for(const origin of ['','record','custom'])for(const dependency of ['settings','types'])test(`${origin?'review':'control'}: ${status} late ${dependency} reload cannot replace picker choice from ${origin||'All items'}`,async t=>{
  const {page,context,state}=await reviewState(t,status),collection=origin==='custom'?await customCollection(context,'late-start'):null;
  let phase='failed',release;const pending=new Promise(resolve=>{release=resolve;});t.after(()=>release());
  await page.unroute('**/api/v1/collection-settings');
  await page.route('**/api/v1/collection-settings',async r=>{if(phase==='failed')return r.fulfill({status:503,json:{detail:'Synthetic settings read failed'}});if(dependency==='settings')await pending;return r.fulfill({json:{...state,comic_fields:['notes']}});});
  const types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();await page.route('**/api/v1/collection-settings/types',async r=>{if(phase!=='failed'&&dependency==='types')await pending;return r.fulfill({json:types});});
  await page.reload();await page.getByRole('button',{name:'Reload settings',exact:true}).waitFor();await add(page,collection?'custom:'+collection.id:origin);
  await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill('Keep collector title');let dialogs=0;page.on('dialog',async d=>{dialogs++;await d.dismiss();});
  await page.locator('#find-issue_number').waitFor();phase='pending';await page.getByRole('button',{name:'Reload settings',exact:true}).click();const answered=page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/collection-settings${dependency==='types'?'/types':''}`);release();await answered;
  // This field disappears only after React has applied the changed settings, not merely after the HTTP response.
  await page.locator('#find-issue_number').waitFor({state:'detached'});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(dialogs,0);assert.equal(await page.locator('.item-intake').isVisible(),true);assert.equal(await page.locator('#intake-destination').inputValue(),'comic');assert.equal(await page.locator('#find-title').inputValue(),'Keep collector title');
 });
}

test('review: failed custom fields explain Save and focus reload without writing',async t=>{
 const {page,context}=await setup(t),collection=await customCollection(context,'failed-fields');await page.reload();await page.route(`**/api/v1/custom-collections/${collection.id}`,r=>r.fulfill({status:503,json:{detail:'Synthetic fields unavailable'}}));
 await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByRole('alert').waitFor();await page.locator('#find-title').fill('Keep failed-fields title');await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByText('The collection fields could not be loaded. Reload them before saving this item.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Reload field controls',exact:true}).evaluate(e=>e===document.activeElement),true);assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,0);
});
test('review: reopening a loaded custom draft rechecks without disabling its save',async t=>{
 const {page,context}=await setup(t),collection=await customCollection(context,'loaded-fields');await page.reload();await add(page,'custom:'+collection.id);await page.getByLabel('Figure name',{exact:true}).waitFor();await page.locator('#find-title').fill('Retain loaded custom fields');let reads=0,release;const pending=new Promise(resolve=>{release=resolve;});t.after(()=>release());
 await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{reads++;await pending;return r.continue();});await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(reads,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);assert.equal(await page.locator('#find-title').inputValue(),'Retain loaded custom fields');
});
for(const method of ['Enter','button'])test(`review: an empty typed barcode explains the missing value using ${method}`,async t=>{
 const {page}=await setup(t);await add(page,'comic');await page.locator('#find-title').fill('Synthetic empty barcode');await page.locator('.intake-barcode-options > summary').click();await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();
 if(method==='Enter')await page.locator('#typed-barcode').press('Enter');else await page.getByRole('button',{name:'Use barcode',exact:true}).click();await page.getByRole('alert').filter({hasText:'Enter a barcode before using it.'}).waitFor();assert.equal(await page.locator('#typed-barcode').evaluate(e=>e===document.activeElement),true);
});
for(const kind of ['matches','ownership'])test(`review: phone barcode ${kind} receive visible announced focus`,async t=>{
 const {page,context}=await setup(t,390);await page.setViewportSize({width:390,height:844});
 if(kind==='matches')await page.route('**/api/v1/barcode-lookups/record',r=>r.fulfill({json:data}));else assert.equal((await context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title:'Synthetic phone owned',collection_type:'game',barcode:{value:'012345678905',format:'UPC_A'}}})).status(),201);
 await add(page,kind==='matches'?'record':'game');await page.locator('#find-title').fill('Synthetic phone barcode');await code(page);const heading=page.getByRole('heading',{name:kind==='matches'?'Possible matches from MusicBrainz':'Already in your collection',exact:true});await heading.waitFor();
 const region=page.getByRole('region',{name:'Barcode results',exact:true});await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Barcode results');assert.equal(await region.getAttribute('aria-live'),'polite');const box=await heading.boundingBox();assert.ok(box.y>=0&&box.y+box.height<=844);
 if(process.env.RELICRAT_TEST_ARTIFACTS){await mkdir(process.env.RELICRAT_TEST_ARTIFACTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_TEST_ARTIFACTS}/review-phone-${kind}.png`});}
});

for(const width of [1440,390]){
 test(`Collection then Title is the visual and keyboard order for every built-in and custom collection at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),collection=await customCollection(context,'order',[{id:'finish',label:'Finish',input:'text',max_length:40}]);
  await page.reload();await add(page,'');
  const picker=page.locator('#intake-destination'),title=page.locator('#find-title');
  assert.equal(await picker.inputValue(),'');assert.equal(await picker.locator('option:checked').innerText(),'Choose a collection');
  await picker.focus();await page.keyboard.press('Tab');assert.equal(await title.evaluate(el=>el===document.activeElement),true);
  const before=(await context.request.get(base+'/api/v1/inventory?limit=100')).ok();assert.equal(before,true);
  let writes=0,dialogs=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/inventory'))writes++;});page.on('dialog',async d=>{dialogs++;await d.dismiss();});
  await title.fill('Keep this first title');await page.getByRole('button',{name:'Save item',exact:true}).click();
  assert.equal(writes,0);assert.equal(await picker.evaluate(el=>el===document.activeElement),true);
  await page.getByText('Choose a collection before saving this item.',{exact:true}).waitFor();assert.equal(await page.locator('.item-intake [role=alert]').count(),0);
  await picker.selectOption('record');assert.equal(dialogs,0);assert.equal(await title.inputValue(),'Keep this first title');
  // Replacing an identified draft still requires an explicit discard decision.
  await picker.selectOption('comic');assert.equal(dialogs,1);assert.equal(await picker.inputValue(),'record');assert.equal(await title.inputValue(),'Keep this first title');
  await title.fill('');
  for(const target of ['other','record','comic','movie','game','custom:'+collection.id]){
   await picker.selectOption(target);await title.waitFor();await title.waitFor({state:'visible'});
   await page.waitForFunction(()=>!document.querySelector('#find-title').disabled&&!document.querySelector('#find-title').closest('fieldset').disabled);
   assert.equal(await page.locator('.item-intake input:not([type=checkbox]),.item-intake textarea').first().getAttribute('id'),'find-title');
   await picker.focus();await page.keyboard.press('Tab');assert.equal(await title.evaluate(el=>el===document.activeElement),true);
   const a=await picker.boundingBox(),b=await title.boundingBox();assert.ok(a.y+a.height<=b.y);
   if(target==='record'){
    const summary=page.locator('.intake-barcode-options > summary');assert.equal(await summary.evaluate(el=>el.parentElement.open),false);
    await page.keyboard.press('Tab');assert.equal(await summary.evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Enter');assert.equal(await summary.evaluate(el=>el.parentElement.open),true);
    await page.getByRole('button',{name:'Scan barcode',exact:true}).waitFor();await summary.click();
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(process.env.RELICRAT_TEST_ARTIFACTS&&(target==='record'||target.startsWith('custom:'))){await mkdir(process.env.RELICRAT_TEST_ARTIFACTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_TEST_ARTIFACTS}/title-first-${target==='record'?'album':'custom'}-${width}.png`,fullPage:true});}
  }
 });

 test(`a title survives the first custom collection choice and Add another item keeps it at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),collection=await customCollection(context,'first-choice');await page.reload();await add(page,'');
  const title='First custom title '+crypto.randomUUID().slice(0,8);await page.locator('#find-title').fill(title);
  page.on('dialog',d=>{assert.fail('The first collection choice must keep the title without asking to discard it');void d.dismiss();});
  await page.locator('#intake-destination').selectOption('custom:'+collection.id);assert.equal(await page.locator('#find-title').inputValue(),title);
  await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();
  await page.getByRole('button',{name:'Add another item',exact:true}).click();assert.equal(await page.locator('#intake-destination').inputValue(),'custom:'+collection.id);assert.equal(await page.locator('#find-title').inputValue(),'');
  assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,1);
 });

 test(`kept barcodes, matches and lookup errors stay outside the closed optional section at ${width}px`,async t=>{
  const {page}=await setup(t,width);let fail=false;await page.route('**/api/v1/barcode-lookups/record',r=>r.fulfill(fail?{status:503,json:{detail:'Synthetic lookup error'}}:{json:data}));
  await add(page,'record');await page.locator('#find-title').fill('Keep manual album');await code(page);
  const summary=page.locator('.intake-barcode-options > summary');await summary.click();assert.equal(await summary.evaluate(el=>el.parentElement.open),false);
  await page.getByText('Barcode 012345678905 · UPC-A',{exact:true}).waitFor();await page.getByText('A barcode does not confirm the edition.',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'Possible matches from MusicBrainz',exact:true}).waitFor();
  await page.getByRole('button',{name:/Synthetic Album.*Review this match/}).click();assert.equal(await page.locator('#find-title').inputValue(),'Keep manual album');
  fail=true;await page.getByRole('button',{name:'Find album details',exact:true}).click();await page.getByRole('alert').filter({hasText:'Synthetic lookup error'}).waitFor();
  assert.equal(await summary.evaluate(el=>el.parentElement.open),false);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);
 });
}

for(const [status,defaultType,available,expected] of [['skipped','other',true,''],['skipped','record',true,''],['configured','record',true,'record'],['configured','other',true,'other'],['configured','record',false,'']])
test(`All items uses default ${defaultType} only after ${status} setup and while available=${available}`,async t=>{
 const {page,context}=await setup(t);const settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();
 await page.route('**/api/v1/collection-settings',r=>r.fulfill({json:{...settings,status,default_type:defaultType}}));
 if(!available){const types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();delete types[defaultType];await page.route('**/api/v1/collection-settings/types',r=>r.fulfill({json:types}));}
 await page.reload();await add(page,'');await page.waitForFunction(value=>document.querySelector('#intake-destination')?.value===value,expected);assert.equal(await page.locator('#intake-destination').inputValue(),expected);
});

test('late settings cannot replace the collector collection choice or the title already typed',async t=>{
 const {page,context}=await setup(t);const settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();
 let release;const pending=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/v1/collection-settings',async r=>{await pending;await r.fulfill({json:{...settings,status:'configured',default_type:'other',comic_fields:['notes']}});});
 await page.reload();await page.getByRole('button',{name:'Add an item',exact:true}).click();
 await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill('Collector chose Comics');await page.locator('#find-issue_number').waitFor();const loaded=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/collection-settings');release();await loaded;
 await page.locator('#find-issue_number').waitFor({state:'detached'});
 assert.equal(await page.locator('#intake-destination').inputValue(),'comic');assert.equal(await page.locator('#find-title').inputValue(),'Collector chose Comics');
});

async function enableSyntheticTitleSearch(page,context){const types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();types.game.title_lookup={provider:'igdb',max_results:5};await page.route('**/api/v1/collection-settings/types',r=>r.fulfill({json:types}));await page.reload();}

test('game barcode ownership warning stays visible outside the closed section and saves nothing',async t=>{
 const {page,context}=await setup(t);const created=await context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title:'Synthetic already owned game',collection_type:'game',barcode:{value:'012345678905',format:'UPC_A'}}});assert.equal(created.status(),201);
 let lookups=0,writes=0;await page.route('**/api/v1/barcode-lookups/game',r=>{lookups++;return r.fulfill({json:{provider:'synthetic',provider_label:'Synthetic catalog',candidates:[]}});});page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory')writes++;});
 await enableSyntheticTitleSearch(page,context);await add(page,'game');await page.locator('#find-title').fill('Another synthetic copy');await code(page);await page.getByRole('heading',{name:'Already in your collection',exact:true}).waitFor();
 await page.locator('.intake-barcode-options > summary').click();await page.getByRole('heading',{name:'Already in your collection',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isDisabled(),true);assert.equal(lookups,0);assert.equal(writes,0);
 await page.getByRole('button',{name:'Add another copy',exact:true}).click();await page.getByText('No match for this barcode. It stays in your draft.',{exact:true}).waitFor();assert.equal(lookups,1);assert.equal(writes,0);assert.equal(await page.locator('#find-title').inputValue(),'Another synthetic copy');
});

test('Video game title lookup reviews inline and Add another item retains Games without saving a match',async t=>{
 const {page,context}=await setup(t);const result={...data,provider:'synthetic',provider_label:'Synthetic catalog',candidates:[{...data.candidates[0],id:'synthetic-game',title:'Synthetic title game',fields:{title:'Synthetic title game'}}]};
 await page.route('**/api/v1/title-lookups/game',r=>r.fulfill({json:result}));let writes=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory')writes++;});
 await enableSyntheticTitleSearch(page,context);await add(page,'game');await page.locator('#find-title').fill('Synthetic title');await page.getByRole('button',{name:'Search online by title',exact:true}).click();await page.getByRole('button',{name:/Synthetic title game.*Use this title/}).click();assert.equal(writes,0);assert.equal(await page.locator('#find-title').inputValue(),'Synthetic title game');
 await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Synthetic title game added.',exact:true}).waitFor();assert.equal(writes,1);await page.getByRole('button',{name:'Add another item',exact:true}).click();assert.equal(await page.locator('#find-title').inputValue(),'');await page.getByRole('button',{name:'Search online by title',exact:true}).waitFor();
 const copies=await(await context.request.get(base+'/api/v1/inventory?q=Synthetic%20title%20game&collection_type=game')).json();assert.equal(copies.length,1);assert.equal(copies[0].catalog_item_id,null);
});

test('optional barcode camera starts only when asked and stops on section, collection and intake close',async t=>{
 const {page}=await setup(t);await page.addInitScript(()=>{
  window.__streams=[];window.__cameraRequests=0;
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{window.__cameraRequests++;const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const drawing=canvas.getContext('2d');drawing.fillStyle='white';drawing.fillRect(0,0,640,480);const stream=canvas.captureStream(5);window.__streams.push(stream);return stream;}}});
 });await page.reload();await add(page,'comic');
 const summary=page.locator('.intake-barcode-options > summary'),scanner=page.getByRole('region',{name:'Barcode scanner',exact:true});
 assert.equal(await page.evaluate(()=>window.__cameraRequests),0);await summary.click();assert.equal(await page.evaluate(()=>window.__cameraRequests),0);
 async function startCamera(){await scanner.getByRole('button',{name:/^(Scan barcode|Start camera)$/}).click();await scanner.getByText('Hold the barcode steady and keep the bars in view.',{exact:true}).waitFor();}
 async function stopped(){await page.waitForFunction(()=>window.__streams.length&&window.__streams.every(s=>s.getTracks().every(t=>t.readyState==='ended')));}
 await startCamera();await summary.click();await stopped();await summary.click();await startCamera();await page.getByRole('button',{name:'Back to Comics',exact:true}).click();await stopped();
 await page.getByRole('button',{name:'Add an item',exact:true}).click();assert.equal(await page.evaluate(()=>window.__cameraRequests),2);await startCamera();
 await chooseCollection(page,'movie');await page.getByRole('button',{name:'Add an item',exact:true}).click();await stopped();assert.equal(await page.evaluate(()=>window.__cameraRequests),3);
 await page.getByRole('heading',{name:'Add to Movies',exact:true}).waitFor();assert.equal(await summary.evaluate(el=>el.parentElement.open),false);
});

test('Enter in the optional typed barcode retains it without submitting the item form',async t=>{
 const {page,context}=await setup(t);await add(page,'comic');const title='Synthetic barcode Enter '+crypto.randomUUID().slice(0,8);await page.locator('#find-title').fill(title);
 let writes=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory')writes++;});
 await page.locator('.intake-barcode-options > summary').click();await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();await page.getByLabel('Barcode',{exact:true}).fill('012345678905');await page.getByLabel('Barcode',{exact:true}).press('Enter');
 await page.getByText('Barcode 012345678905 · UPC-A',{exact:true}).waitFor();assert.equal(writes,0);assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal((await(await context.request.get(base+'/api/v1/inventory?q='+encodeURIComponent(title))).json()).length,0);
 await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();assert.equal(writes,1);
});
test('scoped entry has no repeated picker and Back retains query and draft',async t=>{const {page,context}=await setup(t);await add(page,'movie');await page.getByRole('heading',{name:'Add to Movies',exact:true}).waitFor();assert.equal(await page.locator('#intake-destination').count(),0);await page.locator('#find-title').fill('Scoped Movie '+Date.now());await page.getByRole('button',{name:'Back to Movies',exact:true}).click();await page.getByRole('button',{name:'Add an item',exact:true}).click();assert.match(await page.locator('#find-title').inputValue(),/^Scoped Movie/);await page.getByRole('button',{name:'Save item',exact:true}).click();await page.locator('.item-intake [role=status]').filter({hasText:'Saved in Movies.'}).waitFor();const records=await (await context.request.get(base+'/api/v1/inventory?collection_type=movie')).json();assert.ok(records.some(r=>r.title.startsWith('Scoped Movie')));await page.getByRole('button',{name:'View item',exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();});
test('All items chooses a destination; suggestions keep existing text and final save uses reviewed values',async t=>{const {page,context}=await setup(t);await page.route('**/api/v1/barcode-lookups/record',r=>r.fulfill({json:data}));await add(page,'');await page.locator('#intake-destination').selectOption('record');await page.locator('#find-title').fill('Manual Album '+Date.now());const title=await page.locator('#find-title').inputValue();await page.getByRole('button',{name:'Back to All items',exact:true}).click();await page.getByRole('button',{name:'Add an item',exact:true}).click();assert.equal(await page.locator('#intake-destination').inputValue(),'record');assert.equal(await page.locator('#find-title').inputValue(),title);await code(page);await page.getByRole('button',{name:/Synthetic Album.*Review this match/}).click();assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal(await page.locator('#find-artist').inputValue(),'Synthetic Artist');await page.getByLabel('Use catalog suggestion: Vinyl',{exact:true}).uncheck();assert.equal(await page.locator('#find-format').inputValue(),'');assert.equal(await page.getByRole('button',{name:'Use these details',exact:true}).count(),0);await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();const records=await (await context.request.get(base+'/api/v1/inventory?collection_type=record')).json();const found=records.find(r=>r.title===title);assert.equal(found.record_details.artist,'Synthetic Artist');assert.equal(found.record_details.format,undefined);});
test('custom collection uses the same scoped entry, typed fields and explicit ownership',async t=>{const {page,context}=await setup(t,390);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='intake-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='intake-'+suffix;raw.collection.name='Synthetic figures '+suffix;raw.type_definition.optional_fields=[{id:'head',label:'Head variant',input:'radio',options:['Soft','Hard'],max_length:20}];const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(response.status(),200,await response.text());const collection=await response.json();await page.reload();await add(page,'custom:'+collection.id);await page.getByRole('heading',{name:'Add to '+collection.name,exact:true}).waitFor();await page.locator('#find-title').fill('Synthetic figure');await page.getByRole('radio',{name:'Soft',exact:true}).check();assert.equal(await page.locator('#intake-destination').count(),0);assert.equal(await page.locator('.item-intake').getByRole('button',{name:'Scan barcode',exact:true}).count(),0);const artifacts=process.env.RELICRAT_TEST_ARTIFACTS;if(artifacts){await mkdir(artifacts,{recursive:true});await page.screenshot({path:artifacts+'/intake-phone.png',fullPage:true});}await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Synthetic figure added.',exact:true}).waitFor();const copies=await (await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json();assert.equal(copies.length,1);assert.equal(copies[0].custom_details.head,'Soft');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.getByRole('button',{name:'View item',exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();await page.getByRole('button',{name:'Back to collection',exact:true}).click();await page.waitForFunction(()=>window.scrollY<5);});
test('Comics retains a scanned observation without lookup; provider errors leave manual intake usable',async t=>{const {page}=await setup(t);let calls=0;await page.route('**/api/v1/barcode-lookups/**',async r=>{calls++;await r.fulfill({status:503,json:{detail:'Synthetic provider unavailable'}})});await add(page,'comic');await code(page);await page.getByText('Barcode kept. There is no online lookup for this type. Enter the details below.').waitFor();assert.equal(calls,0);await page.locator('#find-title').fill('Synthetic comic');await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Synthetic comic added.',exact:true}).waitFor();await page.getByRole('button',{name:'Back to Comics',exact:true}).click();await add(page,'record');await code(page);await page.locator('.item-intake').getByRole('alert').filter({hasText:'Synthetic provider unavailable'}).waitFor();await page.locator('#find-title').fill('Manual after failure');assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);});
async function customCollection(context,label,fields=[]){
 const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));
 const suffix=crypto.randomUUID().slice(0,8);
 raw.type_definition.id=raw.collection.type_id=raw.collection.id=label+'-'+suffix;
 raw.collection.name='Synthetic '+label+' '+suffix;
 raw.type_definition.optional_fields=fields;
 const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});
 assert.equal(response.status(),200,await response.text());
 return response.json();
}
const signOutQuestion={
 saving:'confirm: Your item is still being saved. If you sign out now, any unsaved changes are lost, and you will not see whether your item or other unconfirmed changes were saved. Sign out anyway?',
 unclear:'confirm: Your last Add an item save is not confirmed. If you sign out now, its draft and any other unsaved changes are lost, and you will not see whether unconfirmed changes were saved. Sign out anyway?',
};
const unclearMessage='Saving needs confirmation. Inspect the collection before creating another copy.';
async function assertUnclear(page,title){
 const intake=page.locator('.item-intake'),message=intake.getByRole('alert');
 await message.waitFor();
 assert.equal(await message.count(),1);
 assert.equal((await message.innerText()).replace(/\s+/g,' '),unclearMessage+' Check collection Clear inspected draft');
 assert.equal(await intake.getByRole('button',{name:'Retry same save',exact:true}).count(),0);
 assert.equal(await page.locator('#find-title').inputValue(),title);
 const save=intake.getByRole('button',{name:'Save item',exact:true});
 assert.equal(await save.isDisabled(),true);
 // A form submitted without its button must not send either.
 await intake.getByRole('form',{name:'Add an item',exact:true}).evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
}
for(const width of [1440,390])for(const kind of ['built-in','custom'])for(const failure of ['dropped response after saving','server error'])
test(`unclear ${kind} save with a ${failure} is checked, never resent at ${width}px`,async t=>{
 const {page,context}=await setup(t,width);
 const collection=kind==='custom'?await customCollection(context,'unclear',[{id:'finish',label:'Finish',input:'text',max_length:40}]):null;
 const target=collection?'custom:'+collection.id:'record',name=collection?collection.name:'Albums';
 const title='Unclear synthetic '+crypto.randomUUID().slice(0,8);
 const path=collection?`/api/v1/custom-collections/${collection.id}/copies`:'/api/v1/inventory';
 const rows=async()=>(await(await context.request.get(base+'/api/v1/inventory?limit=100&q='+encodeURIComponent(title))).json()).length;
 let sends=0;
 await page.route(url=>url.pathname===path,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  sends++;
  if(failure==='server error')return route.fulfill({status:503,json:{detail:'Synthetic server error'}});
  assert.ok((await route.fetch()).ok());
  return route.abort('failed');
 });
 await page.reload();
 // A search left on the collection must not hide the item being looked for.
 await chooseCollection(page,'');
 await page.getByLabel('Find a copy',{exact:true}).fill('matches nothing');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('button',{name:'Add an item',exact:true}).click();
 await page.locator('#intake-destination').selectOption(target);
 await page.locator('#find-title').fill(title);
 if(collection)await page.getByLabel('Finish (optional)',{exact:true}).fill('Keep this finish');
 else await page.locator('#find-artist').fill('Keep this artist');
 await page.getByRole('button',{name:'Save item',exact:true}).dblclick();
 await assertUnclear(page,title);
 const shots=process.env.RELICRAT_TEST_ARTIFACTS;
 if(shots&&failure==='server error'){await mkdir(shots,{recursive:true});await page.screenshot({path:`${shots}/unclear-${kind}-${width}.png`,fullPage:true});}

 // Another collection and All items both bring back the same blocked draft.
 for(const elsewhere of ['movie','']){
  await add(page,elsewhere);
  await assertUnclear(page,title);
  assert.equal(await page.locator('#intake-destination').inputValue(),target);
  assert.equal(await page.locator('#intake-destination').isDisabled(),true);
 }
 if(shots&&failure==='server error')await page.screenshot({path:`${shots}/returned-${kind}-${width}.png`,fullPage:true});

 await page.getByRole('button',{name:'Check collection',exact:true}).click();
 await page.getByRole('heading',{name,exact:true,level:1}).waitFor();
 assert.equal(await page.getByLabel('Find a copy',{exact:true}).inputValue(),'');
 const saved=failure==='server error'?0:1;
 if(saved)await page.getByRole('button',{name:new RegExp(title)}).waitFor();
 else await page.locator('.result-status').filter({hasText:/^\d+ cop/}).waitFor();
 assert.equal(await page.getByRole('button',{name:new RegExp(title)}).count(),saved);
 if(shots)await page.screenshot({path:`${shots}/checked-${kind}-${saved?'saved':'absent'}-${width}.png`,fullPage:true});

 await page.getByRole('button',{name:'Add an item',exact:true}).click();
 await page.getByRole('heading',{name:'Add to '+name,exact:true}).waitFor();
 await assertUnclear(page,title);
 assert.equal(await page.locator(collection?'.item-intake input[maxlength="40"]':'#find-artist').inputValue(),collection?'Keep this finish':'Keep this artist');
 const clear=page.getByRole('button',{name:'Clear inspected draft',exact:true});
 page.once('dialog',dialog=>dialog.dismiss());await clear.click();
 await assertUnclear(page,title);
 page.once('dialog',dialog=>dialog.accept());await clear.click();
 await page.locator('.item-intake').getByRole('alert').waitFor({state:'detached'});
 assert.equal(await page.locator('#find-title').inputValue(),'');
 await page.locator('#find-title').fill('Next item');
 assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);
 assert.equal(sends,1);
 assert.equal(await rows(),saved);
});
for(const width of [1440,390])for(const kind of ['built-in','custom'])
test(`leaving the page cannot drop an unclear ${kind} save unasked at ${width}px`,async t=>{
 const {page,context}=await setup(t,width);
 const collection=kind==='custom'?await customCollection(context,'leaving'):null;
 const target=collection?'custom:'+collection.id:'record';
 const path=collection?`/api/v1/custom-collections/${collection.id}/copies`:'/api/v1/inventory';
 const title='Leaving synthetic '+crypto.randomUUID().slice(0,8);
 const count=async()=>(await(await context.request.get(base+'/api/v1/inventory?limit=100&q='+encodeURIComponent(title))).json()).length;
 let sends=0,drop=true;
 await page.route(url=>url.pathname===path,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  sends++;if(!drop)return route.continue();
  assert.ok((await route.fetch()).ok());return route.abort('failed');
 });
 await page.reload();
 const dialogs=[];let accept=false;
 page.on('dialog',async dialog=>{dialogs.push(dialog.type()+(dialog.type()==='confirm'?': '+dialog.message():''));await(accept?dialog.accept():dialog.dismiss());});
 // A marker that only a real page load removes.
 const mark=()=>page.evaluate(()=>{window.samePage=true;}),same=()=>page.evaluate(()=>window.samePage===true);
 const brand=page.getByRole('link',{name:'RelicRat',exact:true});
 const messageFocused=()=>page.waitForFunction(()=>document.activeElement?.matches('.item-intake [role=alert]'));
 async function startOver(){await mark();await add(page,target);await page.locator('#find-title').fill(title);await page.getByRole('button',{name:'Save item',exact:true}).click();await assertUnclear(page,title);}
 async function signOut(){if(width<760)await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('button',{name:'Sign out',exact:true}).click();}
 await startOver();

 const buttons=await Promise.all(['Check collection','Clear inspected draft'].map(name=>page.getByRole('button',{name,exact:true}).boundingBox()));
 const gap=Math.max(buttons[1].x-buttons[0].x-buttons[0].width,buttons[1].y-buttons[0].y-buttons[0].height);
 assert.ok(gap>=8,`recovery buttons are ${gap}px apart`);
 assert.ok(buttons.every(box=>box.height>=44));
 const shots=process.env.RELICRAT_TEST_ARTIFACTS;
 if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:`${shots}/leaving-${kind}-${width}.png`,fullPage:true});}

 // Brand link: from intake, after Check collection, from another collection, an open copy and settings.
 const from={
  intake:async()=>{},
  check:async()=>{await page.getByRole('button',{name:'Check collection',exact:true}).click();await page.locator('.item-intake').waitFor({state:'hidden'});},
  browse:async()=>{await chooseCollection(page,'movie');},
  copy:async()=>{await chooseCollection(page,target);if(await page.locator('#collection-browse-view').isVisible())await page.locator('#collection-browse-view').selectOption('copies');await page.getByRole('button',{name:new RegExp(title)}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();},
  settings:async()=>{if(width<760)await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('button',{name:'Manage collections',exact:true}).click();await page.locator('.item-intake').waitFor({state:'hidden'});},
 };
 for(const go of Object.values(from)){
  await go();await brand.click();
  await messageFocused();await assertUnclear(page,title);
  assert.equal(await same(),true);
 }
 assert.deepEqual(dialogs,[]);
 assert.equal(sends,1);

 // Reload warns; staying keeps the draft.
 await page.evaluate(()=>{setTimeout(()=>location.reload(),0);});
 await page.waitForEvent('dialog',{timeout:5000}).catch(()=>{});
 assert.deepEqual(dialogs.splice(0),['beforeunload']);
 assert.equal(await same(),true);await assertUnclear(page,title);

 // Sign out asks once, naming the save. Cancel stays signed in.
 const question=signOutQuestion.unclear;
 let logouts=0;await page.route('**/api/v1/auth/logout',route=>{logouts++;return logouts===1?route.fulfill({status:503,json:{}}):route.continue();});
 await signOut();
 assert.deepEqual(dialogs.splice(0),[question]);assert.equal(logouts,0);await assertUnclear(page,title);
 // A failed sign-out leaves the save protected.
 accept=true;
 if(width<760)await page.keyboard.press('Escape');
 await signOut();await page.getByText('Sign out could not be confirmed. Try again.',{exact:true}).waitFor();
 assert.deepEqual(dialogs.splice(0),[question]);
 accept=false;
 await page.evaluate(()=>{setTimeout(()=>location.reload(),0);});
 await page.waitForEvent('dialog',{timeout:5000}).catch(()=>{});
 assert.deepEqual(dialogs.splice(0),['beforeunload']);assert.equal(await same(),true);

 // After Clear inspected draft, neither an ordinary draft nor a normal save warns.
 accept=true;await page.getByRole('button',{name:'Clear inspected draft',exact:true}).click();
 await page.locator('.item-intake').getByRole('alert').waitFor({state:'detached'});
 assert.equal(dialogs.splice(0).length,1);
 await page.locator('#find-title').fill('Ordinary draft');
 await brand.click();await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');
 drop=false;await mark();await add(page,target);
 await page.locator('#find-title').fill(title+' saved');await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByRole('heading',{name:title+' saved added.',exact:true}).waitFor();
 await page.reload();
 assert.deepEqual(dialogs,[]);assert.equal(sends,2);assert.equal(await count(),2);

 // Accepting Sign out leaves after that one question.
 drop=true;await startOver();await signOut();await page.waitForURL('**/login');
 assert.deepEqual(dialogs,[question]);assert.equal(sends,3);
});
for(const width of [1440,390])for(const kind of ['built-in','custom'])for(const outcome of ['confirmed','dropped','rejected'])
test(`leaving during a ${kind} save that is then ${outcome} stays guarded at ${width}px`,async t=>{
 const {page,context}=await setup(t,width);
 const collection=kind==='custom'?await customCollection(context,'saving'):null;
 const target=collection?'custom:'+collection.id:'record';
 const path=collection?`/api/v1/custom-collections/${collection.id}/copies`:'/api/v1/inventory';
 const title='Saving synthetic '+crypto.randomUUID().slice(0,8);
 let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
 await page.route(url=>url.pathname===path,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  sends++;
  if(outcome==='rejected'){await held;return route.fulfill({status:422,json:{detail:'Synthetic rejection'}});}
  const response=await route.fetch();assert.ok(response.ok());await held;
  return outcome==='dropped'?route.abort('failed'):route.fulfill({response});
 });
 let logouts=0;await page.route('**/api/v1/auth/logout',route=>{logouts++;return route.fulfill({status:503,json:{}});});
 // An opened copy stays mounted and has its own guard, which must not answer for this save.
 const other=await context.request.post(base+'/api/v1/inventory',{data:{title:title+' other',collection_type:'movie'},headers:{Origin:base}});assert.equal(other.status(),201);
 await page.reload();
 await chooseCollection(page,'movie');
 if(await page.locator('#collection-browse-view').isVisible())await page.locator('#collection-browse-view').selectOption('copies');
 await page.getByRole('button',{name:new RegExp(title+' other')}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();
 await page.evaluate(()=>{window.samePage=true;});
 const same=()=>page.evaluate(()=>window.samePage===true),dialogs=[];
 page.on('dialog',async dialog=>{dialogs.push(dialog.type()+(dialog.type()==='confirm'?': '+dialog.message():''));await dialog.dismiss();});
 async function tryReload(){await page.evaluate(()=>{setTimeout(()=>location.reload(),0);});await page.waitForEvent('dialog',{timeout:5000}).catch(()=>{});assert.deepEqual(dialogs.splice(0),['beforeunload']);assert.equal(await same(),true);}
 await add(page,target);await page.locator('#find-title').fill(title);
 await page.getByRole('button',{name:'Save item',exact:true}).click();
 const saving=page.getByRole('button',{name:'Saving…',exact:true});await saving.waitFor();
 const brand=page.getByRole('link',{name:'RelicRat',exact:true});

 await brand.click();
 await page.waitForFunction(()=>document.activeElement?.id==='add-find');
 assert.equal(await saving.isDisabled(),true);
 await page.waitForFunction(()=>{const box=document.querySelector('.item-intake button[type="submit"].primary').getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight;});
 assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal(await same(),true);assert.deepEqual(dialogs,[]);
 await tryReload();
 if(width<760)await page.getByRole('button',{name:'Menu',exact:true}).click();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 assert.deepEqual(dialogs.splice(0),[signOutQuestion.saving]);
 assert.equal(logouts,0);assert.equal(await saving.isVisible(),true);assert.equal(sends,1);

 // Ask for a page exit at the moment the result appears, before any later task can run.
 await page.evaluate(()=>{const intake=document.querySelector('.item-intake');new MutationObserver((_,observer)=>{
  if(!/ added\.|Synthetic rejection|Saving needs confirmation/.test(intake.textContent))return;
  observer.disconnect();window.warnedAtResult=!window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
 }).observe(intake,{childList:true,subtree:true,characterData:true});});
 release();
 if(outcome==='dropped'){
  await assertUnclear(page,title);
  assert.equal(await page.evaluate(()=>window.warnedAtResult),true);
  await tryReload();
  await brand.click();await page.waitForFunction(()=>document.activeElement?.matches('.item-intake [role=alert]'));
  await assertUnclear(page,title);assert.equal(await same(),true);
 }else{
  if(outcome==='confirmed')await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();
  else{await page.locator('.item-intake').getByRole('alert').filter({hasText:'Synthetic rejection'}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);}
  assert.equal(await page.evaluate(()=>window.warnedAtResult),false);
  await page.reload();
 }
 assert.deepEqual(dialogs,[]);assert.equal(sends,1);
 const rows=await(await context.request.get(base+'/api/v1/inventory?limit=100&q='+encodeURIComponent(title))).json();
 assert.equal(rows.filter(row=>row.title===title).length,outcome==='rejected'?0:1);
});
// Starts a real save whose response is held (saving) or dropped (unclear).
async function pendingSave(t,width,kind,state,prepare=async()=>{}){
 const {page,context}=await setup(t,width);
 const collection=kind==='custom'?await customCollection(context,'pending'):null;
 const target=collection?'custom:'+collection.id:'record';
 const path=collection?`/api/v1/custom-collections/${collection.id}/copies`:'/api/v1/inventory';
 const title='Pending synthetic '+crypto.randomUUID().slice(0,8),dialogs=[],control={accept:false};
 let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
 await page.route(url=>url.pathname===path,async route=>{
  if(route.request().method()!=='POST')return route.continue();
  sends++;const response=await route.fetch();assert.ok(response.ok());
  if(state==='unclear')return route.abort('failed');
  await held;return route.fulfill({response});
 });
 await page.reload();await prepare(page,context,title);
 page.on('dialog',async dialog=>{dialogs.push(dialog.type()+(dialog.type()==='confirm'?': '+dialog.message():''));await(control.accept?dialog.accept():dialog.dismiss());});
 await add(page,target);await page.locator('#find-title').fill(title);
 await page.getByRole('button',{name:'Save item',exact:true}).click();
 if(state==='unclear')await assertUnclear(page,title);else await page.getByRole('button',{name:'Saving…',exact:true}).waitFor();
 return {page,context,title,dialogs,control,release,sends:()=>sends};
}
async function openDirtyCopy(page,context,title){
 const response=await context.request.post(base+'/api/v1/inventory',{data:{title:title+' other',collection_type:'movie'},headers:{Origin:base}});assert.equal(response.status(),201);
 await chooseCollection(page,'movie');
 if(await page.locator('#collection-browse-view').isVisible())await page.locator('#collection-browse-view').selectOption('copies');
 await page.getByRole('button',{name:new RegExp(title+' other')}).click();
 await page.getByRole('button',{name:'Edit details',exact:true}).click();
 await page.waitForFunction(()=>document.activeElement===document.querySelector('.copy-details-form form input'));
 await page.locator('#copy-title').fill('Unsaved copy edit');
 await page.getByRole('button',{name:'Back to item',exact:true}).click();
}
async function pressSignOut(page){const button=page.getByRole('button',{name:'Sign out',exact:true});if(!await button.isVisible())await page.getByRole('button',{name:'Menu',exact:true}).click();await button.click();}
async function stayOnReload(page,dialogs){await page.evaluate(()=>{setTimeout(()=>location.reload(),0);});await page.waitForEvent('dialog',{timeout:5000}).catch(()=>{});assert.deepEqual(dialogs.splice(0),['beforeunload']);}
for(const width of [1440,390])for(const kind of ['built-in','custom'])for(const state of ['saving','unclear'])
test(`Sign out asks once for a ${state} ${kind} save and unsaved copy edits at ${width}px`,async t=>{
 const {page,title,dialogs,control,release,sends}=await pendingSave(t,width,kind,state,openDirtyCopy);
 const question=signOutQuestion[state];
 let logouts=0,finish;const held=new Promise(resolve=>{finish=resolve;});
 await page.route('**/api/v1/auth/logout',async route=>{logouts++;if(logouts===1)return route.fulfill({status:503,json:{}});await held;return route.continue();});
 const draftsKept=async()=>{assert.equal(await page.locator('#find-title').inputValue(),title);assert.equal(await page.locator('#copy-title').inputValue(),'Unsaved copy edit');};
 await pressSignOut(page);
 assert.deepEqual(dialogs.splice(0),[question]);assert.equal(logouts,0);await draftsKept();
 control.accept=true;await pressSignOut(page);
 await page.getByText('Sign out could not be confirmed. Try again.',{exact:true}).waitFor();
 assert.deepEqual(dialogs.splice(0),[question]);await draftsKept();
 control.accept=false;await stayOnReload(page,dialogs);await draftsKept();
 control.accept=true;await pressSignOut(page);
 // The item save finishing during an accepted sign-out must not bring the copy's warning back.
 if(state==='saving'){release();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();}
 finish();await page.waitForURL('**/login');
 assert.deepEqual(dialogs,[question]);assert.equal(logouts,2);assert.equal(sends(),1);
});
for(const width of [1440,390])for(const kind of ['built-in','custom'])
test(`a failed sign-out during a ${kind} save leaves ordinary copy warnings as they were at ${width}px`,async t=>{
 const {page,title,dialogs,control,release}=await pendingSave(t,width,kind,'saving',openDirtyCopy);
 let fail=true;await page.route('**/api/v1/auth/logout',route=>fail?route.fulfill({status:503,json:{}}):route.continue());
 control.accept=true;await pressSignOut(page);await page.getByText('Sign out could not be confirmed. Try again.',{exact:true}).waitFor();
 assert.deepEqual(dialogs.splice(0),[signOutQuestion.saving]);
 release();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();
 control.accept=false;await stayOnReload(page,dialogs);
 // With no item save pending, Sign out keeps the copy's own question and warning.
 fail=false;control.accept=true;await pressSignOut(page);await page.waitForURL('**/login');
 assert.deepEqual(dialogs,['confirm: Discard the unsaved changes to this copy and open another item?','beforeunload']);
});
for(const width of [1440,390])for(const kind of ['built-in','custom'])for(const choice of ['leaves','stays'])
test(`an expired session asks once when the collector ${choice} with an unclear ${kind} save at ${width}px`,async t=>{
 const {page,context,title,dialogs,control,sends}=await pendingSave(t,width,kind,'unclear');
 let refused=0,finished;const late=new Promise(resolve=>{finished=resolve;});
 page.on('response',response=>{if(response.status()===401)refused++;});
 // One read of the same action answers well after the first question was dismissed.
 let delay=true;await page.route(url=>url.pathname==='/api/v1/inventory',async route=>{
  if(route.request().method()!=='GET'||!delay||choice==='leaves')return route.fallback();
  delay=false;const response=await route.fetch();await new Promise(resolve=>setTimeout(resolve,1000));await route.fulfill({response});finished();
 });
 await context.clearCookies();
 control.accept=choice==='leaves';
 await page.getByRole('button',{name:'Check collection',exact:true}).click();
 if(choice==='leaves'){await page.waitForURL('**/login');assert.deepEqual(dialogs,['beforeunload']);assert.equal(sends(),1);return;}
 await late;await page.waitForTimeout(500);
 assert.ok(refused>=2,`only ${refused} refused reads`);
 assert.deepEqual(dialogs.splice(0),['beforeunload']);
 assert.equal(await page.locator('#find-title').inputValue(),title);
 // Something new that is refused may ask again, once.
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.waitForTimeout(500);
 assert.deepEqual(dialogs.splice(0),['beforeunload']);
 await page.getByRole('link',{name:'RelicRat',exact:true}).click();
 await assertUnclear(page,title);
 await page.waitForTimeout(500);
 assert.ok(dialogs.length<=1);dialogs.length=0;
 control.accept=true;await page.locator('.item-intake').getByRole('button',{name:'Check collection',exact:true}).click();
 await page.waitForURL('**/login');
 assert.deepEqual(dialogs,['beforeunload']);assert.equal(sends(),1);
});
test('a custom 409 does not prove that nothing was saved, so it stays unclear',async t=>{
 const {page,context}=await setup(t);const collection=await customCollection(context,'conflict');let sends=0;
 await page.route(`**/api/v1/custom-collections/${collection.id}/copies`,route=>{sends++;return route.fulfill({status:409,json:{detail:'Synthetic identifier conflict'}});});
 await page.reload();await add(page,'custom:'+collection.id);
 await page.locator('#find-title').fill('Conflicting figure');
 await page.getByRole('button',{name:'Save item',exact:true}).click();
 await assertUnclear(page,'Conflicting figure');
 assert.equal(await page.getByRole('button',{name:'Reload field controls',exact:true}).count(),0);
 assert.equal(sends,1);
});
test('a field removed from a changed definition is explained and left out of the next save',async t=>{
 const {page,context}=await setup(t);
 const field=(id,label)=>({id,label,input:'text',max_length:40});
 const collection=await customCollection(context,'removed',[field('finish','Finish'),field('stand','Stand')]);
 const sent=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith(`/custom-collections/${collection.id}/copies`))sent.push(r.postDataJSON());});
 await page.reload();await add(page,'custom:'+collection.id);
 await page.locator('#find-title').fill('Revised figure');
 await page.getByLabel('Finish (optional)',{exact:true}).fill('Matte');
 await page.getByLabel('Stand (optional)',{exact:true}).fill('Clear stand');
 const definition=structuredClone(collection.proposal.type_definition);
 definition.optional_fields=definition.optional_fields.filter(f=>f.id!=='stand');
 const revised=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{data:{expected_revision:collection.type_revision,definition},headers:{Origin:base}});
 assert.equal(revised.status(),200,await revised.text());
 await page.getByRole('button',{name:'Save item',exact:true}).click();
 const intake=page.locator('.item-intake');
 await intake.getByRole('alert').filter({hasText:'Item not saved. The fields in this collection changed. Reload them, then review your draft.'}).waitFor();
 assert.equal(await intake.getByText(unclearMessage,{exact:false}).count(),0);
 const shots=process.env.RELICRAT_TEST_ARTIFACTS;
 async function shot(name){if(!shots)return;await mkdir(shots,{recursive:true});for(const width of [390,1440]){await page.setViewportSize({width,height:1100});await page.screenshot({path:`${shots}/${name}-${width}.png`,fullPage:true});}}
 await shot('definition-changed');
 await intake.getByRole('button',{name:'Reload field controls',exact:true}).click();
 await intake.getByText('Stand is no longer in this collection, so “Clear stand” will not be saved. Add it to Notes to keep it.',{exact:true}).waitFor();
 await shot('definition-reloaded');
 assert.equal(await page.locator('#find-title').inputValue(),'Revised figure');
 assert.equal(await page.getByLabel('Finish (optional)',{exact:true}).inputValue(),'Matte');
 assert.equal(sent.length,1);
 await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByRole('heading',{name:'Revised figure added.',exact:true}).waitFor();
 assert.equal(sent.length,2);
 assert.deepEqual(sent[1].custom_details,{finish:'Matte'});
 const copies=await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json();
 assert.equal(copies.length,1);
});
test('opted-in artwork is only sent with final Save, while a failed write retains the choice',async t=>{const {page}=await setup(t);const result=structuredClone(data);result.candidates[0].cover_url='/api/v1/barcode-lookups/record/00000000-0000-0000-0000-000000000001/cover';await page.route('**/api/v1/barcode-lookups/record',r=>r.fulfill({json:result}));await page.route('**/api/v1/barcode-lookups/record/*/cover',r=>r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC','base64')}));let payload=null;await page.route('**/api/v1/inventory',async r=>{if(r.request().method()!=='POST')return r.continue();payload=r.request().postDataJSON();await r.fulfill({status:422,json:{detail:'Synthetic artwork import rejected; no copy created'}})});await add(page,'record');await code(page);await page.getByRole('button',{name:/Synthetic Album.*Review this match/}).click();const checkbox=page.getByRole('checkbox',{name:/Include catalog cover/});assert.equal(await checkbox.isChecked(),false);assert.equal(payload,null);await checkbox.check();await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByText('Synthetic artwork import rejected; no copy created',{exact:true}).waitFor();assert.deepEqual(payload.catalog_cover,{provider:'musicbrainz',candidate_id:data.candidates[0].id});assert.equal(await checkbox.isChecked(),true);assert.equal(await page.locator('#find-title').inputValue(),'Synthetic Album');assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);});
test('leaving a delayed custom definition does not keep built-in intake disabled',async t=>{const {page,context}=await setup(t);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='slow-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='slow-'+suffix;raw.collection.name='Synthetic slow '+suffix;const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(response.status(),200,await response.text());const collection=await response.json();await page.reload();let release;const gate=new Promise(resolve=>{release=resolve;setTimeout(resolve,15000)});await page.route(`**/api/v1/custom-collections/${collection.id}`,async route=>{await gate;try{await route.continue()}catch{}});await add(page,'custom:'+collection.id);await page.getByText('Loading collection fields…',{exact:true}).waitFor();await chooseCollection(page,'movie');await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.getByRole('heading',{name:'Add to Movies',exact:true}).waitFor();await page.locator('#find-title').fill('After delayed custom');assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);release();});
test('a changed custom definition can reload without losing entered values or creating a stale copy',async t=>{const {page,context}=await setup(t);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='revision-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='revision-'+suffix;raw.collection.name='Synthetic revised '+suffix;const created=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(created.status(),200,await created.text());const collection=await created.json();await page.reload();await add(page,'custom:'+collection.id);await page.locator('#find-title').fill('Retained revision draft');const definition=structuredClone(collection.proposal.type_definition);definition.title.label='Revised figure name';const revised=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{data:{expected_revision:collection.type_revision,definition},headers:{Origin:base}});assert.equal(revised.status(),200,await revised.text());const rejected=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}/copies`);await page.getByRole('button',{name:'Save item',exact:true}).click();const rejection=await rejected;assert.equal(rejection.status(),412,await rejection.text());await page.locator('.item-intake').getByRole('button',{name:'Reload field controls',exact:true}).waitFor();assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,0);await page.locator('.item-intake').getByRole('button',{name:'Reload field controls',exact:true}).click();await page.getByLabel('Revised figure name',{exact:true}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),'Retained revision draft');await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Retained revision draft added.',exact:true}).waitFor();assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,1);});
