import {addControl,moreTab,chooseCollection,showIntake,editCopy,openDisclosure,openMove,openAddPhoto} from './journey-test-helpers.mjs';
import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';

const base = process.env.RELICRAT_TEST_WEB_URL || 'http://127.0.0.1:63112';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname) && new URL(base).protocol === 'http:' && new URL(base).port !== '56742', 'Use an isolated loopback test server, never the private owner trial');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl1QGAACGAEwFRbXWAAAAAElFTkSuQmCC', 'base64');
const id = number => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
const copy = (number, title, extra = {}) => ({ id: id(number), title, description: 'Synthetic test notes', collection_type:'other', record_details:{}, comic_details:{}, catalog_item_id: null, release_id: null, identification_status: 'unidentified', identification_revision: 0, edition_label: null, details_revision: 0, storage_location_id: null, storage_revision: 0, ownership_status: 'owned', created_at: '2026-10-28T12:00:00Z', updated_at: '2026-10-28T12:00:00Z', ...extra });
const ownerPassword = 'synthetic-only-owner-password';
let browser;
async function signIn(context) {
  const response = await context.request.post(base + '/api/v1/auth/login', { data: { password: ownerPassword }, headers: { Origin: new URL(base).origin } });
  assert.equal(response.status(), 200, await response.text());
}
before(async () => { browser = await (process.env.RELICRAT_BROWSER==='webkit'?webkit:chromium).launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined }); });
after(async () => { await browser?.close(); });
// The entry form is immediate; explicitly open optional fields for legacy domain checks.
async function reviewItem(page) {
  if(await page.locator('.copy-inspector').isVisible())await page.getByRole('button',{name:'Back',exact:true}).click();
  await showIntake(page);
  const another=page.getByRole('button',{name:'Add another item',exact:true});if(await another.isVisible())await another.click();
  const more=page.locator('.item-intake').getByText('More details (optional)',{exact:true});if(await more.isVisible()&&!(await more.evaluate(el=>el.parentElement.open)))await more.click();
  return page.getByRole('form',{name:'Add an item',exact:true});
}
async function saveItem(page,double=false){
 const button=page.getByRole('button',{name:'Save item',exact:true});
 if(await button.isDisabled())return;
 const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventory');
 if(double)await button.dblclick();else await button.click();
 const result=await response;
 if(result.ok())await page.getByRole('button',{name:'View item',exact:true}).click();
}
async function fixture(t, initial = {}) {
  const context = await browser.newContext({ viewport: { width: initial.width || 1440, height: initial.width ? 844 : 1050 }, hasTouch: !!initial.width });
  t.after(() => context.close());
  await signIn(context);
  const typesResponse = await context.request.get(base+'/api/v1/collection-settings/types');
  assert.equal(typesResponse.status(),200);
  const types = await typesResponse.json();
  const appearanceResponse = await context.request.get(base+'/api/v1/appearance');
  assert.equal(appearanceResponse.status(),200);
  const appearance = await appearanceResponse.json();
  initial.configureTypes?.(types);
  const page = await context.newPage();page.setDefaultTimeout(10000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, [], 'Unexpected browser errors'));
  const state = { settings:{status:'skipped',records_enabled:false,default_type:'other',record_fields:['artist','format','edition','notes'],revision:0}, failSettings:'', reads: [], edits: {}, detailsConflict: false, uncertainDetails: false, failDetails: '', failEditionRead: false, slowEditionRead: false, categories: [], items: [], releases: [], identifications: {}, identificationConflict: false, uncertainIdentification: false, copies: [], locations: [], photos: {}, moves: {}, writes: [], failCreate: '', failPhoto: false, conflict: false, failList: false, ...initial };
  await page.route('**/api/v1/**', async route => {
    const request = route.request(); const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1/', ''); const parts = path.split('/');
    const method = request.method(); let result; let status = 200;
    if (method === 'GET' && path === 'inventory' && state.failList === 'invalid') { await route.fulfill({ status: 200, contentType: 'text/plain', body: 'invalid JSON' }); return; }
    if (method === 'GET' && path === 'inventory' && state.failList === 'network') { await route.abort('failed'); return; }
    if (method === 'GET') {state.reads.push(path);(state.urls ||= []).push(url.pathname+url.search);}
    if (method === 'POST') state.writes.push({ path, body: path.endsWith('/photos') ? null : request.postDataJSON() });
    if (path === 'appearance' && method === 'GET') {
      result = appearance;
    } else if (path === 'appearance/preview' || path === 'appearance' && method === 'POST') {
      const payload = request.postDataJSON();
      const validated = await context.request.post(base+'/api/v1/appearance/preview',{data:{theme:payload.theme},headers:{Origin:new URL(base).origin}});
      result = await validated.json(); status = validated.status();
      if (status === 200 && path === 'appearance') {
        if (state.appearanceConflict) appearance.revision++;
        if (payload.expected_revision !== appearance.revision) { status=409; result={detail:'Appearance changed elsewhere. Reload appearance and review your theme.'}; }
        else { Object.assign(appearance,result,{revision:appearance.revision+1}); result=appearance;
          if (state.appearanceUncertain) {status=502;result={detail:'Save could not be confirmed. Reload appearance and review.'};}
        }
      }
    } else if (path === 'collection-settings/publisher-suggestions') {
      const q=(url.searchParams.get('q') || '').trim().toLowerCase();result=[...new Set(state.copies.filter(copy=>copy.collection_type==='comic').map(copy=>copy.comic_details?.publisher).filter(Boolean))].filter(value=>value.toLowerCase().startsWith(q)).slice(0,20);
    } else if (path === 'collection-settings/artist-suggestions') {
      if(state.failSuggestions) {status=502;result={detail:'Suggestions unavailable'};}
      else {const q=(url.searchParams.get('q') || '').trim().toLowerCase();if(state.slowSuggestions && q==='ra') await new Promise(resolve=>setTimeout(resolve,500));result=[...new Set(state.copies.filter(copy=>copy.collection_type==='record').map(copy=>copy.record_details?.artist).filter(Boolean))].filter(artist=>artist.toLowerCase().startsWith(q)).slice(0,20);}
    } else if (path === 'custom-collections' && request.method() === 'GET') { result = state.customCollections || [];
    } else if (path === 'collection-settings/types') { result = types; } else if (path === 'collection-settings') {
      if(state.failSettings==='read' && method==='GET') {status=502;result={detail:'Collection settings unavailable'};}
      else if(method==='GET') result=state.settings;
      else {
        const payload=request.postDataJSON();
        if(state.failSettings==='conflict') state.settings.revision+=1;
        if(payload.expected_revision!==state.settings.revision) {status=409;result={detail:'Collection settings changed elsewhere. Reload settings and review your choices.'};}
        else { const {expected_revision,...values}=payload;state.settings={...values,revision:state.settings.revision+1};status=state.failSettings==='uncertain' ? 502 : 200;result=status===200 ? state.settings : {detail:'Save could not be confirmed. Reload settings and review.'}; }
      }
    } else if (method === 'GET' && path === 'inventory') {
      if (state.failList) { status = 502; result = { detail: 'Synthetic API unavailable' }; }
      else {
        const q = url.searchParams.get('q') || '';
        if (q === 'Old') await new Promise(resolve => setTimeout(resolve, 400));
        result = state.copies.filter(item => `${item.title || ''} ${item.description || ''} ${item.record_details?.artist || ''} ${item.record_details?.format || ''} ${item.comic_details?.issue_number || ''} ${item.comic_details?.publisher || ''}`.toLowerCase().includes(q.toLowerCase()));
        const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
        const type=url.searchParams.get('collection_type');
        if(type) result=result.filter(item=>item.collection_type===type);
        if(url.searchParams.has('custom_collection_id'))result=result.filter(item=>item.custom_collection_id===url.searchParams.get('custom_collection_id'));
        if(url.searchParams.get('exclude_custom')==='true')result=result.filter(item=>!item.custom_collection_id);
        if(url.searchParams.has('storage_location_id'))result=result.filter(item=>item.storage_location_id===url.searchParams.get('storage_location_id'));
        if(url.searchParams.get('unassigned')==='true')result=result.filter(item=>!item.storage_location_id);
        result = result.slice(offset, offset + limit);
      }
    } else if (method === 'POST' && path === 'inventory') {
      const payload = request.postDataJSON();
      if (state.failCreate === 'validation') { status = 422; result = { detail: 'Synthetic validation error' }; }
      else {
        const item = copy(state.copies.length + 1, payload.title, { description: payload.description,collection_type:payload.collection_type || 'other',record_details:Object.fromEntries(Object.entries(payload.record_details || {}).filter(([,value])=>value)),comic_details:Object.fromEntries(Object.entries(payload.comic_details || {}).filter(([,value])=>value)),edition_label:payload.edition_label || null });
        state.copies.unshift(item);
        status = state.failCreate === 'uncertain' ? 502 : 201;
        result = status === 201 ? item : { detail: 'Save could not be confirmed. Reload inventory before retrying.' };
      }
    } else if (parts[0] === 'catalog') {
      const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
      if (parts[1] === 'categories') {
        if (method === 'GET') result = state.categories.slice(offset, offset + limit);
        else { result = { id: id(3000 + state.categories.length), ...request.postDataJSON() }; state.categories.push(result); status = 201; }
      } else if (parts[1] === 'items' && parts.length === 2) {
        if (method === 'GET') {
          const q = url.searchParams.get('q') || '';
          if (q === 'Old catalog') await new Promise(resolve => setTimeout(resolve, 400));
          result = state.items.filter(item => item.canonical_name.toLowerCase().includes(q.toLowerCase())).slice(offset, offset + limit);
        } else { result = { id: id(4000 + state.items.length), ...request.postDataJSON() }; state.items.push(result); status = 201; }
      } else if (parts.length === 3) result = state.items.find(item => item.id === parts[2]);
      else if (parts[3] === 'releases') {
        if (method === 'GET') {
          if (parts.length === 5 && state.slowEditionRead) await new Promise(resolve => setTimeout(resolve, 450));
          if (parts.length === 5 && state.failEditionRead) { status = 502; result = { detail: 'Synthetic edition lookup unavailable' }; }
          else result = parts.length === 5 ? state.releases.find(item => item.id === parts[4] && item.catalog_item_id === parts[2]) : state.releases.filter(item => item.catalog_item_id === parts[2]).slice(offset, offset + limit);
        }
        else { result = { id: id(5000 + state.releases.length), catalog_item_id: parts[2], ...request.postDataJSON() }; state.releases.push(result); status = 201; }
      }
    } else if (path === 'storage-locations' && method === 'GET') {
      const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
      result = state.locations.slice(offset, offset + limit);
    } else if (parts[0] === 'storage-locations' && parts.length === 2) {
      result = state.locations.find(location => location.id === parts[1]);
    } else if (path === 'storage-locations' && method === 'POST') {
      const payload = request.postDataJSON(); result = { id: id(1000 + state.locations.length), ...payload }; state.locations.push(result); status = 201;
    } else if (parts[0] === 'inventory') {
      const cid = parts[1], item = state.copies.find(item => item.id === cid);
      if (parts.length === 2) {
        if (item?.title === 'Old record') await new Promise(resolve => setTimeout(resolve, 400));
        result = item;
      } else if (parts[2] === 'photos' && method === 'GET') {
        if (parts.length === 4) { await route.fulfill({ status: 200, contentType: 'image/png', body: png }); return; }
        if (state.failPhotoList) { status = 502; result = { detail: 'Photo list unavailable' }; }
        else result = state.photos[cid] || [];
      } else if (parts[2] === 'photos' && method === 'POST') {
        if (state.failPhoto) { status = 422; result = { detail: 'Invalid image' }; }
        else { result = { id: id(500 + state.writes.length), owned_copy_id: cid, content_type: 'image/png', byte_size: png.length }; state.photos[cid] = [result, ...(state.photos[cid] || [])]; status = 201;
          if (state.uncertainPhoto) { status = 502; result = { detail: 'Upload could not be confirmed' }; }
        }
      } else if (parts[2] === 'detail-history') {
        const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
        result = (state.edits[cid] || []).slice(offset, offset + limit);
      } else if (parts[2] === 'details' && method === 'POST') {
        await new Promise(resolve => setTimeout(resolve, 150));
        const payload = request.postDataJSON();
        if (state.detailsConflict) { item.details_revision += 1; state.detailsConflict = false; }
        if (state.failDetails === 'validation') { status = 422; result = { detail: 'Synthetic copy edit rejected' }; }
        else if (payload.expected_details_revision !== item.details_revision || payload.expected_identification_revision !== item.identification_revision) { status = 409; result = { detail: 'This copy changed elsewhere' }; }
        else {
          state.edits[cid] = [...(state.edits[cid] || []), { id: id(8000 + state.writes.length), before_collection_type:item.collection_type,after_collection_type:payload.collection_type || item.collection_type,before_comic_details:item.comic_details,after_comic_details:payload.comic_details || item.comic_details,before_record_details:item.record_details,after_record_details:payload.record_details || item.record_details,before_title: item.title, after_title: payload.title, before_edition_label: item.edition_label, after_edition_label: payload.edition_label, after_revision: item.details_revision + 1, created_at: item.created_at }];
          item.comic_details=Object.fromEntries(Object.entries(payload.comic_details || item.comic_details || {}).filter(([,value])=>value)); item.collection_type=payload.collection_type || item.collection_type; item.record_details=Object.fromEntries(Object.entries(payload.record_details || item.record_details).filter(([,value])=>value)); item.title = payload.title; item.edition_label = payload.edition_label; item.details_revision += 1;
          status = state.uncertainDetails ? 502 : 200;
          result = status === 200 ? item : { detail: 'Save could not be confirmed. Reload and inspect.' };
        }
      } else if (parts[2] === 'reconciliations') {
        const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
        result = (state.identifications[cid] || []).slice(offset, offset + limit);
      } else if (parts[2] === 'reconcile' && method === 'POST') {
        await new Promise(resolve => setTimeout(resolve, 150));
        const payload = request.postDataJSON();
        if (state.identificationConflict) { item.identification_revision += 1; state.identificationConflict = false; }
        if (payload.expected_revision !== item.identification_revision) { status = 409; result = { detail: 'Stale identification revision' }; }
        else {
          state.identifications[cid] = [...(state.identifications[cid] || []), { id: id(6000 + state.writes.length), before_catalog_item_id: item.catalog_item_id, after_catalog_item_id: payload.catalog_item_id, before_release_id: item.release_id, after_release_id: payload.release_id, after_revision: item.identification_revision + 1, created_at: item.created_at }];
          item.catalog_item_id = payload.catalog_item_id; item.release_id = payload.release_id; item.identification_status = 'identified'; item.identification_revision += 1;
          status = state.uncertainIdentification ? 502 : 200;
          result = status === 200 ? item : { detail: 'Save could not be confirmed. Reload and inspect.' };
        }
      } else if (parts[2] === 'locations') {
        const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
        if (state.failHistory) { status = 502; result = { detail: 'History unavailable' }; }
        else result = (state.moves[cid] || []).slice(offset, offset + limit);
      } else if (parts[2] === 'location' && method === 'POST') {
        await new Promise(resolve => setTimeout(resolve, 150));
        const payload = request.postDataJSON();
        if (state.conflict) { item.storage_revision += 1; state.conflict = false; }
        if (state.failMove === 'validation') { status = 422; result = { detail: 'Synthetic location rejected' }; }
        else if (payload.expected_storage_revision !== item.storage_revision) { status = 409; result = { detail: 'Stale storage revision' }; }
        else {
          const before = item.storage_location_id; item.storage_location_id = payload.storage_location_id; item.storage_revision += 1;
          state.moves[cid] = [...(state.moves[cid] || []), { id: id(700 + state.writes.length), before_location_id: before, after_location_id: item.storage_location_id, after_revision: item.storage_revision, created_at: item.created_at }];
          status = state.failMove === 'uncertain' ? 502 : 200; result = status === 200 ? item : { detail: 'Save could not be confirmed. Reload and inspect.' };
        }
      }
    }
    if (result === undefined) { status = 404; result = { detail: 'Synthetic record not found' }; }
    try { await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(result) }); } catch { /* An intentionally aborted stale read may have closed. */ }
  });
  await page.goto(base);
  if(initial.width)await page.getByRole('heading',{name:'Your collections',exact:true}).waitFor();
  else {
    await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
    await page.getByRole('status').filter({ hasText: /\d+ cop(y|ies)|Inventory unavailable/ }).waitFor();
  }
  if(!initial.browseOnly&&!state.failList&&!state.copies.length){if(!initial.quickIntake)await reviewItem(page);else await showIntake(page);}
  return { page, state };
}
async function reloadCopy(page,{edit=true}={}){
 const advanced=await page.getByText('Advanced: catalog matching',{exact:true}).evaluate(el=>el.parentElement.open);
 const accept=dialog=>dialog.accept();page.on('dialog',accept);
 const reload=page.getByRole('button',{name:'Reload copy',exact:true});
 // A healthy copy has no Reload button, so read it again by reopening it after a page reload.
 if(await reload.isVisible())await reload.click();
 else{
  const row=await page.locator('.copy-row[aria-pressed="true"]').getAttribute('id');
  await page.reload();
  const open=page.locator(`[id="${row}"]`),home=page.locator('.collection-home');
  await open.or(home).first().waitFor();
  if(!await open.isVisible())await chooseCollection(page,'');
  await open.click();
 }
 await page.waitForFunction(()=>!document.querySelector('#copy-edit')?.disabled && !!document.querySelector('#copy-edit'));page.off('dialog',accept);
 if(advanced)await openDisclosure(page,'Advanced: catalog matching');
 if(edit)await editCopy(page);
}
async function open(page, title, edition = '', {edit=true}={}) {
  if(await page.locator('.item-intake').isVisible())await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button', { name: `Open ${title}${edition ? ` · ${edition}` : ''}`, exact: true }).click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.locator('#copy-add-photo').waitFor();
  if(edit)await editCopy(page);
}

async function catalog(page) {
  await openDisclosure(page, 'Advanced: catalog matching');
  await page.getByRole('heading', { name: 'Shared catalog match', exact: true }).waitFor();
}

