// The five destinations are in one place, called Main, at every width.
export const mainTab=(page,name)=>page.getByRole('navigation',{name:'Main',exact:true}).getByRole('button',{name,exact:true});
export const moreTab=page=>mainTab(page,'More');
export const screenBack=page=>page.getByRole('banner').getByRole('button',{name:'Back',exact:true});
// A phone starts an item from Add in the bottom bar. A wide list also has its own button for the collection it shows.
export const addControl=page=>page.getByRole('button',{name:/^Add( an item)?$/}).filter({visible:true}).last();
const mainBar=page=>page.getByRole('navigation',{name:'Main',exact:true});
// A phone hides the five destinations on a full-screen task, which is left with Back first.
export async function leaveTask(page){if(!await mainBar(page).isVisible()){await screenBack(page).click();await mainBar(page).waitFor();}}
// The RelicRat link is in the top bar at every wide width, and on Home on a phone. Home keeps every draft.
export async function brandLink(page){
 const link=page.getByRole('link',{name:'RelicRat',exact:true});
 if(!await link.isVisible()){await leaveTask(page);if(!await link.isVisible())await mainTab(page,'Home').click();}
 return link;
}
// Nothing opens over a full-screen task on a phone, but turning the phone sideways and back does it.
export async function openOver(page,open){
 const size=page.viewportSize(),turned=!await mainBar(page).isVisible();
 if(turned){await page.setViewportSize({...size,width:900});await mainBar(page).waitFor();}
 await open();
 if(turned)await page.setViewportSize(size);
}
// A failed sign-out says so above everything, and is closed before going on.
export async function closeSignOutFailed(page){
 const message=page.getByRole('dialog',{name:'Sign out',exact:true});await message.getByText('Sign out could not be confirmed. Try again.',{exact:true}).waitFor();
 await message.getByRole('button',{name:'Close',exact:true}).click();await message.waitFor({state:'hidden'});
}
// The link from wherever the collector is: sideways over a full-screen task, otherwise by way of Home.
export async function pressBrand(page){
 if(await mainBar(page).isVisible())await (await brandLink(page)).click();
 else await openOver(page,()=>page.getByRole('link',{name:'RelicRat',exact:true}).click());
}
// Choose from the desktop rail or the phone's Home. On a phone, all items are behind Items.
export async function chooseCollection(page,value){
 if(value===''&&page.viewportSize().width<=760){await leaveTask(page);await mainTab(page,'Items').click();return;}
 const nav=page.getByRole('navigation',{name:'Collections',exact:true});
 // On a phone, one Back for each screen above Home. Either can take a moment to be drawn, also after a turn.
 const phone=page.viewportSize().width<=760,top=phone?page.locator('.phone-home'):nav;
 await top.or(screenBack(page)).filter({visible:true}).first().waitFor();
 for(let step=0;step<4&&!(await top.isVisible());step++)await screenBack(page).click();
 const choice=typeof value==='object'?nav.getByRole('button',phone?{name:value.label+', '}:{name:value.label,exact:true}):nav.locator('[data-collection='+JSON.stringify(value)+']');
 if(phone){
  await page.locator('.home-collections,.home-empty,.phone-home .error').filter({visible:true}).first().waitFor();
  // Home leaves out a collection without items. A phone turned sideways has the rail, which lists every one.
  if(!await choice.count()){const size=page.viewportSize();await page.setViewportSize({...size,width:900});await choice.click();await page.setViewportSize(size);return;}
 }
 await choice.click();
}
export async function showIntake(page){
 if(await page.locator('.copy-inspector').isVisible())await screenBack(page).click();
 const intake=page.locator('.item-intake');
 if(!(await intake.isVisible())){await addControl(page).click();await intake.getByRole('form',{name:'Add an item',exact:true}).waitFor();}
 await intake.waitFor();
}
export async function showTools(page){
 const summary=page.locator('.collection-tools > summary');
 if(!await summary.isVisible()){
  await moreTab(page).click();
  await page.getByRole('button',{name:'Collection tools and imports',exact:true}).click();
 }
 if(await summary.count()&&!(await summary.evaluate(el=>el.parentElement.open)))await summary.click();
}
export async function editCopy(page){
 if(await page.locator('.item-intake').isVisible())await screenBack(page).click();
 if(!(await page.locator('.copy-inspector').isVisible()))await page.locator('.copy-row[aria-pressed="true"]').click();
 const form=page.getByRole('form',{name:'Edit copy details',exact:true});
 if(!(await form.isVisible()))await page.getByRole('button',{name:/^(Edit details|Continue editing)$/,exact:true}).click();
}

