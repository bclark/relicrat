import {mainTab,moreTab,openOver,chooseCollection,chooseLocation,openDisclosure,showTools,skipSetup,pressSearch,chooseView,sortBy,filterPlace,showCovers} from './journey-test-helpers.mjs';
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742','Use only a disposable loopback test stack');
let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});});
after(async()=>{await browser?.close();});
async function pageFor(t,viewport={width:1440,height:1050}){const context=await browser.newContext({viewport});t.after(()=>context.close());const r=await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}});assert.equal(r.status(),200);await skipSetup(context.request,base);const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));await page.goto(base);await showTools(page);await page.getByRole('button',{name:'Import CSV',exact:true}).click();return {page,context};}
const csv=(type,count)=>type==='clz'?['Series,Issue,Publisher,Quantity,Collection Status,Core ComicID,Storage Box',...Array.from({length:count},(_,i)=>`Synthetic volume comic ${i},${i+1}A,Test Press,1,In Collection,${i},Synthetic Box`)].join('\r\n'):['Title,Artist,Format,release_id,CollectionFolder',...Array.from({length:count},(_,i)=>`Synthetic volume album ${i},Synthetic band,CD,${i},Synthetic folder`)].join('\r\n');
async function upload(page,type,text){
 const back=page.getByRole('button',{name:'Back to file',exact:true});
 const another=page.getByRole('button',{name:'Import another file',exact:true});
 if(await back.isVisible())await back.click();
 if(await another.isVisible())await another.click();
 await page.getByLabel('Export format',{exact:true}).selectOption(type);
 await page.getByLabel('CSV file',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
 await page.getByRole('button',{name:'Preview import',exact:true}).click();
 await page.getByRole('heading',{name:'Review the import',exact:true}).waitFor();
}

test('real UI imports 1915 synthetic copies, retains source, scopes pages and blocks exact-file duplication',async t=>{
 const {page,context}=await pageFor(t);
 for(const [type,count] of [['clz',1450],['discogs',465]]){
  await upload(page,type,csv(type,count));
  if(type==='clz'&&process.env.RELICRAT_SCREENSHOTS){
   const path=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(path,{recursive:true});
   await page.getByRole('region',{name:'CSV imports',exact:true}).screenshot({path:path+'/review-desktop.png'});
  }
  const button=page.getByRole('button',{name:`Import ${count} copies`,exact:true});assert.equal(await button.isDisabled(),true);
  assert.equal((await (await context.request.get(base+'/api/v1/imports')).json()).some(b=>b.source===type),false);
  await page.getByRole('checkbox',{name:`I reviewed the preview and want to create these ${count} physical copies.`,exact:true}).check();
  const historyUrl=base+'/api/v1/imports?limit=21&offset=0';
  if(type==='clz')await page.route(historyUrl,route=>route.fulfill({status:502,json:{detail:'Synthetic history outage'}}));
  await button.click();
  await page.getByRole('status').filter({hasText:`Imported ${count} physical copies`}).waitFor({timeout:35000});
  if(type==='clz'){
   await page.getByRole('alert').filter({hasText:'Import completed; history could not be loaded.'}).waitFor();
   await page.unroute(historyUrl);
   await page.getByRole('button',{name:'Review imported storage labels',exact:true}).click();
   await page.getByRole('region',{name:'Map imported storage boxes',exact:true}).getByText(/Synthetic Box · 1450 eligible/).waitFor();
  }
  await upload(page,type,csv(type,count));
  await page.getByRole('status').filter({hasText:'This exact file was already imported'}).waitFor();
  assert.equal(await page.getByRole('button',{name:`Import ${count} copies`,exact:true}).count(),0);
  await page.getByRole('button',{name:'View previous import',exact:true}).click();
  await page.getByRole('heading',{name:'Previous import',exact:true}).waitFor();
 }
 const batches=await (await context.request.get(base+'/api/v1/imports')).json();assert.equal(batches.length,2);assert.equal(batches.reduce((n,b)=>n+b.copy_count,0),1915);
 await openDisclosure(page,'Import history');
 const rowButton=page.getByRole('button',{name:/Discogs Albums · 465 copies/});await rowButton.click();await page.getByRole('heading',{name:'Original source rows · Discogs Albums'}).waitFor();await page.getByRole('button',{name:'Next source rows',exact:true}).click();await page.getByRole('button',{name:'Open copy from row 22, copy 1',exact:true}).waitFor();
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await chooseCollection(page,'record');await chooseView(page,'copies');await page.getByRole('status').filter({hasText:'20 items on this page · Albums'}).waitFor();await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByRole('navigation',{name:'Inventory pages'}).getByText('Page 2',{exact:true}).waitFor();
 if(process.env.RELICRAT_SCREENSHOTS){const path=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(path,{recursive:true});await page.screenshot({path:path+'/volume-desktop.png',fullPage:true});}
 await page.locator('#query').fill('Synthetic volume album 464');await pressSearch(page);await page.getByRole('button',{name:'Open Synthetic band — Synthetic volume album 464',exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Import CSV',exact:true}).click();await upload(page,'discogs',csv('discogs',465));await page.getByRole('status').filter({hasText:'This exact file was already imported'}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.RELICRAT_SCREENSHOTS)await page.locator('section[aria-label="CSV imports"]').screenshot({path:resolve(process.env.RELICRAT_SCREENSHOTS)+'/import-mobile.png'});
});

test('invalid rows block confirmation; changing source invalidates preview; ambiguous commit requires preview again',async t=>{
 const {page,context}=await pageFor(t);
 await upload(page,'clz',csv('clz',1).replace('In Collection','Wish List'));await page.getByRole('alert').filter({hasText:'every row is valid'}).waitFor();assert.equal(await page.getByRole('checkbox',{name:/I reviewed/}).count(),0);
 await page.getByRole('button',{name:'Back to file',exact:true}).click();
 assert.equal(await page.getByLabel('CSV file',{exact:true}).evaluate(el=>el.files[0]?.name),'synthetic.csv');
 await page.getByLabel('Export format',{exact:true}).selectOption('discogs');
 assert.equal(await page.getByLabel('CSV file',{exact:true}).inputValue(),'');assert.equal(await page.getByRole('heading',{name:'Review the import',exact:true}).count(),0);
 await upload(page,'discogs',['Title,Artist,Format,release_id,CollectionFolder',
  'Synthetic recovery album,Test band,CD,recovery-1,Folder',
  'Unique synthetic test,Test band,CD,recovery-2,Folder',
 ].join('\r\n'));
 await page.getByRole('checkbox',{name:/I reviewed/}).check();let writes=0;
 await page.route('**/api/v1/imports/commit?**',async route=>{
  writes++;
  const saved=await route.fetch();
  assert.ok(saved.ok(),await saved.text());
  await route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({detail:'Synthetic unconfirmed save'})});
 });
 await page.getByRole('button',{name:'Import 2 copies',exact:true}).click();
 await page.getByRole('heading',{name:'Import result needs checking',exact:true}).waitFor();
 assert.equal(writes,1);
 assert.equal(await page.getByRole('button',{name:'Import 2 copies',exact:true}).count(),0);
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await page.getByRole('button',{name:'Import CSV',exact:true}).click();
 await page.getByRole('button',{name:'Check this exact file',exact:true}).click();
 await page.getByRole('status').filter({hasText:'This exact file was already imported (2 copies)'}).waitFor();
 await page.getByRole('button',{name:'View previous import',exact:true}).click();
 await page.getByRole('button',{name:'View original rows',exact:true}).click();
 await page.getByRole('heading',{name:'Original source rows · Discogs Albums'}).waitFor();
 assert.equal(writes,1);
 const batches=await (await context.request.get(base+'/api/v1/imports')).json();
 assert.equal(batches.filter(b=>b.source==='discogs'&&b.copy_count===2).length,1);
 await page.getByRole('button',{name:'View Albums',exact:true}).click();
 await page.getByRole('heading',{name:'Albums',exact:true}).waitFor();
});

test('compare possible duplicates across imports on desktop and phone', async t => {
 const {page,context}=await pageFor(t);
 const seed = async (edition) => {
  const csvText = [
   'Series,Issue,Publisher,Quantity,Collection Status,Core ComicID,Variant Description',
   `Synthetic comparison,7,Test Press,1,In Collection,compare-7,${edition}`,
  ].join('\n');
  const {createHash}=await import('node:crypto');
  const digest=createHash('sha256').update(csvText).digest('hex');
  const response=await context.request.post(base+'/api/v1/imports/commit?source=clz&reviewed_sha256='+digest,{
   headers:{Origin:base,'Content-Type':'text/csv'},data:csvText,
  });
  assert.ok(response.ok(),await response.text());
  return (await response.json()).batch;
 };
 const earlier=await seed('Silver cover');
 await seed('Copper cover');
 const sourceRows=await context.request.get(base+`/api/v1/imports/${earlier.id}/rows`);
 const [{copy_id}]=await sourceRows.json();
 const shelfResponse=await context.request.post(base+'/api/v1/storage-locations',{
  headers:{Origin:base},data:{name:'Synthetic shelf'},
 });
 assert.ok(shelfResponse.ok());
 const shelf=await shelfResponse.json();
 const move=await context.request.post(base+`/api/v1/inventory/${copy_id}/location`,{
  headers:{Origin:base},data:{storage_location_id:shelf.id,expected_storage_revision:0},
 });
 assert.ok(move.ok());

 await page.getByText('Import history',{exact:true}).click();
 await page.getByRole('button',{name:'Review possible duplicates',exact:true}).first().click();
 await page.getByRole('button',{name:'Synthetic comparison',exact:true}).click();
 const review=page.getByRole('region',{name:'Compare copies'});
 const copies=review.getByRole('listitem');
 await copies.nth(1).getByText('Silver cover',{exact:true}).waitFor();
 assert.equal(await copies.count(),2);
 assert.equal(await copies.nth(0).getByText('Copper cover',{exact:true}).isVisible(),true);
 assert.equal(await copies.nth(1).getByText('Synthetic shelf',{exact:true}).isVisible(),true);
 const desktop=await Promise.all([copies.nth(0).boundingBox(),copies.nth(1).boundingBox()]);
 assert.ok(desktop[0].x<desktop[1].x);
 if(process.env.RELICRAT_SCREENSHOTS){
  await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
  await review.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/duplicates-desktop.png'});
 }

 await page.setViewportSize({width:320,height:840});
 const phone=await Promise.all([copies.nth(0).boundingBox(),copies.nth(1).boundingBox()]);
 assert.ok(phone[0].y<phone[1].y);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.RELICRAT_SCREENSHOTS)
  await review.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/duplicates-phone.png'});
 const selectPair=async()=>{
  await page.getByRole('button',{name:'Synthetic comparison',exact:true}).click();
  await copies.nth(0).getByRole('radio').check();
  await copies.nth(1).getByRole('radio').check();
 };
 const history=page.getByText('Decision history',{exact:true}).locator('..');
 await copies.nth(0).getByRole('radio').check();
 await copies.nth(1).getByRole('radio').check();
 await page.getByRole('button',{name:'Keep both',exact:true}).click();
 await page.getByText('Both copies kept.',{exact:true}).waitFor();
 await page.getByText('No possible duplicates need review for this import.',{exact:true}).waitFor();
 await history.getByRole('button',{name:'Undo',exact:true}).click();
 await page.getByText('Keep both decision undone.',{exact:true}).waitFor();
 await selectPair();
 await page.getByRole('button',{name:'Archive duplicate',exact:true}).click();
 const confirm=page.getByRole('button',{name:'Confirm archive',exact:true});
 assert.equal(await confirm.isDisabled(),true);
 await page.getByLabel('Which copy should stay in your collection?').selectOption({index:1});
 if(process.env.RELICRAT_SCREENSHOTS)
  await review.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/confirm-archive-phone.png'});
 await confirm.click();
 await page.getByText('Duplicate archived.',{exact:true}).waitFor();
 assert.equal((await context.request.get(base+`/api/v1/inventory/${copy_id}`)).status(),404);
 await history.getByRole('button',{name:'Undo',exact:true}).click();
 await page.getByText('Archived copy restored.',{exact:true}).waitFor();
 assert.equal((await context.request.get(base+`/api/v1/inventory/${copy_id}`)).status(),200);
 await page.getByRole('button',{name:'Synthetic comparison',exact:true}).click();
 await copies.nth(1).getByRole('button',{name:'Open copy',exact:true}).click();
 await page.getByRole('heading',{name:'Synthetic comparison #7',exact:true}).waitFor();
});

