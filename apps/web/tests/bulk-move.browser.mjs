import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {after,before,test} from 'node:test';
import {chromium} from 'playwright';
import {chooseCollection,chooseLocation,openDisclosure,openMore,pressSearch,startMoving,chooseView} from './journey-test-helpers.mjs';

const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742','Use only a disposable synthetic stack');
// Runs in the page: contrast of each visible text in a row against the row's own fill.
function readableRatios(row){
 const luminance=color=>{const [r,g,b]=color.match(/[\d.]+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
 const fill=getComputedStyle(row).backgroundColor,back=luminance(/, 0\)$/.test(fill)?'rgb(255, 255, 255)':fill);
 return [...row.querySelectorAll('strong,small,.copy-edition,.copy-location')].filter(node=>node.getClientRects().length&&node.textContent.trim()).map(node=>{
  const front=luminance(getComputedStyle(node).color);
  return {text:node.textContent,ratio:(Math.max(front,back)+.05)/(Math.min(front,back)+.05)};
 });
}
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});});
after(async()=>{await browser?.close();});
for(const [layout,viewport] of [['desktop',{width:1440,height:1050}],['mobile',{width:320,height:840}]]){
 test(`review a bulk move, preserve history and reject stale selections on ${layout}`,async t=>{
  const context=await browser.newContext({viewport});t.after(()=>context.close());
  const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
  const get=async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();};
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const boxes=[];for(const suffix of ['A','B'])boxes.push(await post('storage-locations',{name:`Synthetic bulk ${layout} box ${suffix}`}));
  const prefix=`Synthetic bulk ${layout} copy`;
  const copies=[];
  for(let i=0;i<2;i++){
   const copy=await post('inventory',{title:`${prefix} ${i}`,collection_type:'other'});
   await post(`inventory/${copy.id}/location`,{storage_location_id:boxes[0].id,expected_storage_revision:0});copies.push(copy);
  }
  const page=await context.newPage();const trace=[];
  await page.addInitScript(()=>{
   document.addEventListener('click',event=>{const button=event.target.closest?.('button');if(button)console.debug('bulk-test-click:'+button.textContent);},true);
   const media=matchMedia('(max-width:759px)');
   media.addEventListener('change',()=>console.debug(`bulk-test-media:${media.matches}:${innerWidth}x${innerHeight}`));
   window.addEventListener('resize',()=>console.debug(`bulk-test-resize:${innerWidth}x${innerHeight}`));
  });
  page.on('console',message=>{if(message.text().startsWith('bulk-test-'))trace.push(message.text());});
  page.on('request',request=>{if(request.url().includes('/inventory?')||request.url().endsWith('/move-copies'))trace.push(request.method()+' '+new URL(request.url()).pathname+new URL(request.url()).search);});
  t.after(()=>t.diagnostic(JSON.stringify(trace.slice(-30))));
  const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(base);await chooseCollection(page,'other');
  async function search(){await page.locator('#query').fill(prefix);await pressSearch(page);for(const copy of copies)await page.locator(`#copy-row-${copy.id}`).waitFor();}
  await search();
  await page.locator(`#copy-row-${copies[0].id}`).click();
  await page.getByText(`Current location: ${boxes[0].name}`,{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  // Rows alternate their fill, so check the last-opened state on both.
  for(const copy of copies){
   const row=page.locator(`#copy-row-${copy.id}`);
   if(copy!==copies[0]){await row.click();await page.getByRole('button',{name:'Back',exact:true}).click();}
   assert.equal(await row.getAttribute('aria-pressed'),'true');
   const ratios=await row.evaluate(readableRatios);
   assert.ok(ratios.length>=2&&ratios.every(item=>item.ratio>=4.5),`Last-opened row stays readable: ${JSON.stringify(ratios)}`);
  }
  let capturedSelection=false;
  async function select(destination,start=true){
   if(start){await startMoving(page);await page.locator('h3:focus').filter({hasText:'0 copies selected'}).waitFor();}
   for(const copy of copies)await page.locator('li').filter({has:page.locator(`#copy-row-${copy.id}`)}).getByRole('checkbox').check();
   await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),destination.id);
   if(!capturedSelection){await capture('selection');capturedSelection=true;}
   await page.getByRole('button',{name:'Review move',exact:true}).click();
   await page.locator('h4:focus').filter({hasText:`Review move to ${destination.name}`}).waitFor();
  }
  async function confirm(){await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();await page.getByRole('button',{name:'Move 2 copies',exact:true}).click();}
  async function capture(state){
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
   if(process.env.RELICRAT_SCREENSHOTS){
    // Chromium's beyond-viewport capture can briefly use a 1px viewport. Keep
    // the real width and freeze the incumbent viewport-based minimum height.
    const original=page.viewportSize();
    const height=await page.evaluate(()=>document.documentElement.scrollHeight);
    const minimum=await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).minHeight);
    const freeze=await page.addStyleTag({content:`.themed-app { min-height:${minimum} !important; }`});
    try{
     await page.setViewportSize({...original,height:Math.max(height,original.height)});
     await page.evaluate(()=>scrollTo(0,0));
     assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight),'Capture includes the full document');
     await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
     await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/bulk-${layout}-${state}.png`});
    }finally{await page.setViewportSize(original);await freeze.evaluate(node=>node.remove());}
    assert.equal(await page.evaluate(()=>innerWidth),original.width);

   }
  }
  await select(boxes[1]);
  await page.getByRole('heading',{name:`Review move to ${boxes[1].name}`,exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Move 2 copies',exact:true}).isEnabled(),false);
  await capture('review');
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('h3:focus').filter({hasText:'2 copies selected'}).waitFor();
  await page.getByRole('button',{name:'Review move',exact:true}).click();
  await page.locator('h4:focus').waitFor();
  await page.getByRole('button',{name:'Cancel selection',exact:true}).click();
  await page.locator('button:focus').filter({hasText:page.viewportSize().width<760?'Options':'Select items to move'}).waitFor();
  await select(boxes[1]);await confirm();
  await page.getByRole('status').filter({hasText:`Moved 2 copies to ${boxes[1].name}.`}).waitFor();
  await page.locator(`#copy-row-${copies[0].id}`).click();
  await page.getByText(`Current location: ${boxes[1].name}`,{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.reload();await chooseCollection(page,'other');await search();
  for(const copy of copies){
   const saved=await get(`inventory/${copy.id}`);assert.equal(saved.id,copy.id);assert.equal(saved.storage_location_id,boxes[1].id);
   const history=await get(`inventory/${copy.id}/locations`);assert.equal(history.length,2);assert.deepEqual(history.map(e=>[e.before_location_id,e.after_location_id]),[[null,boxes[0].id],[boxes[0].id,boxes[1].id]]);
  }
  await page.locator(`#copy-row-${copies[0].id}`).click();
  await page.getByText(`Current location: ${boxes[1].name}`,{exact:true}).waitFor();
  const movement=page.locator('details.movement-history').filter({has:page.locator('summary').filter({hasText:/^Movement history/})});
  await openMore(page);await movement.locator('summary').click();
  assert.equal(await movement.locator('li').count(),2);
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await select(boxes[0]);
  await post(`inventory/${copies[1].id}/location`,{storage_location_id:boxes[0].id,expected_storage_revision:2});
  let submissions=0;page.on('request',r=>{if(r.url().endsWith('/move-copies')&&r.method()==='POST')submissions++;});
  await confirm();
  await page.getByRole('alert').filter({hasText:'Selection changed. No copies moved.'}).waitFor();
  await page.locator('[role=alert]:focus').filter({hasText:'Selection changed'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Move 2 copies',exact:true}).isEnabled(),false);
  assert.equal((await get(`inventory/${copies[0].id}`)).storage_location_id,boxes[1].id);
  assert.equal((await get(`inventory/${copies[1].id}`)).storage_location_id,boxes[0].id);
  assert.equal((await get(`inventory/${copies[0].id}/locations`)).length,2);
  assert.equal(submissions,1);await capture('stale');
  await page.getByRole('alert').filter({hasText:'Selection changed. No copies moved.'}).waitFor();
  await page.getByRole('button',{name:'Reload copies to review',exact:true}).click();
  await page.locator('h3:focus').filter({hasText:'0 copies selected'}).waitFor();
  await select(boxes[0],false);await confirm();
  await page.getByRole('status').filter({hasText:`Moved 1 copy to ${boxes[0].name}. 1 already there; no extra history added.`}).waitFor();
  for(const copy of copies)assert.equal((await get(`inventory/${copy.id}/locations`)).length,3);
  // Simulate a committed POST whose response is lost. Inspect before any new save.
  await select(boxes[1]);
  await page.route('**/move-copies',async route=>{const response=await route.fetch();assert.equal(response.status(),200);await route.abort('failed');});
  await confirm();await page.getByRole('button',{name:'Reload copies to review',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Move 2 copies',exact:true}).isEnabled(),false);
  for(const copy of copies){assert.equal((await get(`inventory/${copy.id}`)).storage_location_id,boxes[1].id);assert.equal((await get(`inventory/${copy.id}/locations`)).length,4);}
  assert.equal(submissions,3);
 });
}

for(const [layout,viewport] of [['desktop',{width:1440,height:1050}],['mobile',{width:320,height:840}]]){
 async function session(t,prefix,count){
  const context=await browser.newContext({viewport});t.after(()=>context.close());
  const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
  const get=async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();};
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const place=(name,parent=null)=>post('storage-locations',{name:`${prefix} ${name}`,parent_id:parent?.id??null});
  const change=(location,name,parent)=>post(`storage-locations/${location.id}`,{name,parent_id:parent,expected_name:location.name,expected_parent_id:location.parent_id});
  const start=await place('start');
  const copies=[];
  for(let i=0;i<count;i++){
   const copy=await post('inventory',{title:`${prefix} copy ${String(i).padStart(2,'0')}`,collection_type:'other'});
   await post(`inventory/${copy.id}/location`,{storage_location_id:start.id,expected_storage_revision:0});copies.push(copy);
  }
  const history=async copy=>(await get(`inventory/${copy.id}/locations`)).length;
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  const rows=()=>page.locator('.collection .copy-row').evaluateAll(nodes=>nodes.map(node=>node.id.replace('copy-row-','')));
  const onPage=number=>page.locator('.pagination span').filter({hasText:new RegExp(`^Page ${number}$`)}).waitFor();
  const settled=count=>page.getByRole('status').filter({hasText:new RegExp(`^${count} (cop(y|ies)|items?)`)}).waitFor();
  const find=async()=>{
   await page.locator('#query').fill(prefix);
   // The unfiltered page can show the same count, so wait for the filtered read first.
   const filtered=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/inventory')&&new URL(r.url()).searchParams.get('q')===prefix);
   await pressSearch(page);await filtered;
   if(layout==='mobile')await page.locator('.copy-row').nth(Math.min(count,40)-1).waitFor();else await settled(Math.min(count,20));
  };
  const beginSelection=async()=>{await startMoving(page);await page.locator('h3:focus').filter({hasText:'0 copies selected'}).waitFor();};
  const pick=async(chosen,destination)=>{
   for(const copy of chosen)await page.locator('li').filter({has:page.locator(`#copy-row-${copy.id}`)}).getByRole('checkbox').check();
   await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),destination.id);
   await page.getByRole('button',{name:'Review move',exact:true}).click();
  };
  const reviewing=path=>page.getByRole('heading',{name:`Review move to ${path}`,exact:true}).waitFor();
  const confirm=async number=>{await page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true}).check();await page.getByRole('button',{name:`Move ${number} copies`,exact:true}).click();};
  const capture=async state=>{
   if(!process.env.RELICRAT_SCREENSHOTS)return;
   await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
   await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/bulk-${layout}-${state}.png`});
  };
  return {page,get,place,change,start,copies,history,rows,onPage,settled,find,beginSelection,pick,reviewing,confirm,capture};
 }

 test(`select copies on the visible page without jumping to page one on ${layout}`,async t=>{
  const s=await session(t,`Synthetic paged ${layout}`,45);const {page}=s;
  const target=await s.place('target');
  await page.goto(base);await chooseCollection(page,'other');await s.find();
  // A phone's list has no pages until items are being chosen, and then it starts at the first.
  const phone=layout==='mobile';if(phone){await page.locator('.copy-row').nth(39).waitFor();await s.beginSelection();await s.onPage(1);await s.settled(20);}
  const first=await s.rows();assert.equal(first.length,20);
  await page.getByRole('button',{name:'Next',exact:true}).click();await s.onPage(2);await s.settled(20);
  const second=await s.rows();
  assert.equal(second.length,20);assert.ok(second.every(id=>!first.includes(id)));

  if(!phone)await s.beginSelection();await s.onPage(2);
  assert.deepEqual(await s.rows(),second,'Selection opens on the copies that were visible');
  const chosen=second.slice(0,2).map(id=>s.copies.find(copy=>copy.id===id));
  await s.pick(chosen,target);await s.reviewing(target.name);
  assert.equal(await page.locator('.bulk-move-review li').count(),2);
  for(const copy of chosen)await page.locator('.bulk-move-review li').filter({hasText:copy.title}).waitFor();
  await s.capture('page-two-review');
  await s.confirm(2);
  await page.getByRole('status').filter({hasText:`Moved 2 copies to ${target.name}.`}).waitFor();
  if(phone){await page.locator('.copy-row').nth(39).waitFor();assert.deepEqual((await s.rows()).slice(0,40),[...first,...second],'The move returns to the whole list');}
  else{await s.onPage(2);await s.settled(20);
  assert.deepEqual(await s.rows(),second,'The move returns to the same page');}
  await s.capture('page-two-moved');
  for(const copy of s.copies){
   const moved=chosen.includes(copy);
   assert.equal((await s.get(`inventory/${copy.id}`)).storage_location_id,moved?target.id:s.start.id);
   assert.equal(await s.history(copy),moved?2:1);
  }

  // Changing the page still clears a selection.
  await s.beginSelection();
  if(phone){await page.getByRole('button',{name:'Next',exact:true}).click();await s.onPage(2);await s.settled(20);}
  await page.locator('li').filter({has:page.locator(`#copy-row-${chosen[0].id}`)}).getByRole('checkbox').check();
  await page.getByRole('heading',{name:'1 copy selected',exact:true}).waitFor();
  await page.getByRole('button',{name:'Previous',exact:true}).click();await s.onPage(1);
  await page.getByRole('heading',{name:'0 copies selected',exact:true}).waitFor();
  assert.deepEqual(await s.rows(),first);

  // Emptying the last page says so, rather than claiming the location is empty.
  await page.goto(`${base}/?location=${s.start.id}`);
  if(phone){await page.locator('.copy-row').nth(39).waitFor();await s.beginSelection();}
  await s.settled(20);
  await page.getByRole('button',{name:'Next',exact:true}).click();await s.onPage(2);await s.settled(20);
  await page.getByRole('button',{name:'Next',exact:true}).click();await s.onPage(3);await s.settled(3);
  if(!phone)await s.beginSelection();
  await s.pick((await s.rows()).map(id=>s.copies.find(copy=>copy.id===id)),target);await s.reviewing(target.name);await s.confirm(3);
  await page.getByRole('status').filter({hasText:'Moved 3 copies'}).waitFor();
  if(phone)await page.getByText(/^End of the list\. 40 items\.$/).waitFor();
  else await page.getByRole('heading',{name:'No more items on this page',exact:true}).waitFor();

  // Grouped browsing has no visible copy page, so an earlier list's page is not kept.
  if(layout==='desktop'){
   await page.goto(`${base}/?location=${s.start.id}`);await s.settled(20);
   await page.getByRole('button',{name:'Next',exact:true}).click();await s.onPage(2);await s.settled(20);
   await chooseCollection(page,'');
   assert.equal(await page.getByLabel('Browse view',{exact:true}).inputValue(),'groups');
   await s.beginSelection();await s.onPage(1);
  }
 });

 test(`reject a destination whose path changed after review on ${layout}`,async t=>{
  const s=await session(t,`Synthetic path ${layout}`,2);const {page}=s;
  let room=await s.place('room');const attic=await s.place('attic');
  let shelf=await s.place('shelf',room);const box=await s.place('box',shelf);
  await page.goto(base);await chooseCollection(page,'other');await s.find();
  let submissions=0;page.on('request',r=>{if(r.url().endsWith('/move-copies')&&r.method()==='POST')submissions++;});
  async function rejected(path){
   await s.confirm(2);
   await page.locator('[role=alert]:focus').filter({hasText:'The destination changed. No copies moved.'}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Move 2 copies',exact:true}).isEnabled(),false);
   for(const copy of s.copies){
    assert.equal((await s.get(`inventory/${copy.id}`)).storage_location_id,s.start.id);
    assert.equal(await s.history(copy),1);
   }
   await s.capture(path);
   await page.getByRole('button',{name:'Reload copies to review',exact:true}).click();
   await page.locator('h3:focus').filter({hasText:'0 copies selected'}).waitFor();
  }
  await s.beginSelection();
  await s.pick(s.copies,box);await s.reviewing([room,shelf,box].map(l=>l.name).join(' / '));
  room=await s.change(room,`${room.name} renamed`,null);
  await rejected('destination-renamed');
  await s.pick(s.copies,box);await s.reviewing([room,shelf,box].map(l=>l.name).join(' / '));
  shelf=await s.change(shelf,shelf.name,attic.id);
  await rejected('destination-reparented');

  // An ancestor outside the loaded destination list still appears in the review.
  await page.route('**/api/v1/storage-locations?limit=100*',async route=>{
   const response=await route.fetch();await route.fulfill({response,json:(await response.json()).filter(l=>l.id!==attic.id)});
  });
  await page.getByRole('button',{name:'Cancel selection',exact:true}).click();await s.beginSelection();
  const path=[attic,shelf,box].map(l=>l.name).join(' / ');
  await s.pick(s.copies,box);await s.reviewing(path);await s.capture('destination-rereviewed');await s.confirm(2);
  await page.getByRole('status').filter({hasText:`Moved 2 copies to ${path}.`}).waitFor();
  await s.capture('destination-moved');
  for(const copy of s.copies){
   assert.equal((await s.get(`inventory/${copy.id}`)).storage_location_id,box.id);
   assert.equal(await s.history(copy),2);
  }
  assert.equal(submissions,3);
 });
}

