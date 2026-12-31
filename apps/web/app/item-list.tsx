'use client';
import {useEffect,useLayoutEffect,useRef} from 'react';
import CollectionRows from './collection-rows';
import type {Group,ItemRead} from '../lib/item-list';
import type {CollectionTypes,InventoryCopy} from '../lib/inventory-client';

export type Grouping='type'|'place'|'';
// The same value that the headings are counted by. Only outer spaces are ignored, as the API does.
export function groupOf(copy:InventoryCopy,by:Grouping):string|null{
  if(by==='place')return copy.storage_location_id;
  return ((copy.collection_type==='record'?copy.record_details.artist:copy.title)||'').replace(/^ +| +$/g,'')||null;
}
// Names a heading. The places above it, and a short code if even those are the same, tell two boxes with one name apart.
export function groupNames(groups:Group[],by:Grouping,unknown:string){
  const text=(group:Group)=>JSON.stringify([group.label,group.path]),times=new Map<string,number>();
  for(const group of groups)times.set(text(group),(times.get(text(group))||0)+1);
  return (id:string|null,known?:Group,loadedName?:string|null)=>({
    // Until its heading is read, a place has the name on its items, and a series or an artist is its own name.
    name:id===null?by==='place'?'No place yet':unknown:known?.label||(by==='place'?loadedName||'Location assigned':id),
    inside:known?.path&&known.path.length>1?'In '+known.path.slice(0,-1).join(' / '):'',
    code:id&&known&&by==='place'&&times.get(text(known))!>1?'Code '+id.slice(0,8):'',
  });
}

const rowOf=(item:InventoryCopy)=>document.getElementById('copy-row-'+item.id);
// The row that says where the reader is. Rows that moved the same way as most of those on screen did not move themselves.
function placeIn(old:InventoryCopy[],items:InventoryCopy[]){
  let from=0,to=old.length;
  // The items follow each other down the page, so the first one on screen is found by halving.
  while(from<to){const middle=from+to>>1,box=rowOf(old[middle])?.getBoundingClientRect();if(!box?.height)return null;if(box.bottom>0)to=middle;else from=middle+1;}
  const at=new Map(items.map((item,index)=>[item.id,index])),stayed:{id:string;top:number;shift:number}[]=[],times=new Map<number,number>();
  for(let index=from;index<old.length;index++){
    const top=rowOf(old[index])!.getBoundingClientRect().top;if(top>window.innerHeight)break;
    const next=at.get(old[index].id);if(next===undefined)continue;
    const shift=next-index;stayed.push({id:old[index].id,top,shift});times.set(shift,(times.get(shift)||0)+1);
  }
  const most=Math.max(...times.values());
  return stayed.find(row=>times.get(row.shift)===most)||null;
}

// A list that grows as it is scrolled. A grouped one has a heading before each group's items.
export default function ItemList({list,by,groups,unknown,openGroup,busy,selected,open,types}:{
  list:ItemRead;by:Grouping;groups:Group[];unknown:string;openGroup:(id:string|null)=>void;
  busy:boolean;selected:string|null;open:(id:string)=>void;types:CollectionTypes|null;
}){
  const {items,more,adding,settled,error,loadMore}=list;
  const end=useRef<HTMLDivElement>(null),pressed=useRef(0);
  // Changes above the reader must not move what they are looking at. At the top of the page there is nothing above.
  const before=useRef(items),mark=useRef<ReturnType<typeof placeIn>>(null),held=useRef<string|undefined>(undefined);
  if(before.current!==items&&typeof window!=='undefined'){
    mark.current=window.scrollY>0?placeIn(before.current,items):null;
    held.current=document.activeElement?.closest('.item-list .copy-row')?.id;
  }
  useLayoutEffect(()=>{
    before.current=items;
    const was=mark.current,row=was&&document.getElementById('copy-row-'+was.id);mark.current=null;
    const by=row?row.getBoundingClientRect().top-was.top:0;
    if(Math.abs(by)>=1)window.scrollBy({top:by,behavior:'instant'});
    // The focused item is gone, so the keyboard goes on from the row that stayed.
    if(held.current&&!document.getElementById(held.current))row?.focus({preventScroll:true});
    held.current=undefined;
  },[items]);
  const load=useRef(loadMore);
  useEffect(()=>{load.current=loadMore;});
  // Watched again after each read, because the end may still be in view. A failed read waits for Try again.
  useEffect(()=>{
    if(!more||!settled||error||!end.current)return;
    const watch=new IntersectionObserver(seen=>{if(seen.some(entry=>entry.isIntersecting))load.current();},{rootMargin:'0px 0px 900px'});
    watch.observe(end.current);
    return()=>watch.disconnect();
  },[more,settled,error,items.length]);
  // After the button, reading goes on with the first item it added.
  useEffect(()=>{
    if(!pressed.current||items.length<=pressed.current)return;
    const next=items[pressed.current];pressed.current=0;
    document.getElementById('copy-row-'+next.id)?.focus({preventScroll:true});
  },[items]);
  const sections:{id:string|null;items:InventoryCopy[]}[]=[];
  if(by)for(const item of items){
    const id=groupOf(item,by),last=sections[sections.length-1];
    if(last&&last.id===id)last.items.push(item);else sections.push({id,items:[item]});
  }
  const known=new Map(groups.map(group=>[group.id,group])),names=groupNames(groups,by,unknown);
  const rows=(copies:InventoryCopy[])=><CollectionRows items={copies} busy={busy} selected={selected} open={open} types={types}/>;
  return <div className="item-list">
    {by?sections.map(({id,items:copies})=>{
      const group=known.get(id),{name,inside,code}=names(id,group,copies[0].storage_location_name);
      return <section key={JSON.stringify(id)} aria-label={name}>
        <h2 className="list-group"><button type="button" disabled={busy} onClick={()=>openGroup(id)}><span><strong>{name}</strong>{(inside||code)&&<small>{[inside,code].filter(Boolean).join(' · ')}</small>}</span>{group&&<span className="list-group-count">{group.copy_count} {group.copy_count===1?'item':'items'}</span>}</button></h2>
        {rows(copies)}
      </section>;
    }):rows(items)}
    <div className="list-foot" ref={end} tabIndex={-1} data-problem={!!error}>
      {error?<p className="error" role="alert">{error} <button type="button" className="text-button" onClick={()=>{end.current?.focus({preventScroll:true});list.retry();}}>Try again</button></p>
        :more?<button type="button" className="list-more" aria-disabled={adding} onClick={()=>{if(adding)return;pressed.current=items.length;loadMore();}}>{adding?'Loading more…':'Show more items'}</button>
        :<p className="list-end">End of the list. {items.length} {items.length===1?'item':'items'}.</p>}
    </div>
  </div>;
}