for (const [layout, viewport] of [
 ['desktop', {width:1440,height:1050}],
 ['mobile', {width:320,height:840}],
]) {
 test(`review, retry and undo overlapping CSV imports on ${layout}`, async t => {
  const {page,context}=await pageFor(t,viewport);
  const title=`Synthetic overlap ${layout}`;
  const header='Series,Issue,Publisher,Quantity,Collection Status,Core ComicID,Variant Description';
  const comic=(quantity,edition)=>`${title},7,Test Press,${quantity},In Collection,overlap-${layout},${edition}`;
  const original=[header,comic(1,'Silver cover')].join('\n');
  const changed=[
   header,comic(2,'Copper cover'),comic(1,'Gold cover'),
   `Synthetic new ${layout},1,Test Press,1,In Collection,new-${layout},First print`,
  ].join('\n');
  const imports=page.getByRole('region',{name:'CSV imports',exact:true});
  const result=imports.locator('section[aria-labelledby="csv-result-heading"]');
  const button=name=>imports.getByRole('button',{name,exact:true});
  const confirmImport=async count=>{
   await imports.getByRole('checkbox',{name:`I reviewed the preview and want to create ${count===1?'this physical copy':`these ${count} physical copies`}.`,exact:true}).check();
   const saved=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/imports/commit');
   await button(`Import ${count} ${count===1?'copy':'copies'}`).click();
   const response=await saved;
   assert.ok(response.ok(),await response.text());
   await result.getByRole('status').filter({hasText:`Imported ${count} physical ${count===1?'copy':'copies'} into Comics.`}).waitFor();
   return (await response.json()).batch;
  };
  const getJSON=async path=>{
   const response=await context.request.get(base+path);
   assert.ok(response.ok(),await response.text());
   return response.json();
  };
  const rows=batch=>getJSON(`/api/v1/imports/${batch.id}/rows`);

  await upload(page,'clz',original);
  const first=await confirmImport(1);
  const [silver]=await rows(first);
  const shelfName=`Synthetic ${layout} shelf`;
  const shelfResponse=await context.request.post(base+'/api/v1/storage-locations',{
   headers:{Origin:base},data:{name:shelfName},
  });
  assert.ok(shelfResponse.ok(),await shelfResponse.text());
  const shelf=await shelfResponse.json();
  const move=await context.request.post(base+`/api/v1/inventory/${silver.copy_id}/location`,{
   headers:{Origin:base},data:{storage_location_id:shelf.id,expected_storage_revision:0},
  });
  assert.ok(move.ok(),await move.text());

  await upload(page,'clz',changed);
  const review=imports.getByRole('region',{name:'Review possible duplicates before importing'});
  await review.getByText(`Silver cover · ${shelfName}`,{exact:false}).first().waitFor();
  assert.equal(await button('Import 4 copies').isDisabled(),true);
  await review.getByLabel('Decision for row 2',{exact:true}).selectOption('skip');
  assert.equal(await button('Import 2 copies').isDisabled(),true);
  await review.getByLabel('Decision for row 3',{exact:true}).selectOption('import');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const second=await confirmImport(2);
  const importedRows=await rows(second);
  assert.deepEqual(importedRows.map(row=>[row.row,row.copy_number,row.source['Variant Description']]),[
   [3,1,'Gold cover'],[4,1,'First print'],
  ]);

  await upload(page,'clz',changed);
  await imports.getByRole('status').filter({hasText:'This exact file was already imported (2 copies)'}).waitFor();
  assert.equal(await imports.getByRole('button',{name:/^Import \d+ copies$/}).count(),0);
  await button('View previous import').click();
  await result.getByRole('heading',{name:'Previous import',exact:true}).waitFor();
  await button('View original rows').click();
  await button('Open copy from row 3, copy 1').waitFor();
  assert.equal(await button('Open copy from row 2, copy 1').count(),0);
  const batches=await getJSON('/api/v1/imports');
  assert.deepEqual(batches.filter(batch=>batch.sha256===second.sha256).map(batch=>batch.id),[second.id]);
  assert.deepEqual(await rows(second),importedRows);

  await result.getByRole('button',{name:'Review possible duplicates',exact:true}).click();
  await button(title).click();
  const comparison=imports.getByRole('region',{name:'Compare copies'});
  const copies=comparison.locator('.duplicate-copies > li');
  await copies.filter({hasText:'Silver cover'}).getByRole('radio').check();
  await copies.filter({hasText:'Gold cover'}).getByRole('radio').check();
  await button('Archive duplicate').click();
  await comparison.getByLabel('Which copy should stay in your collection?').selectOption(importedRows[0].copy_id);
  await button('Confirm archive').click();
  await imports.getByText('Duplicate archived.',{exact:true}).waitFor();
  const copyPath=`/api/v1/inventory/${silver.copy_id}`;
  assert.equal((await context.request.get(base+copyPath)).status(),404);
  assert.equal((await context.request.get(base+`/api/v1/inventory/${importedRows[0].copy_id}`)).status(),200);

  const history=imports.getByText('Decision history',{exact:true}).locator('..');
  await openDisclosure(imports,'Decision history');
  const decision=history.getByRole('listitem').filter({hasText:/Archived .*Silver cover/});
  await decision.getByRole('button',{name:'Undo',exact:true}).click();
  await imports.getByText('Archived copy restored.',{exact:true}).waitFor();
  const restored=await getJSON(copyPath);
  assert.equal(restored.id,silver.copy_id);
  assert.equal(restored.storage_location_id,shelf.id);
  assert.deepEqual(await rows(first),[silver]);
 });
}