for(const [layout,viewport] of [['desktop',{width:1440,height:1050}],['mobile',{width:390,height:840}]]){
 test(`label storage places and keep the move review across width changes on ${layout}`,async t=>{
  const context=await browser.newContext({viewport});t.after(()=>context.close());
  const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const prefix=`Synthetic review ${layout}`;
  const box=await post('storage-locations',{name:`${prefix} long box with a name that must never be cut short`});
  const target=await post('storage-locations',{name:`${prefix} target`});
  const placed=[];
  for(const [title,collection_type] of [['comic','comic'],['album','record']]){
   const copy=await post('inventory',{title:`${prefix} ${title}`,collection_type});
   await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});placed.push(copy);
  }
  const loose=await post('inventory',{title:`${prefix} loose`,collection_type:'other'});
  const extraLoose=await post('inventory',{title:`${prefix} extra loose`,collection_type:'other'});
  const twinBox=await post('storage-locations',{name:box.name,parent_id:target.id});
  const twin=await post('inventory',{title:`${prefix} twin`,collection_type:'other'});
  await post(`inventory/${twin.id}/location`,{storage_location_id:twinBox.id,expected_storage_revision:0});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(base);await chooseCollection(page,'');
  await page.locator('#query').fill(prefix);
  await pressSearch(page);
  await startMoving(page);
  for(const copy of [...placed,loose,extraLoose,twin])await page.locator(`#copy-row-${copy.id}`).waitFor();

  // A saved place reads as a label for every item type, with its whole name.
  for(const copy of placed){
   const label=page.locator(`#copy-row-${copy.id} .copy-location`);
   assert.equal(await label.innerText(),box.name);
   assert.ok(await label.evaluate(node=>parseFloat(getComputedStyle(node).borderTopWidth)>0&&node.scrollWidth<=node.clientWidth),'Label is outlined and not truncated');
   assert.equal(await page.locator(`#copy-row-${copy.id}`).getByText(box.name).filter({visible:true}).count(),1,'The place is shown once');
  }
  // An item without a place says so in a broken outline, not a label's.
  assert.deepEqual(await page.locator(`#copy-row-${loose.id} .copy-location`).evaluate(node=>[node.textContent,getComputedStyle(node).borderTopStyle]),['No place yet','dashed']);

  for(const copy of placed)await page.locator('li').filter({has:page.locator(`#copy-row-${copy.id}`)}).getByRole('checkbox').check();
  const choose=async()=>{await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),target.id);await page.getByRole('button',{name:'Review move',exact:true}).click();await page.locator('h4:focus').filter({hasText:`Review move to ${target.name}`}).waitFor();};
  await choose();
  const dialog=page.getByRole('dialog',{name:`Review move to ${target.name}`});
  const route=await dialog.locator('.move-route dd').allInnerTexts();
  assert.deepEqual(route,[box.name,target.name]);
  // Places are counted by identity, because two boxes can share a name.
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('li').filter({has:page.locator(`#copy-row-${twin.id}`)}).getByRole('checkbox').check();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),'2 places');
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('li').filter({has:page.locator(`#copy-row-${twin.id}`)}).getByRole('checkbox').uncheck();
  await page.locator('li').filter({has:page.locator(`#copy-row-${loose.id}`)}).getByRole('checkbox').check();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),`${box.name}, and 1 unassigned copy`);
  for(const width of [390,1440]){
   await page.setViewportSize({...viewport,width});
   await page.waitForFunction(compact=>document.querySelector('.move-review')?.matches(':modal')===compact,width<760);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mixed source names do not widen the page');
   const source=dialog.locator('.move-route dd').first();
   assert.ok(await source.evaluate(node=>node.scrollWidth<=node.clientWidth&&node.getBoundingClientRect().height>parseFloat(getComputedStyle(node).lineHeight)),'Long source names wrap');
   if(process.env.RELICRAT_SCREENSHOTS){
    await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/bulk-${layout}-mixed-${width}.png`});
   }
  }
  await page.setViewportSize(viewport);
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('li').filter({has:page.locator(`#copy-row-${extraLoose.id}`)}).getByRole('checkbox').check();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),`${box.name}, and 2 unassigned copies`);
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('li').filter({has:page.locator(`#copy-row-${twin.id}`)}).getByRole('checkbox').check();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),'2 places, and 2 unassigned copies');
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  await page.locator('li').filter({has:page.locator(`#copy-row-${extraLoose.id}`)}).getByRole('checkbox').uncheck();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),'2 places, and 1 unassigned copy');
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  for(const copy of [...placed,twin])await page.locator('li').filter({has:page.locator(`#copy-row-${copy.id}`)}).getByRole('checkbox').uncheck();await choose();
  assert.equal(await dialog.locator('.move-route dd').first().innerText(),'Unassigned');
  await page.getByRole('button',{name:'Change selection',exact:true}).click();
  for(const copy of placed)await page.locator('li').filter({has:page.locator(`#copy-row-${copy.id}`)}).getByRole('checkbox').check();
  await page.locator('li').filter({has:page.locator(`#copy-row-${loose.id}`)}).getByRole('checkbox').uncheck();await choose();
  const confirmation=page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true});
  await confirmation.check();
  for(const width of [390,800,1440,viewport.width]){
   await page.setViewportSize({...viewport,width});
   await page.waitForFunction(compact=>document.querySelector('.move-review')?.matches(':modal')===compact,width<760);
   assert.ok(await confirmation.isChecked(),'A width change keeps the review');
   assert.equal(await page.locator('.move-review-selection').isVisible(),width>=1000);
   assert.ok(await page.getByRole('button',{name:'Move 2 copies',exact:true}).isEnabled());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
  }

  if(layout==='desktop'){
   // A long place name must not squeeze the title out of the selected copies.
   for(const width of [1440,1000]){
    await page.setViewportSize({width,height:1050});
    const titles=await page.locator('.move-review-selection .copy-identity > strong').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
    assert.equal(titles.length,2);
    assert.ok(titles.every(size=>size>=80),`Titles stay readable at ${width}px: ${titles}`);
   }
   await page.setViewportSize(viewport);
  }
  if(layout==='mobile'){
   // Escape returns to the selection without moving anything. A phone's Back gesture isn't covered here.
   await page.keyboard.press('Escape');
   await page.locator('h3:focus').filter({hasText:'2 copies selected'}).waitFor();
   await choose();
   assert.equal(await confirmation.isChecked(),false,'A new review needs a new confirmation');
   // A browser may close a dialog without asking; an unfinished save must stay on screen.
   let release;const held=new Promise(resolve=>{release=resolve;});
   await page.route('**/move-copies',async r=>{await held;await r.continue();});
   await confirmation.check();await page.getByRole('button',{name:'Move 2 copies',exact:true}).click();
   await dialog.getByText('Saving move… Keep this page open.').waitFor();
   await page.keyboard.press('Escape');await page.keyboard.press('Escape');
   await page.evaluate(()=>document.querySelector('.move-review').close());
   await page.waitForFunction(()=>document.querySelector('.move-review')?.matches(':modal'));
   await dialog.getByText('Saving move… Keep this page open.').waitFor();
   release();
   await page.getByRole('status').filter({hasText:`Moved 2 copies to ${target.name}.`}).waitFor();
  }
 });
}

