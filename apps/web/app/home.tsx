import {useEffect,useLayoutEffect,useRef,useState,type MutableRefObject} from 'react';
import {api,copyCodes,copyName,type InventoryCopy} from '../lib/inventory-client';
import {itemCountText} from './location-copy-counts';

type Check={id:string;name:string;unresolved:number};
type Group={collection_type:string;custom_collection_id?:string;label:string;copy_count:number};
type Read<T>={value?:T;failed?:boolean;at?:number;retry:()=>void};

const ARRIVALS=10,CHECKS=3,GROUPS=100;
// Collections whose newest items are looked through for a photo, when none of the new arrivals has one.
const COVERS=6;

const list=async <T,>(path:string,signal:AbortSignal)=>{
  const rows=await api<T[]>(path,{signal});
  if(!Array.isArray(rows))throw new Error('Unreadable list');
  return rows;
};
const readArrivals=(signal:AbortSignal)=>list<InventoryCopy>(`inventory?sort=recent&limit=${ARRIVALS}`,signal);
const readUnplaced=async(signal:AbortSignal)=>{
  const {unassigned}=await api<{unassigned:number|null}>('storage-locations/copy-counts?include_unassigned=true',{signal});
  if(typeof unassigned!=='number'||!Number.isSafeInteger(unassigned)||unassigned<0)throw new Error('Unreadable item count');
  return unassigned;
};
const readChecks=(signal:AbortSignal)=>list<Check>(`storage-locations/audits/open?limit=${CHECKS+1}`,signal);
// Every collection that has items, however many pages that takes.
async function readGroups(signal:AbortSignal){
  const groups:Group[]=[];
  for(;;){
    const page=await list<Group>(`collection-groups?split_custom=true&limit=${GROUPS}&offset=${groups.length}`,signal);
    groups.push(...page);
    if(page.length<GROUPS)return groups;
  }
}
const nothing=(value:unknown)=>value===0||Array.isArray(value)&&!value.length;

// Reads each time Home is shown. What was there stays until the answer comes, so Back returns to the same page.
// The exception is an answer of nothing from before a change: it may be wrong by now, so it is unknown again.
function useRead<T>(read:(signal:AbortSignal)=>Promise<T>,active:boolean,refresh:number):Read<T>{
  const [state,setState]=useState<Omit<Read<T>,'retry'>>({}),[again,setAgain]=useState(0);
  useLayoutEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    setState(old=>old.failed||old.at!==refresh&&nothing(old.value)?{}:old);
    read(controller.signal).then(value=>{if(!controller.signal.aborted)setState({value,at:refresh});},()=>{if(!controller.signal.aborted)setState({failed:true});});
    return()=>controller.abort();
  },[read,active,refresh,again]);
  return {...state,retry:()=>setAgain(value=>value+1)};
}

const photoOf=(copy:InventoryCopy)=>`/api/v1/inventory/${copy.id}/photos/${copy.preview_photo_id}`;
const keyOf=(kind:string,custom?:string|null)=>custom?'custom:'+custom:kind;

// One photo for each collection. It is decoration, so a failed read only leaves the letter in its place.
function useCovers(groups:Group[]|undefined,arrivals:InventoryCopy[]|undefined,active:boolean,refresh:number){
  const [found,setFound]=useState<Record<string,string>>({});
  const covers:Record<string,string>={...found};
  for(const copy of [...arrivals||[]].reverse())if(copy.preview_photo_id)covers[keyOf(copy.collection_type,copy.custom_collection_id)]=photoOf(copy);
  const ready=active&&!!groups&&!!arrivals;
  const wanted=ready?groups.map(group=>keyOf(group.collection_type,group.custom_collection_id)).filter(key=>!arrivals.some(copy=>copy.preview_photo_id&&keyOf(copy.collection_type,copy.custom_collection_id)===key)).slice(0,COVERS).join():'';
  useEffect(()=>{
    if(!wanted)return;
    const controller=new AbortController();
    for(const key of wanted.split(','))
      list<InventoryCopy>(`inventory?sort=recent&limit=${ARRIVALS}&${key.startsWith('custom:')?'custom_collection_id='+key.slice(7):`collection_type=${key}${key==='other'?'&exclude_custom=true':''}`}`,controller.signal)
        .then(copies=>{const copy=copies.find(copy=>copy.preview_photo_id);if(copy&&!controller.signal.aborted)setFound(old=>({...old,[key]:photoOf(copy)}));},()=>{});
    return()=>controller.abort();
  },[wanted,refresh]);
  return covers;
}

