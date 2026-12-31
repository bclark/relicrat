// The paths between the phone's Home and its lists. Run on a fresh disposable database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {after,before,test} from 'node:test';
import {base,client,launch} from './frame-fixture.mjs';
import {closeOptions,filterPlace,mainTab,openMove,openOptions,pressSearch,screenBack,showCovers,skipSetup,sortBy,startMoving} from './journey-test-helpers.mjs';
let browser,seed;
after(()=>browser?.close());
before(async()=>{
 browser=await launch();const context=await browser.newContext(),{post,get,photo}=await client(context);await skipSetup(context.request,base);
 const room=await post('storage-locations',{name:'Harbour room'}),box=await post('storage-locations',{name:'Tide box',parent_id:room.id}),attic=await post('storage-locations',{name:'Attic'});
 const make=(count,item)=>Array.from({length:count},(_,n)=>item(String(n).padStart(2,'0'))),wanted=[
  ...make(60,n=>[{title:'Lantern album '+n,collection_type:'record',record_details:{artist:'Tideline'}},box]),
  ...make(20,n=>[{title:'Lantern comic '+n,collection_type:'comic',comic_details:{issue_number:'1',publisher:'Test Press'}},attic]),
  ...make(12,n=>[{title:'Loose find '+n,collection_type:'other'},null]),
 ];
 for(let at=0;at<wanted.length;at+=10)await Promise.all(wanted.slice(at,at+10).map(async([item,place])=>{const made=await post('inventory',item);if(place)await post(`inventory/${made.id}/location`,{storage_location_id:place.id,expected_storage_revision:0});}));
 for(const item of await get('inventory?sort=recent&limit=3'))await photo(item.id);
 // A saved check of the attic that did not find one of its items.
 const path=`storage-locations/${attic.id}/audits`,preview=await get(path);await post(path,{request_id:randomUUID(),snapshot:preview.snapshot,found_ids:preview.copies.slice(1).map(copy=>copy.id),extras:[]});
 seed={room,box,attic};await context.close();
});
async function phone(t,{width=412,height=600}={}){
 const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});t.after(()=>context.close());context.setDefaultTimeout(10000);
 const api=await client(context),page=await context.newPage(),errors=[],reads=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss();});t.after(()=>assert.deepEqual(errors,[]));
 page.on('request',request=>{const url=new URL(request.url());if(request.method()==='GET'&&/^\/api\/v1\/(inventory|collection-groups|storage-locations\/(copy-counts|audits\/open))$/.test(url.pathname))reads.push(url.pathname.slice(8)+url.search);});
 await page.addInitScript(()=>{const real=Date.now.bind(Date);window.later=0;Date.now=()=>real()+window.later;});
 const at=async address=>{await page.waitForFunction(wanted=>location.pathname+location.search===wanted,address);await page.waitForLoadState('networkidle');await page.waitForTimeout(250);};
 return {page,reads,at,...api,home:async()=>{await page.goto(base);await at('/');},
  toHome:async()=>{await mainTab(page,'Home').tap();await at('/');},
  back:async()=>{await page.goBack();await page.waitForLoadState('networkidle');await page.waitForTimeout(250);},
  // The phone shows the app again, `seconds` later.
  wake:async seconds=>{await page.evaluate(ms=>{window.later+=ms;document.dispatchEvent(new Event('visibilitychange'));},seconds*1000);await page.waitForTimeout(500);await page.waitForLoadState('networkidle');}};
}
const ids=page=>page.locator('.copy-row').evaluateAll(all=>all.map(row=>row.id.slice(9)));
const collection=(page,id)=>page.locator(`.home-collections [data-collection=${id}]`),seeAll=page=>page.getByRole('button',{name:'See all items, newest first',exact:true}),unplaced=page=>page.locator('[data-home=unplaced]');
const options=page=>page.locator('.list-options-button').innerText().then(text=>text.replace(/\s+/g,' ').replace(' ,',',').trim()),pressed=page=>page.locator('.list-chip[aria-pressed=true]').innerText().then(text=>text.replace(/\s+/g,' '));
const search=async(page,words)=>{await page.locator('#home-query').fill(words);await page.keyboard.press('Enter');};
// Back is refused until a save has ended, a moment after its message shows.
const saved=page=>page.waitForFunction(()=>document.getElementById('screen-back')?.disabled===false);
const same=(page,wanted)=>page.waitForFunction(wanted=>{const all=[...document.querySelectorAll('.copy-row')].map(row=>row.id.slice(9));return all.length===wanted.length&&all.every((id,at)=>id===wanted[at]);},wanted);

