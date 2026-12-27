import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chooseCollection} from './journey-test-helpers.mjs';
import {add,assertUnclear,base,customCollection,setup} from './item-intake-helpers.mjs';

// What an unfinished Add an item draft shows, keeps and asks: failed lookups, source links, leaving and late settings.
const widths=[1440,390];
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const intakeOf=page=>page.locator('.item-intake');
const settled=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function shot(page,name){const dir=process.env.RELICRAT_TEST_ARTIFACTS;if(!dir)return;await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`,fullPage:true});}
function posts(page){const sent=[];page.on('request',r=>{if(r.method()==='POST')sent.push(new URL(r.url()).pathname);});return sent;}
async function typeBarcode(page){
 const summary=page.locator('.intake-barcode-options > summary');
 if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
 if(!await page.locator('#typed-barcode').isVisible())await button(page,'Type a barcode instead').click();
 await page.locator('#typed-barcode').fill('012345678905');
}
async function useBarcode(page){await typeBarcode(page);await button(page,'Use barcode').click();await page.getByRole('region',{name:'Kept barcode',exact:true}).waitFor();}

for(const width of widths)for(const kind of ['barcode','title'])
test(`RAT-26: failed ${kind} lookups say what failed, that nothing was saved and that the draft is kept at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),sent=posts(page);
 const path=kind==='barcode'?'/api/v1/barcode-lookups/record':'/api/v1/title-lookups/game';
 if(kind==='title'){const types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();types.game.title_lookup={provider:'igdb',max_results:5};await page.route('**/api/v1/collection-settings/types',r=>r.fulfill({json:types}));await page.reload();}
 let mode='network',release;
 await page.route('**'+path,async route=>{
  if(mode==='network')return route.abort('failed');
  if(mode==='unreadable')return route.fulfill({status:502,contentType:'text/html',body:'<p>Synthetic gateway</p>'});
  if(mode==='held'){await new Promise(resolve=>{release=resolve;});return route.abort('failed').catch(()=>{});}
  return route.fulfill({status:mode==='busy'?429:504,json:{detail:mode==='busy'?'Lookup is busy. Wait a moment, then try again; manual entry is available.':'The catalog took too long to respond. Try again or enter details manually.'}});
 });
 await add(page,kind==='barcode'?'record':'game');await page.locator('#find-title').fill('Synthetic lookup draft');
 const again=button(page,kind==='barcode'?'Find album details':'Search online by title'),alert=intakeOf(page).getByRole('alert');
 if(kind==='barcode')await useBarcode(page);else await again.click();
 const lookups=()=>sent.filter(value=>value===path).length;
 let expected=1;
 for(const [next,reason] of [['network','Cannot reach the lookup service.'],['busy','Lookup is busy.'],['timeout','The catalog took too long to respond.'],['unreadable','The lookup service sent an answer that could not be read.']]){
  if(next!=='network'){mode=next;await again.click();expected++;}
  await alert.filter({hasText:reason}).waitFor();const text=await alert.innerText();
  assert.match(text,/Nothing was saved\. Your draft is still here/);assert.doesNotMatch(text,/could not be confirmed|inspect the record|[Rr]eload/);
  assert.equal(await page.locator('#find-title').inputValue(),'Synthetic lookup draft');assert.equal(await button(page,'Save item').isEnabled(),true);
  // Only the collector starts another lookup.
  await page.waitForTimeout(300);assert.equal(lookups(),expected);
  if(next==='network'){await alert.scrollIntoViewIfNeeded();await shot(page,`lookup-failed-${kind}-${width}`);}
 }
 // A lookup that never answers ends by itself, and can then be tried again.
 mode='held';await page.evaluate(()=>{const real=AbortSignal.timeout.bind(AbortSignal);AbortSignal.timeout=()=>real(400);window.realTimeout=real;});
 await again.click();expected++;await alert.filter({hasText:'Cannot reach the lookup service.'}).waitFor();assert.equal(await again.isEnabled(),true);assert.equal(lookups(),expected);release();
 await page.evaluate(()=>{AbortSignal.timeout=window.realTimeout;});
 // A lookup the collector has moved on from reports nothing when it fails late.
 mode='held';await again.click();await intakeOf(page).getByRole('status').filter({hasText:'Looking for possible matches'}).waitFor();
 if(kind==='barcode')await button(page,'Remove barcode from draft').click();else await page.locator('#find-title').fill('Synthetic newer title');
 const before=await page.locator('#find-title').inputValue();release();await page.waitForTimeout(200);
 assert.equal(await alert.count(),0);assert.equal(await page.locator('#find-title').inputValue(),before);assert.equal(lookups(),expected+1);
 assert.equal(sent.some(value=>value==='/api/v1/inventory'),false);
});

