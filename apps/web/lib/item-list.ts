import {useEffect,useRef,useState} from 'react';
import {api,errorText,type CollectionTypeId,type InventoryCopy} from './inventory-client';

// A page of a numbered list, and how many items a phone list adds each time.
export const PAGE=20,STEP=40;
// The most items one read may ask for, and how many lists stay in memory for Back.
const MOST=100,KEPT=8;

// A list that was read in full less than MOMENTS ago is not checked on return to the app. After AGED, loading more reads
// all of it again. Rows do not change until the page has been still, with no finger on it, for STILL milliseconds.
const MOMENTS=10_000,AGED=60_000,STILL=250,NEWS=6000;

// `checked` is when the last read of the whole list began. `refresh` tells a change made here from one made elsewhere.
type Rows={items:InventoryCopy[];more:boolean;checked:number;refresh:number};
type Read=Rows&{key:string;busy:''|'first'|'again'|'more';error:string};
const NONE={items:[],more:false,checked:0,refresh:0};
export type ItemRead={
  items:InventoryCopy[];more:boolean;
  // Nothing to show yet. A list that is only being checked again keeps its items and is not loading.
  loading:boolean;
  adding:boolean;
  // True once the last read has been answered.
  settled:boolean;
  error:string;
  // True for a short time after a check found that the list had changed elsewhere.
  news:boolean;
  // Goes up when a check of the whole list ends, so the numbers beside it can be read again too.
  checks:number;
  loadMore:()=>void;
  retry:()=>void;
};

// Adds items after the ones already read. Each read starts at the last item it knows. When another item is there, or
// one comes back twice, something was added, moved or removed meanwhile: null asks for the list to be read again.
// A change before that item can go unseen, so a list is also read again in full when it is old.
async function extend(path:string,have:Rows,count:number,signal:AbortSignal):Promise<Rows|null>{
  const items=[...have.items],seen=new Set(items.map(item=>item.id)),goal=items.length+count;
  let more=true;
  while(more&&items.length<goal){
    // One item more than wanted shows whether the list goes on.
    const overlap=items.length?1:0,limit=Math.min(MOST,goal-items.length+1+overlap);
    const read=await api<InventoryCopy[]>(`inventory?limit=${limit}&offset=${items.length-overlap}${path}`,{signal});
    if(overlap&&read[0]?.id!==items[items.length-1].id)return null;
    more=read.length===limit;
    for(const item of read.slice(overlap,more?-1:undefined)){
      if(seen.has(item.id))return null;
      seen.add(item.id);items.push(item);
    }
  }
  return {...have,items,more};
}
async function readAgain(path:string,count:number,refresh:number,signal:AbortSignal):Promise<Rows>{
  for(let attempt=0;attempt<3;attempt++){const rows=await extend(path,{...NONE,checked:Date.now(),refresh},count,signal);if(rows)return rows;}
  throw new Error('The list is changing. Wait a moment.');
}

// Resolves when the list is on screen, no finger is on the page and it is not scrolling, so nothing moves under either.
let fingers=0,moved=0;
function watchPage(){
  const touch=(event:TouchEvent)=>{fingers=event.touches.length;moved=Date.now();},scroll=()=>{moved=Date.now();};
  const touches=['touchstart','touchend','touchcancel'] as const;
  for(const type of touches)document.addEventListener(type,touch,{capture:true,passive:true});
  window.addEventListener('scroll',scroll,{passive:true});
  return()=>{fingers=0;for(const type of touches)document.removeEventListener(type,touch,true);window.removeEventListener('scroll',scroll);};
}
function still(signal:AbortSignal,hidden:{current:boolean}){
  return new Promise<void>(done=>{(function look(){if(signal.aborted||!hidden.current&&!fingers&&Date.now()-moved>=STILL)done();else setTimeout(look,80);})();});
}

