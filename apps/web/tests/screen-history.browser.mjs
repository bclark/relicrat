import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {addControl,mainTab,moreTab,openAddPhoto,openMove,skipSetup} from './journey-test-helpers.mjs';

const base=process.env.RELICRAT_TEST_WEB_URL,shots=process.env.RELICRAT_SCREENSHOTS;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742','Use only a disposable loopback test stack');
const password='synthetic-only-owner-password',run=randomUUID().slice(0,6);
let browser,seed;
before(async()=>{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 const context=await browser.newContext(),api=await client(context);
 await skipSetup(context.request,base);
 const records=[];
 for(let i=0;i<45;i++)records.push(await api.post('inventory',{title:`History record ${run} ${String(i).padStart(2,'0')}`,collection_type:'record',record_details:{artist:i%2?'Quiet Lamps':'Paper Tides',format:null}}));
 const comics=[];
 for(const issue of ['1','2'])comics.push(await api.post('inventory',{title:`Lantern Street ${run}`,collection_type:'comic',comic_details:{issue_number:issue,publisher:null}}));
 const room=await api.post('storage-locations',{name:`History room ${run}`}),box=await api.post('storage-locations',{name:`History box ${run}`,parent_id:room.id});
 await api.post(`inventory/${records[0].id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
 seed={records,comics,room,box};
 await context.close();
});
after(async()=>{await browser?.close();});

async function client(context){
 const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),`${path}: ${await r.text()}`);return r.json();};
 await post('auth/login',{password});
 return {post,get:async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok());return r.json();}};
}
// A phone-sized touch page. Every question the page asks is recorded; `answer` decides it.
async function phone(t,{signedIn=true,viewport={width:412,height:915}}={}){
 const context=await browser.newContext({viewport,hasTouch:true,isMobile:true});t.after(()=>context.close());
 context.setDefaultTimeout(10000);
const api=signedIn?await client(context):null,page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
 const it={context,page,api,asked:[],answer:true,
  button:name=>page.getByRole('button',{name,exact:true}),
  heading:name=>page.getByRole('heading',{name,exact:true}),
  address:()=>{const url=new URL(page.url());return url.pathname+url.search;},
  length:()=>page.evaluate(()=>history.length),
  // The phone's Back button, pressed `times` times without waiting in between.
  back:(times=1)=>page.evaluate(n=>{for(let i=0;i<n;i++)history.back();},times),
  forward:()=>page.evaluate(()=>history.forward()),
  at:async(expected,message)=>{await poll(()=>it.address(),value=>meets(expected,value),message||`address ${expected}`);await settled(page);
   assert.ok(meets(expected,it.address()),`the address stayed at ${expected}, not ${it.address()}`);},
  shot:async name=>{if(!shots)return;await mkdir(shots,{recursive:true});await page.screenshot({path:`${shots}/${name}.png`});},
 };
 page.on('dialog',async dialog=>{it.asked.push([dialog.type(),dialog.message()]);if(dialog.type()==='alert'||it.answer)await dialog.accept();else await dialog.dismiss();});
 return it;
}
const meets=(expected,value)=>typeof expected==='string'?value===expected:typeof expected==='function'?expected(value):expected.test(value);
async function poll(read,done,message){
 const end=Date.now()+10000;let value;
 for(;;){value=await read();if(done(value))return value;if(Date.now()>end)assert.fail(`${message}; last value: ${JSON.stringify(value)}`);await new Promise(r=>setTimeout(r,40));}
}
// Longer than the module waits before it corrects the browser's position.
const settled=page=>page.waitForTimeout(250);
const recordsList='/?screen=items&collection=record';
async function openRecords(it){await it.page.goto(base);await it.heading('Your collections').waitFor();await it.button(/^Albums, \d+ items?$/).tap();await it.page.locator('.copy-row').first().waitFor();await it.at(recordsList);}
const rows=it=>it.page.locator('.copy-row:visible');
const stillRunning=['alert','A save is still running. Stay on this screen until it finishes.'];
const needsReview=['alert','A save needs review. Reload this copy and inspect the saved record before opening another item.'];
const holdHere=['alert','A save on this screen is still running or needs checking. Finish it here before you go back.'];
// The form takes focus a frame after it opens. Typing before that would land in another field.
async function openEdit(it){
 await it.button('Edit details').tap();const form=it.page.getByRole('form',{name:'Edit copy details',exact:true});await form.waitFor();
 await it.page.waitForFunction(()=>!!document.activeElement?.closest('.copy-details-form form'));return form;
}
// Holds one kind of save until `finish` says whether it goes through or its answer is lost.
async function holdSave(page,path){
 const save={sent:0};let done;const gate=new Promise(resolve=>{done=resolve;});save.finish=answer=>done(answer);
 await page.route(url=>url.pathname.endsWith(path),async route=>{
  if(route.request().method()!=='POST')return route.continue();
  save.sent++;return await gate==='lost'?route.abort('failed'):route.continue();
 });
 return save;
}
// Several presses of Back, `gap` milliseconds apart.
const press=(page,times,gap)=>page.evaluate(async([times,gap])=>{for(let i=0;i<times;i++){history.back();if(gap)await new Promise(r=>setTimeout(r,gap));}},[times,gap]);
const step=(page,by)=>page.evaluate(n=>history.go(n),by);

test('Back and Forward return to the same list with its search, sort, page and scroll',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 // How many screens Back can return to. A closed panel may still be ahead of this entry, but never behind it.
 const depth=()=>page.evaluate(()=>history.state.relicrat.index),start=await depth();
 await page.getByLabel('Find a copy').fill(`History record ${run}`);await it.button('Search').tap();await it.at(recordsList+'&searched=1');
 assert.equal(await depth(),start+1,'search results are one new screen');
 await it.button('Filters').tap();await page.getByLabel('Sort copies').selectOption('title');await it.button('Filters (1)').tap();
 await it.button('Next').tap();await page.getByText('Page 2',{exact:true}).waitFor();
 await it.at(/&searched=1&sort=title&show=copies&page=2$/);
 assert.equal(await depth(),start+1,'sorting and paging change the entry, and a closed panel leaves none');
 const wanted=rows(it).nth(12);await wanted.scrollIntoViewIfNeeded();const top=await page.evaluate(()=>scrollY),title=await wanted.locator('strong').first().innerText();assert.ok(top>100);
 const listAddress=it.address();
 await wanted.tap();await it.at(/^\/\?item=[0-9a-f-]{36}$/);const itemAddress=it.address();await page.locator('#record-title').waitFor();
 await it.back();await it.at(listAddress);
 assert.equal(await page.getByLabel('Find a copy').inputValue(),`History record ${run}`);
 await page.getByText('Page 2',{exact:true}).waitFor();assert.equal(await rows(it).nth(12).locator('strong').first().innerText(),title);
 await poll(()=>page.evaluate(()=>scrollY),y=>Math.abs(y-top)<3,'the list is where it was');
 await it.forward();await it.at(itemAddress);await page.locator('#record-title').waitFor();
 await it.back();await it.at(listAddress);await it.back();await it.at(recordsList);
 assert.equal(await page.getByLabel('Find a copy').inputValue(),'');await it.back();await it.at('/');await it.heading('Your collections').waitFor();
 // The words are kept with this tab's history only.
 await it.forward();await it.forward();await it.at(listAddress);assert.ok(!decodeURIComponent(page.url()).includes('History'));
 await page.reload();await it.at(listAddress);await rows(it).nth(12).waitFor();assert.equal(await page.getByLabel('Find a copy').inputValue(),`History record ${run}`);
 await poll(()=>page.evaluate(()=>scrollY),y=>Math.abs(y-top)<3,'a reload keeps the place in the list');
 assert.deepEqual(it.asked,[]);
});

test('on-screen Back and the phone Back agree, and history does not grow',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 let length;
 for(let i=0;i<3;i++){
  await rows(it).nth(i).tap();await it.at(/item=/);length??=await it.length();
  await it.button('Back').tap();await it.at(recordsList);
  assert.equal(await it.length(),length,'opening and closing items adds nothing');
 }
 await it.back();await it.at('/');assert.equal(await page.locator('.copy-inspector').isVisible(),false,'Back does not reopen the item');
 await it.heading('Your collections').waitFor();
 // The same through locations: up two levels on screen, then one Back is the phone home.
 await mainTab(page,'Places').tap();await it.at('/?screen=locations');
 await it.button(seed.room.name).tap();await it.at('/?location='+seed.room.id);
 await it.button(seed.box.name).tap();await it.at('/?location='+seed.box.id);
 await it.button('Check contents').tap();await it.at('/?screen=check&location='+seed.box.id);
 await it.button('Close contents check').tap();await it.at('/?location='+seed.box.id);
 await it.button('Back').tap();await it.heading(seed.room.name).waitFor();await it.at('/?location='+seed.room.id);
 await it.button('Back').tap();await it.heading('Locations').waitFor();await it.at('/?screen=locations');
 await it.back();await it.at('/');
 // Settings and import.
 for(const [name,address,close] of [['Appearance','/?screen=appearance','Back'],['Manage collections','/?screen=manage','Back']]){
  await moreTab(it.page).tap();await it.button(name).tap();await it.at(address);await it.button(close).tap();await it.at('/');
  await moreTab(it.page).tap();await it.button(name).tap();await it.at(address);await it.back();await it.at('/');await it.heading('Your collections').waitFor();
 }
 await moreTab(it.page).tap();await it.button('Manage collections').tap();await it.button('Start new collection').tap();await it.at('/?screen=manage&part=new');
 await it.back();await it.at('/?screen=manage');await it.heading('Manage collections').waitFor();await it.button('Back').tap();await it.at('/');
 assert.deepEqual(it.asked,[]);
});

test('Back closes what is open first: menu, filters, scanner, edit form and move review',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await moreTab(it.page).tap();await it.button('Appearance').waitFor();await settled(page);await it.back();await it.button('Appearance').waitFor({state:'hidden'});await it.at(recordsList);
 await it.button('Filters').tap();await page.getByLabel('Sort copies').waitFor();await settled(page);await it.back();await page.getByLabel('Sort copies').waitFor({state:'hidden'});await it.at(recordsList);
 // Edit details, unchanged and then changed.
 await rows(it).first().tap();await it.at(/item=/);const item=it.address();
 const edit=page.getByRole('form',{name:'Edit copy details',exact:true});
 await it.button('Edit details').tap();await edit.waitFor();await settled(page);await it.back();await edit.waitFor({state:'hidden'});await it.at(item);assert.deepEqual(it.asked,[]);
 await it.back();await it.at(recordsList);
 // Choosing items to move, its review, and the items again.
 await it.button('Select copies to move').tap();await it.at(/screen=move/);const move=it.address();
 await page.getByRole('checkbox').first().check();await page.locator('.bulk-move select').first().selectOption(seed.room.id);
 await page.getByRole('button',{name:/^Review/}).tap();const review=page.getByRole('dialog');await review.waitFor();await it.shot('history-move-review-412');await settled(page);
 await it.back();await review.waitFor({state:'hidden'});await it.at(move);assert.equal(await page.getByRole('checkbox').first().isChecked(),true,'the choice is kept');assert.deepEqual(it.asked,[]);
 it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===1,'one question');await it.at(move);assert.equal(await page.getByRole('checkbox').first().isChecked(),true);
 it.answer=true;await it.back();await it.at(recordsList);assert.equal(it.asked.length,2);assert.match(it.asked[1][1],/the selection is lost/);
 // The scanner, inside Add an item.
 await addControl(it.page).tap();await it.at(/screen=add/);const add=it.address();
 await page.getByText('Scan or type a barcode (optional)',{exact:true}).tap();await it.button('Scan barcode').tap();const scanner=it.button('Close scanner');await scanner.waitFor();await settled(page);
 await it.back();await scanner.waitFor({state:'hidden'});await it.at(add);await it.back();await it.at(recordsList);assert.equal(it.asked.length,2);
});

test('an unfinished item asks once; Stay keeps everything, and leaving keeps the draft',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await addControl(it.page).tap();await it.at(/screen=add/);const add=it.address(),title=page.locator('#find-title');
 await title.fill('Private draft words');
 it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===1,'one question');await it.at(add);
 assert.equal(await title.inputValue(),'Private draft words');assert.match(it.asked[0][1],/kept until you close or reload RelicRat/);
 // Two quick presses are one action.
 it.answer=true;await title.press('End');await it.back(2);await it.at('/');await it.heading('Your collections').waitFor();assert.equal(it.asked.length,2,'the way out asked once');
 await it.forward();await it.at(recordsList);await it.forward();await it.at(add);assert.equal(await title.inputValue(),'Private draft words','the draft is still there');
 assert.ok(!page.url().includes('Private'));
 // The on-screen control keeps asking nothing.
 await it.button('Back').tap();await it.at(recordsList);assert.equal(it.asked.length,2);
 // A changed copy: one question closes its form, and the next Back does not repeat it.
 await rows(it).first().tap();await it.at(/item=/);const item=it.address(),form=await openEdit(it);await form.getByRole('textbox').first().fill('Changed only here');
 it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===3,'one question for the form');await it.at(item);assert.equal(await form.getByRole('textbox').first().inputValue(),'Changed only here');
 it.answer=true;await it.back();await form.waitFor({state:'hidden'});await it.at(item);assert.equal(it.asked.length,4);
 await it.back();await it.at(recordsList);assert.equal(it.asked.length,4,'the same draft is not asked about twice');
 await rows(it).first().tap();await it.at(item);await it.button('Continue editing').tap();assert.equal(await form.getByRole('textbox').first().inputValue(),'Changed only here');
});

test('Back during a save and after an unclear save stays put, and nothing is sent again',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await addControl(it.page).tap();await it.at(/screen=add/);const add=it.address(),length=await it.length();
 let sent=0,finish;const held=new Promise(resolve=>{finish=resolve;});
 await page.route('**/api/v1/inventory',async route=>{if(route.request().method()!=='POST')return route.continue();sent++;await held;return route.abort('failed');});
 await page.locator('#find-title').fill('Unclear item');await page.locator('.item-intake button[type="submit"].primary').tap();
 await poll(()=>sent,n=>n===1,'the save was sent');
 await it.back();await it.at(add);await it.back(2);await it.at(add);assert.equal(await page.locator('.item-intake').isVisible(),true);
 finish();const unclear=page.locator('.item-intake').getByText('Saving needs confirmation.',{exact:false}).first();await unclear.waitFor();await it.shot('history-unclear-save-412');
 for(let i=0;i<3;i++){await it.back();await it.at(add);}
 await it.back(2);await it.at(add);assert.equal(await unclear.isVisible(),true);assert.equal(await page.locator('#find-title').inputValue(),'Unclear item');
 assert.equal(sent,1,'nothing was sent again');assert.equal(await it.length(),length);assert.deepEqual(it.asked,[],'a save that is not finished explains itself on the screen');
});

test('Back while an item is saving waits for it, and then asks nothing',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);await rows(it).first().tap();await it.at(/^\/\?item=/);
 const address=it.address(),id=address.slice('/?item='.length),form=await openEdit(it),title=form.getByRole('textbox').first();
 await title.fill(`Saved while leaving ${run}`);
 let sent=0,finish;const held=new Promise(resolve=>{finish=resolve;});
 await page.route(`**/api/v1/inventory/${id}/**`,async route=>{if(route.request().method()==='GET')return route.continue();sent++;await held;return route.continue();});
 await form.locator('button[type="submit"]').tap();await poll(()=>sent,n=>n===1,'the save was sent');
 // Presses that overlap must not cut off the save itself.
 await it.back();await it.at(address);await it.back(2);await it.at(address);await it.back(2);await it.at(address);assert.equal(await title.isVisible(),true,'the form stays while it saves');
 // Reloading now could drop the save, so nothing may suggest it.
 assert.ok(it.asked.length);for(const asked of it.asked)assert.deepEqual(asked,stillRunning);
 const before=it.asked.length;finish();await page.locator('#record-title').filter({hasText:`Saved while leaving ${run}`}).waitFor();await it.at(address);
 assert.equal(sent,1);await it.back();await it.at(recordsList);assert.equal(it.asked.length,before);
});

test('a reload or an address opened directly shows that screen, and its on-screen Back leads home',async t=>{
 const it=await phone(t),{page}=it,item=seed.records[3];
 for(const [address,heading,leave,after] of [
  ['/','Your collections'],
  [recordsList,'Albums','Back','/'],
  ['/?screen=items','Your collection','Back','/'],
  ['/?screen=locations','Locations','Back','/'],
  ['/?screen=unassigned','Unassigned','Back','/?screen=locations'],
  ['/?location='+seed.box.id,seed.box.name,'Back','/?location='+seed.room.id],
  ['/?screen=check&location='+seed.box.id,seed.box.name,'Close contents check','/?location='+seed.box.id],
  ['/?screen=add&collection=record','Add to Albums','Back','/'],
  ['/?screen=import','Import a collection'],
  ['/?screen=manage','Manage collections','Back','/'],
  ['/?screen=manage&part=new','New collection','Back','/?screen=manage'],
  ['/?item='+item.id,item.title,'Back','/'],
 ]){
  const title=page.getByRole('heading',{name:heading,exact:heading!==item.title}).filter({visible:true}).first();
  await page.goto(base+address);await title.waitFor();await it.at(address);
  await page.reload();await title.waitFor();await it.at(address);
  if(leave){const length=await it.length();await page.getByRole('button',{name:leave,exact:true}).filter({visible:true}).first().tap();await it.at(after);assert.equal(await it.length(),length,address);}
 }
 await page.goto(base+'/?screen=appearance');await page.locator('#appearance-editor').waitFor();await it.at('/?screen=appearance');
 await page.goto(base+'/?screen=move');await page.getByRole('region',{name:'Move selected copies',exact:true}).waitFor();await it.at('/?screen=move');
 // A copied results address has no words, and says so.
 await page.goto(base+recordsList+'&searched=1');await page.getByText('Search words are not kept in the address.',{exact:false}).waitFor();await it.at(recordsList);
 // A storage filter names its place again.
 await page.goto(`${base}/?screen=items&storage=${seed.box.id}`);await page.getByText(`${seed.room.name} / ${seed.box.name}`,{exact:true}).filter({visible:true}).first().waitFor();
 // A group keeps its members, and closing it leaves its list.
 await page.goto(base+'/?screen=items&collection=comic&show=groups');await page.locator('.collection-group-toggle',{hasText:`Lantern Street ${run}`}).tap();
 await it.at(/&group=[0-9a-z]+$/);await page.locator('.collection-group-members .copy-row').nth(1).waitFor();assert.ok(!page.url().includes('Lantern'));
 await page.reload();await page.locator('.collection-group-members .copy-row').nth(1).waitFor();await it.back();await it.at('/?screen=items&collection=comic&show=groups');await page.locator('.collection-group-members').waitFor({state:'detached'});
});

test('a deleted, unknown or malformed address explains itself and offers the way home',async t=>{
 const it=await phone(t),{page}=it,gone=randomUUID();
 for(const [address,message] of [
  ['/?item='+gone,/not found|could not/i],['/?location='+gone,/Could not open this location/],['/?screen=check&location='+gone,/Could not open this location/],
  ['/?screen=items&collection=custom:'+gone,/This collection could not be found/],
  ['/?item=nope',/does not match a screen/],['/?location=1',/does not match a screen/],['/?screen=secret',/does not match a screen/],['/?screen=items&collection=shoes',/does not match a screen/],
 ]){
  await page.goto(base+address);const alert=page.getByRole('alert').filter({hasText:message}).filter({visible:true}).first();await alert.waitFor();
  if(address==='/?item=nope')await it.shot('history-bad-address-412');
  await page.getByRole('link',{name:'Open RelicRat',exact:true}).filter({visible:true}).first().tap();await it.heading('Your collections').waitFor();await it.at('/');
 }
 await page.goto(`${base}/?screen=items&storage=${gone}`);await page.getByText('That storage location could not be found',{exact:false}).waitFor();await it.at('/?screen=items');
});

test('sign-in returns to the address, never to another site, and Back after sign-out shows nothing',async t=>{
 const it=await phone(t,{signedIn:false}),{page}=it,item=seed.records[4];
 const signIn=async()=>{await page.getByLabel('Owner password').fill(password);await it.button('Sign in').tap();};
 await page.goto(`${base}/?item=${item.id}`);await page.waitForURL('**/login?item='+item.id);await signIn();await page.locator('#record-title').filter({hasText:item.title}).waitFor();await it.at('/?item='+item.id);
 await page.goto(base);await it.button(/^Albums, \d+ items?$/).tap();await it.at(recordsList);await rows(it).first().waitFor();
 const title=await rows(it).first().locator('strong').first().innerText();
 await moreTab(it.page).tap();await it.button('Sign out').tap();await page.waitForURL(url=>url.pathname==='/login');
 for(let i=0;i<3;i++){
  await it.back();await page.waitForTimeout(400);await page.waitForURL(url=>url.pathname==='/login');
  assert.equal(await page.getByText(title,{exact:true}).filter({visible:true}).count(),0);await page.getByLabel('Owner password').waitFor();
 }
 for(const query of ['next=https://example.com','screen=//example.com',`item=${item.id}&return=https://example.com`]){
  await page.goto(base+'/login?'+query);await signIn();await page.waitForURL(url=>url.pathname==='/');assert.equal(new URL(page.url()).origin,base);assert.ok(!page.url().includes('example'));
  // An item that finishes loading takes focus, which closes Menu.
  await page.waitForLoadState('networkidle');
  await moreTab(page).tap();await it.button('Sign out').tap();await page.waitForURL(url=>url.pathname==='/login');
 }
});

test('a printed label address still opens its location, and the label page returns to it',async t=>{
 const it=await phone(t),{page}=it,address='/?location='+seed.box.id;
 await page.goto(base+address);await it.heading(seed.box.name).waitFor();const length=await it.length(),place=()=>page.evaluate(()=>history.state.relicrat.index),at=await place();
 await it.page.locator('#location-more').tap();await page.getByRole('link',{name:'Print QR label',exact:true}).tap();await page.waitForURL('**/location-label/'+seed.box.id);await it.heading(seed.box.name).waitFor();
 await page.getByRole('link',{name:'Back',exact:true}).tap();await it.button('Check contents').waitFor();await it.at(address);assert.equal(await it.length(),length+2,'the menu and the label page add one entry each');
 await settled(page);assert.equal(await place(),at,'Back returned to the entry the label was opened from');
 // Opened on its own, the label still leads to its location.
 await page.goto(base+'/location-label/'+seed.box.id);await page.getByRole('link',{name:'Back',exact:true}).tap();await it.button('Check contents').waitFor();await it.at(address);
});

// Presses the way to a settings panel from whatever is on screen.
async function pressPanel(it,name){
 const {page}=it,phone=page.viewportSize().width<760;
 if(name==='Import CSV'){if(phone){await moreTab(it.page).tap();await it.button('Collection tools and imports').tap();}else if(!await it.button(name).isVisible())await page.locator('.collection-tools > summary').tap();}
 else await moreTab(it.page).tap();
 await it.button(name).tap();
}
async function openPanel(it,name){
 await pressPanel(it,name);await it.at({'Import CSV':'/?screen=import',Appearance:'/?screen=appearance','Manage collections':'/?screen=manage'}[name]);
}
// Four screens that can hold a save: how each is opened, saves, and shows a result or an unclear save.
const holders={
 appearance:{path:'/appearance',open:it=>openPanel(it,'Appearance'),over:'Manage collections',refuses:()=>[holdHere],
  save:async it=>{await it.button('Preview theme').tap();await it.button('Apply theme').tap();},
  result:it=>it.page.getByText('Appearance saved.',{exact:false}),lock:it=>it.button('Reload appearance')},
 import:{path:'/imports/commit',open:it=>openPanel(it,'Import CSV'),over:'Appearance',refuses:()=>[holdHere],
  save:async it=>{await chooseCsv(it,'Held import');await it.page.getByRole('checkbox',{name:/I reviewed the preview/}).check();await it.button('Import 1 copy').tap();},
  result:it=>it.button('View imported copies'),lock:it=>it.button('Check this exact file')},
 // These two disable their own Back while the save runs, so nothing on screen leaves them then.
 'Add an item':{path:'/api/v1/inventory',open:it=>addControl(it.page).tap(),over:'Appearance',disabled:true,refuses:()=>[],
  save:async it=>{await it.page.locator('#find-title').fill(it.typed='Held item '+randomUUID());await it.page.locator('.item-intake button[type="submit"].primary').tap();},
  result:it=>it.page.locator('.item-intake').getByText(it.typed+' added.',{exact:false}).first(),lock:it=>it.page.locator('.item-intake').getByText('Saving needs confirmation.',{exact:false}).first(),
  draft:it=>it.page.locator('#find-title')},
 'an item':{path:'/notes',open:it=>rows(it).nth(5).tap(),over:'Appearance',disabled:true,refuses:state=>[state==='running'?stillRunning:needsReview],
  save:async it=>{await it.page.getByRole('button',{name:/^(Add a note|Edit notes)$/}).tap();await it.page.locator('#copy-note').fill(it.typed='Held note '+randomUUID());await it.page.locator('.copy-notes-form button[type="submit"]').tap();},
  result:it=>it.page.getByRole('status').filter({hasText:'Note saved.'}),lock:it=>it.page.getByRole('region',{name:'Save recovery',exact:true}),
  draft:it=>it.page.locator('#copy-note')},
};
for(const [place,holder] of Object.entries(holders))for(const state of ['running','unclear'])test(`leaving ${place} on screen during a ${state} save keeps the save, and each way back shows it`,async t=>{
 for(const width of [412,1440])for(const way of ['its own control','Forward','Back']){
  const at=`${way} at ${width}`,it=await phone(t,{viewport:{width,height:915}}),{page}=it;
  await page.goto(base+recordsList+'&show=copies');await rows(it).nth(6).waitFor();await settled(page);const list=it.address();
  await holder.open(it);await it.at(value=>value!==list);const address=it.address(),save=await holdSave(page,holder.path);await holder.save(it);
  await poll(()=>save.sent,n=>n===1,'the save was sent');
  if(state==='unclear'){save.finish('lost');await holder.lock(it).waitFor();}
  // The browser's own Back stays here and says why.
  await it.back();await it.at(address);assert.deepEqual(it.asked,holder.refuses(state),at);it.asked.length=0;
  const own=page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}),covered=state==='running'&&holder.disabled;
  // Nor does another panel. On a phone Add an item takes the whole screen, so there is no way to press one.
  const adding=place==='Add an item',whole=adding&&width<760;
  const refused=async()=>{await pressPanel(it,holder.over);await settled(page);await it.at(address);assert.deepEqual(it.asked,holder.refuses(state),at+' refuses '+holder.over);it.asked.length=0;};
  if(whole)assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).isVisible(),false);else await refused();
  if(covered){
   assert.equal(await own.isDisabled(),true);await it.back();await it.at(address);assert.deepEqual(it.asked,holder.refuses(state),at);it.asked.length=0;
   it.answer=false;await page.evaluate(()=>{setTimeout(()=>location.reload());});await poll(()=>it.asked.length,n=>n===1,'the reload asked');assert.equal(it.asked[0][0],'beforeunload');
   save.finish();await holder.result(it).waitFor();assert.equal(save.sent,1,at);await it.context.close();continue;
  }
  await own.tap();await it.at(list);
  assert.deepEqual(it.asked,[],at);
  // Nothing in between replaces what is held.
  if(place==='an item'&&it.address()===list){
   await rows(it).nth(2).tap();await it.at(list);assert.deepEqual(it.asked,holder.refuses(state),at);it.asked.length=0;
  }
  if(holder.draft){
   it.answer=false;await page.evaluate(()=>{setTimeout(()=>location.reload());});await poll(()=>it.asked.length,n=>n===1,'the reload asked');assert.equal(it.asked[0][0],'beforeunload');it.answer=true;it.asked.length=0;
  }else if(way!=='Forward'&&state==='unclear'){await rows(it).nth(2).tap();await it.at(/item=/);await page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await it.at(list);}
  // Only an unclear item has another way off its screen than Back. The others are held when they are opened again too.
  if(way==='Back'){await holder.open(it);await it.at(address);if(adding){await it.button('Check collection').tap();await it.at(value=>value!==address);}else await refused();}
  if(state==='running'){const done=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(holder.path));save.finish();assert.ok((await done).ok());}
  if(way==='Forward')await it.forward();else if(way==='Back'){if(adding)await it.back();}else await holder.open(it);
  await it.at(address);await holder[state==='running'?'result':'lock'](it).waitFor();
  if(state==='unclear'){
   if(holder.draft)assert.equal(await holder.draft(it).inputValue(),it.typed);
   await it.back();await it.at(address);assert.deepEqual(it.asked,holder.refuses(state),at+' is still held');
  }else assert.deepEqual(it.asked,[],at);
  assert.equal(save.sent,1,at);await it.context.close();
 }
});
async function chooseCsv(it,title){
 const {page}=it;await page.getByLabel('Export format',{exact:true}).selectOption('clz');
 await page.getByLabel('CSV file',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(['Series,Issue,Publisher,Quantity,Collection Status,Core ComicID,Storage Box',`${title} ${randomUUID()},1,Test Press,1,In Collection,${randomUUID()},Trial Box`].join('\r\n'))});
 await it.button('Preview import').tap();await page.getByRole('heading',{name:'Review the import',exact:true}).waitFor();
}

