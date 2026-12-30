// Synthetic things and a signed-in browser for the app frame and look tests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {skipSetup} from './journey-test-helpers.mjs';
export const base=process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base&&new URL(base).hostname==='127.0.0.1'&&!['3000','3010','8000','56742'].includes(new URL(base).port),'Use a disposable loopback stack');
export const launch=()=>chromium.launch({executablePath:process.env.RELICRAT_TEST_CHROME||undefined});
export const password='synthetic-only-owner-password';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');

// Bigger text, as the root size sets it. The app fixes that size on :root, so a weaker rule would change nothing.
export async function enlarge(page,text){
 if(text!==100)await page.addStyleTag({content:`:root{font-size:${text}%!important}`});
 assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).fontSize),`${16*text/100}px`,'the root text size');
}
export async function client(context){
 const headers={Origin:base},read=async response=>{assert.ok(response.ok(),`${response.url()} ${response.status()} ${await response.text()}`);return response.json();};
 const post=async(path,data)=>read(await context.request.post(`${base}/api/v1/${path}`,{headers,data})),get=async path=>read(await context.request.get(`${base}/api/v1/${path}`));
 await post('auth/login',{password});
 return {post,get,photo:async id=>read(await context.request.post(`${base}/api/v1/inventory/${id}/photos`,{headers,multipart:{file:{name:'synthetic.png',mimeType:'image/png',buffer:png}}}))};
}
// A shelf with a box, enough copies in it to scroll, and one copy elsewhere.
export async function seed(browser){
 const context=await browser.newContext(),{post,get,photo}=await client(context);await skipSetup(context.request,base);
 const run=randomUUID().slice(0,6),shelf=await post('storage-locations',{name:'Synthetic shelf '+run}),box=await post('storage-locations',{name:`Synthetic short box by the tall window ${run}`,parent_id:shelf.id}),copies=[];
 for(let n=1;n<=14;n++){
  const copy=await post('inventory',{title:`Synthetic ${n===2?'adventures of the extraordinarily well travelled collector ':'copy '}${run} ${String(n).padStart(2,'0')}`,...n%2?{collection_type:'comic',comic_details:{issue_number:String(n),publisher:'Synthetic Press'}}:{collection_type:'record',record_details:{artist:'The Paper Boats'}}});
  if(n<14)await post(`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
  if(n<4)await photo(copy.id);
  copies.push(copy);
 }
 const appearance=await get('appearance');await context.close();
 return {run,shelf,box,copies,appearance};
}