// Histories, catalog matching, artwork source and record information sit under one More control.
export async function openMore(page){
 const more=page.locator('.item-more');await more.waitFor();
 if(!(await more.evaluate(el=>el.open)))await more.locator(':scope > summary').click();
}
// The place chooser and the photo form each open from their own button.
export async function openMove(page){
 const button=page.locator('#copy-move');await button.waitFor();
 if(await button.getAttribute('aria-expanded')!=='true')await button.click();
}
export async function openAddPhoto(page){
 const button=page.locator('#copy-add-photo');await button.waitFor();
 if(await button.getAttribute('aria-expanded')!=='true')await button.click();
}
export async function openDisclosure(page,name){
 const summary=page.getByText(name,{exact:true});await summary.waitFor({state:'attached'});
 if(await summary.evaluate(el=>!!el.closest('.item-more')))await openMore(page);
 await summary.waitFor();
 if(!(await summary.evaluate(el=>el.parentElement.open)))await summary.click();
}

// Location lists load 100 at a time. Load more, as a collector would, until the wanted place is listed.
// `list` names the button beside the list: destinations, locations or filter locations.
export async function chooseLocation(select,id,list='destinations'){
 const options=select.locator('option'),wanted=select.locator(`option[value="${id}"]`);
 const more=select.page().getByRole('button',{name:'Load more '+list,exact:true});
 for(;;){
  await wanted.or(more).first().waitFor({state:'attached'});
  if(await wanted.count())break;
  const listed=await options.count();await more.click();
  await options.nth(listed).waitFor({state:'attached'});
 }
 await select.selectOption(id);
}

// A new owner is offered setup on sign-in. Tests of other journeys start as an owner who skipped it.
export async function skipSetup(request,origin){
 const read=await request.get(origin+'/api/v1/collection-settings');
 if(!read.ok())throw new Error(`Could not read collection settings (${read.status()}): ${await read.text()}`);
 const {revision,...values}=await read.json();
 if(!['not_started','skipped','configured'].includes(values.status))throw new Error('Unexpected collection settings: '+JSON.stringify(values));
 if(values.status!=='not_started')return;
 const saved=await request.post(origin+'/api/v1/collection-settings',{data:{...values,status:'skipped',expected_revision:revision},headers:{Origin:origin}});
 if(!saved.ok())throw new Error('Could not skip setup: '+await saved.text());
}
// The search field above a list. A wide window has a Search button; a phone uses its keyboard's search key.
export async function pressSearch(scope){
 const field=scope.locator('#query');await field.waitFor();
 const button=scope.getByRole('button',{name:'Search',exact:true});
 if(await button.isVisible())await button.click();else await field.press('Enter');
}
const optionsSheet=page=>page.getByRole('dialog',{name:'Options',exact:true});
// On a phone, sort, grouping, place, List or Covers and choosing items to move are all in one sheet.
export async function openOptions(page){
 // Right after a resize the controls of the other width are still there for a moment, so wait for the ones of this width.
 const phone=await page.evaluate(()=>matchMedia('(max-width:760px)').matches),button=page.locator('.list-options-button');
 if(!phone){await button.waitFor({state:'detached'});await page.locator('.browse-toolbar').waitFor();return;}
 await page.locator('.browse-toolbar').waitFor({state:'detached'});await button.waitFor();
 if(!await optionsSheet(page).isVisible()){await button.click();await optionsSheet(page).waitFor();}
}
export async function closeOptions(page){
 const sheet=optionsSheet(page);if(!await sheet.isVisible())return;
 await sheet.getByRole('button',{name:'Done',exact:true}).click();await sheet.waitFor({state:'hidden'});
}
export async function sortBy(page,order){await openOptions(page);await page.locator('#copy-sort').selectOption(order);await closeOptions(page);}
export async function filterPlace(page,value){await openOptions(page);await chooseLocation(page.locator('#collection-storage-filter'),value,'filter locations');await closeOptions(page);}
export async function showCovers(page){await openOptions(page);await page.getByRole('button',{name:'Covers',exact:true}).click();await closeOptions(page);}
export async function startMoving(page){await openOptions(page);await page.getByRole('button',{name:'Select items to move',exact:true}).click();}
export async function chooseView(page,mode){
 await openOptions(page);await page.locator('#collection-browse-view:visible,#list-group-by:visible').selectOption(mode);await closeOptions(page);
}
