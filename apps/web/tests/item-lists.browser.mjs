// The phone's lists: items first, collections as chips, one Options sheet, and a list that grows. Run on a fresh disposable database.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {after,before,test} from 'node:test';
import {base,client,enlarge,launch} from './frame-fixture.mjs';
import {chooseView,closeOptions,filterPlace,openOptions,pressSearch,screenBack,skipSetup,sortBy,startMoving} from './journey-test-helpers.mjs';
let browser,seed;
const longTitle='Lantern Atlas of every harbour, inlet and slipway that the northern ferry company ever called at, in the order they were built';
after(()=>browser?.close());
before(async()=>{
 browser=await launch();const context=await browser.newContext(),{post,get,photo}=await client(context);await skipSetup(context.request,base);
 const file=async(source,lines)=>{const text=lines.join('\n'),response=await context.request.post(`${base}/api/v1/imports/commit?source=${source}&reviewed_sha256=${createHash('sha256').update(text).digest('hex')}`,{headers:{Origin:base,'Content-Type':'text/csv'},data:text});assert.ok(response.ok(),await response.text());};
 // 125 series of one comic, more headings than one read holds, and one long series.
 await file('clz',['Series,Issue,Publisher,Quantity,Collection Status',...Array.from({length:125},(_,n)=>`Lantern ${String(n).padStart(3,'0')},1,Test Press,1,In Collection`),...Array.from({length:60},(_,n)=>`Long run,${n+1},Test Press,1,In Collection`)]);
 await file('discogs',['Title,Artist,Format,release_id',...Array.from({length:30},(_,n)=>`Harbour album ${String(n).padStart(2,'0')},Tideline,Vinyl,${n+1}`)]);
 const room=await post('storage-locations',{name:'Long room'}),shelf=await post('storage-locations',{name:'Shelf',parent_id:room.id}),box=await post('storage-locations',{name:'Box 1',parent_id:shelf.id}),other=await post('storage-locations',{name:'Other room'}),twin=await post('storage-locations',{name:'Box 1',parent_id:other.id});
 const albums=await get('inventory?collection_type=record&limit=100&sort=title'),run=await get('inventory?q=Long%20run&limit=100&sort=title');
 const put=async(items,place)=>{for(const item of items)await post(`inventory/${item.id}/location`,{storage_location_id:place.id,expected_storage_revision:0});};
 await put(albums.slice(0,3),box);await put(albums.slice(3,5),twin);await put(albums.slice(5,6),shelf);await put(albums.slice(6,7),room);
 await photo(albums[0].id);
 const named=await post('inventory',{title:longTitle,collection_type:'movie',movie_details:{media_format:'Blu-ray'}});
 seed={room,shelf,box,twin,albums,run,named};await context.close();
});
// `Back` here is the phone's own.
async function phone(t,viewport={width:412,height:915}){
 const context=await browser.newContext({viewport,hasTouch:true,isMobile:viewport.width<760});t.after(()=>context.close());context.setDefaultTimeout(10000);
 const api=await client(context),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
 const go=async address=>{await page.goto(base+address);await page.locator('#query,.list-chip,.collection .empty,.collection .error').first().waitFor();await page.waitForLoadState('networkidle');};
 return {context,page,go,...api,at:async query=>{await page.waitForFunction(query=>location.pathname+location.search===query,query);await page.waitForTimeout(250);}};
}
const rows=page=>page.locator('.copy-row:visible'),ids=page=>page.locator('.copy-row').evaluateAll(all=>all.map(row=>row.id.replace('copy-row-','')));
const chip=(page,name)=>page.getByRole('group',{name:'Collections',exact:true}).getByRole('button',{name});
const end=(page,count)=>page.getByText(`End of the list. ${count} ${count===1?'item':'items'}.`,{exact:true});
const toEnd=async(page,count)=>{for(let n=0;n<40&&!await end(page,count).isVisible();n++){await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(100);}await end(page,count).waitFor();};
const whole=async(get,query)=>{const all=[];for(;;){const part=await get(`inventory?${query}&limit=100&offset=${all.length}`);all.push(...part.map(item=>item.id));if(part.length<100)return all;}};

test('the first item is on the first screen with six rows, in every collection and in search results',async t=>{
 const {page,go}=await phone(t);
 const seen=()=>page.evaluate(()=>{const bar=document.querySelector('.app-frame').getBoundingClientRect().bottom,end=document.querySelector('.tab-bar').getBoundingClientRect().top;
  const all=[...document.querySelectorAll('.copy-row')].map(row=>row.getBoundingClientRect());return {whole:all.filter(box=>box.top>=bar&&box.bottom<=end).length,first:all[0].top>=bar&&all[0].bottom<=end,photo:document.querySelector('.copy-thumbnail').getBoundingClientRect().toJSON(),scroll:scrollY};});
 for(const [address,least] of [['/?screen=items',6],['/?screen=items&collection=comic',4],['/?screen=items&collection=comic&show=copies',6],['/?screen=items&collection=record',6],['/?screen=items&collection=movie',1]]){
  await go(address);await rows(page).first().waitFor();const now=await seen();
  assert.equal(now.scroll,0);assert.ok(now.first&&now.whole>=least,`${address}: ${JSON.stringify(now)}`);assert.ok(now.photo.width>=72&&now.photo.height>=72);
 }
 await go('/?screen=items');await page.locator('#query').fill('Harbour album');await pressSearch(page);await end(page,30).waitFor();assert.ok((await seen()).whole>=6);
 // The photo keeps its shape inside its square.
 assert.equal(await page.locator('img.copy-thumbnail').first().evaluate(image=>getComputedStyle(image).objectFit),'contain');
});

test('collections are chips with the number of matching items, and one press clears a search',async t=>{
 const {page,go,at}=await phone(t);await go('/?screen=items');
 const names=()=>page.locator('.list-chip').allInnerTexts();
 assert.deepEqual((await names()).map(name=>name.replace(/\s+/g,' ')),['All 216','Albums 30','Comics 185','Movies 1']);
 assert.equal(await chip(page,/^All/).getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('button',{name:'Search',exact:true}).count(),0);
 await chip(page,/^Movies/).tap();await at('/?screen=items&collection=movie');assert.equal(await chip(page,/^Movies/).getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.list-chip[aria-pressed=true]').count(),1);
 // A search in one collection says how many the others have. The chosen one stays, even with none.
 await page.locator('#query').fill('Harbour album 0');await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Nothing matches',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.list-chip[aria-pressed=true]').innerText.replace(/\s+/g,' ')==='Movies 0');assert.deepEqual((await names()).map(name=>name.replace(/\s+/g,' ')),['All 10','Albums 10','Movies 0']);
 await chip(page,/^Albums/).tap();await end(page,10).waitFor();assert.equal(await page.locator('#query').inputValue(),'Harbour album 0');
 await page.getByRole('button',{name:'Clear search',exact:true}).tap();await end(page,30).waitFor();assert.equal(await page.locator('#query').inputValue(),'');assert.equal(await page.getByRole('button',{name:'Clear search',exact:true}).count(),0);
 // The counts follow the place too.
 await filterPlace(page,seed.room.id);await end(page,5).waitFor();await page.waitForFunction(()=>document.querySelector('.list-chip').innerText.replace(/\s+/g,' ')==='All 5');
});

