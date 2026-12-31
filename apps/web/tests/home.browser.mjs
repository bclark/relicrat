// The phone's Home: search, new arrivals, what to sort out, and collections with their counts.
import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {base,client,enlarge,launch} from './frame-fixture.mjs';
import {look} from './look.mjs';
import {mainTab,screenBack,skipSetup} from './journey-test-helpers.mjs';
let browser,tools;
const run=randomUUID().slice(0,6),long=`Synthetic ${'extraordinarily well travelled '.repeat(5)}collector ${run}`;
const things={};
before(async()=>{
 browser=await launch();const context=await browser.newContext();tools=await client(context);await skipSetup(context.request,base);
 const {post,photo}=tools;
 things.shelf=await post('storage-locations',{name:'Synthetic study '+run});things.box=await post('storage-locations',{name:`Synthetic short box ${run}`,parent_id:things.shelf.id});
 things.copies=[];
 for(let n=1;n<=14;n++){
  const copy=await post('inventory',{title:n===13?long:`Synthetic item ${run} ${String(n).padStart(2,'0')}`,...n%2?{collection_type:'comic',comic_details:{issue_number:String(n),publisher:'Synthetic Press'}}:{collection_type:'record',record_details:{artist:'The Paper Boats'}}});
  if(n<13)await post(`inventory/${copy.id}/location`,{storage_location_id:things.box.id,expected_storage_revision:0});
  if(n===1||n===14)await photo(copy.id);
  things.copies.push(copy);
 }
 // A saved check of the box that did not find one of its items.
 const path=`storage-locations/${things.box.id}/audits`,preview=await tools.get(path);
 await post(path,{request_id:randomUUID(),snapshot:preview.snapshot,found_ids:preview.copies.slice(1).map(copy=>copy.id),extras:[]});
});
after(()=>browser?.close());

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const at=(page,address)=>page.waitForFunction(wanted=>location.pathname+location.search===wanted,address);
const settled=page=>page.waitForTimeout(250);
const section=(page,name)=>page.locator('.phone-home').getByRole('region',{name,exact:true});
const json=(body,status=200)=>({status,contentType:'application/json',body:JSON.stringify(body)});
const outage=json({detail:'Synthetic outage'},503);
// The four reads that Home makes. Each can be answered on its own.
const reads={
 arrivals:url=>url.pathname.endsWith('/v1/inventory')&&url.searchParams.get('sort')==='recent'&&!url.searchParams.has('collection_type')&&!url.searchParams.has('custom_collection_id'),
 unplaced:url=>url.pathname.endsWith('/copy-counts')&&url.searchParams.get('include_unassigned')==='true',
 checks:url=>url.pathname.endsWith('/audits/open'),
 groups:url=>url.pathname.endsWith('/collection-groups')&&url.searchParams.get('limit')==='100'&&url.searchParams.get('split_custom')==='true',
};
async function phone(t,{width=412,height=915,...options}={}){
 const context=await browser.newContext({viewport:{width,height},...options});t.after(()=>context.close());
 const own=await client(context),page=await context.newPage(),errors=[],dialogs=[];page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
 page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.dismiss();});
 const answer=(name,body,status)=>page.route(reads[name],route=>route.fulfill(typeof body==='function'?body(new URL(route.request().url())):json(body,status)));
 return {context,page,dialogs,answer,...own};
}
const copy=(n,more={})=>({id:`0000000${n}-0000-4000-8000-${String(n).padStart(12,'0')}`,title:'Synthetic card '+n,description:null,collection_type:'other',record_details:{},comic_details:{},barcode:{},edition_label:null,storage_location_id:null,...more});
const group=(label,copy_count,collection_type='other',custom_collection_id)=>({collection_type,value:null,label,copy_count,...custom_collection_id?{custom_collection_id}:{}});
const place=(n,name,unresolved=1)=>({id:`0000000${n}-0000-4000-9000-${String(n).padStart(12,'0')}`,name,unresolved});
const noSideways=async(page,where)=>assert.ok(await page.evaluate(()=>{window.scrollTo(500,scrollY);return scrollX===0&&document.documentElement.scrollWidth<=innerWidth;}),'no sideways page scroll '+where);