for (const [layout, viewport] of [
 ['desktop', {width:1440,height:1050}],
 ['mobile', {width:320,height:840}],
]) {
 test(`organize a large CSV import on ${layout}`, async t => {
  const {page,context}=await pageFor(t,viewport);
  const title=`Synthetic shelving ${layout}`;
  const importUrl=base+'/api/v1/imports';
  const post=async (path,data)=>{
   const response=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});
   assert.ok(response.ok(),await response.text());
   return response.json();
  };
  const unrelated=await post('inventory',{title:`${title} existing`,collection_type:'comic'});
  const existingShelf=await post('storage-locations',{name:`Existing ${layout} shelf`});
  const newShelf=await post('storage-locations',{name:`Imported ${layout} shelf`});
  const file=csv('clz',1000).replaceAll('Synthetic volume comic',title)
   .replace(/,In Collection,(\d+),/g,`,In Collection,shelving-${layout}-$1,`);
  await upload(page,'clz',file);
  await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();
  const saved=page.waitForResponse(response=>response.url().startsWith(importUrl+'/commit?'));
  await page.getByRole('button',{name:'Import 1000 copies',exact:true}).click();
  const response=await saved;
  assert.ok(response.ok(),await response.text());
  const {batch}=await response.json();
  const sources=await context.request.get(`${importUrl}/${batch.id}/rows?limit=2`);
  assert.ok(sources.ok(),await sources.text());
  const [placed,unplaced]=await sources.json();
  await post(`inventory/${placed.copy_id}/location`,{storage_location_id:existingShelf.id,expected_storage_revision:0});

  await page.getByRole('button',{name:'View imported copies',exact:true}).click();
  const scope=page.getByRole('button',{name:'View full collection',exact:true});
  await scope.waitFor();
  const inventory=page.getByRole('region',{name:'Comics',exact:true});
  const phone=page.viewportSize().width<760;
  await inventory.getByRole('status').filter({hasText:phone?'First 40 items':'20 items on this page'}).waitFor();
  await inventory.locator('#query').fill(`${title} existing`);
  await pressSearch(inventory);
  await inventory.getByRole('heading',{name:'Nothing matches'}).waitFor();
  await inventory.locator('#query').fill(title);
  await pressSearch(inventory);
  const pages=inventory.getByRole('navigation',{name:'Inventory pages'});
  if(!phone){
   await inventory.getByRole('status').filter({hasText:'20 items on this page'}).waitFor();
   await pages.getByRole('button',{name:'Next',exact:true}).click();
   await pages.getByText('Page 2',{exact:true}).waitFor();
   await inventory.getByRole('status').filter({hasText:'20 items on this page'}).waitFor();
  }
  // Far enough down that a phone has had to read more.
  const row=inventory.locator('.copy-row').nth(phone?45:0);if(phone){await inventory.getByRole('status').filter({hasText:'First 40 items'}).waitFor();await inventory.locator('.copy-row').nth(39).scrollIntoViewIfNeeded();}
  const rowId=await row.getAttribute('id');
  await row.click();
  await page.getByRole('heading',{name:new RegExp(title)}).waitFor();
  const back=page.getByRole('button',{name:'Back',exact:true});
  await back.click();
  if(phone)await row.waitFor();else await pages.getByText('Page 2',{exact:true}).waitFor();
  assert.equal(await inventory.locator('#query').inputValue(),title);
  assert.equal(await row.getAttribute('id'),rowId);
  assert.equal(await inventory.locator(`#copy-row-${unrelated.id}`).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

  await inventory.getByRole('button',{name:'Map imported storage boxes',exact:true}).click();
  const mapping=inventory.getByRole('region',{name:'Map imported storage boxes'});
  await mapping.getByRole('radio',{name:/Synthetic Box · 999 eligible, 1 preserved/}).check();
  await chooseLocation(mapping.getByLabel('Physical location',{exact:true}),newShelf.id);
  await mapping.getByRole('button',{name:'Preview storage mapping',exact:true}).click();
  const assign=mapping.getByRole('button',{name:'Assign 999 copies',exact:true});
  await assign.waitFor();
  assert.equal(await assign.isDisabled(),true);
  await mapping.getByRole('checkbox',{name:/I reviewed the 999 eligible copies/}).check();
  await assign.click();
  await mapping.getByRole('status').filter({hasText:`Added 999 copies to ${newShelf.name}. Preserved 1 copy.`}).waitFor();
  for(const [id,location] of [[placed.copy_id,existingShelf.id],[unplaced.copy_id,newShelf.id],[unrelated.id,null]]){
   const copy=await context.request.get(`${base}/api/v1/inventory/${id}`);
   assert.ok(copy.ok(),await copy.text());
   assert.equal((await copy.json()).storage_location_id,location);
  }

  await scope.click();
  assert.equal(await scope.count(),0);
  await inventory.locator('#query').fill(`${title} existing`);
  await pressSearch(inventory);
  await chooseView(page,'copies');
  await inventory.locator(`#copy-row-${unrelated.id}`).waitFor();
 });
}