test('every way from Home opens its own list, whatever the last list was narrowed to',async t=>{
 const {page,get,at,home,toHome}=await phone(t);const list=async query=>(await get('inventory?limit=40&'+query)).map(item=>item.id);
 // Leaves a list behind Home that is searched, sorted, filtered by place and shown as covers.
 await page.goto(base+'/?screen=items&collection=record');await sortBy(page,'title');await filterPlace(page,seed.room.id);await page.locator('#query').fill('album 0');await pressSearch(page);await page.locator('.copy-row').nth(9).waitFor();
 assert.equal(await options(page),'Options 2, 2 changed');await toHome();
 await seeAll(page).tap();await at('/?screen=items&sort=recent');await same(page,await list('sort=recent'));assert.equal(await pressed(page),'All 92');assert.equal(await options(page),'Options 1, 1 changed');assert.equal(await page.locator('#query').inputValue(),'');
 // A chip narrows what is on screen, so the order stays.
 await page.locator('.list-chip[data-collection=comic]').tap();await at('/?screen=items&collection=comic&sort=recent');assert.equal(await pressed(page),'Comics 20');await toHome();
 await search(page,'Lantern');await at('/?screen=items&searched=1');await same(page,await list('q=Lantern'));assert.equal(await pressed(page),'All 80');assert.deepEqual((await page.locator('.list-chip').allInnerTexts()).map(text=>text.replace(/\s+/g,' ')),['All 80','Albums 60','Comics 20']);assert.equal(await options(page),'Options');
 assert.equal(await page.locator('#query').inputValue(),'Lantern');await openOptions(page);assert.equal(await page.locator('#copy-sort').inputValue(),'');assert.equal(await page.locator('#collection-storage-filter').inputValue(),'');await closeOptions(page);
 await page.locator('.list-chip[data-collection=comic]').tap();await at('/?screen=items&collection=comic&searched=1');assert.equal(await page.locator('#query').inputValue(),'Lantern');await toHome();
 // A collection opens whole, with as many items as its row on Home says, also when it was the last list. The chosen order goes along.
 for(const [id,name,count] of [['comic','Comics',20],['record','Albums',60],['other','Other finds',12]]){
  assert.equal(await collection(page,id).getAttribute('aria-label'),`${name}, ${count} items`);await collection(page,id).tap();await at(`/?screen=items&collection=${id}&sort=title`);
  assert.equal(await pressed(page),`${name} ${count}`);assert.equal(await page.locator('#query').inputValue(),'');assert.equal(await options(page),'Options 1, 1 changed');await same(page,await list(`collection_type=${id}${id==='other'?'&exclude_custom=true':''}&sort=title`+(id==='comic'?'&group_order=type':'')));
  await filterPlace(page,seed.box.id);await page.locator('#query').fill('nothing at all');await pressSearch(page);await page.getByRole('heading',{name:'Nothing matches',exact:true}).waitFor();await toHome();
  await collection(page,id).tap();await at(`/?screen=items&collection=${id}&sort=title`);assert.equal(await pressed(page),`${name} ${count}`);await toHome();
 }
 await unplaced(page).tap();await at('/?screen=unassigned');await same(page,await list('unassigned=true'));await page.getByText('End of the list. 12 items.',{exact:true}).waitFor();assert.equal(await page.locator('.list-chip').count(),0);assert.equal(await options(page),'Options');await toHome();
 await page.getByRole('button',{name:'Attic has 1 thing to look at',exact:true}).tap();await at('/?screen=check&location='+seed.attic.id);await page.locator('.location-audit').waitFor();await screenBack(page).tap();await at('/');
 // Covers is one more setting that is not the default, and says so from every way in.
 await seeAll(page).tap();await at('/?screen=items&sort=recent');await showCovers(page);await toHome();await search(page,'Lantern');await page.locator('.copy-row').first().waitFor();assert.equal(await options(page),'Options 1, 1 changed');
});