test('Home shows its parts in order, from real items, and hides empty collections',async t=>{
 const {page,get}=await phone(t);await page.goto(base);await page.waitForLoadState('networkidle');
 assert.deepEqual(await page.locator('.phone-home').evaluate(home=>[...home.querySelectorAll('input,h2')].map(node=>node.id)),['home-query','home-arrivals-title','home-sort-title','home-collections-title']);
 const cards=page.locator('.home-arrivals li'),newest=await get('inventory?sort=recent&limit=10');assert.equal(await cards.count(),10);
 // The whole of a long name is on screen.
 const name=page.getByText(long,{exact:false}).filter({visible:true});assert.ok(await name.evaluate(node=>node.scrollHeight<=node.clientHeight+1&&node.scrollWidth<=node.clientWidth));
 assert.equal(newest[0].id,things.copies[13].id);assert.equal(await cards.first().getByRole('img').getAttribute('alt'),'Photo of your item');
 assert.equal(await cards.nth(2).locator('.home-photo').innerText(),'No photo');
 // Counts are the server's own, and only collections with items are listed.
 const groups=await get('collection-groups?split_custom=true&limit=100'),rows=section(page,'Collections').getByRole('button');
 assert.deepEqual(await rows.evaluateAll(all=>all.map(row=>[row.getAttribute('aria-label'),row.querySelector('.home-count').textContent])),groups.map(row=>[row.label,String(row.copy_count)]));
 assert.ok(groups.length&&!groups.some(row=>row.label==='Movies'));assert.equal(await button(page,'Movies').count(),0);
 assert.match(await page.locator('.home-collections [data-collection=comic]').getAttribute('aria-description'),/^\d+ items?$/);
 assert.equal(await page.locator('.home-collections [data-collection=comic] img').count(),1,'found further back than the new arrivals');
 // An empty one is in Manage collections.
 await mainTab(page,'More').click();await button(page,'Manage collections').click();await page.locator('.management-list').getByRole('heading',{name:'Movies',exact:true}).waitFor();
});

test('search opens from the keyboard, and Back returns to Home',async t=>{
 const {page}=await phone(t);await page.goto(base);await page.waitForLoadState('networkidle');
 const field=page.getByRole('search').getByRole('searchbox',{name:'Search all items',exact:true});assert.equal(await field.getAttribute('enterkeyhint'),'search');
 assert.equal(await page.getByRole('search').getByRole('button').count(),0);
 await field.focus();await page.keyboard.type('   ');await page.keyboard.press('Enter');await settled(page);await at(page,'/');
 await field.fill(`Synthetic item ${run} 04`);await page.keyboard.press('Enter');await at(page,'/?screen=items&searched=1');
 await page.locator('.copy-row').first().waitFor();assert.equal(await page.locator('.copy-row').count(),1);assert.equal(await page.getByLabel('Find a copy').inputValue(),`Synthetic item ${run} 04`);
 await page.goBack();await at(page,'/');await field.waitFor();assert.notEqual(await page.evaluate(()=>document.activeElement.id),'home-query','the keyboard stays closed');
 // A narrowed list left behind does not narrow the next search.
 await page.locator('.home-collections [data-collection=record]').click();await page.locator('.copy-row').first().waitFor();await screenBack(page).click();await at(page,'/');
 await field.fill(`Synthetic item ${run} 05`);await page.keyboard.press('Enter');await at(page,'/?screen=items&searched=1');await page.locator('.copy-row').first().waitFor();assert.equal(await page.locator('.copy-row').count(),1);
 await screenBack(page).click();await at(page,'/');
});