test('screens stay in collector language and show a code only for copies that read the same',async t=>{
 const context=await browser.newContext({viewport:{width:1440,height:1050}});t.after(()=>context.close());
 const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});
 const prefix='Synthetic wording';
 const target=await post('storage-locations',{name:`${prefix} box`});
 const same=[];for(let i=0;i<2;i++)same.push(await post('inventory',{title:`${prefix} twin`,collection_type:'other'}));
 const single=await post('inventory',{title:`${prefix} single`,collection_type:'other'});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await page.goto(base);await chooseCollection(page,'');
 await page.locator('#query').fill(prefix);await pressSearch(page);
 await chooseView(page,'copies');
 // One page of results is a plain count, with no page wording, notices or everyday Reload button.
 await page.getByRole('status').filter({hasText:/^3 items$/}).waitFor();
 assert.doesNotMatch(await page.locator('body').innerText(),/trial|provisional|production|on this page/i);
 assert.equal(await page.getByRole('button',{name:/^Reload/}).count(),0);

 await startMoving(page);
 for(const copy of same)await page.getByRole('checkbox',{name:`Select ${copy.title} · Copy ${copy.id.slice(0,8)}`,exact:true}).check();
 await page.getByRole('checkbox',{name:`Select ${single.title}`,exact:true}).check();
 await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),target.id);
 await page.getByRole('button',{name:'Review move',exact:true}).click();
 const review=page.locator('.bulk-move-review');await review.waitFor();
 for(const copy of same)await review.getByText(`Copy ${copy.id.slice(0,8)}`,{exact:false}).waitFor();
 assert.equal(await review.getByText(`Copy ${single.id.slice(0,8)}`,{exact:false}).count(),0,'A copy that reads differently needs no code');
 await page.getByRole('button',{name:'Cancel selection',exact:true}).click();

 await page.locator(`#copy-row-${single.id}`).click();await page.locator('#copy-edit').waitFor();
 assert.equal(await page.getByRole('button',{name:/^Reload/}).count(),0);
 await openDisclosure(page,'Record information');
 await page.getByText('Not identified',{exact:true}).waitFor();await page.getByText(single.id,{exact:true}).waitFor();
});