test('a jump over several screens checks a running save first, then asks once about every draft',async t=>{
 const it=await phone(t,{viewport:{width:1440,height:1000}}),{page}=it;await page.goto(base+'/?screen=items&collection=record&show=copies');await rows(it).nth(3).waitFor();
 await rows(it).nth(2).tap();await it.at(/item=/);const first=it.address();
 await page.locator('.collection-sidebar [data-collection="comic"]').tap();await it.at(/collection=comic/);await page.locator('.collection-sidebar [data-collection="record"]').tap();await it.at(/collection=record/);
 await page.getByLabel('Browse view').selectOption('copies');await rows(it).nth(3).waitFor();await rows(it).nth(3).tap();await it.at(url=>url!==first&&/item=/.test(url));const second=it.address();
 await (await openEdit(it)).getByRole('textbox').first().fill('Draft on the second item');await it.button('Back').tap();
 await openPanel(it,'Appearance');
 const save=await holdSave(page,'/appearance');await it.button('Preview theme').tap();await it.button('Apply theme').tap();await poll(()=>save.sent,n=>n===1,'the save was sent');
 await step(page,-4);await it.at('/?screen=appearance');assert.deepEqual(it.asked,[holdHere],'the save is explained before any question');
 save.finish();await page.getByText('Appearance saved.',{exact:false}).waitFor();
 await page.getByText('Make a theme with AI',{exact:true}).tap();await page.getByLabel('Describe your look',{exact:true}).fill('Quiet blue');
 it.asked.length=0;it.answer=false;await step(page,-4);await it.at('/?screen=appearance');assert.equal(it.asked.length,1);
 assert.match(it.asked[0][1],/Your theme changes are not applied\. If you leave, this is kept until/);assert.match(it.asked[0][1],/has unsaved changes\. If you leave, they are lost, because another copy opens\./);
 assert.equal(await page.getByLabel('Describe your look',{exact:true}).inputValue(),'Quiet blue');
 it.answer=true;await step(page,-4);await it.at(first);assert.equal(it.asked.length,2);
 // What the question said is what happened: the theme text is kept and the item's draft is gone.
 await step(page,3);await it.at(second);await it.button('Edit details').waitFor();await step(page,1);await it.at('/?screen=appearance');
 assert.equal(it.asked.length,2);await page.getByText('Make a theme with AI',{exact:true}).tap();assert.equal(await page.getByLabel('Describe your look',{exact:true}).inputValue(),'Quiet blue');
});