test('Back from every place Home leads to returns to the same position and control',async t=>{
 const {page,dialogs}=await phone(t,{height:600});await page.goto(base);await page.waitForLoadState('networkidle');
 const box=things.box,ways=[
  ['a new arrival',page.locator('.home-card').nth(4),/^\/\?item=/],
  ['See all',button(page,'See all items, newest first'),'/?screen=items&sort=recent'],
  ['no place yet',page.getByRole('button',{name:/no place yet$/}),'/?screen=unassigned'],
  ['a contents check',page.getByRole('button',{name:new RegExp(box.name+' has')}),'/?screen=check&location='+box.id],
  ['the same check again',page.getByRole('button',{name:new RegExp(box.name+' has')}),'/?screen=check&location='+box.id],
  ['a collection',page.locator('.home-collections [data-collection=record]'),'/?screen=items&collection=record'],
 ];
 for(const [name,control,address] of ways)for(const way of ['the arrow','the browser']){
  await control.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest'}));await settled(page);
  const before=await page.evaluate(()=>[scrollY,document.querySelector('.home-arrivals').scrollLeft]),told=await control.innerText();
  await control.click();await page.waitForFunction(()=>location.search);await settled(page);
  const now=new URL(page.url());if(address instanceof RegExp)assert.match(now.pathname+now.search,address);else assert.equal(now.pathname+now.search,address,name);
  if(name.includes('check'))await page.locator('.location-audit').waitFor();
  if(way==='the arrow')await screenBack(page).click();else await page.goBack();
  await at(page,'/');await page.waitForLoadState('networkidle');await settled(page);
  const after=await page.evaluate(()=>[scrollY,document.querySelector('.home-arrivals').scrollLeft]);
  assert.ok(Math.abs(after[0]-before[0])<3&&Math.abs(after[1]-before[1])<3,`${name} by ${way}: ${before} became ${after}`);
  assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).isVisible(),true,`${name} by ${way} has the bottom bar again`);
  assert.equal(await control.innerText(),told);assert.equal(await control.evaluate(node=>node===document.activeElement),true,`${name} by ${way} has focus`);
 }
 assert.deepEqual(dialogs,[]);
});

test('a contents check and the items without a place still lead back to Places when opened there',async t=>{
 const {page}=await phone(t);await page.goto(base);await mainTab(page,'Places').click();await button(page,'Unassigned').click();await at(page,'/?screen=unassigned');
 await screenBack(page).click();await at(page,'/?screen=locations');
 await button(page,things.shelf.name).click();await button(page,things.box.name).click();await button(page,'Check contents').click();await at(page,'/?screen=check&location='+things.box.id);
 await screenBack(page).click();await at(page,'/?location='+things.box.id);
});

test('each part loads and fails on its own, and a failed count is never nothing',async t=>{
 const {page,answer}=await phone(t);const failing=new Set(['arrivals','unplaced','checks','groups']);
 for(const name of failing)await page.route(reads[name],route=>failing.has(name)?route.fulfill(outage):route.fallback());
 await page.goto(base);
 const parts={arrivals:['New arrivals','New arrivals could not be loaded.'],unplaced:['To sort out','Items without a place could not be counted.'],checks:['To sort out','Contents checks could not be loaded.'],groups:['Collections','Collections could not be loaded.']};
 const alert=name=>section(page,parts[name][0]).getByRole('alert').filter({hasText:parts[name][1]});
 for(const name of failing)await alert(name).waitFor();
 assert.equal(await page.locator('.home-empty').count(),0);assert.equal(await page.locator('.phone-home').getByText(/\b0\b/).count(),0);
 for(const name of [...failing]){
  failing.delete(name);await alert(name).getByRole('button',{name:'Try again',exact:true}).click();await alert(name).waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H2','focus stays in the part');for(const other of failing)assert.equal(await alert(other).count(),1,`${other} still says so`);
 }
 await page.locator('.home-card strong').first().waitFor();await page.locator('.home-tasks button').nth(1).waitFor();await page.locator('.home-collections button').first().waitFor();
 // One slow part does not hold the others, and says it is loading.
 let release;const slow=new Promise(resolve=>{release=resolve;});await page.unrouteAll();
 await page.route(reads.unplaced,async route=>{await slow;return route.fallback();});await page.route(reads.checks,route=>route.fulfill(json([])));
 await page.reload();await page.locator('.home-card strong').first().waitFor();await page.locator('.home-collections button').first().waitFor();
 await section(page,'To sort out').getByRole('status').filter({hasText:'Loading what to sort out…'}).waitFor();
 const top=()=>page.locator('.home-collections').evaluate(node=>node.getBoundingClientRect().top+scrollY),held=await top();release();await page.getByRole('button',{name:/no place yet$/}).waitFor();
 assert.ok(Math.abs(await top()-held)<16,'the space was kept');
 // An answer that is not a count is a failure.
 await page.unrouteAll();await answer('unplaced',{locations:{},totals:{},unassigned:null});await answer('checks',[]);await page.reload();await alert('unplaced').waitFor();
});

