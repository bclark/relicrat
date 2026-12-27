import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { forwardApi } from '../lib/api-proxy.mjs';

const id = '00000000-0000-0000-0000-000000000001';
const origin = 'https://relicrat.test:3000';
const token = 'a'.repeat(43);
const observed = [];
let apiOrigin;
const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  observed.push({ method: request.method, url: request.url, headers: request.headers, body: Buffer.concat(chunks) });
  response.setHeader('Set-Cookie', 'upstream-secret=not-for-the-browser');
  response.setHeader('X-Internal-Detail', 'not-forwarded');
  if (request.url.includes('redirect')) {
    response.writeHead(307, { Location: '/should-not-follow' });
    response.end();
  } else if (request.url.includes('validation')) {
    response.writeHead(422, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ detail: 'Invalid synthetic input' }));
  } else if (request.url.includes(`/photos/${id}`)) {
    response.writeHead(200, { 'Content-Type': 'image/png' });
    response.end(Buffer.from([0, 1, 255, 4]));
  } else {
    response.writeHead(request.method === 'POST' ? 201 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ synthetic: true }));
  }
});
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  apiOrigin = `http://127.0.0.1:${server.address().port}`;
  process.env.RELICRAT_API_URL = apiOrigin;
  process.env.RELICRAT_WEB_ORIGIN = origin;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  delete process.env.RELICRAT_API_URL;
  delete process.env.RELICRAT_WEB_ORIGIN;
});
function request(path = 'inventory', options = {}) {
  const headers = new Headers(options.headers);
  headers.set('host', new URL(origin).host);
  headers.append('cookie', `__Host-relicrat_session=${token}`);
  return new Request(`${origin}/api/v1/${path}`, { ...options, headers });
}
function post(body = '{}', headers = {}) {
  return { method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers }, body };
}

test('forwards literal query and strips credentials and internal response headers', async () => {
  const response = await forwardApi(request('inventory?q=50%25_%5C&limit=2', {
    headers: { cookie: 'private=secret', authorization: 'Bearer secret', 'x-forwarded-host': 'evil.test' },
  }), ['inventory']);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { synthetic: true });
  const upstream = observed.at(-1);
  assert.equal(upstream.url, '/api/v1/inventory?q=50%25_%5C&limit=2');
  assert.equal(upstream.headers.authorization, `Bearer ${token}`);
  for (const name of ['cookie', 'x-forwarded-host']) assert.equal(upstream.headers[name], undefined);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('x-internal-detail'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
});

test('only fixed inventory/storage routes and their methods can reach the API', async () => {
  const count = observed.length;
  for (const path of ['health', 'admin', '../inventory', 'inventory/http://evil.test', `inventory/${id}/delete`]) {
    assert.equal((await forwardApi(request(path), path.split('/'))).status, 404);
  }
  assert.equal((await forwardApi(request('inventory', { method: 'DELETE' }), ['inventory'])).status, 405);
  assert.equal((await forwardApi(request(`inventory/${id}`, post()), ['inventory', id])).status, 405);
  assert.equal((await forwardApi(request(`imports/${id}/possible-duplicates`, post()), ['imports', id, 'possible-duplicates'])).status, 405);
  assert.equal((await forwardApi(request(`storage-locations/${id}/move-copies`), ['storage-locations', id, 'move-copies'])).status, 405);
  assert.equal(observed.length, count);
  for (const path of [`inventory/${id}`, `inventory/${id}/photos`, `inventory/${id}/reconciliations`,
    `inventory/${id}/locations`, `imports/${id}/possible-duplicates`, 'storage-locations', `storage-locations/${id}`]) {
    assert.equal((await forwardApi(request(path), path.split('/'))).status, 200);
  }
});

