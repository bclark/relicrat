import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {chooseCollection,chooseLocation,openAddPhoto,openDisclosure,openMore,openMove} from './journey-test-helpers.mjs';
import {base,setup} from './item-intake-helpers.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC','base64');
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const unique=name=>`${name} ${randomUUID().slice(0,8)}`;
async function post(context,path,data){const r=await context.request.post(base+'/api/v1/'+path,{headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();}
async function get(context,path){const r=await context.request.get(base+'/api/v1/'+path);assert.ok(r.ok(),await r.text());return r.json();}
async function addPhoto(context,copy){const r=await context.request.post(`${base}/api/v1/inventory/${copy.id}/photos`,{headers:{Origin:base},multipart:{file:{name:'synthetic.png',mimeType:'image/png',buffer:png}}});assert.ok(r.ok(),await r.text());}
const comic=(context,title,more={})=>post(context,'inventory',{title,collection_type:'comic',comic_details:{issue_number:'7',publisher:'Synthetic Press'},description:'Synthetic note',...more});
async function place(context,copy){
 const room=await post(context,'storage-locations',{name:unique('Synthetic study'),parent_id:null}),box=await post(context,'storage-locations',{name:'Short box by the tall window',parent_id:room.id});
 await post(context,`inventory/${copy.id}/location`,{storage_location_id:box.id,expected_storage_revision:0});
 return {room,box,path:`${room.name} / ${box.name}`};
}
async function find(page,title){
 await chooseCollection(page,'comic');
 if(!await page.getByLabel('Browse view',{exact:true}).isVisible())await page.getByRole('button',{name:/^Filters/}).click();
 await page.getByLabel('Browse view',{exact:true}).selectOption('copies');await page.locator('#query').fill(title);await button(page,'Search').click();
}
async function open(page,copy){await find(page,copy.title);await page.locator('#copy-row-'+copy.id).click();await page.waitForFunction(()=>document.activeElement?.id==='record-title'&&document.querySelector('#copy-move'));}
async function shot(page,name){const dir=process.env.RELICRAT_TEST_ARTIFACTS;if(!dir)return;await mkdir(dir,{recursive:true});await page.screenshot({path:`${dir}/${name}.png`,fullPage:true});}
const fits=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);

for(const [width,height] of [[412,915],[800,900],[1440,900]])for(const pictured of [true,false])
 test(`photo, name, place and Move lead the page at ${width}px ${pictured?'with':'without'} a photo`,async t=>{
  const {page,context}=await setup(t,width);await page.setViewportSize({width,height});
  const copy=await comic(context,unique('Leading page'));let where='Unassigned';
  if(pictured){await addPhoto(context,copy);where=(await place(context,copy)).path;}
  await open(page,copy);const record=page.locator('.copy-record');
  await page.getByText('Current location: '+where,{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>scrollY),0);
  for(const selector of ['.item-photos','#record-title','.saved-location','#copy-move']){
   const box=await page.locator(selector).boundingBox();assert.ok(box.y>=0&&box.y+box.height<=height,`${selector} is on the first screen: ${JSON.stringify(box)}`);
  }
  assert.equal(await page.locator('#copy-move').innerText(),pictured?'Move':'Choose a place');
  if(!pictured){
   assert.ok((await page.locator('.item-photos').boundingBox()).height<100,'no large empty box');
   await page.locator('.item-photos').getByText('No photos yet.',{exact:true}).waitFor();await page.getByText('This copy has no place yet.',{exact:true}).waitFor();
  }
  // Source order, which screen readers and Tab follow, is also the order on screen in one column.
  const parts=['.item-photos','#record-title','.saved-location','#copy-move','#copy-edit','#copy-add-photo','.copy-summary','#copy-notes-title','.item-more > summary'];
  const order=await record.evaluate((node,parts)=>{const found=parts.map(part=>node.querySelector(part));return {source:found.every((element,index)=>!index||!!(found[index-1].compareDocumentPosition(element)&Node.DOCUMENT_POSITION_FOLLOWING)),tops:found.map(element=>element.getBoundingClientRect().top)};},parts);
  assert.equal(order.source,true);
  if(width<1100)assert.deepEqual(order.tops,[...order.tops].sort((a,b)=>a-b));
  const stops=[];for(let i=0;i<(pictured?6:5);i++){await page.keyboard.press('Tab');stops.push(await page.evaluate(()=>document.activeElement.textContent.trim()));}
  // The heading holds focus at first, so the photo is one step back from it.
  assert.deepEqual(stops.slice(0,5),[pictured?'Move':'Choose a place','Edit details','Add photo','Edit notes','More']);
  assert.deepEqual(await page.locator('.copy-record .primary').filter({visible:true}).allInnerTexts(),[pictured?'Move':'Choose a place'],'only the place button is loud');
  if(width<760){
   const boxes=await record.locator('button,summary').filter({visible:true}).evaluateAll(nodes=>nodes.map(node=>{const {top,bottom,left,right}=node.getBoundingClientRect();return {name:node.textContent,top,bottom,left,right};}));
   for(const box of boxes)assert.ok(box.bottom-box.top>=48,`${box.name} is ${box.bottom-box.top}px high`);
   for(const [i,a] of boxes.entries())for(const b of boxes.slice(i+1))assert.ok(Math.max(b.top-a.bottom,a.top-b.bottom,b.left-a.right,a.left-b.right)>=8,`${a.name} and ${b.name} are too close`);
  }
  await fits(page);await page.addStyleTag({content:'html{font-size:150%}'});await fits(page);
 });

// The longest realistic case: a name of four lines on a phone, four levels deep, with a photo.
for(const [width,height] of [[412,915],[800,900]])test(`a photo makes room for a long name and place at ${width}px`,async t=>{
 const {page,context}=await setup(t,width);await page.setViewportSize({width,height});
 const long=await comic(context,unique('The Lantern Brigade Special Collector Edition With An Extra Long Name')),short=await comic(context,unique('Brief'));
 const path=[];let parent=null;
 for(const name of [unique('North hallway closet behind the winter coats'),'Third shelf from the floor beside the labeled archive cartons','Long white comic box with handwritten nested labels','Inner sleeve folder for oversized annuals and variants']){parent=await post(context,'storage-locations',{name,parent_id:parent?.id||null});path.push(name);}
 await post(context,`inventory/${long.id}/location`,{storage_location_id:parent.id,expected_storage_revision:0});await place(context,short);
 for(const copy of [long,short])await addPhoto(context,copy);
 await open(page,long);await page.getByText('Current location: '+path.join(' / '),{exact:true}).waitFor();
 const photo=page.locator('.item-photo-strip img').first(),bottom=async()=>{const box=await page.locator('#copy-move').boundingBox();return box.y+box.height;};
 // The full place arrives after its parents are read; the photo follows it.
 await page.waitForFunction(()=>document.querySelector('.item-photo-strip img').offsetHeight<240);
 assert.equal(await page.evaluate(()=>scrollY),0);assert.ok(await bottom()<=height-12,`Move ends at ${await bottom()}`);
 assert.ok((await page.locator('.item-photos').boundingBox()).y>=0);assert.ok((await photo.boundingBox()).height>=120);
 // Whole lines, no clamp or ellipsis, and nothing overlaps.
 const text=await page.evaluate(()=>['#record-title','.saved-location','.saved-location strong'].map(selector=>{const node=document.querySelector(selector),style=getComputedStyle(node),{top,bottom}=node.getBoundingClientRect();return {selector,top,bottom,shown:style.overflow==='visible'&&style.webkitLineClamp==='none'&&style.whiteSpace==='normal'&&node.scrollWidth<=node.clientWidth+1};}));
 for(const part of text)assert.equal(part.shown,true,part.selector+' is not cut off');
 assert.ok(text[0].top>=0&&text[0].bottom<=text[1].top&&text[1].bottom<=(await page.locator('#copy-move').boundingBox()).y);
 await fits(page);await shot(page,`long-${width}`);if(process.env.RELICRAT_TEST_ARTIFACTS)await page.screenshot({path:`${process.env.RELICRAT_TEST_ARTIFACTS}/long-first-screen-${width}.png`});
 // Opening a panel does not resize the photo, and other items keep the full one.
 const before=(await photo.boundingBox()).height;await openMove(page);assert.equal((await photo.boundingBox()).height,before);
 await open(page,short);await page.getByText(/^Current location: .* \/ Short box by the tall window$/).waitFor();assert.equal((await photo.boundingBox()).height,240);assert.ok(await bottom()<=height-12);
});

test('an item opened from far down a long list starts at its photo',async t=>{
 const {page,context}=await setup(t,412);await page.setViewportSize({width:412,height:915});
 const title=unique('Long list');let last;for(let i=0;i<19;i++)last=await comic(context,title+' '+String(i).padStart(2,'0'));
 for(const copy of [last])await addPhoto(context,copy);
 await find(page,title);
 // The unfiltered list can already show this row. Scroll only once the search results have replaced it.
 await page.getByLabel('Active browse options',{exact:true}).getByText(title,{exact:true}).waitFor();await page.locator('.result-status').getByText(/^19 copies/).waitFor();
 assert.equal(await page.locator('.copy-row').filter({visible:true}).count(),19);
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));const before=await page.evaluate(()=>scrollY);assert.ok(before>300,`scrolled to ${before}`);
 await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>scrollY),before,'the settled list keeps its place');
 await page.locator('.copy-row').filter({visible:true}).last().evaluate(row=>row.scrollIntoView({block:'nearest'}));
 await page.locator('#copy-row-'+last.id).click();await page.waitForFunction(()=>document.activeElement?.id==='record-title'&&document.querySelector('#copy-move'));
 for(const selector of ['.item-photos','#record-title','#copy-move']){const box=await page.locator(selector).boundingBox();assert.ok(box.y>=0&&box.y+box.height<=915,`${selector} ${JSON.stringify(box)}`);}
});