test('one sheet holds everything else, says when something is changed, resets it, and closes with Back',async t=>{
 const {page,go,at}=await phone(t);await go('/?screen=items&collection=comic');const options=page.locator('.list-options-button'),sheet=page.getByRole('dialog',{name:'Options',exact:true});
 assert.equal((await options.innerText()).trim(),'Options');await options.tap();await sheet.waitFor();
 for(const name of ['Sort by','Group by','Place'])assert.equal(await sheet.getByLabel(name,{exact:true}).isVisible(),true,name);
 assert.equal(await sheet.getByLabel('Group by').inputValue(),'groups');for(const name of ['List','Covers','Select items to move'])assert.equal(await sheet.getByRole('button',{name,exact:true}).isVisible(),true,name);
 assert.equal(await sheet.getByRole('button',{name:'Reset',exact:true}).isDisabled(),true);
 await page.waitForTimeout(300);await page.goBack();await sheet.waitFor({state:'hidden'});await at('/?screen=items&collection=comic');assert.equal(await options.evaluate(node=>node===document.activeElement),true);
 await options.tap();await sheet.getByLabel('Sort by').selectOption('title');await sheet.getByLabel('Group by').selectOption('copies');await sheet.getByRole('button',{name:'Covers',exact:true}).tap();
 await sheet.getByRole('button',{name:'Done',exact:true}).tap();await sheet.waitFor({state:'hidden'});await at('/?screen=items&collection=comic&sort=title&view=covers&show=copies');
 assert.match(await options.innerText(),/3 changed/);assert.equal(await page.locator('.list-group').count(),0);
 // The choice of order and groups goes along to the next collection.
 await chip(page,/^Albums/).tap();await end(page,30).waitFor();assert.match(page.url(),/collection=record.*sort=title/);
 await options.tap();await sheet.getByRole('button',{name:'Reset',exact:true}).tap();await sheet.getByRole('button',{name:'Done',exact:true}).tap();await at('/?screen=items&collection=record');assert.equal((await options.innerText()).trim(),'Options');
 // A location's own list has no collections or groups.
 await go('/?location='+seed.box.id);assert.equal(await page.locator('.list-chip').count(),0);await options.tap();assert.equal(await sheet.getByLabel('Group by').count(),0);assert.equal(await sheet.getByLabel('Place',{exact:true}).count(),0);
});

test('a list grows while it is scrolled and says where it ends, with a button that does the same',async t=>{
 const {page,go,get}=await phone(t);const expected=await whole(get,'sort=title');
 await go('/?screen=items&sort=title');assert.equal(await rows(page).count(),40);assert.equal(await page.getByRole('navigation',{name:'Inventory pages'}).count(),0);
 await toEnd(page,216);assert.deepEqual(await ids(page),expected);
 // By keyboard, reading goes on with the first item that was added. Nothing scrolls into view by itself here.
 await page.addInitScript(()=>{window.IntersectionObserver=class{observe(){}disconnect(){}unobserve(){}};});
 let release;await go('/?screen=items&sort=title');const more=page.getByRole('button',{name:'Show more items',exact:true});
 await page.route('**/api/v1/inventory?*offset=39*',async route=>{await new Promise(resolve=>{release=resolve;});await route.continue();});
 await more.focus();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Loading more…',exact:true}).waitFor();assert.equal(await rows(page).count(),40);
 for(let n=0;n<50&&!release;n++)await page.waitForTimeout(40);release();await page.waitForFunction(id=>document.activeElement?.id==='copy-row-'+id,expected[40]);assert.deepEqual(await ids(page),expected.slice(0,80));
 // Covers grow too.
 await page.unroute('**/api/v1/inventory?*offset=39*');
 await go('/?screen=items&sort=title&view=covers');await more.tap();await page.waitForFunction(()=>document.querySelectorAll('.copy-row').length===80);
});

test('a failed read keeps what is shown and offers Try again, and an ended session asks for sign-in',async t=>{
 const {page,go,context}=await phone(t);await go('/?screen=items&sort=title');let fail=true;
 await page.route('**/api/v1/inventory?**',route=>fail&&!/offset=0(&|$)/.test(route.request().url())?route.fulfill({status:503,json:{detail:'Synthetic outage'}}):route.continue());
 await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));const alert=page.locator('.list-foot').getByRole('alert');await alert.filter({hasText:'Synthetic outage'}).waitFor();
 assert.equal(await rows(page).count(),40);const top=await page.evaluate(()=>scrollY);await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>scrollY),top);
 const again=alert.getByRole('button',{name:'Try again',exact:true}),box=await again.boundingBox(),bar=await page.locator('.tab-bar').boundingBox();assert.ok(box.height>=48&&box.y+box.height<=bar.y,'the way on is not behind the bar');
 fail=false;await again.tap();await page.waitForFunction(()=>document.querySelectorAll('.copy-row').length>=80);assert.equal(await alert.count(),0);
 await context.clearCookies();await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForURL(url=>url.pathname==='/login');
 // Nothing loaded at all is not an empty collection.
 const other=await phone(t);await other.page.route('**/api/v1/inventory?**',route=>route.fulfill({status:503,json:{detail:'Synthetic outage'}}));await other.go('/?screen=items&collection=record');
 await other.page.getByRole('alert').filter({hasText:'Synthetic outage'}).waitFor();assert.equal(await other.page.getByRole('heading',{name:/Nothing here yet|Nothing matches|No items yet/}).count(),0);
});

test('items added or moved while a list grows leave no gap and no second copy of a row',async t=>{
 const {page,go,get,post}=await phone(t),place=await post('storage-locations',{name:'Passing room'});
 const move=async(item,to)=>{const now=await get('inventory/'+item.id);await post(`inventory/${item.id}/location`,{storage_location_id:to,expected_storage_revision:now.storage_revision});};
 for(const item of seed.run)await move(item,place.id);
 const query='sort=title&storage_location_id='+place.id;await go('/?screen=items&sort=title&storage='+place.id);assert.equal(await rows(page).count(),40);
 // Two that were shown leave, and one arrives before them, so every later item is one place earlier.
 const shown=await ids(page);await move({id:shown[3]},null);await move({id:shown[30]},null);await move(await post('inventory',{title:'Aaa arriving item',collection_type:'other'}),place.id);
 const expected=await whole(get,query);assert.equal(expected.length,59);await toEnd(page,59);assert.deepEqual(await ids(page),expected);assert.equal(new Set(expected).size,59);
});