test('Back from an item returns to its place in the list, and Back from the list to the same place on Home',async t=>{
 const {page,at,home,back}=await phone(t);await home();
 const ways=[[seeAll(page),'/?screen=items&sort=recent',70],[collection(page,'record'),'/?screen=items&collection=record',50],[unplaced(page),'/?screen=unassigned',10]];
 const spot=()=>page.evaluate(()=>[Math.round(scrollY),Math.round(document.querySelector('.home-arrivals').scrollLeft)]);
 for(const [control,address,far] of ways)for(const arrow of [true,false]){
  await page.locator('.home-arrivals').evaluate(row=>{row.scrollLeft=260;});await control.evaluate(node=>node.scrollIntoView({block:'center'}));await page.waitForTimeout(250);const before=await spot();assert.ok(before[1]>200);
  await control.tap();await at(address);const row=page.locator('.copy-row').nth(far);
  while(!await row.count()){await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(100);}
  await row.evaluate(node=>node.scrollIntoView({block:'center'}));await page.waitForTimeout(300);const top=await page.evaluate(()=>scrollY),id=await row.getAttribute('id');
  await row.tap();await page.locator('#record-title').waitFor();if(arrow)await screenBack(page).tap();else await page.goBack();
  await at(address);await page.waitForFunction(top=>Math.abs(scrollY-top)<3,top);assert.equal(await page.evaluate(()=>document.activeElement.id),id);
  if(arrow)await screenBack(page).tap();else await page.goBack();await at('/');const now=await spot();
  assert.ok(Math.abs(now[0]-before[0])<3&&Math.abs(now[1]-before[1])<3,`${address}: ${before} became ${now}`);assert.equal(await control.evaluate(node=>node===document.activeElement),true,address);
 }
 // An item opened from Home itself.
 const card=page.locator('.home-card').nth(3);await card.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest'}));await page.waitForTimeout(250);const before=await spot();await card.tap();await page.locator('#record-title').waitFor();await back();await at('/');assert.deepEqual(await spot(),before);assert.equal(await card.evaluate(node=>node===document.activeElement),true);
});

test('Home and the list behind it never read for each other, and nothing is read twice',async t=>{
 const {page,reads,at,home,wake}=await phone(t);
 const take=()=>{const all=reads.splice(0);assert.equal(new Set(all).size,all.length,'read twice: '+JSON.stringify(all));return all.sort();};
 const four=['collection-groups?split_custom=true&limit=100&offset=0','inventory?sort=recent&limit=10','storage-locations/audits/open?limit=4','storage-locations/copy-counts?include_unassigned=true'];
 // Home also looks for one photo for each collection that has none among the new arrivals.
 const parts=all=>all.filter(read=>!/^inventory\?sort=recent&limit=10&/.test(read)),fromHome=read=>four.includes(read)&&!read.startsWith('collection-groups')||/^inventory\?sort=recent&limit=10/.test(read);
 await home();const first=take();for(const read of four)assert.ok(first.includes(read),read);assert.deepEqual(first.filter(read=>/^inventory\?limit=/.test(read)),[],'no list is read');
 await wake(20);take();
 await collection(page,'record').tap();await at('/?screen=items&collection=record');let now=take();assert.deepEqual(now.filter(fromHome),[],'Home stopped reading');assert.equal(now.filter(read=>/^inventory\?limit=41/.test(read)).length,1);
 // Coming back to the app reads the list that is on screen, once.
 await wake(20);now=take();assert.deepEqual(now.filter(fromHome),[]);assert.equal(now.filter(read=>/^inventory\?limit=\d+&offset=0/.test(read)).length,1);
 // Behind Home the list reads nothing, however long it takes, and Home reads its parts once.
 await mainTab(page,'Home').tap();await at('/');now=take();assert.deepEqual(parts(now),four);
 await wake(120);await wake(20);now=take();assert.deepEqual(now.filter(read=>!fromHome(read)&&!four.includes(read)),[],'no list was read');
 // Shown again, the list is read once.
 await page.goBack();await at('/?screen=items&collection=record');now=take();assert.deepEqual(now.filter(fromHome),[]);assert.equal(now.filter(read=>/^inventory\?limit=\d+&offset=0/.test(read)).length,1);
});

