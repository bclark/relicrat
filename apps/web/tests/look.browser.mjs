// Text size, contrast, touch targets and filled buttons on the main screens, in light and dark, at normal and 150% text.
import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {base,client,enlarge,launch,password,seed} from './frame-fixture.mjs';
import {chooseLocation,closeOptions,openOptions,pressSearch} from './journey-test-helpers.mjs';
import {look} from './look.mjs';
let browser,things;
after(()=>browser?.close());
const missing='11111111-1111-4111-8111-111111111111';
const screens=()=>({
 home:'/',items:'/?screen=items',groups:'/?screen=items&show=groups',covers:'/?screen=items&view=covers','no results':'/?screen=items&collection=movie&show=copies',
 'an item with a photo':'/?item='+things.copies[0].id,'an item without a photo':'/?item='+things.copies[13].id,
 places:'/?screen=locations','a location':'/?location='+things.box.id,'an empty location':'/?location='+things.empty.id,unassigned:'/?screen=unassigned','a contents check':'/?screen=check&location='+things.box.id,
 'moving copies':'/?screen=move&show=copies','Add an item':'/?screen=add','Add a comic':'/?screen=add&collection=comic',
 import:'/?screen=import',Appearance:'/?screen=appearance','Manage collections':'/?screen=manage','New collection':'/?screen=manage&part=new','entry preferences':'/?screen=manage&part=comic','a custom collection':'/?screen=manage&part=custom:'+things.custom.id,'its items':'/?screen=items&collection=custom:'+things.custom.id,
 'a QR label':'/location-label/'+things.box.id,'a bad address':'/?screen=nope','an item that is gone':'/?item='+missing,'a location that is gone':'/?location='+missing,
});
before(async()=>{
 browser=await launch();things=await seed(browser);
 const context=await browser.newContext(),{post}=await client(context),{readFile}=await import('node:fs/promises');
 things.empty=await post('storage-locations',{name:'Synthetic empty tray '+things.run});
 const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));
 raw.type_definition.id=raw.collection.type_id=raw.collection.id='look-'+things.run;raw.collection.name='Synthetic checklist '+things.run;things.custom=await post('custom-collections',raw);
 await context.close();
});
async function check(page,name,found,text){
 if(text)await enlarge(page,text);await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(80);
 // A button that was just enabled fades to its color.
 await page.waitForFunction(()=>document.getAnimations().every(motion=>motion.playState!=='running'));
 for(const problem of await look(page))found.push(`${name}: ${problem}`);
}