test('location copy counts allow only the exact signed-in GET route', async () => {
  const path='storage-locations/copy-counts';
  const query=`location_id=${id}&include_unassigned=true`;
  assert.equal((await forwardApi(request(`${path}?${query}`),path.split('/'))).status,200);
  assert.equal(observed.at(-1).url,`/api/v1/${path}?${query}`);
  const count=observed.length;
  for(const method of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS']){
    assert.equal((await forwardApi(request(path,{method,headers:{origin}}),path.split('/'))).status,405);
  }
  for(const near of [`${path}/extra`,`${path}s`,'storage-locations/copy-count','storage-locations/COPY-COUNTS',`storage-locations/${id}/copy-counts`]){
    assert.equal((await forwardApi(request(near),near.split('/'))).status,404);
  }
  const anonymous=new Request(`${origin}/api/v1/${path}`,{headers:{host:new URL(origin).host}});
  assert.equal((await forwardApi(anonymous,path.split('/'))).status,401);
  assert.equal(observed.length,count);
});

test('same-origin JSON saves preserve body and upstream validation failures', async () => {
  const body = JSON.stringify({ title: 'Synthetic find' });
  assert.equal((await forwardApi(request('inventory', post(body)), ['inventory'])).status, 201);
  assert.equal(observed.at(-1).body.toString(), body);
  const response = await forwardApi(request('inventory?q=validation', post(body)), ['inventory']);
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { detail: 'Invalid synthetic input' });
  for (const path of [`inventory/${id}/reconcile`, `inventory/${id}/location`, 'storage-locations', `storage-locations/${id}/move-copies`]) {
    assert.equal((await forwardApi(request(path, post()), path.split('/'))).status, 201);
  }
});

test('rejects missing, null and mismatched origins, including multipart', async () => {
  const count = observed.length;
  for (const supplied of [undefined, 'null', 'https://evil.test', 'http://relicrat.test:3001', 'http://relicrat.test:3000']) {
    const options = post();
    if (supplied === undefined) delete options.headers.origin;
    else options.headers.origin = supplied;
    assert.equal((await forwardApi(request('inventory', options), ['inventory'])).status, 403);
    options.headers['content-type'] = 'multipart/form-data; boundary=test';
    assert.equal((await forwardApi(request(`inventory/${id}/photos`, options), ['inventory', id, 'photos'])).status, 403);
  }
  assert.equal(observed.length, count);
});

test('bounds actual JSON and chunked multipart bytes, and rejects wrong media types', async () => {
  const count = observed.length;
  assert.equal((await forwardApi(request('inventory', post('x'.repeat(64 * 1024 + 1), { 'content-length': '1' })), ['inventory'])).status, 413);
  assert.equal((await forwardApi(request('inventory', post('{}', { 'content-type': 'text/plain' })), ['inventory'])).status, 415);
  const path = `inventory/${id}/photos`;
  assert.equal((await forwardApi(request(path, post()), ['inventory', id, 'photos'])).status, 415);
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(16 * 1024 * 1024 + 1)); controller.close(); } });
  assert.equal((await forwardApi(request(path, { ...post(stream, { 'content-type': 'multipart/form-data; boundary=test' }), duplex: 'half' }), ['inventory', id, 'photos'])).status, 413);
  assert.equal(observed.length, count);
});

test('multipart upload and binary download preserve exact bytes', async () => {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array([0, 1, 255, 4])], { type: 'image/png' }), 'synthetic.png');
  const upload = request(`inventory/${id}/photos`, { method: 'POST', headers: { origin }, body: form });
  const expected = Buffer.from(await upload.clone().arrayBuffer());
  assert.equal((await forwardApi(upload, ['inventory', id, 'photos'])).status, 201);
  assert.deepEqual(observed.at(-1).body, expected);
  const response = await forwardApi(request(`inventory/${id}/photos/${id}`), ['inventory', id, 'photos', id]);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from([0, 1, 255, 4]));
});

test('does not follow upstream redirects', async () => {
  const count = observed.length;
  assert.equal((await forwardApi(request('inventory?q=redirect'), ['inventory'])).status, 502);
  assert.equal(observed.length, count + 1);
});

