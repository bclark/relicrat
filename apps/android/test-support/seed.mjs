// Fills a disposable stack with synthetic data: node seed.mjs. Safe to run again.
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import zlib from 'node:zlib';

const origin = 'http://127.0.0.1:38730';
let cookie = '';
async function call(path, body, method = body ? 'POST' : 'GET') {
  const form = body instanceof FormData;
  const response = await fetch(`${origin}/api/v1/${path}`, {
    method, body: form ? body : body && JSON.stringify(body),
    headers: {origin, cookie, ...(form || !body ? {} : {'content-type': 'application/json'})},
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  if (path === 'auth/login') cookie = response.headers.get('set-cookie').split(';')[0];
  return response.json();
}
function picture() {
  const width = 1200, height = 900, row = Buffer.alloc(1 + width * 3);
  const rows = Buffer.concat(Array.from({length: height}, (_, y) => {
    for (let x = 0; x < width; x++) row.set([80 + (x >> 4), 110, 90 + (y >> 4)], 1 + x * 3);
    return Buffer.from(row);
  }));
  const chunk = (kind, data) => {
    const length = Buffer.alloc(4), crc = Buffer.alloc(4), body = Buffer.concat([Buffer.from(kind), data]);
    length.writeUInt32BE(data.length); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

await call('auth/login', {password: 'synthetic-only-owner-password'});
const {revision, ...settings} = await call('collection-settings');
if (settings.status === 'not_started') await call('collection-settings', {...settings, status: 'skipped', expected_revision: revision});
const titles = (await call('inventory')).map(copy => copy.title);
// The upload tests add photos to the first copy. The second keeps only its large one.
for (const title of ['Synthetic photo copy', 'Synthetic large photo copy'].filter(title => !titles.includes(title))) {
  const copy = await call('inventory', {title, description: 'Synthetic test data only.'});
  const form = new FormData();
  form.set('file', new Blob([picture()], {type: 'image/png'}), 'synthetic.png');
  await call(`inventory/${copy.id}/photos`, form);
}
if (!titles.includes('Synthetic photo copy')) {
  await call('storage-locations', {name: 'Synthetic shelf'});
  const pack = JSON.parse(readFileSync(new URL('../../../packages/collection-packs/proposals/tmnt-original-1988/collection.draft.json', import.meta.url), 'utf8'));
  pack.type_definition.id = pack.collection.type_id = pack.collection.id = `android-${randomUUID().slice(0, 8)}`;
  pack.collection.name = 'Synthetic export collection';
  await call('custom-collections', pack);
}
console.log('Synthetic data ready');