test('Back returns to the same place far down a list, and a reload keeps its filters',async t=>{
 const {page,go,at}=await phone(t),address='/?screen=items&collection=comic&sort=title&show=copies';await go(address);
 while(await rows(page).count()<150){await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(100);}
 const wanted=rows(page).nth(140),id=await wanted.getAttribute('id');await wanted.scrollIntoViewIfNeeded();await page.waitForTimeout(200);const top=await page.evaluate(()=>scrollY);assert.ok(top>8000,String(top));
 await wanted.tap();await page.locator('#record-title').waitFor();await page.goBack();await at(address);await page.waitForFunction(top=>Math.abs(scrollY-top)<3,top);assert.equal(await page.evaluate(()=>document.activeElement.id),id);
 // Another list, another item in it, and back twice.
 await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(150);await page.evaluate(top=>scrollTo(0,top),top);await page.waitForTimeout(250);
 await page.getByRole('button',{name:'Places',exact:true}).tap();await at('/?screen=locations');await page.goBack();await at(address);await page.waitForFunction(top=>Math.abs(scrollY-top)<3,top);assert.ok(await page.locator('#'+id).isVisible());
 await page.reload();await rows(page).nth(20).waitFor();await at(address);assert.equal(await chip(page,/^Comics/).getAttribute('aria-pressed'),'true');
});

test('groups show their items under headings with full counts, and one group can be opened',async t=>{
 const {page,go,at,get}=await phone(t);await go('/?screen=items&collection=comic');
 // Comics start in their series.
 const heading=name=>page.getByRole('heading',{name,exact:true});await heading('Lantern 000 1 item').waitFor();
 await toEnd(page,185);await heading('Long run 60 items').waitFor();assert.deepEqual(await ids(page),await whole(get,'collection_type=comic&group_order=type'));
 assert.equal(await page.locator('.list-group').count(),126);assert.equal(await page.locator('.list-group-count').count(),126,'more headings than one read holds');
 await heading('Long run 60 items').getByRole('button').tap();await page.locator('#list-group-title:focus').waitFor();assert.equal(await page.locator('#list-group-title').innerText(),'Long run');await toEnd(page,60);
 await page.goBack();await at('/?screen=items&collection=comic');await heading('Long run 60 items').waitFor();assert.ok(await page.evaluate(()=>scrollY)>5000,'the headings are where they were');
 // A heading read halfway already has its whole count, and none when the count is not known.
 await page.route('**/api/v1/collection-groups?**',route=>/split_custom/.test(route.request().url())?route.continue():route.fulfill({status:503,json:{detail:'Synthetic outage'}}));
 await go('/?screen=items&collection=comic');await page.getByRole('alert').filter({hasText:'The number of items in each group could not be loaded.'}).waitFor();await heading('Lantern 000').waitFor();assert.equal(await page.locator('.list-group-count').count(),0);
 await page.unroute('**/api/v1/collection-groups?**');await page.getByRole('button',{name:'Try again',exact:true}).tap();await heading('Lantern 000 1 item').waitFor();
 // Results are one list until groups are asked for.
 await page.locator('#query').fill('Long');await pressSearch(page);await end(page,60).waitFor({state:'attached'}).catch(()=>{});await page.waitForFunction(()=>!document.querySelector('.list-group'));
});