test('Forward into a different kept draft asks about the visible one only, and shows the other',async t=>{
 const it=await phone(t),{page}=it;await openImport(it);const list=it.address();
 await rows(it).first().tap();await it.at(/item=/);const item=it.address(),form=await openEdit(it);await form.getByRole('textbox').first().fill('Kept while away');
 await it.button('Back').tap();await it.back();await it.at(list);assert.equal(it.asked.length,1);
 const name=await typeMappingName(it);it.asked.length=0;await it.forward();await it.at(item);
 assert.deepEqual(it.asked.map(([,text])=>text),['The location name you typed is not saved. If you leave, it is kept until you open another list, or close or reload RelicRat. Leave this screen?']);
 await it.button('Continue editing').tap();assert.equal(await form.getByRole('textbox').first().inputValue(),'Kept while away');
 await it.button('Back').tap();await it.button('Back').tap();await it.at(list);assert.equal(await name.inputValue(),'Typed box');assert.equal(it.asked.length,1);
});
// One imported comic with a storage label, opened as its import's list. Import, then the list, are the newest entries.
async function openImport(it){
 const {page}=it;await page.goto(base);if(page.viewportSize().width<760){await moreTab(it.page).tap();await it.button('Collection tools and imports').tap();}else await page.locator('.collection-tools > summary').tap();await it.button('Import CSV').tap();await it.at('/?screen=import');
 await chooseCsv(it,'Mapped comic');await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();await it.button('Import 1 copy').tap();await it.button('View imported copies').tap();await it.at(/&import=/);await rows(it).first().waitFor();
}
async function typeMappingName(it){
 const {page}=it;await it.button('Map imported storage boxes').tap();const mapping=page.getByRole('region',{name:'Map imported storage boxes',exact:true});
 await mapping.getByText('Create a physical location',{exact:true}).tap();const name=mapping.getByLabel('New location name',{exact:true});await name.fill('Typed box');return name;
}

