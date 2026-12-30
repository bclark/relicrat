// The bars around every screen: what they show, where they lead, what holds them, and that they cover nothing.
import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chooseLocation,mainTab,moreTab,screenBack} from './journey-test-helpers.mjs';
import {base,client,enlarge,launch,password,seed} from './frame-fixture.mjs';
let browser,things;
before(async()=>{browser=await launch();things=await seed(browser);});
after(()=>browser?.close());
const phoneSize={width:412,height:915};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const itemQuestion='Your unfinished item in Add an item is not saved. Choose OK to leave this page and lose it, along with any other unsaved changes. Choose Cancel to stay and keep it.';
async function start(t,viewport=phoneSize,options={}){
 const context=await browser.newContext({viewport,...options});t.after(()=>context.close());
 const tools=await client(context),page=await context.newPage(),errors=[],dialogs=[],control={accept:false};page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
 page.on('dialog',async dialog=>{dialogs.push(dialog.type()==='beforeunload'?'beforeunload':dialog.message());await(control.accept?dialog.accept():dialog.dismiss());});
 const go=async address=>{await page.goto(base+address);await page.waitForLoadState('networkidle');};
 return {context,page,dialogs,control,go,...tools};
}
const at=(page,address)=>page.waitForFunction(wanted=>location.pathname+location.search===wanted,address);
const bar=page=>page.getByRole('navigation',{name:'Main',exact:true});
// What a sighted collector and a screen reader are each told about where they are.
const marks=page=>bar(page).locator('.tab').evaluateAll(tabs=>tabs.filter(tab=>tab.checkVisibility()).map(tab=>{
 const icon=getComputedStyle(tab.querySelector('.icon')).backgroundColor,own=getComputedStyle(tab).backgroundColor,clear='rgba(0, 0, 0, 0)';
 return {name:tab.innerText.trim(),icon:!!tab.querySelector('svg[aria-hidden=true]'),said:tab.getAttribute('aria-current'),shown:icon!==clear||own!==clear};
}));
// Answers one kind of save later, or never.
async function hold(page,path){
 let finish;const answer=new Promise(resolve=>{finish=resolve;}),save={sent:0,finish};
 await page.route(url=>url.pathname.endsWith(path),async route=>{if(route.request().method()!=='POST')return route.continue();save.sent++;return await answer==='lost'?route.abort('failed'):route.continue().catch(()=>{});});
 save.waiting=async()=>{for(let i=0;i<100&&!save.sent;i++)await page.waitForTimeout(50);assert.equal(save.sent,1);};
 return save;
}

test('each screen has its bars, its title and one marked destination',async t=>{
 const custom={shelf:'/?location='+things.shelf.id,item:'/?item='+things.copies[0].id};
 for(const [viewport,phone] of [[phoneSize,true],[{width:1440,height:900},false],[{width:768,height:900},false],[{width:761,height:900},false],[{width:760,height:900},true]]){
  const {page,go}=await start(t,viewport);
  // Address, title, marked destination, whether it is that destination itself, a full-screen task, Back.
  for(const [address,title,tab,exact,task,back] of [
   ['/',null,'Home',true,false,false],['/?screen=items','Items','Items',true,false,true],['/?screen=items&collection=comic','Items','Items',true,false,true],[custom.item,'Item','Items',false,false,true],
   ['/?screen=locations','Places','Places',true,false,true],[custom.shelf,'Places','Places',true,false,true],['/?screen=unassigned','Places','Places',true,false,true],
   ['/?screen=add','Add an item','Add',true,true,true],['/?screen=check&location='+things.box.id,'Contents check','Places',false,true,true],['/?screen=move&show=copies','Move items','Items',false,true,true],
   ['/?screen=appearance','Appearance','More',true,false,true],['/?screen=manage','Manage collections','More',true,false,true],['/?screen=import','Import','More',true,false,true],
  ]){
   const where=`${address} at ${viewport.width}px`;await go(address);
   await page.waitForFunction(({title,tab})=>(title===null||document.querySelector('.frame-title').textContent===title)&&document.querySelector('.tab[aria-current]')?.innerText.trim()!==undefined&&document.querySelector('.tab[aria-current]').textContent===tab,{title,tab}).catch(()=>{});
   const lettering=page.getByRole('img',{name:'RelicRat',exact:true});
   assert.equal(await lettering.isVisible(),!phone||title===null,where);assert.equal(await page.locator('.frame-title').isVisible(),phone&&title!==null,where);
   if(title!==null)assert.equal(await page.locator('.frame-title').textContent(),title,where);
   if(phone||title!==null&&!['Items','Places'].includes(title))assert.equal(await screenBack(page).count(),back?1:0,where);
   assert.ok((await page.locator('.app-frame').boundingBox()).height<=66,'one row: '+where);
   assert.equal(await bar(page).isVisible(),!(phone&&task),where);
   if(!(phone&&task)){
    const seen=await marks(page);assert.deepEqual(seen.map(mark=>mark.name),['Home','Items','Add','Places','More'],where);assert.ok(seen.every(mark=>mark.icon),where);
    assert.deepEqual(seen.filter(mark=>mark.said),[{name:tab,icon:true,said:exact?'page':'true',shown:true}],where);assert.ok(seen.every(mark=>mark.shown===!!mark.said),where);
    const [top,bottom]=await page.evaluate(()=>['.app-frame','.tab-bar'].map(name=>document.querySelector(name).getBoundingClientRect())).then(boxes=>boxes);
    assert.equal(top.top,0,where);if(phone)assert.equal(Math.round(bottom.bottom),viewport.height,where);
   }
   // Both stay put when the page scrolls.
   await page.evaluate(()=>window.scrollTo(0,400));await page.waitForTimeout(30);
   assert.equal(await page.locator('.app-frame').evaluate(node=>node.getBoundingClientRect().top),0,where);
   if(phone&&!task)assert.equal(await page.locator('.tab-bar').evaluate(node=>Math.round(node.getBoundingClientRect().bottom)),viewport.height,where);
  }
 }
});

