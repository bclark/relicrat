import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../lib/navigation.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {parseRoute,parseHref,routeHref,routeKey,loginHref,groupCode,createNavigation,forgetWords}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('every screen has an address that reads back as the same screen and settings',()=>{
 for(const [route,href] of [
  [{screen:'home'},'/'],
  [{screen:'location',id:a},'/?location='+a],
  [{screen:'location',id:a,page:2,places:1,sort:'title'},`/?location=${a}&sort=title&page=3&places=2`],
  [{screen:'item',id:a},'/?item='+a],
  [{screen:'items'},'/?screen=items'],
  [{screen:'items',collection:'custom:'+a,covers:true},`/?screen=items&collection=custom:${a}&view=covers`],
  [{screen:'items',collection:'comic',mode:'groups',groupPage:1,group:'abc123',groupItems:2},'/?screen=items&collection=comic&show=groups&groups=2&group=abc123&groupitems=3'],
  [{screen:'items',mode:'place',group:'abc123',sort:'title'},'/?screen=items&sort=title&show=place&group=abc123'],
  [{screen:'items',collection:'record',batch:b,storage:'unassigned',searching:true},`/?screen=items&collection=record&import=${b}&storage=unassigned&searched=1`],
  [{screen:'check',id:a},`/?screen=check&location=${a}`],[{screen:'move',id:a,mode:'copies'},`/?screen=move&location=${a}&show=copies`],
  [{screen:'locations',places:3},'/?screen=locations&places=4'],[{screen:'unassigned'},'/?screen=unassigned'],
  [{screen:'add',collection:'game',id:b},`/?screen=add&location=${b}&collection=game`],
  [{screen:'import'},'/?screen=import'],[{screen:'appearance'},'/?screen=appearance'],
  [{screen:'manage'},'/?screen=manage'],[{screen:'manage',part:'custom:'+b},`/?screen=manage&part=custom:${b}`],
 ]){assert.equal(routeHref(route),href);assert.deepEqual(parseHref(href),{route});}
});
test('an address that cannot name a screen is refused, and an unreadable setting falls back',()=>{
 for(const query of ['item=nope','item=','location='+a+'x','screen=location','screen=item','screen=check','screen=secret','screen=items&collection=shoes','screen=items&collection=custom:1','screen=items&import=1',
  'screen=items&storage=here','screen=manage&part=users',`item=${a}&item=${b}`,'screen=items&screen=add','item=//example.com','screen=https://example.com'])
  assert.equal(parseHref('/?'+query).bad,true,query);
 assert.deepEqual(parseHref('/?screen=items&page=-2&sort=price&view=x&show=y&group=../x&searched=yes'),{route:{screen:'items'}});
 assert.deepEqual(parseHref('/?screen=items&page=1'),{route:{screen:'items'}});
 assert.deepEqual(parseHref('/?from=elsewhere'),{route:{screen:'home'}});
});
test('sign-in only ever returns to a rebuilt address on this site',()=>{
 for(const query of ['item='+a+'&next=https://example.com','screen=items&collection=comic&return=//example.com','next=//example.com','item=//example.com']){
  const {route}=parseHref('/?'+query),href=loginHref(route);assert.match(href,/^\/login(\?|$)/);assert.doesNotMatch(href,/example/);
  assert.match(routeHref(parseRoute(Object.fromEntries(new URLSearchParams(href.split('?')[1]))).route),/^\/(\?|$)/);
 }
 assert.equal(loginHref({screen:'location',id:a}),'/login?location='+a);assert.equal(loginHref({screen:'home'}),'/login');
});
test('settings do not make another screen, and a group code does not show its name',()=>{
 assert.equal(routeKey({screen:'items',sort:'title',page:3}),routeKey({screen:'items',covers:true}));
 assert.notEqual(routeKey({screen:'items'}),routeKey({screen:'items',searching:true}));
 assert.notEqual(routeKey({screen:'items'}),routeKey({screen:'home'}));assert.equal(routeKey({screen:'items'},true),routeKey({screen:'home'},true));
 const code=groupCode('The Amazing Spider-Man');assert.match(code,/^[0-9a-z]{1,12}$/);assert.equal(code,groupCode('The Amazing Spider-Man'));assert.notEqual(code,groupCode('The Amazing Spider-Man '));assert.equal(groupCode(null),'0');
 assert.equal(new Set(Array.from({length:20000},(_,i)=>groupCode('Series '+i))).size,20000);
});

