import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=await readFile(new URL('../lib/inventory-client.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source.replace(/^import .*'.\/navigation';$/m,''),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {copyName,locationNames}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const place=(id,name,parent_id=null)=>({id,name,parent_id});
test('copy names retain comic issue, album artist and untitled fallback',()=>{
 const copy={title:'The Amazing Spider-Man',collection_type:'comic',comic_details:{issue_number:'300'},record_details:{}};
 assert.equal(copyName(copy),'The Amazing Spider-Man #300');
 assert.equal(copyName({...copy,comic_details:{issue_number:'#301'}}),'The Amazing Spider-Man #301');
 assert.equal(copyName({...copy,collection_type:'record',title:'North Window',record_details:{artist:'Tideline'}}),'Tideline — North Window');
 assert.equal(copyName({...copy,title:null,description:null,comic_details:{}}),'Untitled copy');
});
test('unique locations and duplicate leaf names use complete parent paths without codes',()=>{
 const names=locationNames([place('a','Study'),place('b','Garage'),place('c','Shelf','a'),place('d','Shelf','b'),place('e','Box','c')]);
 assert.equal(names('a'),'Study');assert.equal(names('c'),'Study / Shelf');assert.equal(names('d'),'Garage / Shelf');assert.equal(names('e'),'Study / Shelf / Box');assert.equal(names(null),'Unassigned');
});
test('only identical paths need the first eight characters as a code',()=>{
 const places=[place('parent','Study'),place('12345678-a','Box','parent')];
 assert.equal(locationNames(places)('12345678-a'),'Study / Box');
 places.push(place('87654321-b','Box','parent'));
 assert.equal(locationNames(places)('12345678-a'),'Study / Box · 12345678');
 assert.equal(locationNames(places)('87654321-b'),'Study / Box · 87654321');
});
test('loading and failed name reads are distinct, and labels update as pages arrive',()=>{
 const places=[place('box','Box','shelf')];
 assert.equal(locationNames(places)('box'),'Loading parent… / Box');
 assert.equal(locationNames(places)('missing'),'Loading location…');
 const failed=locationNames(places,['box'],new Set(['shelf','missing']));
 assert.equal(failed('box'),'Parent name could not be loaded / Box');
 assert.equal(failed('missing'),'Location name could not be loaded');
 places.push(place('shelf','Shelf','room'),place('room','Study'));
 assert.equal(locationNames(places)('box'),'Study / Shelf / Box');
 assert.equal(locationNames([place('a','Box','b'),place('b','Shelf','a')])('a'),'Parent path unavailable / Shelf / Box');
});
test('an ancestor read only to complete a path does not add a code to a distinct option',()=>{
 const names=locationNames([place('a','Study'),place('b','Study'),place('c','Box','b')],['a','c']);
 assert.equal(names('a'),'Study');assert.equal(names('c'),'Study / Box');
});