function Failed({children,busy,retry}:{children:string;busy:boolean;retry:()=>void}){
  return <p role="alert" className="error">{children} <button type="button" className="text-button" disabled={busy} onClick={event=>{
    // The button goes away, so keep the reader in this section.
    event.currentTarget.closest('section')?.querySelector('h2')?.focus({preventScroll:true});
    retry();
  }}>Try again</button></p>;
}

function Arrivals({copies,busy,open}:{copies:InventoryCopy[];busy:boolean;open:(id:string)=>void}){
  const code=copyCodes(copies),names=copies.map(copyName);
  return <ul className="home-arrivals">{copies.map((copy,at)=>{
    const catalog=copy.preview_photo_role==='catalog_cover';
    // Two cards with one name also say what tells the items apart.
    const apart=names.filter(name=>name===names[at]).length>1&&[copy.edition_label,copy.storage_location_name||(copy.storage_location_id?'Location assigned':'Unassigned'),code(copy).replace('Copy','Item')].filter(Boolean).join(' · ');
    return <li key={copy.id}><button type="button" className="quiet home-card" disabled={busy} onClick={()=>open(copy.id)} onFocus={event=>{
      // Browsers can leave a card that is reached with Tab half outside the row.
      if(event.currentTarget.matches(':focus-visible'))event.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'});
    }}>
      {copy.preview_photo_id?<img className="home-photo" src={photoOf(copy)} alt={catalog?'Catalog artwork':'Photo of your item'} loading="lazy"/>:<span className="home-photo">No photo</span>}
      <strong>{names[at]}</strong>
      {apart&&<small>{apart}</small>}
      {catalog&&<small aria-hidden="true">Catalog artwork</small>}
    </button></li>;
  })}</ul>;
}