test('invalid configuration and unavailable API yield safe errors without retrying saves', async () => {
  const count = observed.length;
  try {
    for (const value of ['file:///etc/passwd', 'http://user:secret@127.0.0.1', `${apiOrigin}/other`, `${apiOrigin}?secret=bad`]) {
      process.env.RELICRAT_API_URL = value;
      assert.equal((await forwardApi(request(), ['inventory'])).status, 503);
    }
    process.env.RELICRAT_API_URL = 'http://127.0.0.1:1';
    assert.equal((await forwardApi(request(), ['inventory'])).status, 502);
    const saved = await forwardApi(request('inventory', post()), ['inventory']);
    assert.equal(saved.status, 502);
    assert.match((await saved.json()).detail, /Refresh the inventory before retrying/);
    assert.equal(observed.length, count);
  } finally { process.env.RELICRAT_API_URL = apiOrigin; }
});

test('interrupted request body is rejected before the API receives a save', async () => {
  const count = observed.length;
  const body = new ReadableStream({ start(controller) { controller.error(new Error('synthetic interruption')); } });
  const response = await forwardApi(request('inventory', { ...post(body), duplex: 'half' }), ['inventory']);
  assert.equal(response.status, 400);
  assert.equal(observed.length, count);
});


test('matches actual browser Host when Next.js normalizes the internal request URL', async () => {
  const direct = new Request('https://localhost:3000/api/v1/inventory', post('{}', {
    origin, host: new URL(origin).host, cookie: `__Host-relicrat_session=${token}`,
  }));
  assert.equal((await forwardApi(direct, ['inventory'])).status, 201);
  const count = observed.length;
  const spoofed = request('inventory', post('{}', { origin: 'http://evil.test', 'x-forwarded-host': 'evil.test' }));
  assert.equal((await forwardApi(spoofed, ['inventory'])).status, 403);
  const missingHost = new Request(`${origin}/api/v1/inventory`, post());
  assert.equal((await forwardApi(missingHost, ['inventory'])).status, 403);
  assert.equal(observed.length, count);
});

test('catalog paths preserve the same write boundary and reject arbitrary extensions', async () => {
  for (const path of ['catalog/categories', 'catalog/items', `catalog/items/${id}/releases`]) {
    assert.equal((await forwardApi(request(path), path.split('/'))).status, 200);
    assert.equal((await forwardApi(request(path, post()), path.split('/'))).status, 201);
    assert.equal((await forwardApi(request(path, post('{}', { origin: 'https://untrusted.test' })), path.split('/'))).status, 403);
  }
  for (const path of [`catalog/items/${id}`, `catalog/items/${id}/releases/${id}`]) {
    assert.equal((await forwardApi(request(path), path.split('/'))).status, 200);
    assert.equal((await forwardApi(request(path, post()), path.split('/'))).status, 405);
  }
  for (const path of ['catalog', 'catalog/items/bad', `catalog/items/${id}/delete`, `catalog/categories/${id}`, `catalog/items/${id}/releases/bad`]) {
    assert.equal((await forwardApi(request(path), path.split('/'))).status, 404);
  }
});


test('anonymous and forged browser bearer headers cannot reach protected upstream data', async () => {
  const count = observed.length;
  for (const path of ['inventory', `inventory/${id}/photos/${id}`, 'catalog/items', 'storage-locations']) {
    const guest = new Request(`${origin}/api/v1/${path}`, { headers: { host: new URL(origin).host, Authorization: `Bearer ${token}` } });
    assert.equal((await forwardApi(guest, path.split('/'))).status, 401);
  }
  assert.equal(observed.length, count);
});

