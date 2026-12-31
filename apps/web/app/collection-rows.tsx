import {memo,useCallback,useId,useLayoutEffect,useRef} from 'react';
import {copyCodes,copyName,type CollectionTypeId,type CollectionTypes,type InventoryCopy} from '../lib/inventory-client';

type Props={items:InventoryCopy[];busy:boolean;selected:string|null;open:(id:string)=>void;groupByType?:boolean;paged?:boolean;types?:CollectionTypes|null;selection?:{ids:Set<string>;toggle:(copy:InventoryCopy)=>void}};

// Where a row says the item lives. A place whose name could not be read is still a place.
const placeText=(copy:InventoryCopy)=>copy.storage_location_name||(copy.storage_location_id?'Location assigned':'No place yet');
function metadata(copy:InventoryCopy){
 const creator=copy.record_details.artist||copy.movie_details?.media_format||copy.comic_details?.publisher||'';
 const extra=[copy.record_details.format,copy.edition_label].filter(Boolean);
 return <small>{creator}<span className="phone-copy-meta">{extra.length?(creator?' · ':'')+extra.join(' · '):''}</span></small>;
}
// Drawn again only when its own item changes, so a long list can grow without redrawing every row.
const Row=memo(function Row({copy,busy,pressed,open,code='',checked,toggle}:{copy:InventoryCopy;busy:boolean;pressed:boolean;open:(id:string)=>void;code?:string;checked?:boolean;toggle?:(copy:InventoryCopy)=>void}){
 const artwork=copy.preview_photo_role==='catalog_cover',place=placeText(copy);
 return <li className={toggle?'selectable-copy':undefined}>
   {toggle&&<label className="copy-select-control"><input type="checkbox" aria-label={['Select '+copyName(copy),copy.edition_label,copy.storage_location_name,code].filter(Boolean).join(' · ')} checked={checked} disabled={busy} onChange={()=>toggle(copy)}/></label>}
   <button disabled={busy} className="inventory-row copy-row" id={`copy-row-${copy.id}`} aria-label={`Open ${copyName(copy)}${copy.edition_label?` · ${copy.edition_label}`:''}`} aria-description={place+(copy.preview_photo_id&&artwork?'. Catalog artwork':'')} aria-pressed={pressed} onClick={()=>open(copy.id)}>
    <span className="copy-identity">{copy.preview_photo_id?<img className="copy-thumbnail" src={`/api/v1/inventory/${copy.id}/photos/${copy.preview_photo_id}`} alt={artwork?'Catalog artwork':'Photo of your copy'} loading="lazy" decoding="async"/>:<span className="copy-thumbnail no-art" aria-label="No artwork">{(copy.title||'').slice(0,1)||'—'}</span>}<strong title={copyName(copy)}>{copy.collection_type==='record'?(copy.title||copyName(copy)):copyName(copy)}</strong>{metadata(copy)}</span>
    <span className="copy-edition" title={copy.edition_label||undefined}>{copy.edition_label||'Not entered'}</span>
    <span className="copy-location" data-placed={!!copy.storage_location_name} data-loose={!copy.storage_location_id}>{place}</span>
   </button>
  </li>;
});

export default function CollectionRows({items,busy,selected,open,groupByType=false,paged=false,types,selection}:Props){
 const headingId=useId(),code=selection?copyCodes(items):null;
 const now=useRef({open,toggle:selection?.toggle});
 useLayoutEffect(()=>{now.current={open,toggle:selection?.toggle};});
 const press=useCallback((id:string)=>now.current.open(id),[]),toggle=useCallback((copy:InventoryCopy)=>now.current.toggle?.(copy),[]);
 function rows(copies:InventoryCopy[]){
  return <><div className="copy-columns" aria-hidden="true"><span>Item</span><span>Edition</span><span>Location</span></div><ul className="inventory-list">{copies.map(copy=>
   <Row key={copy.id} copy={copy} busy={busy} pressed={copy.id===selected} open={press} {...selection&&{code:code!(copy),checked:selection.ids.has(copy.id),toggle}}/>)}</ul></>;
 }
 if(!groupByType)return rows(items);
 const labels:Record<CollectionTypeId,string>={record:'Albums',comic:'Comics',movie:'Movies',game:'Video games',other:'Other finds'};
 return <div className="copy-type-groups">{(Object.keys(labels) as CollectionTypeId[]).map(type=>{
  const copies=items.filter(copy=>copy.collection_type===type&&!copy.custom_collection_id);
  return copies.length?<section className="copy-type-group" key={type} aria-labelledby={`${headingId}-${type}`}>
   <div className="copy-group-heading"><h3 id={`${headingId}-${type}`}>{types?.[type]?.plural_label||labels[type]}</h3><span>{copies.length}{paged?' on this page':''}</span></div>
   {rows(copies)}
  </section>:null;
 })}{Array.from(new Set(items.map(copy=>copy.custom_collection_id).filter((id):id is string=>!!id))).map(id=>{const copies=items.filter(copy=>copy.custom_collection_id===id);return <section className="copy-type-group" key={id}><div className="copy-group-heading"><h3>{copies[0].custom_collection_name||'Custom collection'}</h3><span>{copies.length}{paged?' on this page':''}</span></div>{rows(copies)}</section>;})}</div>;
}