test('add-first workflow keeps one copy across photo, immediate nested storage, and search', async t => {
  const { page, state } = await fixture(t);
  await page.getByRole('button',{name:'Back',exact:true}).click();assert.ok(await page.getByRole('heading', { name: 'No items yet' }).isVisible());await reviewItem(page);
  if (process.env.RELICRAT_SCREENSHOTS) {
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await page.locator('.item-intake').screenshot({ path: `${output}/intake-desktop.png`, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.item-intake').screenshot({ path: `${output}/intake-mobile.png`, animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1050 });
  }
  await saveItem(page);
  const title = page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true });
  assert.equal(await title.evaluate(input => input.validity.valueMissing), true);
  assert.equal(state.writes.length, 0);
  await title.fill('   ');
  await page.getByLabel('Notes (optional)', { exact: true }).fill('Notes cannot replace a title');
  await saveItem(page);
  assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).isDisabled(),true);
  assert.equal(state.writes.length, 0);
  await page.getByLabel('Notes (optional)', { exact: true }).fill('');
  await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).fill('Synthetic blue-cover comic');
  await saveItem(page,true);
  await page.locator('#copy-add-photo').waitFor();
  assert.equal(state.copies.length, 1); assert.equal(state.writes.filter(write => write.path === 'inventory').length, 1);
  assert.equal(state.copies[0].description, null);
  assert.equal(state.copies[0].edition_label, null);
  assert.equal(state.copies[0].storage_location_id, null);
  assert.equal(state.copies[0].catalog_item_id, null);
  assert.equal(state.copies[0].release_id, null);
  assert.equal(state.items.length, 0);
  const cid = state.copies[0].id;
  await openAddPhoto(page);await page.getByLabel('Photo file', { exact: true }).setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await page.getByAltText('Photo 1 of Synthetic blue-cover comic').waitFor();
  await openMove(page);await openDisclosure(page,'Create a storage location');
  await page.getByLabel('Location name', { exact: true }).fill('Study');
  await page.getByRole('button', { name: 'Create location', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'created. Choose it under Location' }).waitFor();
  assert.equal(state.copies[0].storage_location_id, null, 'Creating a location must not move a copy');
  await page.getByLabel('Location name', { exact: true }).fill('Comic box A');
  await page.getByLabel('Inside another location', { exact: true }).selectOption(state.locations[0].id);
  await page.getByRole('button', { name: 'Create location', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#location-name').value === '');
  await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption(state.locations[1].id);
  await page.getByRole('status').filter({ hasText: 'Added to Study / Comic box A.' }).waitFor();
  assert.equal(state.copies[0].id, cid); assert.equal(state.copies[0].storage_location_id, state.locations[1].id);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByLabel('Find a copy', { exact: true }).fill('does not match');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('heading', { name: 'No matching copies' }).waitFor();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByRole('button', { name: 'Open Synthetic blue-cover comic', exact: true }).click();
  await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption('');
  await page.getByRole('status').filter({ hasText: 'Copy is now unassigned.' }).waitFor();
  assert.equal(state.copies[0].storage_revision, 2); assert.equal(state.moves[cid].length, 2);
});

test('optional notes survive uncertain creation without automatic retry', async t => {
  const { page, state } = await fixture(t, { failCreate: 'uncertain' });
  await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).fill('Unknown record');
  await page.getByLabel('Notes (optional)', { exact: true }).fill('Unknown record in a plain sleeve');
  await saveItem(page);
  await page.getByRole('alert').filter({ hasText: 'Saving needs confirmation. Inspect the collection before creating another copy.' }).waitFor();
  assert.equal(await page.getByLabel('Notes (optional)', { exact: true }).inputValue(), 'Unknown record in a plain sleeve');
  assert.ok(await page.getByRole('button', { name: 'Save item', exact: true }).isDisabled());
  assert.equal(state.writes.length, 1);
  await page.getByRole('button',{name:'Check collection',exact:true}).click();
  await page.getByRole('button', { name: 'Open Unknown record', exact: true }).waitFor();
  assert.equal(state.copies[0].title, 'Unknown record'); assert.equal(state.writes.length, 1);
  await showIntake(page);page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Clear inspected draft',exact:true}).click();assert.ok(await page.getByRole('button', { name: 'Save item', exact: true }).isDisabled());
});

test('API outages and failed photos stay distinct from empty inventory and failed copy creation', async t => {
  const { page, state } = await fixture(t, { failList: true });
  assert.ok(await page.getByRole('alert').filter({ hasText: 'Synthetic API unavailable' }).isVisible());
  assert.equal(await page.getByRole('heading', { name: 'No items yet' }).count(), 0);
  state.failList = false; state.failCreate = 'validation';await reviewItem(page);
  await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).fill('Retained title');
  await saveItem(page);
  await page.getByRole('alert').filter({ hasText: 'Synthetic validation error' }).waitFor();
  assert.equal(await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).inputValue(), 'Retained title');
  state.failCreate = ''; state.failPhoto = true;
  await saveItem(page);
  await page.locator('#copy-add-photo').waitFor();
  const count = state.writes.length;
  await openAddPhoto(page);await page.getByLabel('Photo file', { exact: true }).setInputFiles({ name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) });
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'between 1 byte and 15 MB' }).waitFor();
  assert.equal(state.writes.length, count);
  await openAddPhoto(page);await page.getByLabel('Photo file', { exact: true }).setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Invalid image' }).waitFor();
  assert.equal(state.copies.length, 1); assert.equal(await page.getByLabel('Photo file', { exact: true }).evaluate(input => input.files[0].name), 'bad.png');
});

