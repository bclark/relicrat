import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {chooseCollection,chooseLocation,skipSetup,openMove,pressSearch} from './journey-test-helpers.mjs';
import {BinaryBitmap,DecodeHintType,HybridBinarizer,QRCodeReader,RGBLuminanceSource} from '@zxing/library';

const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742','Use only a disposable loopback test stack');
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});});
after(async()=>{await browser?.close();});

for(const width of [1440,390]){
  test(`location counts stay honest, refresh and wrap at ${width}`,async t=>{
    const context=await browser.newContext({viewport:{width,height:1050}});
    t.after(()=>context.close());
    const api=base+'/api/v1/';
    const post=async(path,data,headers={})=>{
      const response=await context.request.post(api+path,{headers:{Origin:base,...headers},data});
      assert.ok(response.ok(),await response.text());return response.json();
    };
    const get=async path=>{const response=await context.request.get(api+path);assert.ok(response.ok(),await response.text());return response.json();};
    await post('auth/login',{password:'synthetic-only-owner-password'});
    const name=`${width===1440?'D':'M'}${'x'.repeat(118)}`;
    assert.equal(name.length,119);
    const root=await post('storage-locations',{name});
    const empty=await post('storage-locations',{name:`Count empty shelf ${width}`});
    const children=[];
    for(let i=0;i<22;i++)children.push(await post('storage-locations',{name:`Count nested ${width} box ${i}`,parent_id:root.id}));
    const makeCopy=async(title,location)=>{
      const copy=await post('inventory',{title,collection_type:'other'});
      return location?post(`inventory/${copy.id}/location`,{storage_location_id:location.id,expected_storage_revision:0}):copy;
    };
    const direct=await makeCopy(`Count direct ${width}`,root);
    await makeCopy(`Count nested one ${width}`,children[0]);
    await makeCopy(`Count nested two ${width}`,children[0]);
    await makeCopy(`Count loose ${width}`);
    const expectedUnassigned=(await get('storage-locations/copy-counts?include_unassigned=true')).unassigned;
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
    let release;
    const held=new Promise(resolve=>{release=resolve;});
    let countMode='held';
    const countRequests=[];
    await page.route('**/api/v1/storage-locations/copy-counts?**',async route=>{
      countRequests.push(new URL(route.request().url()).searchParams.getAll('location_id'));
      if(countMode==='held')await held;
      if(countMode==='failed')return route.fulfill({status:503,json:{detail:'Synthetic count read failure'}});
      if(countMode==='malformed')return route.fulfill({status:200,json:{locations:{},unassigned:null}});
      return route.continue();
    });
    await page.goto(base);
    await page.getByRole('button',{name:'Browse locations',exact:true}).click();
    const roots=page.getByRole('region',{name:'Top-level locations',exact:true});
    const rootButton=roots.getByRole('button',{name,exact:true});
    const emptyButton=roots.getByRole('button',{name:empty.name,exact:true});
    await rootButton.waitFor();
    await rootButton.getByText('Loading count…',{exact:true}).waitFor();
    assert.equal(await rootButton.isEnabled(),true);
    for(const wrong of ['Empty','0 items'])assert.equal(await rootButton.getByText(wrong,{exact:true}).count(),0);
    countMode='failed';release();
    await rootButton.getByText('Count unavailable',{exact:true}).waitFor();
    assert.equal(await rootButton.isEnabled(),true);
    assert.equal(await roots.getByText('Empty',{exact:true}).count(),0,'A failed count never reads as empty');
    const unassignedRetry=page.getByRole('button',{name:'Retry unassigned count',exact:true});
    await unassignedRetry.waitFor();
    const retryBox=await unassignedRetry.boundingBox();
    const listBox=await roots.boundingBox();
    assert.ok(listBox.y-(retryBox.y+retryBox.height)>=8,'Count Retry has space before the list');
    countMode='malformed';
    const countRetry=roots.getByRole('button',{name:'Retry item counts',exact:true});
    await countRetry.focus();await countRetry.press('Enter');
    await rootButton.getByText('Count unavailable',{exact:true}).waitFor();
    assert.ok(await roots.getByRole('heading',{name:'Top-level locations',exact:true}).evaluate(node=>node===document.activeElement),'Count Retry retains useful keyboard focus');
    assert.equal(await rootButton.isEnabled(),true);
    countMode='success';
    await roots.getByRole('button',{name:'Retry item counts',exact:true}).click();
    await rootButton.getByText('3 items, 1 directly here',{exact:true}).waitFor();
    await emptyButton.getByText('Empty',{exact:true}).waitFor();
    await unassignedRetry.focus();await unassignedRetry.press('Enter');
    const unassigned=page.getByRole('button',{name:'Unassigned',exact:true});
    await unassigned.getByText(`${expectedUnassigned} ${expectedUnassigned===1?'item':'items'}`,{exact:true}).waitFor();
    assert.ok(await unassigned.evaluate(node=>node===document.activeElement),'Unassigned Retry returns focus to its location button');
    assert.equal(await unassigned.locator('.location-copy-count').evaluate(node=>getComputedStyle(node).textDecorationLine),'none');
    assert.equal(await rootButton.getAttribute('aria-label'),name);
    assert.equal(await rootButton.locator('span').first().innerText(),name);
    assert.match(await rootButton.getAttribute('aria-description'),/^3 items, 1 directly here$/);
    assert.ok(await rootButton.evaluate(node=>node.scrollWidth<=node.clientWidth));
    if(width===390){
      assert.ok(await rootButton.locator('span').first().evaluate(node=>node.getBoundingClientRect().height>parseFloat(getComputedStyle(node).lineHeight)),'The full unbroken name wraps');
      for(const button of [rootButton,emptyButton,unassigned])assert.ok(await button.evaluate(node=>{
        const name=node.querySelector('span').getBoundingClientRect();
        return node.querySelector('.location-copy-count').getBoundingClientRect().top>=name.bottom;
      }),'Phone counts consistently follow the name');
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.RELICRAT_SCREENSHOTS){
      await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
      await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/locations-${width}.png`,fullPage:true});
    }
    await rootButton.click();
    const nested=page.getByRole('region',{name:'Nested locations',exact:true});
    await nested.getByRole('button',{name:children[0].name,exact:true}).getByText('2 items',{exact:true}).waitFor();
    await page.locator(`#copy-row-${direct.id}`).waitFor();
    await nested.getByRole('button',{name:'Next locations',exact:true}).click();
    await nested.getByRole('button',{name:children[21].name,exact:true}).getByText('Empty',{exact:true}).waitFor();
    assert.ok(countRequests.some(ids=>ids.length===20),'A single count request serves the directory page');
    assert.ok(countRequests.every(ids=>ids.length<=20));
    await nested.getByRole('button',{name:'Previous locations',exact:true}).click();
    await nested.getByRole('button',{name:children[0].name,exact:true}).waitFor();

    // Return to Locations after adding, moving and bulk-moving copies.
    const added=await makeCopy(`Count added ${width}`,root);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await rootButton.getByText('4 items, 2 directly here',{exact:true}).waitFor();
    await rootButton.click();
    await post(`inventory/${added.id}/location`,{storage_location_id:empty.id,expected_storage_revision:1});
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await rootButton.getByText('3 items, 1 directly here',{exact:true}).waitFor();
    await emptyButton.getByText('1 item',{exact:true}).waitFor();
    await rootButton.click();
    await post(`storage-locations/${empty.id}/move-copies`,{expected_path:[{id:empty.id,name:empty.name}],copies:[{id:direct.id,expected_storage_revision:1}]});
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await rootButton.getByText('2 items',{exact:true}).waitFor();
    await emptyButton.getByText('2 items',{exact:true}).waitFor();

    // Use the existing reviewed duplicate-removal API, rather than a test-only delete.
    const imported=[];
    for(const edition of ['First','Second']){
      const csv=`Series,Issue,Publisher,Quantity,Collection Status,Core ComicID,Variant Description\nCount removed ${width},1,Synthetic,1,In Collection,count-${width},${edition}`;
      const hash=createHash('sha256').update(csv).digest('hex');
      const {batch}=await post(`imports/commit?source=clz&reviewed_sha256=${hash}`,csv,{'Content-Type':'text/csv'});
      const rows=await get(`imports/${batch.id}/rows`);
      imported.push({batch,copy:await get(`inventory/${rows[0].copy_id}`)});
    }
    const removed=await post(`inventory/${imported[0].copy.id}/location`,{storage_location_id:empty.id,expected_storage_revision:0});
    await emptyButton.click();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await emptyButton.getByText('3 items',{exact:true}).waitFor();
    await emptyButton.click();
    await post(`imports/${imported[1].batch.id}/duplicate-decisions`,{
      request_id:randomUUID(),first_id:removed.id,second_id:imported[1].copy.id,
      first_updated_at:removed.updated_at,second_updated_at:imported[1].copy.updated_at,archive_id:removed.id,
    });
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await emptyButton.getByText('2 items',{exact:true}).waitFor();
    await emptyButton.click();
    await page.locator(`#copy-row-${direct.id}`).waitFor();
    await page.locator(`#copy-row-${added.id}`).waitFor();
    // The rows read last time may show until this read is answered.
    await page.locator(`#copy-row-${removed.id}`).waitFor({state:'detached'});

    // A failed directory-name read still has its existing Retry path.
    await page.route('**/api/v1/storage-locations?root_only=true&**',route=>route.fulfill({status:503,json:{detail:'Synthetic directory read failure'}}),{times:1});
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await roots.getByRole('button',{name:'Retry locations',exact:true}).waitFor();
    assert.equal(await roots.getByRole('button',{name:'Retry item counts',exact:true}).count(),0);
    await roots.getByRole('button',{name:'Retry locations',exact:true}).click();
    await rootButton.getByText('2 items',{exact:true}).waitFor();
    assert.ok(await roots.getByRole('heading',{name:'Top-level locations',exact:true}).evaluate(node=>node===document.activeElement));
  });
}

for(const [width,height] of [[1440,1000],[800,900],[412,915]]){
  test(`a location leads to its nested places, then its items, at ${width}`,async t=>{
    const context=await browser.newContext({viewport:{width,height}});
    t.after(()=>context.close());
    const post=async(path,data)=>{const response=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(response.ok(),await response.text());return response.json();};
    await post('auth/login',{password:'synthetic-only-owner-password'});
    await skipSetup(context.request,base);
    const place=(name,parent)=>post('storage-locations',{name:`${name} ${width}`,parent_id:parent?.id});
    const fill=async(location,number,label)=>{for(let i=0;i<number;i++){
      const copy=await post('inventory',{title:`Synthetic ${label} ${i} at ${width}`,collection_type:'comic'});
      await post(`inventory/${copy.id}/location`,{storage_location_id:location.id,expected_storage_revision:0});
    }};
    const study=await place('Study'),shelf=await place('Tall shelf',study),box=await place('Short box, A to L',shelf),bare=await place('Spare box',study);
    await fill(shelf,2,'shelf comic');await fill(box,3,'boxed comic');
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));
    const shot=async name=>{if(!process.env.RELICRAT_SCREENSHOTS)return;await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/${name}-${width}.png`});};
    const button=name=>page.getByRole('button',{name,exact:true}),box4=locator=>locator.boundingBox();
    const heading=name=>page.getByRole('heading',{name,exact:true,level:1});
    const main=page.locator('.collection'),total=page.locator('.location-total');
    // Every control is big enough, and no two are closer than 8px.
    const spaced=async(locators)=>{
      const boxes=[];for(const locator of locators){const found=await box4(locator);assert.ok(found.height>=48,`${await locator.innerText()} is ${found.height}px high`);boxes.push(found);}
      boxes.forEach((a,i)=>boxes.slice(i+1).forEach(b=>assert.ok(Math.max(b.x-(a.x+a.width),a.x-(b.x+b.width),b.y-(a.y+a.height),a.y-(b.y+b.height))>=7.9,JSON.stringify([a,b]))));
    };
    await page.goto(base);
    await button('Browse locations').click();
    const roots=page.getByRole('region',{name:'Top-level locations',exact:true});
    while(!await roots.getByRole('button',{name:study.name,exact:true}).count()){
      await roots.getByRole('listitem').first().waitFor();
      if(await roots.getByRole('button',{name:study.name,exact:true}).count())break;
      await button('Next locations').click();
    }
    const studyRow=roots.getByRole('button',{name:study.name,exact:true});
    // Nothing is placed directly in Study, so only the total is worth saying.
    await studyRow.getByText('5 items',{exact:true}).waitFor();
    await button('Unassigned').getByText(/^\d+ items?$/).waitFor();
    await spaced([button('Add location'),page.locator('.location-attention>summary'),button('Unassigned'),studyRow]);
    const list=await box4(roots.locator('ul')),row=await box4(studyRow);
    assert.ok(Math.abs(row.width-list.width)<1&&Math.abs(row.x-list.x)<1,'The row fills the list');
    assert.equal(await roots.locator('ul').evaluate(node=>getComputedStyle(node).listStyleType),'none');
    await shot('index');

    // The far end of the row opens it too.
    await studyRow.click({position:{x:row.width-4,y:row.height/2}});
    await heading(study.name).waitFor();
    await total.getByText('5 items',{exact:true}).waitFor();
    const nested=page.getByRole('region',{name:'Nested locations',exact:true});
    const shelfRow=nested.getByRole('button',{name:shelf.name,exact:true}),bareRow=nested.getByRole('button',{name:bare.name,exact:true});
    await shelfRow.getByText('5 items, 2 directly here',{exact:true}).waitFor();
    await bareRow.getByText('Empty',{exact:true}).waitFor();
    await main.getByRole('heading',{name:'No items directly here',exact:true}).waitFor();
    await main.getByText(`5 items are in the locations inside ${study.name}. Open one above to look inside.`,{exact:true}).waitFor();
    assert.equal(await main.getByText(/There are no copies here|Nothing matches|Nothing here yet/).count(),0);
    await spaced([button('Check contents'),page.locator('#location-more'),shelfRow,bareRow,button('Add an item to '+study.name)]);
    await shot('nested-only');

    await shelfRow.click();await heading(shelf.name).waitFor();
    await total.getByText('5 items, 2 directly here',{exact:true}).waitFor();
    const boxRow=nested.getByRole('button',{name:box.name,exact:true});await boxRow.getByText('3 items',{exact:true}).waitFor();
    const first=main.locator('.copy-row').first();await first.waitFor();
    const tops=[];for(const part of [heading(shelf.name),total,button('Check contents'),boxRow,button('Add an item to '+shelf.name),first])tops.push((await box4(part)).y);
    assert.deepEqual(tops,[...tops].sort((a,b)=>a-b),'Name, total, main action, nested places, items');
    assert.equal(await main.locator('button.primary').count(),1,'One main button');
    await shot('nested-and-items');

    await boxRow.click();await heading(box.name).waitFor();
    await total.getByText('3 items',{exact:true}).waitFor();
    await total.getByText(`In ${study.name} / ${shelf.name}`,{exact:true}).waitFor();
    await nested.getByText('No nested locations.',{exact:true}).waitFor();await first.waitFor();
    if(width===412){const seen=await box4(first);assert.ok(seen.y+seen.height<=height,`The first item ends at ${seen.y+seen.height}px`);}
    await shot('box');

    // The rest waits behind More, by keyboard too.
    const more=page.locator('#location-more'),rest=[button('Rename or move location'),page.getByRole('link',{name:'Print QR label',exact:true}),button('Add nested location'),button('Move items here')];
    for(const control of rest)assert.equal(await control.count(),0);
    await more.focus();await more.press('Enter');assert.equal(await more.getAttribute('aria-expanded'),'true');
    // On a phone the menu lies over the page, so its own controls are the neighbors there.
    await spaced([...width<=760?[]:[button('Check contents')],more,...rest]);
    await shot('more');
    await page.keyboard.press('Tab');assert.ok(await rest[0].evaluate(node=>node===document.activeElement));
    await page.keyboard.press('Escape');assert.equal(await more.getAttribute('aria-expanded'),'false');
    assert.ok(await more.evaluate(node=>node===document.activeElement));
    await more.click();await rest[0].click();
    const name=page.getByRole('form',{name:'Edit location',exact:true}).getByLabel('Location name');
    assert.ok(await name.evaluate(node=>node===document.activeElement));assert.equal(await more.getAttribute('aria-expanded'),'false');
    await button('Cancel').click();assert.ok(await more.evaluate(node=>node===document.activeElement));
    await page.locator('#query').fill('no such item');await pressSearch(page);
    await main.getByRole('heading',{name:'No matching items directly here',exact:true}).waitFor();

    // A count that fails, or comes from an older server without totals, never reads as empty.
    let answer={status:503,json:{detail:'Synthetic count read failure'}};
    await page.route('**/api/v1/storage-locations/copy-counts?**',route=>answer?route.fulfill(answer):route.continue());
    await page.goto(`${base}/?location=${study.id}`);await heading(study.name).waitFor();
    for(const next of [{status:200,json:{locations:{[study.id]:0},unassigned:null}},null]){
      await total.getByText('Count unavailable',{exact:true}).waitFor();
      await shelfRow.getByText('Count unavailable',{exact:true}).waitFor();
      await main.getByText('Items in nested locations could not be counted.',{exact:true}).waitFor();
      assert.equal(await main.getByText(/^(Empty|Nothing here yet)$/).count(),0);
      answer=next;await button('Retry item count').click();
    }
    await total.getByText('5 items',{exact:true}).waitFor();
    await button('Retry item counts').click();await bareRow.getByText('Empty',{exact:true}).waitFor();
    await bareRow.click();await heading(bare.name).waitFor();
    await total.getByText('Empty',{exact:true}).waitFor();await main.getByRole('heading',{name:'Nothing here yet',exact:true}).waitFor();
    // Enlarged text still wraps inside the page.
    await page.evaluate(()=>{document.documentElement.style.fontSize='150%';});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
}

test('an empty Locations page points to Add location, and a new name takes focus',async t=>{
  const context=await browser.newContext({viewport:{width:412,height:915}});
  t.after(()=>context.close());
  const login=await context.request.post(base+'/api/v1/auth/login',{headers:{Origin:base},data:{password:'synthetic-only-owner-password'}});
  assert.ok(login.ok(),await login.text());
  await skipSetup(context.request,base);
  const page=await context.newPage();
  await page.route('**/api/v1/storage-locations?root_only=true&**',route=>route.fulfill({status:200,json:[]}));
  await page.goto(base);
  await page.getByRole('button',{name:'Browse locations',exact:true}).click();
  await page.getByText('No locations yet. Choose Add location to create your first one.',{exact:true}).waitFor();
  const add=page.getByRole('button',{name:'Add location',exact:true});
  await add.click();
  assert.ok(await page.getByLabel('Location name',{exact:true}).evaluate(node=>node===document.activeElement));
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.ok(await add.evaluate(node=>node===document.activeElement));
});

for(const [layout,viewport] of [
  ['desktop',{width:1440,height:1050}],
  ['mobile',{width:320,height:840}],
]){
  test(`browse nested locations and move a copy on ${layout}`,async t=>{
    const context=await browser.newContext({viewport});
    t.after(()=>context.close());
    const api=base+'/api/v1/';
    const post=async(path,data)=>{
      const response=await context.request.post(api+path,{headers:{Origin:base},data});
      assert.ok(response.ok(),await response.text());
      return response.json();
    };
    await post('auth/login',{password:'synthetic-only-owner-password'});
    const shelf=await post('storage-locations',{name:`Synthetic location-browser ${layout} shelf`});
    const boxA=await post('storage-locations',{name:`Box A ${layout}`,parent_id:shelf.id});
    const boxB=await post('storage-locations',{name:`Box B ${layout}`,parent_id:shelf.id});
    const prefix=`Synthetic ${layout} copy`;
    const unassigned=await post('inventory',{title:`${prefix} unassigned`,collection_type:'other'});
    for(let i=0;i<22;i++){
      const copy=await post('inventory',{title:`${prefix} ${i}`,collection_type:i%2?'record':'comic'});
      await post(`inventory/${copy.id}/location`,{storage_location_id:boxA.id,expected_storage_revision:0});
    }

    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await page.goto(base);
    await page.getByRole('button',{name:'Browse locations',exact:true}).click();
    const roots=page.getByRole('region',{name:'Top-level locations',exact:true});
    await roots.getByRole('button',{name:shelf.name,exact:true}).waitFor();
    assert.equal(await roots.getByRole('button',{name:boxA.name,exact:true}).count(),0);

    await page.getByRole('button',{name:'Unassigned',exact:true}).click();
    const unassignedView=page.getByRole('region',{name:'Unassigned',exact:true});
    await unassignedView.locator('#query').fill(`${prefix} unassigned`);
    await pressSearch(unassignedView);
    await unassignedView.locator(`#copy-row-${unassigned.id}`).waitFor();
    await page.getByRole('button',{name:'Back',exact:true}).click();

    await roots.getByRole('button',{name:shelf.name,exact:true}).click();
    const nested=page.getByRole('region',{name:'Nested locations',exact:true});
    await nested.getByRole('button',{name:boxA.name,exact:true}).click();
    const contents=page.getByRole('region',{name:boxA.name,exact:true});
    const pages=contents.getByRole('navigation',{name:'Inventory pages'});
    await contents.locator('#query').fill(prefix);
    await pressSearch(contents);
    // A phone shows them in one growing list, and a wide window in pages by type.
    const phone=page.viewportSize().width<760;
    if(phone)await contents.getByRole('status').filter({hasText:/^22 items directly here$/}).waitFor();
    else{
     await contents.getByRole('status').filter({hasText:'20 items directly here on this page'}).waitFor();
     await contents.getByRole('heading',{name:'Comics',exact:true}).waitFor();
     await contents.getByRole('heading',{name:'Albums',exact:true}).waitFor();
     await pages.getByRole('button',{name:'Next',exact:true}).click();
     await contents.getByRole('status').filter({hasText:'2 items directly here on this page'}).waitFor();
    }
    const row=contents.locator('.copy-row').first();
    const rowId=await row.getAttribute('id');
    const rowName=await row.getAttribute('aria-label');
    await row.click();
    await openMove(page);await chooseLocation(page.getByLabel('Location',{exact:true}),boxB.id,'locations');
    await page.getByRole('status').filter({hasText:`Added to ${shelf.name} / ${boxB.name}.`}).waitFor();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    if(!phone)await pages.getByText('Page 2',{exact:true}).waitFor();
    await contents.getByRole('status').filter({hasText:phone?/^21 items directly here$/:'1 item directly here'}).waitFor();
    assert.equal(await contents.locator('#query').inputValue(),prefix);
    assert.equal(await contents.locator(`#${rowId}`).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

    await page.getByRole('button',{name:'Back',exact:true}).click();
    await nested.getByRole('button',{name:boxB.name,exact:true}).click();
    const destination=page.getByRole('region',{name:boxB.name,exact:true});
    await destination.getByRole('button',{name:rowName,exact:true}).waitFor();
    const response=await context.request.get(api+`inventory/${rowId.slice('copy-row-'.length)}`);
    assert.ok(response.ok(),await response.text());
    const moved=await response.json();
    assert.equal(moved.storage_location_id,boxB.id);
    assert.equal(moved.storage_revision,2);
  });
}

for(const [layout,viewport] of [
  ['desktop',{width:1440,height:1050}],
  ['mobile',{width:320,height:840}],
]){
  test(`create, rename and move a populated box on ${layout}`,async t=>{
    const context=await browser.newContext({viewport});
    t.after(()=>context.close());
    const api=base+'/api/v1/';
    const post=(path,data)=>context.request.post(api+path,{headers:{Origin:base},data});
    const login=await post('auth/login',{password:'synthetic-only-owner-password'});
    assert.ok(login.ok(),await login.text());
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    t.after(()=>assert.deepEqual(errors,[]));
    await page.goto(base);
    await page.getByRole('button',{name:'Browse locations',exact:true}).click();

    const create=async(name,nested=false)=>{
      if(nested)await page.locator('#location-more').click();
      await page.getByRole('button',{name:nested?'Add nested location':'Add location',exact:true}).click();
      const form=page.getByRole('form',{name:'Create location',exact:true});
      await form.getByLabel('Location name').fill(name);
      const saved=page.waitForResponse(response=>response.url()===api+'storage-locations'&&response.request().method()==='POST');
      await form.getByRole('button',{name:'Create location',exact:true}).click();
      const response=await saved;
      assert.equal(response.status(),201,await response.text());
      await page.getByRole('heading',{name,exact:true,level:1}).waitFor();
      return response.json();
    };
    const source=await create(`Manage ${layout} source shelf`);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    const destination=await create(`Manage ${layout} destination shelf`);
    await page.getByRole('button',{name:'Back',exact:true}).click();
    const roots=page.getByRole('region',{name:'Top-level locations',exact:true});
    await roots.getByRole('button',{name:source.name,exact:true}).click();
    const box=await create(`Manage ${layout} box`,true);
    assert.equal(box.parent_id,source.id);

    const seeded=await post('inventory',{title:`Synthetic managed copy ${layout}`,collection_type:'other'});
    assert.ok(seeded.ok(),await seeded.text());
    const copy=await seeded.json();
    const assigned=await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
    assert.ok(assigned.ok(),await assigned.text());

    const edit=page.getByRole('form',{name:'Edit location',exact:true});
    const openEditor=async()=>{await page.locator('#location-more').click();await page.getByRole('button',{name:'Rename or move location',exact:true}).click();};
    const renamed=`Renamed ${layout} box`;
    await openEditor();
    await edit.getByLabel('Location name').fill(renamed);
    await edit.getByRole('button',{name:'Save location',exact:true}).click();
    await page.getByRole('heading',{name:renamed,exact:true,level:1}).waitFor();
    await openEditor();
    await edit.getByRole('button',{name:'Choose a different parent',exact:true}).click();
    const picker=edit.getByRole('region',{name:'Choose parent location',exact:true});
    await picker.getByRole('button',{name:destination.name,exact:true}).click();
    await picker.getByRole('button',{name:'Use this destination',exact:true}).click();
    await edit.getByText(`${destination.name} / ${renamed}`,{exact:true}).waitFor();
    await edit.getByRole('button',{name:'Save location',exact:true}).click();
    await page.getByRole('button',{name:'Back',exact:true}).waitFor();
    await page.locator(`#copy-row-${copy.id}`).waitFor();

    await page.getByRole('button',{name:'Back',exact:true}).click();
    const nested=page.getByRole('region',{name:'Nested locations',exact:true});
    await nested.getByRole('button',{name:renamed,exact:true}).waitFor();
    await openEditor();
    await edit.getByRole('button',{name:'Choose a different parent',exact:true}).click();
    const self=picker.getByRole('button',{name:destination.name,exact:true});
    await self.waitFor();
    assert.equal(await self.isDisabled(),true);
    assert.equal(await picker.getByRole('button',{name:renamed,exact:true}).count(),0);

    const cycle=await post(`storage-locations/${destination.id}`,{
      name:destination.name,parent_id:box.id,expected_name:destination.name,expected_parent_id:null,
    });
    assert.equal(cycle.status(),409,await cycle.text());
    assert.match((await cycle.json()).detail,/nested locations/);
    const stale=await post(`storage-locations/${box.id}`,{
      name:'Stale edit',parent_id:source.id,expected_name:box.name,expected_parent_id:source.id,
    });
    assert.equal(stale.status(),409,await stale.text());

    const read=async path=>{
      const response=await context.request.get(api+path);
      assert.ok(response.ok(),await response.text());
      return response.json();
    };
    assert.equal((await read(`storage-locations/${destination.id}`)).parent_id,null);
    const moved=await read(`storage-locations/${box.id}`);
    assert.equal(moved.parent_id,destination.id);
    assert.equal(moved.name,renamed);
    const retained=await read(`inventory/${copy.id}`);
    assert.equal(retained.storage_location_id,box.id);
    assert.equal(retained.storage_revision,1);

    await edit.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await roots.getByRole('button',{name:source.name,exact:true}).click();
    await nested.getByText('No nested locations.',{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
}

test('a printed QR opens the moved box and resumes and resolves mobile audits after sign-in',async t=>{
  const owner=await browser.newContext();
  const phone=await browser.newContext({viewport:{width:320,height:840},isMobile:true,hasTouch:true});
  t.after(()=>Promise.all([owner.close(),phone.close()]));
  const post=async(path,data)=>{
    const response=await owner.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});
    assert.ok(response.ok(),await response.text());
    return response.json();
  };
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const source=await post('storage-locations',{name:'Synthetic QR source shelf'});
  const destination=await post('storage-locations',{name:'Synthetic QR destination shelf'});
  const box=await post('storage-locations',{name:'Synthetic QR box',parent_id:source.id});
  const otherBox=await post('storage-locations',{name:'Synthetic other box',parent_id:source.id});
  const extra=await post('inventory',{title:'Synthetic extra found in box',collection_type:'comic'});
  await post(`inventory/${extra.id}/location`,{storage_location_id:otherBox.id,expected_storage_revision:0});
  const copy=await post('inventory',{title:'Synthetic QR copy',collection_type:'comic'});
  await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
  const missing=await post('inventory',{title:'Synthetic missing QR copy',collection_type:'comic'});
  await post(`inventory/${missing.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});

  const movedDuringDraft=await post('inventory',{title:'Synthetic copy moved during draft',collection_type:'comic'});
  await post(`inventory/${movedDuringDraft.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});

  const desktop=await owner.newPage();
  await desktop.goto(base);
  await desktop.getByRole('button',{name:'Browse locations',exact:true}).click();
  await desktop.getByRole('button',{name:source.name,exact:true}).click();
  await desktop.getByRole('button',{name:box.name,exact:true}).click();
  await desktop.locator('#location-more').click();
  await desktop.getByRole('link',{name:'Print QR label',exact:true}).click();
  await desktop.getByRole('heading',{name:box.name,exact:true}).waitFor();
  assert.equal(await desktop.getByRole('button',{name:'Print label',exact:true}).isEnabled(),true);
  await desktop.emulateMedia({media:'print'});
  assert.equal(await desktop.getByRole('button',{name:'Print label',exact:true}).count(),0);
  const qr=desktop.getByRole('img',{name:'Location QR code',exact:true});
  await qr.waitFor();
  const {size,luminance}=await qr.evaluate(async svg=>{
    const size=svg.viewBox.baseVal.width*8;
    const image=new Image();
    image.src='data:image/svg+xml,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const context=canvas.getContext('2d');
    context.imageSmoothingEnabled=false;
    context.drawImage(image,0,0,size,size);
    const pixels=context.getImageData(0,0,size,size).data;
    return {size,luminance:Array.from({length:size*size},(_,i)=>pixels[4*i])};
  });
  const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(Uint8ClampedArray.from(luminance),size,size)));
  const scanned=new QRCodeReader().decode(bitmap,new Map([[DecodeHintType.PURE_BARCODE,true]])).getText();
  assert.equal(scanned,`${base}/?location=${box.id}`);

  const renamed='Synthetic QR box after move';
  await post(`storage-locations/${box.id}`,{
    name:renamed,parent_id:destination.id,expected_name:box.name,expected_parent_id:source.id,
  });
  let scanPage=await phone.newPage();
  const pageErrors=[];
  scanPage.on('pageerror',error=>pageErrors.push(error.message));
  await scanPage.goto(scanned);
  await scanPage.waitForURL(`**/login?location=${box.id}`);
  assert.equal(await scanPage.getByText(copy.title,{exact:true}).count(),0);
  await scanPage.getByLabel('Owner password').fill('synthetic-only-owner-password');
  await scanPage.getByRole('button',{name:'Sign in',exact:true}).click();
  await scanPage.waitForURL(scanned);
  await scanPage.getByRole('heading',{name:renamed,exact:true}).waitFor();
  await scanPage.locator(`#copy-row-${copy.id}`).waitFor();
  await scanPage.getByRole('button',{name:'Back',exact:true}).waitFor();

  await scanPage.getByRole('button',{name:'Check contents',exact:true}).click();
  let audit=scanPage.getByRole('region',{name:'Check location contents',exact:true});
  await audit.getByRole('checkbox',{name:/^Synthetic QR copy/}).check();
  assert.equal(await audit.getByRole('checkbox',{name:/Synthetic missing QR copy/}).isChecked(),false);
  await audit.getByLabel('Extra item',{exact:true}).fill('Synthetic extra found in box');
  await audit.getByRole('button',{name:'Add extra item',exact:true}).click();
  await audit.getByRole('checkbox',{name:/Synthetic copy moved during draft/}).check();
  await scanPage.close();
  scanPage=await phone.newPage();
  scanPage.on('pageerror',error=>pageErrors.push(error.message));
  await scanPage.goto(scanned);
  await scanPage.getByRole('button',{name:'Check contents',exact:true}).click();
  audit=scanPage.getByRole('region',{name:'Check location contents',exact:true});
  await audit.getByRole('button',{name:'Resume audit',exact:true}).click();
  assert.equal(await audit.getByRole('checkbox',{name:/^Synthetic QR copy/}).isChecked(),true);
  assert.equal(await audit.getByRole('checkbox',{name:/Synthetic copy moved during draft/}).isChecked(),true);
  await audit.getByRole('list',{name:'Recorded extra items'}).getByText('Synthetic extra found in box',{exact:false}).waitFor();

  await post(`inventory/${movedDuringDraft.id}/location`,{storage_location_id:otherBox.id,expected_storage_revision:1});
  await audit.getByRole('button',{name:'Review audit',exact:true}).click();
  const changes=audit.getByRole('region',{name:'Review box changes',exact:true});
  await changes.getByText(/Synthetic copy moved during draft/).waitFor();
  assert.equal(await audit.getByRole('button',{name:'Save audit',exact:true}).count(),0);
  await changes.getByRole('button',{name:'Review current checklist',exact:true}).click();
  assert.equal(await audit.getByRole('checkbox',{name:/^Synthetic QR copy/}).isChecked(),true);
  assert.equal(await audit.getByRole('checkbox',{name:/Synthetic copy moved during draft/}).count(),0);

  await audit.getByRole('button',{name:'Review audit',exact:true}).click();
  await audit.getByRole('heading',{name:'Missing copies (1)',exact:true}).waitFor();
  await audit.getByRole('heading',{name:'Extra items (1)',exact:true}).waitFor();
  const auditUrl=`${base}/api/v1/storage-locations/${box.id}/audits`;
  const saveResponse=scanPage.waitForResponse(response=>response.url()===auditUrl&&response.request().method()==='POST');
  await audit.getByRole('button',{name:'Save audit',exact:true}).click();
  const saved=await saveResponse;
  assert.ok(saved.ok(),await saved.text());
  const firstResult=await saved.json();
  assert.deepEqual(firstResult.copies.filter(row=>row.found).map(row=>row.id),[copy.id]);
  assert.deepEqual(firstResult.extras,['Synthetic extra found in box']);
  await audit.getByRole('status').filter({hasText:'Audit saved.'}).waitFor();
  assert.deepEqual(pageErrors,[]);
  const replay=await phone.request.post(auditUrl,{headers:{Origin:base},data:saved.request().postDataJSON()});
  assert.ok(replay.ok(),await replay.text());
  assert.deepEqual(await replay.json(),firstResult);
  await audit.getByRole('button',{name:'Start a fresh check',exact:true}).click();
  await audit.getByRole('checkbox',{name:/^Synthetic QR copy/}).check();
  await audit.getByRole('checkbox',{name:/Synthetic missing QR copy/}).check();
  await audit.getByRole('button',{name:'Review audit',exact:true}).click();
  const secondSave=scanPage.waitForResponse(response=>response.url()===auditUrl&&response.request().method()==='POST');
  await audit.getByRole('button',{name:'Save audit',exact:true}).click();
  const second=await secondSave;
  assert.ok(second.ok(),await second.text());
  const secondResult=await second.json();
  await audit.getByText(/Last checked.*2 found.*0 missing.*0 extra/).waitFor();
  assert.notEqual(secondResult.id,firstResult.id);

  const openUrl=`${base}/api/v1/storage-locations/audits/open`;
  const openBefore=await phone.request.get(openUrl);
  assert.ok(openBefore.ok(),await openBefore.text());
  assert.deepEqual((await openBefore.json()).find(row=>row.id===box.id),{id:box.id,name:renamed,unresolved:2});

  // The first Back closes the contents check.
  for(let screen=0;screen<3;screen++)await scanPage.getByRole('button',{name:'Back',exact:true}).click();
  await scanPage.locator('summary').filter({hasText:/^Copies that need a look$/}).click();
  const openList=scanPage.getByRole('region',{name:'Copies that need a look',exact:true});
  const listedBox=openList.getByRole('link',{name:renamed,exact:true});
  assert.equal(await listedBox.getAttribute('href'),`/?location=${box.id}`);
  await listedBox.locator('..').getByText('2 missing or extra copies to review',{exact:false}).waitFor();
  await scanPage.goto(scanned);
  await scanPage.getByRole('button',{name:'Check contents',exact:true}).click();
  const history=audit.getByText('Audit history',{exact:true});
  await history.click();
  const past=audit.getByRole('button',{name:/^Past audit.*1 found.*1 missing.*1 extra/});
  const current=audit.getByRole('button',{name:/^Latest audit.*2 found.*0 missing.*0 extra.*0 unresolved/});
  await current.waitFor();
  await past.filter({hasText:'2 unresolved'}).click();
  const summary=audit.getByText(/Selected audit.*1 found.*1 missing.*1 extra/);
  const savedAudit=summary.locator('..');
  await savedAudit.getByText(/Synthetic missing QR copy/).waitFor();
  await savedAudit.getByText('Synthetic extra found in box',{exact:true}).waitFor();
  const resolve=savedAudit.getByRole('region',{name:'Resolve discrepancy',exact:true});
  await savedAudit.getByRole('button',{name:'Resolve Synthetic missing QR copy',exact:true}).click();
  await resolve.getByRole('button',{name:'Found elsewhere',exact:true}).click();
  await resolve.getByRole('button',{name:source.name,exact:true}).click();
  await resolve.getByRole('button',{name:otherBox.name,exact:true}).click();
  await resolve.getByRole('button',{name:`Confirm move to ${otherBox.name}`,exact:true}).click();
  await savedAudit.getByText(`Resolved · Located in ${otherBox.name}`,{exact:true}).waitFor();

  await savedAudit.getByRole('button',{name:`Resolve ${extra.title}`,exact:true}).click();
  await resolve.getByRole('button',{name:'Search inventory',exact:true}).click();
  await resolve.getByRole('button',{name:new RegExp(`^${extra.title}.*${otherBox.name}`)}).click();
  const resolutionUrl=`${auditUrl}/${firstResult.id}/resolutions`;
  const matchResponse=scanPage.waitForResponse(response=>response.url()===resolutionUrl&&response.request().method()==='POST');
  await resolve.getByRole('button',{name:'Confirm match and assignment',exact:true}).click();
  const matched=await matchResponse;
  assert.ok(matched.ok(),await matched.text());
  const matchedResult=await matched.json();
  const extraStatus=`Resolved · Matched ${extra.title} and assigned it to ${renamed}`;
  await savedAudit.getByText(extraStatus,{exact:true}).waitFor();
  await scanPage.locator(`#copy-row-${extra.id}`).waitFor();
  assert.equal(await scanPage.locator(`#copy-row-${missing.id}`).count(),0);
  const matchRetry=await phone.request.post(resolutionUrl,{headers:{Origin:base},data:matched.request().postDataJSON()});
  assert.ok(matchRetry.ok(),await matchRetry.text());
  assert.deepEqual(await matchRetry.json(),matchedResult);

  // A reload returns to the open check.
  await scanPage.reload();
  await scanPage.getByRole('button',{name:'Close contents check',exact:true}).waitFor();
  await history.click();
  await current.waitFor();
  await past.filter({hasText:'0 unresolved'}).click();
  await savedAudit.getByRole('heading',{name:'Original findings',exact:true}).waitFor();
  await savedAudit.getByText(/Synthetic missing QR copy/).waitFor();
  await savedAudit.getByText(extra.title,{exact:true}).waitFor();
  await savedAudit.getByText(`Resolved · Located in ${otherBox.name}`,{exact:true}).waitFor();
  await savedAudit.getByText(extraStatus,{exact:true}).waitFor();
  assert.deepEqual(pageErrors,[]);

  const persisted=await phone.request.get(`${base}/api/v1/storage-locations/${box.id}/audits`);
  assert.ok(persisted.ok(),await persisted.text());
  const {latest:currentAudit}=await persisted.json();
  assert.deepEqual(currentAudit,secondResult);
  const old=await phone.request.get(`${auditUrl}/${firstResult.id}`);
  assert.ok(old.ok(),await old.text());
  const latest=await old.json();
  assert.equal(latest.id,firstResult.id);
  assert.deepEqual(latest.copies.filter(copy=>!copy.found).map(copy=>copy.id),[missing.id]);
  assert.deepEqual(latest.copies,firstResult.copies);
  assert.deepEqual(latest.extras,firstResult.extras);
  assert.equal(latest.resolutions[`missing:${missing.id}`].location_id,otherBox.id);
  assert.equal(latest.resolutions['extra:0'].copy_id,extra.id);
  assert.equal(latest.resolutions['extra:0'].location_id,box.id);
  const conflictingResolution=await phone.request.post(resolutionUrl,{headers:{Origin:base},data:{
    action:'create_extra',extra_index:0,title:extra.title,
  }});
  assert.equal(conflictingResolution.status(),409);
  const copyResponse=await phone.request.get(`${base}/api/v1/inventory/${missing.id}`);
  assert.ok(copyResponse.ok(),await copyResponse.text());
  const movedMissing=await copyResponse.json();
  assert.equal(movedMissing.storage_location_id,otherBox.id);
  assert.equal(movedMissing.storage_revision,2);
  const assignedExtra=await phone.request.get(`${base}/api/v1/inventory/${extra.id}`);
  assert.ok(assignedExtra.ok(),await assignedExtra.text());
  const movedExtra=await assignedExtra.json();
  assert.equal(movedExtra.storage_location_id,box.id);
  assert.equal(movedExtra.storage_revision,2);

  const openAfter=await phone.request.get(openUrl);
  assert.ok(openAfter.ok(),await openAfter.text());
  assert.equal((await openAfter.json()).some(row=>row.id===box.id),false);
  for(let screen=0;screen<3;screen++)await scanPage.getByRole('button',{name:'Back',exact:true}).click();
  await scanPage.locator('summary').filter({hasText:/^Copies that need a look$/}).click();
  await scanPage.getByText('No copies need a look.',{exact:true}).waitFor();

  await scanPage.goto(base+'/login?location='+encodeURIComponent('https://example.invalid'));
  assert.equal(scanPage.url(),base+'/');
});

test('one contents check counts its missing and extra copies, including repeated copies across checks',async t=>{
  const context=await browser.newContext({viewport:{width:1440,height:1050}});
  t.after(()=>context.close());
  const api=base+'/api/v1/';
  const post=async(path,data)=>{const response=await context.request.post(api+path,{headers:{Origin:base},data});assert.ok(response.ok(),await response.text());return response.json();};
  const get=async path=>{const response=await context.request.get(api+path);assert.ok(response.ok(),await response.text());return response.json();};
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const pair=await post('storage-locations',{name:'Synthetic counted missing and extra'});
  const single=await post('storage-locations',{name:'Synthetic counted missing only'});
  const check=async(location,extras)=>{
    const {snapshot}=await get(`storage-locations/${location.id}/audits`);
    return post(`storage-locations/${location.id}/audits`,{request_id:randomUUID(),snapshot,found_ids:[],extras});
  };
  for(const location of [pair,single]){
    const copy=await post('inventory',{title:`Missing from ${location.name}`});
    await post(`inventory/${copy.id}/location`,{storage_location_id:location.id,expected_storage_revision:0});
    const saved=await check(location,location===pair?['Synthetic typed extra']:[]);
    assert.equal(saved.copies.filter(copy=>!copy.found).length,1);
  }
  assert.equal((await get(`storage-locations/${pair.id}/audits/history`)).length,1,'Only one check produced both the missing and extra copy');
  const page=await context.newPage();
  const open=async()=>{
    await page.goto(base);
    await page.getByRole('button',{name:'Browse locations',exact:true}).click();
    await page.locator('summary').filter({hasText:/^Copies that need a look$/}).click();
  };
  await open();
  const attention=page.getByRole('region',{name:'Copies that need a look',exact:true});
  const pairRow=attention.getByRole('link',{name:pair.name,exact:true}).locator('..');
  await pairRow.getByText('2 missing or extra copies to review',{exact:false}).waitFor();
  await attention.getByRole('link',{name:single.name,exact:true}).locator('..').getByText('1 missing or extra copy to review',{exact:false}).waitFor();
  await attention.getByText('Counts missing and extra copies still to review from every saved contents check. The same copy can be counted more than once if it came up in more than one check.',{exact:true}).waitFor();
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:1050});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.RELICRAT_SCREENSHOTS){
      await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
      await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/missing-extra-${width}.png`,fullPage:true});
    }
  }
  await check(pair,[]);
  await open();
  await pairRow.getByText('3 missing or extra copies to review',{exact:false}).waitFor();
});

test('audit resolutions validate the observed copies and replay new copy creation safely',async t=>{
  const context=await browser.newContext();
  t.after(()=>context.close());
  const request=(path,data)=>context.request.post(`${base}/api/v1/${path}`,{headers:{Origin:base},data});
  const post=async(path,data)=>{
    const response=await request(path,data);
    assert.ok(response.ok(),await response.text());
    return response.json();
  };
  await post('auth/login',{password:'synthetic-only-owner-password'});
  const box=await post('storage-locations',{name:'Synthetic resolution validation box'});
  const missing=await post('inventory',{title:'Synthetic found-in-place copy'});
  await post(`inventory/${missing.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
  const auditPath=`storage-locations/${box.id}/audits`;
  const preview=await context.request.get(`${base}/api/v1/${auditPath}`);
  assert.ok(preview.ok(),await preview.text());
  const {snapshot}=await preview.json();
  const audit=await post(auditPath,{
    request_id:crypto.randomUUID(),snapshot,found_ids:[],extras:['Synthetic new extra'],
  });
  const resolutionPath=`${auditPath}/${audit.id}/resolutions`;
  const stale=await request(resolutionPath,{
    action:'match_extra',extra_index:0,copy_id:missing.id,expected_storage_revision:0,
  });
  assert.equal(stale.status(),409);
  const expected=await request(resolutionPath,{
    action:'match_extra',extra_index:0,copy_id:missing.id,expected_storage_revision:1,
  });
  assert.equal(expected.status(),422);
  const found=await post(resolutionPath,{action:'found',copy_id:missing.id});
  assert.equal(found.resolutions[`missing:${missing.id}`].action,'found');
  const payload={action:'create_extra',extra_index:0,title:'Synthetic new extra',collection_type:'comic'};
  const created=await post(resolutionPath,payload);
  assert.deepEqual(await post(resolutionPath,payload),created);
  const newId=created.resolutions['extra:0'].copy_id;
  const contents=await context.request.get(`${base}/api/v1/inventory?storage_location_id=${box.id}`);
  assert.ok(contents.ok(),await contents.text());
  const copies=await contents.json();
  assert.equal(copies.length,2);
  assert.equal(copies.find(copy=>copy.id===missing.id).storage_revision,1);
  assert.equal(copies.find(copy=>copy.id===newId).collection_type,'comic');
});