test('the five destinations open their screens, and Back returns through them',async t=>{
 const {page,go,dialogs}=await start(t);await go('/?item='+things.copies[0].id);
 for(const [name,address,heading] of [['Places','/?screen=locations','Locations'],['Items','/?screen=items','Your collection'],['Home','/','Your collections'],['Add','/?screen=add','Add an item']]){
  await mainTab(page,name).click();await at(page,address);await page.getByRole('heading',{name:heading,exact:true}).waitFor();assert.equal(await page.evaluate(()=>scrollY),0);
 }
 for(const address of ['/','/?screen=items','/?screen=locations','/?item='+things.copies[0].id]){await page.goBack();await at(page,address);}
 assert.deepEqual(dialogs,[]);
});

for(const viewport of [phoneSize,{width:1440,height:900}])test(`More holds what Menu held and closes in every usual way at ${viewport.width}px`,async t=>{
 // A wide window's list of everything is its opening screen.
 const {page,go}=await start(t,viewport),list=viewport.width<760?'/?screen=items':'/';await go('/?screen=items');
 const more=moreTab(page),menu=page.locator('#account-actions');assert.equal(await more.getAttribute('aria-expanded'),'false');assert.equal(await menu.isVisible(),false);
 await more.click();assert.equal(await more.getAttribute('aria-expanded'),'true');assert.deepEqual(await menu.getByRole('button').allInnerTexts(),['Appearance','Manage collections','Collection tools and imports','Sign out']);
 // Nothing covers the menu, and it fits in the window.
 for(const item of await menu.getByRole('button').all())assert.ok(await item.evaluate(node=>{const box=node.getBoundingClientRect(),top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return box.top>=0&&box.bottom<=innerHeight&&node.contains(top);}));
 await page.keyboard.press('Escape');assert.equal(await menu.isVisible(),false);assert.equal(await more.evaluate(node=>node===document.activeElement),true);
 await more.click();await page.locator('#collection-title').click();assert.equal(await menu.isVisible(),false);
 await more.click();await page.waitForTimeout(400);await page.goBack();await menu.waitFor({state:'hidden'});await at(page,list);
 for(const [name,address] of [['Appearance','/?screen=appearance'],['Manage collections','/?screen=manage']]){await more.click();await button(page,name).click();await at(page,address);await screenBack(page).click();await at(page,list);}
 await more.click();await button(page,'Collection tools and imports').click();await button(page,'Import CSV').click();await at(page,'/?screen=import');await screenBack(page).click();await at(page,list);
 await more.click();await button(page,'Sign out').click();await page.waitForURL('**/login');
});

test('a location keeps its own menu in the top bar on a phone',async t=>{
 const {page,go}=await start(t);await go('/?location='+things.box.id);
 const more=page.locator('.frame-menu #location-more'),menu=page.locator('.frame-menu .location-more');
 assert.equal(await more.getAttribute('aria-label'),'More for '+things.box.name);await more.click();await menu.waitFor();await page.waitForTimeout(400);
 await page.goBack();await menu.waitFor({state:'hidden'});await at(page,'/?location='+things.box.id);
 await more.click();await button(page,'Rename or move location').click();await page.getByRole('form',{name:'Edit location',exact:true}).waitFor();
});