test('the storage mapping question says what happens to the typed name',async t=>{
 for(const width of [412,1440]){
  const it=await phone(t,{viewport:{width,height:915}}),{page}=it;
  await openImport(it);
  const list=it.address(),name=await typeMappingName(it);
  // Import covers the list, which keeps the name.
  await it.back();await it.at('/?screen=import');assert.match(it.asked[0][1],/is kept until you open another list/);
  await it.forward();await it.at(list);assert.equal(await name.inputValue(),'Typed box');
  // The first screen is another list, on a phone the list of collections.
  await name.press('End');it.asked.length=0;await step(page,-2);await it.at('/');assert.equal(it.asked.length,1);
  assert.match(it.asked[0][1],/is not saved\. If you leave, it is lost\. Leave this screen\?$/);
  await step(page,2);await it.at(list);await rows(it).first().waitFor();
  assert.equal(await name.count(),0);
 }
});

for(const width of [412,800,1440])for(const kind of ['copy','new item'])test(`quick presses of Back never leave during a running ${kind} save at ${width}px`,async t=>{
 const it=await phone(t,{viewport:{width,height:915}}),{page}=it;await page.goto(base);
 // Enough earlier screens for five presses. Past the first one, the browser's own warning is the limit.
 await mainTab(page,'Places').tap();await it.at('/?screen=locations');await it.button(seed.room.name).tap();await it.at('/?location='+seed.room.id);
 await it.button(seed.box.name).tap();await it.at('/?location='+seed.box.id);await it.button('Check contents').tap();await it.at(/screen=check/);
 let save,title=`Pressed ${kind} ${width} ${run}`;
 if(kind==='copy'){
  await rows(it).first().tap();await it.at(/item=/);const form=await openEdit(it);await settled(page);save=await holdSave(page,'/details');
  await form.getByRole('textbox').first().fill(title);await form.locator('button[type="submit"]').tap();
 }else{
  await it.button('Add an item to '+seed.box.name).tap();await it.at(/screen=add/);save=await holdSave(page,'/api/v1/inventory');
  await page.locator('#intake-destination').selectOption('record');await page.locator('#find-title').fill(title);await page.locator('.item-intake button[type="submit"].primary').tap();
 }
 await poll(()=>save.sent,n=>n===1,'the save was sent');const address=it.address(),depth=await page.evaluate(()=>history.state.relicrat.index);assert.ok(depth>=5);
 for(const [times,gap] of [[3,0],[5,0],[3,40],[5,40],[5,90]]){
  await press(page,times,gap);await it.at(address);await poll(()=>page.evaluate(()=>history.state.relicrat.index),at=>at===depth,`${times} presses ${gap} ms apart`);
 }
 assert.ok(it.asked.every(asked=>kind==='copy'&&asked[1]===stillRunning[1]),JSON.stringify(it.asked));
 if(kind==='copy')assert.ok(it.asked.length,'the collector was told to stay');
 save.finish();await poll(async()=>(await it.api.get('inventory?limit=5&offset=0&q='+encodeURIComponent(title))).length,n=>n===1,'the save finished');assert.equal(save.sent,1);
});

