// Needs a fresh disposable database: the first test starts from an owner with no copies and no saved setup.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {chooseCollection} from './journey-test-helpers.mjs';
const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
const headers={Origin:base};
const fresh={status:'not_started',records_enabled:false,comics_enabled:false,movies_enabled:false,default_type:'other',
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
  await page.route('**/api/v1/collection-groups?**',route=>{
    state.groupReads++;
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
const unfinished=['Browse locations','All items','Other'];
const everything=[...unfinished,'Albums','Comics','Movies','Video games'];
async function manage(page){
  const button=page.getByRole('button',{name:'Manage collections',exact:true});
  if(!await button.isVisible())await page.getByRole('button',{name:'Menu',exact:true}).click();
  await button.click();await page.getByRole('heading',{name:'Manage collections',exact:true}).waitFor();
}
async function capture(page,name){
  const dir=process.env.RELICRAT_CAPTURE_DIR;if(!dir)return;
  await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`,fullPage:true});
}
async function noOverflow(page){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}

test('a new owner is offered setup, skips it, adds an item, and is not interrupted once a copy exists',async t=>{
  const {page,context}=await setup(t);
  const settings=async()=>(await context.request.get(base+'/api/v1/collection-settings')).json();
  assert.equal((await settings()).status,'not_started','Run this file on a fresh disposable database');
  assert.deepEqual(await(await context.request.get(base+'/api/v1/inventory')).json(),[],'Run this file on a fresh disposable database');

  await page.goto(base);await wizard(page).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent==='Set up your collection');
  await page.getByRole('heading',{name:'What do you collect?',exact:true}).waitFor();
  assert.deepEqual(await page.locator('#collection-management .collection-link').allTextContents(),['Browse locations','All items','Other']);
  assert.equal(await page.getByRole('heading',{name:/New-item defaults/}).count(),0);
  await capture(page,'desktop-first-sign-in');

  // Leaving without choosing saves nothing and leaves Add an item available.
  await page.getByRole('button',{name:'Back to inventory',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='collection-title');
  await page.getByText('Add an item to start your collection.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'Collection group pages'}).count(),0);
  assert.equal(await page.getByText('No matching groups',{exact:false}).count(),0);
  await waitLinks(page,unfinished);await capture(page,'desktop-empty');
  assert.equal((await settings()).status,'not_started');
  await page.getByRole('button',{name:'Add an item',exact:true}).click();
  await page.locator('#find-title').waitFor();
  assert.deepEqual((await page.locator('#intake-destination option').allTextContents()).sort(),['Albums','Comics','Movies','Other','Video games']);
  await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();

  // Still reachable, and Skip is a confirmed save.
  await manage(page);await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor();
  await capture(page,'desktop-manage-unfinished');
  await page.getByRole('button',{name:'Skip for now',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  const skipped=await settings();assert.equal(skipped.status,'skipped');
  assert.equal(await page.getByRole('button',{name:'Set up your collection',exact:true}).count(),0);
  await page.getByRole('button',{name:'Back to inventory',exact:true}).click();await waitLinks(page,everything);
  await page.reload();await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  assert.equal(await wizard(page).count(),0);

  // An owner with a saved copy and unfinished setup.
  const {revision,...values}=skipped;
  const reset=await context.request.post(base+'/api/v1/collection-settings',{data:{...values,status:'not_started',expected_revision:revision},headers});
  assert.equal(reset.status(),200,await reset.text());
  await page.reload();await wizard(page).waitFor();
  await page.getByRole('button',{name:'Back to inventory',exact:true}).click();await waitLinks(page,unfinished);
  await page.getByRole('button',{name:'Add an item',exact:true}).click();
  await page.locator('#intake-destination').selectOption('comic');
  await page.locator('#find-title').fill('Synthetic first comic');
  await page.getByRole('button',{name:'Save item',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic first comic added.',exact:true}).waitFor();
  await waitLinks(page,[...unfinished,'Comics']);
  await page.reload();
  await page.getByRole('button',{name:'Comics 1 copy · Browse collection',exact:true}).waitFor();
  await waitLinks(page,[...unfinished,'Comics']);
  assert.equal(await wizard(page).count(),0);
  await capture(page,'desktop-existing-copy');
});

test('an empty collection and a search or filter with no hits read differently',async t=>{
  const {page}=await setup(t);const state=await synthetic(page,{settings:{...fresh,status:'skipped'}});
  await page.goto(base);await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  const noMatch=page.getByText('No matching groups. Try another type, search or storage filter.',{exact:true});
  await page.getByLabel('Find a copy',{exact:true}).fill('Nothing here');
  await page.getByRole('button',{name:'Search',exact:true}).click();await noMatch.waitFor();
  assert.equal(await page.getByRole('heading',{name:'No items yet',exact:true}).count(),0);
  await page.getByRole('button',{name:'Clear search',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  await page.getByLabel('Storage location',{exact:true}).selectOption('unassigned');await noMatch.waitFor();
  await page.getByRole('button',{name:'Clear storage filter',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  await chooseCollection(page,'comic');await noMatch.waitFor();
  assert.equal(state.saves.length,0);
});

for(const width of [1440,390])test(`first setup can be saved or skipped at ${width}px`,async t=>{
  const {page}=await setup(t,width);const state=await synthetic(page);
  await page.goto(base);await wizard(page).waitFor();
  const skip=page.getByRole('button',{name:'Skip for now',exact:true});
  assert.ok((await skip.boundingBox()).height>=44);await noOverflow(page);
  await capture(page,`setup-${width}`);
  await skip.click();await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  assert.equal(state.saves.length,1);assert.equal(state.saves[0].status,'skipped');assert.equal(state.saves[0].default_type,'other');
  await page.waitForFunction(id=>document.activeElement?.id===id,width<760?'collection-home-title':'collection-title');
  await waitLinks(page,everything);await capture(page,`skipped-${width}`);

  state.settings={...fresh};await page.reload();await wizard(page).waitFor();
  await page.getByRole('checkbox',{name:'Comics',exact:true}).check();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'What matters to you about your comics?',exact:true}).waitFor();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Your collection is set up.'}).waitFor();
  assert.equal(state.saves.at(-1).status,'configured');assert.equal(state.saves.at(-1).default_type,'comic');
  await waitLinks(page,everything);
  await page.reload();await waitLinks(page,everything);assert.equal(await wizard(page).count(),0);

  // The defaults entry keeps working after setup.
  await manage(page);assert.equal(await page.getByRole('button',{name:'Set up your collection',exact:true}).count(),0);
  await page.getByRole('button',{name:'New-item defaults and supported types',exact:true}).click();
  await page.getByRole('heading',{name:'New-item defaults',exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'Comics',exact:true}).isChecked(),true);
  assert.equal(await page.getByRole('button',{name:'Skip for now',exact:true}).count(),0);
});

test('phone home lists only what is in use until setup is finished, plus custom collections',async t=>{
  const {page}=await setup(t,390);const state=await synthetic(page,{groups:[comics]});
  state.custom=[{id:'00000000-0000-0000-0000-000000000900',name:'Synthetic figures'}];
  await page.goto(base);await waitLinks(page,[...unfinished,'Comics','Synthetic figures']);
  assert.equal(await wizard(page).count(),0);await noOverflow(page);await capture(page,'phone-home-existing-copies');
  await manage(page);await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor();
  await noOverflow(page);await capture(page,'phone-manage-unfinished');
  await page.getByRole('button',{name:'Set up your collection',exact:true}).click();await wizard(page).waitFor();
  await page.getByRole('checkbox',{name:'Albums',exact:true}).check();
  await page.getByRole('button',{name:'Back to collections',exact:true}).click();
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
  // A later successful read narrows the list but does not interrupt.
  state.groups=[];await page.getByRole('alert').getByRole('button',{name:'Try again',exact:true}).click();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();await waitLinks(page,unfinished);
  assert.equal(await wizard(page).count(),0);
});

test('setup waits for settings and does not take over a linked location or a task already started',async t=>{
  const {page,context}=await setup(t);const state=await synthetic(page);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/v1/collection-settings',async route=>{await gate;await route.fallback();});
  await page.goto(base);await page.getByText('Loading collection settings…',{exact:true}).waitFor();
  await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
  assert.equal(await wizard(page).count(),0);
  await page.getByRole('button',{name:'Add an item',exact:true}).click();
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
  await page.getByRole('button',{name:'Back to inventory',exact:true}).click();await manage(page);
  assert.equal(await page.getByRole('button',{name:'Skip for now',exact:true}).isDisabled(),true);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Reload settings',exact:true}).click();
  await page.getByRole('button',{name:'Set up your collection',exact:true}).waitFor({state:'detached'});
  assert.equal(await page.getByText(/Setup skipped|collection is set up|defaults saved/).count(),0);
  assert.equal(state.saves.length,1);
});