test('a destination asks once about work it would lose, and not about work it keeps',async t=>{
 const {page,go,dialogs,control}=await start(t),address='/?location='+things.box.id,name=page.getByRole('form',{name:'Edit location',exact:true}).getByLabel('Location name');
 // An unfinished rename belongs to this list, so another list replaces it.
 await go(address);await page.locator('#location-more').click();await button(page,'Rename or move location').click();await name.fill('Synthetic half-typed name');
 for(const tab of ['Home','Items','Places']){await mainTab(page,tab).click();await page.waitForTimeout(200);assert.equal(dialogs.splice(0).length,1,tab);await at(page,address);assert.equal(await name.inputValue(),'Synthetic half-typed name');}
 control.accept=true;await mainTab(page,'Items').click();await at(page,'/?screen=items');assert.equal(dialogs.splice(0).length,1);control.accept=false;
 // An item's edits are kept behind every destination.
 const item='/?item='+things.copies[4].id;await go(item);await button(page,'Edit details').click();await page.locator('#copy-title').fill('Synthetic kept edit');
 for(const [tab,to] of [['Home','/'],['Items','/?screen=items'],['Places','/?screen=locations'],['Add','/?screen=add']]){await mainTab(page,tab).click();await at(page,to);await page.goBack();await at(page,item);assert.equal(await page.locator('#copy-title').inputValue(),'Synthetic kept edit',tab);}
 assert.deepEqual(dialogs,[]);
 // Leaving RelicRat from Home still asks, once.
 await mainTab(page,'Home').click();await at(page,'/');await page.getByRole('link',{name:'RelicRat',exact:true}).click();await page.waitForTimeout(200);assert.deepEqual(dialogs.splice(0),['Discard the unsaved changes to this copy and open another item?']);
});

test('an unfinished item is kept behind the bars and asked about once from Home',async t=>{
 const {page,go,dialogs,control}=await start(t);await go('/');await mainTab(page,'Add').click();await page.locator('#find-title').fill('Synthetic unfinished');
 await screenBack(page).click();await at(page,'/');await mainTab(page,'Places').click();await at(page,'/?screen=locations');await mainTab(page,'Home').click();await at(page,'/');assert.deepEqual(dialogs,[]);
 await page.evaluate(()=>{window.samePage=true;});await page.getByRole('link',{name:'RelicRat',exact:true}).click();await page.waitForTimeout(200);assert.deepEqual(dialogs.splice(0),[itemQuestion]);
 await mainTab(page,'Add').click();assert.equal(await page.locator('#find-title').inputValue(),'Synthetic unfinished');assert.equal(await page.evaluate(()=>window.samePage),true);
 await screenBack(page).click();control.accept=true;await page.getByRole('link',{name:'RelicRat',exact:true}).click();await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');assert.deepEqual(dialogs,[itemQuestion]);
});

test('no destination leaves a running save, and an unclear one is explained',async t=>{
 const {page,go,dialogs}=await start(t),item='/?item='+things.copies[5].id;await go(item);
 const save=await hold(page,'/notes');await page.getByRole('button',{name:/^(Add a note|Edit notes)$/}).click();await page.locator('#copy-note').fill('Synthetic held note');await page.locator('.copy-notes-form button[type="submit"]').click();await save.waiting();
 for(const tab of ['Home','Items','Add','Places'])assert.equal(await mainTab(page,tab).isDisabled(),true,tab);
 assert.equal(await screenBack(page).isDisabled(),true);
 save.finish('lost');await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();
 for(const tab of ['Home','Items','Add','Places']){await mainTab(page,tab).click();await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),['A save needs review. Reload this copy and inspect the saved record before opening another item.'],tab);await at(page,item);}
 assert.equal(await page.locator('#copy-note').inputValue(),'Synthetic held note');assert.equal(save.sent,1);
});