test('search words and a storage label end with the visit that typed them',async t=>{
 const it=await phone(t),{page}=it,words=`History record ${run} 07`;
 await page.goto(`${base}/?screen=items&storage=${seed.box.id}`);await page.getByText(`${seed.room.name} / ${seed.box.name}`,{exact:true}).filter({visible:true}).first().waitFor();
 await openRecords(it);await page.getByLabel('Find a copy').fill(words);await it.button('Search').tap();await it.at(recordsList+'&searched=1');await rows(it).first().waitFor();
 const state=()=>page.evaluate(()=>JSON.stringify(history.state)),stored=()=>page.evaluate(()=>sessionStorage.getItem('relicrat.words'));
 assert.doesNotMatch(await state(),/History record/);assert.match(await stored(),/History record/);
 await rows(it).first().tap();await it.at(/item=/);await page.locator('#record-title').waitFor();await page.waitForLoadState('networkidle');
 await moreTab(it.page).tap();await it.button('Sign out').tap();await page.waitForURL(url=>url.pathname==='/login');assert.equal(await stored(),null);
 await page.getByLabel('Owner password').fill(password);await it.button('Sign in').tap();await it.heading('Your collections').waitFor();
 // The item opened last is above it.
 for(let i=0;i<3&&!it.address().includes('collection=record');i++){await it.back();await settled(page);}
 await it.at(/collection=record/);await page.getByText('Search words are not kept in the address.',{exact:false}).waitFor();
 assert.equal(await page.getByLabel('Find a copy').inputValue(),'');assert.doesNotMatch(await state()+await stored()+await page.locator('body').innerText(),new RegExp(words));
 // The oldest entry named a storage place. Its label is read again, not remembered.
 for(let i=0;i<4;i++){await it.back();await settled(page);assert.doesNotMatch(await state(),/History/);if(it.address().includes('storage='))break;}
 assert.match(it.address(),/storage=/);await page.getByText(`${seed.room.name} / ${seed.box.name}`,{exact:true}).filter({visible:true}).first().waitFor();
 // A session that ends by itself removes them too.
 await openRecords(it);await page.getByLabel('Find a copy').fill(words);await it.button('Search').tap();await it.at(recordsList+'&searched=1');assert.match(await stored(),/History record/);
 await it.context.clearCookies();await rows(it).first().tap();await page.waitForURL(url=>url.pathname==='/login');assert.equal(await stored(),null);
});