test('grouping by place tells two boxes with one name apart and names items without a place',async t=>{
 const {page,go,get}=await phone(t);await go('/?screen=items&collection=record');assert.equal(await page.locator('.list-group').count(),0);await chooseView(page,'place');await end(page,30).waitFor();
 const heads=await page.locator('.list-group').allInnerTexts();assert.deepEqual(heads.map(text=>text.replace(/\s+/g,' ')),['Box 1 In Long room / Shelf 3 items','Box 1 In Other room 2 items','Long room 1 item','Shelf In Long room 1 item','No place yet 23 items'].sort((a,b)=>heads.findIndex(h=>h.replace(/\s+/g,' ')===a)-heads.findIndex(h=>h.replace(/\s+/g,' ')===b)));
 assert.equal(heads.at(-1).replace(/\s+/g,' '),'No place yet 23 items');assert.deepEqual(await ids(page),await whole(get,'collection_type=record&group_order=place'));
 const label=rows(page).last().locator('.copy-location');assert.equal(await label.innerText(),'No place yet');
 // A reload keeps the choice, which is in the address, and a group opened from it.
 assert.match(page.url(),/show=place/);await page.locator('.list-group button',{hasText:'In Other room'}).tap();await end(page,2).waitFor();await page.reload();await end(page,2).waitFor();assert.equal(await page.locator('#list-group-title').innerText(),'Box 1');await page.getByText('In Other room',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Show all places',exact:true}).tap();await end(page,30).waitFor();
});

test('a place includes everything inside it, while its own page counts what is directly there',async t=>{
 const {page,go}=await phone(t);await go('/?screen=items');await filterPlace(page,seed.room.id);await end(page,5).waitFor();
 assert.deepEqual(new Set(await rows(page).locator('.copy-location').allInnerTexts()),new Set(['Box 1','Shelf','Long room']));
 await go('/?location='+seed.room.id);await page.getByText('1 item directly here',{exact:true}).waitFor();assert.equal(await rows(page).count(),1);
});

test('old addresses with a page number or an open group still open their list',async t=>{
 const {page,go,at}=await phone(t);await go('/?screen=items&collection=record&page=2');await end(page,30).waitFor();await at('/?screen=items&collection=record');assert.equal(await rows(page).count(),30);
 // The code in the address of an open group is unchanged, so an address from before this change names the same group.
 await go('/?screen=items&collection=comic&show=groups');await toEnd(page,185);await page.locator('.list-group button',{hasText:'Long run'}).tap();await page.waitForFunction(()=>/group=/.test(location.search));const code=new URL(page.url()).searchParams.get('group');
 await go(`/?screen=items&collection=comic&show=groups&groups=2&group=${code}&groupitems=2`);await page.locator('#list-group-title',{hasText:'Long run'}).waitFor();await toEnd(page,60);
 await go('/?screen=items&collection=comic&show=groups&group=zzzzzz');await page.getByRole('heading',{name:'Nothing in this group now',exact:true}).waitFor();await page.getByRole('button',{name:'Show all series',exact:true}).tap();await page.getByRole('heading',{name:'Lantern 000 1 item',exact:true}).waitFor();
 // Home's search opens its results here.
 await go('/?screen=items&searched=1');await page.getByText('Search words are not kept in the address.',{exact:false}).waitFor();
});

test('an empty collection offers nothing to search, sort or select, and says something else than a search without results',async t=>{
 const {page,go}=await phone(t);await go('/?screen=items&collection=game');await page.getByRole('heading',{name:'Nothing here yet',exact:true}).waitFor();
 assert.equal(await page.locator('#query').count(),0);assert.equal(await page.locator('.list-options-button').count(),0);await chip(page,/^All/).tap();await rows(page).first().waitFor();
 await page.locator('#query').fill('no such thing');await pressSearch(page);await page.getByRole('heading',{name:'Nothing matches',exact:true}).waitFor();await page.getByText('Clear the search to see more items.',{exact:true}).waitFor();
});

test('long names wrap in full beside the photo, at normal and 150% text',async t=>{
 const {page,go}=await phone(t);await go('/?screen=items&collection=movie');
 for(const text of [100,150]){await enlarge(page,text);const title=page.locator(`#copy-row-${seed.named.id} strong`);assert.equal(await title.innerText(),longTitle);
  assert.ok(await title.evaluate(node=>node.scrollHeight<=node.clientHeight+1&&node.scrollWidth<=node.clientWidth+1&&getComputedStyle(node).webkitLineClamp==='none'));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
});

test('choosing items to move keeps the search, place and groups, and returns to the same place in the list',async t=>{
 const {page,go,get}=await phone(t);await go('/?screen=items&collection=record');await chooseView(page,'place');await filterPlace(page,seed.room.id);await page.locator('#query').fill('Harbour');await pressSearch(page);await end(page,5).waitFor();
 const list=page.url();await startMoving(page);await page.getByRole('region',{name:'Move selected copies',exact:true}).waitFor();assert.equal(await page.evaluate(()=>scrollY),0);
 assert.equal(await page.locator('#query').inputValue(),'Harbour');assert.equal(await rows(page).count(),5);await page.getByRole('button',{name:'Cancel selection',exact:true}).tap();await end(page,5).waitFor();assert.equal(page.url(),list);assert.equal(await page.locator('#query').inputValue(),'Harbour');assert.equal(await page.locator('.list-group').count(),4-1);
 // And after a move.
 await startMoving(page);await page.locator('.copy-select-control input:enabled').first().waitFor();const id=(await ids(page))[0];await page.locator('li',{has:page.locator('#copy-row-'+id)}).getByRole('checkbox').check();await page.getByLabel('Move selected copies to',{exact:true}).selectOption(seed.shelf.id);
 await page.getByRole('button',{name:'Review move',exact:true}).tap();await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();await page.getByRole('button',{name:'Move 1 copy',exact:true}).tap();
 await page.getByText(/^Moved 1 copy to/).first().waitFor();await end(page,5).waitFor();assert.equal(page.url(),list);assert.equal((await get('inventory/'+id)).storage_location_id,seed.shelf.id);
 // Choosing starts at the top of the list, and Cancel returns to where Options was pressed.
 await go('/?screen=items&sort=title');await page.evaluate(()=>scrollTo(0,60));await page.waitForTimeout(400);const top=await page.evaluate(()=>scrollY);await startMoving(page);await page.waitForFunction(()=>scrollY===0);await page.getByRole('button',{name:'Cancel selection',exact:true}).tap();await page.waitForFunction(top=>Math.abs(scrollY-top)<3,top);
});

test('a wide window keeps its pages and controls, with the bigger photos and the place labels',async t=>{
 const {page,go}=await phone(t,{width:1440,height:900});await go('/?screen=items&collection=record&show=copies');await page.getByText('Page 1',{exact:true}).waitFor();assert.equal(await rows(page).count(),20);
 for(const name of ['Search','List','Covers','Select items to move','Next'])assert.equal(await page.getByRole('button',{name,exact:true}).isVisible(),true,name);assert.equal(await page.locator('.list-options-button,.list-chip').count(),0);
 assert.equal((await page.locator('.copy-thumbnail').first().boundingBox()).width,72);
 await page.getByLabel('Browse view').selectOption('place');await page.getByRole('button',{name:/^Long room \/ Shelf \/ Box 1/}).click();await page.locator('.collection-group-members .copy-row').nth(1).waitFor();
});

// Items of their own in a place of their own. `late` moves this page's clock on, so a list counts as older.
async function room(t,{count=90,sort='title',name='Tide'}={}){
 const it=await phone(t),{post,get,page}=it,tag=name+' '+Math.random().toString(36).slice(2,7),place=await post('storage-locations',{name:tag});
 const add=async title=>{const item=await post('inventory',{title,collection_type:'other'});await put(item,place.id);return item;};
 const put=async(item,to)=>{const now=await get('inventory/'+item.id);await post(`inventory/${item.id}/location`,{storage_location_id:to,expected_storage_revision:now.storage_revision});};
 const rename=async(item,title)=>{const now=await get('inventory/'+item.id);await post(`inventory/${item.id}/details`,{title,edition_label:null,expected_details_revision:now.details_revision,expected_identification_revision:now.identification_revision});};
 const items=[];for(let n=0;n<count;n+=10)items.push(...await Promise.all(Array.from({length:Math.min(10,count-n)},(_,at)=>add(`${tag} ${String(n+at).padStart(3,'0')}`))));
 await page.addInitScript(()=>{const real=Date.now.bind(Date);window.later=0;Date.now=()=>real()+window.later;});
 const query=`sort=${sort}&storage_location_id=${place.id}`,address=`/?screen=items&storage=${place.id}&sort=${sort}`;
 return {...it,tag,place,items,add,put,rename,address,all:()=>whole(get,query),late:seconds=>page.evaluate(ms=>{window.later+=ms;},seconds*1000),
  back:()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))),news:page.locator('.list-news',{hasText:'The list changed and is up to date now.'})};
}
const same=(page,wanted)=>page.waitForFunction(wanted=>{const all=[...document.querySelectorAll('.copy-row')].map(row=>row.id.slice(9));return all.length===wanted.length&&all.every((id,at)=>id===wanted[at]);},wanted);
const topOf=(page,id)=>page.locator('#copy-row-'+id).evaluate(row=>row.getBoundingClientRect().top);