test('a move, an edit and a new item show on Home and in the lists at once',async t=>{
 const {page,at,get,home,back}=await phone(t);await home();const loose=async()=>Number((await unplaced(page).innerText()).match(/\d+/)[0]),start=await loose();
 // One item, from the list that Home opened.
 await unplaced(page).tap();await at('/?screen=unassigned');const [moved]=await ids(page);await page.locator('#copy-row-'+moved).tap();await openMove(page);await page.locator('#copy-location').selectOption(seed.box.id);await page.getByText('Added to Harbour room / Tide box.',{exact:true}).waitFor();await saved(page);
 await back();await at('/?screen=unassigned');await page.waitForFunction(id=>!document.getElementById('copy-row-'+id),moved);assert.equal((await ids(page)).length,start-1);await back();await at('/');await page.waitForFunction(count=>document.querySelector('[data-home=unplaced]')?.innerText.startsWith(count+' '),start-1);
 // Several, chosen in the list of all items.
 await search(page,'Loose find');await page.locator('.copy-row').first().waitFor();await startMoving(page);const box=page.locator('.copy-select-control input:enabled');await box.nth(1).waitFor();await box.nth(0).check();await box.nth(1).check();
 const chosen=(await ids(page)).slice(0,2);await page.getByLabel('Move selected copies to',{exact:true}).selectOption(seed.attic.id);await page.getByRole('button',{name:'Review move',exact:true}).tap();await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();await page.getByRole('button',{name:'Move 2 copies',exact:true}).tap();
 await page.getByText(/^Moved 2 copies to/).first().waitFor();await page.locator('.list-options-button:enabled').waitFor();for(const id of chosen)await page.locator(`#copy-row-${id} .copy-location`,{hasText:'Attic'}).waitFor();
 const left=(await get('storage-locations/copy-counts?include_unassigned=true')).unassigned;await mainTab(page,'Home').tap();await at('/');assert.equal(await loose(),left);
 // An edit of a new arrival: the card on Home, then the row in See all.
 const card=page.locator('.home-card').first(),name='Renamed from Home';await card.tap();await page.getByRole('button',{name:'Edit details',exact:true}).tap();await page.locator('#copy-title').fill(name);await page.getByRole('button',{name:'Save changes',exact:true}).tap();await page.locator('#record-title',{hasText:name}).waitFor();await saved(page);
 await back();await at('/');await card.locator('strong',{hasText:name}).waitFor();await seeAll(page).tap();await at('/?screen=items&sort=recent');await page.locator('.copy-row').first().locator('strong',{hasText:name}).waitFor();
 // A new item: Home, then the same list again.
 await mainTab(page,'Add').tap();await page.locator('#intake-destination').selectOption('other');await page.locator('#find-title').fill('Added between them');await page.getByRole('button',{name:'Save item',exact:true}).tap();await page.getByRole('heading',{name:'Added between them added.',exact:true}).waitFor();await saved(page);
 await back();await mainTab(page,'Home').tap();await at('/');await card.locator('strong',{hasText:'Added between them'}).waitFor();await seeAll(page).tap();await at('/?screen=items&sort=recent');await page.locator('.copy-row').first().locator('strong',{hasText:'Added between them'}).waitFor();
});