test('an expired session stops showing kept screens, and a failed check signs nobody out',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);await rows(it).nth(5).tap();await it.at(/item=/);const item=it.address();await page.locator('#record-title').waitFor();
 let checks=0;await page.route(url=>url.pathname==='/api/v1/collection-settings',route=>{checks++;return route.continue();});
 // Quick presses share one check.
 await moreTab(it.page).tap();await it.button('Appearance').tap();await it.at('/?screen=appearance');await page.waitForTimeout(400);checks=0;
 await page.evaluate(async()=>{for(const by of [-1,1,-1,1,-1]){history.go(by);await new Promise(r=>setTimeout(r,60));}});await it.at(item);await page.waitForTimeout(400);assert.equal(checks,1);
 // The network or the service failing says nothing about the session.
 for(const fail of [route=>route.abort('failed'),route=>route.fulfill({status:503,json:{detail:'Synthetic outage'}})]){
  await page.unrouteAll();let asked=0;await page.route(url=>url.pathname==='/api/v1/collection-settings',route=>{asked++;return fail(route);});
  await it.forward();await it.at('/?screen=appearance');await it.back();await it.at(item);await poll(()=>asked,n=>n>0,'the check ran');await settled(page);
  assert.equal(it.address(),item);assert.equal(await page.locator('#record-title').isVisible(),true);
 }
 await page.unrouteAll();await it.forward();await it.at('/?screen=appearance');await page.waitForTimeout(400);
 // The item is kept in memory, so only the check can tell that the session ended.
 let answer;const gate=new Promise(resolve=>{answer=resolve;});await page.route(url=>url.pathname==='/api/v1/collection-settings',async route=>{await gate;return route.continue();});
 await it.context.clearCookies();await it.back();await it.at(item);await page.waitForTimeout(300);assert.equal(await page.locator('#record-title').isVisible(),true,'the screen is not blanked while the check runs');
 answer();await page.waitForURL(url=>url.pathname==='/login');assert.deepEqual(it.asked,[]);
 for(let i=0;i<2;i++){await it.back().catch(()=>{/* The page may already be leaving for sign-in. */});await page.waitForTimeout(400);await page.waitForURL(url=>url.pathname==='/login');await page.getByLabel('Owner password').waitFor();assert.equal(await page.locator('#record-title').count(),0);}
});

test('unsaved work survives an expired session, and no other screen is shown until sign-in',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);await rows(it).nth(6).tap();await it.at(/item=/);const item=it.address();
 const form=await openEdit(it),box=form.getByRole('textbox').first();await box.fill('Only copy of this text');await it.button('Back').tap();
 await moreTab(it.page).tap();await it.button('Appearance').tap();await it.at('/?screen=appearance');await page.waitForTimeout(400);
 await it.context.clearCookies();it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===1,'the browser asks before sign-in');assert.equal(it.asked[0][0],'beforeunload');await it.at(item);
 await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).visibility),'visible');
 // Nothing else opens: the list behind it stays closed and sign-in is offered again.
 await it.back();await poll(()=>it.asked.length,n=>n===2,'asked again');await it.at(item);assert.equal(await rows(it).count(),0);
 await it.button('Continue editing').tap();assert.equal(await box.inputValue(),'Only copy of this text');
 await page.waitForTimeout(300);it.answer=true;await it.button('Back').tap();await it.back();await page.waitForURL(url=>url.pathname==='/login');
});