test('choosing items keeps the loaded rows, unselectable, while its page is read and when that read fails',async t=>{
 const {page,go,get}=await phone(t);await go('/?screen=items&sort=title');const shown=(await ids(page)).slice(0,20),first=await whole(get,'sort=title');let mode='slow',release;
 await page.route('**/api/v1/inventory?limit=21&**',async route=>{if(mode==='slow')await new Promise(resolve=>{release=resolve;});if(mode==='fail')return route.fulfill({status:503,json:{detail:'Synthetic outage'}});await route.continue().catch(()=>{});});
 // No moment without rows, looked at on every frame.
 await page.evaluate(()=>{window.fewest=1e9;const look=()=>{window.fewest=Math.min(window.fewest,document.querySelectorAll('.copy-row').length);window.looking=requestAnimationFrame(look);};look();});
 const boxes=page.locator('.copy-select-control input'),region=page.getByRole('region',{name:'Move selected copies',exact:true});
 await startMoving(page);await region.waitFor();for(let n=0;n<50&&!release;n++)await page.waitForTimeout(40);
 assert.deepEqual(await ids(page),shown);assert.equal(await boxes.count(),20);assert.equal(await page.locator('.copy-select-control input:enabled').count(),0);assert.equal(await region.locator('.copy-row:enabled').count(),0);
 assert.equal(await page.getByRole('button',{name:'Select all copies on this page',exact:true}).isDisabled(),true);await page.getByText('Loading items…',{exact:true}).waitFor();
 // Pressing a row all the same chooses nothing, and the row under the press does not move when the page arrives.
 const top=await topOf(page,shown[2]);await boxes.nth(2).dispatchEvent('click');await boxes.nth(2).tap({force:true});
 // A row that changed place meanwhile: what can be chosen is what the page of the selection says.
 mode='open';release();await page.locator('.copy-select-control input:enabled').first().waitFor();assert.deepEqual(await ids(page),first.slice(0,20));assert.equal(await topOf(page,shown[2]),top);
 await page.getByRole('heading',{name:'0 copies selected',exact:true}).waitFor();await boxes.nth(2).check();await page.getByRole('heading',{name:'1 copy selected',exact:true}).waitFor();
 await page.getByRole('button',{name:'Cancel selection',exact:true}).tap();await page.locator('.list-options-button').waitFor();assert.ok(await page.evaluate(()=>window.fewest)>=20,'the rows never went away');
 // A failed read says so and keeps the rows. Both Cancel and Try again work.
 mode='fail';await startMoving(page);const alert=page.getByRole('alert').filter({hasText:'Synthetic outage'});await alert.waitFor();assert.deepEqual(await ids(page),shown);assert.equal(await page.locator('.copy-select-control input:enabled').count(),0);
 await page.getByRole('button',{name:'Cancel selection',exact:true}).tap();await page.locator('.list-options-button:focus').waitFor();await startMoving(page);await alert.waitFor();
 mode='open';await alert.getByRole('button',{name:'Try again',exact:true}).tap();await page.locator('.copy-select-control input:enabled').first().waitFor();assert.equal(await alert.count(),0);assert.deepEqual(await ids(page),shown);
});

test('a page of the selection that differs from the kept rows is the one that can be chosen from',async t=>{
 const {page,go,address,items,put}=await room(t,{count:30});await go(address);let release;
 await page.route('**/api/v1/inventory?limit=21&**',async route=>{await new Promise(resolve=>{release=resolve;});await route.continue();});
 await put(items[0],null);await startMoving(page);for(let n=0;n<50&&!release;n++)await page.waitForTimeout(40);assert.equal((await ids(page))[0],items[0].id,'the kept row');await page.locator('.copy-select-control input').first().dispatchEvent('click');
 release();await page.locator('.copy-select-control input:enabled').first().waitFor();assert.deepEqual(await ids(page),items.slice(1,21).map(item=>item.id));await page.getByRole('heading',{name:'0 copies selected',exact:true}).waitFor();
});

test('a series or artist heading never shows the name of a place, while its count is slow or fails',async t=>{
 const {page,go,get,post}=await phone(t),place=await post('storage-locations',{name:'Heading box'});
 for(const item of (await get('inventory?q=Lantern%20000&limit=5')).filter(item=>item.collection_type==='comic'))await post(`inventory/${item.id}/location`,{storage_location_id:place.id,expected_storage_revision:item.storage_revision});
 let mode='slow';const waiting=[];
 await page.route('**/api/v1/collection-groups?**',async route=>{if(/split_custom/.test(route.request().url()))return route.continue();if(mode==='slow')await new Promise(resolve=>waiting.push(resolve));return mode==='open'?route.continue().catch(()=>{}):route.fulfill({status:503,json:{detail:'Synthetic outage'}}).catch(()=>{});});
 const lists=[['/?screen=items&collection=comic','Lantern 000'],['/?screen=items&collection=record&show=groups','Tideline']];
 for(const [address,name] of lists)for(const way of ['slow','fail']){
  mode=way;await go(address).catch(()=>{});await rows(page).first().waitFor();await page.getByRole('heading',{name,exact:true}).waitFor();
  if(way==='fail')await page.getByRole('alert').filter({hasText:'The number of items in each group could not be loaded.'}).waitFor();
  const stored=await rows(page).first().locator('.copy-location[data-placed=true]').innerText();assert.equal(await page.locator('.list-group',{hasText:stored}).count(),0);assert.equal(await page.locator('.list-group-count').count(),0);
  await page.locator('.list-group button',{hasText:name}).tap();await page.waitForFunction(name=>document.querySelector('#list-group-title')?.innerText===name,name);assert.equal(await page.locator('.list-scope',{hasText:'item'}).count(),0);
  await rows(page).first().waitFor();assert.equal(await page.locator('#list-group-title').innerText(),name);
 }
 // A place still has its own name at once.
 mode='fail';await go('/?screen=items&collection=record&show=place');await page.getByRole('heading',{name:'Box 1',exact:true}).first().waitFor();
 mode='open';for(const resolve of waiting)resolve();await go('/?screen=items&collection=comic');await page.getByRole('heading',{name:'Lantern 000 1 item',exact:true}).waitFor();
});

test('one item replaced by another before the last one read is found when more is loaded a minute later',async t=>{
 const {page,go,get,address,items,put,add,tag,late,all,news}=await room(t);await go(address);assert.equal(await rows(page).count(),40);
 // As many leave as arrive, before the item that the next read starts from.
 await put(items[3],null);const arrived=await add(tag+' 004b');await late(61);
 const wanted=rows(page).nth(20),id=(await wanted.getAttribute('id')).slice(9);await wanted.scrollIntoViewIfNeeded();
 await toEnd(page,90);const expected=await all();assert.deepEqual(await ids(page),expected);assert.ok(expected.includes(arrived.id)&&!expected.includes(items[3].id));
 assert.equal(new Set(expected).size,90);assert.ok(expected.includes(id));assert.equal(await news.count(),1);await news.waitFor({state:'detached',timeout:9000});
});

test('items that change order before the last one read are found, and an unchanged list says nothing and reads no more than it needs',async t=>{
 const {page,go,address,items,rename,tag,late,all,news}=await room(t);const reads=[];page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/v1/inventory')reads.push(url.searchParams.get('offset'));});
 await go(address);reads.length=0;await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForFunction(()=>document.querySelectorAll('.copy-row').length>=80);assert.equal(reads[0],'39','a list that was read just now is not read again');
 await go(address);reads.length=0;await late(61);await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForFunction(()=>document.querySelectorAll('.copy-row').length>=80);assert.equal(reads[0],'0');await page.waitForTimeout(300);assert.equal(await news.count(),0,'nothing changed');
 await go(address);await rename(items[5],tag+' 012b');await late(61);await toEnd(page,90);assert.deepEqual(await ids(page),await all());assert.equal(await news.count(),1);assert.equal(await page.locator('#copy-row-'+items[5].id+' strong').innerText(),tag+' 012b');
});

