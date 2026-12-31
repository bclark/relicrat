'use client';
import {useEffect,useState} from 'react';
import {api,errorText,type CollectionTypeId,type InventoryCopy} from '../lib/inventory-client';
import {groupCode} from '../lib/navigation';
import CollectionRows from './collection-rows';
type Group={storage_location_id?:string|null;path?:string[];custom_collection_id?:string;collection_type:CollectionTypeId;value:string|null;label:string;copy_count:number};
// Two places with the same names around them are told apart by a short code.
const placeText=(group:Group)=>!group.storage_location_id?'No place yet':group.path&&group.path.length>1?group.path.join(' / '):group.label||'Location assigned';
// The page of groups, the open group's code and the page of its items. They are part of the address.
export type GroupPlace={groupPage:number;code:string;page:number};
type Read={key:string;items:InventoryCopy[];more:boolean;error:string};
const placeName=(group:Group,_:number,all:Group[])=>{const text=placeText(group);return group.storage_location_id&&all.some(other=>other!==group&&placeText(other)===text)?`${text} · Code ${group.storage_location_id.slice(0,8)}`:text;};
export default function GroupedCollection({place=false,setEmpty,within,type,noun,filters,filtered,refresh,busy,selected,open,chooseType,retry,at,go,closeGroup}:{place?:boolean;setEmpty:(filters:string)=>void;within:(place:string|null)=>string;type:''|'comic'|'record'|'movie';noun:string;filters:string;filtered:boolean;refresh:number;busy:boolean;selected:string|null;open:(id:string)=>void;chooseType:(type:CollectionTypeId,customId?:string)=>void;retry:()=>void;at:GroupPlace;go:(next:GroupPlace)=>void;closeGroup:()=>void}){
 const {groupPage,page}=at;
 const [groups,setGroups]=useState<Group[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [read,setRead]=useState<Read|null>(null);
 useEffect(()=>{const controller=new AbortController();setLoading(true);setError('');
  api<Group[]>(`collection-groups?limit=21&offset=${groupPage*20}${place?'&group_by=place':!type?'&split_custom=true':''}${filters}`,{signal:controller.signal}).then(result=>{if(!controller.signal.aborted){setGroups(place?result.map((group,at,all)=>({...group,value:group.storage_location_id??null,label:placeName(group,at,all)})):result);setEmpty(result.length||groupPage?'':filters);}}).catch(e=>{if(!controller.signal.aborted)setError(errorText(e));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();
 },[filters,groupPage,refresh]);
 // Series, artists, titles and places open here. Collections open as their own list.
 const opens=place||!!type;
 const active=opens&&at.code?groups.slice(0,20).find(group=>groupCode(group.value)===at.code)||null:null;
 const wanted=active?JSON.stringify([active.value,page,refresh]):'';
 useEffect(()=>{if(!wanted||!active)return;const controller=new AbortController();
  api<InventoryCopy[]>(`inventory?limit=21&offset=${page*20}${place?within(active.value):`${filters}&group=${encodeURIComponent(active.value||'')}`}`,{signal:controller.signal})
   .then(result=>{if(!controller.signal.aborted)setRead({key:wanted,items:result.slice(0,20),more:result.length>20,error:''});})
   .catch(e=>{if(!controller.signal.aborted)setRead({key:wanted,items:[],more:false,error:errorText(e)});});
  return()=>controller.abort();
 },[wanted,filters]);
 const reading=read?.key!==wanted,items=reading?[]:read!.items,more=!reading&&read!.more,readError=reading?'':read!.error;
 const label=place?'places':type?noun.toLowerCase():'collections';
 if(!loading&&!error&&!groups.length&&!groupPage)return <div className="empty" role="status">{filtered?<><h3>Nothing matches</h3><p>Try another collection, search or place.</p></>:type?<><h3>Nothing here yet</h3><p>Add an item to start this collection.</p></>:<><h3>No items yet</h3><p>Add an item to start your collection.</p></>}</div>;
 return <div>{!opens&&<p className="hint">Choose a collection to browse.</p>}
  <p role="status">{loading?'Loading groups…':error?'Groups unavailable':`${label.charAt(0).toUpperCase()+label.slice(1)}${groupPage||groups.length>20?' on this page':''}: ${Math.min(groups.length,20)}`}</p>
  {opens&&at.code&&!active&&!loading&&!error&&!!groups.length&&<p role="status">That group is not on this page any more. Choose one below.</p>}
  {error?<p className="error" role="alert">{error} <button type="button" className="text-button" onClick={retry}>Try again</button></p>:loading?null:!groups.length?<p>No more groups on this page. Go back a page.</p>:<ul className="inventory-list">{groups.slice(0,20).map(group=>{
   const expanded=active===group;
   return <li key={JSON.stringify([group.storage_location_id,group.collection_type,group.custom_collection_id,group.value])}><button className="inventory-row collection-group-toggle" disabled={busy} aria-expanded={opens?expanded:undefined} onClick={()=>{if(!opens)chooseType(group.collection_type,group.custom_collection_id);else if(expanded)closeGroup();else go({groupPage,code:groupCode(group.value),page:0});}}><strong>{group.label}</strong><span>{group.copy_count} {group.copy_count===1?'item':'items'}{opens?expanded?' · Close group':' · Open group':' · Browse collection'}</span></button>
    {expanded&&<section className="collection-group-members" aria-label={`${group.label} items`}>
     <div role="status">{reading?'Loading items…':readError?'Group unavailable':`${items.length} ${items.length===1?'item':'items'}${page||more?' on this page':''}`}</div>
     {readError?<p className="error" role="alert">{readError} <button type="button" className="text-button" onClick={retry}>Try again</button></p>:reading?null:!items.length?<p>No items on this page. Go back a page.</p>:<CollectionRows items={items} busy={busy} selected={selected} open={open}/>}
     <nav className="pagination" aria-label="Group item pages"><button disabled={busy||reading||!page} onClick={()=>go({...at,page:page-1})}>Previous items</button><span>Item page {page+1}</span><button disabled={busy||reading||!!readError||!more} onClick={()=>go({...at,page:page+1})}>Next items</button></nav>
    </section>}
   </li>;
  })}</ul>}
  {(groups.length>0||groupPage>0)&&<nav className="pagination" aria-label="Collection group pages"><button disabled={busy||loading||!groupPage} onClick={()=>go({groupPage:groupPage-1,code:'',page:0})}>Previous groups</button><span>Group page {groupPage+1}</span><button disabled={busy||loading||!!error||groups.length<=20} onClick={()=>go({groupPage:groupPage+1,code:'',page:0})}>Next groups</button></nav>}
 </div>;
}