// A copy with an unsaved title, open or behind another screen, whose session has ended. The collector chose to stay.
// `check` decides how each later session check is answered.
async function stayedSignedOut(t,width,open=async()=>{}){
 const it=await phone(t,{viewport:{width,height:915}}),{page}=it;it.checks=0;it.running=0;it.most=0;it.check=route=>route.continue();
 await page.goto(base+recordsList+'&show=copies');await rows(it).nth(8).waitFor();await rows(it).nth(6).tap();await it.at(/item=/);
 it.box=(await openEdit(it)).getByRole('textbox').first();await it.box.fill('Only copy of this text');await it.button('Back').tap();
 // Appearance has been read, so only the ended session keeps it closed later.
 await openPanel(it,'Appearance');await it.button('Preview theme').waitFor();await page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await it.at(/item=/);
 await open(it);await page.waitForLoadState('networkidle');await settled(page);
 await page.route(url=>url.pathname==='/api/v1/collection-settings',async route=>{it.checks++;it.most=Math.max(it.most,++it.running);try{await it.check(route);}finally{it.running--;}});
 it.answer=false;await it.context.clearCookies();await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await poll(()=>it.asked.length,n=>n===1,'the browser asks before sign-in');assert.equal(it.asked[0][0],'beforeunload');await settled(page);it.asked.length=0;it.checks=0;return it;
}
const shownNow=it=>it.page.evaluate(()=>[location.search,document.querySelector('.collection-journey').innerText]);
for(const width of [412,1440])test(`after a 401 and Stay, Menu and Appearance keep the draft on screen until someone signs in, at ${width}px`,async t=>{
 const it=await stayedSignedOut(t,width),{page}=it,item=it.address();
 const appearance=async()=>{if(!await it.button('Appearance').isVisible())await moreTab(it.page).tap();await it.button('Appearance').tap();};
 const refused=async()=>{await settled(page);assert.equal(it.address(),item);assert.equal(await it.button('Preview theme').isVisible(),false);assert.equal(await page.locator('#record-title').isVisible(),true);};
 // Slow, then the network fails. Presses during the check share it, and one more check answers them.
 let answer;it.check=async route=>{await new Promise(resolve=>{answer=resolve;});return route.abort('failed');};
 await appearance();await poll(()=>it.checks,n=>n===1,'it checks again');await refused();for(let i=0;i<2;i++){await appearance();await refused();}
 assert.equal(it.checks,1);it.check=route=>route.abort('failed');answer();await poll(()=>it.checks,n=>n===2,'the presses are not lost');await page.waitForTimeout(500);await refused();
 assert.deepEqual([it.checks,it.most,it.asked.length],[2,1,0],'a failure signs nobody out and is not repeated');
 // The draft can still be opened, edited and closed on this screen.
 await it.button('Continue editing').tap();await page.waitForFunction(()=>!!document.activeElement?.closest('.copy-details-form form'));assert.equal(await it.box.inputValue(),'Only copy of this text');await it.box.fill('Edited after the session ended');
 // The form's own suggestions are refused too. That question is dismissed like the first.
 await page.waitForTimeout(500);it.asked.length=0;it.answer=true;await it.back();await it.at(item);assert.equal(await it.box.isVisible(),false);assert.match(it.asked[0][1],/If you leave, they are kept/);it.answer=false;it.asked.length=0;
 await moreTab(it.page).tap();await it.back();await settled(page);assert.equal(await it.button('Appearance').isVisible(),false);
 // Still signed out: sign-in is offered again, once.
 it.check=route=>route.continue();await appearance();await poll(()=>it.asked.length,n=>n===1,'sign-in is offered again');await refused();assert.deepEqual(it.asked.map(([type])=>type),['beforeunload']);
 // Signed in again in another tab.
 await client(it.context);await appearance();await poll(()=>it.running,n=>n===0,'the check is answered');await page.waitForTimeout(500);await refused();
 await appearance();await it.at('/?screen=appearance');await it.button('Preview theme').waitFor();assert.equal(it.asked.length,1);
 await it.back();await it.at(item);await it.button('Continue editing').tap();assert.equal(await it.box.inputValue(),'Edited after the session ended');
});

test('after a 401 and Stay, no control on a list, a location or a settings screen shows anything else',async t=>{
 // Each control is used on its own, and everything on screen must stay as it was.
 const tries={
  list:{open:async it=>{await it.page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await it.at(/screen=items|^\/$/);},controls:{
   'the same copy':it=>rows(it).nth(6),'another copy':it=>rows(it).nth(2),'another collection':it=>it.page.locator('.collection-sidebar [data-collection="comic"]'),'All items':it=>it.page.locator('.collection-sidebar [data-collection=""]'),
   'Browse locations':it=>it.button('Browse locations'),'Add an item':it=>addControl(it.page),Appearance:async it=>{await moreTab(it.page).tap();return it.button('Appearance');},'Manage collections':async it=>{await moreTab(it.page).tap();return it.button('Manage collections');},
   Home:it=>mainTab(it.page,'Home'),Items:it=>mainTab(it.page,'Items'),Add:it=>mainTab(it.page,'Add'),Places:it=>mainTab(it.page,'Places'),
   'Select copies to move':it=>it.button('Select copies to move'),Next:it=>it.button('Next'),Search:it=>it.button('Search'),
   'Browse view':it=>it.page.getByLabel('Browse view').selectOption('groups'),'Sort copies':it=>it.page.getByLabel('Sort copies').selectOption('title')}},
  results:{open:async it=>{await it.page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await rows(it).nth(6).waitFor();await it.page.getByLabel('Find a copy').fill('History record '+run);await it.button('Search').tap();await it.at(/searched=1/);await rows(it).nth(6).waitFor();},controls:{
   'an empty search':it=>it.button('Search'),'Clear search':it=>it.button('Clear search')}},
  groups:{open:async it=>{await it.page.locator('.collection-sidebar [data-collection="record"]').tap();await it.page.getByLabel('Browse view').selectOption('groups');await it.page.getByRole('button',{name:/Paper Tides/}).first().waitFor();},controls:{
   'a group':it=>it.page.getByRole('button',{name:/Paper Tides/}).first()}},
  location:{open:async it=>{await it.button('Browse locations').tap();await it.at('/?screen=locations');await it.button(seed.room.name).tap();await it.at('/?location='+seed.room.id);await it.button(seed.box.name).waitFor();},controls:{
   'a location inside':it=>it.button(seed.box.name),'All locations':it=>it.button('Back'),'Check contents':it=>it.button('Check contents'),'Add an item here':it=>it.button('Add an item to '+seed.room.name)}},
  locations:{open:async it=>{await it.button('Browse locations').tap();await it.at('/?screen=locations');await it.button(seed.room.name).waitFor();},controls:{
   'a location':it=>it.button(seed.room.name),Unassigned:it=>it.page.getByRole('button',{name:/^Unassigned/}).first()}},
  settings:{open:async it=>{await moreTab(it.page).tap();await it.button('Manage collections').tap();await it.at('/?screen=manage');await it.button('Start new collection').waitFor();},controls:{
   'Start new collection':it=>it.button('Start new collection'),'Entry preferences':it=>it.button('Entry preferences').first(),'New-item defaults':it=>it.button('New-item defaults and supported types'),
   'Browse collection':it=>it.button('Browse collection').first(),'a collection':it=>it.page.locator('.management-navigation [data-collection="comic"]'),Appearance:async it=>{await moreTab(it.page).tap();return it.button('Appearance');},'Back':it=>it.button('Back')}},
 };
 for(const [screen,{open,controls}] of Object.entries(tries)){
  const it=await stayedSignedOut(t,1440,open),{page}=it;it.check=route=>route.abort('failed');
  if(screen==='list')await page.getByLabel('Find a copy').fill('Lantern');
  const before=await shownNow(it);
  if(screen==='results')await page.getByLabel('Find a copy').fill('');
  for(const [name,control] of Object.entries(controls)){
   it.checks=0;const target=await control(it);if(target?.tap)await target.tap();await poll(()=>it.checks,n=>n===1,`${name} on ${screen} checks the session`);await page.waitForTimeout(100);
   assert.deepEqual(await shownNow(it),before,`${name} on ${screen}`);
  }
  assert.deepEqual(it.asked,[],screen);await it.context.close();
 }
});