test('aborted detail/search reads cannot overwrite a newer selection, and inventory paginates', async t => {
  const copies = [copy(1, 'Old record'), copy(2, 'New record'), ...Array.from({ length: 20 }, (_, index) => copy(index + 3, `Other copy ${index}`))];
  const { page } = await fixture(t, { copies });
  await page.getByRole('button', { name: 'Open Old record', exact: true }).click();
  await open(page, 'New record');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#record-title').innerText(), 'New record');
  await page.getByLabel('Find a copy', { exact: true }).fill('Old'); await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Find a copy', { exact: true }).fill('New'); await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: 'Open New record', exact: true }).waitFor();
  await page.waitForTimeout(500); assert.equal(await page.getByRole('button', { name: 'Open Old record', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByRole('navigation', { name: 'Inventory pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('navigation', { name: 'Inventory pages', exact: true }).getByText('Page 2', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open Other copy 19', exact: true }).waitFor();
  assert.ok(await page.getByRole('navigation', { name: 'Inventory pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).isDisabled());
});

test('storage conflicts require reload; location and history pages are not silently truncated', async t => {
  const places = Array.from({ length: 102 }, (_, index) => ({ id: id(index + 1000), name: `Place ${index}`, parent_id: null }));
  const item = copy(1, 'Stored find', { storage_location_id: places[101].id });
  const movements = Array.from({ length: 12 }, (_, index) => ({ id: id(index + 700), before_location_id: null, after_location_id: places[0].id, after_revision: index + 1, created_at: item.created_at }));
  const { page, state } = await fixture(t, { copies: [item], locations: places, moves: { [item.id]: movements }, conflict: true });
  await open(page, 'Stored find', '', {edit:false});
  assert.equal(await page.getByLabel('Location', { exact: true }).inputValue(), places[101].id);
  await openMove(page);await page.getByRole('button', { name: 'Load more locations', exact: true }).click();
  await page.getByRole('button', { name: 'Load more locations', exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.getByLabel('Location', { exact: true }).locator('option').count(), 103);
  await openDisclosure(page,'Movement history · 10+ recorded');
  await page.getByRole('button', { name: 'Load more movements', exact: true }).click();
  await page.getByText('Movement history · 12 recorded', { exact: true }).waitFor();
  await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption(places[0].id);
  await page.getByRole('alert').filter({ hasText: 'changed elsewhere' }).waitFor();
  assert.ok(await page.getByLabel('Location', { exact: true }).isDisabled()); assert.equal(state.writes.length, 1);
  await reloadCopy(page,{edit:false});
  await page.getByLabel('Location', { exact: true }).waitFor();
  await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption(places[0].id);
  await page.getByRole('status').filter({ hasText: 'Added to Place 0.' }).waitFor();
  assert.equal(state.writes[1].body.expected_storage_revision, 1);
});


test('storage selection saves once, confirms the box nearby, and keeps confirmed saves after history failure', async t => {
  const item = copy(1, 'Auto-save trial');
  const place = { id: id(1000), name: 'Comic box B', parent_id: null };
  const { page, state } = await fixture(t, { copies: [item], locations: [place] });
  await open(page, item.title, '', {edit:false});
  const location = page.getByLabel('Location', { exact: true });await openMove(page);
  assert.equal(await page.getByRole('button', { name: 'Save location', exact: true }).count(), 0);
  assert.equal(state.writes.length, 0, 'Loading a copy must not save');
  await location.selectOption('');
  assert.equal(state.writes.length, 0, 'Choosing the current location must not save');
  state.failHistory = true;
  await location.selectOption(place.id);
  await page.getByRole('status').filter({ hasText: 'Saving location…' }).waitFor();
  assert.ok(await location.isDisabled(), 'Only one save may be in flight');
  await page.getByRole('status').filter({ hasText: 'Added to Comic box B.' }).waitFor();
  await page.getByRole('alert').filter({ hasText: 'history could not be refreshed' }).waitFor();
  assert.equal(await location.inputValue(), place.id);
  assert.equal(state.writes.length, 1);
  assert.equal(state.writes[0].body.expected_storage_revision, 0);
  assert.equal(state.moves[item.id].length, 1);
  state.failHistory = false;
  await reloadCopy(page,{edit:false});await openMove(page);
  await location.waitFor();
  assert.equal(await location.inputValue(), place.id);
  assert.equal(state.writes.length, 1, 'Reloading must not retry a confirmed save');
  if (process.env.RELICRAT_SCREENSHOTS) {
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await location.selectOption('');
    await page.getByRole('status').filter({ hasText: 'Copy is now unassigned.' }).waitFor();
    await location.selectOption(place.id);
    await page.getByRole('status').filter({ hasText: 'Added to Comic box B.' }).waitFor();
    await page.screenshot({ path: `${output}/storage-desktop.png`, fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${output}/storage-mobile.png`, fullPage: true, animations: 'disabled' });
  }
});

for (const failure of ['validation', 'uncertain']) test(`storage ${failure} failure preserves the confirmed selection and never retries automatically`, async t => {
  const places = [{ id: id(1000), name: 'Box A', parent_id: null }, { id: id(1001), name: 'Box B', parent_id: null }];
  const item = copy(1, 'Failed move', { storage_location_id: places[0].id });
  const { page, state } = await fixture(t, { copies: [item], locations: places, failMove: failure });
  await open(page, item.title, '', {edit:false});
  const location = page.getByLabel('Location', { exact: true });await openMove(page);
  await location.selectOption(places[1].id);
  await page.getByRole('alert').filter({ hasText: failure === 'validation' ? 'Synthetic location rejected' : 'Save could not be confirmed' }).first().waitFor();
  assert.equal(await location.inputValue(), places[0].id, 'Do not display an unconfirmed move as saved');
  assert.equal(await page.getByRole('status').filter({ hasText: 'Added to Box B.' }).count(), 0);
  assert.equal(state.writes.length, 1);
  assert.equal(await location.isDisabled(), failure === 'uncertain');
  state.failMove = '';
  if (failure === 'uncertain') {
    await reloadCopy(page,{edit:false});
    await location.waitFor();
    assert.equal(await location.inputValue(), places[1].id, 'Reload reconciles the actual committed move');
    assert.equal(state.writes.length, 1);
  } else {
    await location.selectOption(places[1].id);
    await page.getByRole('status').filter({ hasText: 'Added to Box B.' }).waitFor();
    assert.equal(state.writes.length, 2, 'A rejected save may be explicitly tried again');
  }
});

test('unreadable/network errors and long untrusted text stay safe and keyboard accessible', async t => {
  const { page, state } = await fixture(t, { failList: 'invalid' });
  await page.getByRole('alert').filter({ hasText: 'unreadable response' }).waitFor();
  state.failList = 'network';
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('alert').filter({ hasText: 'Cannot reach the inventory' }).waitFor();
  state.failList = false;
  const title = '<img src=x onerror="alert(1)"> ' + 'Long'.repeat(110);
  state.copies = [copy(1, title)];
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await open(page, title);
  assert.equal(await page.locator('.inventory-list img').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.waitForFunction(name=>document.activeElement?.getAttribute('aria-label')===name,'Open '+title);
  await reviewItem(page);await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).focus(); await page.keyboard.press('Tab');await page.keyboard.press('Tab');
  const notesField=page.getByRole('form',{name:'Add an item',exact:true}).getByLabel('Notes (optional)',{exact:true});
  assert.ok(await notesField.evaluate(input=>input===document.activeElement));
  assert.notEqual(await notesField.evaluate(input=>getComputedStyle(input).outlineStyle),'none');
});

test('a saved copy edits its existing title and edition in one form without catalog setup', async t => {
  const original = copy(1, 'Harbor Lights - blue vinyl', { storage_location_id: id(1000) });
  const photo = { id: id(500), owned_copy_id: original.id, content_type: 'image/png', byte_size: png.length };
  const before = structuredClone(original);
  const { page, state } = await fixture(t, { copies: [original], locations: [{ id: id(1000), name: 'Shelf', parent_id: null }], photos: { [original.id]: [photo] } });
  await open(page, original.title);
  await editCopy(page);const form = page.getByRole('form', { name: 'Edit copy details', exact: true });
  assert.equal(await form.getByLabel('Title', { exact: true }).inputValue(), before.title);
  await form.getByLabel('Edition', { exact: true }).fill('Blue vinyl');
  assert.equal(await page.getByText('Find a collectible', { exact: true }).isVisible(), false);
  assert.equal(state.reads.filter(path => path.startsWith('catalog/')).length, 0);
  if (process.env.RELICRAT_SCREENSHOTS) {
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await page.screenshot({ path: `${output}/copy-desktop.png`, fullPage: true, animations: 'disabled' });
    await page.locator('.copy-details-form').screenshot({ path: `${output}/copy-form.png`, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${output}/copy-mobile.png`, fullPage: true, animations: 'disabled' });
  }
  await form.getByRole('button', { name: 'Save changes', exact: true }).dblclick();
  await page.getByRole('status').filter({ hasText: 'Changes saved.' }).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  assert.equal(state.writes.length, 1); assert.equal(state.writes[0].path, `inventory/${original.id}/details`);
  assert.equal(state.copies[0].title, before.title); assert.equal(state.copies[0].edition_label, 'Blue vinyl');
  for (const key of ['id', 'created_at', 'catalog_item_id', 'release_id', 'identification_revision', 'storage_location_id', 'storage_revision', 'ownership_status']) assert.equal(state.copies[0][key], before[key]);
  assert.deepEqual(state.photos[original.id], [photo]);
  await form.getByLabel('Title', { exact: true }).fill('Harbor Lights');
  await form.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('heading', { name: 'Harbor Lights', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open Harbor Lights · Blue vinyl', exact: true }).waitFor();
  assert.equal(state.copies.length, 1); assert.equal(state.edits[original.id].length, 2);
  await openDisclosure(page,'Copy edit history');
  await page.getByText(`${before.title} to Harbor Lights`, { exact: true }).waitFor();
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies'); await open(page, 'Harbor Lights', 'Blue vinyl');
  assert.equal(await page.getByRole('form', { name: 'Edit copy details', exact: true }).getByLabel('Edition', { exact: true }).inputValue(), 'Blue vinyl');
  assert.equal(state.writes.length, 2, 'Reload must not repeat either save');
});

for (const failure of ['validation', 'conflict', 'uncertain']) test(`copy edit ${failure} retains the record and requires an explicit next action`, async t => {
  const original = copy(1, 'Original saved copy', { edition_label: 'Blue vinyl' });
  const { page, state } = await fixture(t, { copies: [original], failDetails: failure === 'validation' ? 'validation' : '', detailsConflict: failure === 'conflict', uncertainDetails: failure === 'uncertain' });
  await open(page, original.title, 'Blue vinyl');
  await editCopy(page);const form = page.getByRole('form', { name: 'Edit copy details', exact: true });
  await form.getByLabel('Title', { exact: true }).fill('Changed copy');
  await form.getByLabel('Edition', { exact: true }).fill('Copper cover');
  await form.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: failure === 'validation' ? 'Synthetic copy edit rejected' : failure === 'conflict' ? 'changed elsewhere' : 'Save could not be confirmed' }).first().waitFor();
  assert.equal(state.writes.length, 1);
  assert.equal(await form.getByLabel('Title', { exact: true }).isDisabled(), failure !== 'validation');
  assert.equal(await page.getByRole('status').filter({ hasText: 'Changes saved.' }).count(), 0);
  if (failure !== 'validation') assert.equal(await page.getByText('Unsaved changes to this copy.', { exact: true }).count(), 0, 'Uncertain outcomes must not claim the changes were not saved');
  state.failDetails = ''; state.uncertainDetails = false;
  if (failure !== 'validation') {
    await reloadCopy(page);
    await form.getByLabel('Title', { exact: true }).waitFor();
    assert.equal(await form.getByLabel('Title', { exact: true }).inputValue(), failure === 'uncertain' ? 'Changed copy' : 'Original saved copy');
    assert.equal(state.writes.length, 1, 'Reload must not retry the save');
  }
});

test('a matched edition remains intact when only the copy title changes', async t => {
  const item = { id: id(4000), category_id: id(3000), canonical_name: 'Shared album' };
  const release = { id: id(5000), catalog_item_id: item.id, name: 'First pressing' };
  const original = copy(1, 'My album', { catalog_item_id: item.id, release_id: release.id, identification_status: 'identified' });
  const { page, state } = await fixture(t, { copies: [original], items: [item], releases: [release] });
  await open(page, original.title);
  await editCopy(page);const form = page.getByRole('form', { name: 'Edit copy details', exact: true });
  await form.getByLabel('Title', { exact: true }).fill('My annotated album');
  assert.equal(await form.getByLabel('Edition', { exact: true }).inputValue(), release.name);
  await form.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Changes saved.' }).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  assert.equal(state.writes[0].body.edition_label, null);
  assert.equal(state.copies[0].release_id, release.id); assert.equal(state.copies[0].catalog_item_id, item.id);
  await form.getByLabel('Edition', { exact: true }).fill('My handwritten blue label');
  await form.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor(); await page.getByRole('button',{name:'Edit details',exact:true}).click();
  await page.getByText('Your edition label is used for this copy. Shared catalog information is under More.', { exact: true }).waitFor();
  assert.equal(state.releases[0].name, release.name); assert.equal(state.copies[0].release_id, release.id);
});

test('unavailable matched edition cannot be saved as an empty copy label', async t => {
  const item = { id: id(4000), category_id: id(3000), canonical_name: 'Shared album' };
  const release = { id: id(5000), catalog_item_id: item.id, name: 'First pressing' };
  const original = copy(1, 'Saved album', { catalog_item_id: item.id, release_id: release.id });
  const { page, state } = await fixture(t, { copies: [original], items: [item], releases: [release], failEditionRead: true });
  await open(page, original.title);
  await page.getByRole('alert').filter({ hasText: 'Synthetic edition lookup unavailable' }).waitFor();
  await editCopy(page);const form = page.getByRole('form', { name: 'Edit copy details', exact: true });
  assert.ok(await form.getByLabel('Title', { exact: true }).isDisabled());
  assert.ok(await form.getByRole('button', { name: 'Save changes', exact: true }).isDisabled());
  assert.equal(state.writes.length, 0);
  state.failEditionRead = false;
  await page.getByRole('button', { name: 'Reload edition', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('#copy-edition').matches(':disabled'));
  assert.equal(await form.getByLabel('Edition', { exact: true }).inputValue(), release.name);
  assert.equal(state.writes.length, 0);
});

test('a delayed matched edition never overwrites the next physical copy', async t => {
  const item = { id: id(4000), category_id: id(3000), canonical_name: 'Shared album' };
  const release = { id: id(5000), catalog_item_id: item.id, name: 'Old matched edition' };
  const previous = copy(1, 'Previous album', { catalog_item_id: item.id, release_id: release.id });
  const next = copy(2, 'Next album', { edition_label: 'Black vinyl' });
  const { page, state } = await fixture(t, { copies: [previous, next], items: [item], releases: [release], slowEditionRead: true });
  await open(page, previous.title);
  await open(page, next.title, 'Black vinyl');
  await page.waitForTimeout(550);
  await editCopy(page);const form = page.getByRole('form', { name: 'Edit copy details', exact: true });
  assert.equal(await form.getByLabel('Title', { exact: true }).inputValue(), next.title);
  assert.equal(await form.getByLabel('Edition', { exact: true }).inputValue(), 'Black vinyl');
  assert.equal(state.writes.length, 0);
});

test('real browser preserves three physical copies across shared editions, photos and nested storage', { skip: process.env.RELICRAT_REAL_UI_TEST !== '1' }, async t => {
  const context = await browser.newContext(); t.after(() => context.close());
  await signIn(context);
  const page = await context.newPage(); await page.goto(base); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  const initial = await page.evaluate(() => fetch('/api/v1/inventory').then(response => response.json()));
  assert.deepEqual(initial, [], 'Refusing to write to a nonempty live inventory');
  await reviewItem(page);
  let title = 'Synthetic browser trial comic';
  await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).fill(title);
  await saveItem(page);
  await page.locator('#copy-add-photo').waitFor();
  await openAddPhoto(page);await page.getByLabel('Photo file', { exact: true }).setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await page.getByAltText(`Photo 1 of ${title}`).waitFor();
  const initialCopy = await page.evaluate(async () => (await (await fetch('/api/v1/inventory')).json())[0]);
  await editCopy(page);const copyForm = page.getByRole('form', { name: 'Edit copy details', exact: true });
  await copyForm.getByLabel('Title', { exact: true }).fill('Updated synthetic browser trial comic');
  await copyForm.getByLabel('Edition', { exact: true }).fill('My blue copy');
  await copyForm.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Changes saved.' }).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  title = 'Updated synthetic browser trial comic';
  const edited = await page.evaluate(() => fetch('/api/v1/inventory').then(response => response.json()));
  assert.equal(edited.length, 1); assert.equal(edited[0].id, initialCopy.id); assert.equal(edited[0].created_at, initialCopy.created_at); assert.equal(edited[0].edition_label, 'My blue copy');
  assert.equal(edited[0].details_revision, 1); assert.equal(edited[0].catalog_item_id, null);
  assert.deepEqual(await page.evaluate(() => fetch('/api/v1/catalog/items').then(response => response.json())), [], 'Copy edits must not create catalog records');
  await openMove(page);await openDisclosure(page,'Create a storage location');
  await page.getByLabel('Location name', { exact: true }).fill('Synthetic study');
  await page.getByRole('button', { name: 'Create location', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'created. Choose it under Location' }).waitFor();
  const room = await page.getByLabel('Location', { exact: true }).locator('option').filter({ hasText: /Synthetic study/ }).getAttribute('value');
  assert.ok(room);
  await page.getByLabel('Location name', { exact: true }).fill('Synthetic box');
  await page.getByLabel('Inside another location', { exact: true }).selectOption(room);
  await page.getByRole('button', { name: 'Create location', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#location-name').value === '');
  const box = await page.getByLabel('Location', { exact: true }).locator('option').filter({ hasText: /Synthetic study \/ Synthetic box/ }).getAttribute('value');
  assert.ok(box);
  await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption(box);
  await page.getByRole('status').filter({ hasText: 'Added to Synthetic study / Synthetic box.' }).waitFor();
  const saved = await page.evaluate(() => fetch('/api/v1/inventory').then(response => response.json())); assert.equal(saved.length, 1);
  const cid = saved[0].id;
  await catalog(page);
  await page.locator('summary').filter({ hasText: /^Can’t find it\? Add a collectible$/ }).click();
  await page.getByLabel('New category name', { exact: true }).fill('Synthetic comics');
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Category added.' }).waitFor();
  await page.getByLabel('Collectible name', { exact: true }).fill('Synthetic Canonical Hero #1');
  await page.getByRole('button', { name: 'Add collectible', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Collectible added.' }).waitFor();
  await page.locator('summary').filter({ hasText: /^Add an edition or variant/ }).click();
  await page.getByLabel('Edition or variant name', { exact: true }).fill('Synthetic first printing');
  await page.getByRole('button', { name: 'Add edition', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Edition added and selected.' }).waitFor();
  const unlinked = await page.evaluate(cid => fetch(`/api/v1/inventory/${cid}`).then(r => r.json()), cid);
  assert.equal(unlinked.catalog_item_id, null);
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Catalog match saved.' }).waitFor();
  await page.getByLabel('Edition or variant', { exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.current-identification')?.textContent.includes('Edition not specified'));
  const reconciled = await page.evaluate(cid => fetch(`/api/v1/inventory/${cid}`).then(r => r.json()), cid);
  assert.equal(reconciled.id, cid); assert.equal(reconciled.identification_revision, 2); assert.equal(reconciled.release_id, null);
  assert.equal(reconciled.storage_location_id, saved[0].storage_location_id);
  const identifications = await page.evaluate(cid => fetch(`/api/v1/inventory/${cid}/reconciliations`).then(r => r.json()), cid);
  assert.equal(identifications.length, 2); assert.ok(identifications[1].before_release_id);
  await page.getByLabel('Find a copy', { exact: true }).fill('Canonical Hero'); await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('button', { name: `Open ${title} · My blue copy`, exact: true }).waitFor();
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies'); await open(page, title, 'My blue copy');
  const photos = await page.evaluate(cid => fetch(`/api/v1/inventory/${cid}/photos`).then(response => response.json()), cid);
  const bytes = await page.evaluate(async ({ cid, photo }) => [...new Uint8Array(await (await fetch(`/api/v1/inventory/${cid}/photos/${photo}`)).arrayBuffer())], { cid, photo: photos[0].id });
  assert.deepEqual(Buffer.from(bytes), png);
  const moves = await page.evaluate(cid => fetch(`/api/v1/inventory/${cid}/locations`).then(response => response.json()), cid);
  assert.equal(moves.length, 1); assert.equal(moves[0].after_revision, 1);

  // Replay the hands-on trial: two copies of one edition plus a variant must
  // retain independent photos, locations and history under one catalog item.
  const firstEdition = identifications[1].before_release_id;
  await catalog(page);
  await page.getByLabel('Edition or variant', { exact: true }).selectOption(firstEdition);
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Catalog match saved.' }).waitFor();
  const added = [];
  for (const [index, copyTitle] of ['Synthetic second physical copy', 'Synthetic variant physical copy'].entries()) {
    await reviewItem(page);
    await page.getByRole('form', { name: 'Add an item', exact: true }).getByLabel('Title', { exact: true }).fill(copyTitle);
    await page.getByLabel('Notes (optional)', { exact: true }).fill(`Three-copy regression: physical object ${index + 2}`);
    await saveItem(page);
    await page.getByRole('heading', { name: copyTitle, exact: true }).waitFor();
    const created = await page.evaluate(async title => (await (await fetch('/api/v1/inventory')).json()).find(item => item.title === title), copyTitle);
    assert.ok(created?.id); added.push(created);
    await openAddPhoto(page);await page.getByLabel('Photo file', { exact: true }).setInputFiles({ name: `copy-${index + 2}.png`, mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
    await page.getByAltText(`Photo 1 of ${copyTitle}`).waitFor();
    await catalog(page);
    await page.getByRole('radio', { name: /Synthetic Canonical Hero #1/ }).check();
    if (index === 0) {
      await page.getByLabel('Edition or variant', { exact: true }).selectOption(firstEdition);
    } else {
      await page.locator('summary').filter({ hasText: /^Add an edition or variant/ }).click();
      await page.getByLabel('Edition or variant name', { exact: true }).fill('Synthetic copper variant');
      await page.getByRole('button', { name: 'Add edition', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Edition added and selected.' }).waitFor();
    }
    await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Catalog match saved.' }).waitFor();
    await openMove(page);await page.getByLabel('Location', { exact: true }).selectOption(index === 0 ? room : box);
    await page.getByRole('status').filter({ hasText: index === 0 ? 'Added to Synthetic study.' : 'Added to Synthetic study / Synthetic box.' }).waitFor();
  }
  await page.getByLabel('Find a copy', { exact: true }).fill('Synthetic Canonical Hero #1');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  for (const copyTitle of [title, ...added.map(item => item.title)]) await page.getByRole('button', { name: `Open ${copyTitle}${copyTitle === title ? ' · My blue copy' : ''}`, exact: true }).waitFor();
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  const final = await page.evaluate(async () => {
    const records = await (await fetch('/api/v1/inventory?q=Synthetic%20Canonical%20Hero%20%231')).json();
    return Promise.all(records.map(async record => {
      const images = await (await fetch(`/api/v1/inventory/${record.id}/photos`)).json();
      const moves = await (await fetch(`/api/v1/inventory/${record.id}/locations`)).json();
      const history = await (await fetch(`/api/v1/inventory/${record.id}/reconciliations`)).json();
      const bytes = [...new Uint8Array(await (await fetch(`/api/v1/inventory/${record.id}/photos/${images[0].id}`)).arrayBuffer())];
      const edits = await (await fetch(`/api/v1/inventory/${record.id}/detail-history`)).json();
      return { record, images, moves, history, edits, bytes };
    }));
  });
  const allCopies = await (await context.request.get(`${base}/api/v1/inventory`)).json();
  assert.equal(allCopies.length, 3, 'Catalog/edition creation must not create extra ownership');
  assert.equal(final.length, 3);
  assert.deepEqual(new Set(final.map(item => item.record.id)), new Set([cid, ...added.map(item => item.id)]));
  assert.ok(final.every(item => item.record.catalog_item_id === reconciled.catalog_item_id));
  const original = final.find(item => item.record.id === cid);
  const second = final.find(item => item.record.id === added[0].id);
  const variant = final.find(item => item.record.id === added[1].id);
  assert.equal(original.record.edition_label, 'My blue copy'); assert.equal(original.record.details_revision, 1);
  assert.equal(original.edits.length, 1);
  assert.equal(original.record.release_id, firstEdition);
  assert.equal(second.record.release_id, firstEdition);
  assert.ok(variant.record.release_id && variant.record.release_id !== firstEdition);
  assert.equal(original.record.storage_location_id, box);
  assert.equal(second.record.storage_location_id, room);
  assert.equal(variant.record.storage_location_id, box);
  assert.equal(original.record.created_at, saved[0].created_at);
  assert.equal(original.images[0].id, photos[0].id);
  assert.deepEqual(original.moves, moves);
  assert.equal(original.history.length, 3);
  assert.equal(new Set(final.map(item => item.images[0].id)).size, 3);
  for (const item of final) {
    assert.equal(item.images.length, 1);
    assert.equal(item.images[0].owned_copy_id, item.record.id);
    assert.deepEqual(Buffer.from(item.bytes), png);
    assert.equal(item.moves.length, 1);
    assert.equal(item.record.ownership_status, 'owned');
    if (item !== original) {
      assert.equal(item.history.length, 1);
      assert.equal(item.record.created_at, added.find(copy => copy.id === item.record.id).created_at);
    }
  }
  const crossCopy = await context.request.get(`${base}/api/v1/inventory/${second.record.id}/photos/${original.images[0].id}`);
  assert.equal(crossCopy.status(), 404, 'A photo must not be accessible through another physical copy');
});

test('adding an edition stays beside its selector and waits for an explicit save to this copy', async t => {
  const item = { id: id(4000), category_id: id(3000), canonical_name: 'Synthetic Otter #1' };
  const original = copy(1, 'Copper cover copy', { storage_location_id: id(1000) });
  const { page, state } = await fixture(t, { copies: [original], items: [item], locations: [{ id: id(1000), name: 'Shelf', parent_id: null }] });
  await open(page, original.title);
  await catalog(page);
  await page.getByRole('radio', { name: /Synthetic Otter #1/ }).check();
  const details = page.getByRole('region', { name: 'Choose collectible details', exact: true });
  await details.getByText('Add an edition or variant', { exact: true }).click();
  await details.getByLabel('Edition or variant name', { exact: true }).fill('Copper cover');
  await details.getByLabel('Edition or variant name', { exact: true }).press('Enter');
  await page.getByRole('status').filter({ hasText: 'Edition added and selected.' }).waitFor();
  assert.equal(state.releases.length, 1);
  assert.ok(await details.getByLabel('Edition or variant name', { exact: true }).isHidden());
  assert.ok(await details.locator('summary').evaluate(summary => summary === document.activeElement), 'Keep keyboard focus on the collapsed edition control');
  assert.equal(state.writes.filter(write => write.path.endsWith('/reconcile')).length, 0);
  assert.equal(state.copies[0].catalog_item_id, null);
  await details.getByRole('status').filter({ hasText: 'Not saved to this copy yet: Synthetic Otter #1 · Copper cover' }).waitFor();
  assert.equal(await details.getByRole('button', { name: 'Save catalog match', exact: true }).count(), 1);
  assert.ok(await details.evaluate(region => {
    const add = region.querySelector('details');
    const save = region.querySelector('button[form="save-identification"]');
    return !!(add.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING);
  }));
  if (process.env.RELICRAT_SCREENSHOTS) {
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await page.screenshot({ path: `${output}/details-desktop.png`, fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${output}/details-mobile.png`, fullPage: true, animations: 'disabled' });
  }
  await details.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Catalog match saved.' }).waitFor();
  assert.equal(state.writes.filter(write => write.path.endsWith('/reconcile')).length, 1);
  assert.equal(state.copies.length, 1);
  assert.equal(state.copies[0].id, original.id);
  assert.equal(state.copies[0].release_id, state.releases[0].id);
  assert.equal(state.copies[0].storage_location_id, id(1000));
  assert.equal(await details.getByRole('status').filter({ hasText: 'Not saved to this copy yet:' }).count(), 0);
  assert.ok(await details.getByRole('button', { name: 'Save catalog match', exact: true }).isDisabled());
});

test('long collectible details wrap safely on desktop, tablet, phone and enlarged text', async t => {
  const item = { id: id(4000), category_id: id(3000), canonical_name: 'Collectible'.repeat(40) + '<img src=x>' };
  const edition = { id: id(5000), catalog_item_id: item.id, name: 'Copper'.repeat(70) };
  const { page, state } = await fixture(t, { copies: [copy(1, 'Long collectible details')], items: [item], releases: [edition] });
  await open(page, 'Long collectible details'); await catalog(page);
  await page.getByRole('radio').check();
  await page.getByLabel('Edition or variant', { exact: true }).selectOption(edition.id);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow with doubled text size');
  assert.equal(await page.locator('.collectible-details img').count(), 0);
  assert.equal(state.writes.length, 0, 'Reading and selecting details must not save');
});

test('catalog creation stays separate from ownership; identification and release removal retain the copy', async t => {
  const original = copy(1, 'Synthetic mystery', { storage_location_id: id(1000), storage_revision: 2 });
  const { page, state } = await fixture(t, { copies: [original], locations: [{ id: id(1000), name: 'Shelf', parent_id: null }] });
  await open(page, 'Synthetic mystery');
  await catalog(page);
  await page.locator('summary').filter({ hasText: /^Can’t find it\? Add a collectible$/ }).click();
  await page.getByLabel('New category name', { exact: true }).fill('Synthetic comics');
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Category added.' }).waitFor();
  await page.getByLabel('Collectible name', { exact: true }).fill('Synthetic Hero #1');
  await page.getByRole('button', { name: 'Add collectible', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Collectible added.' }).waitFor();
  await page.locator('summary').filter({ hasText: /^Add an edition or variant/ }).click();
  await page.getByLabel('Edition or variant name', { exact: true }).fill('First printing');
  await page.getByRole('button', { name: 'Add edition', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Edition added and selected.' }).waitFor();
  assert.equal(state.copies.length, 1); assert.equal(state.copies[0].catalog_item_id, null);
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  assert.ok(await page.getByRole('button', { name: 'Save catalog match', exact: true }).isDisabled());
  await page.getByRole('status').filter({ hasText: 'Catalog match saved.' }).waitFor();
  assert.equal(state.writes.filter(write => write.path.endsWith('/reconcile')).length, 1);
  await page.getByLabel('Edition or variant', { exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.current-identification')?.textContent.includes('Edition not specified'));
  assert.equal(state.copies[0].id, original.id); assert.equal(state.copies[0].storage_revision, 2);
  assert.equal(state.copies[0].identification_revision, 2); assert.equal(state.copies[0].release_id, null);
  assert.equal(state.identifications[original.id].length, 2);
  if (process.env.RELICRAT_SCREENSHOTS) {
    await page.locator('.identification details').evaluateAll(nodes => nodes.forEach(node => { node.open = false; }));
    await page.getByLabel('Find a collectible', { exact: true }).fill('Hero');
    await page.getByRole('button', { name: 'Search collectibles', exact: true }).click();
    await page.getByRole('radio', { name: /Synthetic Hero/ }).waitFor();
    await page.getByText('Match history', { exact: true }).click();
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await page.evaluate(async () => { document.activeElement?.blur(); window.scrollTo(0, 0); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    await page.screenshot({ path: `${output}/desktop.png`, fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(async () => { document.activeElement?.blur(); window.scrollTo(0, 0); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    await page.screenshot({ path: `${output}/mobile.png`, fullPage: true, animations: 'disabled' });
  }
});

test('catalog paging, selected release beyond page one, stale revisions and uncertain writes require review', async t => {
  const items = Array.from({ length: 22 }, (_, index) => ({ id: id(4000 + index), category_id: id(3000), canonical_name: `Catalog ${index}` }));
  const releases = Array.from({ length: 22 }, (_, index) => ({ id: id(5000 + index), catalog_item_id: items[21].id, name: `Edition ${index}` }));
  const original = copy(1, 'Identified trial', { catalog_item_id: items[21].id, release_id: releases[21].id, identification_status: 'identified' });
  const { page, state } = await fixture(t, { copies: [original], items, releases, identificationConflict: true });
  await open(page, 'Identified trial'); await catalog(page);
  await catalog(page);
  await page.getByLabel('Edition or variant', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Edition or variant', { exact: true }).inputValue(), releases[21].id);
  await page.getByRole('navigation', { name: 'Collectible pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByRole('radio', { name: /Catalog 21/ }).waitFor();
  assert.ok(await page.getByRole('radio', { name: /Catalog 21/ }).isChecked());
  await page.getByRole('navigation', { name: 'Edition pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByLabel('Edition or variant', { exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'This copy changed elsewhere' }).waitFor();
  await openAddPhoto(page);assert.ok(await page.getByRole('button', { name: 'Upload photo', exact: true }).isDisabled());
  await reloadCopy(page);
  await catalog(page);
  await page.getByLabel('Edition or variant', { exact: true }).waitFor();
  await page.getByLabel('Edition or variant', { exact: true }).selectOption('');
  state.uncertainIdentification = true;
  await page.getByRole('button', { name: 'Save catalog match', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Save could not be confirmed' }).first().waitFor();
  assert.ok(await page.getByRole('button', { name: 'Save catalog match', exact: true }).isDisabled());
  assert.equal(state.writes.filter(write => write.path.endsWith('/reconcile')).length, 2);
  await reloadCopy(page);
  await catalog(page);
  await page.getByText('Edition not specified', { exact: false }).first().waitFor();
  await catalog(page);
  await page.getByLabel('Edition or variant', { exact: true }).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Save catalog match', exact: true }).isDisabled());
});

test('obsolete catalog searches are cancelled and changing catalog clears the selected release', async t => {
  const items = [{ id: id(4000), category_id: id(3000), canonical_name: 'Old catalog' }, { id: id(4001), category_id: id(3000), canonical_name: 'New catalog <img src=x>' }];
  const releases = [{ id: id(5000), catalog_item_id: items[0].id, name: 'Old edition' }];
  const { page } = await fixture(t, { copies: [copy(1, 'Race trial', { catalog_item_id: items[0].id, release_id: releases[0].id })], items, releases });
  await open(page, 'Race trial'); await catalog(page);
  await page.getByLabel('Find a collectible', { exact: true }).fill('Old catalog');
  await page.getByRole('button', { name: 'Search collectibles', exact: true }).click();
  await page.getByLabel('Find a collectible', { exact: true }).fill('New catalog');
  await page.getByRole('button', { name: 'Search collectibles', exact: true }).click();
  await page.getByRole('radio', { name: /New catalog/ }).check();
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole('radio', { name: /Old catalog/ }).count(), 0);
  assert.equal(await page.getByLabel('Edition or variant', { exact: true }).inputValue(), '');
  assert.equal(await page.locator('.catalog-results img').count(), 0);
});

test('private owner login blocks guests, protects photos, and logout invalidates captured cookies', async t => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
  t.after(() => context.close());
  const page = await context.newPage(); await page.goto(base);
  await page.waitForURL('**/login');
  assert.equal(await page.getByRole('form', { name: 'Add an item', exact: true }).count(), 0);
  for (const path of ['inventory', 'catalog/items', 'storage-locations']) assert.equal((await context.request.get(`${base}/api/v1/${path}`)).status(), 401);
  await page.getByLabel('Owner password', { exact: true }).fill('incorrect-synthetic-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Password not recognized' }).waitFor();
  if (process.env.RELICRAT_SCREENSHOTS) {
    const output = resolve(process.env.RELICRAT_SCREENSHOTS); await mkdir(output, { recursive: true });
    await page.screenshot({ path: `${output}/login-desktop.png`, fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${output}/login-mobile.png`, fullPage: true, animations: 'disabled' });
  }
  await page.getByLabel('Owner password', { exact: true }).fill(ownerPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(base+'/'); await showIntake(page);await page.getByRole('form', { name: 'Add an item', exact: true }).waitFor();await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  assert.equal(new URL(page.url()).pathname, '/');
  const cookies = await context.cookies();
  const session = cookies.find(cookie => cookie.name === 'relicrat_loopback_session');
  assert.ok(session?.httpOnly); assert.equal(session.sameSite, 'Strict');
  assert.ok(!(await page.evaluate(() => document.cookie)).includes(session.value));
  const signed = await context.request.get(base);
  assert.match(signed.headers()['cache-control'], /no-store/);
  const blocked = await context.request.post(`${base}/api/v1/inventory`, { data: { title: 'Must not exist' }, headers: { Origin: 'https://evil.test' } });
  assert.equal(blocked.status(), 403);
  const copies = await (await context.request.get(`${base}/api/v1/inventory`)).json();
  if (copies.length) {
    const cid = copies[0].id;
    const photos = await (await context.request.get(`${base}/api/v1/inventory/${cid}/photos`)).json();
    if (photos.length) {
      const guest = await browser.newContext(); t.after(() => guest.close());
      const path = `${base}/api/v1/inventory/${cid}/photos/${photos[0].id}`;
      assert.equal((await guest.request.get(path)).status(), 401);
      assert.equal((await context.request.get(path)).status(), 200);
    }
  }
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies'); await moreTab(page).waitFor();
  await moreTab(page).click();await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.waitForURL('**/login');
  const replay = await browser.newContext(); t.after(() => replay.close()); await replay.addCookies(cookies);
  assert.equal((await replay.request.get(`${base}/api/v1/inventory`)).status(), 401);
  await page.goto(base); await page.waitForURL('**/login');
  assert.equal(await page.getByRole('form', { name: 'Add an item', exact: true }).count(), 0);
});

const freshSettings = () => ({status:'not_started',records_enabled:false,default_type:'other',record_fields:['artist','format','edition','notes'],revision:0});
// Unfinished setup is the first choice in Manage collections.
async function openSetup(page) {
  await moreTab(page).click();await page.getByRole('button',{name:'Manage collections',exact:true}).click();
  await page.getByRole('button',{name:'Set up your collection',exact:true}).click();
}
async function saveSetup(page) {
  await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Your collection is set up.'}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
}
async function startRecordSetup(page) {
  await openSetup(page);
  await page.getByRole('checkbox',{name:'Albums',exact:true}).check();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
}

test('Records setup previews without ownership writes and saves durable choices; title alone creates a record',async t=>{
  const {page,state}=await fixture(t,{settings:freshSettings()});
  await startRecordSetup(page);
  await page.getByRole('checkbox',{name:'Notes',exact:true}).uncheck();
  if(process.env.RELICRAT_SCREENSHOTS) {
    const output=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(output,{recursive:true});
    await page.getByRole('region', { name: 'Collection setup', exact: true }).screenshot({path:`${output}/fields-desktop.png`});
    await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('region', { name: 'Collection setup', exact: true }).screenshot({path:`${output}/fields-mobile.png`});
    await page.setViewportSize({width:1440,height:1050});
  }
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'Preview your entry form',exact:true}).waitFor();
  assert.equal(state.writes.length,0);
  await page.getByRole('button',{name:'Previous step',exact:true}).click();
  assert.equal(await page.getByRole('checkbox',{name:'Notes',exact:true}).isChecked(),false);
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  if(process.env.RELICRAT_SCREENSHOTS) {
    const output=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(output,{recursive:true});
    await page.getByRole('region', { name: 'Collection setup', exact: true }).screenshot({path:`${output}/setup-desktop.png`});
    await page.setViewportSize({width:390,height:844});await page.getByRole('region', { name: 'Collection setup', exact: true }).screenshot({path:`${output}/setup-mobile.png`});
    await page.setViewportSize({width:1440,height:1050});
  }
  await saveSetup(page);
  const intake=page.getByRole('form',{name:'Add an item',exact:true});
  await intake.getByLabel('Album title',{exact:true}).waitFor();
  assert.equal(await intake.getByLabel('Notes (optional)',{exact:true}).count(),0);
  assert.equal(state.settings.default_type,'record');assert.equal(state.copies.length,0);
  await intake.getByLabel('Album title',{exact:true}).fill('Synthetic title only');
  await saveItem(page,true);
  await page.getByRole('heading',{name:'Synthetic title only',exact:true}).waitFor();
  assert.equal(state.copies.length,1);assert.equal(state.copies[0].collection_type,'record');assert.deepEqual(state.copies[0].record_details,{});
  assert.equal(state.writes.filter(w=>w.path==='inventory').length,1);assert.equal(state.items.length,0);
  if(process.env.RELICRAT_SCREENSHOTS) await intake.screenshot({path:`${resolve(process.env.RELICRAT_SCREENSHOTS)}/records-entry.png`});
});

test('skip and cancel preserve generic entry; changing a nonempty draft requires review',async t=>{
  const {page,state}=await fixture(t,{settings:freshSettings()});
  await startRecordSetup(page);await page.getByRole('button',{name:'Cancel setup',exact:true}).click();
  assert.equal(state.writes.length,0);
  await page.getByRole('button',{name:'Set up your collection',exact:true}).click();
  await page.getByRole('button',{name:'Skip for now',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Setup skipped.'}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  const intake=page.getByRole('form',{name:'Add an item',exact:true});
  await showIntake(page);await intake.getByLabel('Title',{exact:true}).fill('Keep this draft');
  page.once('dialog',dialog=>dialog.dismiss());await page.locator('#intake-destination').selectOption('record');
  assert.equal(await page.locator('#find-title').inputValue(),'Keep this draft');
  page.once('dialog',dialog=>dialog.accept());await page.locator('#intake-destination').selectOption('record');
  assert.equal(await intake.getByLabel('Album title',{exact:true}).inputValue(),'');
  assert.equal(state.copies.length,0);assert.equal(state.settings.default_type,'other');
});

test('hidden record fields keep saved values editable and searchable without rewriting the copy',async t=>{
  const item=copy(1,'Example album',{collection_type:'record',record_details:{artist:'Example band',format:'Vinyl'},description:null});
  const {page,state}=await fixture(t,{copies:[item],settings:{...freshSettings(),status:'configured',records_enabled:true,default_type:'record',record_fields:[]}});
  await page.getByRole('button',{name:'Open Example band — Example album',exact:true}).click();
  await editCopy(page);const editForm=page.getByRole('form',{name:'Edit copy details',exact:true});
  assert.equal(await editForm.getByLabel('Artist or band (optional)',{exact:true}).inputValue(),'Example band');
  assert.equal(await page.getByRole('form',{name:'Add an item',exact:true}).getByLabel('Artist or band (optional)',{exact:true}).count(),0);
  await editForm.getByLabel('Album title',{exact:true}).fill('Corrected album');
  await editForm.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('heading',{name:'Example band — Corrected album',exact:true}).waitFor();
  assert.deepEqual(state.copies[0].record_details,item.record_details);
  await page.getByLabel('Find a copy',{exact:true}).fill('Example band');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('button',{name:'Open Example band — Corrected album',exact:true}).waitFor();
  assert.equal(state.copies[0].id,item.id);
});

for(const failure of ['conflict','uncertain']) test(`setup ${failure} requires reload and never retries automatically`,async t=>{
  const {page,state}=await fixture(t,{settings:freshSettings(),failSettings:failure});
  await startRecordSetup(page);await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await page.getByRole('alert').filter({hasText:failure==='conflict'?'changed elsewhere':'Save could not be confirmed'}).waitFor();
  assert.equal(state.writes.filter(w=>w.path==='collection-settings').length,1);
  assert.equal(await page.getByRole('button',{name:'Save setup',exact:true}).isDisabled(),true);
  assert.equal(await page.getByText(/collection is set up|defaults saved/).count(),0);
  state.failSettings='';page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Reload settings',exact:true}).click();
  await page.waitForFunction(()=>{const setup=document.querySelector('#collection-editor fieldset');return setup&&!setup.disabled;});
  assert.equal(state.writes.filter(w=>w.path==='collection-settings').length,1);assert.equal(state.copies.length,0);
});

test('unavailable settings allow explicit generic entry without replacing preferences',async t=>{
  const {page,state}=await fixture(t,{failSettings:'read',quickIntake:true});
  await page.getByRole('button',{name:'Use generic entry',exact:true}).click();
  await reviewItem(page);
  const intake=page.getByRole('form',{name:'Add an item',exact:true});await showIntake(page);await intake.getByLabel('Title',{exact:true}).fill('Generic fallback');
  await saveItem(page);await page.getByRole('heading',{name:'Generic fallback',exact:true}).waitFor();
  assert.equal(state.writes.filter(w=>w.path==='collection-settings').length,0);assert.equal(state.copies[0].collection_type,'other');
});

test('real Records setup and artist search survive browser reload with a title-only option',{skip:!process.env.RELICRAT_REAL_UI_TEST},async t=>{
  const context=await browser.newContext();t.after(()=>context.close());await signIn(context);const page=await context.newPage();await page.goto(base); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await startRecordSetup(page);await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Save setup',exact:true}).click();
  const intake=await reviewItem(page);await intake.getByLabel('Album title',{exact:true}).fill('Synthetic setup album');
  await intake.getByLabel('Artist or band (optional)',{exact:true}).fill('Synthetic setup band');await intake.getByLabel('Format (optional)',{exact:true}).selectOption('Vinyl');
  await saveItem(page);await page.getByRole('heading',{name:'Synthetic setup band — Synthetic setup album',exact:true}).waitFor();
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');await reviewItem(page);await intake.getByLabel('Album title',{exact:true}).waitFor();
  await intake.getByLabel('Artist or band (optional)',{exact:true}).fill('Synthetic setup');
  await page.locator('#find-artist-suggestions option[value="Synthetic setup band"]').waitFor({state:'attached'});
  await intake.getByLabel('Artist or band (optional)',{exact:true}).fill('');
  await page.getByLabel('Find a copy',{exact:true}).fill('Synthetic setup band');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('button',{name:'Open Synthetic setup band — Synthetic setup album',exact:true}).click();
  await page.getByRole('heading',{name:'Synthetic setup band — Synthetic setup album',exact:true}).waitFor();
  await page.getByRole('button',{name:'Collection settings',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('checkbox',{name:'Artist or band',exact:true}).uncheck();await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Save setup',exact:true}).click();
  await intake.getByLabel('Artist or band (optional)',{exact:true}).waitFor({state:'detached'});
  assert.equal(await intake.getByLabel('Artist or band (optional)',{exact:true}).count(),0);
  await editCopy(page);assert.equal(await page.getByRole('form',{name:'Edit copy details',exact:true}).getByLabel('Artist or band (optional)',{exact:true}).inputValue(),'Synthetic setup band');
  await reviewItem(page);
  await intake.getByLabel('Album title',{exact:true}).fill('Synthetic title-only album');await saveItem(page);
  await page.getByRole('heading',{name:'Synthetic title-only album',exact:true}).waitFor();
});


test('bundled type definitions drive entry and setup labels, ordering and suggestions',async t=>{
  const configureTypes = definitions => {
    definitions.record.title.label='Record title';
    definitions.record.fields.find(field=>field.key==='artist').label='Performer';
    definitions.record.fields.find(field=>field.key==='format').suggested=false;
    definitions.record.fields.reverse();
    definitions.record.entry_order=['notes','title','edition','artist','format'];
  };
  const {page,state} = await fixture(t,{configureTypes,settings:{status:'not_started',records_enabled:false,default_type:'other',record_fields:['artist','format','edition','notes'],revision:0}});
  await page.goto(base); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await openSetup(page);
  await page.getByRole('checkbox',{name:'Albums',exact:true}).check();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('checkbox',{name:'Performer',exact:true}).waitFor();
  assert.equal(await page.getByRole('checkbox',{name:'Format',exact:true}).isChecked(),false);
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await saveSetup(page);
  await reviewItem(page);
  await page.getByLabel('Record title',{exact:true}).fill('Example album');
  await page.getByLabel('Performer (optional)',{exact:true}).fill('Example artist');
  assert.equal(await page.locator('#find-format').count(),0);
  assert.deepEqual(await page.getByRole('form',{name:'Add an item',exact:true}).locator('label').allTextContents(),['Record title','Performer (optional)','Notes (optional)','Edition or pressing (optional)']);
  await saveItem(page);
  await page.getByRole('button',{name:/Open Example artist/}).waitFor();
  assert.equal(state.copies[0].record_details.artist,'Example artist');
});


test('Record entry suggests saved artists, orders artist before title and accepts a custom format',async t=>{
  const {page,state}=await fixture(t,{copies:[copy(1,'Example album',{collection_type:'record',record_details:{artist:'Ramones'}})],settings:{...freshSettings(),status:'configured',records_enabled:true,default_type:'record'}});
  await reviewItem(page);const form=page.getByRole('form',{name:'Add an item',exact:true});
  await form.getByLabel('Artist or band (optional)',{exact:true}).fill('Ra');
  await page.locator('#find-artist-suggestions option[value="Ramones"]').waitFor({state:'attached'});
  assert.deepEqual((await form.locator('label').allTextContents()).slice(0,2),['Artist or band (optional)','Album title']);
  await form.getByLabel('Artist or band (optional)',{exact:true}).fill('Ramones');
  await form.getByLabel('Album title',{exact:true}).fill('Another example album');
  await form.getByLabel('Format (optional)',{exact:true}).selectOption('__other__');
  await form.getByLabel('Other format',{exact:true}).fill('Reel-to-reel');
  state.failCreate='validation';await saveItem(page);
  await page.getByRole('alert').filter({hasText:'Synthetic validation error'}).waitFor();
  assert.equal(await form.getByLabel('Other format',{exact:true}).inputValue(),'Reel-to-reel');
  state.failCreate='';await saveItem(page);
  await page.getByRole('heading',{name:'Ramones — Another example album',exact:true}).waitFor();
  assert.equal(state.copies[0].record_details.format,'Reel-to-reel');
  if(process.env.RELICRAT_SCREENSHOTS) {
    const output=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(output,{recursive:true});
    await page.getByRole('form',{name:'Edit copy details',exact:true}).screenshot({path:`${output}/record-controls-desktop.png`});
    await page.setViewportSize({width:390,height:844});await page.getByRole('form',{name:'Edit copy details',exact:true}).screenshot({path:`${output}/record-controls-mobile.png`});
    await page.setViewportSize({width:1440,height:1050});
  }
  await reviewItem(page);
  assert.equal(await form.getByLabel('Format (optional)',{exact:true}).inputValue(),'');
  await editCopy(page);const edit=page.getByRole('form',{name:'Edit copy details',exact:true});
  assert.equal(await edit.getByLabel('Other format',{exact:true}).inputValue(),'Reel-to-reel');
  await edit.getByLabel('Format (optional)',{exact:true}).selectOption('CD');
  await edit.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  assert.equal(state.copies[0].record_details.format,'CD');
});

test('unavailable artist suggestions keep typing and title-only saves available',async t=>{
  const {page,state}=await fixture(t,{failSuggestions:true,settings:{...freshSettings(),status:'configured',records_enabled:true,default_type:'record'}});
  await reviewItem(page);const form=page.getByRole('form',{name:'Add an item',exact:true});
  await form.getByLabel('Artist or band (optional)',{exact:true}).fill('A new artist');
  await form.getByRole('status').filter({hasText:'Suggestions unavailable'}).waitFor();
  assert.equal(await form.getByLabel('Artist or band (optional)',{exact:true}).inputValue(),'A new artist');
  await form.getByLabel('Artist or band (optional)',{exact:true}).fill('');
  await form.getByLabel('Album title',{exact:true}).fill('Only the album title');
  await saveItem(page);
  await page.getByRole('heading',{name:'Only the album title',exact:true}).waitFor();
  assert.deepEqual(state.copies[0].record_details,{});
});


test('an obsolete artist suggestion response cannot replace a newer query',async t=>{
  const {page}=await fixture(t,{slowSuggestions:true,copies:[copy(1,'One album',{collection_type:'record',record_details:{artist:'Ramones'}}),copy(2,'Another album',{collection_type:'record',record_details:{artist:'Mastodon'}})],settings:{...freshSettings(),status:'configured',records_enabled:true,default_type:'record'}});
  await reviewItem(page);const input=page.locator('#find-artist');
  const requested=page.waitForRequest(request=>request.url().includes('artist-suggestions?q=Ra'));
  await input.fill('Ra');await requested;await input.fill('Ma');
  await page.locator('#find-artist-suggestions option[value="Mastodon"]').waitFor({state:'attached'});
  await page.waitForTimeout(600);
  assert.deepEqual(await page.locator('#find-artist-suggestions option').evaluateAll(options=>options.map(option=>option.value)),['Mastodon']);
  assert.equal(await input.inputValue(),'Ma');
});

test('Album labels reach type selection and history while stored identities stay stable',async t=>{
  const item=copy(1,'Existing music item');
  const {page,state}=await fixture(t,{copies:[item]});
  await open(page,item.title);
  await editCopy(page);const form=page.getByRole('form',{name:'Edit copy details',exact:true});
  await form.getByLabel('Collection type',{exact:true}).selectOption({label:'Album'});
  await form.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  await openDisclosure(page,'Copy edit history');
  await page.getByText('Type: Other to Album',{exact:true}).waitFor();
  assert.equal(state.copies[0].collection_type,'record');
  assert.equal(state.edits[item.id][0].after_collection_type,'record');
});


test('Comics setup previews without writes; series-only and issue/publisher entry reuse the copy workflow',async t=>{
  const {page,state}=await fixture(t,{settings:{...freshSettings(),comics_enabled:false,comic_fields:['issue_number','publisher','edition','notes']}});
  await openSetup(page);
  await page.getByRole('checkbox',{name:'Comics',exact:true}).check();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  assert.equal(state.writes.length,0);
  await saveSetup(page);
  await reviewItem(page);const form=page.getByRole('form',{name:'Add an item',exact:true});
  await form.getByLabel('Series/title',{exact:true}).fill('Example heroes');
  await form.getByLabel('Issue number (optional)',{exact:true}).fill('001½');
  await form.getByLabel('Publisher (optional)',{exact:true}).fill('Example Press');
  await form.getByLabel('Edition or cover (optional)',{exact:true}).fill('Copper cover');
  if(process.env.RELICRAT_SCREENSHOTS){const output=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(output,{recursive:true});await form.screenshot({path:`${output}/comic-desktop.png`});await page.setViewportSize({width:390,height:844});await form.screenshot({path:`${output}/comic-mobile.png`});await page.setViewportSize({width:1440,height:1050});}
  await saveItem(page);
  await page.getByRole('heading',{name:'Example heroes #001½',exact:true}).waitFor();
  assert.equal(state.copies.length,1);assert.equal(state.items.length,0);
  await reviewItem(page);
  await form.getByLabel('Publisher (optional)',{exact:true}).fill('Ex');
  await page.locator('#find-publisher-suggestions option[value="Example Press"]').waitFor({state:'attached'});
  await form.getByLabel('Publisher (optional)',{exact:true}).fill('');
  await editCopy(page);const editor=page.getByRole('form',{name:'Edit copy details',exact:true});
  await editor.getByLabel('Issue number (optional)',{exact:true}).fill('Annual 1');
  await editor.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('heading',{name:'Example heroes #Annual 1',exact:true}).waitFor();await editCopy(page);
  await editor.getByLabel('Collection type',{exact:true}).selectOption('other');
  await editor.getByRole('button',{name:'Save changes',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();await page.getByRole('button',{name:'Edit details',exact:true}).click();
  assert.deepEqual(state.copies[0].comic_details,{issue_number:'Annual 1',publisher:'Example Press'});
  assert.equal(await editor.getByLabel('Publisher (optional)',{exact:true}).inputValue(),'Example Press');
  await reviewItem(page);await form.getByLabel('Series/title',{exact:true}).fill('Series title only');
  await saveItem(page);
  await page.getByRole('heading',{name:'Series title only',exact:true}).waitFor();
  assert.deepEqual(state.copies[0].comic_details,{});
});

test('real Comics persist issue publisher photo and storage across reload',{skip:!process.env.RELICRAT_REAL_UI_TEST},async t=>{
  const context=await browser.newContext();t.after(()=>context.close());await signIn(context);
  const title='Synthetic comic trial '+Date.now(); const display=title+' #423';
  const page=await context.newPage();await page.goto(base); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await page.getByRole('button',{name:'Collection settings',exact:true}).click();
  await page.getByRole('checkbox',{name:'Comics',exact:true}).check();
  await page.getByLabel('Start new finds as',{exact:true}).selectOption('comic');
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('button',{name:'Save setup',exact:true}).click();
  const intake=await reviewItem(page);
  await intake.getByLabel('Series/title',{exact:true}).fill(title);
  await intake.getByLabel('Issue number (optional)',{exact:true}).fill('423');
  await intake.getByLabel('Publisher (optional)',{exact:true}).fill('Synthetic Comic Press');
  await saveItem(page);
  await page.getByRole('heading',{name:display,exact:true}).waitFor();
  await openAddPhoto(page);await page.getByLabel('Photo file',{exact:true}).setInputFiles({name:'synthetic-comic.png',mimeType:'image/png',buffer:png});
  await page.getByRole('button',{name:'Upload photo',exact:true}).click();
  await page.getByAltText('Photo 1 of '+display).waitFor();
  await openMove(page);await openDisclosure(page,'Create a storage location');
  await page.getByLabel('Location name',{exact:true}).fill('Synthetic Comics box');
  await page.getByRole('button',{name:'Create location',exact:true}).click();
  await page.getByRole('status').filter({hasText:'created. Choose it under Location'}).waitFor();
  const box=await page.getByLabel('Location',{exact:true}).locator('option').filter({hasText:'Synthetic Comics box'}).getAttribute('value');
  await openMove(page);await page.getByLabel('Location',{exact:true}).selectOption(box);
  await page.getByRole('status').filter({hasText:'Added to Synthetic Comics box.'}).waitFor();
  const original=await page.evaluate(async title=> (await (await fetch('/api/v1/inventory?q='+encodeURIComponent(title))).json())[0],title);
  assert.deepEqual(original.comic_details,{issue_number:'423',publisher:'Synthetic Comic Press'});
  await page.reload(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await page.getByRole('button',{name:'Open '+display,exact:true}).click();
  await page.getByAltText('Photo 1 of '+display).waitFor();
  assert.equal(await page.getByLabel('Location',{exact:true}).inputValue(),box);
  await reviewItem(page);
  await intake.getByLabel('Publisher (optional)',{exact:true}).fill('Synthetic Comic');
  await page.locator('#find-publisher-suggestions option[value="Synthetic Comic Press"]').waitFor({state:'attached'});
  const restored=await page.evaluate(async id=>await (await fetch('/api/v1/inventory/'+id)).json(),original.id);
  assert.equal(restored.id,original.id);assert.equal(restored.storage_location_id,box);assert.deepEqual(restored.comic_details,original.comic_details);
});


test('password-manager autofill without input events can sign in; empty native validation sends nothing',async t=>{
  const context=await browser.newContext();t.after(()=>context.close());
  const page=await context.newPage();await page.goto(base+'/login');
  const requests=[];page.on('request',request=>{if(request.method()==='POST' && request.url().endsWith('/api/v1/auth/login'))requests.push(request);});
  const button=page.getByRole('button',{name:'Sign in',exact:true});
  assert.ok(await button.isEnabled());
  assert.equal(await page.getByRole('form',{name:'Owner sign in',exact:true}).getAttribute('method'),'post');
  await button.click();
  assert.equal(requests.length,0);
  assert.ok(await page.locator('#owner-password').evaluate(input=>input.validity.valueMissing));
  // Password managers may set the DOM value without dispatching React input events.
  await page.evaluate(password=>{const input=document.querySelector('#owner-password');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,password);},ownerPassword);
  assert.ok(await button.isEnabled());
  await button.click();
  // An empty database offers first-time setup instead of the collection.
  await page.getByRole('heading',{name:/^(Your collection|Set up your collection)$/,level:1}).waitFor();
  assert.equal(requests.length,1);
});

test('autofilled rejected passwords retain input and allow an explicit corrected retry',async t=>{
  const context=await browser.newContext();t.after(()=>context.close());
  const page=await context.newPage();await page.goto(base+'/login');
  await page.evaluate(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(document.querySelector('#owner-password'),'incorrect-synthetic-password');});
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Password not recognized'}).waitFor();
  assert.equal(await page.getByLabel('Owner password',{exact:true}).inputValue(),'incorrect-synthetic-password');
  await page.getByLabel('Owner password',{exact:true}).fill(ownerPassword);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  // An empty database offers first-time setup instead of the collection.
  await page.getByRole('heading',{name:/^(Your collection|Set up your collection)$/,level:1}).waitFor();
});


test('sign-in without JavaScript never places the password in the URL',async t=>{
  const context=await browser.newContext({javaScriptEnabled:false});t.after(()=>context.close());
  const page=await context.newPage();await page.goto(base+'/login');
  await page.getByLabel('Owner password',{exact:true}).fill('synthetic-no-javascript-password');
  const submitted=page.waitForRequest(request=>request.isNavigationRequest() && request.method()==='POST');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  const request=await submitted;
  assert.equal(new URL(request.url()).pathname,'/login');
  assert.equal(new URL(request.url()).search,'');
});


test('collection type filters the entire list, scopes search/pages and preserves drafts',async t=>{
  const copies=[...Array.from({length:23},(_,n)=>copy(n+1,'Shared album '+n,{collection_type:'record'})),copy(30,'Shared comic',{collection_type:'comic',comic_details:{issue_number:'423'}}),copy(31,'Shared other')];
  const {page,state}=await fixture(t,{copies});
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('status').filter({hasText:'5 copies'}).waitFor();
  const intake=page.getByRole('form',{name:'Add an item',exact:true});
  await showIntake(page);await intake.getByLabel('Title',{exact:true}).fill('Keep my intake draft');
  const filter=page.locator('.collection-sidebar [aria-current=page]');
  await chooseCollection(page,{label:'Comics'});
  await page.getByRole('button',{name:'Open Shared comic #423',exact:true}).waitFor();
  assert.equal(await page.getByText('Page 1',{exact:true}).count(),1);
  assert.equal(await page.locator('#find-title').inputValue(),'Keep my intake draft');
  await page.getByRole('button',{name:'Open Shared comic #423',exact:true}).click();
  await editCopy(page);const editor=page.getByRole('form',{name:'Edit copy details',exact:true});
  await editor.getByLabel('Series/title',{exact:true}).fill('Keep my edit draft');
  await chooseCollection(page,{label:'Albums'});
  await page.getByRole('status').filter({hasText:'20 copies on this page · Albums'}).waitFor();
  assert.equal(await page.locator('form[aria-label="Edit copy details"] #copy-title').inputValue(),'Keep my edit draft');
  await page.getByLabel('Find a copy',{exact:true}).fill('Shared comic');await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByRole('heading',{name:'No matching copies',exact:true}).waitFor();
  await chooseCollection(page,'comic');await page.getByRole('button',{name:'Open Shared comic #423',exact:true}).waitFor();
  await page.getByRole('button',{name:'Clear search',exact:true}).click();
  assert.equal(await filter.getAttribute('data-collection'),'comic');
  await chooseCollection(page,'other');await page.getByRole('button',{name:'Open Shared other',exact:true}).waitFor();
  await chooseCollection(page,'');await page.getByRole('status').filter({hasText:'20 copies on this page'}).waitFor();
  assert.equal(state.writes.length,0);
  if(process.env.RELICRAT_SCREENSHOTS){const output=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(output,{recursive:true});await page.locator('.collection').screenshot({path:`${output}/type-filter-desktop.png`});await page.setViewportSize({width:390,height:844});await page.locator('.collection').screenshot({path:`${output}/type-filter-mobile.png`});}
});

test('scoped creation inherits the visible collection instead of saving outside it',async t=>{
 const {page,state}=await fixture(t,{copies:[copy(1,'A comic',{collection_type:'comic'})]});
 await chooseCollection(page,'comic');await reviewItem(page);assert.equal(await page.locator('#intake-destination').count(),0);await page.getByRole('form',{name:'Add an item',exact:true}).getByLabel('Series/title',{exact:true}).fill('A scoped comic');await saveItem(page);await page.getByRole('heading',{name:'A scoped comic',exact:true}).waitFor();const found=state.copies.find(c=>c.title==='A scoped comic');assert.equal(found.collection_type,'comic');assert.equal(await page.locator('.collection-sidebar [aria-current=page]').getAttribute('data-collection'),'comic');
});

test('appearance drafts preview in isolation, import safely, and apply without inventory writes', async t => {
  const {page,state} = await fixture(t);
  await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
  const editor = page.getByRole('region',{name:'Appearance',exact:true});
  const before = await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor);
  await page.getByLabel('Start from',{exact:true}).selectOption('2');
  assert.equal(await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor),before);
  assert.equal(await page.getByRole('button',{name:'Apply theme',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Preview theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();
  assert.notEqual(await page.getByLabel('Theme preview',{exact:true}).evaluate(node=>getComputedStyle(node).backgroundColor),before);
  assert.equal(await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor),before);
  await page.getByLabel('Theme name',{exact:true}).fill('My night theme');
  assert.equal(await page.getByRole('button',{name:'Apply theme',exact:true}).isDisabled(),true);
  await page.getByLabel('Control and list density',{exact:true}).selectOption('compact');
  await page.getByLabel('Corners',{exact:true}).selectOption('square');
  await page.getByLabel('Section spacing',{exact:true}).selectOption('airy');
  await page.getByRole('button',{name:'Preview theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();
  assert.equal(await page.getByLabel('Theme preview',{exact:true}).evaluate(node=>getComputedStyle(node).paddingTop),'36px');
  await page.getByRole('button',{name:'Apply theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Appearance saved'}).waitFor();
  assert.notEqual(await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor),before);
  assert.equal(await page.getByLabel('Find a copy',{exact:true}).evaluate(node=>getComputedStyle(node).borderRadius),'0px');
  assert.equal(await page.getByLabel('Find a copy',{exact:true}).evaluate(node=>getComputedStyle(node).minHeight),'48px');
  await editor.getByText('Make a theme with AI',{exact:true}).click();
  await page.getByLabel('Describe your look',{exact:true}).fill('Warm paper and forest green');
  await page.getByRole('button',{name:'Create AI prompt',exact:true}).click();
  const prompt = await page.getByLabel('Copy this prompt into your AI app',{exact:true}).inputValue();
  assert.ok(prompt.includes('Warm paper and forest green') && prompt.includes('4.5:1'));
  const downloadPromise=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download AI guidelines (.md)',exact:true}).click();
  const guidelinesDownload=await downloadPromise;
  assert.equal(guidelinesDownload.suggestedFilename(),'relicrat-theme-guidelines.md');
  assert.equal(await guidelinesDownload.failure(),null);
  await editor.getByText('Import or export a theme',{exact:true}).click();
  await page.getByLabel('Theme JSON (up to 8 KB)',{exact:true}).fill('{"css":"url(https://example.test/secret)"}');
  await page.getByRole('button',{name:'Import and preview',exact:true}).click();
  await editor.getByRole('alert').filter({hasText:'Theme rejected'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Apply theme',exact:true}).isDisabled(),true);
  assert.equal(state.writes.filter(write=>write.path==='inventory').length,0);
});

test('uncertain appearance save requires reload and prevents repeated writes',async t=>{
  const {page,state}=await fixture(t,{appearanceUncertain:true});
  await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
  await page.getByLabel('Theme name',{exact:true}).fill('Saved despite lost response');
  await page.getByRole('button',{name:'Preview theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();
  await page.getByRole('button',{name:'Apply theme',exact:true}).click();
  await page.getByRole('button',{name:'Reload appearance',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Apply theme',exact:true}).isDisabled(),true);
  assert.equal(state.writes.filter(write=>write.path==='appearance').length,1);
  await page.getByRole('button',{name:'Reload appearance',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#theme-name')?.value==='Saved despite lost response' && !document.querySelector('#theme-name')?.disabled);
  assert.equal(state.writes.filter(write=>write.path==='appearance').length,1);
});

test('real theme apply persists after reload, rejects stale saves, and restores default',{skip:!process.env.RELICRAT_REAL_UI_TEST},async t=>{
  const context=await browser.newContext({viewport:{width:1440,height:1050}});
  let original;
  t.after(async()=>{
    try {
      if (original) {
        const current=await (await context.request.get(base+'/api/v1/appearance')).json();
        const reset=await context.request.post(base+'/api/v1/appearance',{data:{theme:original.default_theme,expected_revision:current.revision},headers:{Origin:new URL(base).origin}});
        assert.equal(reset.status(),200);
      }
    } finally { await context.close(); }
  });
  await signIn(context);
  original=await (await context.request.get(base+'/api/v1/appearance')).json();
  const page=await context.newPage(); await page.goto(base); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
  await page.getByLabel('Start from',{exact:true}).selectOption('1');
  await page.getByRole('button',{name:'Preview theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();
  const appearanceShots=process.env.RELICRAT_APPEARANCE_SCREENSHOTS || process.env.RELICRAT_SCREENSHOTS;
  if(appearanceShots){
    const output=resolve(appearanceShots);await mkdir(output,{recursive:true});
    await page.screenshot({path:`${output}/appearance-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:`${output}/appearance-mobile.png`,fullPage:true});
  }
  await page.getByRole('button',{name:'Apply theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Appearance saved'}).waitFor();
  const stale=await context.request.post(base+'/api/v1/appearance',{data:{theme:original.default_theme,expected_revision:original.revision},headers:{Origin:new URL(base).origin}});
  assert.equal(stale.status(),409);
  // RAT-31: a reload opens Appearance again.
  await page.reload(); await page.getByRole('button',{name:'Back',exact:true}).click(); await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.themed-app')).backgroundColor==='rgb(244, 239, 228)');
  await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
  assert.equal(await page.getByLabel('Theme name',{exact:true}).inputValue(),'Archive');
});

test('approved factory palette matches login and the initial inventory appearance',{skip:!process.env.RELICRAT_REAL_UI_TEST},async t=>{
  const context=await browser.newContext({viewport:{width:1440,height:1050}});
  let factory;
  t.after(async()=>{
    try {
      if(factory){
        const current=await (await context.request.get(base+'/api/v1/appearance')).json();
        const restored=await context.request.post(base+'/api/v1/appearance',{data:{theme:factory,expected_revision:current.revision},headers:{Origin:new URL(base).origin}});
        assert.equal(restored.status(),200);
      }
    } finally { await context.close(); }
  });
  const page=await context.newPage();
  const shots=process.env.RELICRAT_DEFAULT_SCREENSHOTS;
  if(shots) await mkdir(resolve(shots),{recursive:true});
  await page.goto(base+'/login');
  await page.getByRole('button',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()),'#823B3D');
  assert.equal(await page.locator('html').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(247, 243, 233)');
  if(shots){
    await page.screenshot({path:`${resolve(shots)}/login-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:`${resolve(shots)}/login-mobile.png`,fullPage:true});
    await page.setViewportSize({width:1440,height:1050});
  }
  await signIn(context); await page.goto(base);
  factory=(await (await context.request.get(base+'/api/v1/appearance')).json()).default_theme;
  await showIntake(page);await page.getByLabel('Collection',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.themed-app')?.style.getPropertyValue('--page')==='#F7F3E9');
  assert.equal(await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(247, 243, 233)');
  await reviewItem(page);
  assert.equal(await page.getByRole('button',{name:'Save item',exact:true}).evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(130, 59, 61)');
  if(shots){
    await page.screenshot({path:`${resolve(shots)}/default-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:`${resolve(shots)}/default-mobile.png`,fullPage:true});
  }
  await page.setViewportSize({width:1440,height:1050});
  await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
  await page.getByLabel('Start from',{exact:true}).selectOption('2');
  await page.getByRole('button',{name:'Preview theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Preview ready'}).waitFor();
  await page.getByRole('button',{name:'Apply theme',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Appearance saved'}).waitFor();
  assert.equal(await page.locator('.themed-app').evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(24, 37, 31)');
  await moreTab(page).click();await page.getByRole('button',{name:'Close appearance',exact:true}).click();
  if(shots){
    await page.screenshot({path:`${resolve(shots)}/dark-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.screenshot({path:`${resolve(shots)}/dark-mobile.png`,fullPage:true});
  }
});

test('unboxed type groups keep Movie and notes-only copies compact, accessible and readable across themes',async t=>{
 const copies=[
  copy(1,'Synthetic series',{collection_type:'comic',comic_details:{issue_number:'08'},edition_label:'Alternate cover'}),
  copy(2,'Synthetic film',{collection_type:'movie',movie_details:{media_format:'4K UHD'},edition_label:'SteelBook'}),
  copy(3,'Glass Arcade',{collection_type:'record',record_details:{artist:'Synthetic artist'},edition_label:'Blue vinyl',storage_location_id:id(600)}),
  copy(4,null,{description:'Synthetic notes-only object'}),
  copy(5,'LongTitle'.repeat(35),{collection_type:'record',record_details:{artist:'Long artist'},edition_label:'LongEdition'.repeat(30)})
 ];
 const {page,state}=await fixture(t,{copies,locations:[{id:id(600),name:'Synthetic box',parent_id:null}]});
 const list=page.locator('.copy-type-groups');assert.equal(await list.locator('.copy-row').count(),5);
 for(const [name,count] of [['Albums',2],['Comics',1],['Movies',1],['Other finds',1]]){
  const group=page.getByRole('region',{name,exact:true});assert.equal(await group.locator('.copy-row').count(),count);
  assert.ok(await group.getByText(String(count),{exact:true}).isVisible());
 }
 assert.equal(await list.getByRole('button',{name:'Open Synthetic series #08 · Alternate cover',exact:true}).count(),1);
 assert.equal(await list.getByRole('button',{name:'Open Synthetic notes-only object',exact:true}).count(),1);
 assert.equal(await list.getByText('Location assigned',{exact:true}).count(),1);
 assert.equal(await list.getByText('Unassigned',{exact:true}).count(),4);
 assert.equal(await list.getByText(/^(Saved copy|Open this physical copy|Catalog matched)$/).count(),0);
 assert.equal(await list.getByText('Synthetic box',{exact:true}).count(),0,'Do not invent location-name lookup');
 const output=process.env.RELICRAT_UNBOXED_SCREENSHOTS;
 if(output)await mkdir(output,{recursive:true});
 const appearance=await(await page.request.get(base+'/api/v1/appearance')).json();
 const themes=[['light',appearance.default_theme],['dark',appearance.presets.find(theme=>theme.mode==='dark')],['custom-compact',{...appearance.default_theme,font:'serif',heading_font:'mono',density:'compact',spacing:'close',corners:'square'}]];
 for(const [name,theme] of themes){
  assert.ok(theme);
  const result=await page.request.post(base+'/api/v1/appearance/preview',{data:{theme},headers:{Origin:new URL(base).origin}});assert.equal(result.status(),200);
  await page.evaluate(styles=>{const app=document.querySelector('.themed-app');for(const [key,value]of Object.entries(styles))app.style.setProperty(key,value);},(await result.json()).styles);
  for(const [size,width,height]of [['desktop',1440,1050],['tablet',768,1024],['mobile',390,844],['narrow',320,780]]){
   await page.setViewportSize({width,height});await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${name} ${size} overflow`);
   for(const row of await list.locator('.copy-row').all())assert.ok((await row.boundingBox()).height>=48);
   if(output&&['desktop','mobile'].includes(size))await page.screenshot({path:`${output}/${name}-${size}.png`,fullPage:true,animations:'disabled'});
  }
 }
 // Exercise enlarged text without changing owner settings or save state.
 await page.locator('.themed-app').evaluate(node=>node.style.fontSize='200%');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('.themed-app').evaluate(node=>node.style.removeProperty('font-size'));
 await page.setViewportSize({width:1440,height:1050});
 state.failList='network';await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Cannot reach the inventory'}).waitFor();assert.equal(await page.locator('.copy-type-group').count(),0);
 state.failList=false;state.copies=[];if(await page.locator('.item-intake').isVisible())await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();assert.equal(await page.locator('.copy-type-group').count(),0);
 const light=await page.request.post(base+'/api/v1/appearance/preview',{data:{theme:appearance.default_theme},headers:{Origin:new URL(base).origin}});
 await page.evaluate(styles=>{const app=document.querySelector('.themed-app');for(const [key,value]of Object.entries(styles))app.style.setProperty(key,value);},(await light.json()).styles);
 if(output)for(const [name,width,height]of [['desktop',1440,1050],['mobile',390,844]]){await page.setViewportSize({width,height});await page.screenshot({path:`${output}/empty-${name}.png`,fullPage:true,animations:'disabled'});}
 assert.equal(state.writes.length,0,'Grouping/theme preview must not save preferences or inventory');
});

test('page-local type counts preserve copy selection and drafts across pagination',async t=>{
 const copies=Array.from({length:20},(_,i)=>copy(i+1,`Synthetic page copy ${i}`,{collection_type:i%2?'comic':'record'}));
 copies.push(copy(21,'Later movie',{collection_type:'movie'}),copy(22,'Later object'));
 const {page,state}=await fixture(t,{copies});
 assert.ok(await page.getByRole('region',{name:'Albums',exact:true}).getByText('10 on this page',{exact:true}).isVisible());
 assert.ok(await page.getByRole('region',{name:'Comics',exact:true}).getByText('10 on this page',{exact:true}).isVisible());
 await open(page,'Synthetic page copy 0');
 await editCopy(page);const detail=page.getByRole('form',{name:'Edit copy details',exact:true});await detail.getByLabel('Album title',{exact:true}).fill('Keep this edit draft');
 const intake=page.getByRole('form',{name:'Add an item',exact:true});await showIntake(page);await intake.getByLabel('Title',{exact:true}).fill('Keep this intake draft');await page.getByRole('button',{name:'Back',exact:true}).click();
 const pages=page.getByRole('navigation',{name:'Inventory pages',exact:true});await pages.getByRole('button',{name:'Next',exact:true}).click();
 await page.getByRole('button',{name:'Open Later movie',exact:true}).waitFor();
 assert.equal(await page.locator('.copy-row').count(),2);assert.equal(await page.getByRole('region',{name:'Albums',exact:true}).count(),0);
 for(const name of ['Movies','Other finds'])assert.ok(await page.getByRole('region',{name,exact:true}).getByText('1',{exact:true}).isVisible());
 assert.equal(await page.locator('form[aria-label="Edit copy details"] #copy-title').inputValue(),'Keep this edit draft');
 assert.equal(await page.locator('#find-title').inputValue(),'Keep this intake draft');
 await pages.getByRole('button',{name:'Previous',exact:true}).click();const selected=page.getByRole('button',{name:'Open Synthetic page copy 0',exact:true});await selected.waitFor();
 assert.equal(await selected.getAttribute('aria-pressed'),'true');assert.equal(state.writes.length,0);
});


test('three-pane layout preserves all types, list/bricks selection and drafts across Back',async t=>{
 const copies=[copy(1,'Glass Arcade',{collection_type:'record',edition_label:'Blue vinyl'}),copy(2,'Moon Harbor',{collection_type:'comic',comic_details:{issue_number:'08'}}),copy(3,'Synthetic film',{collection_type:'movie'}),copy(4,'Tin robot')];
 const {page,state}=await fixture(t,{quickIntake:true,copies});
 assert.equal(await page.locator('#find-title').isVisible(),false);
 await showIntake(page);await page.locator('#find-title').fill('Unsaved intake');
 assert.equal(await page.locator('#find-title').inputValue(),'Unsaved intake');
 await open(page,'Glass Arcade','Blue vinyl');
 await editCopy(page);const edit=page.getByRole('form',{name:'Edit copy details',exact:true});await edit.getByLabel('Album title',{exact:true}).fill('Unsaved correction');
 const a=await page.locator('.collection-navigation').boundingBox(),b=await page.locator('.collection').boundingBox(),c=await page.locator('.copy-inspector').boundingBox();assert.ok(a.x<b.x&&b.x<c.x);
 const output=process.env.RELICRAT_THREE_PANE_SCREENSHOTS;if(output)await mkdir(output,{recursive:true});
 if(output)await page.screenshot({path:`${output}/desktop.png`,fullPage:true,animations:'disabled'});
 for(const width of [1024,390,320]){
  await page.setViewportSize({width,height:900});assert.ok(await page.locator('#record-title').isVisible());assert.equal(await page.locator('.collection').isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(output&&width!==390)await page.screenshot({path:`${output}/detail-${width}.png`,fullPage:true,animations:'disabled'});
  await page.getByRole('button',{name:'Back',exact:true}).click();assert.equal(await page.locator('#find-title').inputValue(),'Unsaved intake');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Open Glass Arcade · Blue vinyl');
  await page.getByRole('button',{name:'Covers',exact:true}).click();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(output&&width!==390)await page.screenshot({path:`${output}/bricks-${width}.png`,fullPage:true,animations:'disabled'});
  await page.getByRole('button',{name:'List',exact:true}).click();await open(page,'Glass Arcade','Blue vinyl');assert.equal(await edit.getByLabel('Album title',{exact:true}).inputValue(),'Unsaved correction');
 }
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await chooseCollection(page,'movie');await page.getByRole('status').filter({hasText:'1 copy · Movies'}).waitFor();assert.equal(await page.locator('.copy-row').count(),1);
 await chooseCollection(page,'');await page.getByRole('status').filter({hasText:'4 copies'}).waitFor();assert.equal(await page.locator('.copy-row').count(),4);
 await showIntake(page);await reviewItem(page);assert.equal(await page.locator('#find-title').inputValue(),'Unsaved intake');
 await moreTab(page).click();await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('heading',{name:'Appearance'}).waitFor();
 await moreTab(page).click();await page.getByRole('button',{name:'Close appearance',exact:true}).click();
 const appearance=await(await page.request.get(base+'/api/v1/appearance')).json();const dark=appearance.presets.find(theme=>theme.mode==='dark');const preview=await page.request.post(base+'/api/v1/appearance/preview',{data:{theme:dark},headers:{Origin:new URL(base).origin}});assert.equal(preview.status(),200);await page.evaluate(styles=>{for(const [key,value]of Object.entries(styles))document.querySelector('.themed-app').style.setProperty(key,value);},(await preview.json()).styles);
 if(output)for(const [name,width]of [['desktop',1440],['mobile',390]]){await page.setViewportSize({width,height:900});await page.screenshot({path:`${output}/dark-${name}.png`,fullPage:true,animations:'disabled'});}
 state.copies=[];if(await page.locator('.item-intake').isVisible())await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('heading',{name:'No items yet',exact:true}).waitFor();
 if(output)for(const [name,width]of [['desktop',1440],['mobile',390]]){await page.setViewportSize({width,height:900});await page.screenshot({path:`${output}/empty-${name}.png`,fullPage:true,animations:'disabled'});}
 assert.equal(state.writes.length,0);
});

test('typed barcode preserves explicit format and starts lookup without ownership writes',async t=>{
 const {page,state}=await fixture(t,{quickIntake:true});let calls=0;
 await page.route('**/api/v1/barcode-lookups/record',route=>{calls++;return route.fulfill({json:{provider:'musicbrainz',provider_label:'MusicBrainz',candidates:[]}})});
 await page.locator('#intake-destination').selectOption('record');await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();await page.getByLabel('Barcode',{exact:true}).fill('012345678905');await page.getByRole('button',{name:'Use barcode',exact:true}).click();
 await page.getByRole('heading',{name:'Possible matches from MusicBrainz',exact:true}).waitFor();assert.equal(calls,1);await reviewItem(page);await page.locator('#find-notes').fill('Keep notes separate');await page.getByRole('button',{name:'Back',exact:true}).click();await reviewItem(page);assert.equal(calls,1);await page.locator('#find-title').fill('Synthetic typed barcode album');await saveItem(page);const writes=state.writes.filter(x=>x.path==='inventory');assert.equal(writes.length,1);assert.deepEqual(writes[0].body.barcode,{value:'012345678905',format:'UPC_A',supplement:null});assert.equal(writes[0].body.description,'Keep notes separate');
});

test('lookup keeps artwork optional and sends it only with the final save',async t=>{
 const {page,state}=await fixture(t,{quickIntake:true});const candidate='11111111-1111-4111-8111-111111111111';
 await page.route('**/api/v1/barcode-lookups/record',route=>route.fulfill({json:{provider:'musicbrainz',provider_label:'MusicBrainz',candidates:[{id:candidate,title:'Synthetic reviewed artwork album',description:'Synthetic test release',source_url:'https://musicbrainz.org/release/'+candidate,fields:{title:'Synthetic reviewed artwork album'},cover_url:'/api/v1/barcode-lookups/record/'+candidate+'/cover'}]}}));await page.route('**/api/v1/barcode-lookups/record/*/cover',route=>route.fulfill({contentType:'image/png',body:png}));
 await page.locator('#intake-destination').selectOption('record');await page.getByRole('button',{name:'Type a barcode instead',exact:true}).click();await page.getByLabel('Barcode',{exact:true}).fill('012345678905');await page.getByRole('button',{name:'Use barcode',exact:true}).click();await page.locator('.barcode-matches button').click();const checkbox=page.getByRole('checkbox',{name:/Include catalog cover/});assert.equal(await checkbox.isChecked(),false);await checkbox.check();assert.equal(state.writes.filter(x=>x.path==='inventory').length,0);await saveItem(page);const writes=state.writes.filter(x=>x.path==='inventory');assert.equal(writes.length,1);assert.deepEqual(writes[0].body.catalog_cover,{provider:'musicbrainz',candidate_id:candidate});assert.equal(state.copies.length,1);
});

test('journey: collection navigation, read-first details and a preserved phone edit', async t=>{
 const capture=async name=>{const dir=resolve(process.env.RELICRAT_CAPTURE_DIR||'.harness-results/journey/captures');await mkdir(dir,{recursive:true});await page.screenshot({path:dir+'/'+name+'.png',fullPage:true});};
 const rows=Array.from({length:45},(_,i)=>copy(i+1,`Harbor ${String(i+1).padStart(2,'0')}`,{collection_type:'record',record_details:{artist:'Mira Vale',format:'Vinyl'},barcode:{}}));
 const {page,state}=await fixture(t,{quickIntake:true,browseOnly:true,copies:rows});
 await page.getByRole('navigation',{name:'Collections',exact:true}).getByRole('button',{name:'Albums',exact:true}).click();
 await page.getByRole('heading',{name:'Albums',exact:true,level:1}).waitFor();
 await page.locator('#query').fill('Harbor');await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('Page 2',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Open Mira Vale — Harbor 40',exact:true}).waitFor();await capture('desktop-browse');
 await page.setViewportSize({width:390,height:844});
 const target=page.getByRole('button',{name:'Open Mira Vale — Harbor 21',exact:true});await target.click();
 await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();assert.equal(await page.getByLabel('Edit copy details',{exact:true}).isVisible(),false);await capture('phone-view');
 await page.getByRole('button',{name:'Edit details',exact:true}).click();await page.locator('#copy-title').fill('Preserved phone draft');await capture('phone-edit');
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Back',exact:true}).click();
 assert.equal(await page.locator('#query').inputValue(),'Harbor');await page.getByText('Page 2',{exact:true}).waitFor();assert.equal(await target.evaluate(el=>document.activeElement===el),true);
 await target.click();await page.getByRole('button',{name:'Continue editing',exact:true}).click();assert.equal(await page.locator('#copy-title').inputValue(),'Preserved phone draft');
 await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.getByRole('status').filter({hasText:'Changes saved.'}).waitFor();
 await page.waitForFunction(()=>document.activeElement?.id==='copy-edit');assert.equal(await page.getByText('Changes saved.',{exact:true}).count(),1);assert.equal(await page.getByLabel('Edit copy details',{exact:true}).isVisible(),false);assert.equal(state.writes.filter(w=>w.path.endsWith('/details')).length,1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.setViewportSize({width:320,height:844});await capture('phone-320');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.setViewportSize({width:1440,height:1050});await capture('desktop-view');
});

test('journey: replacing dirty or unconfirmed edits never silently drops a draft', async t=>{
 const {page,state}=await fixture(t,{quickIntake:true,browseOnly:true,copies:[copy(1,'First copy',{barcode:{}}),copy(2,'Second copy',{barcode:{}})]});
 await page.getByRole('button',{name:'Open First copy',exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).click();await page.locator('#copy-title').fill('Keep this draft');
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Back',exact:true}).click();page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Open Second copy',exact:true}).click();assert.equal(await page.locator('#copy-title').inputValue(),'Keep this draft');
 await page.getByRole('button',{name:'Open First copy',exact:true}).click();await page.getByRole('button',{name:'Continue editing',exact:true}).click();state.uncertainDetails=true;await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.getByRole('alert').filter({hasText:'Save could not be confirmed'}).waitFor();
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Back',exact:true}).click();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Open Second copy',exact:true}).click();assert.equal(await page.locator('#copy-title').inputValue(),'Keep this draft');assert.equal(state.writes.filter(w=>w.path.endsWith('/details')).length,1);
});

test('journey: collection browsing and storage preserve scope without showing stale rows on failure', async t=>{
 const {page,state}=await fixture(t,{quickIntake:true,browseOnly:true,copies:[copy(1,'Harbor vinyl',{collection_type:'record',record_details:{artist:'Mira Vale'},storage_location_id:id(500),storage_location_name:'Shelf A',barcode:{}}),copy(2,'Elsewhere',{barcode:{}})],locations:[{id:id(500),name:'Shelf A',parent_id:null}]});
 await page.getByRole('navigation',{name:'Collections',exact:true}).getByRole('button',{name:'Albums',exact:true}).click();
 await page.locator('#collection-storage-filter').selectOption(id(500));await page.getByRole('button',{name:'Open Mira Vale — Harbor vinyl',exact:true}).waitFor();
 assert.match(state.urls.at(-1),/storage_location_id=/);assert.equal(await page.getByRole('button',{name:'Open Elsewhere',exact:true}).count(),0);
 state.failList=true;await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('alert').filter({hasText:'Synthetic API unavailable'}).waitFor();assert.equal(await page.locator('.copy-row').count(),0);
});


test('journey: available artwork uses authenticated copy media and missing art stays explicit',async t=>{
 const item=copy(1,'Harbor Lights',{collection_type:'record',record_details:{artist:'Mira Vale',format:'Vinyl'},barcode:{},preview_photo_id:id(90),preview_photo_role:'catalog_cover',storage_location_name:'Shelf A'});
 const {page,state}=await fixture(t,{quickIntake:true,browseOnly:true,copies:[item,copy(2,'No artwork',{barcode:{}})],photos:{[item.id]:[{id:id(90),owned_copy_id:item.id,role:'catalog_cover',content_type:'image/png',byte_size:png.length}]}});
 const row=page.getByRole('button',{name:'Open Mira Vale — Harbor Lights',exact:true});assert.equal(await row.getByRole('img',{name:'Catalog artwork',exact:true}).getAttribute('src'),`/api/v1/inventory/${item.id}/photos/${id(90)}`);
 assert.equal(await page.getByLabel('No artwork',{exact:true}).count(),1);await page.getByRole('button',{name:'Covers',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Covers',exact:true}).getAttribute('aria-pressed'),'true');await row.click();await page.getByText('Catalog artwork, not a photo of your copy.',{exact:true}).waitFor();assert.equal(state.writes.length,0);
});

test('journey: confirmed photo and nested location saves do not leave a false draft warning',async t=>{
 const first=copy(1,'First saved copy'),second=copy(2,'Next copy');
 const {page,state}=await fixture(t,{browseOnly:true,quickIntake:true,copies:[first,second],locations:[{id:id(500),name:'Study',parent_id:null}]});
 await page.getByRole('button',{name:'Open '+first.title,exact:true}).click();
 await openAddPhoto(page);await page.getByLabel('Photo file',{exact:true}).setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});
 await page.getByRole('button',{name:'Upload photo',exact:true}).click();await page.getByText('Photo saved. The copy and its existing history are unchanged.',{exact:true}).waitFor();
 await openMove(page);await openDisclosure(page,'Create a storage location');await page.getByLabel('Location name',{exact:true}).fill('Box B');await page.getByLabel('Inside another location',{exact:true}).selectOption(id(500));
 await page.getByRole('button',{name:'Create location',exact:true}).click();await page.getByRole('status').filter({hasText:'Box B created.'}).waitFor();
 const box=state.locations.find(v=>v.name==='Box B');assert.ok(box);await openMove(page);await page.getByLabel('Location',{exact:true}).selectOption(box.id);await page.getByRole('status').filter({hasText:'Added to Study / Box B.'}).waitFor();
 const dialogs=[];page.on('dialog',async d=>{dialogs.push(d.message());await d.dismiss();});
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Open Next copy',exact:true}).click();await page.getByRole('heading',{name:'Next copy',exact:true}).waitFor();assert.deepEqual(dialogs,[]);assert.equal(state.copies[0].storage_location_id,box.id);assert.equal(state.photos[first.id].length,1);
});

test('journey: Back restores a nonzero phone browse position',async t=>{
 const {page}=await fixture(t,{quickIntake:true,browseOnly:true,copies:Array.from({length:45},(_,i)=>copy(i+1,`Position ${i+1}`))});
 await page.setViewportSize({width:390,height:844});await chooseCollection(page,'');await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('Page 2',{exact:true}).waitFor();
 const row=page.getByRole('button',{name:'Open Position 39',exact:true});await row.scrollIntoViewIfNeeded();const position=await page.evaluate(()=>window.scrollY);assert.ok(position>0);
 await row.click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();await page.getByRole('button',{name:'Back',exact:true}).click();
 await page.waitForFunction(y=>Math.abs(window.scrollY-y)<2,position);assert.equal(await row.evaluate(el=>document.activeElement===el),true);await page.getByText('Page 2',{exact:true}).waitFor();
});

test('journey: custom observations are readable before entering the editor',async t=>{
 const collection=id(90),item=copy(1,'Synthetic figure',{custom_collection_id:collection,custom_collection_name:'Synthetic figures',custom_details:{head:'Soft',signed:false,accessories:[]}});
 const {page,state}=await fixture(t,{quickIntake:true,browseOnly:true,copies:[item]});await page.route('**/api/v1/custom-collections/'+collection,route=>route.fulfill({json:{id:collection,type_revision:0,name:'Synthetic figures',proposal:{collection:{name:'Synthetic figures',checklist:[],completion:{eligibility:'Synthetic fixture only'}},type_definition:{id:'figure',label:'Figure',title:{label:'Figure name',max_length:100},optional_fields:[{id:'head',label:'Head Variant',input:'radio',options:['Soft','Hard'],max_length:50},{id:'signed',label:'Signed',input:'checkbox',max_length:50},{id:'accessories',label:'Accessories',input:'checkboxes',options:['Sword'],max_length:50}]}}}}));
 await page.getByRole('button',{name:'Open Synthetic figure',exact:true}).click();await page.getByRole('button',{name:'Edit details',exact:true}).waitFor();const summary=page.locator('dl[aria-label="Collection details"]');await summary.getByText('Soft',{exact:true}).waitFor();await summary.getByText('No',{exact:true}).waitFor();await summary.getByText('None selected',{exact:true}).waitFor();assert.equal(await page.getByLabel('Edit copy details',{exact:true}).isVisible(),false);await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(state.writes.length,0);
});

test('copy photo preview and uncertain upload recovery preserve the draft until a successful reload', async t => {
  const item = copy(1, 'Synthetic sleeve');
  const shelf = { id: id(1000), name: 'Fictional shelf', parent_id: null };
  item.storage_location_id = shelf.id;
  const { page, state } = await fixture(t, {
    copies: [item], locations: [shelf], uncertainPhoto: true,
    photos: { [item.id]: [{ id: id(90), role: 'catalog_cover' }] },
  });
  await page.getByRole('button', { name: 'Open Synthetic sleeve', exact: true }).click();
  const input = page.getByLabel('Photo file', { exact: true });await openAddPhoto(page);
  const sample = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 240; canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#24483d'; ctx.fillRect(0, 0, 240, 160);
    ctx.fillStyle = '#f4efe1'; ctx.font = '20px sans-serif';
    ctx.fillText('SYNTHETIC PHOTO', 20, 85);
    return canvas.toDataURL().split(',')[1];
  });
  await input.setInputFiles({ name: 'sleeve.png', mimeType: 'image/png', buffer: Buffer.from(sample,'base64') });
  const preview = page.getByRole('img', { name: 'Preview of the selected photo' });
  await preview.waitFor();
  assert.match(await preview.getAttribute('src'), /^blob:/);
  await preview.evaluate(img => img.decode());
  assert.equal(state.writes.length, 0);
  if (process.env.RELICRAT_SCREENSHOTS) {
    const dir = resolve(process.env.RELICRAT_SCREENSHOTS);
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: dir + '/photo-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 320, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: dir + '/photo-phone.png', fullPage: true });
  }
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Upload could not be confirmed' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Upload photo', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Inspect saved details', exact: true }).click();
  const recovery = page.getByRole('region', { name: 'Save recovery' });
  await recovery.getByRole('link', { name: /View photo 1/ }).waitFor();
  await recovery.getByText(shelf.name, { exact: true }).waitFor();
  await recovery.getByText('Saved catalog covers: 1', { exact: true }).waitFor();
  state.failPhotoList = true;
  const accept = dialog => dialog.accept();
  page.on('dialog', accept);
  await page.getByRole('button', { name: 'Reload copy', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Any local draft is still here' }).waitFor();
  assert.equal(await input.evaluate(el => el.files[0]?.name), 'sleeve.png');
  assert.equal(await preview.isVisible(), true);
  state.failPhotoList = false;
  await page.getByRole('button', { name: 'Reload copy', exact: true }).click();
  await recovery.waitFor({ state: 'hidden' });
  page.off('dialog', accept);
  assert.equal(await input.inputValue(), '');
  assert.equal(await preview.count(), 0);
  assert.equal(state.writes.length, 1);
});

test('phone home: visible collections, direct browsing, saved filters and scoped Add', async t => {
  const shelf = {id:id(1000),name:'Fictional shelf',parent_id:null};
  const artist = {artist:'Mira Vale',format:'Vinyl'};
  const album = copy(1,'Harbor Signals',{collection_type:'record',record_details:artist,storage_location_id:shelf.id});
  const custom = {id:id(900),name:'Vintage Figures'};
  const figure = copy(4,'Moon Scout',{custom_collection_id:custom.id,custom_collection_name:custom.name});
  const {page,state} = await fixture(t,{width:390,browseOnly:true,locations:[shelf],customCollections:[custom],copies:[
    album, copy(2,'Glass Coast',{collection_type:'record',record_details:artist}),
    copy(3,'Night Courier',{collection_type:'comic'}), figure,
  ]});
  await page.route('**/api/v1/custom-collections/'+custom.id,route=>route.fulfill({json:custom}));
  await page.route('**/api/v1/custom-collections/'+custom.id+'/progress',route=>route.fulfill({
    json:{completed:0,total:2,unassigned_copies:1,entries:[]},
  }));
  const homeGroups = url => url.searchParams.get('split_custom')==='true'&&url.searchParams.get('limit')==='100';
  await page.route('**/api/v1/collection-groups?**',route=>homeGroups(new URL(route.request().url()))?route.fulfill({json:[
    {collection_type:'record',value:null,label:'Albums',copy_count:2},{collection_type:'comic',value:null,label:'Comics',copy_count:1},
    {collection_type:'other',value:null,label:custom.name,copy_count:1,custom_collection_id:custom.id},
  ]}):route.fallback());
  await page.reload();
  const nav = page.getByRole('navigation',{name:'Collections',exact:true});
  await nav.getByRole('button',{name:custom.name+', 1 item',exact:true}).waitFor();
  // Only collections that hold items, and one field that searches all of them.
  assert.deepEqual(await nav.getByRole('button').evaluateAll(rows=>rows.map(row=>row.getAttribute('aria-label'))),['Albums, 2 items','Comics, 1 item',custom.name+', 1 item']);
  assert.equal(await page.getByRole('searchbox',{name:'Search all items',exact:true}).count(),1);
  assert.equal(await page.getByRole('combobox').count(),0);
  assert.equal(await page.getByRole('form',{name:'Add an item'}).count(),0);
  const capture=async name=>{
    if(!process.env.RELICRAT_SCREENSHOTS)return;
    const dir=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(dir,{recursive:true});
    await page.screenshot({path:dir+'/'+name+'.png'});
  };
  await capture('phone-home');
  await nav.getByRole('button',{name:'Albums, 2 items',exact:true}).tap();
  const row=page.getByRole('button',{name:'Open Mira Vale — Harbor Signals',exact:true});
  await row.waitFor();
  assert.ok((await row.boundingBox()).y<500);
  assert.equal(await nav.isVisible(),false);
  assert.equal(await page.getByRole('combobox').count(),0);
  await capture('phone-albums');
  await page.getByRole('searchbox',{name:'Find a copy'}).fill('Harbor');
  await page.getByRole('button',{name:'Search',exact:true}).tap();
  await page.getByRole('button',{name:'Filters',exact:true}).tap();
  await page.getByLabel('Storage location',{exact:true}).selectOption(shelf.id);
  await page.getByRole('button',{name:'Filters (1)',exact:true}).tap();
  await row.tap();
  await page.getByRole('heading',{name:'Mira Vale — Harbor Signals',exact:true}).waitFor();
  await page.getByRole('button',{name:'Back',exact:true}).tap();
  await page.waitForFunction(()=>document.activeElement?.id==='copy-row-00000000-0000-0000-0000-000000000001');
  assert.equal(await page.getByRole('searchbox',{name:'Find a copy'}).inputValue(),'Harbor');
  await page.getByRole('button',{name:'Filters (1)',exact:true}).tap();
  assert.equal(await page.getByLabel('Storage location',{exact:true}).inputValue(),shelf.id);
  assert.equal(await page.getByLabel('Browse view',{exact:true}).inputValue(),'copies');
  await page.route('**/api/v1/collection-groups?**',route=>homeGroups(new URL(route.request().url()))?route.fallback():route.fulfill({
    json:[{collection_type:'record',value:'Mira Vale',label:'Mira Vale',copy_count:1}],
  }));
  await page.getByLabel('Browse view',{exact:true}).selectOption('groups');
  await page.getByRole('button',{name:/Mira Vale.*Open group/}).waitFor();
  await page.getByLabel('Browse view',{exact:true}).selectOption('copies');
  await page.getByRole('button',{name:'Filters (1)',exact:true}).tap();
  await addControl(page).tap();
  await page.getByRole('heading',{name:'Add to Albums',exact:true}).waitFor();
  assert.equal(await page.locator('#intake-destination').count(),0);
  await page.getByRole('button',{name:'Back',exact:true}).tap();
  await page.getByRole('button',{name:'Back',exact:true}).tap();
  await page.setViewportSize({width:320,height:800});
  await nav.getByRole('button',{name:custom.name+', 1 item',exact:true}).tap();
  await page.getByRole('button',{name:'Open Moon Scout',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await capture('phone-custom-320');
  await moreTab(page).tap();
  await page.getByRole('button',{name:'Collection tools and imports',exact:true}).tap();
  await page.getByRole('button',{name:'Import CSV',exact:true}).waitFor();
  assert.equal(state.writes.length,0);
});

test('copy record: comic and album headings keep each saved fact once even with optional fields hidden',async t=>{
 const collection=id(90);
 const cases=[
  copy(1,'The Amazing Spider-Man',{collection_type:'comic',comic_details:{issue_number:'300',publisher:'Lantern Press'},edition_label:'First printing'}),
  copy(2,'North Window',{collection_type:'record',record_details:{artist:'Tideline',format:'Vinyl'},edition_label:'Blue vinyl'}),
  copy(3,'Night Harbour',{collection_type:'movie',movie_details:{media_format:'Blu-ray',studio:'Northlight'},edition_label:'Steelbook'}),
  copy(4,null,{description:null,barcode:{value:'012345678905',format:'UPC_A'}}),
  copy(5,'Moon Scout',{custom_collection_id:collection,custom_collection_name:'Synthetic figures',custom_details:{head:'Soft'},edition_label:'Numbered release'}),
 ];
 const {page}=await fixture(t,{browseOnly:true,copies:cases,settings:{status:'configured',records_enabled:true,comics_enabled:true,movies_enabled:true,default_type:'other',record_fields:[],comic_fields:[],movie_fields:[],revision:1}});
 await page.route('**/api/v1/custom-collections/'+collection,route=>route.fulfill({json:{id:collection,type_revision:0,name:'Synthetic figures',proposal:{collection:{checklist:[],completion:{eligibility:'Synthetic fixture only'}},type_definition:{id:'figure',label:'Figure',title:{label:'Figure name',max_length:100},optional_fields:[{id:'head',label:'Head variant',input:'radio',options:['Soft','Hard'],max_length:50}]}}}}));
 await page.route('**/api/v1/custom-collections/'+collection+'/copies/*/checklist-match',route=>route.fulfill({json:{entry_id:null,confirmed:false,revision:0}}));
 for(const [index,name,facts] of [[0,'The Amazing Spider-Man #300',['Lantern Press','First printing']],[1,'Tideline — North Window',['Vinyl','Blue vinyl']],[2,'Night Harbour',['Blu-ray','Northlight','Steelbook']],[3,'Untitled copy',[]],[4,'Moon Scout',['Soft','Numbered release']]]){
  await page.getByRole('button',{name:'Open '+name+(cases[index].edition_label?' · '+cases[index].edition_label:''),exact:true}).click();
  await page.locator('#record-title').filter({hasText:name}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.copy-summary')?.textContent&&!document.querySelector('.copy-summary')?.textContent.includes('Loading saved edition'));
  const record=page.locator('.copy-record');
  assert.equal(await record.locator('#record-title').innerText(),name);
  for(const fact of facts){await record.getByText(fact,{exact:true}).filter({visible:true}).waitFor();assert.equal(await record.getByText(fact,{exact:true}).filter({visible:true}).count(),1);}
  assert.equal(await record.locator('.copy-subtitle').count(),0);
  assert.equal(await record.locator('[aria-label="Saved item details"] dt').filter({hasText:/^(Artist|Issue number)$/}).count(),0);
  if(index===0||index===1||index===4){
   if(process.env.RELICRAT_SCREENSHOTS){const subject=index===0?'comic':index===1?'album':'custom';const dir=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:dir+`/rat13-${subject}-desktop.png`,fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:dir+`/rat13-${subject}-phone.png`,fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:1440,height:1050});}
  }
  await page.getByRole('button',{name:'Edit details',exact:true}).click();assert.equal(await page.locator('#record-title').innerText(),'Edit details');assert.ok((await page.locator('.detail-context').innerText()).endsWith(name));
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByRole('button',{name:'Back',exact:true}).click();
 }
});

test('copy record: location paths stay distinct across paging, creation, history and uncertain moves',async t=>{
 const study={id:'a1111111-0000-0000-0000-000000000001',name:'Study',parent_id:null};
 const garage={id:'b2222222-0000-0000-0000-000000000002',name:'Garage',parent_id:null};
 const box={id:'c3333333-0000-0000-0000-000000000003',name:'Box',parent_id:study.id};
 const otherBox={id:'d4444444-0000-0000-0000-000000000004',name:'Box',parent_id:garage.id};
 const archive={id:'e5555555-0000-0000-0000-000000000005',name:'Archive',parent_id:null};
 const duplicate={id:'f6666666-0000-0000-0000-000000000006',name:'Archive',parent_id:null};
 const lateParent={id:'a7777777-0000-0000-0000-000000000007',name:'Attic',parent_id:null};
 const lateChild={id:'b8888888-0000-0000-0000-000000000008',name:'Long comic box',parent_id:lateParent.id};
 const item=copy(1,'Location test',{storage_location_id:box.id});
 const places=[study,garage,box,otherBox,archive,lateChild,...Array.from({length:94},(_,i)=>({id:id(200+i),name:'Extra '+i,parent_id:null})),duplicate,lateParent];
 const {page,state}=await fixture(t,{browseOnly:true,copies:[item],locations:places,moves:{[item.id]:[{id:id(900),before_location_id:id(999),after_location_id:box.id,created_at:item.created_at}]}});
 let releaseParent;const parentReady=new Promise(resolve=>{releaseParent=resolve;});
 await page.route('**/api/v1/storage-locations/'+lateParent.id,async route=>{await parentReady;await route.fulfill({json:lateParent});});
 await page.getByRole('button',{name:'Open Location test',exact:true}).click();
 const choices=page.locator('#copy-location');
 await choices.locator(`option[value="${lateChild.id}"]`).filter({hasText:'Loading parent… / Long comic box'}).waitFor({state:'attached'});
 releaseParent();
 await choices.locator(`option[value="${lateChild.id}"]`).filter({hasText:'Attic / Long comic box'}).waitFor({state:'attached'});
 assert.equal(await choices.locator(`option[value="${lateParent.id}"]`).count(),0,'ancestor lookup does not alter the paged choices');
 assert.equal(await choices.locator(`option[value="${box.id}"]`).innerText(),'Study / Box');assert.equal(await choices.locator(`option[value="${otherBox.id}"]`).innerText(),'Garage / Box');
 assert.equal(await choices.locator(`option[value="${archive.id}"]`).innerText(),'Archive');
 assert.equal(await page.locator('.saved-location').textContent(),'Current location: Study / Box');
 if(process.env.RELICRAT_SCREENSHOTS){const dir=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(dir,{recursive:true});await page.screenshot({path:dir+'/rat13-location-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:dir+'/rat13-location-phone.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:1440,height:1050});}
 await openDisclosure(page,/Movement history/);await page.getByText('Location name could not be loaded to Study / Box',{exact:true}).waitFor();
 await openMove(page);await page.getByRole('button',{name:'Load more locations',exact:true}).click();
 await choices.locator(`option[value="${duplicate.id}"]`).waitFor({state:'attached'});
 assert.equal(await choices.locator(`option[value="${archive.id}"]`).innerText(),'Archive · e5555555');assert.equal(await choices.locator(`option[value="${duplicate.id}"]`).innerText(),'Archive · f6666666');
 await openMove(page);await openDisclosure(page,'Create a storage location');
 const parents=page.locator('#location-parent');assert.equal(await parents.locator(`option[value="${box.id}"]`).innerText(),'Study / Box');assert.equal(await parents.locator(`option[value="${duplicate.id}"]`).innerText(),'Archive · f6666666');
 await page.locator('#location-name').fill('Box');await parents.selectOption(study.id);await page.getByRole('button',{name:'Create location',exact:true}).click();
 await page.getByRole('status').filter({hasText:/created\. Choose it/}).waitFor();assert.equal(state.copies[0].storage_location_id,box.id);assert.equal(state.writes.filter(w=>w.path.endsWith('/location')).length,0);
 const created=state.locations.at(-1);assert.match(await choices.locator(`option[value="${created.id}"]`).innerText(),/^Study \/ Box · /);assert.equal(await choices.locator(`option[value="${box.id}"]`).innerText(),'Study / Box · c3333333');
 await choices.selectOption(otherBox.id);await page.getByRole('status').filter({hasText:'Added to Garage / Box.'}).waitFor();assert.equal(state.copies[0].storage_location_id,otherBox.id);assert.equal(state.writes.filter(w=>w.path.endsWith('/location')).length,1);
 state.failMove='uncertain';await choices.selectOption(box.id);await page.getByRole('alert').filter({hasText:'Save could not be confirmed'}).waitFor();await page.getByText('Requested location:',{exact:false}).filter({hasText:'Study / Box · c3333333'}).waitFor();
 assert.equal(await choices.isDisabled(),true);assert.equal(state.writes.filter(w=>w.path.endsWith('/location')).length,2);
 await page.getByRole('button',{name:'Inspect saved details',exact:true}).click();await page.locator('.save-inspection dd').filter({hasText:'Study / Box · c3333333'}).waitFor();assert.equal(state.writes.filter(w=>w.path.endsWith('/location')).length,2);
});

test('copy record: unavailable current location stays assigned and is named plainly',async t=>{
 const item=copy(1,'Unknown place',{storage_location_id:id(987)});
 const {page,state}=await fixture(t,{browseOnly:true,copies:[item]});
 await page.getByRole('button',{name:'Open Unknown place',exact:true}).click();
 await page.locator('.saved-location').filter({hasText:'Current location: Location name could not be loaded'}).waitFor();
 assert.equal(await page.locator('#copy-location').inputValue(),item.storage_location_id);
 assert.equal(await page.locator('#copy-location option:checked').innerText(),'Location name could not be loaded');
 assert.equal(await page.getByRole('button',{name:'Reload copy',exact:true}).isVisible(),true);
 await page.getByRole('alert').filter({hasText:'Some location names could not be loaded'}).waitFor();
 assert.equal(state.writes.length,0);assert.equal(await page.getByRole('heading',{name:'Unknown place',exact:true}).isVisible(),true);
});

test('copy record: a custom edition stays visible while its definition loads or fails',async t=>{
 const collection=id(90),item=copy(1,'Custom edition test',{custom_collection_id:collection,custom_collection_name:'Synthetic figures',custom_details:{head:'Soft'},edition_label:'Numbered release'});
 const {page,state}=await fixture(t,{browseOnly:true,copies:[item]});
 let releaseDefinition,fail=true;const definitionReady=new Promise(resolve=>{releaseDefinition=resolve;});
 await page.route('**/api/v1/custom-collections/'+collection,async route=>{
  await definitionReady;
  if(fail)return route.fulfill({status:503,json:{detail:'Synthetic collection definition unavailable'}});
  return route.fulfill({json:{id:collection,type_revision:0,name:'Synthetic figures',proposal:{collection:{checklist:[],completion:{eligibility:'Synthetic fixture only'}},type_definition:{id:'figure',label:'Figure',title:{label:'Figure name',max_length:100},optional_fields:[{id:'head',label:'Head variant',input:'radio',options:['Soft','Hard'],max_length:50}]}}}});
 });
 await page.route('**/api/v1/custom-collections/'+collection+'/copies/*/checklist-match',route=>route.fulfill({json:{entry_id:null,confirmed:false,revision:0}}));
 await page.getByRole('button',{name:'Open Custom edition test · Numbered release',exact:true}).click();
 const edition=page.locator('.copy-record').getByText('Numbered release',{exact:true}).filter({visible:true});
 await edition.waitFor();assert.equal(await edition.count(),1);assert.equal(await page.locator('[aria-label="Saved item details"]').count(),0);
 releaseDefinition();await page.getByRole('alert').filter({hasText:'Synthetic collection definition unavailable'}).first().waitFor();assert.equal(await edition.count(),1);
 fail=false;await page.getByRole('button',{name:'Reload copy',exact:true}).click();
 await page.locator('[aria-label="Collection details"]').getByText('Soft',{exact:true}).waitFor();assert.equal(await edition.count(),1);assert.equal(state.writes.length,0);
});

test('copy record: parent names distinguish loading, failed reads and an explicit reload',async t=>{
 const parent={id:id(990),name:'Study',parent_id:null},box={id:id(991),name:'Box',parent_id:parent.id};
 const otherParent={id:id(994),name:'Garage',parent_id:null},otherBox={id:id(995),name:'Other box',parent_id:otherParent.id};
 const item=copy(1,'Parent read test',{storage_location_id:box.id});
 const {page,state}=await fixture(t,{browseOnly:true,copies:[item],locations:[box,otherBox]});
 let releaseParent,fail=true,reads=0;const parentReady=new Promise(resolve=>{releaseParent=resolve;});
 let releaseOther,otherReads=0;const otherReady=new Promise(resolve=>{releaseOther=resolve;});
 await page.route('**/api/v1/storage-locations/'+parent.id,async route=>{reads++;await parentReady;return fail?route.fulfill({status:503,json:{detail:'Synthetic name read failure'}}):route.fulfill({json:parent});});
 await page.route('**/api/v1/storage-locations/'+otherParent.id,async route=>{otherReads++;await otherReady;return route.fulfill({json:otherParent});});
 await page.getByRole('button',{name:'Open Parent read test',exact:true}).click();
 await page.locator('.saved-location').filter({hasText:'Loading parent… / Box'}).waitFor();assert.equal(await page.getByRole('button',{name:'Reload copy',exact:true}).isVisible(),false);
 releaseParent();await page.locator('.saved-location').filter({hasText:'Parent name could not be loaded / Box'}).waitFor();await page.getByRole('alert').filter({hasText:'Some location names could not be loaded'}).waitFor();assert.equal(reads,1);
 await page.locator(`#copy-location option[value="${otherBox.id}"]`).filter({hasText:'Loading parent… / Other box'}).waitFor({state:'attached'});
 releaseOther();await page.locator(`#copy-location option[value="${otherBox.id}"]`).filter({hasText:'Garage / Other box'}).waitFor({state:'attached'});assert.equal(otherReads,1,'one failed name must not restart another pending read');
 fail=false;await page.getByRole('button',{name:'Reload copy',exact:true}).click();
 await page.locator('.saved-location').filter({hasText:'Current location: Study / Box'}).waitFor();assert.equal(await page.getByRole('button',{name:'Reload copy',exact:true}).isVisible(),false);assert.equal(reads,2);assert.equal(state.writes.length,0);assert.equal(await page.locator('#copy-location').inputValue(),box.id);
});

test('copy record: long unbroken parent paths wrap in every location display',async t=>{
 const parent={id:id(990),name:'W'.repeat(119),parent_id:null},boxA={id:id(991),name:'Box A',parent_id:parent.id},boxB={id:id(992),name:'Box B',parent_id:parent.id};
 const item=copy(1,'Long path test',{storage_location_id:boxA.id});
 const {page,state}=await fixture(t,{browseOnly:true,copies:[item],locations:[parent,boxA,boxB]});
 await page.getByRole('button',{name:'Open Long path test',exact:true}).click();
 await openMove(page);await page.locator('#copy-location').selectOption(boxB.id);const notice=page.getByRole('status').filter({hasText:'Added to '+parent.name+' / Box B.'});await notice.waitFor();
 await openDisclosure(page,/Movement history/);
 const current=page.locator('.saved-location'),history=page.locator('.movement-history li').filter({hasText:parent.name});
 async function checkWidths(locators){
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`page fits at ${width}px`);
   for(const locator of locators)assert.equal(await locator.evaluate(element=>element.scrollWidth<=element.clientWidth+1),true,`location text wraps at ${width}px`);
  }
 }
 await checkWidths([current,notice,history]);
 state.failMove='uncertain';await openMove(page);await page.locator('#copy-location').selectOption(boxA.id);await page.getByRole('alert').filter({hasText:'Save could not be confirmed'}).waitFor();
 const requested=page.locator('.save-inspection > p').filter({hasText:'Requested location:'});assert.ok((await requested.innerText()).includes(parent.name));
 await page.getByRole('button',{name:'Inspect saved details',exact:true}).click();await page.getByRole('heading',{name:'Saved record — separate from your draft',exact:true}).waitFor();
 const inspected=page.locator('.save-inspection .copy-summary dd').first();assert.equal(await inspected.innerText(),parent.name+' / Box A');
 await checkWidths([current,history,requested,inspected]);assert.equal(state.writes.filter(write=>write.path.endsWith('/location')).length,2);
 if(process.env.RELICRAT_SCREENSHOTS){const dir=resolve(process.env.RELICRAT_SCREENSHOTS);await mkdir(dir,{recursive:true});for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await page.screenshot({path:dir+`/rat13-r2-long-path-${width}.png`,fullPage:true});}}
});


for(const width of [1440,390])test(`browse location lines distinguish every item type and unknown names at ${width}px`,async t=>{
 const place='SyntheticArchive'.repeat(16),custom={id:id(900),name:'Synthetic custom collection'};
 const copies=['record','comic','movie','game','other','custom'].flatMap((type,index)=>{
  const extra=type==='custom'?{custom_collection_id:custom.id,custom_collection_name:custom.name}:{collection_type:type};
  return [copy(100+index*3,`Synthetic ${type} placed`,{...extra,storage_location_id:id(600),storage_location_name:place}),
   copy(101+index*3,`Synthetic ${type} unassigned`,extra),
   copy(102+index*3,`Synthetic ${type} unknown`,{...extra,storage_location_id:id(601)})];
 });
 const {page}=await fixture(t,{copies,customCollections:[custom]});
 await page.setViewportSize({width,height:1050});
 if(width===390)await chooseCollection(page,'');
 const rows=page.locator('.collection .copy-row');await rows.first().waitFor();
 assert.equal(await rows.count(),18);
 for(const item of copies){
  const location=page.locator('#copy-row-'+item.id+' .copy-location');
  assert.equal(await location.isVisible(),true);
  assert.equal(await location.textContent(),item.storage_location_name||(item.storage_location_id?'Location assigned':'Unassigned'));
  if(width===390){
   const name=await page.locator('#copy-row-'+item.id+' strong').boundingBox(),line=await location.boundingBox();
   assert.ok(line.y>name.y);
   assert.equal(await location.evaluate(el=>getComputedStyle(el).whiteSpace),'normal');
   if(item.storage_location_name)assert.ok(line.height>30,'Long location wraps');
  }
 }
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.RELICRAT_SCREENSHOTS){await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});await page.screenshot({path:resolve(process.env.RELICRAT_SCREENSHOTS,`rat19-all-types-${width}.png`),fullPage:true});}
 await page.getByRole('button',{name:'Select copies to move',exact:true}).click();
 assert.equal(await page.locator('.copy-select-control').count(),18);
 assert.equal(await rows.locator('.copy-location').filter({hasText:'Unassigned'}).count(),6);
});
