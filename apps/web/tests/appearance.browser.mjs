import {addControl,leaveTask,mainTab,moreTab,openOver,chooseCollection,chooseLocation,openDisclosure,showTools,skipSetup,pressSearch,startMoving,sortBy,filterPlace,showCovers} from './journey-test-helpers.mjs';
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742','Use only a disposable loopback test stack');
let browser;
before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});});
after(async()=>{await browser?.close();});

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const statuses=/appearance saved|preview ready|checking appearance|reload appearance|theme exported|loading appearance/i;
async function appPage(t,width,{setup=true}={}){
 const size=value=>({width:value,height:value<760?844:1000});
 const context=await browser.newContext({viewport:size(width)});t.after(()=>context.close());
 const post=async(path,data)=>{const r=await context.request.post(base+'/api/v1/'+path,{data,headers:{Origin:base}});assert.ok(r.ok(),await r.text());return r.json();};
 const get=async path=>{const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();};
 await post('auth/login',{password:'synthetic-only-owner-password'});if(setup)await skipSetup(context.request,base);
 const saved=await get('appearance');
 if(saved.theme.name!==saved.default_theme.name)await post('appearance',{theme:saved.default_theme,expected_revision:saved.revision});
 const page=await context.newPage(),errors=[],dialogs=[];page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{dialogs.push(dialog.type()+': '+dialog.message());return dialog.dismiss();});
 t.after(()=>assert.deepEqual(errors,[]));
 const phone=()=>page.viewportSize().width<760;
 const control=async name=>{await moreTab(page).click();await button(page,name).click();};
 const openAppearance=async()=>{await openOver(page,()=>control('Appearance'));await page.locator('#theme-name').waitFor();await page.waitForFunction(()=>document.activeElement?.matches('.appearance h1'));};
 const opener=()=>page.waitForFunction(()=>document.activeElement?.matches(document.querySelector('.tab-bar').checkVisibility()?'[data-tab=more]':'#add-find,#collection-title')&&document.activeElement.checkVisibility());
 const color=()=>page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor);
 // Nothing about Appearance is on screen, or left for a screen reader, once it is closed.
 const quiet=async()=>{
  assert.equal(await page.locator('.appearance').isVisible(),false);
  assert.equal(await page.locator('.appearance').textContent(),'');
  assert.doesNotMatch(await page.locator('body').innerText(),statuses);
 };
 const resize=async next=>{await page.setViewportSize(size(next));};
 const shot=async name=>{if(!process.env.RELICRAT_SCREENSHOTS)return;await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.RELICRAT_SCREENSHOTS}/${name}-${width}.png`,fullPage:true});};
 return {page,post,get,dialogs,control,openAppearance,opener,color,quiet,resize,shot};
}
// Where a keyboard can go: only the header and the open panel.
const tabStops=page=>page.evaluate(()=>[...new Set([...document.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]')]
 .filter(node=>!node.disabled&&node.checkVisibility()).map(node=>node.closest('.appearance')?'appearance':node.closest('.app-frame,.skip-link')?'header':'covered'))].sort());
const headings=page=>page.getByRole('heading',{level:1}).allInnerTexts();

// These two run first, while the database is empty and setup has not been answered.
for(const width of [1440,390])test(`Appearance over first sign-in setup returns to setup at ${width}px`,async t=>{
 const {page,openAppearance,opener,dialogs,quiet}=await appPage(t,width,{setup:false});
 await page.goto(base);await page.getByRole('heading',{level:1,name:'Set up your collection',exact:true}).waitFor();
 const albums=page.getByRole('checkbox',{name:/Albums/}).first();await albums.check();
 await openAppearance();assert.deepEqual(await headings(page),['Appearance']);
 await button(page,'Back').click();await opener();await quiet();
 assert.deepEqual(await headings(page),['Set up your collection']);assert.equal(await albums.isChecked(),true);
 // It is still first sign-in: leaving goes to the collection, not to the Manage list.
 await button(page,'Back').click();
 await page.waitForFunction(()=>['collection-home-title','collection-title'].includes(document.activeElement?.id));
 assert.equal(await page.locator('#collection-management').isVisible(),false);assert.deepEqual(dialogs,[]);
});

for(const width of [1440,390]){
 test(`Appearance has its own panel and returns to the same browse state at ${width}px`,async t=>{
  const {page,post,get,openAppearance,opener,control,color,quiet,resize,shot}=await appPage(t,width);
  const title=`Synthetic themed ${width}`;
  for(let n=0;n<25;n++)await post('inventory',{title:`${title} ${String(n).padStart(2,'0')}`,collection_type:'other'});
  await page.goto(base);await chooseCollection(page,'other');
  const phone=width<760;await sortBy(page,'title');await filterPlace(page,'unassigned');
  await page.getByRole('searchbox').fill(title);await pressSearch(page);await showCovers(page);if(!phone)await button(page,'Next').click();
  await page.locator('.copy-row').filter({hasText:title+' 24'}).waitFor();await page.waitForFunction(count=>document.querySelectorAll('.copy-row').length===count,phone?25:5);
  const seen=()=>page.evaluate(()=>[document.querySelector('#collection-title').textContent,...['#query','#collection-storage-filter','#copy-sort'].map(id=>document.querySelector(id)?.value),document.querySelector('.list-options-button')?.textContent,
   document.querySelector('.inventory-results').className,document.querySelector('.collection .pagination span')?.textContent,...[...document.querySelectorAll('.copy-row')].map(row=>row.id)]);
  const before=await seen(),plain=await color();let listReads=0,writes=0;
  page.on('request',request=>{if(request.url().includes('/inventory?'))listReads++;if(request.method()==='POST'&&request.url().endsWith('/api/v1/appearance'))writes++;});

  await openAppearance();
  assert.deepEqual(await headings(page),['Appearance']);assert.deepEqual(await tabStops(page),['appearance','header']);
  await page.locator('.skip-link').focus();await page.keyboard.press('Enter');await page.waitForFunction(()=>document.activeElement?.matches('.appearance h1'));
  const apply=button(page,'Apply theme');assert.equal(await apply.isDisabled(),true);
  await page.getByLabel('Start from',{exact:true}).selectOption({label:(await get('appearance')).presets.find(theme=>theme.mode==='dark').name});
  assert.equal(await apply.isDisabled(),true);await button(page,'Preview theme').click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();assert.equal(await apply.isEnabled(),true);
  assert.equal(await color(),plain);assert.notEqual(await page.getByLabel('Theme preview',{exact:true}).evaluate(node=>getComputedStyle(node).backgroundColor),plain);
  await shot('appearance-preview');
  await resize(width<760?1440:390);assert.deepEqual(await headings(page),['Appearance']);assert.deepEqual(await tabStops(page),['appearance','header']);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await resize(width);
  // A phone's list and a wide window's page are read apart, so only the change of width may have read one.
  await page.waitForTimeout(300);listReads=0;

  // Closing after Preview is what used to leave its message on every other screen.
  await button(page,'Back').click();await opener();await quiet();assert.equal(await color(),plain);assert.deepEqual(await seen(),before);await shot('appearance-closed');
  await page.locator('.copy-row').first().click();await page.locator('#record-title').waitFor();await quiet();await button(page,'Back').click();
  await addControl(page).click();await page.locator('#find-title').waitFor();await quiet();await page.getByRole('button',{name:'Back',exact:true}).click();
  // The draft and its preview are still there; the old message is not.
  await openAppearance();assert.equal(await apply.isEnabled(),true);assert.ok(await page.getByLabel('Theme preview',{exact:true}).isVisible());assert.equal(await page.getByText(/Preview ready/).count(),0);
  await page.getByLabel('Theme name',{exact:true}).fill('Edited draft');assert.equal(await apply.isDisabled(),true);
  await control('Close appearance');await opener();await quiet();
  assert.deepEqual(await seen(),before);assert.equal(listReads,0);assert.equal(writes,0);
 });

 for(const outcome of ['saved','dropped','rejected','conflict'])test(`an Apply that is ${outcome} while Appearance is closed is reported on return at ${width}px`,async t=>{
  const {page,post,get,openAppearance,opener,color,quiet,shot}=await appPage(t,width);
  const {presets,default_theme:factory}=await get('appearance'),dark=presets.find(theme=>theme.mode==='dark');
  let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
  await page.route(url=>url.pathname==='/api/v1/appearance',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   sends++;await held;
   if(outcome==='rejected')return route.fulfill({status:422,json:{detail:'Synthetic rejection'}});
   if(outcome==='conflict'){const now=await get('appearance');await post('appearance',{theme:{...factory,name:'Changed elsewhere'},expected_revision:now.revision});}
   const response=await route.fetch();assert.equal(response.status(),outcome==='conflict'?409:200);
   return outcome==='dropped'?route.abort('failed'):route.fulfill({response});
  });
  await page.goto(base);await page.locator('#collection-title,#collection-home-title').first().waitFor();const plain=await color();
  await openAppearance();await page.getByLabel('Start from',{exact:true}).selectOption({label:dark.name});await button(page,'Preview theme').click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();await button(page,'Apply theme').dblclick();
  await page.getByRole('status').filter({hasText:'Checking appearance…'}).waitFor();
  await button(page,'Back').click();await opener();await quiet();assert.equal(await color(),plain);
  // Coming back while it is being sent says so and offers nothing to send again.
  await openAppearance();await page.getByRole('status').filter({hasText:'Checking appearance…'}).waitFor();
  assert.equal(await button(page,'Apply theme').isDisabled(),true);assert.equal(await button(page,'Preview theme').isDisabled(),true);
  await button(page,'Back').click();await opener();
  const answered=page.waitForEvent(outcome==='dropped'?'requestfailed':'requestfinished',request=>request.method()==='POST'&&request.url().endsWith('/api/v1/appearance'));
  release();await answered;
  if(outcome==='saved')await page.waitForFunction(plain=>getComputedStyle(document.querySelector('.themed-app')).backgroundColor!==plain,plain);
  await page.waitForTimeout(150);await quiet();if(outcome!=='saved')assert.equal(await color(),plain);

  await openAppearance();
  const name=page.getByLabel('Theme name',{exact:true}),reload=button(page,'Reload appearance'),alert=page.locator('.appearance').getByRole('alert');
  // The outcome is near the heading that takes focus, not below a long form.
  const near=async node=>assert.ok((await node.boundingBox()).y<await page.evaluate(()=>innerHeight));
  if(outcome==='saved'){
   const notice=page.getByRole('status').filter({hasText:'Appearance saved'});await notice.waitFor();await near(notice);
   assert.equal(await button(page,'Apply theme').isDisabled(),true);assert.equal(await reload.count(),0);
  }else if(outcome==='rejected'){
   await alert.filter({hasText:'Synthetic rejection'}).waitFor();await near(alert);
   assert.equal(await name.inputValue(),dark.name);assert.equal(await reload.count(),0);assert.equal(await button(page,'Apply theme').isEnabled(),true);
  }else{
   await alert.waitFor();await near(alert);await near(reload);assert.equal(await name.isDisabled(),true);assert.equal(await button(page,'Apply theme').isDisabled(),true);
   await shot(`appearance-${outcome}`);
   await button(page,'Back').click();await opener();await quiet();await openAppearance();await reload.click();
   await page.locator('#theme-name:enabled').waitFor();
   assert.equal(await name.inputValue(),outcome==='dropped'?dark.name:'Changed elsewhere');assert.equal(await alert.count(),0);
  }
  assert.equal(sends,1);assert.equal((await get('appearance')).theme.name,{saved:dark.name,dropped:dark.name,rejected:factory.name,conflict:'Changed elsewhere'}[outcome]);
  await button(page,'Back').click();await opener();await quiet();
  // The saved theme is what every screen shows, then and after a reload.
  if(outcome==='saved'||outcome==='dropped'){
   const themed=await color();assert.notEqual(themed,plain);await page.reload();
   await page.waitForFunction(color=>getComputedStyle(document.querySelector('.themed-app')).backgroundColor===color,themed);await quiet();
  }
 });

 test(`unfinished work stays behind Appearance without a question at ${width}px`,async t=>{
  const {page,post,get,dialogs,control,openAppearance,opener,resize,quiet}=await appPage(t,width);
  const stamp=`${width} ${Date.now()}`;
  const box=await post('storage-locations',{name:'Synthetic theme box '+stamp}),copy=await post('inventory',{title:'Synthetic theme copy '+stamp,collection_type:'other'});
  await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
  const visit=async()=>{await openAppearance();await resize(width<760?1440:390);assert.deepEqual(await tabStops(page),['appearance','header']);await resize(width);await button(page,'Back').click();await opener();await quiet();};
  await page.goto(base+'/?location='+box.id);await page.getByRole('heading',{name:box.name,exact:true}).waitFor();
  await button(page,'Check contents').click();
  const check=page.getByRole('region',{name:'Check location contents',exact:true});await check.getByRole('checkbox').check();await check.getByLabel('Extra item',{exact:true}).fill('Synthetic extra');
  await visit();assert.ok(await check.isVisible());assert.equal(await check.getByRole('checkbox').isChecked(),true);assert.equal(await check.getByLabel('Extra item',{exact:true}).inputValue(),'Synthetic extra');

  await button(page,'Open '+copy.title).click();await button(page,'Edit details').click();await page.locator('#copy-title').fill('Unsaved synthetic title');
  await visit();assert.ok(await page.locator('#copy-title').isVisible());assert.equal(await page.locator('#copy-title').inputValue(),'Unsaved synthetic title');
  await openAppearance();
  // On a phone the RelicRat link is on Home, which keeps the edits too.
  if(width<760){await button(page,'Back').click();await opener();await mainTab(page,'Home').click();}
  await page.locator('a.brand').click();
  assert.equal(dialogs.length,1);assert.match(dialogs[0],/^confirm: Discard the unsaved changes/);
  if(width<760){await page.goBack();await page.locator('#copy-title').waitFor();}else{await button(page,'Back').click();await opener();}
  await button(page,'Back').click();await button(page,'Back').click();

  await button(page,'Add an item to '+box.name).click();await page.locator('#intake-destination').selectOption('other');await page.locator('#find-title').fill('Unfinished synthetic item');
  await visit();assert.ok(await page.locator('#find-title').isVisible());assert.equal(await page.locator('#find-title').inputValue(),'Unfinished synthetic item');
  let sends=0,release;const held=new Promise(resolve=>{release=resolve;});
  await page.route(url=>url.pathname==='/api/v1/inventory',async route=>{if(route.request().method()!=='POST')return route.continue();sends++;await held;return route.fulfill({status:502,json:{detail:'Synthetic lost save'}});});
  await button(page,'Save item').click();await button(page,'Saving…').waitFor();
  // Appearance does not cover it, while it runs or once it is unclear. On a phone the check is made with the phone turned sideways.
  const refused=async()=>{await openOver(page,async()=>{await control('Appearance');await page.waitForTimeout(150);});await quiet();assert.equal(await page.locator('#find-title').isVisible(),true);};
  await refused();await button(page,'Saving…').waitFor();release();await page.locator('.item-intake').getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();await refused();
  // Back leaves it for the location, where Appearance opens.
  await button(page,'Back').click();await openAppearance();
  dialogs.length=0;await control('Sign out');
  assert.equal(dialogs.length,1);assert.match(dialogs[0],/^confirm: Your last Add an item save is not confirmed/);
  // On a phone the declined Sign out leaves Menu open.
  if(width<760)await page.keyboard.press('Escape');
  await mainTab(page,'Add').click();
  await page.locator('.item-intake').getByRole('alert').filter({hasText:'Saving needs confirmation'}).waitFor();assert.equal(await page.locator('#find-title').inputValue(),'Unfinished synthetic item');assert.equal(sends,1);
  assert.equal((await get('inventory?limit=10&q='+encodeURIComponent('Unfinished synthetic item'))).length,0);
 });

 test(`Appearance returns to an open move review, Import and Manage collections at ${width}px`,async t=>{
  const {page,post,dialogs,control,openAppearance,opener,resize,quiet}=await appPage(t,width);
  const title=`Synthetic reviewed ${width} ${Date.now()}`,box=await post('storage-locations',{name:title+' box'}),copy=await post('inventory',{title,collection_type:'other'});
  await page.goto(base);await chooseCollection(page,'other');await page.getByRole('searchbox').fill(title);await pressSearch(page);await page.locator(`#copy-row-${copy.id}`).waitFor();
  await page.getByRole('status').filter({hasText:/^1 item/}).waitFor();
  // The phone review sheet is modal, so a panel can only open over it from a wider page.
  await resize(1440);await startMoving(page);await button(page,'Select all copies on this page').click();
  await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),box.id);await button(page,'Review move').click();
  const tick=page.getByRole('checkbox',{name:'I reviewed these copies and their destination.',exact:true});await tick.check();
  await openAppearance();await resize(width);await openDisclosure(page,'Import or export a theme');
  assert.deepEqual(await tabStops(page),['appearance','header']);await button(page,'Back').click();
  await page.getByRole('heading',{name:`Review move to ${title} box`,exact:true}).waitFor();assert.equal(await tick.isChecked(),true);assert.equal(await page.locator('.move-review').evaluate(node=>node.matches(':modal')),width<760);
  await resize(1440);await button(page,'Cancel selection').click();await resize(width);

  await showTools(page);await button(page,'Import CSV').click();
  await page.getByLabel('Export format',{exact:true}).selectOption('discogs');
  await openAppearance();assert.equal(await page.locator('.csv-import').isVisible(),false);await button(page,'Back').click();await opener();await quiet();
  assert.deepEqual(await headings(page),['Import a collection']);assert.equal(await page.getByLabel('Export format',{exact:true}).inputValue(),'discogs');
  await button(page,'Back').click();await page.locator('.collection').waitFor();

  await control('Manage collections');await button(page,'Start new collection').click();await page.getByRole('heading',{level:1,name:'New collection',exact:true}).waitFor();
  await openAppearance();assert.equal(await page.locator('#collection-management').isVisible(),false);await control('Close appearance');await opener();await quiet();
  assert.deepEqual(await headings(page),['New collection']);await button(page,'Back').click();await button(page,'Back').click();await page.locator('.collection').waitFor();assert.deepEqual(dialogs,[]);
 });

 test(`a saved appearance that cannot load is reported only in its panel at ${width}px`,async t=>{
  const {page,control,openAppearance,opener,quiet}=await appPage(t,width);let fail=true;
  await page.route('**/api/v1/appearance',route=>fail?route.fulfill({status:503,json:{detail:'Synthetic outage'}}):route.continue());
  const failed=page.waitForResponse(response=>response.url().endsWith('/api/v1/appearance'));
  await page.goto(base);await failed;await page.locator('#collection-title,#collection-home-title').first().waitFor();await page.waitForTimeout(150);await quiet();
  await control('Appearance');await page.locator('.appearance').getByRole('alert').waitFor();assert.equal(await page.locator('#theme-name').count(),0);
  fail=false;await button(page,'Reload appearance').click();await page.locator('#theme-name').waitFor();
  await button(page,'Back').click();await opener();await quiet();await openAppearance();
 });
}