for(const width of [412,1440])for(const state of ['unclear','running'])test(`after a 401 and Stay, RelicRat returns to the ${state} Add an item save and to nothing else at ${width}px`,async t=>{
 const it=await phone(t,{viewport:{width,height:915}}),{page}=it;await page.goto(base+recordsList+'&show=copies');await rows(it).nth(8).waitFor();
 // A record and Appearance have been read before, so only the ended session keeps them closed later.
 await rows(it).nth(3).tap();await it.at(/item=/);const record=await page.locator('#record-title').innerText();await page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await rows(it).nth(8).waitFor();
 await openPanel(it,'Appearance');await it.button('Preview theme').waitFor();await page.getByRole('button',{name:'Back',exact:true}).filter({visible:true}).tap();await rows(it).nth(8).waitFor();
 await addControl(it.page).tap();await it.at(/screen=add/);const save=await holdSave(page,'/api/v1/inventory'),title='Rescued '+randomUUID();
 await page.locator('#find-title').fill(title);await page.locator('.item-intake button[type="submit"].primary').tap();await poll(()=>save.sent,n=>n===1,'the save was sent');
 const draft=page.locator('.item-intake');
 if(state==='unclear'){save.finish('lost');await draft.getByText('Saving needs confirmation.',{exact:false}).waitFor();await page.getByRole('button',{name:'Back',exact:true}).tap();await rows(it).nth(8).waitFor();}
 // Nothing covers its running save. On a phone it takes the whole screen, so there is no panel to press.
 else if(width>=760){await pressPanel(it,'Appearance');await settled(page);await it.at(/screen=add/);}
 const whole=state==='running'&&width<760;
 await page.waitForTimeout(500);const list=it.address();
 it.answer=false;await it.context.clearCookies();await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await poll(()=>it.asked.length,n=>n===1,'the browser asks before sign-in');await settled(page);
 const read=[];page.on('response',r=>{if(r.url().includes('/api/v1/')&&r.ok())read.push(r.url());});
 const appearance=async()=>{if(!await page.locator('#appearance-control').isVisible())await moreTab(it.page).tap();await page.locator('#appearance-control').tap();await page.waitForTimeout(400);};
 // The row is pressed by script, because it is covered once the draft is back.
 const openRecord=async()=>{await page.locator('.copy-row').nth(3).evaluate(row=>row.click());await page.waitForTimeout(400);};
 const closed=async address=>{assert.equal(it.address(),address);assert.equal(await page.locator('#record-title').isVisible(),false);if(address!=='/?screen=appearance')assert.equal(await it.button('Preview theme').isVisible(),false);};
 if(!whole){await appearance();await closed(list);}if(state==='unclear'){await openRecord();await closed(list);}
 // On a phone the link is on Home only, and Add does the same everywhere.
 if(!whole)await (width<760?mainTab(page,'Add'):page.getByRole('link',{name:'RelicRat',exact:true})).tap();await it.at(/screen=add/);const add=it.address();
 assert.equal(await draft.isVisible(),true);assert.equal(await page.locator('#find-title').inputValue(),title);
 if(state==='unclear')assert.equal(await draft.getByText('Saving needs confirmation.',{exact:false}).isVisible(),true);
 // Only the draft is on show: no copies, no record, and nothing was read for it.
 await page.waitForTimeout(500);assert.equal(await rows(it).count(),0);assert.ok(!(await page.locator('main').innerText()).includes(record));assert.doesNotMatch(await page.locator('main').innerText(),/History record/);
 await it.shot(`history-rescued-${state}-${width}`);
 if(width>=760){await appearance();await closed(add);}else assert.equal(await moreTab(page).isVisible(),false);
 await openRecord();await closed(add);await it.back();await settled(page);await closed(add);
 assert.equal(await page.locator('#find-title').inputValue(),title);assert.deepEqual(read,[]);assert.equal(save.sent,1);
 if(state==='running')save.finish('lost');
});

test('drafts inside Move, Add photo and More on a location count as unsaved',async t=>{
 const it=await phone(t),{page}=it,kept=/This copy has unsaved changes\. If you leave, they are kept/;
 await openRecords(it);await rows(it).nth(7).tap();await it.at(/item=/);const item=it.address();
 // An open section with nothing typed is not a draft and not a screen.
 await openMove(page);await it.back();await it.at(recordsList);assert.deepEqual(it.asked,[]);await it.forward();await it.at(item);
 await openMove(page);await page.getByText('Create a storage location',{exact:true}).tap();await page.locator('#location-name').fill('Typed shelf');
 it.answer=false;await it.back();await it.at(item);assert.equal(it.asked.length,1);assert.match(it.asked[0][1],kept);assert.equal(await page.locator('#location-name').inputValue(),'Typed shelf');
 it.answer=true;await it.back();await it.at(recordsList);await it.forward();await it.at(item);assert.equal(await page.locator('#location-name').inputValue(),'Typed shelf');await page.locator('#location-name').fill('');
 await openAddPhoto(page);await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('synthetic')});
 it.asked.length=0;it.answer=false;await it.back();await it.at(item);assert.equal(it.asked.length,1);assert.match(it.asked[0][1],kept);await page.getByText('synthetic.png',{exact:false}).first().waitFor();
 // Rename is a form of its own: Back closes it, and says its text is lost.
 it.answer=true;await page.goto(base+'/?location='+seed.box.id);await it.page.locator('#location-more').tap();await it.button('Rename or move location').tap();
 const form=page.getByRole('form',{name:'Edit location',exact:true}),address='/?location='+seed.box.id;await form.waitFor();await settled(page);await form.getByLabel('Location name').fill('Typed name');
 it.asked.length=0;it.answer=false;await it.back();await it.at(address);assert.equal(it.asked.length,1);assert.match(it.asked[0][1],/what you entered is lost/);assert.equal(await form.getByLabel('Location name').inputValue(),'Typed name');
 it.answer=true;await it.back();await form.waitFor({state:'detached'});await it.at(address);
});
