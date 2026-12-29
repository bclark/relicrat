// Choose from the desktop rail or the phone's collection home.
export async function chooseCollection(page,value){
 const nav=page.getByRole('navigation',{name:'Collections',exact:true});
 if(!(await nav.isVisible())){
  const intake=page.locator('.item-intake');
  const detailBack=page.locator('.back-to-collection');
  if(await intake.isVisible())await intake.getByRole('button',{name:/^Back to /}).click();
  if(await detailBack.isVisible())await detailBack.click();
  if(!(await nav.isVisible()))await page.locator('.phone-back').click();
 }
 const choice=typeof value==='object'?nav.getByRole('button',{name:value.label,exact:true}):nav.locator('[data-collection='+JSON.stringify(value)+']');
 await choice.click();
}
export async function showIntake(page){
 const back=page.locator('.back-to-collection');if(await back.isVisible())await back.click();
 const intake=page.locator('.item-intake');
 if(!(await intake.isVisible())){await page.getByRole('button',{name:'Add an item',exact:true}).click();await intake.getByRole('form',{name:'Add an item',exact:true}).waitFor();}
 await intake.waitFor();
}
export async function showTools(page){
 const summary=page.locator('.collection-tools > summary');
 if(!await summary.isVisible()&&await page.getByRole('button',{name:'Menu',exact:true}).isVisible()){
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await page.getByRole('button',{name:'Collection tools and imports',exact:true}).click();
 }
 if(await summary.count()&&!(await summary.evaluate(el=>el.parentElement.open)))await summary.click();
}
export async function editCopy(page){
 if(await page.locator('.item-intake').isVisible())await page.locator('.item-intake').getByRole('button',{name:/^Back to /}).click();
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