// A window whose history moves a little later, as in a browser.
function browser(href='/',{delay=3}={}){
 const listeners=new Map(),entries=[{state:null,href}];let at=0;
 class FakeHistory{pushState(state,_,url){entries.splice(at+1);entries.push({state:structuredClone(state),href:url});at++;}replaceState(state,_,url){entries[at]={state:structuredClone(state),href:url};}}
 const history=new FakeHistory();
 Object.defineProperty(history,'state',{get:()=>entries[at].state});
 const stored=new Map(),sessionStorage={getItem:key=>stored.get(key)??null,setItem:(key,value)=>void stored.set(key,value),removeItem:key=>void stored.delete(key)};
 const win={History:FakeHistory,history,sessionStorage,scrollY:0,document:{body:{}},asked:[],left:[],answer:true,
  get location(){const [pathname,search]=entries[at].href.split('?');return {pathname,search:search?'?'+search:'',assign:href=>win.left.push(href)};},
  addEventListener(type,run){listeners.set(type,[...(listeners.get(type)||[]),run]);},removeEventListener(type,run){listeners.set(type,(listeners.get(type)||[]).filter(l=>l!==run));},
  confirm(text){win.asked.push(text);return win.answer;},scrollTo({top}){win.scrollY=top;},requestAnimationFrame:run=>setTimeout(run,0),cancelAnimationFrame:clearTimeout,ResizeObserver:class{observe(){}disconnect(){}}};
 const fire=(type,event={})=>{for(const run of listeners.get(type)||[])run({stopImmediatePropagation(){},...event});};
 history.go=n=>{setTimeout(()=>{const to=at+n;if(to<0||to>=entries.length)return;at=to;fire('popstate',{state:entries[at].state});},delay);};
 return {win,fire,entries,hrefs:()=>entries.map(e=>e.href),at:()=>at,act:()=>fire('click')};
}
// The smallest app: one screen, drawn a moment after it changes.
function app(page,hooks={}){
 const nav=createNavigation(),shown=[];let route;
 const draw=(next,extra={})=>{route=next;return Promise.resolve().then(()=>nav.set({route:next,extra},false));};
 const place=nav.start(page.win,{show:p=>{shown.push(p);void draw(p.route,p.extra);},...hooks});route=place.route;nav.set({route,extra:place.extra},false);
 const layer=(name,extra={})=>{const it={name,open:false,shown:()=>true,close(){it.open=false;nav.schedule();},leave:()=>null,loses:()=>false,...extra};nav.layer(it);return {it,open(){nav.opened(it);it.open=true;nav.schedule();},close(){it.close();}};};
 return {nav,shown,layer,go:async(next,extra)=>{page.act();await draw(next,extra);await wait(0);},draw,route:()=>route,back:async(n=1)=>{for(let i=0;i<n;i++)page.win.history.go(-1);await wait(250);}};
}
const items={screen:'items',collection:'comic'},item={screen:'item',id:a};