test('copy label edits and history retain the same allowlist, method and origin boundaries', async () => {
  const action = `inventory/${id}/details`, history = `inventory/${id}/detail-history`;
  const body = JSON.stringify({ title: 'Harbor Lights', edition_label: 'Blue vinyl', expected_details_revision: 0, expected_identification_revision: 0 });
  assert.equal((await forwardApi(request(action, post(body)), action.split('/'))).status, 201);
  assert.equal(observed.at(-1).body.toString(), body);
  assert.equal((await forwardApi(request(history + '?limit=20&offset=0'), history.split('/'))).status, 200);
  const count = observed.length;
  assert.equal((await forwardApi(request(action), action.split('/'))).status, 405);
  assert.equal((await forwardApi(request(history, post(body)), history.split('/'))).status, 405);
  assert.equal((await forwardApi(request(action, post(body, { origin: 'https://evil.test' })), action.split('/'))).status, 403);
  assert.equal((await forwardApi(request(action + '/unsafe', post(body)), [...action.split('/'), 'unsafe'])).status, 404);
  assert.equal(observed.length, count);
});

test('collection preferences use the protected fixed endpoint and same-origin JSON writes',async()=>{
  const path='collection-settings',body=JSON.stringify({status:'configured',records_enabled:true,default_type:'record',record_fields:['artist'],expected_revision:0});
  assert.equal((await forwardApi(request(path),[path])).status,200);
  assert.equal((await forwardApi(request(path,post(body)),[path])).status,201);
  assert.equal(observed.at(-1).body.toString(),body);
  const count=observed.length;
  assert.equal((await forwardApi(request(path,{method:'DELETE'}),[path])).status,405);
  assert.equal((await forwardApi(request(path,post(body,{origin:'https://evil.test'})),[path])).status,403);
  assert.equal((await forwardApi(request(path+'/unsafe'),[path,'unsafe'])).status,404);
  assert.equal(observed.length,count);
});

test('appearance and preview retain owner, method, size and origin boundaries',async()=>{
  const count=observed.length;
  assert.equal((await forwardApi(request('appearance'),['appearance'])).status,200);
  assert.equal((await forwardApi(request('appearance',post()),['appearance'])).status,201);
  assert.equal((await forwardApi(request('appearance/preview',post()),['appearance','preview'])).status,201);
  assert.equal(observed.length,count+3);
  assert.equal((await forwardApi(request('appearance/preview'),['appearance','preview'])).status,405);
  assert.equal((await forwardApi(request('appearance',post('{}',{origin:'https://evil.test'})),['appearance'])).status,403);
  assert.equal((await forwardApi(request('appearance/unsafe',post()),['appearance','unsafe'])).status,404);
  assert.equal(observed.length,count+3);
});


test('type definitions use a fixed read-only owner endpoint',async()=>{
  const path='collection-settings/types';
  assert.equal((await forwardApi(request(path),path.split('/'))).status,200);
  const count=observed.length;
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,405);
  assert.equal((await forwardApi(request(path+'/record'),[...path.split('/'),'record'])).status,404);
  assert.equal(observed.length,count);
});


test('artist suggestions use the fixed owner-only read route and preserve literal query',async()=>{
  const path='collection-settings/artist-suggestions';
  assert.equal((await forwardApi(request(path+'?q=A%25_'),path.split('/'))).status,200);
  assert.equal(observed.at(-1).url,'/api/v1/'+path+'?q=A%25_');
  const count=observed.length;
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,405);
  assert.equal((await forwardApi(request(path+'/unsafe'),[...path.split('/'),'unsafe'])).status,404);
  assert.equal(observed.length,count);
});

for(const field of ['publisher','studio'])test(`${field} suggestions retain the fixed read-only owner boundary`,async()=>{
  const path=`collection-settings/${field}-suggestions`;
  assert.equal((await forwardApi(request(path+'?q=A%25_'),path.split('/'))).status,200);
  assert.equal(observed.at(-1).url,'/api/v1/'+path+'?q=A%25_');
  const count=observed.length;
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,405);
  assert.equal((await forwardApi(request(path+'/unsafe'),[...path.split('/'),'unsafe'])).status,404);
  assert.equal(observed.length,count);
});

