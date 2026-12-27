import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { chooseLocation } from './journey-test-helpers.mjs';

const base = process.env.RELICRAT_TEST_WEB_URL;
assert.ok(base && new URL(base).hostname === '127.0.0.1' && new URL(base).port !== '56742',
  'Use a disposable loopback stack');

test('phone sorting, filters and Covers preserve an ordered page across Back', async t => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const post = async (path, data, contentType='application/json') => {
    const response = await context.request.post(base+'/api/v1/'+path, {
      data, headers: { Origin: base, 'Content-Type': contentType },
    });
    assert.ok(response.ok(), await response.text());
    return response.json();
  };
  await post('auth/login', { password: 'synthetic-only-owner-password' });
  const prefix = 'Synthetic sort '+Date.now();
  const records = Array.from({length: 25}, (_,i) =>
    [24-i, prefix+' '+String(24-i).padStart(2,'0')]);
  const csv = ['Title,Artist,Format,release_id', ...records.map(([n,title]) =>
    `${title},${n<13?'North Window':'Mira Vale'},Vinyl,${n}`)].join('\n');
  const hash = createHash('sha256').update(csv).digest('hex');
  const batch = await post('imports/commit?source=discogs&reviewed_sha256='+hash, csv, 'text/csv');
  assert.equal(batch.batch.copy_count, 25);

  const longTitle = prefix+' 19 '+('long-title-without-breaks'.repeat(6));
  const variants = await Promise.all(['Blue pressing','Copper pressing'].map(edition_label =>
    post('inventory',{title:longTitle,collection_type:'record',record_details:{artist:'Mira Vale'},edition_label})));
  const shelf = await post('storage-locations',{name:'Synthetic archive shelf'});
  await post('inventory/'+variants[0].id+'/location',{storage_location_id:shelf.id,expected_storage_revision:0});

  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors=[],groupReads=[];
  page.on('request',request=>{const url=new URL(request.url());if(url.pathname.endsWith('/collection-groups')||url.searchParams.has('group'))groupReads.push(url);});
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);
  await page.getByRole('navigation',{name:'Collections'}).getByRole('button',{name:'Albums',exact:true}).tap();
  assert.equal(await page.getByRole('searchbox').getAttribute('placeholder'),'Title, artist, studio or barcode');
  for(const label of await page.locator('label[for="query"]').all())assert.equal(await label.isVisible(),true);
  await page.getByRole('searchbox',{name:'Find a copy by title, artist, studio or barcode',exact:true}).fill(prefix);
  for(const name of ['Search','List','Covers','Filters']){
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),name);
  }
  await page.getByRole('button',{name:'Search',exact:true}).tap();
  await page.getByRole('button',{name:'Filters',exact:true}).tap();
  await page.getByRole('button',{name:'Filters',exact:true}).focus();
  for(const id of ['collection-storage-filter','collection-browse-view','copy-sort']){
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),id);
  }
  await page.getByLabel('Sort copies').selectOption('title');
  await page.getByRole('button',{name:'Filters (1)',exact:true}).tap();
  const rows=page.locator('.collection .copy-row');
  await rows.first().filter({hasText:prefix+' 00'}).waitFor();
  assert.equal(await rows.count(),20);
  await page.getByRole('button',{name:'Next',exact:true}).tap();
  await rows.first().filter({hasText:longTitle}).waitFor();
  const blue=page.getByRole('button',{name:'Open Mira Vale — '+longTitle+' · Blue pressing',exact:true});
  await blue.waitFor();
  await page.setViewportSize({width:320,height:844});
  const filters = page.getByRole('button',{name:'Filters (1)',exact:true});
  const covers = page.getByRole('button',{name:'Covers',exact:true});
  await covers.tap();
  assert.equal(await covers.getAttribute('aria-pressed'),'true');
  assert.equal(await filters.getAttribute('aria-expanded'),'false');
  assert.equal(await blue.getByText('Blue pressing',{exact:true}).isVisible(),true);
  assert.equal(await blue.locator('.phone-copy-meta').isVisible(),false);
  assert.equal(await blue.getByLabel('No artwork',{exact:true}).isVisible(),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.RELICRAT_SCREENSHOTS){
    await mkdir(process.env.RELICRAT_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/sorted-covers-phone.png'});
  }

  await blue.tap();
  await page.getByRole('heading',{name:'Mira Vale \u2014 '+longTitle,exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to collection',exact:true}).tap();
  await page.getByText('Page 2',{exact:true}).waitFor();
  await page.waitForFunction(id=>document.activeElement?.id===id,'copy-row-'+variants[0].id);
  assert.equal(await page.getByRole('searchbox').inputValue(),prefix);
  await page.getByText('Title A–Z',{exact:true}).filter({visible:true}).first().waitFor();

  await filters.tap();
  await chooseLocation(page.getByLabel('Storage location',{exact:true}),shelf.id,'filter locations');
  await page.getByRole('button',{name:'Filters (2)',exact:true}).tap();
  await page.getByRole('status').filter({hasText:'1 copy'}).waitFor();
  await page.getByText(shelf.name,{exact:true}).filter({visible:true}).first().waitFor();
  await page.getByRole('searchbox').fill('No synthetic match');
  await page.getByRole('button',{name:'Search',exact:true}).tap();
  await page.getByRole('heading',{name:'No matching copies'}).waitFor();
  await page.getByRole('button',{name:'Clear search',exact:true}).tap();
  await blue.waitFor();
  await page.getByRole('button',{name:'Clear storage filter',exact:true}).tap();

  await page.setViewportSize({width:1440,height:1050});
  const add=page.getByRole('button',{name:'Add an item',exact:true});
  await add.focus();
  for(const expected of ['query','search-submit','collection-storage-filter','collection-browse-view','copy-sort']){
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.id||document.activeElement?.textContent),expected==='search-submit'?'Search':expected);
  }
  const searchBox=await page.locator('#query').boundingBox(),storageBox=await page.locator('#collection-storage-filter').boundingBox(),modeBox=await page.locator('#collection-browse-view').boundingBox();
  assert.ok(searchBox.y<modeBox.y&&storageBox.y<modeBox.y);
  assert.ok(searchBox.x<storageBox.x);
  await page.getByLabel('Browse view').selectOption('groups');
  assert.equal(await page.getByLabel('Sort copies').count(),0);
  await page.locator('.collection-group-toggle').filter({hasText:'Mira Vale'}).click();
  await page.locator('.collection-group-members .copy-row').first().waitFor();
  assert.ok(groupReads.length>=2);
  assert.ok(groupReads.every(url=>!url.searchParams.has('sort')),'Hidden sort never enters group or member queries');
  if(process.env.RELICRAT_SCREENSHOTS)await page.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/grouped-desktop.png'});
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Filters',exact:true}).tap();
  assert.equal(await page.getByLabel('Browse view').inputValue(),'groups');
  assert.equal(await page.getByLabel('Sort copies').count(),0);
  await page.setViewportSize({width:1440,height:1050});
  await page.getByLabel('Browse view').selectOption('copies');
  assert.equal(await page.getByLabel('Sort copies').inputValue(),'title');
  await page.getByLabel('Sort copies').selectOption('artist');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.getByLabel('Sort copies').inputValue(),'artist');
  await page.setViewportSize({width:1440,height:1050});
  await rows.first().filter({hasText:'Mira Vale'}).waitFor();
  await page.getByRole('button',{name:'List',exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.RELICRAT_SCREENSHOTS)
    await page.screenshot({path:process.env.RELICRAT_SCREENSHOTS+'/sorted-list-desktop.png'});
  await page.getByRole('navigation',{name:'Collections'}).getByRole('button',{name:'All items',exact:true}).click();
  await page.getByLabel('Browse view').selectOption('groups');
  assert.equal(await page.getByRole('group',{name:'Collection view',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
});

for (const width of [1440, 390]) test(`All items groups ignore Covers, and long place names wrap, at ${width}px`, async t => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width, height: 1000 } });
  const post = async (path, data) => {
    const response = await context.request.post(base+'/api/v1/'+path, { data, headers: { Origin: base } });
    assert.ok(response.ok(), await response.text());
    return response.json();
  };
  await post('auth/login', { password: 'synthetic-only-owner-password' });
  await post('inventory', { title: 'Synthetic layout album '+width, collection_type: 'record' });
  const place = await post('storage-locations', { name: width+'x'.repeat(200) });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const nav = page.getByRole('navigation', { name: 'Collections', exact: true });
  const back = page.getByRole('button', { name: 'Back to collections', exact: true });
  await page.goto(base);
  await nav.getByRole('button', { name: 'Albums', exact: true }).click();
  await page.getByRole('button', { name: 'Covers', exact: true }).click();
  assert.match(await page.locator('.inventory-results').getAttribute('class'), /bricks/);
  if (width < 760) await back.click();
  await nav.getByRole('button', { name: 'All items', exact: true }).click();
  if (width < 760) await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByLabel('Browse view', { exact: true }).selectOption('groups');
  const group = page.locator('.collection-group-toggle').first();
  await group.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Covers', exact: true }).count(), 0);
  assert.equal(await group.evaluate(row => getComputedStyle(row.closest('.inventory-list')).display), 'block');
  if (width >= 760) {
    const [search, storage] = await Promise.all(['#query', '#collection-storage-filter'].map(id => page.locator(id).boundingBox()));
    assert.ok(Math.abs(search.y-storage.y) < .5, `Search ${search.y} is level with storage ${storage.y}`);
  }
  // Covers is only set aside there, not forgotten.
  await page.getByLabel('Browse view', { exact: true }).selectOption('copies');
  assert.equal(await page.getByRole('button', { name: 'Covers', exact: true }).getAttribute('aria-pressed'), 'true');

  await page.goto(base+'/?location='+place.id);
  const heading = page.getByRole('heading', { name: place.name, exact: true });
  await heading.waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await heading.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= document.querySelector('.collection').getBoundingClientRect().right));
});