// A panel can cover an open review. The page must stay usable, and the review must come back as it was. A move that is
// being saved, or is unclear, stays in front instead.
for(const width of [1440,390])for(const state of ['open review','move being saved','unclear move'])
test(`${state==='open review'?'Import covers and returns an':'Import does not cover an'} ${state} across 760px, starting at ${width}px`.replace('an move','a move'),async t=>{
 const size=value=>({width:value,height:value<760?844:1050});
 const context=await browser.newContext({viewport:size(width)});t.after(()=>context.close());
 const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
 const get=async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});
 const prefix=`Synthetic covered ${state} ${width}`;
 const box=await post('storage-locations',{name:prefix+' box'}),copies=[];
 for(const n of [0,1])copies.push(await post('inventory',{title:`${prefix} copy ${n}`,collection_type:'other'}));
 const page=await context.newPage(),errors=[],dialogs=[];page.setDefaultTimeout(10000);
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());return d.dismiss();});t.after(()=>assert.deepEqual(errors,[]));
 let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
 await page.route('**/move-copies',async route=>{
  sends++;if(state==='move being saved')await held;
  const saved=await route.fetch();assert.ok(saved.ok(),await saved.text());
  return state==='unclear move'?route.abort('failed'):route.fulfill({response:saved});
 });
 const press=name=>page.getByRole('button',{name,exact:true}).click();
 const wide=()=>page.setViewportSize(size(1440)),narrow=()=>page.setViewportSize(size(390));
 const dialog=page.locator('.move-review'),tick=page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true});
 const unclear='Save could not be confirmed. Reload and inspect the record before trying again.';
 async function kept(){
  await page.getByRole('heading',{name:`Review move to ${box.name}`,exact:true}).waitFor();
  if(state==='unclear move')await dialog.getByRole('alert').filter({hasText:unclear}).waitFor();
  assert.equal(await dialog.count(),1);
  assert.equal(await dialog.locator('.bulk-move-review li').count(),2);
  assert.equal(await tick.isChecked(),state!=='unclear move');
  assert.equal(await tick.isDisabled(),state!=='open review');
  const move=page.getByRole('button',{name:'Move 2 copies',exact:true});
  assert.equal(await move.isEnabled(),state==='open review');
  if(state==='move being saved')await dialog.getByText('Saving move… Keep this page open.',{exact:true}).waitFor();
  // The dialog changes mode just after the width does.
  await page.waitForFunction(phone=>document.querySelector('.move-review').matches(':modal')===phone,page.viewportSize().width<760);
 }
 await page.goto(base);await chooseCollection(page,'other');
 await page.getByRole('searchbox').fill(prefix);await pressSearch(page);
 for(const copy of copies)await page.locator(`#copy-row-${copy.id}`).waitFor();
 await page.getByRole('status').filter({hasText:/^2 items/}).waitFor();
 await startMoving(page);await press('Select all copies on this page');
 await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),box.id);await press('Review move');
 await tick.check();if(state!=='open review')await press('Move 2 copies');
 await kept();
 // The sheet is modal on a phone, so a panel can only be opened over a review from a wider page.
 await wide();await kept();
 await page.locator('.collection-tools > summary').click();
 if(state!=='open review'){
  await press('Import CSV');await page.waitForTimeout(150);await kept();assert.equal(await page.locator('.csv-import').isVisible(),false);
  if(state==='unclear move')await page.waitForFunction(()=>document.activeElement?.matches('.move-review [role=alert]'));
  await narrow();await kept();await wide();await kept();
 }else{
  // Opened and closed before the browser has reported the dialog closing.
  await page.evaluate(async()=>{
   document.getElementById('import-control').click();
   // Let the panel render, but stay ahead of the dialog's queued close event.
   await new Promise(resolve=>queueMicrotask(resolve));
   document.getElementById('screen-back').click();
   await new Promise(resolve=>setTimeout(resolve,200));
  });
  await kept();await page.waitForFunction(()=>document.activeElement?.id==='import-control');
  await press('Import CSV');
  for(const cross of [narrow,wide,narrow]){
   await cross();
   assert.equal(await dialog.evaluate(node=>node.open),false);
   // A real click, on a control that stays available during a save, shows the page is not frozen.
   const history=page.getByText('Import history',{exact:true}),open=await history.evaluate(node=>node.parentElement.open);
   await history.click();assert.equal(await history.evaluate(node=>node.parentElement.open),!open);
   await page.waitForFunction(()=>[...document.querySelectorAll('h1')].filter(node=>node.checkVisibility()).map(node=>node.textContent).join()==='Import a collection');
  }
  // A finished import must not read the list again underneath the review.
  await page.getByLabel('Export format',{exact:true}).selectOption('discogs');
  await page.getByLabel('CSV file',{exact:true}).setInputFiles({name:'covered.csv',mimeType:'text/csv',buffer:Buffer.from(`Title,Artist,Format,release_id\n${prefix} album,Synthetic band,CD,${width}`)});
  await press('Preview import');await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();await press('Import 1 copy');
  await page.getByRole('heading',{name:'Import complete',exact:true}).waitFor();
  if(width===1440)await wide();
  await press('Back');await kept();
  if(width===1440)await page.waitForFunction(()=>document.activeElement?.id==='import-control');
  else assert.ok(await page.evaluate(()=>document.querySelector('.move-review').contains(document.activeElement)));
 }
 if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/covered-${state.replaceAll(' ','-')}-${width}.png`});}
 await (width===1440?narrow:wide)();await kept();
 if(state==='unclear move'){
  await press('Reload copies to review');await page.getByRole('heading',{name:'0 copies selected',exact:true}).waitFor();
 }else{
  if(state==='open review')await press('Move 2 copies');else release();
  await page.getByRole('status').filter({hasText:`Moved 2 copies to ${box.name}.`}).waitFor();
 }
 assert.equal(sends,1);assert.deepEqual(dialogs,[]);
 for(const copy of copies)assert.equal((await get(`inventory/${copy.id}/locations`)).length,1);
});

test('returning from a panel leaves focus on its opener when no review is open',async t=>{
 const context=await browser.newContext({viewport:{width:1440,height:1050}});t.after(()=>context.close());
 const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});
 const copy=await post('inventory',{title:'Synthetic selected copy '+Date.now(),collection_type:'other'});
 const page=await context.newPage();await page.goto(base);await chooseCollection(page,'other');
 await page.getByRole('searchbox').fill(copy.title);await pressSearch(page);
 await page.getByRole('status').filter({hasText:/^1 item/}).waitFor();
 await startMoving(page);
 await page.getByRole('checkbox',{name:new RegExp(copy.title)}).check();
 await page.locator('.collection-tools > summary').click();
 await page.getByRole('button',{name:'Import CSV',exact:true}).click();
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await page.waitForFunction(()=>document.activeElement?.id==='import-control');await page.waitForTimeout(100);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'import-control');
 await page.getByRole('heading',{name:'1 copy selected',exact:true}).waitFor();
});
