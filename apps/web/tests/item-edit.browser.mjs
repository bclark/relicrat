import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {mainTab,moreTab,chooseCollection,chooseLocation,openDisclosure,skipSetup,openMove,openAddPhoto,openMore} from './journey-test-helpers.mjs';
import {add,assertUnclear} from './item-intake-helpers.mjs';
const base=process.env.RELICRAT_TEST_WEB_URL;assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
async function setup(t,width=1440){const browser=await chromium.launch({executablePath:process.env.RELICRAT_TEST_CHROME});t.after(()=>browser.close());const context=await browser.newContext({viewport:{width,height:1000}});assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}})).status(),200);await skipSetup(context.request,base);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));await page.goto(base);await page.locator('.collection-sidebar [data-collection="movie"]').waitFor({state:'attached'});return {page,context};}
async function create(context,data){const r=await context.request.post(base+'/api/v1/inventory',{data,headers:{Origin:base}});assert.equal(r.status(),201,await r.text());return r.json();}
async function open(page,type,title,name=new RegExp('^Open .*'+title)){await chooseCollection(page,type);if(!(await page.getByLabel('Browse view',{exact:true}).isVisible()))await page.getByRole('button',{name:/^Filters(?: \(\d+\))?$/,exact:true}).click();await page.getByLabel('Browse view',{exact:true}).selectOption('copies');await page.locator('#query').fill(title);await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('button',{name,exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();}
async function editDetails(page,name='Edit details'){
 // Opening schedules autofocus on the first input; fill must not race that focus change.
 await page.waitForFunction(()=>{const input=document.querySelector('.copy-details-form form input');return input&&!input.matches(':disabled');});
 await page.getByRole('button',{name,exact:true}).click();
 await page.waitForFunction(()=>document.activeElement===document.querySelector('.copy-details-form form input'));
}
async function capture(page,name){const dir=process.env.RELICRAT_CAPTURE_DIR;if(!dir)return;await mkdir(dir,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:dir+'/'+name+'.png',fullPage:true});}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC','base64');
test('focused editor: Back keeps the detail draft, independent storage and photos survive save',async t=>{const {page,context}=await setup(t);const title='North Window '+Date.now();const copy=await create(context,{title,description:'Synthetic sleeve note',collection_type:'record',record_details:{artist:'Tideline',format:'Vinyl'},edition_label:'Blue vinyl'});const location=await context.request.post(base+'/api/v1/storage-locations',{data:{name:'Synthetic Box B '+Date.now(),parent_id:null},headers:{Origin:base}});assert.equal(location.status(),201);const loc=await location.json();await open(page,'record',title);assert.equal(await page.locator('.collection').isVisible(),false);assert.equal(await page.getByRole('form',{name:'Edit copy details'}).isVisible(),false);await capture(page,'desktop-view');await editDetails(page);assert.equal(await page.locator('#copy-type').isVisible(),false);await page.getByRole('button',{name:'Back',exact:true}).click();await openMove(page);await chooseLocation(page.locator('#copy-location'),loc.id,'locations');await page.getByRole('status').filter({hasText:'Added to '+loc.name}).waitFor();await openAddPhoto(page);await page.getByLabel('Photo file',{exact:true}).setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'Upload photo',exact:true}).click();await page.getByRole('status').filter({hasText:'Photo saved.'}).waitFor();await editDetails(page);assert.equal(await page.getByRole('button',{name:'Save changes'}).isDisabled(),true);await page.locator('#copy-edition').fill('Numbered blue vinyl');assert.equal(await page.locator('#copy-edition').inputValue(),'Numbered blue vinyl');await capture(page,'desktop-edit');await page.setViewportSize({width:390,height:1000});await capture(page,'phone-edit');await page.getByRole('button',{name:'Back',exact:true}).click();await editDetails(page,'Continue editing');assert.equal(await page.locator('#copy-edition').inputValue(),'Numbered blue vinyl');await page.getByRole('button',{name:'Save changes'}).click();await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();const actual=await(await context.request.get(base+'/api/v1/inventory/'+copy.id)).json();assert.equal(actual.storage_location_id,loc.id);assert.equal(actual.description,'Synthetic sleeve note');assert.equal(actual.record_details.artist,'Tideline');assert.equal(actual.edition_label,'Numbered blue vinyl');assert.equal((await(await context.request.get(base+`/api/v1/inventory/${copy.id}/photos`)).json()).length,1);await capture(page,'phone-view');await page.getByRole('button',{name:'Back',exact:true}).click();assert.equal(await page.locator('#query').inputValue(),title);});
test('focused editor: configured Comics and Movies fields save without changing identity',async t=>{const {page,context}=await setup(t);for(const [type,details,id,value]of [['comic',{comic_details:{issue_number:'12',publisher:'Lantern Press'}},'copy-publisher','New Lantern'],['movie',{movie_details:{media_format:'Blu-ray',studio:'Northlight'}},'copy-studio','New Northlight']]){const title='Synthetic '+type+' '+Date.now();const copy=await create(context,{title,collection_type:type,...details});await open(page,type,title);await editDetails(page);await page.locator('#'+id).fill(value);await page.getByRole('button',{name:'Save changes'}).click();await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();const actual=await(await context.request.get(base+'/api/v1/inventory/'+copy.id)).json();assert.equal(actual.id,copy.id);assert.equal(actual.collection_type,type);assert.equal(actual[type==='comic'?'comic_details':'movie_details'][type==='comic'?'publisher':'studio'],value);await page.getByRole('button',{name:'Back',exact:true}).click();}});
test('focused editor: response lost after commit stays locked and saved-state inspection never retries',async t=>{const {page,context}=await setup(t,390);const title='Unconfirmed movie '+Date.now();const copy=await create(context,{title,collection_type:'movie'});await open(page,'movie',title);let writes=0;await page.route(`**/api/v1/inventory/${copy.id}/details`,async route=>{writes++;const response=await route.fetch();assert.equal(response.status(),200);await route.fulfill({status:502,json:{detail:'Synthetic response lost'}});});await editDetails(page);await page.locator('#copy-title').fill(title+' revised');await page.getByRole('button',{name:'Save changes'}).click();await page.getByRole('status').filter({hasText:'Save needs review'}).waitFor();assert.equal(await page.getByRole('button',{name:'Save changes'}).isDisabled(),true);await capture(page,'phone-recovery');await page.getByRole('button',{name:'Inspect saved details'}).click();await page.getByRole('heading',{name:'Saved record — separate from your draft'}).waitFor();assert.equal(await page.locator('#copy-title').inputValue(),title+' revised');assert.equal(writes,1);page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Reload copy',exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();assert.equal(writes,1);assert.equal((await(await context.request.get(base+'/api/v1/inventory/'+copy.id)).json()).details_revision,1);});
test('focused editor: custom controls preserve membership, clear boolean and reload a stale definition',async t=>{const {page,context}=await setup(t,390);const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));const suffix=Date.now().toString(36);raw.type_definition.id='edit-'+suffix;raw.collection.type_id=raw.type_definition.id;raw.collection.id='edit-'+suffix;raw.collection.name='Synthetic figures '+suffix;raw.type_definition.optional_fields=[{id:'head_variant',label:'Head variant',input:'radio',options:['Soft','Hard'],max_length:30},{id:'accessories',label:'Accessories included',input:'checkbox',max_length:5}];const c=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});assert.equal(c.status(),200,await c.text());const collection=await c.json();const r=await context.request.post(base+`/api/v1/custom-collections/${collection.id}/copies`,{data:{request_id:randomUUID(),expected_type_revision:collection.type_revision,title:'Synthetic Scout',custom_details:{head_variant:'Soft',accessories:true}},headers:{Origin:base}});assert.equal(r.status(),200,await r.text());const copy=await r.json();await page.reload();await open(page,'custom:'+collection.id,'Synthetic Scout');await editDetails(page);await page.getByRole('radio',{name:'Hard',exact:true}).check();await page.getByRole('button',{name:'Clear Accessories included',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Cancel',exact:true}).click();await editDetails(page);assert.equal(await page.getByRole('radio',{name:'Soft',exact:true}).isChecked(),true);assert.equal(await page.getByRole('checkbox',{name:'Accessories included',exact:true}).isChecked(),true);assert.equal(await page.getByRole('button',{name:'Save changes'}).isDisabled(),true);await page.getByRole('radio',{name:'Hard',exact:true}).check();await page.getByRole('button',{name:'Clear Accessories included',exact:true}).click();await capture(page,'phone-custom');const definition=structuredClone(collection.proposal.type_definition);definition.title.label='Revised character name';assert.equal((await context.request.post(base+`/api/v1/custom-collections/${collection.id}/definition`,{data:{expected_revision:collection.type_revision,definition},headers:{Origin:base}})).status(),200);await page.getByRole('button',{name:'Save changes'}).click();await page.getByRole('alert').filter({hasText:'Reload field controls'}).waitFor();await page.getByRole('button',{name:'Reload field controls',exact:true}).click();await page.getByLabel('Revised character name',{exact:true}).waitFor();assert.equal(await page.getByRole('radio',{name:'Hard',exact:true}).isChecked(),true);await page.getByRole('button',{name:'Save changes'}).click();await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();const actual=await(await context.request.get(base+'/api/v1/inventory/'+copy.id)).json();assert.equal(actual.custom_collection_id,collection.id);assert.equal(actual.custom_details.head_variant,'Hard');assert.equal(Object.hasOwn(actual.custom_details,'accessories'),false);await editDetails(page);await page.getByRole('group',{name:'Accessories included (optional)',exact:true}).getByText('Not recorded',{exact:true}).waitFor();assert.equal(await page.locator('#copy-type').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);});

// Notes have their own small editor and their own save.
const api=(context,path,data)=>data===undefined?context.request.get(base+'/api/v1/'+path):context.request.post(base+'/api/v1/'+path,{data,headers:{Origin:base}});
const saved=async(context,copy)=>(await api(context,'inventory/'+copy.id)).json();
const events=async(context,copy)=>(await api(context,`inventory/${copy.id}/detail-history`)).json();
const unique=name=>`${name} ${randomUUID().slice(0,8)}`;
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const notes=page=>page.getByRole('region',{name:'Notes',exact:true});
const noteBox=page=>page.getByLabel('Notes about this copy',{exact:true});
const noteForm=page=>page.getByRole('form',{name:'Edit notes',exact:true});
async function openNotes(page,name='Edit notes'){await button(page,name).click();await page.waitForFunction(()=>document.activeElement?.id==='copy-note');}
// Counts note saves. The handler decides what the browser gets back.
async function onNoteSave(page,copy,handler){const requests=[];await page.route(`**/api/v1/inventory/${copy.id}/notes`,route=>{requests.push(route.request().postDataJSON());return handler(route,requests.length);});return requests;}
// Answers every question the same way and remembers what was asked.
function answer(page,accept=true){const asked=[];const listen=dialog=>{asked.push(dialog.type());return accept?dialog.accept():dialog.dismiss();};page.on('dialog',listen);return {asked,stop:()=>page.off('dialog',listen)};}
const same=(before,after,...changed)=>{for(const key of Object.keys(before))if(!['description','details_revision','updated_at',...changed].includes(key))assert.deepEqual(after[key],before[key],key);};
async function noSideways(page){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}

for(const width of [1440,390]){
 test(`notes at ${width}: add, edit and remove change only the note`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Quiet Harbor'),box=await(await api(context,'storage-locations',{name:unique('Notes box')})).json();
  let copy=await create(context,{title,collection_type:'record',record_details:{artist:'Tideline',format:'Vinyl'},edition_label:'Blue vinyl',barcode:{value:'036000291452',format:'UPC_A'}});
  copy=await(await api(context,`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0})).json();
  const requests=await onNoteSave(page,copy,route=>route.continue());
  await open(page,'record',title);
  await notes(page).getByText('No note yet.',{exact:true}).waitFor();
  await notes(page).scrollIntoViewIfNeeded();await capture(page,`notes-empty-${width}`);
  await openNotes(page,'Add a note');
  assert.equal(await button(page,'Save notes').isDisabled(),true);
  assert.equal(await noteBox(page).getAttribute('maxlength'),'10000');
  await noteBox(page).fill('  \n ');assert.equal(await button(page,'Save notes').isDisabled(),true);
  const text=`Crease on the ${title} sleeve.\n\n  Bought with the poster.`;
  await noteBox(page).fill(text+'\n');
  await notes(page).getByText('Unsaved changes to this note.',{exact:true}).waitFor();
  for(const control of [button(page,'Save notes'),button(page,'Cancel')])assert.ok((await control.boundingBox()).height>=48);
  await noSideways(page);await capture(page,`notes-edit-${width}`);
  await button(page,'Save notes').click();
  await notes(page).getByRole('status').filter({hasText:'Note saved.'}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Edit notes');
  assert.deepEqual(requests,[{description:text,expected_details_revision:0,expected_identification_revision:0}]);
  let after=await saved(context,copy);same(copy,after);assert.equal(after.description,text);assert.equal(after.details_revision,1);
  await capture(page,`notes-saved-${width}`);
  // The note itself finds the copy, and its line breaks are shown.
  await page.reload();await open(page,'record',`Crease on the ${title}`,new RegExp('^Open .*'+title));
  assert.equal(await notes(page).locator('.copy-notes').innerText(),text);
  await openNotes(page);assert.equal(await noteBox(page).inputValue(),text);
  await noteBox(page).fill('');await button(page,'Save notes').click();
  await notes(page).getByRole('status').filter({hasText:'Note removed.'}).waitFor();
  await notes(page).getByText('No note yet.',{exact:true}).waitFor();
  after=await saved(context,copy);same(copy,after);assert.equal(after.description,null);assert.equal(requests.length,2);
 });

 test(`notes at ${width}: the only identifying note is kept, and a refusal leaves the draft editable`,async t=>{
  const {page,context}=await setup(t,width);
  const text=unique('Unlabelled tin'),copy=await create(context,{description:text});
  await open(page,'other',text);await openNotes(page);await noteBox(page).fill('');await button(page,'Save notes').click();
  await noteForm(page).getByRole('alert').filter({hasText:'This note is all that identifies this copy. Add a title or a photo before removing it.'}).waitFor();
  await noteForm(page).scrollIntoViewIfNeeded();await capture(page,`notes-refused-${width}`);
  assert.deepEqual(await saved(context,copy),copy);assert.deepEqual(await events(context,copy),[]);
  await noteBox(page).fill(text+' with a lid');assert.equal(await noteForm(page).getByRole('alert').count(),0);
  await button(page,'Save notes').click();await page.getByRole('heading',{name:text+' with a lid',exact:true}).waitFor();
 });

 test(`notes at ${width}: a held save sends once and locks the rest of the copy`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Held note'),copy=await create(context,{title});
  let release;const held=new Promise(resolve=>{release=resolve;});t.after(()=>release());
  const requests=await onNoteSave(page,copy,async route=>{await held;await route.continue();});
  await open(page,'other',title);await openNotes(page,'Add a note');await noteBox(page).fill('One save');
  await button(page,'Save notes').dblclick();
  await button(page,'Saving…').waitFor();assert.equal(await button(page,'Saving…').isDisabled(),true);
  assert.equal(await noteBox(page).evaluate(box=>box.readOnly),true);
  assert.equal(await button(page,'Cancel').isDisabled(),true);assert.equal(await button(page,'Edit details').isDisabled(),true);
  release();await notes(page).getByRole('status').filter({hasText:'Note saved.'}).waitFor();
  assert.equal(requests.length,1);assert.equal((await events(context,copy)).length,1);
 });

 for(const change of ['note','title'])test(`notes at ${width}: a ${change} changed elsewhere is never overwritten`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Shared shelf'),copy=await create(context,{title,description:'First note'});
  const requests=await onNoteSave(page,copy,route=>route.continue());
  await open(page,'other',title);await openNotes(page);await noteBox(page).fill('My draft\nsecond line');
  const revisions={expected_details_revision:0,expected_identification_revision:0};
  const elsewhere=await api(context,`inventory/${copy.id}/${change==='note'?'notes':'details'}`,change==='note'?{description:'Written elsewhere',...revisions}:{title:title+' renamed',edition_label:null,...revisions});
  assert.equal(elsewhere.status(),200);const current=await elsewhere.json();
  await button(page,'Save notes').click();
  await page.getByRole('alert').filter({hasText:'This copy changed elsewhere.'}).waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Save recovery');
  assert.equal(await noteBox(page).inputValue(),'My draft\nsecond line');assert.equal(await button(page,'Save notes').isDisabled(),true);
  assert.deepEqual(await saved(context,copy),current);
  await button(page,'Inspect saved details').click();
  const recovery=page.getByRole('region',{name:'Save recovery',exact:true});
  await recovery.getByRole('heading',{name:'Your draft note',exact:true}).waitFor();
  await recovery.getByText('My draft\nsecond line').waitFor();
  await recovery.getByText(change==='note'?'Written elsewhere':'First note',{exact:true}).waitFor();
  assert.equal(await page.getByText(/^Save or cancel your note/).count(),0,'neither button works during a review');
  await noSideways(page);await capture(page,`notes-conflict-${change}-${width}`);
  const question=answer(page);await button(page,'Reload copy').click();
  await notes(page).getByText(change==='note'?'Written elsewhere':'First note',{exact:true}).waitFor();
  assert.deepEqual(question.asked,['confirm']);assert.equal(requests.length,1);
  await openNotes(page);await noteBox(page).fill('Reviewed');await button(page,'Save notes').click();
  await notes(page).getByRole('status').filter({hasText:'Note saved.'}).waitFor();assert.equal((await saved(context,copy)).description,'Reviewed');
 });

 test(`notes at ${width}: a failed save moves focus to its recovery once`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Focus once'),copy=await create(context,{title,description:'Before'});
  await onNoteSave(page,copy,route=>route.fulfill({status:409,json:{detail:'Synthetic conflict'}}));
  await open(page,'other',title);
  const focused=()=>page.evaluate(()=>document.activeElement?.getAttribute('aria-label'));
  const conflict=page.getByRole('alert').filter({hasText:'This copy changed elsewhere.'});
  answer(page);
  // The second round proves that a later failed save moves focus again.
  for(let round=0;round<2;round++){
   await openNotes(page);await noteBox(page).fill('After');await button(page,'Save notes').click();await conflict.waitFor();
   assert.equal(await focused(),'Save recovery');
   const top=(await page.locator('#record-title').boundingBox()).y;assert.ok(top>=0&&top<300,`the heading is in view, at ${top}`);
   // Reading the saved record renders the page again, several times, without taking focus back.
   await button(page,'Inspect saved details').focus();await page.keyboard.press('Enter');
   await page.getByRole('heading',{name:'Your draft note',exact:true}).waitFor();
   assert.notEqual(await focused(),'Save recovery');
   await noteBox(page).focus();const scrolled=await page.evaluate(()=>scrollY);
   await page.waitForTimeout(200);
   assert.equal(await page.evaluate(()=>document.activeElement?.id),'copy-note');assert.equal(await page.evaluate(()=>scrollY),scrolled);
   await button(page,'Reload copy').click();await button(page,'Edit notes').waitFor();
   await page.waitForFunction(()=>document.activeElement?.id==='record-title');
  }
 });

 test(`notes at ${width}: a failed save leaves a collector who moved on where they are`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Moved on'),copy=await create(context,{title,description:'Before'});
  let release;const held=new Promise(resolve=>{release=resolve;});t.after(()=>release());
  await onNoteSave(page,copy,async route=>{await held;await route.fulfill({status:409,json:{detail:'Synthetic conflict'}});});
  await open(page,'other',title);await openNotes(page);await noteBox(page).fill('After');await button(page,'Save notes').click();
  await button(page,'Saving…').waitFor();
  const history=page.locator('details.movement-history').filter({hasText:'Copy edit history'}).locator('summary');
  await openMore(page);await history.focus();const top=(await history.boundingBox()).y;
  release();await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();await page.waitForTimeout(200);
  assert.equal(await history.evaluate(summary=>document.activeElement===summary),true);
  assert.ok(Math.abs((await history.boundingBox()).y-top)<400,'the page did not jump to the top');
 });

 for(const save of ['location','photo','details'])test(`notes at ${width}: a failed ${save} save does not move focus to the recovery`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Other save'),copy=await create(context,{title,description:'Before'});
  const place=await(await api(context,'storage-locations',{name:unique('Focus box'),parent_id:null})).json();
  await page.route(`**/api/v1/inventory/${copy.id}/${save==='photo'?'photos':save}`,route=>route.request().method()==='POST'?route.fulfill({status:409,json:{detail:'Synthetic conflict'}}):route.continue());
  await open(page,'other',title);
  if(save==='location'){await openMove(page);await chooseLocation(page.locator('#copy-location'),place.id,'locations');}
  else if(save==='photo'){await openAddPhoto(page);await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await button(page,'Upload photo').click();}
  else{await editDetails(page);await page.locator('#copy-title').fill(title+' two');await button(page,'Save changes').click();}
  await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();await page.waitForTimeout(200);
  assert.notEqual(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Save recovery');
 });

 for(const reached of [true,false])test(`notes at ${width}: a lost answer is not sent again (${reached?'saved':'not saved'})`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Lost answer'),copy=await create(context,{title,description:'Before'}),other=await create(context,{title:title+' neighbour'});
  const requests=await onNoteSave(page,copy,async route=>{if(reached)assert.equal((await route.fetch()).status(),200);await route.abort('connectionreset');});
  await open(page,'other',title,`Open ${title}`);
  await openNotes(page);await noteBox(page).fill('After');await button(page,'Save notes').click();
  await page.getByRole('status').filter({hasText:'Save needs review'}).waitFor();
  await page.getByRole('alert').filter({hasText:'Save could not be confirmed.'}).waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Save recovery');
  await noteForm(page).getByRole('alert').filter({hasText:'Your draft is still here. Check what was saved before trying again.'}).waitFor();
  assert.equal(await noteBox(page).inputValue(),'After');assert.equal(await button(page,'Save notes').isDisabled(),true);assert.equal(await button(page,'Cancel').isDisabled(),true);
  await capture(page,`notes-lost-${width}`);
  // An unclear save cannot be left behind for another copy.
  await button(page,'Back').click();const blocked=answer(page);
  await button(page,`Open ${other.title}`).click();assert.deepEqual(blocked.asked,['alert']);blocked.stop();
  await button(page,`Open ${title}`).click();assert.equal(await noteBox(page).inputValue(),'After');
  const question=answer(page);await button(page,'Reload copy').click();
  await notes(page).getByText(reached?'After':'Before',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='record-title');
  assert.deepEqual(question.asked,['confirm']);assert.equal(requests.length,1);assert.equal((await events(context,copy)).length,reached?1:0);
 });

 test(`notes at ${width}: only one editor is open at a time and neither draft is lost`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Two editors'),copy=await create(context,{title,description:'Kept note'});
  await open(page,'other',title);await openNotes(page);await noteBox(page).fill('Note draft');
  assert.equal(await button(page,'Edit details').isDisabled(),true);await page.getByText('Save or cancel your note to edit details.',{exact:true}).waitFor();
  await openMove(page);assert.equal(await page.locator('#copy-location').isDisabled(),true);await page.getByText('Save or cancel your note to change the location.',{exact:true}).waitFor();
  await button(page,'Save notes').click();await notes(page).getByRole('status').filter({hasText:'Note saved.'}).waitFor();
  await editDetails(page);assert.equal(await notes(page).isVisible(),false);
  await page.locator('#copy-title').fill(title+' draft');await button(page,'Back').click();
  assert.equal(await button(page,'Edit notes').isDisabled(),true);await notes(page).getByText('Save or cancel your unsaved details first.',{exact:true}).waitFor();
  await editDetails(page,'Continue editing');assert.equal(await page.locator('#copy-title').inputValue(),title+' draft');
  await button(page,'Save changes').click();await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();
  const after=await saved(context,copy);assert.equal(after.title,title+' draft');assert.equal(after.description,'Note draft');
 });

 test(`notes at ${width}: Cancel, Back and opening another copy protect the draft`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Guarded'),copy=await create(context,{title,description:'Saved\r\nnote'}),other=await create(context,{title:title+' neighbour'});
  await open(page,'other',title,`Open ${title}`);await openNotes(page);
  assert.equal(await button(page,'Save notes').isDisabled(),true,'imported line breaks are not a change');
  await button(page,'Cancel').click();await page.waitForFunction(()=>document.activeElement?.textContent==='Edit notes');
  await openNotes(page);await noteBox(page).fill('Draft');
  let question=answer(page,false);await button(page,'Cancel').click();assert.deepEqual(question.asked,['confirm']);assert.equal(await noteBox(page).inputValue(),'Draft');
  await button(page,'Back').click();await button(page,`Open ${other.title}`).click();
  assert.deepEqual(question.asked,['confirm','confirm']);question.stop();
  await button(page,`Open ${title}`).click();assert.equal(await noteBox(page).inputValue(),'Draft');
  question=answer(page);await button(page,'Back').click();await button(page,`Open ${other.title}`).click();
  await page.getByRole('heading',{name:other.title,exact:true}).waitFor();assert.deepEqual(question.asked,['confirm']);
  assert.deepEqual(await events(context,copy),[]);
 });

 test(`notes at ${width}: history shows note changes readably and never guesses about other edits`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Long story'),long=Array.from({length:120},(_,line)=>`Line ${line+1} of a long note about this copy.`).join('\n');
  let copy=await create(context,{title,description:'Never mentioned'});
  const revisions=()=>({expected_details_revision:copy.details_revision,expected_identification_revision:0});
  copy=await(await api(context,`inventory/${copy.id}/details`,{title:title+' two',edition_label:null,...revisions()})).json();
  for(const description of ['Short note',long,null,'Added again'])copy=await(await api(context,`inventory/${copy.id}/notes`,{description,...revisions()})).json();
  await open(page,'other',title);await openDisclosure(page,'Copy edit history');
  const entries=page.locator('details.movement-history').filter({hasText:'Copy edit history'}).locator('li');
  await entries.nth(4).waitFor();
  const text=await entries.allInnerTexts();
  assert.ok(text[0].startsWith(`${title} to ${title} two`)&&!/note/i.test(text[0]),text[0]);
  assert.match(text[1],/^Note changed\s+Note: Never mentioned to Short note/);
  assert.match(text[2],/^Note changed\s+Show the note before and after/);assert.doesNotMatch(text[2],/Line 2 of/);
  assert.match(text[3],/^Note removed\s+Show the note before and after/);
  assert.match(text[4],/^Note added\s+Note: No note to Added again/);
  assert.ok((await entries.nth(2).boundingBox()).height<160,'a long note must not flood the list');
  const summary=entries.nth(2).locator('summary');assert.ok((await summary.boundingBox()).height>=48);
  await capture(page,`notes-history-${width}`);
  await summary.click();await entries.nth(2).getByText('Line 120 of a long note').waitFor();await noSideways(page);
 });

 for(const editor of ['notes','details'])test(`leaving at ${width}: each way out asks once about an unsaved ${editor} draft`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Leaving '+editor),copy=await create(context,{title,description:'Saved'});
  const box=editor==='notes'?noteBox(page):page.locator('#copy-title');
  const start=async()=>{await open(page,'other',title);if(editor==='notes')await openNotes(page);else await editDetails(page);await box.fill('Draft');};
  await start();
  const signOut=async()=>{if(!await button(page,'Sign out').isVisible())await moreTab(page).click();await button(page,'Sign out').click();};
  // On a phone the link is on Home, which keeps the draft. Back shows the item again.
  // After a refused save the first press of Home only checks the session, so it may take another.
  const brand=async()=>{const link=page.getByRole('link',{name:'RelicRat',exact:true});for(let press=0;press<4&&!await link.isVisible();press++){await mainTab(page,'Home').click();await page.waitForTimeout(400);}await link.click();},returned=async()=>{if(width<760){await page.goBack();await box.waitFor();}};
  const asks=async(accept,expected,action)=>{const question=answer(page,accept);await action();for(let i=0;i<50&&question.asked.length<expected.length;i++)await page.waitForTimeout(100);await page.waitForTimeout(150);question.stop();assert.deepEqual(question.asked,expected);};
  // The browser's own ways out, with nothing pressed on the page in between.
  const browserWarns=async()=>{
   await asks(false,['beforeunload'],()=>page.goto(base+'/login').catch(()=>{}));
   await asks(false,['beforeunload'],()=>page.reload({timeout:3000}).catch(()=>{}));
   await asks(false,['beforeunload'],()=>page.close({runBeforeUnload:true}));
   assert.equal(await box.inputValue(),'Draft');
  };
  await browserWarns();
  // Staying keeps every warning.
  await asks(false,['confirm'],signOut);await browserWarns();
  await asks(false,['confirm'],brand);await returned();await browserWarns();
  // An ended session asks before opening Sign in, and staying keeps the draft.
  await page.route('**/api/v1/inventory/**',route=>route.fulfill({status:401,json:{detail:'Sign in to continue'}}));
  await asks(false,['beforeunload'],()=>button(page,editor==='notes'?'Save notes':'Save changes').click());
  await page.getByRole('alert').filter({hasText:'Session ended. Sign in again.'}).waitFor();
  await page.unroute('**/api/v1/inventory/**');await browserWarns();
  // An accepted sign-out that fails protects the draft again at once.
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:502,json:{detail:'Unavailable'}}));
  await asks(true,['confirm'],async()=>{await signOut();await page.getByRole('alert').filter({hasText:'Sign out could not be confirmed.'}).waitFor();});
  await browserWarns();await page.unroute('**/api/v1/auth/logout');
  // Accepted: one question each, and nothing is saved.
  await asks(true,['confirm'],async()=>{await brand();await box.waitFor({state:'detached'});});
  await start();
  await asks(true,['confirm'],async()=>{await signOut();await page.waitForURL(base+'/login');});
  assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}})).status(),200);
  assert.deepEqual(await saved(context,copy),copy);
 });
}

// Leaving with something open on the copy page, in Add an item, or in both.
const running='alert: A save is still running. Stay on this screen until it finishes.';
const refusal='alert: A save needs review. Reload this copy and inspect the saved record before opening another item.';
const itemQuestion=way=>`confirm: Your unfinished item in Add an item is not saved. Choose OK to ${way} and lose it, along with any other unsaved changes. Choose Cancel to stay and keep it.`;
const copyQuestion='confirm: Discard the unsaved changes to this copy and open another item?';
const unclearQuestion='confirm: Your last Add an item save is not confirmed. If you sign out now, its draft and any other unsaved changes are lost, and you will not see whether unconfirmed changes were saved. Sign out anyway?';
const leaving={
 'Sign out':async page=>{if(!await button(page,'Sign out').isVisible())await moreTab(page).click();await button(page,'Sign out').click();},
 // On a phone the link is on Home. A copy save that needs review holds the way there. A running one disables it, so
 // then the phone is turned sideways, where the link is beside the destinations.
 RelicRat:async page=>{
  const link=page.getByRole('link',{name:'RelicRat',exact:true}),home=mainTab(page,'Home');
  if(await link.isVisible())return link.click();
  if(await home.isDisabled()){const size=page.viewportSize();await page.setViewportSize({...size,width:900});await link.click();return page.setViewportSize(size);}
  await home.click();if(await link.isVisible())await link.click();
 },
 reload:page=>page.evaluate(()=>{setTimeout(()=>location.reload(),0);}),
};
// Every dialog that one way out opens, answered the same way.
async function leave(page,way,expected,{accept=false}={}){
 const asked=[],listen=async dialog=>{asked.push(dialog.type()+(dialog.type()==='beforeunload'?'':': '+dialog.message()));await(accept?dialog.accept():dialog.dismiss());};
 page.on('dialog',listen);await leaving[way](page);
 for(let i=0;i<30&&asked.length<expected.length;i++)await page.waitForTimeout(100);
 await page.waitForTimeout(150);page.off('dialog',listen);assert.deepEqual(asked,expected,way);
}
// On a phone, Sign out leaves the menu open over the page.
async function closeMenu(page){const menu=moreTab(page);if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')==='true')await menu.click();}
const mark=page=>page.evaluate(()=>{window.samePage=true;}),samePage=page=>page.evaluate(()=>window.samePage===true);
const isSave=route=>route.request().method()==='POST';
// Holds one kind of save until it is released, or answers that the copy changed elsewhere.
async function stopSave(t,page,path,state){
 let release;const held=new Promise(resolve=>{release=resolve;}),sent=[];t.after(()=>release());
 await page.route(path,async route=>{
  if(!isSave(route))return route.continue();
  sent.push(route.request().url());
  if(state==='review')return route.fulfill({status:409,json:{detail:'Synthetic conflict'}});
  await held;return route.continue().catch(()=>{});
 });
 return {sent,release};
}
for(const width of [1440,390])for(const [copyState,editor] of [['nothing','copy'],...['notes','details'].flatMap(editor=>['a draft','a running save','a save to review'].map(state=>[state,editor]))])for(const itemState of ['nothing','a draft','an unclear save'])
 test(`leaving at ${width}: ${copyState} in ${editor} and ${itemState} in Add an item`,async t=>{
  const {page,context}=await setup(t,width);
  const title=unique('Leaving pair'),copy=await create(context,{title,description:'Saved'}),item=unique('Unfinished');
  if(itemState!=='nothing'){
   await add(page,'other');await page.locator('#find-title').fill(item);
   if(itemState==='an unclear save'){
    await page.route('**/api/v1/inventory',route=>isSave(route)?route.abort('failed'):route.continue());
    await button(page,'Save item').click();await assertUnclear(page,item);
   }
  }
  await open(page,'other',title);
  const box=editor==='notes'?noteBox(page):page.locator('#copy-title'),held=/save/.test(copyState);
  if(copyState!=='nothing'){if(editor==='notes')await openNotes(page);else await editDetails(page);await box.fill('Copy draft');}
  const stopped=held&&await stopSave(t,page,`**/api/v1/inventory/${copy.id}/${editor}`,copyState==='a running save'?'running':'review');
  if(held){
   await button(page,editor==='notes'?'Save notes':'Save changes').click();
   if(copyState==='a save to review')await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();
   else for(let i=0;i<50&&!stopped.sent.length;i++)await page.waitForTimeout(50);
   assert.equal(stopped.sent.length,1);
  }
  await mark(page);
  const intact=async()=>{
   assert.equal(await samePage(page),true);assert.equal(await page.locator('#find-title').inputValue(),itemState==='nothing'?'':item);
   if(copyState!=='nothing')assert.equal(await box.inputValue(),'Copy draft');
  };
  const expected=way=>held?[copyState==='a running save'?running:refusal]:itemState==='an unclear save'?way==='Sign out'?[unclearQuestion]:[]
   :itemState==='a draft'?[itemQuestion(way==='Sign out'?'sign out':'leave this page')]:copyState==='a draft'?[copyQuestion]:[];
  const unsaved=copyState!=='nothing'||itemState!=='nothing';
  const warned=()=>leave(page,'reload',['beforeunload']);
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:502,json:{detail:'Unavailable'}}));
  if(unsaved){
   // Staying, each way. Every warning still applies afterwards.
   await leave(page,'Sign out',expected('Sign out'));await intact();await warned();
   await leave(page,'RelicRat',expected('RelicRat'));
   if(!held&&itemState!=='an unclear save'&&width<760)await page.goBack();
   await intact();
   if(!held&&itemState==='an unclear save'){
    // The link goes to the unclear item instead of leaving, and the copy's draft is still there.
    assert.equal(await page.locator('.item-intake').isVisible(),true);await chooseCollection(page,'other');await page.locator('#query').fill(title);await button(page,'Search').click();await button(page,`Open ${title}`).click();
   }
   await warned();await intact();
  }
  // An accepted sign-out that fails protects everything again. A held save is never left at all.
  await leave(page,'Sign out',expected('Sign out'),{accept:true});
  if(!held)await page.getByRole('alert').filter({hasText:'Sign out could not be confirmed.'}).waitFor();
  await intact();if(unsaved)await warned();
  await page.unroute('**/api/v1/auth/logout');
  await closeMenu(page);
  // Settle a held save. Only what is in Add an item is then left to ask about.
  if(copyState==='a running save'){stopped.release();await page.getByRole('status').filter({hasText:editor==='notes'?'Note saved.':'Changes saved.'}).waitFor();}
  if(copyState==='a save to review'){const question=answer(page);await button(page,'Reload copy').click();await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor({state:'detached'});question.stop();assert.deepEqual(question.asked,['confirm']);}
  const last=held?itemState==='a draft'?way=>[itemQuestion(way==='Sign out'?'sign out':'leave this page')]:itemState==='nothing'?()=>[]:()=>[unclearQuestion]:expected;
  const way=itemState==='an unclear save'||width<760?'Sign out':'RelicRat';
  await leave(page,way,last(way),{accept:true});
  await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');
  if(way==='Sign out')await page.waitForURL(base+'/login');
  if(stopped)assert.equal(stopped.sent.length,1);
 });

for(const width of [1440,390])for(const kind of ['location','photo','catalog'])test(`leaving at ${width}: a ${kind} save that is running or needs review comes before an unfinished item`,async t=>{
 const {page,context}=await setup(t,width),title=unique('Held '+kind),copy=await create(context,{title});
 const post=async(path,data)=>{const response=await api(context,path,data);assert.ok(response.ok(),await response.text());return response.json();};
 const place=kind==='location'&&await post('storage-locations',{name:unique('Held box'),parent_id:null});
 const matches={};if(kind==='catalog'){const category=await post('catalog/categories',{name:unique('Held category')});for(const state of ['running','review'])matches[state]=await post('catalog/items',{category_id:category.id,canonical_name:unique('Held collectible')});}
 for(const state of ['running','review']){
  if(state==='running'){await add(page,'other');await page.locator('#find-title').fill('Unfinished item');}
  await open(page,'other',title);
  const path=`**/api/v1/inventory/${copy.id}/${{location:'location',photo:'photos',catalog:'reconcile'}[kind]}`;
  await page.unroute(path);const stopped=await stopSave(t,page,path,state);
  if(kind==='location'){await openMove(page);await chooseLocation(page.locator('#copy-location'),state==='running'?place.id:'','locations');}
  else if(kind==='photo'){await openAddPhoto(page);await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await button(page,'Upload photo').click();}
  else{
   if(!await page.locator('#catalog-search').isVisible())await openDisclosure(page,'Advanced: catalog matching');
   await page.locator('#catalog-search').fill(matches[state].canonical_name);await button(page,'Search collectibles').click();
   await page.getByRole('radio',{name:matches[state].canonical_name}).check();await button(page,'Save catalog match').click();
  }
  for(let i=0;i<50&&!stopped.sent.length;i++)await page.waitForTimeout(50);
  if(state==='review')await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();
  await mark(page);
  const refused=[state==='running'?running:refusal];await leave(page,'Sign out',refused);await leave(page,'RelicRat',refused);await leave(page,'reload',['beforeunload']);
  assert.equal(await samePage(page),true);assert.equal(await page.locator('#find-title').inputValue(),'Unfinished item');assert.equal(stopped.sent.length,1);
  if(state==='running'){const done=page.waitForResponse(response=>response.url().includes(copy.id)&&response.request().method()==='POST');stopped.release();assert.ok((await done).ok());await page.waitForFunction(()=>!document.querySelector('#copy-edit')?.disabled);await closeMenu(page);}
 }
});

for(const width of [1440,390])test(`leaving at ${width}: an accepted sign-out does not silence a copy save started while it runs`,async t=>{
 const {page,context}=await setup(t,width),title=unique('Late save'),copy=await create(context,{title,description:'Saved'});
 let answerSignOut;const waiting=new Promise(resolve=>{answerSignOut=resolve;});t.after(()=>answerSignOut());
 await page.route('**/api/v1/auth/logout',async route=>{await waiting;await route.fulfill({status:502,json:{detail:'Unavailable'}}).catch(()=>{});});
 await add(page,'other');await page.locator('#find-title').fill('Unfinished item');
 await open(page,'other',title);await openNotes(page);await noteBox(page).fill('Started late');await mark(page);
 const stopped=await stopSave(t,page,`**/api/v1/inventory/${copy.id}/notes`,'running');
 await leave(page,'Sign out',[itemQuestion('sign out')],{accept:true});await button(page,'Signing out…').waitFor();
 await noteBox(page).press('Tab');await page.keyboard.press('Enter');await button(page,'Saving…').waitFor();
 await leave(page,'reload',['beforeunload']);assert.equal(await samePage(page),true);
 answerSignOut();await page.getByRole('alert').filter({hasText:'Sign out could not be confirmed.'}).waitFor();
 await leave(page,'Sign out',[running]);
 stopped.release();await notes(page).getByRole('status').filter({hasText:'Note saved.'}).waitFor();
 await leave(page,'reload',['beforeunload']);assert.equal((await saved(context,copy)).description,'Started late');
});