for(const width of widths)test(`RAT-26: an unclear save keeps its own words at ${width}px`,async t=>{
 const {page}=await setup(t,width);await page.route('**/api/v1/inventory',r=>r.request().method()==='POST'?r.abort('failed'):r.continue());
 await add(page,'record');await page.locator('#find-title').fill('Synthetic unclear save');await button(page,'Save item').click();
 await assertUnclear(page,'Synthetic unclear save');assert.doesNotMatch(await intakeOf(page).innerText(),/Nothing was saved/);
});

const match=(id,cover)=>({id,title:'Synthetic match '+id,description:'Synthetic retail match',source_url:'https://www.upcitemdb.com/upc/'+id,cover_url:cover,fields:{title:'Synthetic match '+id}});
for(const width of widths)for(const kind of ['no cover','a cover','a cover that fails','a cover the type does not keep'])
test(`RAT-27: a reviewed match with ${kind} links to its source once at ${width}px`,async t=>{
 const {page}=await setup(t,width),external=[];page.on('request',r=>{if(new URL(r.url()).origin!==base)external.push(r.url());});
 const type=kind==='a cover'||kind==='a cover that fails'?'record':'movie',cover=kind==='no cover'?null:`/api/v1/barcode-lookups/${type}/first/cover`;
 await page.route(`**/api/v1/barcode-lookups/${type}`,r=>r.fulfill({json:{provider:'synthetic',provider_label:'Synthetic catalog',candidates:[match('first',cover),match('second',cover)]}}));
 await page.route('**/api/v1/barcode-lookups/*/*/cover',r=>kind==='a cover'?r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC','base64')}):r.fulfill({status:404}));
 await add(page,type);await useBarcode(page);const links=intakeOf(page).getByRole('link');
 await button(page,'Synthetic match first Synthetic retail match Review this match').waitFor();assert.equal(await links.count(),0);
 await button(page,'Synthetic match first Synthetic retail match Review this match').click();
 if(kind==='a cover that fails')await intakeOf(page).getByText('Cover preview unavailable. You can save without artwork.',{exact:true}).waitFor();
 if(kind==='a cover')await page.waitForFunction(()=>!!document.querySelector('.intake-cover img')?.naturalWidth);
 const source=intakeOf(page).getByRole('link',{name:'View release on Synthetic catalog',exact:true});await source.waitFor();
 assert.equal(await links.count(),1);assert.equal(await source.getAttribute('href'),'https://www.upcitemdb.com/upc/first');
 assert.equal(await source.getAttribute('target'),'_blank');assert.equal(await source.getAttribute('rel'),'noopener noreferrer');assert.equal(await source.getAttribute('referrerpolicy'),'no-referrer');
 assert.ok((await source.boundingBox()).height>=44);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await source.scrollIntoViewIfNeeded();await shot(page,`source-${kind.replaceAll(' ','-')}-${width}`);
 // Another match replaces the link, and removing the barcode removes it.
 await button(page,type==='record'?'Find album details':'Find movie details').click();await button(page,'Synthetic match second Synthetic retail match Review this match').click();
 assert.equal(await links.count(),1);assert.equal(await source.getAttribute('href'),'https://www.upcitemdb.com/upc/second');
 await button(page,'Remove barcode from draft').click();assert.equal(await links.count(),0);assert.deepEqual(external,[]);
});
for(const width of widths)test(`RAT-27: nothing is shown without a lookup or a source at ${width}px`,async t=>{
 const {page}=await setup(t,width);await page.route('**/api/v1/barcode-lookups/movie',r=>r.fulfill({json:{provider:'synthetic',provider_label:'Synthetic catalog',candidates:[{...match('first',null),source_url:''}]}}));
 await add(page,'comic');await useBarcode(page);assert.equal(await intakeOf(page).getByRole('link').count(),0);
 await button(page,'Remove barcode from draft').click();await intakeOf(page).getByRole('button',{name:/^Back to /}).click();
 await add(page,'movie');await useBarcode(page);await button(page,'Synthetic match first Synthetic retail match Review this match').click();
 await intakeOf(page).getByText('Review the catalog suggestions below. Only Save item adds a physical copy.',{exact:true}).waitFor();assert.equal(await intakeOf(page).getByRole('link').count(),0);
});