test('download an agent prompt and import a reviewed video game recipe', async t => {
 const {page,context}=await pageFor(t,{width:390,height:844});
 await page.getByLabel('Export format',{exact:true}).selectOption('custom_recipe');
 await openDisclosure(page,'Create an import recipe with an AI app');
 const pending=page.waitForEvent('download');
 await page.getByRole('button',{name:'Download AI prompt',exact:true}).click();
 assert.equal((await pending).suggestedFilename(),'relicrat-import-recipe-prompt.txt');
 const recipe={schema_version:1,name:'Synthetic games',collection:'game',
  columns:{title:'Name',platform:'System',quantity:'Copies',manual:'Booklet'}};
 await page.getByLabel('Import recipe file (JSON)',{exact:true}).setInputFiles({
  name:'recipe.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(recipe))
 });
 await page.getByLabel('CSV file',{exact:true}).setInputFiles({
  name:'synthetic-games.csv',mimeType:'text/csv',
  buffer:Buffer.from('Name,System,Copies,Booklet\nRecipe smoke game,Synthetic console,2,present\n')
 });
 await page.getByRole('button',{name:'Preview import',exact:true}).click();
 await page.getByText('1 valid row → 2 physical copies in Video games.',{exact:true}).waitFor();
 await page.getByText('manual: present',{exact:true}).waitFor();
 await page.getByText('Synthetic console · 2 copies · CSV row 2',{exact:true}).waitFor();
 assert.equal((await (await context.request.get(base+'/api/v1/inventory?collection_type=game&q=Recipe%20smoke%20game')).json()).length,0);
 await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();
 await page.getByRole('button',{name:'Import 2 copies',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Imported 2 physical copies into Video games.'}).waitFor();
 const copies=await (await context.request.get(base+'/api/v1/inventory?collection_type=game&q=Recipe%20smoke%20game')).json();
 assert.equal(copies.length,2);
 assert.equal(new Set(copies.map(copy=>copy.id)).size,2);
 assert.ok(copies[0].release_id && copies[0].release_id===copies[1].release_id);
 assert.ok(copies.every(copy=>copy.game_contents.manual==='present'));
});

// Import covers the screen it was opened from. That screen keeps its state and is out of reach meanwhile.
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const focused=(page,id)=>page.waitForFunction(id=>document.activeElement?.id===id,id);
async function panelPage(t,width){
 const context=await browser.newContext({viewport:{width,height:width<760?844:1000}});t.after(()=>context.close());
 const post=async(path,data,type='application/json')=>{
  const response=await context.request.post(base+'/api/v1/'+path,{data,headers:{Origin:base,'Content-Type':type}});
  assert.ok(response.ok(),await response.text());return response.json();
 };
 const get=async path=>{const response=await context.request.get(base+'/api/v1/'+path);assert.ok(response.ok(),await response.text());return response.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});await skipSetup(context.request,base);
 const page=await context.newPage(),errors=[],dialogs=[];page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{dialogs.push(dialog.type()+': '+dialog.message());return dialog.dismiss();});
 t.after(()=>assert.deepEqual(errors,[]));
 const openImport=()=>openOver(page,async()=>{await showTools(page);await button(page,'Import CSV').click();await page.locator('.csv-import').waitFor();});
 const opener=()=>page.waitForFunction(()=>['Import CSV','More'].includes(document.activeElement?.textContent));
 const resize=async next=>{await page.setViewportSize({width:next,height:next<760?844:1000});};
 return {context,page,post,get,dialogs,openImport,opener,resize};
}
const album=(title,count=1)=>['Title,Artist,Format,release_id',...Array.from({length:count},(_,i)=>`${title} ${String(i).padStart(2,'0')},Synthetic band,CD,${title}-${i}`)].join('\r\n');
async function choose(page,text){
 await page.getByLabel('Export format',{exact:true}).selectOption('discogs');
 await page.getByLabel('CSV file',{exact:true}).setInputFiles({name:'panel.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
}
// Everything a keyboard can reach, in order, from the top of the page.
async function tabStops(page){
 return page.evaluate(()=>[...document.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]')]
  .filter(node=>!node.disabled&&node.checkVisibility()).map(node=>node.closest('.csv-import')?'import':node.closest('.collection,.item-intake,.copy-inspector,.appearance,#collection-management')?'covered':node.closest('.collection-sidebar')?'rail':'header'));
}

for(const width of [1440,390]){
 test(`Import has its own panel and returns to the same browse state at ${width}px`,async t=>{
  const {page,post,openImport,opener}=await panelPage(t,width);
  const {createHash}=await import('node:crypto');
  const title=`Synthetic panel ${width}`,text=album(title,45);
  await post('imports/commit?source=discogs&reviewed_sha256='+createHash('sha256').update(text).digest('hex'),text,'text/csv');
  await page.goto(base);await chooseCollection(page,'record');
  const phone=width<760;await chooseView(page,'copies');await sortBy(page,'title');await filterPlace(page,'unassigned');
  await page.getByRole('searchbox').fill(title);await pressSearch(page);
  await showCovers(page);
  // A phone's list grows. A wide window has pages.
  if(!phone){await button(page,'Next').click();await page.getByRole('navigation',{name:'Inventory pages'}).getByText('Page 2',{exact:true}).waitFor();}
  await page.locator('.copy-row').filter({hasText:title+' 25'}).waitFor();if(phone)await page.locator('.copy-row').nth(39).waitFor();
  const seen=()=>page.evaluate(()=>({
   title:document.querySelector('#collection-title').textContent,search:document.querySelector('#query').value,
   storage:document.querySelector('#collection-storage-filter')?.value,sort:document.querySelector('#copy-sort')?.value,options:document.querySelector('.list-options-button')?.textContent,
   layout:document.querySelector('.inventory-results').className,page:document.querySelector('.collection .pagination span')?.textContent,
   rows:[...document.querySelectorAll('.collection .copy-row')].map(row=>row.id),
  }));
  const before=await seen();assert.equal(before.rows.length,phone?40:20);
  let listReads=0;page.on('request',request=>{if(request.url().includes('/inventory?'))listReads++;});
  await openImport();await focused(page,'import-title');
  assert.equal(await page.getByRole('heading',{level:1}).innerText(),'Import a collection');
  for(const covered of ['.collection','.item-intake','.copy-inspector','.appearance > *','#collection-management','.collection-tools'])
   for(const node of await page.locator(covered).all())assert.equal(await node.isVisible(),false,covered);
  assert.equal(await page.locator('.collection-sidebar').isVisible(),width>=760);
  assert.equal((await tabStops(page)).includes('covered'),false);
  assert.equal(await page.locator('.skip-link').getAttribute('href'),'#import-title');
  await page.getByText('This import creates copies. Storage labels in the file do not place them. Map those labels later in a separate reviewed move.',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/import-choose-${width}.png`,fullPage:true});}
  // Appearance and Manage collections take Import's place rather than joining it.
  for(const [name,panel] of [['Appearance','#appearance-editor'],['Manage collections','#collection-management']]){
   await moreTab(page).click();
   await button(page,name).click();await page.locator(panel).waitFor();
   assert.equal(await page.locator('.csv-import').isVisible(),false);assert.equal(await page.locator('.collection').isVisible(),false);
   await moreTab(page).click();
   await button(page,name==='Appearance'?'Close appearance':name).click();
   if(!await page.locator('.csv-import').isVisible())await openImport();
  }
  await button(page,'Back').click();await opener();
  assert.deepEqual(await seen(),before);assert.equal(listReads,0);
  assert.equal(await page.locator('.csv-import').isVisible(),false);
 });

 test(`unfinished work stays behind Import without a question at ${width}px`,async t=>{
  const {page,post,dialogs,openImport,opener,resize}=await panelPage(t,width);
  const stamp=`${width} ${Date.now()}`;
  const box=await post('storage-locations',{name:'Synthetic panel box '+stamp});
  const copy=await post('inventory',{title:'Synthetic panel copy '+stamp,collection_type:'other'});
  await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
  const visit=async()=>{
   await openImport();
   await resize(width<760?1440:390);assert.ok(await page.locator('.csv-import').isVisible());
   assert.equal((await tabStops(page)).includes('covered'),false);
   await resize(width);await button(page,'Back').click();await opener();
  };
  await page.goto(base+'/?location='+box.id);await page.getByRole('heading',{name:box.name,exact:true}).waitFor();
  await button(page,'Check contents').click();
  const check=page.getByRole('region',{name:'Check location contents',exact:true});
  await check.getByRole('checkbox').check();await check.getByLabel('Extra item',{exact:true}).fill('Synthetic extra');
  await visit();
  assert.equal(await page.getByRole('heading',{name:box.name,exact:true}).isVisible(),true);
  assert.equal(await check.getByRole('checkbox').isChecked(),true);assert.equal(await check.getByLabel('Extra item',{exact:true}).inputValue(),'Synthetic extra');

  await button(page,'Open '+copy.title).click();await button(page,'Edit details').click();
  await page.locator('#copy-title').fill('Unsaved synthetic title');
  await visit();
  assert.equal(await page.locator('#copy-title').inputValue(),'Unsaved synthetic title');assert.ok(await page.locator('#copy-title').isVisible());
  // Leaving still asks its own question, once, wherever the edits are covered from.
  await openImport();
  if(width<760){
   // On a phone the RelicRat link is on Home, which keeps the edits too.
   await button(page,'Back').click();await mainTab(page,'Home').click();await page.locator('a.brand').click();
   assert.equal(dialogs.length,1);assert.match(dialogs[0],/^confirm: Discard the unsaved changes/);
   await page.goBack();await page.locator('#copy-title').waitFor();
  }else{
   await page.locator('a.brand').click();
   assert.equal(dialogs.length,1);assert.match(dialogs[0],/^confirm: Discard the unsaved changes/);
   assert.ok(await page.locator('.csv-import').isVisible());
   await button(page,'Back').click();
  }
  await button(page,'Back').click();await button(page,'Back').click();
  // From this location, Add an item asks for a collection like any other start.
  await button(page,'Add an item to '+box.name).click();await page.locator('#intake-destination').selectOption('other');
  await page.locator('#find-title').fill('Unfinished synthetic item');
  await visit();
  assert.ok(await page.locator('.item-intake').isVisible());assert.equal(await page.locator('#find-title').inputValue(),'Unfinished synthetic item');

  // A save still being sent, then unclear, keeps its draft and lock.
  let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
  await page.route(url=>url.pathname==='/api/v1/inventory',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   sends++;await held;return route.fulfill({status:502,json:{detail:'Synthetic lost save'}});
  });
  await button(page,'Save item').click();await button(page,'Saving…').waitFor();
  // Import does not cover it in either state. On a phone the check is made with the phone turned sideways.
  const refused=async()=>{await openOver(page,async()=>{await showTools(page);await button(page,'Import CSV').click();await page.waitForTimeout(150);});assert.equal(await page.locator('.csv-import').isVisible(),false);assert.equal(await page.locator('#find-title').isVisible(),true);};
  await refused();release();
  await page.locator('.item-intake').getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();
  assert.equal(await page.locator('#find-title').inputValue(),'Unfinished synthetic item');
  await refused();
  // Back leaves it for the location, where Import opens. Sign out from inside the panel asks the one question from RAT-15.
  await button(page,'Back').click();await openImport();dialogs.length=0;
  await moreTab(page).click();
  await button(page,'Sign out').click();
  assert.equal(dialogs.length,1);assert.match(dialogs[0],/^confirm: Your last Add an item save is not confirmed/);
  assert.equal(sends,1);
 });

 test(`a file, preview and decisions survive leaving Import at ${width}px`,async t=>{
  const {page,post,openImport,opener}=await panelPage(t,width);
  const {createHash}=await import('node:crypto');
  const title=`Synthetic kept ${width}`,first=album(title);
  await post('imports/commit?source=discogs&reviewed_sha256='+createHash('sha256').update(first).digest('hex'),first,'text/csv');
  const visit=async()=>{await button(page,'Back').click();await opener();await openImport();};
  await page.goto(base);await openImport();await choose(page,album(title,2));await visit();
  assert.equal(await page.getByLabel('CSV file',{exact:true}).evaluate(input=>input.files[0]?.name),'panel.csv');
  assert.equal(await page.getByLabel('Export format',{exact:true}).inputValue(),'discogs');
  let previews=0;page.on('request',request=>{if(request.url().includes('/imports/preview'))previews++;});
  await button(page,'Preview import').click();
  await page.getByLabel('Decision for row 2',{exact:true}).selectOption('skip');
  await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();
  if(process.env.RELICRAT_SCREENSHOTS)await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/import-review-${width}.png`,fullPage:true});
  await visit();await focused(page,'csv-review-heading');
  assert.equal(await page.getByLabel('Decision for row 2',{exact:true}).inputValue(),'skip');
  assert.equal(await page.getByRole('checkbox',{name:/I reviewed the preview/}).isChecked(),true);
  assert.equal(await button(page,'Import 1 copy').isEnabled(),true);assert.equal(previews,1);
 });

 for(const outcome of ['confirmed','dropped','rejected'])test(`a held import that is then ${outcome} is sent once and waits in the panel at ${width}px`,async t=>{
  const {page,get,openImport,opener,resize}=await panelPage(t,width);
  const title=`Synthetic held ${outcome} ${width}`;
  let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/v1/imports/commit?**',async route=>{
   sends++;await held;
   if(outcome==='rejected')return route.fulfill({status:409,json:{detail:'Synthetic rejection'}});
   const saved=await route.fetch();assert.ok(saved.ok(),await saved.text());
   return outcome==='dropped'?route.abort('failed'):route.fulfill({response:saved});
  });
  await page.goto(base);await openImport();await choose(page,album(title));await button(page,'Preview import').click();
  await page.getByRole('checkbox',{name:/I reviewed the preview/}).check();
  await button(page,'Import 1 copy').dblclick();
  await page.getByText('Working… Keep this page open.',{exact:true}).waitFor();
  await button(page,'Back').click();await opener();
  // Coming back while it is being sent offers nothing to send again.
  await openImport();assert.equal(await button(page,'Import 1 copy').isDisabled(),true);
  await resize(width<760?1440:390);assert.equal(await button(page,'Import 1 copy').isDisabled(),true);await resize(width);
  await button(page,'Back').click();await opener();
  const answered=page.waitForEvent(outcome==='dropped'?'requestfailed':'requestfinished',request=>request.url().includes('/imports/commit?'));
  release();await answered;
  await page.locator('#csv-file:enabled').waitFor({state:'attached'});
  assert.equal(await page.locator('.csv-import').isVisible(),false);
  await openImport();
  if(outcome==='confirmed'){
   await focused(page,'csv-result-heading');
   await page.getByRole('status').filter({hasText:'Imported 1 physical copy into Albums.'}).waitFor();
   if(process.env.RELICRAT_SCREENSHOTS)await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/import-result-${width}.png`,fullPage:true});
   await button(page,'View imported copies').click();await focused(page,'collection-title');
   await page.locator('.copy-row').filter({hasText:title}).waitFor();assert.equal(await page.locator('.copy-row').count(),1);
   await button(page,'View full collection').waitFor();
  }else if(outcome==='dropped'){
   await focused(page,'csv-recover-heading');
   await page.getByRole('alert').filter({hasText:'Preview the same file again'}).waitFor();
   if(process.env.RELICRAT_SCREENSHOTS)await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/import-unclear-${width}.png`,fullPage:true});
   await button(page,'Check this exact file').click();
   await page.getByRole('status').filter({hasText:'This exact file was already imported (1 copies)'}).waitFor();
  }else{
   await page.getByRole('alert').filter({hasText:'Synthetic rejection'}).waitFor();
   assert.equal(await page.getByLabel('CSV file',{exact:true}).evaluate(input=>input.files[0]?.name),'panel.csv');
  }
  assert.equal(sends,1);
  assert.equal((await get('inventory?limit=10&q='+encodeURIComponent(title))).length,outcome==='rejected'?0:1);
 });
}

test('phone home shows at most one way into Import',async t=>{
 const {page,openImport,opener}=await panelPage(t,390);
 const ways=()=>page.getByRole('button',{name:/import/i}).filter({visible:true}).allInnerTexts();
 await page.goto(base);await page.getByRole('heading',{name:'Your collections',exact:true}).waitFor();
 assert.deepEqual(await ways(),[]);
 await moreTab(page).click();assert.deepEqual(await ways(),['Collection tools and imports']);
 await button(page,'Collection tools and imports').click();assert.deepEqual(await ways(),['Import CSV']);
 await button(page,'Import CSV').click();await focused(page,'import-title');
 assert.equal(await page.locator('.collection-sidebar').isVisible(),false);
 await moreTab(page).click();await button(page,'Close imports').click();await opener();
 await page.getByRole('heading',{name:'Your collections',exact:true}).waitFor();assert.deepEqual(await ways(),[]);
 // The same holds after Appearance has covered an open Collection tools.
 await showTools(page);await moreTab(page).click();await button(page,'Appearance').click();
 await moreTab(page).click();await button(page,'Close appearance').click();
 await page.getByRole('heading',{name:'Your collections',exact:true}).waitFor();assert.deepEqual(await ways(),['Import CSV']);
 await openImport();
});
