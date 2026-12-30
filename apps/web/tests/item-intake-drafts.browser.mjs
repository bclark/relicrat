import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile} from 'node:fs/promises';
import {forwardApi} from '../lib/api-proxy.mjs';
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

for(const width of widths)for(const kind of ['barcode','title','copy page'])
test(`RAT-26: a ${kind} lookup the API never answers shows the proxy's own lookup words at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),path=kind==='title'?'title-lookups/game':'barcode-lookups/record',title='Synthetic silent '+crypto.randomUUID().slice(0,8);
 // The real proxy code runs here against an API that accepts the lookup and stays silent, with a shorter limit.
 let received=0;const silent=createServer(()=>{received++;});await new Promise(resolve=>silent.listen(0,'127.0.0.1',resolve));
 const env={RELICRAT_API_URL:`http://127.0.0.1:${silent.address().port}`,RELICRAT_WEB_ORIGIN:base,RELICRAT_ALLOW_LOOPBACK_HTTP:'1'},before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]])),real=AbortSignal.timeout;
 Object.assign(process.env,env);AbortSignal.timeout=()=>real.call(AbortSignal,300);
 t.after(()=>{AbortSignal.timeout=real;for(const [key,value] of Object.entries(before))if(value===undefined)delete process.env[key];else process.env[key]=value;silent.closeAllConnections();silent.close();});
 await page.route('**/api/v1/'+path,async route=>{
  const sent=route.request(),response=await forwardApi(new Request(sent.url(),{method:'POST',headers:{...await sent.allHeaders(),host:new URL(base).host},body:sent.postData()}),path.split('/'));
  await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
 });
 let scope=intakeOf(page);
 if(kind==='copy page'){
  assert.equal((await context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title,collection_type:'record',barcode:{value:'012345678905',format:'UPC_A'}}})).status(),201);
  await page.reload();await chooseCollection(page,'record');if(await page.locator('#collection-browse-view').isVisible())await page.locator('#collection-browse-view').selectOption('copies');
  await page.getByRole('button',{name:new RegExp(title)}).click();await button(page,'Edit details').click();
  const form=page.getByRole('form',{name:'Edit copy details',exact:true});await form.locator('summary').filter({hasText:'Barcode (optional)'}).click();scope=form.getByRole('region',{name:'Barcode lookup',exact:true});await button(scope,'Find album details').click();
 }else{
  if(kind==='title'){const types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();types.game.title_lookup={provider:'igdb',max_results:5};await page.route('**/api/v1/collection-settings/types',r=>r.fulfill({json:types}));await page.reload();}
  await add(page,kind==='title'?'game':'record');await page.locator('#find-title').fill(title);if(kind==='title')await button(page,'Search online by title').click();else await useBarcode(page);
 }
 const alert=scope.getByRole('alert');await alert.waitFor();
 assert.equal(await alert.innerText(),'The lookup service did not answer. Try again or enter details manually. Nothing was saved. Your draft is still here.');
 assert.equal(received,1);assert.equal(await page.locator(kind==='copy page'?'#copy-title':'#find-title').inputValue(),title);await alert.scrollIntoViewIfNeeded();await shot(page,`lookup-silent-${kind.replace(' ','-')}-${width}`);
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
 await add(page,'movie');await page.getByRole('heading',{name:'Add to Movies',exact:true}).waitFor();
 await page.locator('.intake-barcode-options > summary').click();await button(page,'Type a barcode instead').waitFor();
 await useBarcode(page);await button(page,'Synthetic match first Synthetic retail match Review this match').click();
 await intakeOf(page).getByText('Review the catalog suggestions below. Only Save item adds a physical copy.',{exact:true}).waitFor();assert.equal(await intakeOf(page).getByRole('link').count(),0);
});