// Everything inside More is a destination too. A refused one closes the menu, says why, and leaves the save as it was.
const moreNames=['Appearance','Manage collections','Collection tools and imports'],stillRunning='A save is still running. Stay on this screen until it finishes.',needsReview='A save needs review. Reload this copy and inspect the saved record before opening another item.';
for(const viewport of [phoneSize,{width:1440,height:900}])test(`nothing inside More leaves a running or unclear copy save at ${viewport.width}px`,async t=>{
 const {page,go,dialogs}=await start(t,viewport),item='/?item='+things.copies[9].id,tools=page.locator('.collection-tools');await go(item);
 const refused=async(names,words)=>{for(const name of names){
  if(name==='Import CSV')await button(page,name).click();else{await moreTab(page).click();const choice=button(page,name);if(await choice.isDisabled()){assert.equal(name,'Manage collections');assert.equal(words,stillRunning);await moreTab(page).click();continue;}await choice.click();}
  await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),[words],name);await at(page,item);assert.equal(await page.locator('#copy-note').isVisible(),true,name);assert.equal(await page.locator('#copy-note').inputValue(),'Synthetic held note',name);
 }};
 // On a wide window the tools stay open on the page itself.
 const wide=viewport.width>760;if(wide)await tools.locator('summary').click();const names=wide?[...moreNames,'Import CSV']:moreNames;
 const save=await hold(page,'/notes');await page.getByRole('button',{name:/^(Add a note|Edit notes)$/}).click();await page.locator('#copy-note').fill('Synthetic held note');await page.locator('.copy-notes-form button[type="submit"]').click();await save.waiting();
 await refused(names,stillRunning);
 save.finish('lost');await page.getByRole('region',{name:'Save recovery',exact:true}).waitFor();
 await refused(names,needsReview);assert.equal(save.sent,1);
});
test('nothing inside More covers a running or unclear Add an item save, and Add still returns to it',async t=>{
 const {page,go,dialogs}=await start(t,{width:1440,height:900});await go('/?screen=add');const title=page.locator('#find-title');await page.locator('.collection-tools > summary').click();
 const save=await hold(page,'/inventory');await page.locator('#intake-destination').selectOption('other');await title.fill('Synthetic held item');await button(page,'Save item').click();await save.waiting();
 const stays=async()=>{for(const name of [...moreNames,'Import CSV']){
  if(name==='Import CSV')await button(page,name).click();else{await moreTab(page).click();const choice=button(page,name);if(await choice.isDisabled()){await moreTab(page).click();continue;}await choice.click();}
  await page.waitForTimeout(150);await at(page,'/?screen=add');assert.equal(await title.isVisible(),true,name);assert.equal(await title.inputValue(),'Synthetic held item');
 }};
 await stays();save.finish('lost');const alert=page.locator('.item-intake').getByRole('alert').filter({hasText:'Saving needs confirmation'});await alert.waitFor();await stays();
 // Back may still leave it, and then every destination opens, because Add leads back to it.
 await screenBack(page).click();await at(page,'/');await moreTab(page).click();await button(page,'Appearance').click();await at(page,'/?screen=appearance');
 await mainTab(page,'Add').click();await alert.waitFor();assert.equal(await title.inputValue(),'Synthetic held item');assert.deepEqual(dialogs,[]);assert.equal(save.sent,1);
});
for(const viewport of [phoneSize,{width:1440,height:900}])test(`everything inside More keeps an ordinary draft without a question at ${viewport.width}px`,async t=>{
 const {page,go,dialogs}=await start(t,viewport),item='/?item='+things.copies[10].id,title=page.locator('#copy-title');await go(item);await button(page,'Edit details').click();await title.fill('Synthetic kept draft');
 for(const [name,address] of [['Appearance','/?screen=appearance'],['Manage collections','/?screen=manage']]){await moreTab(page).click();await button(page,name).click();await at(page,address);await screenBack(page).click();await at(page,item);assert.equal(await title.inputValue(),'Synthetic kept draft',name);}
 await moreTab(page).click();await button(page,'Collection tools and imports').click();await button(page,'Import CSV').click();await at(page,'/?screen=import');await screenBack(page).click();await at(page,item);
 assert.equal(await title.inputValue(),'Synthetic kept draft');assert.deepEqual(dialogs,[]);
});

test('Add and the RelicRat link both return to an unclear item save, which is never sent again',async t=>{
 const {page,go,dialogs}=await start(t);await go('/');const save=await hold(page,'/inventory');await mainTab(page,'Add').click();await page.locator('#intake-destination').selectOption('other');await page.locator('#find-title').fill('Synthetic unclear');await button(page,'Save item').click();await save.waiting();
 // The phone shows only Back while it runs, and Back waits.
 assert.equal(await bar(page).isVisible(),false);assert.equal(await screenBack(page).isDisabled(),true);
 save.finish('lost');const alert=page.locator('.item-intake').getByRole('alert').filter({hasText:'Saving needs confirmation'});await alert.waitFor();
 for(const back of [()=>mainTab(page,'Add').click(),()=>page.getByRole('link',{name:'RelicRat',exact:true}).click()]){
  await screenBack(page).click();await at(page,'/');await mainTab(page,'Places').click();await at(page,'/?screen=locations');await mainTab(page,'Home').click();await at(page,'/');await back();
  await alert.waitFor();await at(page,'/?screen=add');assert.equal(await page.locator('#find-title').inputValue(),'Synthetic unclear');
 }
 assert.deepEqual(dialogs,[]);assert.equal(save.sent,1);
});