test('nothing, one and many things in each part',async t=>{
 const {page,answer}=await phone(t);const state={arrivals:[copy(1)],unplaced:0,checks:[],groups:[group('Other finds',1)]};
 await answer('arrivals',()=>json(state.arrivals));await answer('unplaced',()=>json({locations:{},totals:{},unassigned:state.unplaced}));await answer('checks',()=>json(state.checks));
 const asked=[];await answer('groups',url=>{const offset=+url.searchParams.get('offset');asked.push(offset);return json(state.groups.slice(offset,offset+100));});
 const covers=[];await page.route(url=>url.pathname.endsWith('/v1/inventory')&&!reads.arrivals(url),route=>{covers.push(route.request().url());return route.fulfill(json([]));});
 const open=async()=>{asked.length=covers.length=0;await page.goto(base);await page.waitForLoadState('networkidle');};
 await open();assert.equal(await page.locator('.home-card').count(),1);assert.equal(await section(page,'To sort out').count(),0);assert.equal(await page.locator('.home-collections [data-collection=other]').getAttribute('aria-description'),'1 item');
 state.unplaced=1;state.checks=[place(1,'Synthetic tray',1)];await open();
 assert.deepEqual(await page.locator('.home-tasks button').allInnerTexts(),['1 item has no place yet','Synthetic tray has 1 thing to look at']);
 // Four places: three of them, and the way to the rest.
 state.unplaced=0;state.checks=[place(1,'Synthetic tray',2),place(2,'Synthetic tray',1),place(3,long,3),place(4,'Synthetic crate')];
 state.arrivals=[copy(1,{preview_photo_id:things.copies[0].id,preview_photo_role:'catalog_cover'}),copy(2,{title:'Synthetic twin',edition_label:'First'}),copy(3,{title:'Synthetic twin'}),copy(4,{title:'Synthetic twin'})];
 state.groups=Array.from({length:230},(_,n)=>group(`Synthetic set ${n}`,n+1,'other',`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`));await open();
 assert.deepEqual(await page.locator('.home-tasks button').allInnerTexts(),['Synthetic tray · 00000001 has 2 things to look at','Synthetic tray · 00000002 has 1 thing to look at',`${long} has 3 things to look at`,'See all places to look at']);
 assert.equal(await page.locator('.home-collections button').count(),230);assert.deepEqual(asked,[0,100,200]);assert.ok(covers.length<=6,`${covers.length} reads for photos`);
 // Catalog artwork is named, and items that would read the same are told apart.
 const cards=page.locator('.home-card');assert.equal(await cards.first().getByRole('img').getAttribute('alt'),'Catalog artwork');assert.match(await cards.first().innerText(),/Catalog artwork/);
 assert.match(await cards.nth(1).innerText(),/First · Unassigned/);assert.match(await cards.nth(2).innerText(),/Unassigned · Item 00000003/);
 await button(page,'See all places to look at').click();await at(page,'/?screen=locations');assert.equal(await page.locator('.location-attention').evaluate(node=>node.open),true);await page.locator('.locations-needing-look li').first().waitFor();
 await screenBack(page).click();await at(page,'/');
});

