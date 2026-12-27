import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {chooseCollection,skipSetup} from './journey-test-helpers.mjs';
export const base=process.env.RELICRAT_TEST_WEB_URL;assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&new URL(base).port!=='56742');
export async function setup(t,width=1440){const browser=await chromium.launch({executablePath:process.env.RELICRAT_TEST_CHROME});t.after(()=>browser.close());const context=await browser.newContext({viewport:{width,height:1100}});assert.equal((await context.request.post(base+'/api/v1/auth/login',{data:{password:'synthetic-only-owner-password'},headers:{Origin:base}})).status(),200);await skipSetup(context.request,base);const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));await page.goto(base);await page.locator('.collection-sidebar [data-collection="movie"]').waitFor({state:'attached'});return {page,context};}
// A custom collection's own title label replaces the generic one only once its fields have loaded.
export async function fieldsLoaded(page){await page.locator('.item-intake label[for="find-title"]').getByText('Figure name',{exact:true}).waitFor();}
// Add an item shows the previous collection for an instant before it changes, so wait for the one asked for.
// While settings are missing or a save is unclear, it keeps its own heading.
async function intakeReady(page,target){
 await page.waitForFunction(wanted=>{
  const intake=document.querySelector('.item-intake'),heading=intake.querySelector('#add-find').textContent;
  if(!wanted)return heading==='Add an item';
  const label=document.querySelector('.collection-sidebar [data-collection='+JSON.stringify(wanted)+']')?.textContent;
  return heading==='Add to '+label||wanted.startsWith('custom:')&&heading==='Add to Selected collection'
   ||intake.textContent.includes('Saving needs confirmation')||[...document.querySelectorAll('.collection-main>p')].some(p=>/Reload settings|Loading collection settings/.test(p.textContent));
 },target);
}
export async function add(page,target,{fields=true}={}){await chooseCollection(page,target);await page.getByRole('button',{name:'Add an item',exact:true}).click();await page.locator('.item-intake').waitFor();await intakeReady(page,target);if(fields&&target.startsWith('custom:'))await fieldsLoaded(page);}
export async function newCustomCollection(context,label,fields=[]){
 const raw=JSON.parse(await readFile(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json',import.meta.url),'utf8'));
 const suffix=crypto.randomUUID().slice(0,8);
 raw.type_definition.id=raw.collection.type_id=raw.collection.id=label+'-'+suffix;
 raw.collection.name='Synthetic '+label+' '+suffix;
 raw.type_definition.optional_fields=fields;
 const response=await context.request.post(base+'/api/v1/custom-collections',{data:raw,headers:{Origin:base}});
 assert.equal(response.status(),200,await response.text());
 return response.json();
}
// The collection list shows 50 at a time. Tests that never change a definition share one collection per label.
const shared=new Map();
export function customCollection(context,label,fields){
 if(!shared.has(label))shared.set(label,newCustomCollection(context,label,fields));
 return shared.get(label);
}
export const unclearMessage='Saving needs confirmation. Inspect the collection before creating another copy.';
export async function assertUnclear(page,title){
 const intake=page.locator('.item-intake'),message=intake.getByRole('alert');
 await message.waitFor();
 assert.equal(await message.count(),1);
 assert.equal((await message.innerText()).replace(/\s+/g,' '),unclearMessage+' Check collection Clear inspected draft');
 assert.equal(await intake.getByRole('button',{name:'Retry same save',exact:true}).count(),0);
 assert.equal(await page.locator('#find-title').inputValue(),title);
 const save=intake.getByRole('button',{name:'Save item',exact:true});
 assert.equal(await save.isDisabled(),true);
 // A form submitted without its button must not send either.
 await intake.getByRole('form',{name:'Add an item',exact:true}).evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
}