for(const mode of ['light','dark'])test(`every main screen is readable and easy to press in ${mode}`,async t=>{
 const theme=mode==='light'?things.appearance.default_theme:things.appearance.presets.find(preset=>preset.mode==='dark');assert.equal(theme.mode,mode);
 const context=await browser.newContext(),{post,get}=await client(context);t.after(()=>context.close());
 const save=async(wanted)=>{const now=await get('appearance');await post('appearance',{theme:wanted,expected_revision:now.revision});};
 await save(theme);
 const signedIn=await context.storageState(),found=[];
 await Promise.all([[412,100],[412,150],[800,100],[800,150],[1440,100],[1440,150]].map(async([width,text])=>{
  const at=`${width}px, ${text}% text, `,here=await browser.newContext({viewport:{width,height:915},storageState:signedIn,colorScheme:mode}),page=await here.newPage();
  for(const [name,address] of Object.entries(screens())){
   await page.goto(base+address);await page.waitForLoadState('networkidle');
   await check(page,at+name,found,text);
   // Everything a screen keeps folded away.
   await page.evaluate(()=>{for(const part of document.querySelectorAll('main details'))part.open=true;});await check(page,`${at}${name} with every section open`,found);
  }
  // One group of copies, inside its list.
  await page.goto(base+'/?screen=items&collection=comic&show=groups');const phone=width<=760;await page.locator(phone?'.list-group button':'.collection-group-toggle').first().click();await page.locator(phone?'#list-group-title:focus':'.collection-group-members .copy-row').first().waitFor();await page.locator('.copy-row').first().waitFor();await check(page,at+'an open group',found,text);
  // The phone's other list screens: the options, search results, and items by place.
  if(phone){
   await page.goto(base+'/?screen=items&show=place');await page.locator('.list-group').first().waitFor();await check(page,at+'items by place',found,text);
   await openOptions(page);await page.waitForLoadState('networkidle');await check(page,at+'the options',found,text);await closeOptions(page);
   await page.locator('#query').fill('nothing like this');await pressSearch(page);await page.getByRole('heading',{name:'Nothing matches',exact:true}).waitFor();await check(page,at+'a search without results',found,text);
  }
  // The menus, an open form, and the item's own forms.
  await page.goto(base+'/?screen=items');await page.waitForLoadState('networkidle');await page.locator('[data-tab=more]').click();await check(page,at+'More',found,text);
  await page.goto(base+'/?location='+things.box.id);await page.locator('#location-more').click();await check(page,at+'the location menu',found,text);
  await page.getByRole('button',{name:'Rename or move location',exact:true}).click();await check(page,at+'renaming a location',found,text);
  await page.goto(base+'/?item='+things.copies[0].id);await page.locator('#copy-move').click();await check(page,at+'moving one item',found,text);
  await page.locator('#copy-add-photo').click();await check(page,at+'adding a photo',found,text);
  await page.getByRole('button',{name:'Edit details',exact:true}).click();await check(page,at+'editing an item',found,text);
  // The last look at a move, before anything is saved.
  await page.goto(base+'/?screen=move&show=copies');await page.locator('.selectable-copy input[type=checkbox]').first().check();await chooseLocation(page.getByLabel('Move selected copies to',{exact:true}),things.empty.id);
  await page.getByRole('button',{name:'Review move',exact:true}).click();await page.locator('.bulk-move-review li').first().waitFor();await check(page,at+'reviewing a move',found,text);
  // Loading and a failed list.
  let release;const held=new Promise(resolve=>{release=resolve;});await page.route('**/api/v1/inventory?**',async route=>{await held;return route.fulfill({status:503,json:{detail:'Synthetic outage'}});});
  await page.goto(base+'/?screen=items&show=copies');await page.locator('#collection-title').waitFor();await page.waitForFunction(mode=>getComputedStyle(document.querySelector('.themed-app')).colorScheme===mode,mode);await check(page,at+'a list that is loading',found,text);
  release();await page.getByRole('alert').filter({hasText:/./,visible:true}).first().waitFor();await check(page,at+'a list that failed',found,text);await page.unroute('**/api/v1/inventory?**');
  // Home on a phone while it waits, when every part failed, and without any items.
  if(width===412){
   const parts=/\/api\/v1\/(inventory|collection-groups|storage-locations\/copy-counts|storage-locations\/audits\/open)\?/;
   let answer;const waiting=new Promise(resolve=>{answer=resolve;});
   await page.route(parts,async route=>{await waiting;return route.fulfill({status:503,json:{detail:'Synthetic outage'}});});
   await page.goto(base);await page.locator('.home-waiting').first().waitFor();await page.waitForFunction(mode=>getComputedStyle(document.querySelector('.themed-app')).colorScheme===mode,mode);await check(page,at+'Home that is loading',found,text);
   await page.locator('.home-late').nth(2).waitFor();await check(page,at+'Home with late parts',found);
   answer();await page.waitForFunction(()=>!document.querySelector('.home-waiting')&&document.querySelectorAll('.phone-home [role=alert]').length>2);await check(page,at+'Home that failed',found,text);
   await page.unroute(parts);await page.route(parts,async route=>{await new Promise(resolve=>setTimeout(resolve,route.request().url().includes('collection-groups')?0:1500));return route.fallback();});
   await page.goto(base);await page.locator('.home-late button.home-card').first().waitFor();await page.getByRole('button',{name:/no place yet$/}).waitFor();await check(page,at+'Home with late answers',found,text);
   await page.unroute(parts);await page.route(parts,route=>route.fulfill({json:[]}));
   await page.goto(base);await page.locator('.home-empty').waitFor();await check(page,at+'Home without items',found,text);await page.unroute(parts);
  }
  // First setup.
  await page.route('**/api/v1/collection-settings',async route=>{const response=await route.fetch();return route.fulfill({response,json:{...await response.json(),status:'not_started'}});});await page.route('**/api/v1/inventory?**',route=>route.fulfill({json:[]}));
  await page.goto(base+'/?screen=manage');await page.waitForLoadState('networkidle');await page.getByRole('button',{name:'Set up your collection',exact:true}).click();await check(page,at+'setup',found,text);
  // Sign-in, before and after a wrong password.
  await here.clearCookies();await page.goto(base+'/login');await page.waitForLoadState('networkidle');await check(page,at+'sign-in',found,text);
  // Only once for each mode, because sign-in stops answering after several wrong passwords.
  if(width===412&&text===100){await page.getByLabel('Owner password').fill('not the '+password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('alert').filter({hasText:'Password not recognized'}).waitFor();await check(page,at+'a refused sign-in',found,text);}
  await here.close();
 }));
 await save(things.appearance.default_theme);
 assert.deepEqual([...new Set(found)].sort(),[]);
});

test('compact density keeps touch targets and the space between them',async t=>{
 const context=await browser.newContext({viewport:{width:412,height:915}}),{post,get}=await client(context);t.after(()=>context.close());
 const save=async theme=>post('appearance',{theme,expected_revision:(await get('appearance')).revision});
 await save({...things.appearance.default_theme,name:'Synthetic compact',density:'compact',spacing:'close'});const page=await context.newPage(),found=[];
 try{
  for(const [name,address] of Object.entries(screens())){await page.goto(base+address);await page.waitForLoadState('networkidle');await page.evaluate(()=>{for(const part of document.querySelectorAll('main details'))part.open=true;});await check(page,name,found,100);}
 }finally{await save(things.appearance.default_theme);}
 assert.deepEqual([...new Set(found)].sort(),[]);
});
