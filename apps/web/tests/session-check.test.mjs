import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../lib/inventory-client.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source.replace(/^import .*'.\/navigation';$/m,'const forgetWords=()=>{};'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),checked=()=>wait(260);
let copies=0;
// A page whose requests wait for an answer. `asked` counts how often sign-in was opened; the collector always stays.
async function page(){
 const it={stays:true,sent:[],asked:0,open:0,most:0};
 globalThis.document={documentElement:{style:{}}};
 globalThis.window=Object.assign(new EventTarget(),{navigation:new EventTarget(),location:{replace(){it.asked++;if(it.stays)window.navigation.dispatchEvent(new Event('navigateerror'));}}});
 globalThis.fetch=()=>new Promise((resolve,reject)=>{
  it.most=Math.max(it.most,++it.open);
  it.sent.push(answer=>{it.open--;if(answer)resolve({status:answer,ok:answer===200,json:async()=>({})});else reject(new TypeError('Synthetic outage'));});
 });
 it.client=await import('data:text/javascript;base64,'+Buffer.from(compiled+'\n// '+copies++).toString('base64'));
 it.answer=async status=>{it.sent.at(-1)(status);await wait(0);};
 return it;
}
for(const [name,status] of [['succeeds',200],['fails on the network',0],['fails in the service',503],['finds no session',401]])
test(`navigation during a slow session check that ${name} shares it, and the next one checks again`,async()=>{
 const it=await page();it.client.checkSession();await checked();
 for(let i=0;i<3;i++){it.client.checkSession();await checked();}
 assert.equal(it.sent.length,1);await it.answer(status);await checked();
 assert.equal(it.sent.length,1,'nothing more was asked for');assert.equal(it.client.sessionOver(),status===401);assert.equal(it.asked,Number(status===401));
 it.client.checkSession();await checked();assert.equal(it.sent.length,2,'a settled check is not kept');assert.equal(it.most,1);
});
// The session has ended and the collector stayed. Then a control asks again.
async function stayed(){const it=await page();it.client.checkSession();await checked();await it.answer(401);assert.equal(it.asked,1);it.client.checkSession(true);await checked();assert.equal(it.sent.length,2);return it;}
test('asking again after a stay offers sign-in once for each answer',async()=>{
 const it=await stayed();for(let i=0;i<3;i++){it.client.checkSession(true);await checked();}
 assert.equal(it.sent.length,2);await it.answer(401);await checked();assert.deepEqual([it.asked,it.sent.length,it.most],[2,2,1]);
});
test('asking again during a check that fails is not lost, and does not overlap',async()=>{
 const it=await stayed();it.client.checkSession(true);await it.answer(0);assert.equal(it.asked,1);await checked();assert.equal(it.sent.length,3);
 await it.answer(401);await checked();assert.deepEqual([it.asked,it.sent.length,it.most],[2,3,1]);
 // Without another request a failed check is not repeated.
 it.client.checkSession(true);await checked();await it.answer(0);await checked();assert.deepEqual([it.asked,it.sent.length],[2,4]);
});
test('asking again during a check from before the end still offers sign-in',async()=>{
 const it=await page();it.client.checkSession();await checked();
 // Another request learns that the session ended while the check is still running.
 const read=it.client.api('inventory').catch(()=>{});it.sent[1](401);await read;assert.equal(it.asked,1);
 it.client.checkSession(true);it.sent[0](200);await wait(0);assert.equal(it.client.sessionOver(),true,'an answer from before the end proves nothing');
 await checked();assert.equal(it.sent.length,3);await it.answer(401);assert.equal(it.asked,2);
});
test('signing in again elsewhere ends the restriction',async()=>{
 const it=await stayed();it.client.checkSession(true);await it.answer(200);assert.equal(it.client.sessionOver(),false);await checked();assert.deepEqual([it.asked,it.sent.length],[1,2]);
});
test('sign-in that is loading is not asked for again, and Back while it loads starts it again',async()=>{
 const it=await page();it.stays=false;assert.equal(it.client.loginLoading(),false);it.client.openLogin();assert.deepEqual([it.client.loginLoading(),it.asked],[true,1]);
 window.dispatchEvent(new Event('submit'));it.client.openLogin();assert.equal(it.asked,1);
 window.dispatchEvent(new Event('popstate'));assert.deepEqual([it.client.loginLoading(),it.asked],[true,2]);
 // Refused this time, so history belongs to the page again.
 it.stays=true;window.dispatchEvent(new Event('popstate'));assert.deepEqual([it.client.loginLoading(),it.asked],[false,3]);window.dispatchEvent(new Event('popstate'));assert.equal(it.asked,3);
});
