import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {chooseCollection} from './journey-test-helpers.mjs';
import {add,assertUnclear,base,customCollection,newCustomCollection,setup,unclearMessage} from './item-intake-helpers.mjs';

// Custom fields that load late, fail or change while an item is being added.
// Most cases change a definition, so each needs its own collection. Keep the file under 50.
async function lastManage(page,collection){const manage=page.getByRole('button',{name:'Manage collections',exact:true});if(!await manage.isVisible())await page.getByRole('button',{name:'Menu',exact:true}).click();await manage.click();const row=page.locator('.management-list>li').filter({has:page.getByRole('heading',{name:collection.name,exact:true})});await row.getByRole('button',{name:'Field controls',exact:true}).click();await page.getByLabel('Control for Finish',{exact:true}).waitFor();}
async function lastLeaveManagement(page){await page.locator('#collection-management').getByRole('button',{name:'Back to collections',exact:true}).click();await page.locator('#collection-management').getByRole('button',{name:'Back to inventory',exact:true}).click();}
const lastField=(id,label)=>({id,label,input:'text',max_length:100});
for(const width of [1440,390])for(const draft of [false,true])for(const change of ['add','remove','rename','unchanged'])for(const read of change==='unchanged'?['slow']:['slow','failed'])
test(`last: ${change} fields after management with ${draft?'a draft':'no draft'} and ${read} recheck at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await newCustomCollection(context,'fresh-fields',[lastField('finish','Finish'),lastField('stand','Stand')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).waitFor();if(draft){await page.locator('#find-title').fill('Retained title');await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('.item-intake').getByLabel('Stand (optional)',{exact:true}).fill('Display');}await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await lastManage(page,collection);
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
 const {page,context}=await setup(t,width),collection=await newCustomCollection(context,'control-refresh',[lastField('finish','Finish')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('#find-title').fill('Keep management draft');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await lastManage(page,collection);await page.getByLabel('Control for Finish',{exact:true}).selectOption('select');await page.getByLabel('Choices for Finish (one per line)',{exact:true}).fill('Matte\nGloss');await page.getByRole('button',{name:'Review field changes',exact:true}).click();await page.getByRole('checkbox',{name:/I reviewed the field changes/}).check();const saved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/definition'));await page.getByRole('button',{name:'Apply field controls',exact:true}).click();assert.equal((await saved).status(),200);await lastLeaveManagement(page);await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.item-intake select')?.tagName==='SELECT');const finish=page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true});await page.waitForFunction(()=>Array.from(document.querySelectorAll('.item-intake select')).some(e=>Array.from(e.options).some(o=>o.value==='Gloss')));assert.equal(await finish.inputValue(),'Matte');assert.equal(await page.locator('#find-title').inputValue(),'Keep management draft');
});
for(const width of [1440,390])test(`last: a pending custom recheck cannot change an unclear draft at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await newCustomCollection(context,'unclear-recheck',[lastField('finish','Finish')]);await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).fill('Matte');await page.locator('#find-title').fill('Locked custom draft');await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();
 const definition=structuredClone(collection.proposal.type_definition);definition.optional_fields[0].label='Late surface';assert.equal((await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{headers:{Origin:base},data:{expected_revision:collection.type_revision,definition}})).status(),200);let release,reads=0,writes=0;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{reads++;const response=await r.fetch();await gate;try{await r.fulfill({response});}catch{}});await page.route(`**/api/v1/custom-collections/${collection.id}/copies`,r=>{writes++;return r.fulfill({status:503,json:{detail:'Synthetic unclear save'}});});
 await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(reads,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();release();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));assert.equal(await page.locator('.item-intake').getByLabel('Finish (optional)',{exact:true}).inputValue(),'Matte');assert.equal(await page.locator('.item-intake').getByLabel('Late surface (optional)',{exact:true}).count(),0);assert.equal(await page.locator('#find-title').inputValue(),'Locked custom draft');assert.equal(writes,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isDisabled(),true);
});