test('returning to the app reads the list again, keeps the reader where they were, and waits for a finger',async t=>{
 const {page,context,go,address,items,put,add,tag,late,all,back,news}=await room(t);const reads=[];page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/v1/inventory')reads.push(url.searchParams.get('offset'));});
 await go(address);await toEnd(page,90);await page.locator('#copy-row-'+items[50].id).evaluate(row=>row.scrollIntoView({block:'center'}));await page.waitForTimeout(400);
 // Checked moments ago.
 reads.length=0;await back();await page.waitForTimeout(400);assert.deepEqual(reads,[]);
 await put(items[3],null);await put(items[8],null);await add(tag+' 004b');await late(11);const top=await topOf(page,items[50].id);
 // A finger is on the page when the answer comes.
 const cdp=await context.newCDPSession(page),box=await page.locator('#copy-row-'+items[50].id).boundingBox(),answered=page.waitForResponse(response=>/inventory\?.*offset=0/.test(response.url()));
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:200,y:box.y+20}]});await back();await answered;await page.waitForTimeout(700);assert.ok((await ids(page)).includes(items[3].id),'nothing changes under the finger');assert.equal(await news.count(),0);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});const expected=await all();await same(page,expected);
 assert.ok(Math.abs(await topOf(page,items[50].id)-top)<2,`${top} became ${await topOf(page,items[50].id)}`);await news.waitFor();
 const say=await news.boundingBox(),bar=await page.locator('.tab-bar').boundingBox();assert.ok(say.y+say.height<=bar.y);assert.match(await page.locator('.list-chip').first().innerText(),/89/);assert.equal(await end(page,89).count(),1);
 // The item at the top of the screen leaves too.
 await put(items[50],null);const next=await topOf(page,items[51].id);await late(11);await back();await same(page,await all());assert.ok(Math.abs(await topOf(page,items[51].id)-next)<100);
});

test('a list under an open item is read again when it is shown, at the same place',async t=>{
 const {page,go,address,items,put,late,all,back,at}=await room(t);await go(address);await toEnd(page,90);const row=page.locator('#copy-row-'+items[60].id);await row.evaluate(row=>row.scrollIntoView({block:'center'}));await page.waitForTimeout(400);const top=await topOf(page,items[60].id);
 await row.tap();await page.locator('#record-title').waitFor();await put(items[3],null);await late(11);await back();await page.waitForTimeout(300);
 await page.goBack();await at(address);await same(page,await all());assert.ok(Math.abs(await topOf(page,items[60].id)-top)<2);
 // An answer that comes just as an item opens waits for the list too.
 await put(items[4],null);await late(11);let release;await page.route('**/api/v1/inventory?**',async route=>{const answer=await route.fetch();await new Promise(resolve=>{release=resolve;});await route.fulfill({response:answer});},{times:1});
 await back();for(let n=0;n<100&&!release;n++)await page.waitForTimeout(40);const now=await topOf(page,items[60].id);await row.tap();await page.locator('#record-title').waitFor();release();await page.waitForTimeout(500);
 await page.goBack();await at(address);await same(page,await all());assert.ok(Math.abs(await topOf(page,items[60].id)-now)<2);
});

test('a failed check keeps the rows and offers Try again',async t=>{
 const {page,go,address,items,put,late,all,back,news}=await room(t,{count:50});await go(address);const before=await ids(page);await put(items[3],null);let fail=true;
 await page.route('**/api/v1/inventory?**',route=>fail?route.fulfill({status:503,json:{detail:'Synthetic outage'}}):route.continue());
 await late(11);await back();const alert=page.locator('.list-foot').getByRole('alert').filter({hasText:'This list could not be checked for changes. Synthetic outage'});await alert.waitFor();assert.deepEqual(await ids(page),before);assert.equal(await news.count(),0);
 const again=alert.getByRole('button',{name:'Try again',exact:true}),box=await again.boundingBox();assert.ok(box.y>=0&&box.y+box.height<=(await page.locator('.tab-bar').boundingBox()).y,'on screen from the top of the list');
 fail=false;await again.tap();await page.waitForFunction(id=>!document.getElementById('copy-row-'+id),items[3].id);assert.equal(await alert.count(),0);await news.waitFor();
 // The message gives way to a failure, and what is shown can still be chosen from.
 fail=true;await late(11);await back();await alert.waitFor();assert.equal(await news.count(),0);await openOptions(page);assert.equal(await page.getByRole('button',{name:'Select items to move',exact:true}).isEnabled(),true);await closeOptions(page);
 fail=false;await again.tap();await page.waitForFunction(()=>!document.querySelector('.list-foot [role=alert]'));await toEnd(page,49);assert.deepEqual(await ids(page),await all());
});

test('a check that answers after the search, the order or the place has changed is dropped',async t=>{
 const {page,go,get,address,items,place,tag,put,late,back,news}=await room(t,{count:50});
 const changes={search:async()=>{await page.locator('#query').fill(tag+' 01');await pressSearch(page);return whole(get,`q=${encodeURIComponent(tag+' 01')}&sort=title&storage_location_id=${place.id}`);},
  sort:async()=>{await sortBy(page,'recent');return (await whole(get,`sort=recent&storage_location_id=${place.id}`)).slice(0,40);},
  place:async()=>{await filterPlace(page,seed.room.id);return whole(get,`sort=title&include_nested=true&storage_location_id=${seed.room.id}`);}};
 for(const [at,[name,change]] of Object.entries(changes).entries()){
  await go(address);let release,held=0;const slow=async route=>{const url=new URL(route.request().url());if(held||url.searchParams.get('offset')!=='0')return route.continue();held++;const answer=await route.fetch().catch(()=>null);await new Promise(resolve=>{release=resolve;});if(answer)await route.fulfill({response:answer}).catch(()=>{});};
  await put(items[20+at],null);await page.route('**/api/v1/inventory?**',slow);await late(11);await back();for(let n=0;n<100&&!release;n++)await page.waitForTimeout(40);assert.ok(release,name);
  const wanted=await change();await same(page,wanted);release();await page.waitForTimeout(500);assert.deepEqual(await ids(page),wanted,name);assert.equal(await news.count(),0,name);await page.unroute('**/api/v1/inventory?**',slow);
 }
});

