import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {skipSetup} from './journey-test-helpers.mjs';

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
  at:async(expected,message)=>{await poll(()=>it.address(),value=>typeof expected==='string'?value===expected:expected.test(value),message||`address ${expected}`);await settled(page);
   assert.ok(typeof expected==='string'?it.address()===expected:expected.test(it.address()),`the address stayed at ${expected}, not ${it.address()}`);},
  shot:async name=>{if(!shots)return;await mkdir(shots,{recursive:true});await page.screenshot({path:`${shots}/${name}.png`});},
 };
 page.on('dialog',async dialog=>{it.asked.push([dialog.type(),dialog.message()]);if(dialog.type()==='alert'||it.answer)await dialog.accept();else await dialog.dismiss();});
 return it;
}
async function poll(read,done,message){
 const end=Date.now()+10000;let value;
 for(;;){value=await read();if(done(value))return value;if(Date.now()>end)assert.fail(`${message}; last value: ${JSON.stringify(value)}`);await new Promise(r=>setTimeout(r,40));}
}
// Longer than the module waits before it corrects the browser's position.
const settled=page=>page.waitForTimeout(250);
const recordsList='/?screen=items&collection=record';
async function openRecords(it){await it.page.goto(base);await it.heading('Your collections').waitFor();await it.button('Albums').tap();await it.page.locator('.copy-row').first().waitFor();await it.at(recordsList);}
const rows=it=>it.page.locator('.copy-row:visible');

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
  await it.button('Back to collection').tap();await it.at(recordsList);
  assert.equal(await it.length(),length,'opening and closing items adds nothing');
 }
 await it.back();await it.at('/');assert.equal(await page.locator('.copy-inspector').isVisible(),false,'Back does not reopen the item');
 await it.heading('Your collections').waitFor();
 // The same through locations: up two levels on screen, then one Back is the phone home.
 await it.button('Browse locations').tap();await it.at('/?screen=locations');
 await it.button(seed.room.name).tap();await it.at('/?location='+seed.room.id);
 await it.button(seed.box.name).tap();await it.at('/?location='+seed.box.id);
 await it.button('Check contents').tap();await it.at('/?screen=check&location='+seed.box.id);
 await it.button('Close contents check').tap();await it.at('/?location='+seed.box.id);
 await it.button('Back to '+seed.room.name).tap();await it.heading(seed.room.name).waitFor();await it.at('/?location='+seed.room.id);
 await it.button('All locations').tap();await it.heading('Locations').waitFor();await it.at('/?screen=locations');
 await it.back();await it.at('/');
 // Settings and import.
 for(const [name,address,close] of [['Appearance','/?screen=appearance','Back to collection'],['Manage collections','/?screen=manage','Back to inventory']]){
  await it.button('Menu').tap();await it.button(name).tap();await it.at(address);await it.button(close).tap();await it.at('/');
  await it.button('Menu').tap();await it.button(name).tap();await it.at(address);await it.back();await it.at('/');await it.heading('Your collections').waitFor();
 }
 await it.button('Menu').tap();await it.button('Manage collections').tap();await it.button('Start new collection').tap();await it.at('/?screen=manage&part=new');
 await it.back();await it.at('/?screen=manage');await it.heading('Manage collections').waitFor();await it.button('Back to inventory').tap();await it.at('/');
 assert.deepEqual(it.asked,[]);
});

test('Back closes what is open first: menu, filters, scanner, edit form and move review',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await it.button('Menu').tap();await it.button('Appearance').waitFor();await settled(page);await it.back();await it.button('Appearance').waitFor({state:'hidden'});await it.at(recordsList);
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
 await it.button('Add an item').tap();await it.at(/screen=add/);const add=it.address();
 await page.getByText('Scan or type a barcode (optional)',{exact:true}).tap();await it.button('Scan barcode').tap();const scanner=it.button('Close scanner');await scanner.waitFor();await settled(page);
 await it.back();await scanner.waitFor({state:'hidden'});await it.at(add);await it.back();await it.at(recordsList);assert.equal(it.asked.length,2);
});

test('an unfinished item asks once; Stay keeps everything, and leaving keeps the draft',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await it.button('Add an item').tap();await it.at(/screen=add/);const add=it.address(),title=page.locator('#find-title');
 await title.fill('Private draft words');
 it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===1,'one question');await it.at(add);
 assert.equal(await title.inputValue(),'Private draft words');assert.match(it.asked[0][1],/kept until you close or reload RelicRat/);
 // Two quick presses are one action.
 it.answer=true;await title.press('End');await it.back(2);await it.at('/');await it.heading('Your collections').waitFor();assert.equal(it.asked.length,2,'the way out asked once');
 await it.forward();await it.at(recordsList);await it.forward();await it.at(add);assert.equal(await title.inputValue(),'Private draft words','the draft is still there');
 assert.ok(!page.url().includes('Private'));
 // The on-screen control keeps asking nothing.
 await it.button('Back to Albums').tap();await it.at(recordsList);assert.equal(it.asked.length,2);
 // A changed copy: one question closes its form, and the next Back does not repeat it.
 await rows(it).first().tap();await it.at(/item=/);const item=it.address();await it.button('Edit details').tap();
 const form=page.getByRole('form',{name:'Edit copy details',exact:true});await form.getByRole('textbox').first().fill('Changed only here');
 it.answer=false;await it.back();await poll(()=>it.asked.length,n=>n===3,'one question for the form');await it.at(item);assert.equal(await form.getByRole('textbox').first().inputValue(),'Changed only here');
 it.answer=true;await it.back();await form.waitFor({state:'hidden'});await it.at(item);assert.equal(it.asked.length,4);
 await it.back();await it.at(recordsList);assert.equal(it.asked.length,4,'the same draft is not asked about twice');
 await rows(it).first().tap();await it.at(item);await it.button('Continue editing').tap();assert.equal(await form.getByRole('textbox').first().inputValue(),'Changed only here');
});