// The first screen on a phone. Each part reads, fails and is read again on its own.
export default function PhoneHome({headingId,active,busy,refresh,pressed,search,openCopy,seeAll,openUnplaced,openCheck,openChecks,openCollection,add}:{
  // Only on phones, so focus never goes to this heading while wider windows hide it.
  headingId?:string;
  // True while this is the screen on show.
  active:boolean;
  busy:boolean;
  refresh:number;
  // The control that was used last, so focus can return to it.
  pressed:MutableRefObject<HTMLElement|null>;
  search:(words:string)=>void;
  openCopy:(id:string)=>void;
  seeAll:()=>void;
  openUnplaced:()=>void;
  openCheck:(id:string)=>void;
  openChecks:()=>void;
  openCollection:(value:string)=>void;
  add:()=>void;
}){
  const arrivals=useRead(readArrivals,active,refresh),unplaced=useRead(readUnplaced,active,refresh),checks=useRead(readChecks,active,refresh),groups=useRead(readGroups,active,refresh);
  const covers=useCovers(groups.value,arrivals.value,active,refresh);
  const words=useRef<HTMLInputElement>(null);
  const empty=(nothing(arrivals.value)||nothing(groups.value))&&!arrivals.value?.length&&!groups.value?.length;
  const sorted=unplaced.value===0&&checks.value?.length===0;
  const shownChecks=checks.value?.slice(0,CHECKS)||[];
  const heading=<h1 id={headingId} className="home-quiet" tabIndex={-1}>Your collections</h1>;
  if(empty)return <div className="phone-home home-empty">{heading}
    <p>Your collection has no items yet.</p>
    <button type="button" className="primary" disabled={busy} onClick={add}>Add an item</button>
  </div>;
  return <div className="phone-home" onClickCapture={event=>{pressed.current=(event.target as HTMLElement).closest('button');}}>{heading}
    <form className="home-search" role="search" onSubmit={event=>{
      event.preventDefault();
      const text=words.current?.value.trim();
      // Returning to the field would open the keyboard again, so focus goes to the top of Home.
      if(text){pressed.current=null;search(text);}
    }}>
      <label htmlFor="home-query" className="home-quiet">Search all items</label>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 16l4.5 4.5M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z"/></svg>
      <input id="home-query" ref={words} type="search" enterKeyHint="search" autoComplete="off" maxLength={200} disabled={busy} placeholder="Title, artist, studio or barcode"/>
    </form>
    <section aria-labelledby="home-arrivals-title">
      <div className="home-heading"><h2 id="home-arrivals-title" tabIndex={-1}>New arrivals</h2><button type="button" className="text-button" aria-label="See all items, newest first" disabled={busy} onClick={seeAll}>See all</button></div>
      {arrivals.failed?<Failed busy={busy} retry={arrivals.retry}>New arrivals could not be loaded.</Failed>
        :arrivals.value?<Arrivals copies={arrivals.value} busy={busy} open={openCopy}/>
        :<><p role="status" className="home-quiet">Loading new arrivals…</p><div className="home-arrivals" aria-hidden="true">{[1,2,3].map(at=><span key={at} className="home-card"><span className="home-photo"/></span>)}</div></>}
    </section>
    {!sorted&&<section aria-labelledby="home-sort-title">
      <h2 id="home-sort-title" tabIndex={-1}>To sort out</h2>
      {unplaced.failed&&<Failed busy={busy} retry={unplaced.retry}>Items without a place could not be counted.</Failed>}
      {checks.failed&&<Failed busy={busy} retry={checks.retry}>Contents checks could not be loaded.</Failed>}
      {(!!unplaced.value||shownChecks.length>0)&&<ul className="home-tasks">
        {!!unplaced.value&&<li><button type="button" className="quiet" disabled={busy} onClick={openUnplaced}><span>{itemCountText(unplaced.value)} {unplaced.value===1?'has':'have'} no place yet</span></button></li>}
        {shownChecks.map(place=><li key={place.id}><button type="button" className="quiet" disabled={busy} onClick={()=>openCheck(place.id)}><span>
          {place.name}{shownChecks.filter(other=>other.name===place.name).length>1&&` · ${place.id.slice(0,8)}`} has {place.unresolved} {place.unresolved===1?'thing':'things'} to look at
        </span></button></li>)}
        {(checks.value?.length||0)>CHECKS&&<li><button type="button" className="quiet" disabled={busy} onClick={openChecks}><span>See all places to look at</span></button></li>}
      </ul>}
      {!unplaced.failed&&!checks.failed&&(unplaced.value===undefined||checks.value===undefined)&&<><p role="status" className="home-quiet">Loading what to sort out…</p>
        <div className="home-waiting" aria-hidden="true">{unplaced.value===undefined&&<span/>}{checks.value===undefined&&<span/>}</div></>}
    </section>}
    <section aria-labelledby="home-collections-title">
      <h2 id="home-collections-title" tabIndex={-1}>Collections</h2>
      {groups.failed?<Failed busy={busy} retry={groups.retry}>Collections could not be loaded.</Failed>
        :groups.value?<nav aria-label="Collections"><ul className="home-collections">{groups.value.map(group=>{
          const key=keyOf(group.collection_type,group.custom_collection_id);
          return <li key={key}><button type="button" className="quiet" data-collection={key} disabled={busy} aria-label={group.label} aria-description={itemCountText(group.copy_count)} onClick={()=>openCollection(key)}>
            {covers[key]?<img src={covers[key]} alt="" loading="lazy"/>:<span className="home-letter">{group.label.slice(0,1)}</span>}
            <strong>{group.label}</strong><span className="home-count">{group.copy_count}</span>
          </button></li>;
        })}</ul></nav>
        :<><p role="status" className="home-quiet">Loading collections…</p><div className="home-waiting" aria-hidden="true"><span/><span/><span/></div></>}
    </section>
  </div>;
}