for(const width of [412,1440]){
 test(`Move saves once, keeps history and can create a place at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),copy=await comic(context,unique('Moving'));const first=await place(context,copy),next=await post(context,'storage-locations',{name:unique('Next shelf'),parent_id:null});
  const moves=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/location'))moves.push(r.postDataJSON());});
  await open(page,copy);assert.equal(await page.locator('#copy-location').isVisible(),false);
  await button(page,'Move').click();await page.waitForFunction(()=>document.activeElement?.id==='copy-location');
  await page.getByText('Choosing a location saves it immediately.',{exact:true}).waitFor();assert.equal(moves.length,0,'opening the chooser saves nothing');
  await shot(page,`move-${width}`);
  await chooseLocation(page.locator('#copy-location'),next.id,'locations');await page.getByText(`Added to ${next.name}.`,{exact:true}).waitFor();
  await page.getByText('Current location: '+next.name,{exact:true}).waitFor();assert.equal(moves.length,1);
  const history=await get(context,`inventory/${copy.id}/locations`);assert.deepEqual(history.map(e=>[e.before_location_id,e.after_location_id]),[[null,first.box.id],[first.box.id,next.id]]);
  // An unfinished new place is named while the chooser is closed, and creating it moves nothing.
  const drafted=unique('Drafted box');await openDisclosure(page,'Create a storage location');await page.locator('#location-name').fill(drafted);
  await button(page,'Move').click();await page.getByText(`The new location “${drafted}” is not created yet.`,{exact:true}).waitFor();
  await button(page,'Move').click();assert.equal(await page.locator('#location-name').inputValue(),drafted);
  await button(page,'Create location').click();await page.getByText(`${drafted} created. Choose it under Location to move this copy there.`,{exact:true}).waitFor();assert.equal(moves.length,1);
 });

 test(`closing Add photo keeps the chosen photo and leaving asks once at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),copy=await comic(context,unique('Photo choice'));let uploads=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/photos'))uploads++;});
  const asked=[];page.on('dialog',d=>{asked.push(d.type());return d.dismiss();});
  await open(page,copy);assert.equal(await page.getByRole('form',{name:'Add photo',exact:true}).isVisible(),false);
  await button(page,'Add photo').click();await page.waitForFunction(()=>document.activeElement?.id==='photo');
  await page.locator('#photo').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await shot(page,`photo-${width}`);
  await button(page,'Add photo').click();assert.equal(await page.locator('#photo').isVisible(),false);
  await page.getByText('synthetic.png is chosen but not saved. Use Add photo to finish.',{exact:true}).waitFor();
  const title=page.locator('#record-title');await button(page,'Back').click();await find(page,'');
  await page.locator(`.copy-row:not(#copy-row-${copy.id})`).filter({visible:true}).first().click();assert.deepEqual(asked,['confirm']);
  await find(page,copy.title);await page.locator('#copy-row-'+copy.id).click();assert.match(await title.innerText(),/^Photo choice/);
  await openAddPhoto(page);assert.equal(await page.locator('#photo').evaluate(input=>input.files[0]?.name),'synthetic.png');assert.equal(uploads,0);
  await button(page,'Upload photo').click();await page.getByText('Photo saved. The copy and its existing history are unchanged.',{exact:true}).waitFor();
  await page.locator('.item-photos').getByRole('link',{name:/View photo 1/}).waitFor();assert.equal(uploads,1);
 });

 test(`More holds the quieter sections, loads on request and shows a problem while closed at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),copy=await comic(context,unique('Under more'));await place(context,copy);
  const reads=[];page.on('request',r=>{if(/detail-history|reconciliations|catalog\//.test(r.url()))reads.push(r.url());});
  let broken=true;await page.route(`**/api/v1/inventory/${copy.id}/detail-history**`,r=>broken?r.fulfill({status:503,json:{detail:'Synthetic history unavailable'}}):r.continue());
  await open(page,copy);const problem=page.getByText('Something under More could not be loaded or saved. Open More to see it.',{exact:true});
  const sections=['Copy edit history','Movement history · 1 recorded','Advanced: catalog matching','Record information'];
  for(const name of sections)assert.equal(await page.getByText(name,{exact:true}).isVisible(),false,name);
  await openMore(page);for(const name of sections)assert.equal(await page.getByText(name,{exact:true}).isVisible(),true,name);
  await page.waitForTimeout(200);assert.deepEqual(reads,[],'opening More reads nothing');await shot(page,`more-${width}`);
  await openDisclosure(page,'Copy edit history');await page.locator('.item-more').getByRole('alert').waitFor();assert.equal(await problem.isVisible(),false);
  await page.locator('.item-more > summary').click();assert.equal(await problem.isVisible(),true);
  await openMore(page);broken=false;await openDisclosure(page,'Advanced: catalog matching');await page.locator('#catalog-search').fill('Synthetic');
  await page.locator('.item-more > summary').click();await page.getByText('You have an unsaved catalog match under More.',{exact:true}).waitFor();
 });

 test(`an unclear move is explained beside the name without opening anything at ${width}px`,async t=>{
  const {page,context}=await setup(t,width),copy=await comic(context,unique('Unclear move')),next=await post(context,'storage-locations',{name:unique('Unclear shelf'),parent_id:null});
  await addPhoto(context,copy);let sent=0;await page.route(`**/api/v1/inventory/${copy.id}/location`,async r=>{sent++;await r.fetch();await r.abort('connectionreset');});
  await open(page,copy);await openMove(page);await chooseLocation(page.locator('#copy-location'),next.id,'locations');
  const recovery=page.getByRole('region',{name:'Save recovery',exact:true});await recovery.waitFor();
  await recovery.getByText('Requested location: '+next.name,{exact:true}).waitFor();assert.equal(await page.locator('#copy-location').isDisabled(),true);
  assert.equal(await page.getByText('This copy has no place yet.',{exact:true}).count(),0,'an unclear move may have placed it');
  await button(page,'Inspect saved details').click();await recovery.getByText(next.name,{exact:true}).nth(1).waitFor();assert.equal(sent,1);await shot(page,`recovery-${width}`);
 });
}

// RAT-46: phones use the full width; wider windows keep the paper panel.
const panel=async(page,selector)=>page.locator(selector).evaluate(node=>{
 const style=getComputedStyle(node),box=node.getBoundingClientRect();
 return {left:box.left,right:box.right,width:box.width,radius:style.borderTopLeftRadius,background:style.backgroundColor,padLeft:style.paddingLeft,padRight:style.paddingRight,maxWidth:style.maxWidth};
});
async function noSideways(page){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
async function openAdd(page){
 await page.goto(base+'/?screen=add&collection=comic');
 await page.locator('#add-find').waitFor();
 await page.locator('.item-intake').waitFor();
}

for(const width of [320,360,412])for(const text of [100,150])
 test(`item page and Add an item span the phone width at ${width}px and ${text}% text`,async t=>{
  const {page,context}=await setup(t,width);await page.setViewportSize({width,height:915});
  const copy=await comic(context,unique('Full width'));await addPhoto(context,copy);await place(context,copy);
  await open(page,copy);
  if(text!==100)await page.addStyleTag({content:`:root{font-size:${text}%!important}`});
  const item=await panel(page,'.copy-inspector');
  assert.ok(item.left<=1,`item left ${item.left}`);assert.ok(item.right>=width-1,`item right ${item.right} of ${width}`);
  assert.equal(item.radius,'0px');assert.equal(item.background,'rgba(0, 0, 0, 0)');
  assert.ok(parseFloat(item.padLeft)>=16,`item pad ${item.padLeft}`);assert.ok(parseFloat(item.padRight)>=16,`item pad ${item.padRight}`);
  const title=await page.locator('#record-title').boundingBox();assert.ok(title.x>=15,`title inset ${title.x}`);
  if(width===320||width===412){
   const strip=await page.locator('.item-photo-strip').boundingBox();
   assert.ok(strip.x<=1,`photo strip left ${strip.x}`);assert.ok(strip.x+strip.width>=width-1,`photo strip right ${strip.x+strip.width} of ${width}`);
   const photo=page.locator('.item-photo-strip img').first();
   const photoBox=await photo.boundingBox();
   assert.ok(photoBox.x<=1&&photoBox.x+photoBox.width>=width-1,`single photo ${JSON.stringify(photoBox)}`);
   assert.equal(await photo.evaluate(node=>getComputedStyle(node).borderTopLeftRadius),'0px');
   assert.equal(await photo.evaluate(node=>getComputedStyle(node).objectFit),'contain');
   const view=await page.getByText('View photo 1',{exact:true}).evaluate(node=>{const box=node.getBoundingClientRect();return box.left+parseFloat(getComputedStyle(node).paddingLeft);});
   assert.ok(view>=15,`View photo inset ${view}`);
   await addPhoto(context,copy);
   await page.goto(base+'/?item='+copy.id);await page.locator('#copy-move').waitFor();
   await page.locator('.item-photo-strip img').nth(1).waitFor();
   if(text!==100)await page.addStyleTag({content:`:root{font-size:${text}%!important}`});
   const second=await page.locator('.item-photo-strip img').nth(1).boundingBox();
   assert.ok(second.x<width,`second photo starts on screen ${second.x}`);
   assert.ok(second.x+second.width>width,`second photo runs off the right ${second.x+second.width} of ${width}`);
   if(text===100){const move=await page.locator('#copy-move').boundingBox();assert.ok(move.y>=0&&move.y+move.height<=915,`Move stays on the first screen ${JSON.stringify(move)}`);}
  }
  await noSideways(page);
  await page.getByRole('button',{name:'Edit details',exact:true}).click();
  await page.locator('.copy-details-form form input').first().waitFor();
  const edit=await panel(page,'.copy-inspector');
  assert.ok(edit.left<=1&&edit.right>=width-1);assert.equal(edit.radius,'0px');assert.equal(edit.background,'rgba(0, 0, 0, 0)');
  if(width===320||width===412)assert.equal((await panel(page,'.edit-actions')).background,'rgba(0, 0, 0, 0)');
  await noSideways(page);
  await openAdd(page);
  if(text!==100)await page.addStyleTag({content:`:root{font-size:${text}%!important}`});
  const add=await panel(page,'.item-intake');
  assert.ok(add.left<=1,`add left ${add.left}`);assert.ok(add.right>=width-1,`add right ${add.right} of ${width}`);
  assert.equal(add.radius,'0px');assert.equal(add.background,'rgba(0, 0, 0, 0)');
  assert.ok(parseFloat(add.padLeft)>=16&&parseFloat(add.padRight)>=16);
  const field=await page.locator('#find-title').boundingBox();assert.ok(field.x>=15,`field inset ${field.x}`);
  await noSideways(page);
 });

for(const [width,height] of [[800,900],[1440,900]])
 test(`item page and Add an item keep the wide paper panel at ${width}px`,async t=>{
  const {page,context}=await setup(t,width);await page.setViewportSize({width,height});
  const copy=await comic(context,unique('Wide panel'));await addPhoto(context,copy);
  await open(page,copy);
  const item=await panel(page,'.copy-inspector');
  assert.ok(item.left>16,`wide item still inset: ${item.left}`);
  assert.ok(parseFloat(item.radius)>=12,`wide item radius ${item.radius}`);
  assert.notEqual(item.background,'rgba(0, 0, 0, 0)');
  assert.equal(item.maxWidth,'960px');
  await noSideways(page);
  await page.getByRole('button',{name:'Edit details',exact:true}).click();
  await page.locator('.copy-details-form form input').first().waitFor();
  const edit=await panel(page,'.copy-inspector');
  assert.equal(edit.maxWidth,'760px');assert.ok(parseFloat(edit.radius)>=12);assert.notEqual(edit.background,'rgba(0, 0, 0, 0)');
  await noSideways(page);
  await openAdd(page);
  const add=await panel(page,'.item-intake');
  assert.ok(add.left>16,`wide add still inset: ${add.left}`);
  assert.equal(add.maxWidth,'760px');assert.ok(parseFloat(add.radius)>=12);assert.notEqual(add.background,'rgba(0, 0, 0, 0)');
  await noSideways(page);
 });