test('a change made here shows at once and is not announced as news',async t=>{
 const {page,go,address,items,tag,all,news,at}=await room(t,{count:50});await go(address);await page.locator('#copy-row-'+items[2].id).tap();await page.locator('#record-title').waitFor();
 await page.getByRole('button',{name:'Edit details',exact:true}).click();await page.locator('#copy-title').fill(tag+' 002 renamed');await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.locator('#record-title',{hasText:'renamed'}).waitFor();
 await page.goBack();await at(address);await page.locator('#copy-row-'+items[2].id+' strong',{hasText:'002 renamed'}).waitFor({timeout:3000});await page.waitForTimeout(400);assert.equal(await news.count(),0);assert.deepEqual(await ids(page),(await all()).slice(0,40));
});

test('a keyboard user sees where they are in the Options sheet and at the foot of a list, in light and dark',async t=>{
 const {page,go,get,post}=await phone(t),now=await get('appearance');
 const ring=locator=>locator.evaluate(node=>{const style=getComputedStyle(node),light=color=>{const [r,g,b]=color.match(/[\d.]+/g).map(Number).map(value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;});return .2126*r+.7152*g+.0722*b;};
  let under=node;while(/, 0\)$|transparent/.test(getComputedStyle(under).backgroundColor))under=under.parentElement;const [a,b]=[light(style.outlineColor),light(getComputedStyle(under).backgroundColor)].sort((x,y)=>y-x);return {focused:node===document.activeElement,style:style.outlineStyle,width:parseFloat(style.outlineWidth),contrast:(a+.05)/(b+.05)};});
 for(const theme of [now.default_theme,now.presets.find(preset=>preset.mode==='dark')]){
  await post('appearance',{theme,expected_revision:(await get('appearance')).revision});await go('/?screen=items&sort=title');
  await page.locator('.list-options-button').focus();await page.keyboard.press('Enter');await page.locator('#list-options-title:focus').waitFor();
  let seen=await ring(page.locator('#list-options-title'));assert.ok(seen.style!=='none'&&seen.width>=2&&seen.contrast>=3,JSON.stringify([theme.mode,seen]));await page.keyboard.press('Escape');
  await page.route('**/api/v1/inventory?**',route=>/offset=0(&|$)/.test(route.request().url())?route.continue():route.fulfill({status:503,json:{detail:'Synthetic outage'}}));await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
  const again=page.locator('.list-foot').getByRole('button',{name:'Try again',exact:true});await again.focus();await page.keyboard.press('Enter');await page.locator('.list-foot:focus').waitFor();
  seen=await ring(page.locator('.list-foot'));assert.ok(seen.focused&&seen.style!=='none'&&seen.width>=2&&seen.contrast>=3,JSON.stringify([theme.mode,seen]));await page.unroute('**/api/v1/inventory?**');
 }
 await post('appearance',{theme:now.default_theme,expected_revision:(await get('appearance')).revision});
});

test('grouped comics fill the first screen, with one issue in each series and with several',async t=>{
 const {page,go,post}=await phone(t),place=await post('storage-locations',{name:'Comic wall'});
 for(let series=0;series<4;series++)for(let issue=1;issue<=3;issue++){const comic=await post('inventory',{title:'Sounding '+series,collection_type:'comic',comic_details:{issue_number:String(issue),publisher:'Test Press'}});await post(`inventory/${comic.id}/location`,{storage_location_id:place.id,expected_storage_revision:0});}
 const seen=()=>page.evaluate(()=>{const end=document.querySelector('.tab-bar').getBoundingClientRect().top;return {whole:[...document.querySelectorAll('.copy-row')].filter(row=>row.getBoundingClientRect().bottom<=end).length,titles:[...document.querySelectorAll('.copy-row strong')].filter(title=>title.getBoundingClientRect().bottom<=end).length};});
 // A heading for every item takes the room of two rows: 48px, 72px and 8px between them leave space for four, and the title of the fifth.
 await go('/?screen=items&collection=comic');let now=await seen();assert.ok(now.whole>=4&&now.titles>=5,JSON.stringify(now));t.diagnostic('one issue in each series: '+JSON.stringify(now));
 await go('/?screen=items&collection=comic&storage='+place.id);await page.getByRole('heading',{name:'Sounding 0 3 items',exact:true}).waitFor();now=await seen();assert.ok(now.whole>=6,JSON.stringify(now));t.diagnostic('three issues in each series: '+JSON.stringify(now));
});

test('turning the phone leaves no control that does nothing',async t=>{
 const {page,go}=await phone(t);await go('/?screen=items&sort=title');await openOptions(page);await page.setViewportSize({width:915,height:412});
 await page.getByRole('dialog').waitFor({state:'detached'});await page.locator('#collection-title:focus').waitFor();assert.equal(await page.locator('.list-options-button').count(),0);
 await startMoving(page);await page.locator('.copy-select-control input:enabled').first().check();await page.setViewportSize({width:412,height:915});await page.locator('.list-options-button').waitFor();
 await page.getByRole('heading',{name:'1 copy selected',exact:true}).waitFor();await page.getByRole('button',{name:'Cancel selection',exact:true}).tap();await page.locator('.list-options-button').waitFor();await openOptions(page);await page.getByRole('dialog',{name:'Options',exact:true}).waitFor();
});