test('an ended session keeps the screen, whichever destination is pressed',async t=>{
 const {context,page,go,dialogs}=await start(t),item='/?item='+things.copies[6].id;await go(item);await button(page,'Edit details').click();await page.locator('#copy-title').fill('Synthetic only copy');
 await context.clearCookies();await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));for(let i=0;i<60&&!dialogs.length;i++)await page.waitForTimeout(50);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 for(const tab of ['Home','Items','Add','Places']){await mainTab(page,tab).click();await page.waitForTimeout(300);await at(page,item);assert.equal(await page.locator('#copy-title').isVisible(),true);assert.ok(dialogs.splice(0).every(kind=>kind==='beforeunload'));}
 // Back only closes the form over the same item, which keeps the draft.
 const kept=async name=>{await page.waitForTimeout(300);await at(page,item);assert.equal(await page.locator('#record-title').isVisible(),true,name);assert.equal(await page.locator('#copy-title').inputValue(),'Synthetic only copy',name);};
 for(const name of moreNames){await moreTab(page).click();await button(page,name).click();await kept(name);assert.ok(dialogs.splice(0).every(kind=>kind==='beforeunload'),name);}
 for(const press of ['closes the form','cannot leave the item']){await screenBack(page).click();await kept('Back '+press);assert.ok(dialogs.splice(0).every(kind=>kind==='beforeunload'),press);}
 // Sign out has its own question about the draft, and staying keeps it.
 await moreTab(page).click();await button(page,'Sign out').click();await kept('Sign out');assert.equal(dialogs.filter(kind=>kind!=='beforeunload').length,1);
});

// The message is inside More, and a full-screen task on a phone hides the bar that More is in.
const outFailed='Sign out could not be confirmed. Try again.';
for(const [name,address] of [['Add an item','/?screen=add'],['a contents check','check'],['moving copies','/?screen=move&show=copies'],['a list','/?screen=items&show=copies']])for(const narrow of [true,false])test(`a failed sign-out is seen on ${name} ${narrow?'after the window becomes narrow':'with More closed'}`,async t=>{
 const {page,go}=await start(t,{width:900,height:915}),heading=page.locator(name==='Add an item'?'#add-find':'#collection-title');await go(address==='check'?'/?screen=check&location='+things.box.id:address);
 let fail;const answer=new Promise(resolve=>{fail=resolve;});await page.route('**/api/v1/auth/logout',async route=>{await answer;return route.fulfill({status:503,json:{}});});
 await moreTab(page).click();await button(page,'Sign out').click();await button(page,'Signing out…').waitFor();
 if(narrow)await page.setViewportSize(phoneSize);else await heading.click();
 await page.waitForTimeout(100);fail();const words=page.getByText(outFailed,{exact:true});await words.waitFor();
 assert.ok(await words.evaluate(node=>{const box=node.getBoundingClientRect(),top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return box.top>=0&&box.bottom<=innerHeight&&node.contains(top);}));
 // It goes away with More, and the task has the whole screen again.
 await heading.click();await words.waitFor({state:'hidden'});assert.equal(await bar(page).isVisible(),!narrow||name==='a list');
});