const question={
 out:'confirm: Your unfinished item in Add an item is not saved. Choose OK to sign out and lose it, along with any other unsaved changes. Choose Cancel to stay and keep it.',
 home:'confirm: Your unfinished item in Add an item is not saved. Choose OK to leave this page and lose it, along with any other unsaved changes. Choose Cancel to stay and keep it.',
};
function watch(page){const dialogs=[],control={accept:false};page.on('dialog',async d=>{dialogs.push(d.type()+(d.type()==='beforeunload'?'':': '+d.message()));await(control.accept?d.accept():d.dismiss());});return {dialogs,control};}
const brand=page=>page.getByRole('link',{name:'RelicRat',exact:true});
const mark=page=>page.evaluate(()=>{window.samePage=true;}),same=page=>page.evaluate(()=>window.samePage===true);
async function pressSignOut(page){if(!await button(page,'Sign out').isVisible())await button(page,'Menu').click();await button(page,'Sign out').click();}
async function tryLeave(page,go=()=>location.reload()){await page.evaluate(`setTimeout(${go},0)`);await page.waitForEvent('dialog',{timeout:3000}).catch(()=>{});await page.waitForTimeout(100);}
const enter={
 'a title':page=>page.locator('#find-title').fill('Synthetic draft'),
 'notes':async page=>{await page.getByText('More details (optional)',{exact:true}).click();await page.locator('#find-notes').fill('Synthetic notes');},
 'game contents':async page=>{await page.getByText('More details (optional)',{exact:true}).click();await page.getByLabel('Manual',{exact:true}).selectOption('missing');},
 'a typed barcode':typeBarcode,
 'a kept barcode':useBarcode,
 'a custom field':page=>page.getByLabel('Finish (optional)',{exact:true}).fill('Matte'),
 'a custom No':async page=>{const box=page.getByRole('checkbox',{name:'Boxed',exact:true});await box.check();await box.uncheck();},
 'a chosen match':async page=>{await useBarcode(page);await page.getByRole('button',{name:/^Synthetic match first/}).click();await page.getByLabel('Use catalog suggestion: Synthetic match first',{exact:true}).uncheck();},
};
for(const width of widths)for(const entry of Object.keys(enter))
test(`RAT-28: leaving with ${entry} asks once each way and staying keeps it at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),custom=entry.startsWith('a custom');
 const collection=custom?await customCollection(context,'draft-guard',[{id:'finish',label:'Finish',input:'text',max_length:40},{id:'boxed',label:'Boxed',input:'checkbox',max_length:40}]):null;
 await page.route('**/api/v1/barcode-lookups/**',r=>r.fulfill({json:{provider:'synthetic',provider_label:'Synthetic catalog',candidates:[match('first',null)]}}));
 let logouts=0;await page.route('**/api/v1/auth/logout',r=>{logouts++;return r.continue();});
 await page.reload();await add(page,custom?'custom:'+collection.id:entry==='a chosen match'?'movie':'game');await enter[entry](page);
 const {dialogs,control}=watch(page),form=()=>intakeOf(page).locator('input,select,textarea').evaluateAll(all=>all.map(e=>[e.id,e.value,e.checked]));
 await mark(page);const draft=await form();
 await tryLeave(page);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 await brand(page).click();await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),[question.home]);
 await pressSignOut(page);await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),[question.out]);assert.equal(logouts,0);
 assert.equal(await same(page),true);assert.deepEqual(await form(),draft);assert.equal(await intakeOf(page).isVisible(),true);
 // Choosing to leave takes that one answer.
 control.accept=true;await brand(page).click();await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');
 assert.deepEqual(dialogs,[question.home]);
});
for(const width of widths)test(`RAT-28: a scan not used yet asks once until it is discarded, and a camera error never asks at ${width}px`,async t=>{
 const {page}=await setup(t,width),fixture=await readFile(new URL('./fixtures/synthetic-upca.svg',import.meta.url),'utf8');
 // A synthetic camera: refused first, then showing one generated barcode.
 await page.addInitScript(fixture=>{window.cameraWorks=false;Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
  if(!window.cameraWorks)throw new DOMException('Synthetic refusal','NotAllowedError');
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const drawing=canvas.getContext('2d'),image=new Image();image.src='data:image/svg+xml;base64,'+btoa(fixture);await image.decode();
  const draw=()=>drawing.drawImage(image,0,0,1280,720);draw();const stream=canvas.captureStream(5),timer=setInterval(()=>{if(stream.getTracks().every(track=>track.readyState==='ended'))clearInterval(timer);else draw();},200);return stream;
 }}});},fixture);await page.reload();
 const {dialogs}=watch(page),scanner=page.getByRole('region',{name:'Barcode scanner',exact:true}),read=scanner.getByRole('heading',{name:'Barcode read',exact:true}),leaves=()=>page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');
 const open=async()=>{await add(page,'comic');await page.locator('.intake-barcode-options > summary').click();await scanner.getByRole('button',{name:'Scan barcode',exact:true}).click();};
 await open();await scanner.getByRole('alert').waitFor();await mark(page);await page.reload();await open();await scanner.getByRole('alert').waitFor();await mark(page);await brand(page).click();await leaves();assert.deepEqual(dialogs,[]);
 await add(page,'comic');await page.evaluate(()=>{window.cameraWorks=true;});await page.locator('.intake-barcode-options > summary').click();await scanner.getByRole('button',{name:'Scan barcode',exact:true}).click();await read.waitFor();await mark(page);
 await tryLeave(page);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 await brand(page).click();assert.deepEqual(dialogs.splice(0),[question.home]);await pressSignOut(page);assert.deepEqual(dialogs.splice(0),[question.out]);
 assert.equal(await same(page),true);await read.waitFor();assert.ok((await scanner.innerText()).includes('012345678905'));if(width<760)await page.keyboard.press('Escape');
 await scanner.getByRole('button',{name:'Close scanner',exact:true}).click();await read.waitFor({state:'detached'});await brand(page).click();await leaves();assert.deepEqual(dialogs,[]);
});
for(const width of widths)test(`RAT-28: an empty, cleared or just-saved form never asks at ${width}px`,async t=>{
 const {page}=await setup(t,width),{dialogs}=watch(page);
 const free=async()=>{await mark(page);await page.reload();await mark(page);await brand(page).click();await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');assert.deepEqual(dialogs,[]);};
 await add(page,'');await free();
 await add(page,'');await page.locator('#intake-destination').selectOption('comic');await free();
 await add(page,'comic');await page.locator('#find-title').fill('Synthetic cleared');await page.locator('#find-title').fill('');await useBarcode(page);await button(page,'Remove barcode from draft').click();await free();
 await add(page,'game');await page.locator('#find-title').fill('Synthetic saved draft');await button(page,'Save item').click();await page.getByRole('heading',{name:'Synthetic saved draft added.',exact:true}).waitFor();await free();
 await add(page,'game');await page.locator('#find-title').fill('Synthetic saved again');await button(page,'Save item').click();await button(page,'Add another item').click();
 await mark(page);await pressSignOut(page);await page.waitForURL('**/login');assert.deepEqual(dialogs,[]);
});
for(const width of widths)test(`RAT-28: staying returns to the field, and a failed sign-out or a hidden draft is still protected at ${width}px`,async t=>{
 const {page}=await setup(t,width),{dialogs,control}=watch(page);let fail=true;
 await page.route('**/api/v1/auth/logout',r=>fail?r.fulfill({status:503,json:{}}):r.continue());
 await add(page,'comic');await mark(page);await page.locator('#find-title').focus();await page.keyboard.type('Synthetic staying');for(let i=0;i<4;i++)await page.keyboard.press('ArrowLeft');
 await shot(page,`draft-${width}`);
 await brand(page).click();await page.keyboard.type('X');assert.equal(await page.locator('#find-title').inputValue(),'Synthetic staXying');
 await tryLeave(page);await page.keyboard.type('Y');assert.equal(await page.locator('#find-title').inputValue(),'Synthetic staXYying');
 assert.deepEqual(dialogs.splice(0),[question.home,'beforeunload']);
 // A keyboard user stays on the control they pressed.
 await brand(page).focus();await page.keyboard.press('Enter');assert.equal(await brand(page).evaluate(e=>e===document.activeElement),true);assert.deepEqual(dialogs.splice(0),[question.home]);
 control.accept=true;await pressSignOut(page);await page.getByText('Sign out could not be confirmed. Try again.',{exact:true}).waitFor();assert.deepEqual(dialogs.splice(0),[question.out]);
 control.accept=false;await tryLeave(page);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 // Browsing and panels keep the draft without asking; leaving from there still asks.
 if(width<760)await page.keyboard.press('Escape');
 await intakeOf(page).getByRole('button',{name:/^Back to /}).click();await chooseCollection(page,'movie');
 if(width<760)await button(page,'Menu').click();await button(page,'Manage collections').click();await button(page,'Back to inventory').click();
 if(width<760)await button(page,'Menu').click();await button(page,'Appearance').click();await button(page,'Back to collection').click();assert.deepEqual(dialogs,[]);
 await tryLeave(page);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 fail=false;control.accept=true;await pressSignOut(page);await page.waitForURL('**/login');assert.deepEqual(dialogs,[question.out]);
});
for(const width of widths)test(`RAT-28: one question covers an item draft and an open copy edit at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),title='Synthetic open copy '+crypto.randomUUID().slice(0,8);
 assert.equal((await context.request.post(base+'/api/v1/inventory',{headers:{Origin:base},data:{title,collection_type:'movie'}})).status(),201);await page.reload();
 await add(page,'comic');await page.locator('#find-title').fill('Synthetic beside a copy');await intakeOf(page).getByRole('button',{name:/^Back to /}).click();
 await chooseCollection(page,'movie');if(await page.locator('#collection-browse-view').isVisible())await page.locator('#collection-browse-view').selectOption('copies');
 const {dialogs,control}=watch(page);await page.getByRole('button',{name:new RegExp(title)}).click();await button(page,'Edit details').click();await page.locator('#copy-title').fill('Synthetic unsaved copy edit');assert.deepEqual(dialogs,[]);
 await mark(page);await brand(page).click();await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),[question.home]);
 await pressSignOut(page);await page.waitForTimeout(150);assert.deepEqual(dialogs.splice(0),[question.out]);
 await tryLeave(page);assert.deepEqual(dialogs.splice(0),['beforeunload']);assert.equal(await page.locator('#copy-title').inputValue(),'Synthetic unsaved copy edit');assert.equal(await same(page),true);
 control.accept=true;if(width<760)await page.keyboard.press('Escape');await brand(page).click();await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');assert.deepEqual(dialogs,[question.home]);
});
for(const width of widths)test(`RAT-28: browser Back asks once, and a page restored afterwards does not ask again at ${width}px`,async t=>{
 const {page}=await setup(t,width),{dialogs,control}=watch(page);await page.goto(base+'/login?from=synthetic');await page.goto(base);await add(page,'comic');await page.locator('#find-title').fill('Synthetic Back draft');await mark(page);
 // RAT-31: Back to the previous screen has its own question. Back out of the app keeps the browser's.
 await page.evaluate(()=>setTimeout(()=>history.back(),0));await page.waitForTimeout(400);assert.deepEqual(dialogs.splice(0),['confirm: Your unfinished item is not saved. If you leave, this is kept until you close or reload RelicRat. Leave this screen?']);assert.match(page.url(),/screen=add/);
 const leaveApp=()=>history.go(-1-history.state.relicrat.index);await tryLeave(page,leaveApp);assert.deepEqual(dialogs.splice(0),['beforeunload']);assert.equal(await same(page),true);assert.equal(await page.locator('#find-title').inputValue(),'Synthetic Back draft');
 // The browser may bring back the page whose draft was given up. Its own reload is not another choice.
 control.accept=true;await page.evaluate(()=>setTimeout(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})),0));
 await page.waitForFunction(()=>!window.samePage&&document.readyState==='complete');assert.deepEqual(dialogs,[]);
 await add(page,'comic');await page.locator('#find-title').fill('Synthetic Back draft');await mark(page);await tryLeave(page,leaveApp);await page.waitForFunction(()=>!window.samePage);assert.deepEqual(dialogs,['beforeunload']);
});
for(const width of widths)for(const choice of ['stays','leaves'])test(`RAT-28: an expired session does not trap a draft when the collector ${choice} at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),{dialogs,control}=watch(page);let refused=0;page.on('response',r=>{if(r.status()===401)refused++;});
 await add(page,'game');await page.locator('#find-title').fill('Synthetic expired draft');await page.waitForTimeout(400);
 await context.clearCookies();control.accept=choice==='leaves';await button(page,'Save item').click();
 if(choice==='leaves'){await page.waitForURL('**/login');assert.deepEqual(dialogs,['beforeunload']);return;}
 await intakeOf(page).getByRole('alert').filter({hasText:'Session ended. Sign in again.'}).waitFor();await page.waitForTimeout(200);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 // Going back to the text reads title suggestions, which are refused without another question.
 const before=refused;await page.locator('#find-title').click();await page.keyboard.press('End');for(const letter of ' kept'){await page.keyboard.type(letter);await page.waitForTimeout(260);}
 await page.waitForTimeout(300);assert.ok(refused>before);assert.deepEqual(dialogs,[]);assert.equal(await page.locator('#find-title').inputValue(),'Synthetic expired draft kept');
 // A new deliberate action may ask once more, and leaving takes one answer.
 await button(page,'Save item').click();await page.waitForTimeout(300);assert.deepEqual(dialogs.splice(0),['beforeunload']);
 control.accept=true;await brand(page).click();await page.waitForURL('**/login');assert.deepEqual(dialogs,[question.home]);
});
for(const width of widths)test(`RAT-28: a running or unclear save keeps its own question at ${width}px`,async t=>{
 const {page}=await setup(t,width),{dialogs}=watch(page);let release;const held=new Promise(resolve=>{release=resolve;});
 await page.route('**/api/v1/inventory',async r=>{if(r.request().method()!=='POST')return r.continue();await held;return r.abort('failed');});
 await add(page,'comic');await page.locator('#find-title').fill('Synthetic stronger');await mark(page);await button(page,'Save item').click();await button(page,'Saving…').waitFor();
 await brand(page).click();assert.deepEqual(dialogs,[]);await pressSignOut(page);assert.equal(dialogs.length,1);assert.match(dialogs.pop(),/^confirm: Your item is still being saved\./);
 release();await assertUnclear(page,'Synthetic stronger');await brand(page).click();assert.deepEqual(dialogs,[]);
 if(!await button(page,'Sign out').isVisible())await button(page,'Menu').click();await button(page,'Sign out').click();assert.equal(dialogs.length,1);assert.match(dialogs.pop(),/^confirm: Your last Add an item save is not confirmed\./);
 await tryLeave(page);assert.deepEqual(dialogs,['beforeunload']);assert.equal(await same(page),true);
});

// Settings, types or custom fields that answer while the collector is typing.
for(const width of widths)for(const target of ['','record','game','custom'])for(const late of ['settings','types','settings after a failure'])
if(late!=='types'||!target||target==='custom')test(`RAT-29: late ${late} leave typing alone in ${target||'All items'} at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=target==='custom'?await customCollection(context,'late-typing',[{id:'finish',label:'Finish',input:'text',max_length:40}]):null;
 const settings={...await(await context.request.get(base+'/api/v1/collection-settings')).json(),status:'configured',default_type:'game'},types=await(await context.request.get(base+'/api/v1/collection-settings/types')).json();
 let phase=late==='settings after a failure'?'failed':'held',release,openFields;const gate=new Promise(r=>{release=r;}),fields=new Promise(r=>{openFields=r;});t.after(()=>{release();openFields();});
 await page.route('**/api/v1/collection-settings',async r=>{if(phase==='failed')return r.fulfill({status:503,json:{detail:'Synthetic settings failure'}});if(late!=='types')await gate;return r.fulfill({json:settings});});
 await page.route('**/api/v1/collection-settings/types',async r=>{if(late==='types')await gate;return r.fulfill({json:types});});
 if(collection)await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{await fields;return r.continue();});
 await page.reload();
 // The rail lists every type once settings fail or take too long; Add an item itself never waits.
 if(target)await chooseCollection(page,collection?'custom:'+collection.id:target);
 await button(page,'Add an item').click();const title=page.locator('#find-title');await title.waitFor();
 if(phase==='failed'){await button(page,'Reload settings').waitFor();phase='held';await button(page,'Reload settings').click();}
 await title.focus();await page.keyboard.type('Typing ed');await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');
 await title.evaluate(e=>{window.sameField=e;window.lost=0;e.addEventListener('blur',()=>{window.lost++;});});
 const answered=page.waitForResponse(r=>r.ok()&&new URL(r.url()).pathname===`/api/v1/collection-settings${late==='types'?'/types':''}`);
 const word='while the answer arriv';for(const [at,letter] of [...word].entries()){if(at===6)release();if(at===14)openFields();await page.keyboard.type(letter);await page.waitForTimeout(25);}
 await answered;const label=collection?'Figure name':target?types[target].title.label:'Title';
 await intakeOf(page).locator(`label[for="find-title"]:text-is("${label}")`).waitFor();await settled(page);await settled(page);await page.keyboard.type('!');
 assert.equal(await title.inputValue(),'Typing '+word+'!ed');
 assert.deepEqual(await title.evaluate(e=>[e===window.sameField,e===document.activeElement,window.lost,e.selectionStart]),[true,true,0,('Typing '+word+'!').length]);
 // Late settings never choose a collection for a title already being typed.
 if(!target)assert.equal(await page.locator('#intake-destination').inputValue(),'');else assert.equal(await page.locator('#intake-destination').count(),0);
 await shot(page,`late-${late.replaceAll(' ','-')}-${target||'all'}-${width}`);
});
for(const width of widths)for(const choice of ['record','game'])test(`RAT-29: a late default of ${choice} is chosen without moving the cursor out of an empty Title at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());
 await page.route('**/api/v1/collection-settings',async r=>{await gate;return r.fulfill({json:{...settings,status:'configured',default_type:choice}});});
 await page.reload();await button(page,'Add an item').click();const title=page.locator('#find-title');await title.focus();release();await page.waitForFunction(value=>document.querySelector('#intake-destination').value===value,choice);await settled(page);
 await page.keyboard.type('Typed after');assert.equal(await title.inputValue(),'Typed after');assert.equal(await title.evaluate(e=>e===document.activeElement),true);
});
for(const width of widths)test(`RAT-29: a field that late settings hide stays while it is being used at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());
 await page.route('**/api/v1/collection-settings',async r=>{await gate;return r.fulfill({json:{...settings,comic_fields:['notes']}});});
 await page.reload();await button(page,'Add an item').click();await page.locator('#intake-destination').selectOption('comic');const issue=page.locator('#find-issue_number');await issue.focus();
 release();await page.locator('#find-publisher').waitFor({state:'detached'});await settled(page);assert.equal(await issue.evaluate(e=>e===document.activeElement),true);
 await page.keyboard.type('1');await page.keyboard.press('Backspace');await page.keyboard.type('300');assert.equal(await issue.inputValue(),'300');
});
for(const width of widths)test(`RAT-29: a custom collection can be typed in while its fields load, but not saved, at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),collection=await customCollection(context,'late-typing',[{id:'finish',label:'Finish',input:'text',max_length:40}]),sent=posts(page);await page.reload();
 let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route(`**/api/v1/custom-collections/${collection.id}`,async r=>{await gate;return r.continue();});
 await add(page,'');await page.locator('#intake-destination').focus();await page.locator('#intake-destination').selectOption('custom:'+collection.id);
 assert.equal(await page.locator('#intake-destination').evaluate(e=>e===document.activeElement&&!e.disabled),true);
 await page.getByText('Loading collection fields…',{exact:true}).waitFor();await page.locator('#find-title').focus();await page.keyboard.type('Early');await page.keyboard.press('Enter');
 assert.equal(await button(page,'Save item').isDisabled(),true);assert.equal(sent.some(path=>path.endsWith('/copies')),false);
 release();await page.getByLabel('Figure name',{exact:true}).waitFor();await page.keyboard.type(' figure');assert.equal(await page.locator('#find-title').inputValue(),'Early figure');assert.equal(await button(page,'Save item').isEnabled(),true);
});
for(const width of widths)test(`RAT-29: opening Add an item still starts at its heading, also when settings are late, at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();const onHeading=()=>page.waitForFunction(()=>document.activeElement?.id==='add-find');
 await add(page,'comic');await onHeading();let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());await page.route('**/api/v1/collection-settings',async r=>{await gate;return r.fulfill({json:settings});});
 await page.goto(base);await button(page,'Add an item').click();await page.locator('#find-title').waitFor();release();await onHeading();
});
for(const width of widths)test(`RAT-29: late settings do not move keyboard focus off the Collection choice at ${width}px`,async t=>{
 const {page,context}=await setup(t,width),settings=await(await context.request.get(base+'/api/v1/collection-settings')).json();let release;const gate=new Promise(r=>{release=r;});t.after(()=>release());
 await page.route('**/api/v1/collection-settings',async r=>{await gate;return r.fulfill({json:settings});});await page.reload();await button(page,'Add an item').click();const picker=page.locator('#intake-destination');await page.waitForFunction(()=>!document.querySelector('#intake-destination').disabled);
 await picker.focus();const answered=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/collection-settings');release();await answered;await settled(page);await settled(page);await page.keyboard.press('Tab');assert.equal(await page.locator('#find-title').evaluate(e=>e===document.activeElement),true);
});
