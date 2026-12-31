// Needs a fresh disposable database: the first test starts from an owner with no copies and no saved setup.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {addControl,moreTab,chooseCollection,showTools,pressSearch,chooseView} from './journey-test-helpers.mjs';
const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
const headers={Origin:base};
const fresh={status:'not_started',records_enabled:false,comics_enabled:false,movies_enabled:false,games_enabled:false,default_type:'other',
  record_fields:['artist','format','edition','notes'],comic_fields:['issue_number','publisher','edition','notes'],
  movie_fields:['media_format','studio','edition','notes'],revision:0};

async function setup(t,width=1440){
  const browser=await chromium.launch({executablePath:process.env.RELICRAT_TEST_CHROME});t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width,height:width<760?844:1000}});
  assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers})).status(),200);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  return {page,context};
}
// Fixed settings and group counts, whatever the disposable database already holds.
async function synthetic(page,{settings=fresh,groups=[],save}={}){
  const state={settings:{...settings},groups,saves:[],groupReads:0};
  await page.route('**/api/v1/collection-settings',async route=>{
    if(route.request().method()==='GET')return route.fulfill({json:state.settings});
    const {expected_revision,...values}=route.request().postDataJSON();state.saves.push(values);
    if(save)return save(route,state,values);
    state.settings={...values,revision:expected_revision+1};
    return route.fulfill({json:state.settings});
  });
  await page.route('**/api/v1/collection-groups?**',async route=>{
    state.groupReads++;
    // Hold only the navigation count; browsing reads its own groups.
    if(state.hold&&new URL(route.request().url()).search==='?limit=100'){
      state.held=(state.held||0)+1;await state.hold;
      return route.fulfill({json:state.groups}).catch(()=>{});
    }
    if(state.groups==='failed')return route.fulfill({status:502,json:{detail:'Synthetic group read failed'}});
    return route.fulfill({json:new URL(route.request().url()).searchParams.get('q')?[]:state.groups});
  });
  await page.route('**/api/v1/custom-collections?**',route=>route.fulfill({json:state.custom||[]}));
  return state;
}
const comics={collection_type:'comic',value:null,label:'Comics',copy_count:2};
const wizard=page=>page.getByRole('heading',{name:'Set up your collection',exact:true,level:1});
const rail=page=>page.locator('.collection-sidebar').getByRole('navigation',{name:'Collections',exact:true});
const links=async page=>(await rail(page).locator('.collection-link').allTextContents()).map(text=>text.trim());
async function waitLinks(page,expected){
  await page.waitForFunction(want=>JSON.stringify([...document.querySelectorAll('.collection-sidebar .collection-link')].map(e=>e.textContent.trim()).sort())===want,JSON.stringify([...expected].sort()))
    .catch(async()=>assert.deepEqual((await links(page)).sort(),[...expected].sort()));
}
// A phone has no rail. Its Home lists exactly the collections that hold items.
async function waitHome(page,expected){
  await page.waitForFunction(want=>JSON.stringify([...document.querySelectorAll('.home-collections button')].filter(e=>e.checkVisibility()).map(e=>e.ariaLabel.replace(/, \d+ items?$/,'')).sort())===want&&!document.querySelector('.home-waiting')?.checkVisibility(),JSON.stringify([...expected].sort()));
}
// Hold later navigation counts until the returned function is called.
function holdCounts(state){
  let release;state.held=0;state.hold=new Promise(resolve=>{release=resolve;});
  return ()=>{state.hold=null;release();};
}
// A late answer must leave every listed entry in place.
async function releaseLate(page,state,release,expected){
  const answer=page.waitForResponse(r=>r.url().endsWith('collection-groups?limit=100'));
  release();await answer;await page.waitForTimeout(200);await waitLinks(page,expected);
}
const unfinished=['Browse locations','All items','Other finds'];
const everything=[...unfinished,'Albums','Comics','Movies','Video games'];
async function manage(page){
  const button=page.getByRole('button',{name:'Manage collections',exact:true});
  if(!await button.isVisible())await moreTab(page).click();
  await button.click();await page.getByRole('heading',{name:'Manage collections',exact:true}).waitFor();
}
async function capture(page,name){
  const dir=process.env.RELICRAT_CAPTURE_DIR;if(!dir)return;
  await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`,fullPage:true});
}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}

for(const width of [1440,390])test(`Other finds names the collection in navigation, setup and intake at ${width}px`,async t=>{
  const {page}=await setup(t,width);
  await synthetic(page,{settings:{...fresh,status:'skipped'},groups:width<760?[{collection_type:'other',value:null,label:'Other finds',copy_count:1}]:[]});
  const noOldName=async()=>assert.equal(await page.getByText('Other',{exact:true}).evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).length),0);
  await page.goto(base);if(width<760)await waitHome(page,['Other finds']);else await waitLinks(page,everything);
  const navigation=page.getByRole('navigation',{name:'Collections',exact:true});
  await navigation.getByRole('button',{name:width<760?'Other finds, 1 item':'Other finds',exact:true}).waitFor();
  await noOldName();await noOverflow(page);await capture(page,`other-finds-home-${width}`);

  await manage(page);
  const row=page.locator('.management-list > li').filter({has:page.getByRole('heading',{name:'Other finds',exact:true})});
  await row.getByRole('button',{name:'View fields',exact:true}).click();
  await page.getByRole('region',{name:'Other finds entry preferences',exact:true}).waitFor();
  await page.getByText('The Other finds collection is always available. Its basic entry fields are fixed in this version.',{exact:true}).waitFor();
  await noOldName();await noOverflow(page);await capture(page,`other-finds-preferences-${width}`);
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button',{name:'New-item defaults and supported types',exact:true}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.locator('.setup-preview').getByRole('heading',{name:'Other finds',exact:true}).waitFor();
  await page.getByText('New finds start as Other finds. You can change these choices later in Manage collections.',{exact:true}).waitFor();
  await noOldName();await capture(page,`other-finds-preview-${width}`);
  await page.getByRole('button',{name:'Previous step',exact:true}).click();
  await page.getByRole('button',{name:'Back',exact:true}).click();

  await chooseCollection(page,'other');
  await page.getByRole('heading',{name:'Other finds',exact:true,level:1}).waitFor();
  await addControl(page).click();
  await page.getByRole('heading',{name:'Add to Other finds',exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await chooseCollection(page,'');
  await addControl(page).click();
  assert.equal(await page.locator('#intake-destination option[value="other"]').textContent(),'Other finds');
  assert.equal(await page.locator('#intake-destination').inputValue(),'');
  await noOldName();await noOverflow(page);await capture(page,`other-finds-intake-${width}`);
});

for(const width of [1440,390])test(`generic entry retains the Other finds name when definitions fail at ${width}px`,async t=>{
  const {page}=await setup(t,width);
  await page.route('**/api/v1/collection-settings/types',route=>route.fulfill({status:503,json:{detail:'Synthetic definitions unavailable'}}));
  await page.goto(base);
  await page.getByRole('button',{name:'Use generic entry',exact:true}).click();
  await page.getByRole('heading',{name:'Add to Other finds',exact:true}).waitFor();
  if(width>760)assert.equal(await page.locator('.collection-sidebar [data-collection="other"]').textContent(),'Other finds');
  await noOverflow(page);await capture(page,`other-finds-fallback-${width}`);
});

test('a new owner is offered setup, skips it, adds an item, and is not interrupted once a copy exists',async t=>{
  const {page,context}=await setup(t);
  const settings=async()=>(await context.request.get(base+'/api/v1/collection-settings')).json();
  assert.equal((await settings()).status,'not_started','Run this file on a fresh disposable database');
  assert.deepEqual(await(await context.request.get(base+'/api/v1/inventory')).json(),[],'Run this file on a fresh disposable database');

  await page.goto(base);await wizard(page).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Set up your collection');
  await page.getByRole('heading',{name:'What do you collect?',exact:true}).waitFor();
  assert.deepEqual(await page.locator('#collection-management .collection-link').allTextContents(),['Browse locations','All items','Other finds']);
  assert.equal(await page.getByRole('heading',{name:/New-item defaults/}).count(),0);
  await capture(page,'desktop-first-sign-in');

  // Leaving without choosing saves nothing and leaves Add an item available.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='collection-title');
  await page.getByText('Add an item to start your collection.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Collection group pages'}).count(),0);
  assert.equal(await page.getByText('No matching groups',{exact:false}).count(),0);
  await waitLinks(page,unfinished);await capture(page,'desktop-empty');
  assert.equal((await settings()).status,'not_started');
  await addControl(page).click();
  await page.locator('#find-title').waitFor();
  assert.deepEqual((await page.locator('#intake-destination option').allTextContents()).sort(),['Albums','Choose a collection','Comics','Movies','Other finds','Video games']);
  assert.equal(await page.locator('#intake-destination').inputValue(),'');
  await page.getByRole('button',{name:'Back',exact:true}).click();

  // Still reachable, and Skip is a confirmed save.
  await manage(page);await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor();
  await capture(page,'desktop-manage-unfinished');
  await page.getByRole('button',{name:'Skip for now',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  const skipped=await settings();assert.equal(skipped.status,'skipped');
  assert.equal(await page.getByRole('button',{name:'Set up your collection',exact:true}).count(),0);
  await page.getByRole('button',{name:'Back',exact:true}).click();await waitLinks(page,everything);
  await page.reload();await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  assert.equal(await wizard(page).count(),0);

  // An owner with a saved copy and unfinished setup.
  const {revision,...values}=skipped;
  const reset=await context.request.post(base+'/api/v1/collection-settings',{data:{...values,status:'not_started',expected_revision:revision},headers});
  assert.equal(reset.status(),200,await reset.text());
  await page.reload();await wizard(page).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();await waitLinks(page,unfinished);
  await addControl(page).click();
  await page.locator('#intake-destination').selectOption('comic');
  await page.locator('#find-title').fill('Synthetic first comic');
  await page.getByRole('button',{name:'Save item',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic first comic added.',exact:true}).waitFor();
  await waitLinks(page,[...unfinished,'Comics']);
  // RAT-31: a reload opens Add an item again, so start from the first screen.
  await page.goto(base);
  await page.getByRole('button',{name:'Comics 1 item · Browse collection',exact:true}).waitFor();
  await waitLinks(page,[...unfinished,'Comics']);
  assert.equal(await wizard(page).count(),0);
  await capture(page,'desktop-existing-copy');
});

test('an empty collection and a search or filter with no hits read differently',async t=>{
  const {page}=await setup(t);const state=await synthetic(page,{settings:{...fresh,status:'skipped'}});
  await page.goto(base);await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  // Nothing to search, sort or select in an empty collection.
  const noTools=async()=>{for(const part of ['#query','#collection-storage-filter','#copy-sort','#collection-browse-view'])assert.equal(await page.locator(part).count(),0,part);assert.equal(await page.getByRole('button',{name:'Select items to move',exact:true}).count(),0);};
  await noTools();
  await chooseCollection(page,'comic');await page.getByRole('heading',{name:'Nothing here yet',exact:true}).waitFor();await noTools();
  // With an item, a search and a place that match nothing say so, and can be undone.
  state.groups=[comics];await page.reload();await page.locator('.collection-group-toggle').first().waitFor();state.groups=[];
  const noMatch=page.getByRole('heading',{name:'Nothing matches',exact:true});
  await page.locator('#query').fill('Nothing here');
  await pressSearch(page);await noMatch.waitFor();
  assert.equal(await page.getByRole('heading',{name:/^(No items yet|Nothing here yet)$/}).count(),0);
  await page.locator('#collection-storage-filter').selectOption('unassigned');await noMatch.waitFor();
  await page.getByRole('button',{name:'Clear search',exact:true}).click();await noMatch.waitFor();
  await page.getByRole('button',{name:'Clear storage filter',exact:true}).click();
  await page.getByRole('heading',{name:'Nothing here yet',exact:true}).waitFor();await noTools();
  assert.equal(state.saves.length,0);
});

for(const width of [1440,390])test(`first setup can be saved or skipped at ${width}px`,async t=>{
  const listed=page=>width<760?waitHome(page,[]):waitLinks(page,everything);
  const {page}=await setup(t,width);const state=await synthetic(page);
  await page.goto(base);await wizard(page).waitFor();
  const skip=page.getByRole('button',{name:'Skip for now',exact:true});
  assert.ok((await skip.boundingBox()).height>=48);await noOverflow(page);
  await capture(page,`setup-${width}`);
  await skip.click();await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  assert.equal(state.saves.length,1);assert.equal(state.saves[0].status,'skipped');assert.equal(state.saves[0].default_type,'other');
  await page.waitForFunction(id=>document.activeElement?.id===id,width<760?'collection-home-title':'collection-title');
  await listed(page);await capture(page,`skipped-${width}`);

  state.settings={...fresh};await page.reload();await wizard(page).waitFor();
  await page.getByRole('checkbox',{name:'Comics',exact:true}).check();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'What matters to you about your comics?',exact:true}).waitFor();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Your collection is set up.'}).waitFor();
  assert.equal(state.saves.at(-1).status,'configured');assert.equal(state.saves.at(-1).default_type,'comic');
  await listed(page);
  await page.reload();await listed(page);assert.equal(await wizard(page).count(),0);

  // The defaults entry keeps working after setup.
  await manage(page);assert.equal(await page.getByRole('button',{name:'Set up your collection',exact:true}).count(),0);
  await page.getByRole('button',{name:'New-item defaults and supported types',exact:true}).click();
  await page.getByRole('heading',{name:'New-item defaults',exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'Comics',exact:true}).isChecked(),true);
  assert.equal(await page.getByRole('button',{name:'Skip for now',exact:true}).count(),0);
});

// Video games has no optional fields of its own, so it never adds choices to step 2.
for(const width of [1440,390])test(`Video games can be chosen alone, with others, cleared or skipped at ${width}px`,async t=>{
  const {page}=await setup(t,width);const state=await synthetic(page);
  const box=name=>page.getByRole('checkbox',{name,exact:true}),start=page.getByLabel('Start new finds as',{exact:true});
  const press=name=>page.getByRole('button',{name,exact:true}).click();
  const step=n=>page.getByRole('heading',{name:`Step ${n} of 3`,exact:true}).waitFor();
  const preview=page.locator('.setup-preview');
  await page.goto(base);await wizard(page).waitFor();
  await page.getByText('Albums, Comics, Movies and Video games have tailored fields. Use Other finds for anything else.',{exact:true}).waitFor();
  assert.equal(await start.count(),0);
  assert.ok((await page.locator('label').filter({has:box('Video games')}).boundingBox()).height>=48);

  // Clearing moves the default back to Other, and only this type's own choice moves it.
  await box('Video games').check();assert.equal(await start.inputValue(),'game');
  assert.deepEqual(await start.locator('option').allTextContents(),['Other finds','Video game']);
  await noOverflow(page);await capture(page,`games-step1-${width}`);
  await box('Video games').uncheck();assert.equal(await start.count(),0);
  await box('Comics').check();await box('Video games').check();assert.equal(await start.inputValue(),'comic');
  await start.selectOption('game');await box('Video games').uncheck();assert.equal(await start.inputValue(),'other');
  await box('Comics').uncheck();

  // Nothing chosen previews Other only.
  await press('Continue');await step(3);
  assert.deepEqual(await preview.locator('h4').allTextContents(),['Other finds']);
  await press('Previous step');await step(1);

  // Alone: step 2 has nothing to ask, in both directions.
  await box('Video games').check();await press('Continue');await step(3);
  assert.deepEqual(await preview.locator('h4').allTextContents(),['Video game']);
  await preview.getByText('Game title: Example game',{exact:true}).waitFor();
  await page.getByText('New finds start as Video game.',{exact:false}).waitFor();
  await noOverflow(page);await capture(page,`games-only-preview-${width}`);
  await press('Previous step');await step(1);assert.equal(await box('Video games').isChecked(),true);

  // With another type, step 2 asks about that type only.
  await box('Comics').check();await press('Continue');await step(2);
  assert.deepEqual(await page.locator('#collection-editor h3').allTextContents(),['What matters to you about your comics?']);
  await page.getByText('There are no field choices for Video games.',{exact:true}).waitFor();
  await noOverflow(page);await capture(page,`games-with-comics-step2-${width}`);
  await press('Continue');await step(3);
  assert.deepEqual((await preview.locator('h4').allTextContents()).sort(),['Comic','Video game']);
  await capture(page,`games-with-comics-preview-${width}`);

  // Skipping keeps the saved choices, not the unsaved ones on screen.
  await press('Skip for now');await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  const {revision,...untouched}=fresh;
  assert.deepEqual(state.saves,[{...untouched,status:'skipped'}]);

  state.settings={...fresh};await page.reload();await wizard(page).waitFor();
  await box('Video games').check();await press('Continue');await press('Save setup');
  await page.getByRole('status').filter({hasText:'Your collection is set up.'}).waitFor();
  assert.deepEqual(state.saves.at(-1),{...untouched,status:'configured',games_enabled:true,default_type:'game'});

  // The saved default starts new items after a reload, and can be cleared later.
  await page.reload();if(width<760)await waitHome(page,[]);else await waitLinks(page,everything);
  await addControl(page).click();
  // The saved default is applied just after the form opens.
  await page.getByLabel('Game title',{exact:true}).waitFor();
  assert.equal(await page.locator('#intake-destination').inputValue(),'game');await capture(page,`games-new-item-${width}`);
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await manage(page);await press('New-item defaults and supported types');
  assert.equal(await box('Video games').isChecked(),true);assert.equal(await start.inputValue(),'game');
  await box('Video games').uncheck();await press('Continue');await press('Save setup');
  await page.getByRole('status').filter({hasText:'New-item defaults saved.'}).waitFor();
  assert.deepEqual(state.saves.at(-1),{...untouched,status:'configured'});
});

test('phone home lists only collections with items, custom ones too, while setup is unfinished',async t=>{
  const {page}=await setup(t,390);const state=await synthetic(page,{groups:[comics]});
  state.custom=[{id:'00000000-0000-0000-0000-000000000900',name:'Synthetic figures'},{id:'00000000-0000-0000-0000-000000000901',name:'Synthetic empty set'}];
  state.groups=[comics,{collection_type:'other',value:null,label:'Synthetic figures',copy_count:3,custom_collection_id:state.custom[0].id}];
  await page.goto(base);await waitHome(page,['Comics','Synthetic figures']);
  assert.equal(await wizard(page).count(),0);await noOverflow(page);await capture(page,'phone-home-existing-copies');
  await manage(page);await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor();
  await noOverflow(page);await capture(page,'phone-manage-unfinished');
  await page.getByRole('button',{name:'Set up your collection',exact:true}).click();await wizard(page).waitFor();
  await page.getByRole('checkbox',{name:'Albums',exact:true}).check();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button',{name:'Set up your collection',exact:true}).click();
  assert.equal(await page.getByRole('checkbox',{name:'Albums',exact:true}).isChecked(),true);
  assert.equal(state.saves.length,0);
});

test('when copies cannot be read, setup stays closed and every collection stays listed',async t=>{
  const {page}=await setup(t);const state=await synthetic(page,{groups:'failed'});
  await page.goto(base);await page.getByRole('alert').filter({hasText:'Synthetic group read failed'}).waitFor();
  await page.waitForTimeout(500);
  assert.ok(state.groupReads>=2);assert.equal(await wizard(page).count(),0);await waitLinks(page,everything);
  assert.equal(await page.getByRole('heading',{name:'No items yet',exact:true}).count(),0);
  // A later successful read neither removes entries nor interrupts.
  state.groups=[];await page.getByRole('alert').getByRole('button',{name:'Try again',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  await page.waitForTimeout(200);await waitLinks(page,everything);
  assert.equal(await wizard(page).count(),0);
});

test('a new save lists its collection at once; a slow count lists everything and never removes it',async t=>{
  const {page}=await setup(t);const other={collection_type:'other',value:null,label:'Other finds',copy_count:1};
  const state=await synthetic(page,{groups:[other]});
  await page.goto(base);await waitLinks(page,unfinished);
  await addControl(page).click();
  await page.locator('#intake-destination').selectOption('movie');
  await page.locator('#find-title').fill('Synthetic delayed movie');
  const release=holdCounts(state);
  await page.getByRole('button',{name:'Save item',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic delayed movie added.',exact:true}).waitFor();
  await waitLinks(page,[...unfinished,'Movies']);assert.equal(state.held,1);
  await waitLinks(page,everything);assert.equal(state.held,1);
  await releaseLate(page,state,release,everything);
});

for(const width of [1440,390])for(const later of ['empty','other types'])test(`a save during the first count is listed at once and kept when the answer is ${later} at ${width}px`,async t=>{
  const {page}=await setup(t,width);const state=await synthetic(page);
  state.custom=[{id:'00000000-0000-0000-0000-000000000900',name:'Synthetic figures'}];
  // Stretch only the 2 second count limit, so a slow machine still saves before it.
  await page.addInitScript(()=>{const real=window.setTimeout;window.setTimeout=(run,delay,...rest)=>real(run,delay===2000?20000:delay,...rest);});
  const release=holdCounts(state);
  await page.goto(base);if(width<760)await waitHome(page,[]);else await waitLinks(page,['Browse locations','All items']);
  await addControl(page).click();
  await page.locator('#intake-destination').selectOption('movie');
  await page.locator('#find-title').fill('Synthetic early movie');
  await page.getByRole('button',{name:'Save item',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic early movie added.',exact:true}).waitFor();
  const listed=[...unfinished,'Movies','Synthetic figures'];if(width>760)await waitLinks(page,listed);
  // The server counts the save for Home, whatever the first count does.
  else state.groups=[{...comics,collection_type:'movie',label:'Movies',copy_count:1}];
  // Back on the list with the count still unanswered, nothing else would stop setup from opening.
  await page.getByRole('button',{name:'Back',exact:true}).click();
  if(width<760)await waitHome(page,['Movies']);else assert.ok(await rail(page).getByRole('button',{name:'Movies',exact:true}).isVisible());
  await capture(page,`saved-while-loading-${width}`);
  const more=later==='empty'?[]:[comics,{...comics,collection_type:'record',label:'Albums'}];
  state.groups=more;
  if(width<760){release();await page.waitForTimeout(300);await waitHome(page,['Movies']);}
  else await releaseLate(page,state,release,[...listed,...more.map(group=>group.label)]);
  assert.equal(await wizard(page).count(),0);
});

test('an answered count adds to what a save listed, and repeated reads cannot postpone the limit',async t=>{
  const {page}=await setup(t);const state=await synthetic(page,{groups:[comics]});
  await page.goto(base);await waitLinks(page,[...unfinished,'Comics']);
  // A later count without Comics keeps it listed until the page is reloaded.
  state.groups=[{...comics,collection_type:'record',label:'Albums'}];
  await pressSearch(page);
  await waitLinks(page,[...unfinished,'Albums','Comics']);
  const release=holdCounts(state),started=Date.now();
  for(let i=0;i<4;i++){await pressSearch(page);await page.waitForTimeout(400);}
  await waitLinks(page,everything);assert.ok(Date.now()-started<3200);
  await releaseLate(page,state,release,everything);
  await page.reload();await waitLinks(page,[...unfinished,'Albums']);
});

test('editing a copy to another type lists every collection when the count is slow',async t=>{
  const {page,context}=await setup(t);
  const title='Synthetic retyped '+Date.now();
  const made=await context.request.post(base+'/api/v1/inventory',{data:{title,collection_type:'other'},headers});assert.equal(made.status(),201);
  const state=await synthetic(page,{groups:[{...comics,collection_type:'other',label:'Other finds'}]});
  await page.goto(base);await waitLinks(page,unfinished);
  await chooseView(page,'copies');
  await page.getByRole('button',{name:'Open '+title,exact:true}).click();
  await page.getByRole('button',{name:'Edit details',exact:true}).click();
  await page.getByText('Change collection type',{exact:true}).click();
  page.on('dialog',dialog=>dialog.accept());
  await page.getByLabel('Collection type',{exact:true}).selectOption('record');
  const release=holdCounts(state);state.groups=[{...comics,collection_type:'record',label:'Albums'}];
  const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/details'));
  await page.getByRole('button',{name:'Save changes',exact:true}).click();assert.equal((await saved).status(),200);
  await waitLinks(page,everything);assert.ok(state.held>=1);
  await releaseLate(page,state,release,everything);
});

test('an import lists every collection when the count is slow',async t=>{
  const {page}=await setup(t);
  const state=await synthetic(page,{groups:[{...comics,collection_type:'other',label:'Other finds'}]});
  await page.goto(base);await waitLinks(page,unfinished);await showTools(page);
  await page.getByRole('button',{name:'Import CSV',exact:true}).click();
  await page.getByLabel('Export format',{exact:true}).selectOption('discogs');
  await page.getByLabel('CSV file',{exact:true}).setInputFiles({name:'synthetic.csv',mimeType:'text/csv',
    buffer:Buffer.from('Title,Artist,Format,release_id\r\nSynthetic slow album '+Date.now()+',Synthetic band,CD,1')});
  await page.getByRole('button',{name:'Preview import',exact:true}).click();
  await page.getByRole('checkbox',{name:/^I reviewed the preview/}).check();
  const release=holdCounts(state);state.groups=[{...comics,collection_type:'record',label:'Albums'}];
  await page.getByRole('button',{name:/^Import 1 cop/}).click();
  await page.getByRole('status').filter({hasText:/^Imported 1 physical cop/}).waitFor();
  await waitLinks(page,everything);assert.ok(state.held>=1);
  await releaseLate(page,state,release,everything);
});

test('a phone whose first count is slow shows Home, and a late empty answer does not open setup',async t=>{
  const {page}=await setup(t,390);const state=await synthetic(page,{groups:[comics]}),release=holdCounts(state);
  await page.goto(base);await waitHome(page,['Comics']);await page.waitForTimeout(2300);assert.equal(state.held,1);
  state.groups=[];release();await page.waitForTimeout(300);assert.equal(await wizard(page).count(),0);await waitHome(page,['Comics']);
});

test('the first count shows a loading status, then a list whose entries stay put',async t=>{
  const width=1440,{page}=await setup(t,width);const state=await synthetic(page,{groups:[comics]});
  state.custom=[{id:'00000000-0000-0000-0000-000000000900',name:'Synthetic figures'}];
  let release=holdCounts(state);
  await page.goto(base);await waitLinks(page,['Browse locations','All items']);
  // All items needs the type definitions, but not the count, which is still unanswered here.
  await rail(page).locator('[data-collection=""]:not(:disabled)').waitFor();
  assert.ok(await rail(page).getByRole('status').filter({hasText:'Loading collections…'}).isVisible());
  assert.ok(await rail(page).getByRole('button',{name:'Browse locations',exact:true}).isEnabled());
  await capture(page,`rail-loading-${width}`);
  const place=async name=>(await rail(page).getByRole('button',{name,exact:true}).boundingBox()).y;
  const before=[await place('Browse locations'),await place('All items')];
  release();const listed=[...unfinished,'Comics','Synthetic figures'];await waitLinks(page,listed);
  assert.deepEqual([await place('Browse locations'),await place('All items')],before);
  assert.equal(await wizard(page).count(),0);

  // No answer within the limit: list everything, do not open setup, and ignore a late empty answer.
  state.groups=[];release=holdCounts(state);
  await page.reload();await waitLinks(page,['Browse locations','All items']);
  await waitLinks(page,[...everything,'Synthetic figures']);
  await releaseLate(page,state,release,[...everything,'Synthetic figures']);
  assert.equal(await wizard(page).count(),0);
});

test('an owner past setup never waits for a count',async t=>{
  const {page}=await setup(t);const state=await synthetic(page,{settings:{...fresh,status:'skipped'},groups:[]});
  holdCounts(state);
  await page.goto(base);await waitLinks(page,everything);assert.equal(state.held,0);
});

test('leaving first setup through the rail focuses what opened',async t=>{
  const {page}=await setup(t);await synthetic(page);
  const inRail=name=>page.locator('#collection-management .collection-link').filter({hasText:name});
  for(const [link,heading] of [['Other finds','Other finds'],['All items','Your collection'],['Browse locations','Locations']]){
    await page.goto(base);await wizard(page).waitFor();
    await inRail(link).click();
    await page.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();
    await page.waitForFunction(()=>document.activeElement?.id==='collection-title');
  }
  // On a phone the way out is Back, which opens the collection list.
  await page.setViewportSize({width:390,height:844});
  await page.goto(base);await wizard(page).waitFor();
  assert.equal(await inRail('Other finds').isVisible(),false);
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.id==='collection-home-title');
});

test('setup waits for settings and does not take over a linked location or a task already started',async t=>{
  const {page,context}=await setup(t);const state=await synthetic(page);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/v1/collection-settings',async route=>{await gate;await route.fallback();});
  await page.goto(base);await page.getByText('Loading collection settings…',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  assert.equal(await wizard(page).count(),0);
  await addControl(page).click();
  const read=page.waitForResponse(r=>r.url().endsWith('collection-groups?limit=100'));
  release();await read;await waitLinks(page,unfinished);
  assert.equal(await wizard(page).count(),0);assert.ok(await page.locator('.item-intake').isVisible());

  const place=await context.request.post(base+'/api/v1/storage-locations',{data:{name:'Synthetic linked box '+Date.now()},headers});
  assert.equal(place.status(),201);const box=await place.json();
  await page.goto(base+'/?location='+box.id);
  await page.getByRole('heading',{name:box.name,exact:true,level:1}).waitFor();await waitLinks(page,unfinished);
  await page.waitForTimeout(300);assert.equal(await wizard(page).count(),0);
  assert.equal(state.saves.length,0);
});

for(const action of ['Save setup','Skip for now'])test(`an unclear "${action}" keeps setup open for review and is never resent`,async t=>{
  const {page}=await setup(t);
  const state=await synthetic(page,{save:(route,state,values)=>{
    state.settings={...values,revision:1};return route.fulfill({status:502,json:{detail:'Synthetic setup response lost'}});
  }});
  await page.goto(base);await wizard(page).waitFor();
  if(action==='Save setup'){
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    await page.getByRole('button',{name:'Save setup',exact:true}).click();
  }else await page.getByRole('button',{name:'Skip for now',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Synthetic setup response lost'}).waitFor();
  assert.ok(await wizard(page).isVisible());
  assert.equal(await page.getByRole('button',{name:action,exact:true}).isDisabled(),true);
  assert.equal(await page.getByText(/Setup skipped|collection is set up|defaults saved/).count(),0);
  // The same review is waiting in Manage collections.
  await page.getByRole('button',{name:'Back',exact:true}).click();await manage(page);
  assert.equal(await page.getByRole('button',{name:'Skip for now',exact:true}).isDisabled(),true);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Reload settings',exact:true}).click();
  await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor({state:'detached'});
  assert.equal(await page.getByText(/Setup skipped|collection is set up|defaults saved/).count(),0);
  assert.equal(state.saves.length,1);
});