// Back does what the screen's own closing control does on the two tasks that sit on a list.
for(const way of ['Back','its own control'])test(`a contents check closed with ${way} keeps its unfinished, running and unclear work`,async t=>{
 const {page,go,dialogs,post}=await start(t),box=await post('storage-locations',{name:`Synthetic check ${way} ${things.run}`}),copy=await post('inventory',{title:'Synthetic checked '+way,collection_type:'other'});await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
 const place='/?location='+box.id,task='/?screen=check&location='+box.id,check=page.getByRole('region',{name:'Check location contents',exact:true}),close=()=>way==='Back'?screenBack(page):button(page,'Close contents check');
 await go(place);await button(page,'Check contents').click();await at(page,task);await check.getByRole('checkbox').check();
 await close().click();await at(page,place);assert.deepEqual(dialogs,[]);assert.equal(await check.isVisible(),false);assert.equal(await bar(page).isVisible(),true);
 // The answers wait on this device.
 await button(page,'Check contents').click();await button(page,'Resume audit').click();assert.equal(await check.getByRole('checkbox').isChecked(),true);
 const save=await hold(page,'/audits');await button(page,'Review audit').click();await button(page,'Save audit').click();await save.waiting();
 assert.equal(await screenBack(page).isDisabled(),true);assert.equal(await button(page,'Close contents check').isDisabled(),true);
 save.finish('lost');await button(page,'Retry same audit').waitFor();
 await close().click();await at(page,place);assert.deepEqual(dialogs,[]);
 await button(page,'Check contents').click();await button(page,'Resume audit').click();await button(page,'Retry same audit').waitFor();assert.equal(save.sent,1);
});
for(const way of ['Back','Cancel selection'])test(`choosing copies to move is left with ${way} by the same rules`,async t=>{
 const {page,go,dialogs,get}=await start(t,{width:900,height:1000}),leave=()=>way==='Back'?screenBack(page):button(page,'Cancel selection'),list='/?screen=items&collection=comic&show=copies';
 const choose=async()=>{await button(page,'Select copies to move').click();await page.locator('.selectable-copy input[type=checkbox]').first().check();await page.getByRole('heading',{name:'1 copy selected',exact:true}).waitFor();};
 // On a phone, a chosen copy is given up without a question, as Cancel selection does.
 await page.setViewportSize(phoneSize);await go(list);await choose();assert.equal(await bar(page).isVisible(),false);
 await leave().click();await button(page,'Select copies to move').waitFor();assert.deepEqual(dialogs,[]);assert.equal(await bar(page).isVisible(),true);
 // A wider window keeps the bar beside the review, so both controls can be pressed there.
 await page.setViewportSize({width:900,height:1000});await choose();const copy=(await page.locator('.selectable-copy .copy-row').first().getAttribute('id')).replace('copy-row-','');
 await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),things.shelf.id);await button(page,'Review move').click();await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();
 const before=(await get('inventory/'+copy)).storage_location_id,save=await hold(page,'/move-copies');await button(page,'Move 1 copy').click();await save.waiting();
 assert.equal(await screenBack(page).isDisabled(),true);assert.equal(await button(page,'Cancel selection').isDisabled(),true);
 save.finish('lost');const alert=page.getByRole('alert').filter({hasText:/./,visible:true}).first();await alert.waitFor();
 const same=await button(page,'Cancel selection').isDisabled();assert.equal(await screenBack(page).isDisabled(),same);
 if(!same)await leave().click();
 await page.waitForTimeout(300);assert.deepEqual(dialogs,[]);assert.equal(save.sent,1);assert.equal((await get('inventory/'+copy)).storage_location_id,before);
 t.diagnostic(`after an unclear move: disabled ${same}, ${await page.getByRole('heading',{name:/selected$/}).count()} selection headings`);
});

// Every focus stop, the end of the page and each form's save button stay clear of both bars.
const covered=page=>page.evaluate(()=>{
 const top=document.querySelector('.app-frame').getBoundingClientRect().bottom,tabs=document.querySelector('.tab-bar'),fixed=getComputedStyle(tabs).position==='fixed'&&tabs.checkVisibility(),bottom=fixed?tabs.getBoundingClientRect().top:innerHeight;
 return {top,bottom,fixed};
});
const layouts={'an upright phone':[{width:412,height:915},100],'a small phone on its side':[{width:740,height:360},100],'a phone at 150% text':[{width:412,height:915},150],'a small tablet at 150% text':[{width:800,height:915},150],'a phone on its side':[{width:915,height:412},100],'a wide window':[{width:1440,height:900},100]};
for(const [name,[viewport,text]] of Object.entries(layouts))test(`the bars cover no focused control and no end of a page on ${name}`,async t=>{
 const {page,go}=await start(t,viewport),hidden=[];
 for(const address of ['/','/?screen=items&show=copies','/?item='+things.copies[0].id,'/?location='+things.box.id,'/?screen=check&location='+things.box.id,'/?screen=add&collection=comic','/?screen=appearance','/?screen=manage']){
  await go(address);await enlarge(page,text);await page.waitForTimeout(120);
  const {top,bottom}=await covered(page);
  for(const keys of ['Tab','Shift+Tab'])for(let press=0;press<45;press++){
   await page.keyboard.press(keys);
   const problem=await page.evaluate(({top,bottom})=>{
    const node=document.activeElement;if(!node||node===document.body||node.closest('.app-frame,.skip-link'))return '';
    const box=node.getBoundingClientRect(),name=(node.getAttribute('aria-label')||node.innerText||node.id).trim().slice(0,40);
    // Something taller than the space between the bars only has to start inside it.
    return box.height>bottom-top?box.top<bottom&&box.bottom>top?'':name:box.top>=top-1&&box.bottom<=bottom+1?'':`${name} at ${Math.round(box.top)} to ${Math.round(box.bottom)}, between ${Math.round(top)} and ${Math.round(bottom)}`;
   },{top,bottom});
   if(problem)hidden.push(`${address}: ${problem}`);
  }
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(40);
  const end=await page.evaluate(()=>Math.max(...[...document.querySelectorAll('main *')].filter(node=>node.checkVisibility()&&node.getClientRects().length&&getComputedStyle(node).position!=='absolute').map(node=>node.getBoundingClientRect().bottom)));
  if(end>bottom+1)hidden.push(`${address}: the page ends at ${Math.round(end)}, under the bar at ${Math.round(bottom)}`);
 }
 assert.deepEqual([...new Set(hidden)],[]);
});