test('CSV imports forward only fixed private routes and bound actual file bytes',async()=>{
 const options=body=>({method:'POST',headers:{origin,'content-type':'text/csv'},body});
 const csv='Title,Artist,Format,release_id\nSynthetic,Test band,CD,1\n';
 assert.equal((await forwardApi(request('imports/preview?source=discogs',options(csv)),['imports','preview'])).status,201);
 assert.equal(observed.at(-1).body.toString(),csv);
 assert.equal(observed.at(-1).headers.authorization,`Bearer ${token}`);
 assert.equal((await forwardApi(request('imports/commit?source=discogs&reviewed_sha256='+ 'a'.repeat(64),options(csv)),['imports','commit'])).status,201);
 assert.equal((await forwardApi(request('imports'),['imports'])).status,200);
 assert.equal((await forwardApi(request(`imports/${id}/rows`),['imports',id,'rows'])).status,200);
 const count=observed.length;
 assert.equal((await forwardApi(request('imports/preview',options('x'.repeat(4*1024*1024+1))),['imports','preview'])).status,413);
 assert.equal((await forwardApi(request('imports/preview',post()),['imports','preview'])).status,415);
 assert.equal((await forwardApi(request('imports/preview'),['imports','preview'])).status,405);
 assert.equal((await forwardApi(request('imports/delete',options(csv)),['imports','delete'])).status,404);
 assert.equal((await forwardApi(request('imports/commit',{...options(csv),headers:{origin:'https://evil.test','content-type':'text/csv'}}),['imports','commit'])).status,403);
 assert.equal(observed.length,count);
});

test('collection group summaries are private read-only fixed routes',async()=>{
 assert.equal((await forwardApi(request('collection-groups?collection_type=comic&unassigned=true'),['collection-groups'])).status,200);
 assert.equal(observed.at(-1).url,'/api/v1/collection-groups?collection_type=comic&unassigned=true');
 const count=observed.length;
 assert.equal((await forwardApi(request('collection-groups',post()),['collection-groups'])).status,405);
 assert.equal((await forwardApi(request('collection-groups/delete'),['collection-groups','delete'])).status,404);
 assert.equal(observed.length,count);
});

test('reviewed import storage exposes only fixed bounded owner JSON routes',async()=>{
 const labels=`imports/${id}/storage-labels`,preview=`imports/${id}/storage-preview`,apply=`imports/${id}/storage-apply`;
 assert.equal((await forwardApi(request(labels+'?limit=21&offset=20'),labels.split('/'))).status,200);
 for(const path of [preview,apply]){
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,201);
  assert.equal((await forwardApi(request(path),path.split('/'))).status,405);
  assert.equal((await forwardApi(request(path,post('{}',{origin:'https://evil.test'})),path.split('/'))).status,403);
  assert.equal((await forwardApi(request(path,post('x'.repeat(65537))),path.split('/'))).status,413);
  assert.equal((await forwardApi(request(path,{method:'POST',headers:{origin,'content-type':'text/csv'},body:'x'}),path.split('/'))).status,415);
 }
 assert.equal((await forwardApi(request(labels,post()),labels.split('/'))).status,405);
 assert.equal((await forwardApi(request(apply+'/unsafe',post()),[...apply.split('/'),'unsafe'])).status,404);
});