// The items of one list. `page` reads a numbered page. Without it the list grows from the top, and keeps what it has
// while it is read again and when a read fails. `covered` means another screen is over the list.
export function useItemList({path,page,refresh,off,covered}:{path:string;page?:number;refresh:number;off:boolean;covered:boolean}):ItemRead{
  const grows=page===undefined,key=grows?path:`${page}:${refresh}:${path}`;
  const kept=useRef(new Map<string,Rows>()),reading=useRef<AbortController|null>(null);
  const [state,setState]=useState<Read>({key:'',...NONE,busy:'first',error:''});
  const [again,setAgain]=useState(0),[checks,setChecks]=useState(0),[news,setNews]=useState<{key:string}|null>(null);
  // An earlier list is shown at once on Back, in full, so its position can be restored.
  const rows:Rows=state.key===key?state:grows&&kept.current.get(key)||NONE;
  const now:Read=state.key===key?state:{key,...rows,busy:rows.items.length?'again':'first',error:''};
  // `asked` is a press on Show more items while the list was being checked.
  const shown=useRef(now),asked=useRef(false),hidden=useRef(covered);
  useEffect(()=>{shown.current=now;});
  function keep(rows:Rows){
    if(grows){kept.current.delete(key);kept.current.set(key,rows);if(kept.current.size>KEPT)kept.current.delete(kept.current.keys().next().value!);}
    setState({key,...rows,busy:'',error:''});
  }
  // Puts a full read in place of what is shown. Items that are the same stay the same objects, so their rows are not drawn again.
  async function replace(read:Rows,signal:AbortSignal){
    const old=shown.current.key===key?shown.current:NONE,had=new Map(old.items.map(item=>[item.id,{item,text:JSON.stringify(item)}]));
    const items=read.items.map(item=>{const one=had.get(item.id);return one&&one.text===JSON.stringify(item)?one.item:item;});
    const differs=old.items.some((item,at)=>item!==items[at]),elsewhere=differs&&old.refresh===read.refresh;
    if(elsewhere)await still(signal,hidden);
    if(signal.aborted)return;
    keep({...read,items});
    if(old.items.length&&old.refresh===read.refresh)setChecks(value=>value+1);
    if(elsewhere)setNews({key});
  }
  function failed(problem:unknown,signal:AbortSignal,checking:boolean){
    asked.current=false;
    if(!signal.aborted)setState(old=>({...old,busy:'',error:(checking?'This list could not be checked for changes. ':'')+errorText(problem)}));
  }
  useEffect(()=>{
    if(off)return;
    const controller=new AbortController(),{signal}=controller,have=grows?rows:NONE,showing=have.items.length>0;
    reading.current=controller;asked.current=false;
    setState({key,...have,busy:showing?'again':'first',error:''});
    (grows?readAgain(path,Math.max(STEP,have.items.length),refresh,signal).then(read=>replace(read,signal))
      :api<InventoryCopy[]>(`inventory?limit=${PAGE+1}&offset=${page!*PAGE}${path}`,{signal}).then(items=>{if(!signal.aborted)keep({...NONE,items:items.slice(0,PAGE),more:items.length>PAGE});}))
      .catch(problem=>failed(problem,signal,showing));
    return()=>controller.abort();
  },[key,refresh,off,again]);
  function loadMore(){
    const {items,more,busy,checked}=shown.current,controller=reading.current;
    if(off||!more||!controller||controller.signal.aborted)return;
    if(busy==='again'){asked.current=true;setState(old=>({...old,busy:'more'}));return;}
    if(busy)return;
    const {signal}=controller,age=Date.now()-checked,old=age<0||age>=AGED,whole=()=>readAgain(path,items.length+STEP,refresh,signal).then(read=>replace(read,signal));
    shown.current={...shown.current,busy:'more'};
    setState(old=>({...old,busy:'more',error:''}));
    (old?whole():extend(path,shown.current,STEP,signal).then(rows=>{if(!rows)return whole();if(!signal.aborted)keep({items:rows.items,more:rows.more,checked:rows.checked,refresh:rows.refresh});}))
      .catch(problem=>failed(problem,signal,false));
  }
  useEffect(()=>{if(asked.current&&!now.busy){asked.current=false;loadMore();}});
  useEffect(watchPage,[]);
  // Back puts the page where it was just after the list is shown again.
  useEffect(()=>{hidden.current=covered;moved=Date.now();},[covered]);
  // Someone may have changed the collection on another device while the app was out of sight. A list under another
  // screen waits until it is shown, and one that is off reads everything when it comes back anyway.
  const [woke,setWoke]=useState(0),answered=useRef(0);
  useEffect(()=>{
    const seen=()=>{if(document.visibilityState==='visible')setWoke(value=>value+1);};
    document.addEventListener('visibilitychange',seen);
    return()=>document.removeEventListener('visibilitychange',seen);
  },[]);
  useEffect(()=>{
    if(covered||answered.current===woke)return;
    answered.current=woke;
    const age=Date.now()-shown.current.checked;
    if(grows&&!off&&(age<0||age>=MOMENTS))setAgain(value=>value+1);
  },[woke,covered,grows,off]);
  useEffect(()=>{if(!news)return;const timer=setTimeout(()=>setNews(null),NEWS);return()=>clearTimeout(timer);},[news]);
  return {items:now.items,more:now.more,error:now.error,loading:!off&&now.busy==='first',adding:now.busy==='more',settled:!now.busy,news:news?.key===key,checks,loadMore,
    // The whole list is read again, because what failed may have been the check of what is already here.
    retry:()=>setAgain(value=>value+1)};
}