test('a new screen adds an entry, a setting changes it, and Back and Forward restore both with search and scroll',async()=>{
 const page=browser(),it=app(page);await wait(0);
 await it.go(items);await it.go({...items,sort:'title',page:2},{search:'private words'});assert.deepEqual(page.hrefs(),['/','/?screen=items&collection=comic&sort=title&page=3']);
 page.win.scrollY=640;await it.go(item);assert.equal(page.entries.length,3);assert.ok(!page.hrefs().join().includes('private'));
 await it.back();assert.deepEqual(it.shown.at(-1),{route:{...items,sort:'title',page:2},extra:{search:'private words'},scroll:640});assert.equal(page.win.scrollY,640);
 page.win.history.go(1);await wait(20);assert.deepEqual(it.route(),item);assert.equal(page.entries.length,3);assert.equal(page.at(),2);
});
test('an on-screen Back returns to the earlier entry instead of adding one, also after a reload',async()=>{
 for(const reload of [false,true]){
  const page=browser();let it=app(page);await it.go(items);await it.go(item);
  if(reload){it.nav.stop();it=app(page);await wait(0);assert.deepEqual(it.route(),item);}
  it.nav.up(undefined,()=>assert.fail('there is an earlier entry'));await wait(30);assert.deepEqual(it.route(),items);assert.equal(page.at(),1);
  await it.back();assert.deepEqual(it.route(),{screen:'home'});assert.equal(page.at(),0);
 }
 // Opened directly there is nothing earlier, so the entry becomes the parent screen.
 const page=browser('/?item='+a),it=app(page);it.nav.up(undefined,()=>void it.draw(items));await wait(20);assert.deepEqual(page.hrefs(),['/?screen=items&collection=comic']);
});
test('a finished screen gives its entry to the next one',async()=>{
 const page=browser(),it=app(page);await it.go(items);await it.go({screen:'add',collection:'comic'});
 it.nav.replaceNext();await it.go(item);assert.deepEqual(page.hrefs(),['/','/?screen=items&collection=comic','/?item='+a]);
 await it.go({screen:'import'});assert.equal(page.entries.length,4);
});
test('Back closes what is open first, and a menu gives its entry to the screen it opens',async()=>{
 const page=browser(),it=app(page),menu=it.layer('menu');await it.go(items);
 menu.open();await wait(40);assert.equal(page.entries.length,3);await it.back();assert.equal(menu.it.open,false);assert.deepEqual(it.route(),items);assert.equal(page.at(),1);
 page.win.history.go(1);await wait(60);assert.equal(page.at(),1);assert.deepEqual(page.win.asked,[]);
 menu.open();await wait(40);menu.close();await wait(60);assert.equal(page.at(),1);
 menu.open();await wait(40);menu.it.open=false;await it.go({screen:'appearance'});assert.deepEqual([page.at(),page.hrefs()],[2,['/','/?screen=items&collection=comic','/?screen=appearance']]);
 await it.back();assert.deepEqual(it.route(),items);
});
test('a step taken while the browser is still moving is not lost or doubled',async()=>{
 const page=browser('/',{delay:25}),it=app(page),menu=it.layer('menu');await wait(0);menu.open();await wait(5);
 menu.close();await wait(1);await it.go(items);await wait(60);assert.deepEqual([page.at(),page.hrefs()],[1,['/','/?screen=items&collection=comic']]);
});
test('a link pressed while a menu is still stepping back opens after it, not instead of it',async()=>{
 const page=browser('/',{delay:25}),it=app(page),menu=it.layer('menu');await wait(0);menu.open();await wait(40);
 let stopped=0;const press=extra=>page.fire('click',{button:0,target:{closest:()=>({href:'/label',target:''})},preventDefault(){stopped++;},...extra});
 press();assert.deepEqual([stopped,page.win.left],[0,[]],'an ordinary press is left to the browser');
 menu.close();await wait(1);press({ctrlKey:true});assert.equal(stopped,0);press();assert.deepEqual([stopped,page.win.left],[1,[]]);
 await wait(80);assert.deepEqual([page.at(),page.win.left],[0,['/label']]);
});
test('unsaved work asks once; Stay keeps the screen and address, and one answer covers the way out',async()=>{
 const page=browser(),it=app(page);let draft=true;it.nav.check({shown:()=>it.route().screen==='item',leave:()=>draft?{ask:'Leave?'}:null});
 const edit=it.layer('edit',{leave:()=>draft?{ask:'Leave?'}:null});await it.go(items);await it.go(item);edit.open();await wait(40);assert.equal(page.at(),3);
 page.win.answer=false;await it.back();assert.deepEqual([page.win.asked.length,edit.it.open,page.at()],[1,true,3]);assert.equal(page.win.location.search,'?item='+a);
 page.act();page.win.answer=true;await it.back();assert.deepEqual([page.win.asked.length,edit.it.open,it.route()],[2,false,item]);
 await it.back();assert.deepEqual([page.win.asked.length,it.route()],[2,items]);
 draft=false;await it.back();assert.equal(page.win.asked.length,2);
});
test('a held save stays put however often Back is pressed, and Forward entries survive',async()=>{
 const page=browser(),it=app(page);let explained=0,held=true;it.nav.check({shown:()=>it.route().screen==='item',leave:()=>held?{hold:()=>explained++}:null});
 await it.go(items);await it.go({...items,searching:true},{search:'x'});await it.go(item);await it.go({screen:'import'});await it.back();explained=0;
 for(const presses of [1,2,3]){await it.back(presses);await wait(100);assert.deepEqual([it.route(),page.at(),page.entries.length],[item,3,5]);assert.equal(page.win.location.search,'?item='+a);}
 assert.equal(explained,3);assert.deepEqual(page.win.asked,[]);
 // Two moves at once make Chrome drop a running save, so the correction waits for the presses to end.
 const go=page.win.history.go,moves=[];page.win.history.go=n=>{moves.push(n);go(n);};go(-1);await wait(20);assert.deepEqual(moves,[]);go(-1);await wait(200);assert.deepEqual([moves,page.at()],[[2],3]);page.win.history.go=go;
 held=false;await it.back();assert.equal(page.at(),2);
});
test('a panel left open under another screen is there again on Back',async()=>{
 const page=browser(),it=app(page),filters=it.layer('filters');let covered=false;filters.it.shown=()=>!covered;
 await it.go(items);filters.open();await wait(40);covered=true;await it.go(item);assert.equal(page.entries.length,4);
 covered=false;await it.back();assert.deepEqual([filters.it.open,page.at(),it.route()],[true,2,items]);
 await it.back();assert.deepEqual([filters.it.open,page.at()],[false,1]);
});

