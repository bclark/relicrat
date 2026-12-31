import {useEffect,useLayoutEffect,useRef,useState,type MutableRefObject,type ReactNode} from 'react';
import {api,copyCodes,copyName,loginLoading,type InventoryCopy} from '../lib/inventory-client';
import {itemCountText} from './location-copy-counts';

type Check={id:string;name:string;unresolved:number};
type Group={collection_type:string;custom_collection_id?:string;label:string;copy_count:number};
type Read<T>={value?:T;failed?:boolean;at?:number;retry:()=>void};

const ARRIVALS=10,CHECKS=3,GROUPS=100;
// Collections whose newest items are looked through for a photo, when none of the new arrivals has one.
const COVERS=6;
// How long one slow part may hold back the parts below it, in milliseconds.
const LIMIT=1000;
const lost={arrivals:'New arrivals could not be loaded.',unplaced:'Items without a place could not be counted.',checks:'Contents checks could not be loaded.'};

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
const settled=(read:Read<unknown>)=>!!read.failed||read.value!==undefined;
const none=(read:Read<unknown[]>)=>read.value?.length===0;
const stateOf=(read:Read<unknown>)=>read.failed?'failed':read.value===undefined?'waiting':read.value===0||Array.isArray(read.value)&&!read.value.length?'none':'ready';

// Reads each time Home is shown. What was there stays until the answer comes, so Back returns to the same page.
// The exception is an answer from before a change in the app: it may be wrong by now, so it is unknown again.
function useRead<T>(read:(signal:AbortSignal)=>Promise<T>,active:boolean,refresh:number):Read<T>{
  const [state,setState]=useState<Omit<Read<T>,'retry'>>({}),[again,setAgain]=useState(0);
  useLayoutEffect(()=>{
    if(!active)return;
    // Turning the phone can show Home while sign-in loads. Nobody is signed in to read for.
    if(loginLoading()){setState({failed:true});return;}
    const controller=new AbortController();
    setState(old=>old.at!==refresh?{}:old);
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
    if(!wanted||loginLoading())return;
    const controller=new AbortController();
    for(const key of wanted.split(','))
      list<InventoryCopy>(`inventory?sort=recent&limit=${ARRIVALS}&${key.startsWith('custom:')?'custom_collection_id='+key.slice(7):`collection_type=${key}${key==='other'?'&exclude_custom=true':''}`}`,controller.signal)
        .then(copies=>{const copy=copies.find(copy=>copy.preview_photo_id);if(copy&&!controller.signal.aborted)setFound(old=>({...old,[key]:photoOf(copy)}));},()=>{});
    return()=>controller.abort();
  },[wanted,refresh]);
  return covers;
}

const toHeading=(control:HTMLElement)=>control.closest('section')?.querySelector('h2')?.focus({preventScroll:true});

function Failed({children,busy,retry,quiet=false}:{children:string;busy:boolean;retry:()=>void;quiet?:boolean}){
  return <p role={quiet?undefined:'alert'} className="error">{children} <button type="button" className="text-button" disabled={busy} onClick={event=>{
    // The button goes away, so keep the reader in this section.
    toHeading(event.currentTarget);
    retry();
  }}>Try again</button></p>;
}

// Late cards all have the height of the placeholder they replace, so a long name is cut short there. Its button still has all of it.
function Arrivals({copies,busy,open,at:along,late=false}:{copies:InventoryCopy[];busy:boolean;open:(id:string)=>void;at:MutableRefObject<number>;late?:boolean}){
  const row=useRef<HTMLUListElement>(null);
  useLayoutEffect(()=>{row.current!.scrollLeft=along.current;},[along]);
  const code=copyCodes(copies),names=copies.map(copyName);
  return <ul ref={row} className="home-arrivals" onScroll={event=>{along.current=event.currentTarget.scrollLeft;}}>{copies.map((copy,at)=>{
    const catalog=copy.preview_photo_role==='catalog_cover';
    // Two cards with one name also say what tells the items apart.
    const apart=names.filter(name=>name===names[at]).length>1&&[copy.edition_label,copy.storage_location_name||(copy.storage_location_id?'Location assigned':'No place yet'),code(copy).replace('Copy','Item')].filter(Boolean);
    return <li key={copy.id}><button type="button" className="quiet home-card" data-home={copy.id} disabled={busy} onClick={()=>open(copy.id)} onFocus={event=>{
      // Browsers can leave a card that is reached with Tab half outside the row.
      if(event.currentTarget.matches(':focus-visible'))event.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'});
    }}>
      {copy.preview_photo_id?<img className="home-photo" src={photoOf(copy)} alt={catalog?'Catalog artwork':'Photo of your item'} loading="lazy"/>:<span className="home-photo">No photo</span>}
      <strong>{names[at]}</strong>
      {/* The code, when there is one, comes last. Late cards may cut the end off, so there it goes first. */}
      {apart&&<small>{(late?apart.reverse():apart).join(' · ')}</small>}
      {catalog&&<small aria-hidden="true">Catalog artwork</small>}
    </button></li>;
  })}</ul>;
}