test('the item page and Add an item use the full width when opened from Home and from a list',async t=>{
 const {page,at,home,back}=await phone(t);await home();
 const shape=selector=>page.locator(selector).filter({visible:true}).first().evaluate(node=>{const box=node.getBoundingClientRect(),bar=document.querySelector('.app-frame').getBoundingClientRect();return {left:box.left,right:box.right,gap:Math.round(box.top+scrollY-bar.bottom),radius:getComputedStyle(node).borderTopLeftRadius,border:getComputedStyle(node).borderLeftWidth,wide:document.documentElement.scrollWidth};});
 const full=async selector=>{await page.evaluate(()=>scrollTo(0,0));const now=await shape(selector);assert.deepEqual([now.left,now.right,now.radius,now.border,now.wide],[0,412,'0px','0px',412],selector);return now;};
 await page.locator('.home-card').first().tap();await page.locator('#record-title').waitFor();const item=await full('.copy-inspector');await back();await at('/');await mainTab(page,'Add').tap();await page.locator('#add-find').waitFor();const add=await full('.item-intake');await back();await at('/');
 await seeAll(page).tap();await at('/?screen=items&sort=recent');await page.locator('.copy-row').first().tap();await page.locator('#record-title').waitFor();assert.deepEqual(await full('.copy-inspector'),item);await back();await at('/?screen=items&sort=recent');
 await mainTab(page,'Add').tap();await page.locator('#add-find').waitFor();assert.deepEqual(await full('.item-intake'),add);
});

test('in dark, the accent line is below the search field on Home and on lists, and below the bar everywhere else',async t=>{
 const {page,at,get,post,home}=await phone(t),now=await get('appearance'),wear=async theme=>post('appearance',{theme,expected_revision:(await get('appearance')).revision});
 await wear(now.presets.find(preset=>preset.mode==='dark'));
 // Which of the two has a line that can be seen.
 const line=()=>page.evaluate(()=>{const has=node=>{const style=getComputedStyle(node);return style.borderBottomStyle==='solid'&&parseFloat(style.borderBottomWidth)===1&&!/, 0\)$/.test(style.borderBottomColor);};
  const bar=document.querySelector('.app-frame'),field=[...document.querySelectorAll('.home-search,.list-search-band')].find(node=>node.checkVisibility());return {bar:has(bar),field:!!field&&has(field),gap:field?Math.round(field.getBoundingClientRect().top-bar.getBoundingClientRect().bottom):null};});
 const joined=async where=>{const {bar,field,gap}=await line();assert.deepEqual({bar,field,gap},{bar:false,field:true,gap:0},where);},apart=async where=>{const {bar,field}=await line();assert.deepEqual({bar,field},{bar:true,field:false},where);};
 await home();await joined('Home');await seeAll(page).tap();await at('/?screen=items&sort=recent');await joined('all items');
 await startMoving(page);await page.locator('.copy-select-control input:enabled').first().waitFor();await joined('choosing items to move');await screenBack(page).tap();await at('/?screen=items&sort=recent');
 await page.locator('.copy-row').first().tap();await page.locator('#record-title').waitFor();await apart('an item opened from a list');await page.goBack();await at('/?screen=items&sort=recent');
 await mainTab(page,'Add').tap();await page.locator('#add-find').waitFor();await apart('Add an item');await page.goBack();await at('/?screen=items&sort=recent');
 await mainTab(page,'Places').tap();await at('/?screen=locations');await apart('Places');await page.goto(base+'/?location='+seed.box.id);await page.locator('.copy-row').first().waitFor();await apart('a place, whose search field is further down');
 await page.goto(base+'/?screen=items&collection=game');await page.getByRole('heading',{name:'Nothing here yet',exact:true}).waitFor();await apart('an empty collection, which has no search field');await wear(now.default_theme);
});