test('configured barcode lookup permits JSON POST and private cover reads only', async()=>{
 const headers={Host:new URL(origin).host,Origin:origin,Cookie:`__Host-relicrat_session=${token}`,'Content-Type':'application/json'};
 const request=new Request(origin+'/api/v1/barcode-lookups/record',{method:'POST',headers,body:JSON.stringify({value:'012345678905',format:'UPC_A'})});
 const response=await forwardApi(request,['barcode-lookups','record']);assert.equal(response.status,201);
 const entry=observed.at(-1);assert.equal(entry.method,'POST');assert.equal(entry.url,'/api/v1/barcode-lookups/record');
 assert.equal(entry.headers.authorization,`Bearer ${token}`);assert.equal(entry.headers.cookie,undefined);
 const cover=await forwardApi(new Request(origin+'/api/v1/barcode-lookups/record/'+id+'/cover',{headers}),['barcode-lookups','record',id,'cover']);assert.equal(cover.status,200);
 const before=observed.length;
 assert.equal((await forwardApi(new Request(origin+'/api/v1/barcode-lookups/record',{headers}),['barcode-lookups','record'])).status,405);
 assert.equal((await forwardApi(new Request(origin+'/api/v1/barcode-lookups/private',{headers}),['barcode-lookups','private'])).status,404);
 assert.equal((await forwardApi(new Request(origin+'/api/v1/barcode-lookups/record/../cover',{headers}),['barcode-lookups','record','..','cover'])).status,404);
 assert.equal(observed.length,before);
});


test('collection authoring only allows authenticated contract reads and bounded same-origin previews', async () => {
  assert.equal((await forwardApi(request('collection-proposals/authoring'), ['collection-proposals','authoring'])).status, 200);
  assert.equal((await forwardApi(request('collection-proposals/preview', post()), ['collection-proposals','preview'])).status, 201);
  assert.equal((await forwardApi(request('collection-proposals/preview'), ['collection-proposals','preview'])).status, 405);
  assert.equal((await forwardApi(request('collection-proposals/activate', post()), ['collection-proposals','activate'])).status, 404);
  assert.equal((await forwardApi(request('custom-collections', post()), ['custom-collections'])).status, 201);
  assert.equal((await forwardApi(request(`custom-collections/${id}/copies`, post()), ['custom-collections',id,'copies'])).status, 201);
  assert.equal((await forwardApi(request(`custom-collections/${id}/delete`, post()), ['custom-collections',id,'delete'])).status, 404);
  assert.equal((await forwardApi(request('collection-proposals/preview', post('{}', {origin:'https://evil.test'})), ['collection-proposals','preview'])).status, 403);
  const guest = new Request(origin+'/api/v1/collection-proposals/authoring', {headers:{host:new URL(origin).host}});
  assert.equal((await forwardApi(guest, ['collection-proposals','authoring'])).status, 401);
});


test('custom definition revision routes retain fixed owner/method/origin boundaries',async()=>{
 for(const action of ['definition','definition-preview']){
  const path=`custom-collections/${id}/${action}`;
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,201);
  assert.equal((await forwardApi(request(path),path.split('/'))).status,405);
  assert.equal((await forwardApi(request(path,post('{}',{origin:'https://evil.test'})),path.split('/'))).status,403);
 }
 const path=`custom-collections/${id}/definition-history`;
 assert.equal((await forwardApi(request(path),path.split('/'))).status,200);
 assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,405);
});

test('checklist progress and reviewed matching retain fixed owner/method/origin boundaries',async()=>{
 const copy='22222222-2222-2222-2222-222222222222';
 for(const path of [`custom-collections/${id}/progress`,`custom-collections/${id}/copies/${copy}/checklist-history`]){
  assert.equal((await forwardApi(request(path),path.split('/'))).status,200);
  assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,405);
  const guest=new Request(origin+'/api/v1/'+path,{headers:{host:new URL(origin).host}});
  assert.equal((await forwardApi(guest,path.split('/'))).status,401);
 }
 const path=`custom-collections/${id}/copies/${copy}/checklist-match`;
 assert.equal((await forwardApi(request(path),path.split('/'))).status,200);
 assert.equal((await forwardApi(request(path,post()),path.split('/'))).status,201);
 assert.equal((await forwardApi(request(path,post('{}',{origin:'https://evil.test'})),path.split('/'))).status,403);
 assert.equal((await forwardApi(request(path+'/delete',post()),(path+'/delete').split('/'))).status,404);
});