test('a collection without items shows one sentence and one button',async t=>{
 const {page,answer}=await phone(t);let saved=[];
 await answer('arrivals',()=>json(saved));await answer('unplaced',()=>json({locations:{},totals:{},unassigned:saved.length}));await answer('checks',[]);await answer('groups',()=>json(saved.length?[group('Other finds',1)]:[]));
 await page.goto(base);await page.getByText('Your collection has no items yet.',{exact:true}).waitFor();await page.waitForLoadState('networkidle');
 assert.equal(await page.locator('main').innerText().then(text=>text.replace(/\s+/g,' ').trim()),'Your collections Your collection has no items yet. Add an item');
 assert.equal(await page.locator('main').getByRole('button').count(),1);await noSideways(page,'when empty');
 await page.locator('main').getByRole('button',{name:'Add an item',exact:true}).click();await at(page,'/?screen=add');
 // After a first item, the old answer of nothing is not shown again while the new one is on its way.
 await page.route(url=>url.pathname.endsWith('/v1/inventory')&&url.search==='',async route=>{if(route.request().method()!=='POST')return route.fallback();const response=await route.fetch();saved=[copy(1)];return route.fulfill({response});});
 let release;const slow=new Promise(resolve=>{release=resolve;});await page.route(url=>reads.arrivals(url)||reads.groups(url),async route=>{await slow;return route.fallback();});
 await page.locator('#intake-destination').selectOption('other');await page.getByRole('form',{name:'Add an item',exact:true}).getByLabel('Title',{exact:true}).fill('Synthetic first item '+run);await button(page,'Save item').click();
 await page.getByRole('button',{name:'View item',exact:true}).waitFor();await screenBack(page).click();await at(page,'/');await page.locator('.home-arrivals').waitFor();
 assert.equal(await page.locator('.home-empty').count(),0);release();await page.locator('.home-card strong').first().waitFor();
 // The places already made are still one press away.
 await mainTab(page,'Places').click();await button(page,things.shelf.name).waitFor();
});

test('Home is up to date after a place is chosen elsewhere in the app',async t=>{
 const {page,post}=await phone(t);const item=await post('inventory',{title:'Synthetic to place '+run});
 await page.goto(base);const row=page.getByRole('button',{name:/no place yet$/});await row.waitFor();const before=parseInt(await row.innerText());
 await page.locator('.home-card').first().click();await at(page,'/?item='+item.id);await post(`inventory/${item.id}/location`,{storage_location_id:things.shelf.id,expected_storage_revision:0});
 await screenBack(page).click();await at(page,'/');await page.waitForFunction(count=>parseInt(document.querySelector('.home-tasks')?.innerText)===count,before-1);
});

test('nothing opens from Home after the session has ended',async t=>{
 const {page,context}=await phone(t);await page.goto(base);await page.waitForLoadState('networkidle');await context.clearCookies();
 await page.locator('.home-card').first().click();await page.waitForURL('**/login');
 const again=await phone(t);await again.page.goto(base);await again.page.waitForLoadState('networkidle');await again.context.clearCookies();
 await again.page.locator('#home-query').fill('Synthetic private words');await again.page.keyboard.press('Enter');await again.page.waitForURL('**/login');
 assert.equal(await again.page.evaluate(()=>sessionStorage.getItem('relicrat.words')),null);
});

test('the arrivals row moves by keyboard and the page never moves sideways',async t=>{
 for(const [width,text] of [[320,100],[412,100],[320,150],[412,150]]){
  const {page}=await phone(t,{width}),where=`at ${width}px, ${text}% text`;await page.goto(base);await page.waitForLoadState('networkidle');await enlarge(page,text);await page.waitForTimeout(80);
  await noSideways(page,where);
  await page.locator('.home-card').first().focus();for(let n=0;n<9;n++)await page.keyboard.press('Tab');await settled(page);
  assert.ok(await page.locator('.home-card').nth(9).evaluate(node=>{const box=node.getBoundingClientRect();return node===document.activeElement&&box.left>=0&&box.right<=innerWidth;}),'the last card is in view '+where);
  await noSideways(page,where);assert.deepEqual(await look(page),[],where);
 }
});

test('a wide window keeps its collection rail and reads nothing for Home',async t=>{
 const {page}=await phone(t,{width:1440}),asked=[];page.on('request',request=>{const url=new URL(request.url());if(Object.values(reads).some(match=>match(url)))asked.push(url.pathname+url.search);});
 await page.goto(base);await page.waitForLoadState('networkidle');assert.equal(await page.locator('.phone-home').isVisible(),false);await page.locator('.collection-sidebar').getByRole('button',{name:'Browse locations',exact:true}).waitFor();
 assert.deepEqual(asked,[]);
 await page.setViewportSize({width:760,height:915});await page.locator('.home-card strong').first().waitFor();assert.equal(await page.locator('.collection-sidebar').isVisible(),false);
});