function Show({children,busy,show}:{children:string;busy:boolean;show:()=>void}){
  return <button type="button" className="quiet" disabled={busy} onClick={event=>{toHeading(event.currentTarget);show();}}>{children}</button>;
}

function Unplaced({count,busy,open}:{count:number;busy:boolean;open:()=>void}){
  return <button type="button" className="quiet home-row" data-home="unplaced" disabled={busy} onClick={open}><span>{itemCountText(count)} {count===1?'has':'have'} no place yet</span></button>;
}

const Bar=()=><span className="home-bar" aria-hidden="true"/>;
const ArrivalsWaiting=()=><div className="home-arrivals" aria-hidden="true">{[1,2,3].map(at=><span key={at} className="home-card"><span className="home-photo"/></span>)}</div>;

// A part that is late, once the parts below it are on show. Everything it may come to say is laid out in one place and
// only one of them is seen, so the space is right for each of them at any width and text size.
function Late({now,of,loading,ready}:{now:string;of:Record<string,ReactNode>;loading:string;ready?:string}){
  return <><p role="status" className="home-quiet">{now==='waiting'?loading:now==='ready'&&ready}</p>
    <div className="home-late">{Object.entries(of).map(([state,content])=><div key={state} data-seen={state===now} inert={state!==now}>{content}</div>)}</div></>;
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
  const newest=useRead(readArrivals,active,refresh),unplaced=useRead(readUnplaced,active,refresh),checks=useRead(readChecks,active,refresh),held=useRead(readGroups,active,refresh);
  const covers=useCovers(held.value,newest.value,active,refresh);
  const words=useRef<HTMLInputElement>(null),along=useRef(0),home=useRef<HTMLDivElement>(null),left=useRef('');
  // Rows that were read again are new ones. If Back could not find the control that was used, it is on the heading until this can.
  useLayoutEffect(()=>{
    if(!active||!left.current||document.activeElement!==home.current?.querySelector('h1'))return;
    const control=home.current?.querySelector<HTMLElement>('[data-seen=true] [data-home="'+CSS.escape(left.current)+'"],:not([data-seen]) > [data-home="'+CSS.escape(left.current)+'"]');
    if(control){left.current='';control.focus({preventScroll:true});}
  });
  // Nothing from one of these two says little while the other is unknown, so it waits for the other.
  const arrivals=none(newest)&&!settled(held)?{retry:newest.retry}:newest,groups=none(held)&&!settled(newest)?{retry:held.retry}:held;
  const empty=none(newest)&&none(held);
  // A part shows its rows once every part above it has answered or failed, so a late answer moves nothing below it.
  // One slow part does not hold up the rest for longer than LIMIT. From then on it is late, and stays in the space it has.
  const upper={arrivals,unplaced,checks},[late,setLate]=useState<Partial<Record<keyof typeof upper,boolean>>>({});
  const slow=(Object.keys(upper) as (keyof typeof upper)[]).filter(part=>!settled(upper[part])&&!late[part]),waiting=slow.length>0;
  const slowNow=useRef(slow);slowNow.current=slow;
  useLayoutEffect(()=>{if(active)setLate({});},[active,refresh]);
  useEffect(()=>{
    if(!active||!waiting)return;
    const timer=setTimeout(()=>setLate(old=>({...old,...Object.fromEntries(slowNow.current.map(part=>[part,true]))})),LIMIT);
    return()=>clearTimeout(timer);
  },[active,waiting]);
  const show=(part:keyof typeof upper)=>setLate(old=>({...old,[part]:false}));
  const again=(part:keyof typeof upper)=>()=>{show(part);upper[part].retry();};
  const showUnplaced=!slow.includes('arrivals'),showChecks=showUnplaced&&!slow.includes('unplaced'),showGroups=showChecks&&!slow.includes('checks');
  const sorted=unplaced.value===0&&none(checks)&&!late.unplaced&&!late.checks;
  const shownChecks=checks.value?.slice(0,CHECKS)||[];
  const heading=<h1 id={headingId} className="home-quiet" tabIndex={-1}>Your collections</h1>;
  if(empty)return <div className="phone-home home-empty">{heading}
    <p>Your collection has no items yet.</p>
    <button type="button" className="primary" disabled={busy} onClick={add}>Add an item</button>
  </div>;
  return <div ref={home} className="phone-home" onClickCapture={event=>{pressed.current=(event.target as HTMLElement).closest('button');left.current=pressed.current?.dataset.home||'';}}>{heading}
    <form className="home-search" role="search" onSubmit={event=>{
      event.preventDefault();
      const text=words.current?.value.trim();
      // Returning to the field would open the keyboard again, so focus goes to the top of Home.
      if(text){pressed.current=null;left.current='';search(text);}
    }}>
      <label htmlFor="home-query" className="home-quiet">Search all items</label>
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 16l4.5 4.5M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z"/></svg>
      <input id="home-query" ref={words} type="search" enterKeyHint="search" autoComplete="off" maxLength={200} disabled={busy} placeholder="Title, artist, studio or barcode"/>
    </form>
    <section aria-labelledby="home-arrivals-title">
      <div className="home-heading"><h2 id="home-arrivals-title" tabIndex={-1}>New arrivals</h2><button type="button" className="text-button" aria-label="See all items, newest first" disabled={busy} onClick={seeAll}>See all</button></div>
      {late.arrivals?<Late now={stateOf(arrivals)} loading="Loading new arrivals…" of={{
          waiting:<ArrivalsWaiting/>,none:<p>No new arrivals.</p>,
          ready:<Arrivals copies={arrivals.value||[]} busy={busy} open={openCopy} at={along} late/>,
          failed:<Failed busy={busy} quiet={!arrivals.failed} retry={again('arrivals')}>{lost.arrivals}</Failed>,
        }}/>
        :arrivals.failed?<Failed busy={busy} retry={again('arrivals')}>{lost.arrivals}</Failed>
        :!arrivals.value?<><p role="status" className="home-quiet">Loading new arrivals…</p><ArrivalsWaiting/></>
        :arrivals.value.length?<Arrivals copies={arrivals.value} busy={busy} open={openCopy} at={along}/>:<p>No new arrivals.</p>}
    </section>
    {!sorted&&<section aria-labelledby="home-sort-title">
      <h2 id="home-sort-title" tabIndex={-1}>To sort out</h2>
      {(!showChecks||!showGroups)&&<p role="status" className="home-quiet">Loading what to sort out…</p>}
      {!showChecks?<div className="home-waiting" aria-hidden="true"><span/><span/></div>:<ul className="home-tasks">
        {late.unplaced?<li><Late now={stateOf(unplaced)} loading="Counting items without a place…" of={{
            waiting:<Bar/>,none:<p>Every item has a place.</p>,longest:<Unplaced count={99999} busy={busy} open={openUnplaced}/>,
            ready:<Unplaced count={unplaced.value||0} busy={busy} open={openUnplaced}/>,
            failed:<Failed busy={busy} quiet={!unplaced.failed} retry={again('unplaced')}>{lost.unplaced}</Failed>,
          }}/></li>
          :unplaced.failed?<li><Failed busy={busy} retry={again('unplaced')}>{lost.unplaced}</Failed></li>
          :!!unplaced.value&&<li><Unplaced count={unplaced.value} busy={busy} open={openUnplaced}/></li>}
        {late.checks?<li><Late now={stateOf(checks)} loading="Loading contents checks…" ready="Places to look at are ready to show." of={{
            waiting:<Bar/>,none:<p>No places to look at.</p>,
            ready:<Show busy={busy} show={()=>show('checks')}>Show places to look at</Show>,
            failed:<Failed busy={busy} quiet={!checks.failed} retry={again('checks')}>{lost.checks}</Failed>,
          }}/></li>
          :checks.failed?<li><Failed busy={busy} retry={again('checks')}>{lost.checks}</Failed></li>
          :!checks.value?<li aria-hidden="true"><Bar/></li>
          :<>{shownChecks.map(place=><li key={place.id}><button type="button" className="quiet home-row" data-home={place.id} disabled={busy} onClick={()=>openCheck(place.id)}><span>
            {place.name}{shownChecks.filter(other=>other.name===place.name).length>1&&` · ${place.id.slice(0,8)}`} has {place.unresolved} {place.unresolved===1?'thing':'things'} to look at
          </span></button></li>)}
          {checks.value.length>CHECKS&&<li><button type="button" className="quiet home-row" data-home="checks" disabled={busy} onClick={openChecks}><span>See all places to look at</span></button></li>}</>}
      </ul>}
    </section>}
    <section aria-labelledby="home-collections-title">
      <h2 id="home-collections-title" tabIndex={-1}>Collections</h2>
      {!showGroups||!settled(groups)?<><p role="status" className="home-quiet">Loading collections…</p><div className="home-waiting" aria-hidden="true"><span/><span/><span/></div></>
        :groups.failed?<Failed busy={busy} retry={groups.retry}>Collections could not be loaded.</Failed>
        :groups.value?.length?<nav aria-label="Collections"><ul className="home-collections">{groups.value.map(group=>{
          const key=keyOf(group.collection_type,group.custom_collection_id);
          return <li key={key}><button type="button" className="quiet" data-home={key} data-collection={key} disabled={busy} aria-label={`${group.label}, ${itemCountText(group.copy_count)}`} onClick={()=>openCollection(key)}>
            {covers[key]?<img src={covers[key]} alt="" loading="lazy"/>:<span className="home-letter">{group.label.slice(0,1)}</span>}
            <strong>{group.label}</strong><span className="home-count">{group.copy_count}</span>
          </button></li>;
        })}</ul></nav>
        :<p>No collections to show.</p>}
    </section>
  </div>;
}