test('duplicate decisions and undo require the owner and same-origin JSON writes', async () => {
  const decisions = `imports/${id}/duplicate-decisions`;
  const undo = `${decisions}/${id}/undo`;
  const guest = new Request(`${origin}/api/v1/${decisions}`, {headers:{host:new URL(origin).host}});
  assert.equal((await forwardApi(guest, decisions.split('/'))).status, 401);
  assert.equal((await forwardApi(request(decisions), decisions.split('/'))).status, 200);
  assert.equal((await forwardApi(request(undo), undo.split('/'))).status, 405);
  for (const path of [decisions, undo]) {
    const segments = path.split('/');
    assert.equal((await forwardApi(request(path, post('{}', {origin:'https://evil.test'})), segments)).status, 403);
    assert.equal((await forwardApi(request(path, post('{}', {'content-type':'text/csv'})), segments)).status, 415);
    assert.equal((await forwardApi(request(path, post()), segments)).status, 201);
  }
});

test('note edits accept only a same-origin POST for one copy, up to the longest note',async()=>{
  const path=`inventory/${id}/notes`;
  // Ten thousand characters at their largest: escaped control characters, then multi-byte text.
  for(const description of ['\u0001'.repeat(10000),'\u6f22'.repeat(10000),'\u{1f3b8}'.repeat(10000),'First line\nSecond line']){
    const body=JSON.stringify({description,expected_details_revision:2147483646,expected_identification_revision:2147483646});
    assert.equal((await forwardApi(request(path,post(body)),path.split('/'))).status,201);
    assert.equal(observed.at(-1).body.toString(),body);
  }
  const count=observed.length,body=JSON.stringify({description:null,expected_details_revision:0,expected_identification_revision:0});
  for(const method of ['GET','PUT','DELETE','PATCH'])assert.equal((await forwardApi(request(path,{method}),path.split('/'))).status,405,method);
  assert.equal((await forwardApi(request(path,post(body,{origin:'https://evil.test'})),path.split('/'))).status,403);
  for(const refused of [`${path}/extra`,`${path}/${id}`,'inventory/not-an-id/notes',`inventory/${id}x/notes`,`inventory/${id}/note`,'inventory/notes'])
    assert.equal((await forwardApi(request(refused,post(body)),refused.split('/'))).status,404,refused);
  assert.equal(observed.length,count);
});

for (const [kind, path] of [['barcode lookup', 'barcode-lookups/record'], ['title lookup', 'title-lookups/game'], ['save', 'inventory'], ['custom save', `custom-collections/${id}/copies`], ['read', 'collection-groups']])
test(`an API that never answers a ${kind} is described as what it was`, async t => {
  // The API accepts the request and stays silent. Only this test shortens the proxy's limit.
  let received = 0;
  const silent = createServer(() => { received++; });
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve));
  const limits = [], real = AbortSignal.timeout.bind(AbortSignal);
  AbortSignal.timeout = limit => { limits.push(limit); return real(200); };
  process.env.RELICRAT_API_URL = `http://127.0.0.1:${silent.address().port}`;
  t.after(() => { AbortSignal.timeout = real; process.env.RELICRAT_API_URL = apiOrigin; silent.closeAllConnections(); silent.close(); });
  const response = await forwardApi(request(path, kind === 'read' ? {} : post()), path.split('/'));
  assert.equal(response.status, 502);
  assert.deepEqual(limits, [30_000]);
  assert.equal(received, 1);
  assert.deepEqual(await response.json(), { detail: kind.endsWith('lookup') ? 'The lookup service did not answer. Try again or enter details manually.'
    : kind === 'read' ? 'Cannot reach the inventory API. Check the API service and try again.'
      : 'Save could not be confirmed. Refresh the inventory before retrying.' });
});