// One heading of a grouped list. `id` is what its items share: a series, artist or title, or the place they are in.
export type Group={id:string|null;label:string|null;path?:string[];copy_count:number};
type GroupAnswer={value?:string|null;label:string|null;copy_count:number;storage_location_id?:string|null;path?:string[]};
const LOTS=100;

type Headings={
  path:string|null;
  // The reading that the headings come from. A failed refresh leaves this alone, so they never count as fresh.
  refresh:number;groups:Group[];done:boolean;error:string;
  // What failed: this refresh, with this many items in the list. `turn` goes up each time, so the next try always starts.
  failed:{refresh:number;loaded:number}|null;turn:number;
};

// Reads headings in the order of the list, only as far as `reached` says they are needed. `loaded` is how many items the
// list has. After a failure the earlier headings stay, and Try again, a new refresh or more items lead to another try.
export function useGroups(path:string|null,refresh:number,loaded:number,reached:(groups:Group[])=>boolean){
  const [state,setState]=useState<Headings>({path:null,refresh:-1,groups:[],done:false,error:'',failed:null,turn:0});
  // While the same headings are read again the earlier ones stay, so the items under them do not jump.
  const same=path!==null&&state.path===path,current=same&&state.refresh===refresh,groups=same?state.groups:[];
  const stopped=same&&state.failed?.refresh===refresh&&state.failed.loaded===loaded;
  const needed=path!==null&&!stopped&&!(current&&(state.done||reached(groups)));
  useEffect(()=>{
    if(!needed)return;
    // Only headings of this same reading are continued. Older ones are replaced, from the first one on.
    const controller=new AbortController(),found=current?[...groups]:[],least=current?groups.length+1:groups.length;
    (async()=>{
      let done=false;
      do{
        const read=await api<GroupAnswer[]>(`collection-groups?limit=${LOTS}&offset=${found.length}${path}`,{signal:controller.signal});
        found.push(...read.map(({storage_location_id,value,label,path,copy_count})=>({id:storage_location_id===undefined?value??null:storage_location_id,label,path,copy_count})));
        done=read.length<LOTS;
      }while(!done&&found.length<least);
      if(!controller.signal.aborted)setState(old=>({path,refresh,done,error:'',groups:found,failed:null,turn:old.turn}));
    })().catch(problem=>{if(!controller.signal.aborted)setState(old=>({...old.path===path?old:{path,refresh:-1,groups:[],done:false},error:errorText(problem),failed:{refresh,loaded},turn:old.turn+1}));});
    return()=>controller.abort();
  },[path,refresh,needed,current&&groups.length,state.turn]);
  return {groups,done:current&&state.done,error:same?state.error:'',retry:()=>setState(old=>({...old,error:'',failed:null,turn:old.turn+1}))};
}

export type CollectionCount={value:string;label:string;count:number};
const MANY=500;
// How many items each collection has for this search and place. The total is null when there are too many collections to add up.
export function useCollectionCounts(path:string|null,refresh:number){
  const [state,setState]=useState<{path:string|null;counts:CollectionCount[];total:number|null;ready:boolean;error:string}>({path:null,counts:[],total:null,ready:false,error:''});
  const [again,setAgain]=useState(0);
  useEffect(()=>{
    if(path===null)return;
    const controller=new AbortController();
    (async()=>{
      const counts=new Map<string,CollectionCount>();
      let complete=false;
      for(let offset=0;!complete&&offset<MANY;offset+=LOTS){
        const read=await api<{collection_type:CollectionTypeId;custom_collection_id?:string;label:string;copy_count:number}[]>(`collection-groups?split_custom=true&limit=${LOTS}&offset=${offset}${path}`,{signal:controller.signal});
        for(const {collection_type,custom_collection_id,label,copy_count} of read){const value=custom_collection_id?'custom:'+custom_collection_id:collection_type;counts.set(value,{value,label,count:copy_count});}
        complete=read.length<LOTS;
      }
      const all=[...counts.values()];
      if(!controller.signal.aborted)setState({path,counts:all,total:complete?all.reduce((sum,one)=>sum+one.count,0):null,ready:true,error:''});
    })().catch(problem=>{if(!controller.signal.aborted)setState(old=>({...old.path===path?old:{path,counts:[],total:null,ready:false},error:errorText(problem)}));});
    return()=>controller.abort();
  },[path,refresh,again]);
  const current=state.path===path;
  // Until the counts for a new search arrive the collections stay, without numbers. A failed refresh of the same ones keeps them.
  return {counts:state.counts,ready:current&&state.ready,total:current?state.total:null,error:current?state.error:'',retry:()=>setAgain(value=>value+1)};
}