test('a copy moved elsewhere to a place beyond the first 100 shows its name after saving details',async t=>{
  const context=await browser.newContext({viewport:{width:1440,height:1050}});t.after(()=>context.close());
  const post=async(path,data)=>{const response=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(response.ok(),await response.text());return response.json();};
  await post('auth/login',{password:'synthetic-only-owner-password'});
  await skipSetup(context.request,base);
  let last;for(let i=0;i<101;i++)last=await post('storage-locations',{name:`Far shelf ${i}`});
  const copy=await post('inventory',{title:'Synthetic far copy',collection_type:'other'});
  const page=await context.newPage();await page.goto(base);await chooseCollection(page,'other');
  await page.locator('#query').fill('Synthetic far copy');await pressSearch(page);
  await page.locator(`#copy-row-${copy.id}`).click();await page.getByText('Current location: Unassigned',{exact:true}).waitFor();
  await post(`inventory/${copy.id}/location`,{storage_location_id:last.id,expected_storage_revision:0});
  await page.getByRole('button',{name:'Edit details',exact:true}).click();await page.locator('#copy-title').fill('Synthetic far copy edited');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByText(`Current location: ${last.name}`,{exact:true}).waitFor();
  assert.equal(await page.getByText('Loading location…',{exact:false}).count(),0);
});