test('a message that takes focus and the save button beside it are both in view',async t=>{
 const {page,go}=await start(t);await go('/?item='+things.copies[7].id);await button(page,'Edit details').click();await page.route('**/details',route=>route.fulfill({status:422,json:{detail:'Synthetic refusal'}}));
 await page.locator('#copy-title').fill('Synthetic refused');const save=button(page,'Save changes');await save.scrollIntoViewIfNeeded();
 const {top,bottom}=await covered(page),inside=async node=>{const box=await node.boundingBox();assert.ok(box.y>=top&&box.y+box.height<=bottom,`${JSON.stringify(box)} between ${top} and ${bottom}`);};
 await save.focus();await inside(save);await save.click();const alert=page.getByRole('alert').filter({hasText:'Synthetic refusal'}).first();await alert.waitFor();await alert.scrollIntoViewIfNeeded();await inside(alert);
});

test('an on-screen keyboard hides the bottom bar until it closes, and the field stays in view',async t=>{
 const {page,go}=await start(t);await go('/?item='+things.copies[8].id);await button(page,'Edit details').click();const last=page.locator('.copy-details-form form input:visible').last();await last.click();assert.equal(await bar(page).isVisible(),true);
 // The Android app and Chrome on Android make the window shorter while the keyboard is open.
 await page.setViewportSize({width:412,height:520});await bar(page).waitFor({state:'hidden'});await last.scrollIntoViewIfNeeded();
 const box=await last.boundingBox(),{top}=await covered(page);assert.ok(box.y>=top&&box.y+box.height<=520);
 await page.setViewportSize(phoneSize);await bar(page).waitFor();
 // A short window alone is not a keyboard.
 await page.evaluate(()=>document.activeElement.blur());await page.setViewportSize({width:412,height:520});await page.waitForTimeout(100);assert.equal(await bar(page).isVisible(),true);
});

test('a sideways phone with its keyboard open shows the whole field',async t=>{
 // An Android emulator left 126px of the page there and put the field 59px down, under a 65px top bar.
 const {page,go}=await start(t,{width:915,height:412});await go('/?screen=add');const title=page.locator('#find-title');await title.click();
 await page.setViewportSize({width:915,height:126});await page.waitForTimeout(100);await title.evaluate(node=>scrollBy(0,node.getBoundingClientRect().top-59));
 assert.ok(await title.evaluate(node=>{const box=node.getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight&&[box.top+1,box.bottom-1].every(y=>document.elementFromPoint(box.left+40,y)===node);}));
 await page.setViewportSize({width:915,height:412});await page.waitForTimeout(300);await page.evaluate(()=>scrollTo(0,9999));assert.equal(Math.round((await page.locator('.app-frame').boundingBox()).y),0);
});

test('closing the keyboard brings a covered field and its label back into view, and moves nothing else',async t=>{
 const {page,go}=await start(t,{width:915,height:412});await go('/?item='+things.copies[11].id);await button(page,'Edit details').click();const field=page.locator('#copy-artist');await field.click();
 // Where the field is on the page once the keyboard has closed again, after the page settles.
 const openAt=async top=>{await page.setViewportSize({width:915,height:126});await page.waitForTimeout(100);await field.evaluate((node,top)=>scrollBy(0,node.getBoundingClientRect().top-top),top);await page.waitForTimeout(50);return page.evaluate(()=>scrollY);};
 const close=async()=>{await page.setViewportSize({width:915,height:412});await page.waitForTimeout(400);};
 const parts=()=>field.evaluate(node=>[node.labels[0],node].map(part=>{const box=part.getBoundingClientRect(),hit=y=>part.contains(document.elementFromPoint(box.left+8,y));return {top:box.top,bottom:box.bottom,seen:hit(box.top+2)&&hit(box.bottom-2)};}));
 await openAt(39);await close();const {top,bottom}=await covered(page);assert.ok(top>39,'the bar is back');
 for(const part of await parts())assert.ok(part.seen&&part.top>=top&&part.bottom<=bottom,JSON.stringify(part));assert.equal(await field.evaluate(node=>node===document.activeElement),true);
 // Already in view: the page stays exactly where it was. Only that field moves it, not one that was scrolled away.
 for(const place of [126-30,-200]){const before=await openAt(place);await close();if(place<0||(await parts())[0].top>=top)assert.equal(await page.evaluate(()=>scrollY),before,'at '+place);}
 // A person who is scrolling keeps the page.
 const before=await openAt(39);await page.mouse.move(400,60);await page.mouse.wheel(0,3);await page.waitForTimeout(60);const moved=await page.evaluate(()=>scrollY);assert.notEqual(moved,before);await close();assert.equal(await page.evaluate(()=>scrollY),moved);
});

