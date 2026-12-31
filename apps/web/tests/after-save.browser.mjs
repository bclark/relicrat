import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {addControl,leaveTask,mainTab,moreTab,openOver,screenBack,chooseCollection,chooseLocation,openMove,showTools} from './journey-test-helpers.mjs';
import {add,assertUnclear,base,customCollection,setup} from './item-intake-helpers.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC','base64');
const longName=width=>`Hallway shelf ${width} with a long name `+'x'.repeat(70);
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const unassigned='This copy is unassigned and has no photos yet.';
async function shot(page,name){const dir=process.env.RELICRAT_TEST_ARTIFACTS;if(!dir)return;await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`,fullPage:true});}
const noOverflow=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
async function post(context,path,data){const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();}
async function get(context,path){const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();}
// Every write the page sends, by kind.
function count(page){
 const sent={item:0,photo:0,move:0,other:0,moves:[]};
 page.on('request',r=>{
  if(r.method()!=='POST')return;const path=new URL(r.url()).pathname;
  if(/\/inventory$|\/copies$/.test(path))sent.item++;
  else if(/\/photos$/.test(path))sent.photo++;
  else if(/\/inventory\/[^/]+\/location$/.test(path)){sent.move++;sent.moves.push(r.postDataJSON());}
  else sent.other++;
 });
 return sent;
}
const totals=sent=>[sent.item,sent.photo,sent.move,sent.other];
const status=page=>page.locator('.item-intake [role=status]').first().innerText();
async function start(t,width){const f=await setup(t,width);f.sent=count(f.page);f.choosers=0;f.page.on('filechooser',()=>{f.choosers++;});return f;}
async function saveComic(page,title){
 await add(page,'comic');await page.locator('#find-title').fill(title);await page.locator('#find-issue_number').fill('300');
 await button(page,'Save item').click();await page.getByRole('heading',{name:title+' #300 added.',exact:true}).waitFor();
}
// The control has focus, can be used, and is on screen.
async function ready(page,selector){
 await page.waitForFunction(s=>document.activeElement?.matches(s),selector);
 const box=await page.locator(selector).boundingBox(),view=page.viewportSize();
 assert.ok(box.y>=0&&box.y+box.height<=view.height,`${selector} at ${JSON.stringify(box)}`);
 assert.equal(await page.locator(selector).isEnabled(),true);
}
async function directoryRow(page,place){
 const directory=page.getByRole('region',{name:'Top-level locations',exact:true}),row=directory.getByRole('button',{name:place.name,exact:true});
 await directory.getByRole('listitem').first().waitFor();
 while(!await row.count()){await button(page,'Next locations').click();await directory.getByRole('listitem').first().waitFor();}
 return row;
}
async function openLocation(page,place){
 if(!await button(page,'Browse locations').isVisible())await chooseCollection(page,'');
 if(!await button(page,'Browse locations').isVisible())await page.locator('#screen-back').click();
 await button(page,'Browse locations').click();
 await(await directoryRow(page,place)).click();await page.getByRole('heading',{name:place.name,exact:true,level:1}).waitFor();
}
async function saveAt(page,place,title){
 await openLocation(page,place);await button(page,'Add an item to '+place.name).click();
 await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill(title);
 await button(page,'Save item').click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();
}

for(const width of [1440,390]){
 test(`the confirmation names the copy and leads to its photo and place controls at ${width}px`,async t=>{
  const {page,context,sent,...f}=await start(t,width),box=await post(context,'storage-locations',{name:`After-save box ${width}`});
  const title=`Synthetic after save ${width}`;
  await saveComic(page,title);
  assert.equal(await status(page),'Saved in Comics. '+unassigned);
  assert.deepEqual((await page.locator('.item-intake .intake-actions button').allInnerTexts()),['Add a photo of this copy','Place in a box or shelf','View item','Add another item']);
  for(const control of await page.locator('.item-intake button').all())if(!await control.evaluate(e=>e.classList.contains('text-button')))assert.ok((await control.boundingBox()).height>=48);
  await noOverflow(page);await shot(page,`confirmation-${width}`);assert.deepEqual(totals(sent),[1,0,0,0]);

  await button(page,'Add a photo of this copy').click();await ready(page,'#photo');await shot(page,`photo-control-${width}`);
  assert.deepEqual(totals(sent),[1,0,0,0]);assert.equal(f.choosers,0);
  let release;const held=new Promise(r=>{release=r;});t.after(()=>release());
  await page.route('**/photos',async r=>{if(r.request().method()!=='POST')return r.continue();const response=await r.fetch();await held;return r.fulfill({response});});
  await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});assert.equal(sent.photo,0);
  await button(page,'Upload photo').click();await page.getByText('Uploading photo…',{exact:true}).waitFor();release();
  await page.getByText('Photo saved. The copy and its existing history are unchanged.',{exact:true}).waitFor();
  assert.deepEqual(totals(sent),[1,1,0,0]);
  await openMove(page);await chooseLocation(page.locator('#copy-location'),box.id,'locations');await page.getByText(`Added to ${box.name}.`,{exact:true}).waitFor();
  assert.deepEqual(totals(sent),[1,1,1,0]);

  // All three ways into the copy come back to the collection.
  for(const name of ['Add a photo of this copy','Place in a box or shelf','View item']){
   if(await page.locator('.copy-inspector').isVisible())await page.locator('#screen-back').click();
   await saveComic(page,`${title} ${name}`);await button(page,name).click();
   if(name==='View item')await page.waitForFunction(()=>document.activeElement?.id==='record-title');
   else await ready(page,name==='Place in a box or shelf'?'#copy-location':'#photo');
   await button(page,'Back').click();
   await page.getByRole('heading',{name:'Comics',exact:true,level:1}).waitFor();assert.equal(await page.locator('.item-intake').isVisible(),false);
  }
  assert.deepEqual(totals(sent),[4,1,1,0]);assert.equal(f.choosers,0);
  await saveComic(page,title+' last');await button(page,'Add another item').click();
  await page.getByRole('heading',{name:'Add to Comics',exact:true}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),'');
 });

 test(`custom copies are confirmed the same way, and no places yet leads to creating one at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),collection=await customCollection(context,'after-save');await page.reload();
  await page.route('**/api/v1/storage-locations?**',r=>r.fulfill({json:[]}));
  await add(page,'custom:'+collection.id);await page.locator('#find-title').fill('Synthetic custom figure');await button(page,'Save item').click();
  await page.getByRole('heading',{name:'Synthetic custom figure added.',exact:true}).waitFor();
  assert.equal(await status(page),`Saved in ${collection.name}. ${unassigned}`);
  await button(page,'Place in a box or shelf').click();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Create a storage location');
  assert.deepEqual(totals(sent),[1,0,0,0]);
 });

 for(const kind of ['photo','move'])for(const answer of ['refused','dropped'])
 test(`a ${answer} ${kind} started from the confirmation is not resent at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),box=await post(context,'storage-locations',{name:`${kind} ${answer} box ${width}`}),title=`Synthetic ${kind} ${answer} ${width}`;
  await saveComic(page,title);
  await page.route(url=>url.pathname.endsWith(kind==='photo'?'/photos':'/location'),async r=>{
   if(r.request().method()!=='POST')return r.continue();
   if(answer==='refused')return r.fulfill({status:422,json:{detail:'Synthetic refusal'}});
   assert.ok((await r.fetch()).ok());return r.abort('failed');
  });
  await button(page,kind==='photo'?'Add a photo of this copy':'Place in a box or shelf').click();
  if(kind==='photo'){await ready(page,'#photo');await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await button(page,'Upload photo').click();}
  else{await ready(page,'#copy-location');await chooseLocation(page.locator('#copy-location'),box.id,'locations');}
  const record=page.locator('.copy-record');
  if(answer==='refused')await record.getByRole('alert').filter({hasText:'Synthetic refusal'}).waitFor();
  else{await record.getByRole('region',{name:'Save recovery',exact:true}).waitFor();assert.equal(await page.locator(kind==='photo'?'#photo':'#copy-location').isDisabled(),true);}
  await page.waitForTimeout(300);assert.deepEqual(totals(sent),[1,Number(kind==='photo'),Number(kind==='move'),0]);
 });

 test(`a location page saves the copy first and places it only when asked at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:longName(width)}),title=`Synthetic shelf copy ${width}`;
  await openLocation(page,place);
  assert.equal(await page.locator('.collection').getByRole('button',{name:'Add an item',exact:true}).count(),0);
  await page.getByText('A new item is saved first and placed here second.',{exact:true}).waitFor();
  const adding=button(page,'Add an item to '+place.name);
  assert.equal(await adding.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);await noOverflow(page);await shot(page,`location-${width}`);
  // The phone's header button takes the same path.
  await(width<760?addControl(page):adding).click();
  const note=page.locator('.item-intake').getByText(`After you save, you can place this copy in ${place.name}. Saving does not store it there.`,{exact:true});
  await note.waitFor();assert.equal(await page.locator('#intake-destination').inputValue(),'');await noOverflow(page);await shot(page,`location-intake-${width}`);
  await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill(title);
  await button(page,'Save item').click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();
  assert.equal(await status(page),'Saved in Comics. '+unassigned);await page.getByText(/^This copy is saved and still Unassigned\./).waitFor();
  await noOverflow(page);await shot(page,`location-confirmation-${width}`);
  const [copy]=await get(context,'inventory?q='+encodeURIComponent(title));assert.equal(copy.storage_location_id,null);assert.deepEqual(totals(sent),[1,0,0,0]);

  let release;const held=new Promise(r=>{release=r;});t.after(()=>release());
  await page.route('**/location',async r=>{const response=await r.fetch();await held;return r.fulfill({response});});
  await button(page,'Place in '+place.name).dblclick();await button(page,'Placing…').waitFor();
  assert.equal(await button(page,'Add another item').isDisabled(),true);
  // Leaving now would lose the answer.
  const dialogs=[];page.on('dialog',async d=>{dialogs.push(d.message());await d.accept();});
  await page.evaluate(()=>{window.samePage=true;});
  // An upright phone has only Back here, and it waits too. Turned sideways, it has every way out.
  assert.equal(await screenBack(page).isDisabled(),true);
  if(width<760){assert.equal(await page.getByRole('link',{name:'RelicRat',exact:true}).isVisible(),false);assert.equal(await moreTab(page).isVisible(),false);}
  await openOver(page,async()=>{
   await page.getByRole('link',{name:'RelicRat',exact:true}).click();await page.waitForTimeout(150);assert.deepEqual(dialogs,[]);
   await moreTab(page).click();await button(page,'Sign out').click();
  });
  assert.deepEqual(dialogs,['This copy is still being placed. Wait for it to finish, then sign out.']);
  assert.equal(await page.evaluate(()=>window.samePage),true);
  release();await page.locator('.item-intake [role=status]').getByText(`Saved in Comics. This copy is now in ${place.name}.`,{exact:true}).waitFor();
  assert.equal(await button(page,'Place in '+place.name).count(),0);assert.equal(await button(page,'Place in a box or shelf').count(),0);
  await page.waitForFunction(()=>document.activeElement?.id==='add-find');await shot(page,`location-placed-${width}`);
  assert.deepEqual(totals(sent),[1,0,1,0]);assert.deepEqual(sent.moves,[{storage_location_id:place.id,expected_storage_revision:0}]);
  await button(page,'Back').click();
  await page.locator(`#copy-row-${copy.id}`).waitFor();await page.locator('.result-status').getByText('1 item directly here',{exact:true}).waitFor();
  await button(page,'Back').click();const row=await directoryRow(page,place);await row.getByText('1 item',{exact:true}).waitFor();
 });

 // Something else changed, or could not be read, between saving the copy and placing it.
 for(const change of ['a renamed location','a photo added elsewhere','an unreadable name'])
 test(`placing with ${change} confirms only what is known at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:`Before ${change} ${width}`}),title=`Synthetic known ${change} ${width}`;
  await saveAt(page,place,title);const [copy]=await get(context,'inventory?q='+encodeURIComponent(title));let now=place.name;
  if(change==='a renamed location'){now=`Renamed ${width}`;await post(context,'storage-locations/'+place.id,{name:now,parent_id:null,expected_name:place.name,expected_parent_id:null});}
  if(change==='a photo added elsewhere'){const r=await context.request.post(`${base}/api/v1/inventory/${copy.id}/photos`,{headers:{Origin:base},multipart:{file:{name:'synthetic.png',mimeType:'image/png',buffer:png}}});assert.equal(r.status(),201,await r.text());}
  let reads=0;if(change==='an unreadable name')await page.route('**/api/v1/storage-locations/'+place.id,r=>{reads++;return r.fulfill({status:503,json:{detail:'Synthetic outage'}});});
  const moved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith(`/inventory/${copy.id}/location`));
  await button(page,'Place in '+place.name).click();assert.equal((await moved).status(),200);
  const shown='Saved in Comics. '+(change==='an unreadable name'?'This copy was placed. View item shows where it is.':`This copy is now in ${now}.`);
  await page.locator('.item-intake').getByText(shown,{exact:true}).waitFor();
  if(change==='an unreadable name'){await page.waitForLoadState('networkidle');assert.ok(reads>0);assert.equal(await status(page),shown);}
  assert.equal(await page.locator('.item-intake').getByRole('alert').count(),0);assert.doesNotMatch(await page.locator('.item-intake').innerText(),/could not be confirmed|no photos/);
  assert.equal(await button(page,'Add a photo of this copy').isEnabled(),true);assert.equal(await button(page,'Place in '+place.name).count(),0);
  await noOverflow(page);await shot(page,`placed-with-${change.replaceAll(' ','-')}-${width}`);
  assert.deepEqual(totals(sent),[1,0,1,0]);assert.deepEqual(sent.moves,[{storage_location_id:place.id,expected_storage_revision:0}]);
  assert.equal((await get(context,'inventory/'+copy.id)).storage_location_id,place.id);
 });

 test(`a confirmation shown again after a panel drops what may have changed at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:`Covered box ${width}`}),intake=page.locator('.item-intake');
  const cover=async()=>{await openOver(page,async()=>{await moreTab(page).click();await button(page,'Appearance').click();await page.locator('#theme-name').waitFor();});assert.equal(await intake.isVisible(),false);await button(page,'Back').click();await intake.waitFor();};
  await saveAt(page,place,`Synthetic covered ${width}`);assert.equal(await status(page),'Saved in Comics. '+unassigned);
  await cover();assert.equal(await status(page),'Saved in Comics.');assert.doesNotMatch(await intake.innerText(),/unassigned|no photos/i);
  await button(page,'Place in '+place.name).click();await intake.getByText(`Saved in Comics. This copy is now in ${place.name}.`,{exact:true}).waitFor();
  await cover();assert.equal(await status(page),'Saved in Comics. This copy was placed. View item shows where it is.');assert.deepEqual(totals(sent),[1,0,1,0]);
  // A refused move is checked again rather than repeated.
  await button(page,'Back').click();await button(page,'Add an item to '+place.name).click();await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill('Synthetic covered refusal');await button(page,'Save item').click();
  await page.route('**/location',r=>r.fulfill({status:404,json:{detail:'Location not found'}}));
  await button(page,'Place in '+place.name).click();await intake.getByRole('alert').waitFor();assert.equal(await status(page),'Saved in Comics. This copy is still Unassigned.');
  await cover();assert.equal(await status(page),'Saved in Comics. Its place needs checking.');assert.doesNotMatch(await intake.innerText(),/unassigned/i);
  await button(page,'Check this copy').waitFor();assert.deepEqual(totals(sent),[2,0,2,0]);
 });

 // The name read is held with the answer it had when asked, then released once the screen has moved on.
 for(const next of ['nothing','Appearance','Manage collections','Import CSV','a panel left open','a second copy','a new unplaced copy','Add another item','View item','Sign out'])
 test(`a late location name after ${next} changes only its own confirmation at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:`Late box ${next} ${width}`}),intake=page.locator('.item-intake'),generic='Saved in Comics. This copy was placed. View item shows where it is.';
  await saveAt(page,place,`Synthetic late ${next} ${width}`);
  let release,asked,finished,first=true;const held=new Promise(r=>{release=r;}),asking=new Promise(r=>{asked=r;}),answered=new Promise(r=>{finished=r;});t.after(()=>release());
  await page.route('**/api/v1/storage-locations/'+place.id,async r=>{if(!first)return r.continue();first=false;const response=await r.fetch();asked();await held;await r.fulfill({response}).catch(()=>{});finished();});
  await button(page,'Place in '+place.name).click();await intake.getByText(generic,{exact:true}).waitFor();await asking;await page.waitForFunction(()=>document.activeElement?.id==='add-find');
  const open=name=>openOver(page,async()=>{if(name==='Import CSV')await showTools(page);else await moreTab(page).click();await button(page,name).click();await intake.waitFor({state:'hidden'});});
  const leave=async()=>{await page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).click();await intake.waitFor();};
  const another=async title=>{await button(page,'Add another item').click();await page.locator('#find-title').fill(title);await button(page,'Save item').click();await page.getByRole('heading',{name:title+' added.',exact:true}).waitFor();};
  let shown=generic,moves=1;
  if(['Appearance','Manage collections','Import CSV'].includes(next)){await open(next);await leave();}
  if(next==='a panel left open')await open('Appearance');
  if(next==='a second copy'){
   const renamed=place.name+' renamed';await post(context,'storage-locations/'+place.id,{name:renamed,parent_id:null,expected_name:place.name,expected_parent_id:null});
   await another(`Synthetic second ${width}`);await button(page,'Place in '+place.name).click();shown=`Saved in Comics. This copy is now in ${renamed}.`;moves=2;await intake.getByText(shown,{exact:true}).waitFor();
  }
  if(next==='a new unplaced copy'){await another(`Synthetic unplaced ${width}`);shown='Saved in Comics. '+unassigned;}
  if(next==='Add another item'){await button(page,next).click();await page.locator('#find-title').fill('Late draft');}
  if(next==='View item'){await button(page,next).click();await page.waitForFunction(()=>document.activeElement?.id==='record-title');}
  if(next==='Sign out'){await leaveTask(page);await moreTab(page).click();await button(page,next).click();await page.waitForURL('**/login');await page.getByLabel('Owner password').waitFor();}
  await page.waitForTimeout(200);await page.evaluate(()=>{window.focusBefore=document.activeElement;});
  release();await answered;await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>document.activeElement===window.focusBefore),true,'Focus stays put');
  if(next==='a panel left open')await leave();
  if(next==='nothing')shown=`Saved in Comics. This copy is now in ${place.name}.`;
  if(next==='Add another item'){assert.equal(await page.locator('#find-title').inputValue(),'Late draft');assert.equal(await intake.getByText(/This copy (is now|was placed)/).count(),0);}
  else if(next==='View item')assert.equal(await intake.isVisible(),false);
  else if(next==='Sign out')assert.equal(new URL(page.url()).pathname,'/login');
  else assert.equal(await status(page),shown);
  assert.equal(await page.getByRole('alert').filter({hasText:/./,visible:true}).count(),0);
  assert.equal(sent.move,moves);assert.equal(sent.moves.length,moves);assert.equal(sent.item,next==='a second copy'||next==='a new unplaced copy'?2:1);
 });

 for(const problem of ['gone','changed','placed elsewhere','dropped','server error'])
 test(`placing that is ${problem} keeps the copy and leads to checking it at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:`Problem ${problem} ${width}`}),other=await post(context,'storage-locations',{name:`Other ${problem} ${width}`}),title=`Synthetic ${problem} ${width}`;
  await saveAt(page,place,title);const [copy]=await get(context,'inventory?q='+encodeURIComponent(title));
  const move=(id,revision)=>post(context,`inventory/${copy.id}/location`,{storage_location_id:id,expected_storage_revision:revision});
  if(problem==='changed'){await move(other.id,0);await move(null,1);}
  if(problem==='placed elsewhere')await move(other.id,0);
  await page.route('**/location',async r=>{
   if(problem==='gone')return r.fulfill({status:404,json:{detail:'Location not found'}});
   if(problem==='server error')return r.fulfill({status:503,json:{detail:'Synthetic outage'}});
   if(problem!=='dropped')return r.continue();
   assert.ok((await r.fetch()).ok());return r.abort('failed');
  });
  await button(page,'Place in '+place.name).click();
  const alert=page.locator('.item-intake').getByRole('alert');await alert.waitFor();await page.waitForFunction(()=>document.activeElement?.matches('.item-intake [role=alert]'));
  const refused=problem==='gone'||problem==='changed';
  assert.equal(await alert.innerText(),{gone:`${place.name} is no longer available. This copy was not placed. It is saved and still Unassigned.`,changed:'This copy changed elsewhere. This copy was not placed. It is saved and still Unassigned.',
   'placed elsewhere':'This copy changed elsewhere. It is saved, but it is no longer Unassigned. Check where it is before placing it again.'}[problem]||`Placing this copy in ${place.name} could not be confirmed. Check where it is before placing it again.`);
  assert.equal(await status(page),'Saved in Comics. '+(refused?'This copy is still Unassigned.':'Its place needs checking.'));
  assert.equal(await button(page,'Place in '+place.name).count(),0);assert.equal(await button(page,'Place in a box or shelf').count(),Number(refused));
  await noOverflow(page);await shot(page,`placing-${problem.replace(' ','-')}-${width}`);assert.deepEqual(totals(sent),[1,0,1,0]);
  await page.unroute('**/location');
  await button(page,refused?'Place in a box or shelf':'Check this copy').click();await ready(page,'#copy-location');
  const now={'placed elsewhere':other.name,dropped:place.name}[problem]||'Unassigned';
  await page.getByText('Current location: '+now,{exact:true}).waitFor();assert.equal(sent.move,1);
  if(refused){await chooseLocation(page.locator('#copy-location'),other.id,'locations');await page.getByText(`Added to ${other.name}.`,{exact:true}).waitFor();assert.equal(sent.move,2);}
 });

 test(`the location is remembered only for its own Add an item at ${width}px`,async t=>{
  const {page,context,sent}=await start(t,width),place=await post(context,'storage-locations',{name:`Remembered box ${width}`});
  const note=page.locator('.intake-place-note'),adding=button(page,'Add an item to '+place.name),menu=async name=>{await moreTab(page).click();await button(page,name).click();};
  await openLocation(page,place);await adding.click();await note.waitFor();
  await page.locator('#intake-destination').selectOption('comic');await page.locator('#find-title').fill('Remembered draft');
  for(const panel of ['Appearance','Manage collections']){
   await openOver(page,()=>menu(panel));await note.waitFor({state:'hidden'});
   await page.setViewportSize({width:width<760?900:390,height:1100});
   await page.getByRole('button',{name:'Back',exact:true}).first().click();await note.waitFor();
   await page.setViewportSize({width,height:1100});await note.waitFor();assert.equal(await page.locator('#find-title').inputValue(),'Remembered draft');
  }
  // Going back forgets it; the draft stays.
  await button(page,'Back').click();await adding.waitFor();
  await add(page,'');assert.equal(await note.count(),0);assert.equal(await page.locator('#find-title').inputValue(),'Remembered draft');
  if(width<760){
   // The opening screen's + Add is a general one, even with a location page underneath.
   await openLocation(page,place);await page.locator('#screen-back').click();await addControl(page).click();
   await page.locator('#find-title').waitFor();assert.equal(await note.count(),0);
  }
  await button(page,'Save item').click();await page.getByRole('heading',{name:'Remembered draft added.',exact:true}).waitFor();
  assert.equal(await page.locator('.intake-place').count(),0);

  // Unassigned keeps the ordinary button.
  if(width<760)await chooseCollection(page,'');
  if(width<760)await page.locator('#screen-back').click();
  await button(page,'Browse locations').click();await button(page,'Unassigned').click();
  await addControl(page).click();await page.locator('#find-title').waitFor();assert.equal(await note.count(),0);

  // Add another item keeps both the collection and the place.
  await saveAt(page,place,'Remembered second');await button(page,'Add another item').click();await note.waitFor();
  assert.equal(await page.locator('#intake-destination').inputValue(),'comic');

  // An unclear save keeps its lock, its place and the Sign out question.
  await page.route(url=>url.pathname==='/api/v1/inventory',async r=>{if(r.request().method()!=='POST')return r.continue();assert.ok((await r.fetch()).ok());return r.abort('failed');});
  await page.locator('#find-title').fill('Remembered unclear');await button(page,'Save item').click();await assertUnclear(page,'Remembered unclear');
  await openOver(page,()=>page.getByRole('link',{name:'RelicRat',exact:true}).click());await assertUnclear(page,'Remembered unclear');await note.waitFor();
  const dialogs=[];page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
  await leaveTask(page);await menu('Sign out');assert.equal(dialogs.length,1);assert.match(dialogs[0],/^Your last Add an item save is not confirmed/);
  if(width<760)await mainTab(page,'Add').click();
  await assertUnclear(page,'Remembered unclear');assert.equal(sent.move,0);assert.equal(sent.item,3);
 });

}
// Last, because it fills the first page of destinations.
for(const width of [1440,390]){
 test(`Move items here starts the reviewed move with the location chosen at ${width}px`,async t=>{
  const {page,context}=await start(t,width),inside=await post(context,'storage-locations',{name:`Room for ${width}`});
  // Later than the first page of destinations.
  for(let i=0;i<101;i++)await post(context,'storage-locations',{name:`Filler ${width} ${i}`,parent_id:inside.id});
  const place=await post(context,'storage-locations',{name:`Existing copies box ${width}`,parent_id:inside.id});
  const prefix=`Synthetic existing ${width}`,copies=[];for(const n of [0,1,2])copies.push(await post(context,'inventory',{title:`${prefix} ${n}`,collection_type:'other'}));
  await post(context,`inventory/${copies[0].id}/location`,{storage_location_id:place.id,expected_storage_revision:0});
  const moves=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/move-copies'))moves.push(r.postDataJSON());});
  await page.goto(`${base}/?location=${place.id}`);await page.getByRole('heading',{name:place.name,exact:true,level:1}).waitFor();await page.locator(`#copy-row-${copies[0].id}`).waitFor();
  const moveHere={click:async()=>{await page.locator('#location-more').click();await button(page,'Move items here').click();}},selection=page.getByRole('region',{name:'Move selected copies',exact:true});
  await moveHere.click();await selection.waitFor();
  const find=async()=>{await page.getByLabel('Find a copy',{exact:true}).fill(prefix);await button(page,'Search').click();await page.locator(`#copy-row-${copies[1].id}`).waitFor();await page.locator('.result-status').getByText('3 copies',{exact:true}).waitFor();};
  await find();
  const destination=page.getByLabel('Move selected copies to',{exact:true});
  assert.equal(await destination.inputValue(),place.id);assert.equal(await destination.locator('option:checked').innerText(),`${inside.name} / ${place.name}`);
  await page.getByText(`Copies already in ${place.name} are not listed.`,{exact:true}).waitFor();assert.equal(await page.locator(`#copy-row-${copies[0].id}`).count(),0);
  await noOverflow(page);await shot(page,`move-here-${width}`);
  // Cancelling moves nothing and returns to the location.
  await button(page,'Cancel selection').click();await page.getByRole('heading',{name:place.name,exact:true,level:1}).waitFor();assert.equal(moves.length,0);
  await moveHere.click();await selection.waitFor();await find();
  // Another destination lists every copy again.
  await destination.selectOption(inside.id);await page.locator(`#copy-row-${copies[0].id}`).waitFor();await destination.selectOption(place.id);
  await button(page,'Select all copies on this page').click();await selection.getByRole('heading',{name:'2 copies selected',exact:true}).waitFor();
  await button(page,'Review move').click();
  const move=button(page,'Move 2 copies');await move.waitFor();assert.equal(await move.isDisabled(),true);assert.equal(moves.length,0);
  await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();await move.click();
  await page.getByText(`Moved 2 copies to ${inside.name} / ${place.name}.`,{exact:true}).waitFor();
  await page.getByRole('heading',{name:place.name,exact:true,level:1}).waitFor();for(const copy of copies)await page.locator(`#copy-row-${copy.id}`).waitFor();
  assert.equal(moves.length,1);assert.deepEqual(moves[0].copies.map(c=>c.id).sort(),copies.slice(1).map(c=>c.id).sort());
  await moveHere.click();await selection.waitFor();await page.getByLabel('Find a copy',{exact:true}).fill(prefix);await button(page,'Search').click();
  await page.getByText(`Every copy on this page is already in ${place.name}. Try another page or search for a copy.`,{exact:true}).waitFor();assert.equal(await button(page,'Review move').isDisabled(),true);
 });
}
