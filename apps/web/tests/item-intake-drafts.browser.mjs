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