test('Back during a save and after an unclear save stays put, and nothing is sent again',async t=>{
 const it=await phone(t),{page}=it;await openRecords(it);
 await it.button('Add an item').tap();await it.at(/screen=add/);const add=it.address(),length=await it.length();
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
 const address=it.address(),id=address.slice('/?item='.length);
 await it.button('Edit details').tap();const form=page.getByRole('form',{name:'Edit copy details',exact:true}),title=form.getByRole('textbox').first();
 await title.fill(`Saved while leaving ${run}`);
 let sent=0,finish;const held=new Promise(resolve=>{finish=resolve;});
 await page.route(`**/api/v1/inventory/${id}/**`,async route=>{if(route.request().method()==='GET')return route.continue();sent++;await held;return route.continue();});
 await form.locator('button[type="submit"]').tap();await poll(()=>sent,n=>n===1,'the save was sent');
 // Presses that overlap must not cut off the save itself.
 await it.back();await it.at(address);await it.back(2);await it.at(address);await it.back(2);await it.at(address);assert.equal(await title.isVisible(),true,'the form stays while it saves');assert.deepEqual(it.asked.filter(([type])=>type!=='alert'),[]);
 const before=it.asked.length;finish();await page.locator('#record-title').filter({hasText:`Saved while leaving ${run}`}).waitFor();await it.at(address);
 assert.equal(sent,1);await it.back();await it.at(recordsList);assert.equal(it.asked.length,before);
});

test('a reload or an address opened directly shows that screen, and its on-screen Back leads home',async t=>{
 const it=await phone(t),{page}=it,item=seed.records[3];
 for(const [address,heading,leave,after] of [
  ['/','Your collections'],
  [recordsList,'Albums','Back to collections','/'],
  ['/?screen=items','Your collection','Back to collections','/'],
  ['/?screen=locations','Locations','Back to collections','/'],
  ['/?screen=unassigned','Unassigned copies','All locations','/?screen=locations'],
  ['/?location='+seed.box.id,seed.box.name,'Back to '+seed.room.name,'/?location='+seed.room.id],
  ['/?screen=check&location='+seed.box.id,seed.box.name,'Close contents check','/?location='+seed.box.id],
  ['/?screen=add&collection=record','Add to Albums',/^Back to /,'/'],
  ['/?screen=import','Import a collection'],
  ['/?screen=manage','Manage collections','Back to inventory','/'],
  ['/?screen=manage&part=new','New collection','Back to collections','/?screen=manage'],
  ['/?item='+item.id,item.title,'Back to collections','/'],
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
 await page.goto(base);await it.button('Albums').tap();await it.at(recordsList);await rows(it).first().waitFor();
 const title=await rows(it).first().locator('strong').first().innerText();
 await it.button('Menu').tap();await it.button('Sign out').tap();await page.waitForURL(url=>url.pathname==='/login');
 for(let i=0;i<3;i++){
  await it.back();await page.waitForTimeout(400);await page.waitForURL(url=>url.pathname==='/login');
  assert.equal(await page.getByText(title,{exact:true}).filter({visible:true}).count(),0);await page.getByLabel('Owner password').waitFor();
 }
 for(const query of ['next=https://example.com','screen=//example.com',`item=${item.id}&return=https://example.com`]){
  await page.goto(base+'/login?'+query);await signIn();await page.waitForURL(url=>url.pathname==='/');assert.equal(new URL(page.url()).origin,base);assert.ok(!page.url().includes('example'));
  // An item that finishes loading takes focus, which closes Menu.
  await page.waitForLoadState('networkidle');
  await page.getByRole('button',{name:'Menu',exact:true}).tap();await it.button('Sign out').tap();await page.waitForURL(url=>url.pathname==='/login');
 }
});

test('a printed label address still opens its location, and the label page returns to it',async t=>{
 const it=await phone(t),{page}=it,address='/?location='+seed.box.id;
 await page.goto(base+address);await it.heading(seed.box.name).waitFor();const length=await it.length();
 await page.getByRole('link',{name:'Print QR label',exact:true}).tap();await page.waitForURL('**/location-label/'+seed.box.id);await it.heading(seed.box.name).waitFor();
 await page.getByRole('link',{name:'Back to location',exact:true}).tap();await it.button('Check contents').waitFor();await it.at(address);assert.equal(await it.length(),length+1,'the label page is not left behind twice');
 // Opened on its own, the label still leads to its location.
 await page.goto(base+'/location-label/'+seed.box.id);await page.getByRole('link',{name:'Back to location',exact:true}).tap();await it.button('Check contents').waitFor();await it.at(address);
});