test('review: failed custom fields explain Save and focus reload without writing',async t=>{
 const {page,context}=await setup(t),collection=await customCollection(context,'failed-fields');await page.reload();await page.route(`**/api/v1/custom-collections/${collection.id}`,r=>r.fulfill({status:503,json:{detail:'Synthetic fields unavailable'}}));
 await add(page,'custom:'+collection.id,{fields:false});await page.locator('.item-intake').getByRole('alert').waitFor();await page.locator('#find-title').fill('Keep failed-fields title');await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByText('The collection fields could not be loaded. Reload them before saving this item.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Reload field controls',exact:true}).evaluate(e=>e===document.activeElement),true);assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,0);
});
test('review: reopening a loaded custom draft rechecks without disabling its save',async t=>{
 const {page,context}=await setup(t),collection=await customCollection(context,'loaded-fields');await page.reload();await add(page,'custom:'+collection.id);await page.getByLabel('Figure name',{exact:true}).waitFor();await page.locator('#find-title').fill('Retain loaded custom fields');let reads=0,release;const pending=new Promise(resolve=>{release=resolve;});t.after(()=>release());
 await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{reads++;await pending;return r.continue();});await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(reads,1);assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);assert.equal(await page.locator('#find-title').inputValue(),'Retain loaded custom fields');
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
 const collection=await newCustomCollection(context,'removed',[field('finish','Finish'),field('stand','Stand')]);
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
test('leaving a delayed custom definition does not keep built-in intake disabled',async t=>{const {page,context}=await setup(t);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='slow-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='slow-'+suffix;raw.collection.name='Synthetic slow '+suffix;const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(response.status(),200,await response.text());const collection=await response.json();await page.reload();let release;const gate=new Promise(resolve=>{release=resolve;setTimeout(resolve,15000)});await page.route(`**/api/v1/custom-collections/${collection.id}`,async route=>{await gate;try{await route.continue()}catch{}});await add(page,'custom:'+collection.id,{fields:false});await page.getByText('Loading collection fields…',{exact:true}).waitFor();await chooseCollection(page,'movie');await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.getByRole('heading',{name:'Add to Movies',exact:true}).waitFor();await page.locator('#find-title').fill('After delayed custom');assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);release();});
test('a changed custom definition can reload without losing entered values or creating a stale copy',async t=>{const {page,context}=await setup(t);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='revision-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='revision-'+suffix;raw.collection.name='Synthetic revised '+suffix;const created=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(created.status(),200,await created.text());const collection=await created.json();await page.reload();await add(page,'custom:'+collection.id);await page.locator('#find-title').fill('Retained revision draft');const definition=structuredClone(collection.proposal.type_definition);definition.title.label='Revised figure name';const revised=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{data:{expected_revision:collection.type_revision,definition},headers:{Origin:base}});assert.equal(revised.status(),200,await revised.text());const rejected=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}/copies`);await page.getByRole('button',{name:'Save item',exact:true}).click();const rejection=await rejected;assert.equal(rejection.status(),412,await rejection.text());await page.locator('.item-intake').getByRole('button',{name:'Reload field controls',exact:true}).waitFor();assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,0);await page.locator('.item-intake').getByRole('button',{name:'Reload field controls',exact:true}).click();await page.getByLabel('Revised figure name',{exact:true}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),'Retained revision draft');await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('heading',{name:'Retained revision draft added.',exact:true}).waitFor();assert.equal((await(await context.request.get(base+`/api/v1/inventory?custom_collection_id=${collection.id}`)).json()).length,1);});

// Opens a loaded collection again with its recheck held, so a save can overtake the read.
async function heldRecheck(t,label,width=1440){
 const {page,context}=await setup(t,width),collection=await newCustomCollection(context,label,[lastField('finish','Finish')]);
 await page.reload();await add(page,'custom:'+collection.id);await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();
 const state={reads:0,sends:0,fail:false,stale:null};let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());
 await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{state.reads++;const response=state.stale?{json:state.stale}:{response:await r.fetch()};await gate;try{await r.fulfill(state.fail?{status:503,json:{detail:'Synthetic late recheck failure'}}:response);}catch{}});
 page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}/copies`)state.sends++;});
 async function answer(){const done=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===`/api/v1/custom-collections/${collection.id}`);release();await done;await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
 async function change(){const definition=structuredClone(collection.proposal.type_definition);definition.optional_fields[0].label='Surface';const saved=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{headers:{Origin:base},data:{expected_revision:collection.type_revision,definition}});assert.equal(saved.status(),200,await saved.text());}
 async function reopen(){await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.locator('#find-title').fill('Overtaking figure');}
 return {page,context,collection,state,answer,change,reopen,intake:page.locator('.item-intake')};
}
const changedMessage='The fields in this collection changed.';
for(const width of [1440,390])test(`a recheck that fails after the item was saved stays off the confirmation at ${width}px`,async t=>{
 const {page,state,answer,reopen,intake}=await heldRecheck(t,'late-failure',width);state.fail=true;
 await reopen();await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByRole('heading',{name:'Overtaking figure added.',exact:true}).waitFor();
 await answer();assert.equal(state.reads,1);assert.equal(await intake.getByRole('alert').count(),0);
 assert.equal(await page.getByRole('heading',{name:'Overtaking figure added.',exact:true}).isVisible(),true);assert.equal(state.sends,1);
});
test('the message to reload changed fields goes once the waiting recheck brings them',async t=>{
 const {page,state,answer,change,reopen,intake}=await heldRecheck(t,'recheck-after');await change();
 await reopen();await page.getByRole('button',{name:'Save item',exact:true}).click();
 await intake.getByRole('alert').filter({hasText:changedMessage+' Reload them'}).waitFor();
 await answer();await intake.getByLabel('Surface (optional)',{exact:true}).waitFor();
 assert.equal(await intake.getByRole('alert').count(),0);assert.equal(await page.locator('#find-title').inputValue(),'Overtaking figure');
 assert.equal(state.sends,1);await page.getByRole('button',{name:'Save item',exact:true}).click();
 await page.getByRole('heading',{name:'Overtaking figure added.',exact:true}).waitFor();assert.equal(state.sends,2);
});
test('a recheck with the old fields leaves the message to reload them',async t=>{
 const {page,collection,state,answer,change,reopen,intake}=await heldRecheck(t,'recheck-old');await change();state.stale=collection;
 await reopen();await page.getByRole('button',{name:'Save item',exact:true}).click();
 const message=intake.getByRole('alert').filter({hasText:changedMessage+' Reload them'});await message.waitFor();
 await answer();assert.equal(await message.count(),1);
 state.stale=null;await intake.getByRole('button',{name:'Reload field controls',exact:true}).click();
 await intake.getByLabel('Surface (optional)',{exact:true}).waitFor();assert.equal(await intake.getByRole('alert').count(),0);assert.equal(state.sends,1);
});
test('new fields that arrive before the refusal do not leave a request to reload them',async t=>{
 const {page,collection,state,answer,change,reopen,intake}=await heldRecheck(t,'recheck-first');await change();
 let refuse;const held=new Promise(r=>{refuse=r;});t.after(()=>refuse());
 await page.route(`**/api/v1/custom-collections/${collection.id}/copies`,async r=>{const response=await r.fetch();await held;await r.fulfill({response});});
 await reopen();await page.getByRole('button',{name:'Save item',exact:true}).click();await page.getByRole('button',{name:'Saving…',exact:true}).waitFor();
 await answer();await intake.getByLabel('Surface (optional)',{exact:true}).waitFor();refuse();
 await intake.getByRole('alert').filter({hasText:changedMessage+' Review your draft'}).waitFor();
 assert.equal(await intake.getByRole('button',{name:'Reload field controls',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isEnabled(),true);assert.equal(state.sends,1);
});