test('Stay and then Back again asks each time and keeps the entry',async()=>{
 const page=browser(),it=app(page);it.nav.check({shown:()=>it.route().screen==='item',leave:()=>({ask:'Not saved.'})});
 await it.go(items);await it.go(item);page.win.answer=false;
 for(let i=1;i<=5;i++){await it.back();assert.deepEqual([page.at(),page.win.asked.length,it.route()],[2,i,item]);}
 assert.equal(page.win.asked[0],'Not saved. Leave this screen?');
});
test('an on-screen Back leaves the visible save and draft as they are, and still guards a covered one',async()=>{
 const page=browser(),it=app(page);let held=0,over=0,leave={hold:()=>held++};
 it.nav.check({shown:()=>it.route().screen==='item',leave:()=>leave,replaced:({route})=>route.screen==='items'&&it.route().screen==='appearance'});
 await it.go(items);await it.go(item);it.nav.up(undefined,()=>assert.fail('there is an earlier entry'));await wait(100);assert.deepEqual([page.at(),it.route(),held],[1,items,0]);
 leave={ask:'Not saved.'};page.act();page.win.history.go(1);await wait(250);it.nav.up(undefined,()=>assert.fail('there is an earlier entry'));await wait(100);assert.deepEqual([it.route(),page.win.asked],[items,[]]);
 // Covered by another screen, and replaced by the step.
 leave={hold:()=>held++};page.win.history.go(1);await wait(250);await it.go({screen:'appearance'});
 it.nav.up(route=>route.screen==='items',()=>assert.fail('there is an earlier entry'));await wait(100);assert.deepEqual([it.route().screen,held],['appearance',1]);
 const direct=browser('/?item='+a),only=app(direct);only.nav.check({shown:()=>true,leave:()=>({hold:()=>held++})});
 only.nav.up(undefined,()=>over++);await wait(20);assert.deepEqual([held,over],[1,1]);
});
test('a destination in the bars keeps drafts, asks only about one it would replace, and waits for any save on show',async()=>{
 const page=browser(),it=app(page),home={route:{screen:'home'},extra:{}},records={route:{screen:'items',collection:'record'},extra:{}};let held=0,shown=0,leave={ask:'The form on this list is lost.'};
 await it.go(items);it.nav.check({shown:()=>it.route().screen==='items',leave:()=>leave,replaced:({route})=>route.screen==='items'});
 it.nav.go(home,()=>shown++);assert.deepEqual([shown,page.win.asked],[1,[]]);
 page.win.answer=false;it.nav.go(records,()=>shown++);assert.deepEqual([shown,page.win.asked],[1,['The form on this list is lost. Leave this screen?']]);
 page.act();page.win.answer=true;it.nav.go(records,()=>shown++);assert.deepEqual([shown,page.win.asked.length],[2,2]);
 // A running or unclear save on show holds every destination, also one that replaces nothing. One left behind does not.
 leave={hold:()=>held++};page.act();it.nav.go(home,()=>shown++);assert.deepEqual([shown,held],[2,1]);
 await it.go({screen:'appearance'});it.nav.go(home,()=>shown++);assert.deepEqual([shown,held],[3,1]);
 it.nav.go(records,()=>shown++);assert.deepEqual([shown,held],[3,2]);
});
test('a destination in the bars shows nothing once the session has ended, except a kept draft',async()=>{
 const page=browser();let ended=true,rescued=0,shown=0;const it=app(page,{ended:()=>ended,rescue:()=>rescued++}),next={route:{screen:'home'},extra:{}};
 it.nav.go(next,()=>shown++);assert.deepEqual([shown,rescued],[0,0]);it.nav.go(next,()=>shown++,true);assert.deepEqual([shown,rescued],[0,1]);
 ended=false;it.nav.go(next,()=>shown++);assert.deepEqual([shown,rescued],[1,1]);
});
test('no other screen is shown once the session has ended',async()=>{
 const page=browser();let ended=false,rescued=0;const it=app(page,{ended:()=>ended,rescue:()=>rescued++});await it.go(items);await it.go(item);ended=true;
 await it.back();assert.deepEqual([page.at(),it.route()],[2,item]);it.nav.up(undefined,()=>assert.fail('there is an earlier entry'));await wait(100);assert.deepEqual([page.at(),it.route()],[2,item]);
 let opened=0;assert.equal(it.nav.open(()=>opened++),false);assert.deepEqual([opened,rescued],[0,0]);
 // Returning to a kept draft shows that draft, never what the control would have opened.
 assert.equal(it.nav.open(()=>opened++,true),false);assert.deepEqual([opened,rescued],[0,1]);
 ended=false;assert.equal(it.nav.open(()=>opened++),true);assert.equal(it.nav.open(()=>opened++,true),true);assert.deepEqual([opened,rescued],[2,1]);await it.back();assert.deepEqual(it.route(),items);
});
test('every hold comes before a question, and one question names each draft the step would lose',async()=>{
 const page=browser(),it=app(page),other={screen:'item',id:b};let held=0,saving=true;
 await it.go(item);await it.go(items);await it.go(other);await it.go({screen:'appearance'});
 // The item behind this panel has a draft that opening another item replaces.
 it.nav.check({shown:()=>it.route().id===b,leave:()=>({ask:'Item b is lost.'}),replaced:({route})=>route.screen==='item'&&route.id!==b});
 it.nav.check({shown:()=>it.route().screen==='appearance',leave:()=>saving?{hold:()=>held++}:{ask:'The theme is kept.'}});
 page.win.history.go(-3);await wait(250);assert.deepEqual([it.route().screen,held,page.win.asked,page.at()],['appearance',1,[],4]);
 saving=false;page.win.answer=false;page.act();page.win.history.go(-3);await wait(250);
 assert.deepEqual([it.route().screen,page.at(),page.win.asked],['appearance',4,['Item b is lost.\n\nThe theme is kept.\n\nLeave this screen?']]);
 // A step that loses nothing there asks about the visible screen only, and its answer does not cover the other draft.
 page.win.answer=true;await it.back();assert.equal(page.win.asked[1],'The theme is kept. Leave this screen?');assert.deepEqual(it.route(),other);
 page.win.history.go(-2);await wait(250);assert.equal(page.win.asked[2],'Item b is lost. Leave this screen?');assert.deepEqual(it.route(),item);
});
test('search words stay out of every entry and end with the visit',async()=>{
 const page=browser();let it=app(page);await it.go({...items,searching:true},{search:'PRIVATE',storageLabel:'Hidden shelf'});await it.go(item);
 assert.doesNotMatch(JSON.stringify(page.entries),/PRIVATE|Hidden/);
 // A reload is the same visit.
 it.nav.stop();it=app(page);await it.back();assert.deepEqual(it.shown.at(-1).extra,{search:'PRIVATE',storageLabel:'Hidden shelf'});
 page.win.history.go(1);await wait(250);
 // Signed out: this page keeps nothing more, and the next visit cannot read the old entries.
 forgetWords(page.win);await it.go({...items,searching:true},{search:'LATER'});assert.equal(page.win.sessionStorage.getItem('relicrat.words'),null);assert.doesNotMatch(JSON.stringify(page.entries),/LATER/);
 it.nav.stop();const next=app(page);await next.go({...items,searching:true},{search:'NEW VISIT'});await next.go(item);
 for(let i=0;i<4;i++)await next.back();assert.ok(next.shown.length>2);assert.doesNotMatch(JSON.stringify(next.shown),/PRIVATE|Hidden|LATER/);
});
test('repeated Back during a save stays while there are earlier entries for every press',async()=>{
 for(const presses of [3,5])for(const gap of [0,10,70]){
  const page=browser(),it=app(page);let held=0;it.nav.check({shown:()=>it.route().screen==='add',leave:()=>({hold:()=>held++})});
  for(const screen of ['locations','unassigned','import','manage','appearance','add'])await it.go({screen});
  for(let i=0;i<presses;i++){page.win.history.go(-1);await wait(gap);}
  await wait(250);assert.deepEqual([page.at(),it.route().screen,page.entries.length],[6,'add',7],`${presses} presses ${gap} ms apart`);assert.ok(held>0);
 }
});
test('a message above the screens takes one entry, is left alone by a new screen, and Back removes only it',async()=>{
 const page=browser(),it=app(page),message=it.layer('message',{above:true}),menu=it.layer('menu');let held=0;await it.go(items);
 // Over a held save with its own layer.
 const sheet=it.layer('sheet',{leave:()=>({hold:()=>held++})});sheet.open();await wait(20);assert.equal(page.at(),2);
 message.open();await wait(20);assert.equal(page.at(),3);await it.back();assert.deepEqual([page.at(),message.it.open,sheet.it.open,held],[2,false,true,0]);
 await it.back();assert.deepEqual([page.at(),sheet.it.open,held],[2,true,1]);sheet.close();await wait(20);assert.equal(page.at(),1);
 // It takes the entry of the menu it replaces.
 menu.open();await wait(20);menu.it.open=false;message.open();await wait(20);assert.equal(page.at(),2);assert.deepEqual(page.entries[2].state.relicrat.layers,['message']);
 // The screen beneath changes. An ordinary layer would be closed with it.
 await it.go(item);await wait(50);assert.equal(message.it.open,true);assert.deepEqual([page.hrefs(),page.at()],[['/','/?screen=items&collection=comic','/?item='+a,'/?item='+a],3]);
 await it.back();assert.deepEqual([message.it.open,it.route(),page.at()],[false,item,2]);await it.back();assert.deepEqual(it.route(),items);
 // It opens in the same moment as Back shows another screen.
 page.win.history.go(-1);await wait(3);message.open();await wait(400);assert.equal(message.it.open,true);assert.equal(it.route().screen,'home');message.close();await wait(50);assert.deepEqual([it.route().screen,page.at()],['home',0]);
});
test('nothing moves in history while another page loads in place of this one',async()=>{
 const page=browser();let leaving=false;const it=app(page,{leaving:()=>leaving}),menu=it.layer('menu');await it.go(items);menu.open();await wait(20);const at=page.at();
 leaving=true;let moves=0;const go=page.win.history.go;page.win.history.go=n=>{moves++;go(n);};
 menu.close();await wait(1200);it.nav.up(undefined,()=>{});await wait(1200);assert.deepEqual([moves,page.at()],[0,at]);
 // Leaving was refused, so the closed menu's entry goes as usual.
 leaving=false;it.nav.schedule();await wait(50);assert.deepEqual([moves,page.at()],[1,at-1]);
});
