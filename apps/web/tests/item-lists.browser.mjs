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
 await startMoving(page);const id=(await ids(page))[0];await page.locator('li',{has:page.locator('#copy-row-'+id)}).getByRole('checkbox').check();await page.getByLabel('Move selected copies to',{exact:true}).selectOption(seed.shelf.id);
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