// Group headings and collection counts as the page shows them and as the API has them, for a list that is all loaded.
const headings=page=>page.locator('.list-group').evaluateAll(all=>all.map(head=>[head.querySelector('strong').innerText,head.querySelector('.list-group-count')?.innerText??null]));
const wantedHeadings=async(get,query)=>{const all=[];for(;;){const part=await get(`collection-groups?limit=100&offset=${all.length}&${query}`);all.push(...part.map(group=>[group.label??'No place yet',`${group.copy_count} ${group.copy_count===1?'item':'items'}`]));if(part.length%100||!part.length)return all;}};
async function grouped(t,by){
 const it=await room(t,{count:0,name:'Depth'}),{page,post,put,place,tag}=it;
 // 105 headings that are the only ones here, and a first one with enough items to fill the first read.
 const name=n=>`${tag} ${String(n).padStart(3,'0')}`,boxes=[];
 if(by==='place')for(let n=0;n<105;n+=15)boxes.push(...await Promise.all(Array.from({length:15},(_,at)=>post('storage-locations',{name:name(n+at),parent_id:place.id}))));
 const comic=(title,issue)=>({title,collection_type:'comic',comic_details:{issue_number:String(issue),publisher:'Test Press'}});
 const add=async(n,issue)=>{const item=await post('inventory',comic(by==='place'?`${name(n)} issue ${issue}`:name(n),issue));await put(item,by==='place'?boxes[n].id:place.id);return item;};
 for(let n=0;n<105;n+=15)await Promise.all(Array.from({length:15},(_,at)=>add(n+at,1)));
 for(let issue=2;issue<=50;issue+=7)await Promise.all(Array.from({length:7},(_,at)=>add(0,issue+at)));
 const total=154,query=`collection_type=comic&include_nested=true&storage_location_id=${place.id}${by==='place'?'&group_by=place':''}`;
 // A heading that comes before all others moves every later one on by one.
 const early=async()=>{const title='Aaa '+tag,item=await post('inventory',comic(title,1));await put(item,by==='place'?(await post('storage-locations',{name:title,parent_id:place.id})).id:place.id);};
 const reads=[],state={fail:false};
 await page.route('**/api/v1/collection-groups?**',route=>{const url=new URL(route.request().url());if(url.searchParams.has('split_custom'))return route.continue();reads.push(url.searchParams.get('offset'));return state.fail?route.fulfill({status:503,json:{detail:'Synthetic outage'}}):route.continue();});
 return {...it,add,early,total,reads,state,name,address:`/?screen=items&collection=comic&storage=${place.id}${by==='place'?'&show=place':''}`,wanted:()=>wantedHeadings(it.get,query),
  alert:page.getByRole('alert').filter({hasText:'The number of items in each group could not be loaded. Synthetic outage'}),
  // The list itself is read again and changes; only the headings fail.
  outage:async()=>{state.fail=true;await it.late(11);await it.back();}};
}
for(const by of ['type','place'])test(`a failed refresh keeps the headings and counts of groups by ${by}, and Try again reads all of them afresh`,async t=>{
 const {page,go,address,add,early,total,reads,state,name,wanted,alert,outage,late,back}=await grouped(t,by);
 await go(address);await toEnd(page,total);const before=await wanted();await page.waitForFunction(count=>document.querySelectorAll('.list-group-count').length===count,105);assert.deepEqual(await headings(page),before);
 // One more item under a heading, and a new heading before the first.
 await add(2,2);await early();await outage();await alert.waitFor();await toEnd(page,total+2);
 const shown=await headings(page);assert.deepEqual(shown.slice(1),before,'the earlier headings and counts stay');assert.equal(shown[0][1],null,'a heading that was never counted has no number');
 state.fail=false;reads.length=0;await alert.getByRole('button',{name:'Try again',exact:true}).tap();await alert.waitFor({state:'detached'});
 const after=await wanted();assert.equal(after.length,106);assert.deepEqual(after.find(([label])=>label===name(2)),[name(2),'2 items']);assert.deepEqual(await headings(page),after);assert.deepEqual(reads,['0','100'],'one reading from the start');
 // The next refresh does the same without a press.
 await add(104,2);await outage();await alert.waitFor();assert.deepEqual((await headings(page)).at(-1),[name(104),'1 item']);
 state.fail=false;reads.length=0;await late(11);await back();await alert.waitFor({state:'detached'});assert.deepEqual(await headings(page),await wanted());assert.deepEqual(reads,['0','100']);
 // Inside one group a number that could not be checked says so too.
 await outage();await alert.waitFor();await page.locator('.list-group button',{hasText:name(2)}).tap();await page.locator('#list-group-title',{hasText:name(2)}).waitFor();await page.locator('.list-scope').getByText('2 items',{exact:true}).waitFor();assert.equal(await alert.count(),1);
 // The items of the opened group lead to one more try, which fails as well.
 await end(page,2).waitFor();await page.waitForTimeout(400);state.fail=false;await alert.getByRole('button',{name:'Try again',exact:true}).tap();await alert.waitFor({state:'detached'});await page.locator('.list-scope').getByText('2 items',{exact:true}).waitFor();
});

for(const by of ['type','place'])test(`after a failed refresh, loading more of a list reads its groups by ${by} afresh`,async t=>{
 const {page,go,address,add,early,total,reads,state,wanted,alert,outage}=await grouped(t,by);
 // Only the first group is on screen, so its hundred earlier headings already reach every row that is loaded next.
 await go(address);assert.equal(await rows(page).count(),40);await page.waitForFunction(()=>document.querySelectorAll('.list-group-count').length===1);
 await outage();await alert.waitFor();assert.equal((await headings(page))[0][1],'50 items');
 await add(3,2);state.fail=false;reads.length=0;await toEnd(page,total+1);await alert.waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelectorAll('.list-group-count').length===105);
 assert.deepEqual(await headings(page),await wanted());assert.equal(reads[0],'0');assert.equal(reads.filter(offset=>offset==='100').length,1);
 // Reading on after a failure halfway through one reading joins no two readings either.
 state.fail=true;await go(address);await alert.waitFor();await early();state.fail=false;await toEnd(page,total+2);await alert.waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelectorAll('.list-group-count').length===106);assert.deepEqual(await headings(page),await wanted());
});

test('a failed refresh keeps the numbers on the collections, and another search or place never shows them',async t=>{
 const {page,go,add,address,late,back,at}=await room(t,{count:12});let fail=false;const numbers=()=>page.locator('.list-chip').allInnerTexts().then(all=>all.map(text=>text.replace(/\s+/g,' ')));
 await page.route('**/api/v1/collection-groups?**',route=>fail&&/split_custom/.test(route.request().url())?route.fulfill({status:503,json:{detail:'Synthetic outage'}}):route.continue());
 await go(address);assert.deepEqual(await numbers(),['All 12','Other finds 12']);await add('One more');
 fail=true;await late(11);await back();const alert=page.getByRole('alert').filter({hasText:'Item counts could not be loaded. Synthetic outage'}),again=alert.getByRole('button',{name:'Try again',exact:true});await alert.waitFor();assert.deepEqual(await numbers(),['All 12','Other finds 12']);
 // Trying again without success changes nothing.
 const failed=page.waitForResponse(response=>/split_custom/.test(response.url()));await again.tap();await failed;await page.waitForTimeout(200);assert.deepEqual(await numbers(),['All 12','Other finds 12']);assert.equal(await alert.count(),1);
 fail=false;await again.tap();await alert.waitFor({state:'detached'});assert.deepEqual(await numbers(),['All 13','Other finds 13']);
 // Every frame is looked at from here on.
 await page.evaluate(()=>{window.seen=[];const look=()=>{const text=[...document.querySelectorAll('.list-chip')].map(chip=>chip.innerText).join('|');if(window.seen.at(-1)!==text)window.seen.push(text);requestAnimationFrame(look);};look();});
 fail=true;await page.locator('#query').fill('One more');await pressSearch(page);await alert.waitFor();await end(page,1).waitFor();assert.ok((await numbers()).every(text=>!/\d/.test(text)),String(await numbers()));
 await again.tap();await page.waitForTimeout(300);assert.ok((await numbers()).every(text=>!/\d/.test(text)));await page.evaluate(()=>{window.seen=[];});await page.waitForTimeout(100);
 await filterPlace(page,seed.shelf.id);await page.waitForTimeout(300);assert.ok((await page.evaluate(()=>window.seen)).every(text=>!/\d/.test(text)),'no number of another search or place');
 fail=false;await again.tap();await alert.waitFor({state:'detached'});assert.equal((await numbers())[0],'All 0');
});