test('the bars leave room for a phone’s own system bars and cutouts',async t=>{
 const {context,page,go}=await start(t),device=await context.newCDPSession(page);await device.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:40,topMax:40,bottom:34,bottomMax:34,left:0,leftMax:0,right:0,rightMax:0}});
 assert.match(await(await context.request.get(base+'/login')).text(),/viewport-fit=cover/);
 await go('/?screen=items&show=copies');
 assert.ok((await screenBack(page).boundingBox()).y>=40);for(const tab of await bar(page).locator('.tab').all()){const box=await tab.boundingBox();assert.ok(box.y+box.height<=phoneSize.height-34);}
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));const {bottom}=await covered(page),end=await page.locator('.collection .copy-row').last().boundingBox();assert.ok(end.y+end.height<=bottom);
 // On its side, with a cutout on the left.
 await page.setViewportSize({width:740,height:360});await device.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0,topMax:0,bottom:20,bottomMax:20,left:48,leftMax:48,right:30,rightMax:30}});await page.waitForTimeout(100);
 assert.ok((await screenBack(page).boundingBox()).x>=48);const tabs=await bar(page).locator('.tab').all(),first=await tabs[0].boundingBox(),last=await tabs.at(-1).boundingBox();assert.ok(first.x>=48&&last.x+last.width<=710);
 assert.ok((await page.locator('#collection-title').boundingBox()).x>=48);
});

test('reduced motion leaves the bars and menus still',async t=>{
 const {page,go}=await start(t,phoneSize,{reducedMotion:'reduce'});await go('/?screen=items');await moreTab(page).click();
 assert.deepEqual(await page.evaluate(()=>[document.getAnimations().filter(motion=>motion.playState==='running').length,...new Set([...document.querySelectorAll('.app-frame,.app-frame *')].map(node=>getComputedStyle(node).transitionDuration))].filter(value=>value!==0&&parseFloat(value)>.01)),[]);
});

test('sign-in shows the lettering and heading font, and signed-out visitors can open nothing else',async t=>{
 const context=await browser.newContext({viewport:phoneSize});t.after(()=>context.close());const page=await context.newPage(),seen=[];page.on('response',response=>seen.push([new URL(response.url()),response.status(),response.request().resourceType()]));
 await page.goto(base+'/login');await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.getByRole('img',{name:'RelicRat',exact:true}).isVisible(),true);assert.equal(await page.locator('.rat').getAttribute('aria-hidden'),'true');
 assert.ok(seen.some(([,status,kind])=>kind==='font'&&status===200));assert.ok(seen.every(([url,status])=>url.origin===base&&status<400));
 for(const path of ['/api/v1/inventory','/api/v1/appearance','/api/v1/storage-locations'])assert.equal((await context.request.get(base+path)).status(),401,path);
 await page.goto(base+'/?screen=items');await page.waitForURL('**/login?screen=items');
});

test('no screen asks another host for anything',async t=>{
 const {page,go}=await start(t),outside=new Set();page.on('request',request=>{const url=new URL(request.url());if(!['data:','blob:'].includes(url.protocol)&&url.origin!==base)outside.add(url.href);});
 for(const address of ['/','/?screen=items','/?item='+things.copies[0].id,'/?screen=locations','/?screen=add','/?screen=appearance','/?screen=manage','/?screen=import','/location-label/'+things.box.id,'/login'])await go(address);
 assert.deepEqual([...outside],[]);
});

test('sans headings use the bundled font, chosen serif headings do not, and the default theme file is the API’s own',async t=>{
 const {page,go,get,post}=await start(t),saved=await get('appearance'),file=JSON.parse(await readFile(new URL('../../../packages/themes/relicrat-default.json',import.meta.url),'utf8'));
 assert.deepEqual(file,saved.default_theme);assert.equal(file.colors.frame,'#29483E');
 const heading=()=>page.locator('#collection-title').evaluate(node=>getComputedStyle(node).fontFamily);
 await go('/?screen=items');await page.evaluate(()=>document.fonts.ready);assert.match(await heading(),/^"?(__)?archivo/i);assert.ok(await page.evaluate(()=>[...document.fonts].some(font=>/archivo/i.test(font.family)&&font.status==='loaded')));
 let {revision}=saved;({revision}=await post('appearance',{theme:{...file,name:'Synthetic serif',heading_font:'serif'},expected_revision:revision}));
 try{await go('/?screen=items');assert.doesNotMatch(await heading(),/archivo/i);}finally{await post('appearance',{theme:saved.theme,expected_revision:revision});}
});
