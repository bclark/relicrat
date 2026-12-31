import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
// Each shape with the transform it is drawn with.
const shapes=text=>[...text.matchAll(/<path\b[^>]*>/g)].map(([tag])=>[/\btransform="([^"]+)"/.exec(tag)?.[1]||'',/\bd="([^"]+)"/.exec(tag)[1]]);
const box=text=>/viewBox="([^"]+)"/.exec(text)[1];
const drawn=(source,name)=>source.slice(source.indexOf(`export function ${name}(`)).split('\n}')[0];

test('the lettering and the rat on screen are the approved shapes',async()=>{
 const source=await read('../app/brand.tsx');
 for(const [name,file] of [['Lettering','../../../docs/brand/wordmark-PROPOSED.svg'],['Lettering','../../../docs/brand/wordmark-reversed-PROPOSED.svg'],['Rat','../../../docs/design/proposals/brand-kit-v2/assets/rat-head-PROPOSED.svg']]){
  const art=await read(file),here=drawn(source,name);
  assert.ok(shapes(art).length);assert.deepEqual(shapes(here),shapes(art),file);assert.equal(box(here),box(art),file);
 }
 // Only the lettering has a name. The rat is decoration.
 assert.match(drawn(source,'Lettering'),/role="img" aria-label="RelicRat"/);
 assert.match(drawn(source,'Rat'),/aria-hidden="true"/);assert.doesNotMatch(drawn(source,'Rat'),/aria-label|<title/);
});
test('the heading font is the recorded file, is small and has its license beside it',async()=>{
 const font=await readFile(new URL('../app/fonts/archivo-bold-latin.woff2',import.meta.url)),notes=await read('../app/fonts/README.md');
 assert.ok(notes.includes(createHash('sha256').update(font).digest('hex')));assert.ok(font.length<25_000);
 assert.match(await read('../app/fonts/OFL-Archivo.txt'),/SIL OPEN FONT LICENSE Version 1\.1/);
 assert.doesNotMatch(await read('../app/layout.tsx'),/next\/font\/google|https?:/);
});
