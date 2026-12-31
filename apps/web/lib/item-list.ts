import {useEffect,useRef,useState} from 'react';
import {api,errorText,type CollectionTypeId,type InventoryCopy} from './inventory-client';

// A page of a numbered list, and how many items a phone list adds each time.
export const PAGE=20,STEP=40;
// The most items one read may ask for, and how many lists stay in memory for Back.
const MOST=100,KEPT=8;

type Rows={items:InventoryCopy[];more:boolean};
type Read=Rows&{key:string;busy:''|'first'|'again'|'more';error:string};
export type ItemRead=Rows&{
  // Nothing to show yet. A list that is only being checked again keeps its items and is not loading.
  loading:boolean;
  adding:boolean;
  // True once the last read has been answered.
  settled:boolean;
  error:string;
  loadMore:()=>void;
  retry:()=>void;
};

// Adds items after the ones already read. Each read starts at the last item it knows. When another item is there, or
// one comes back twice, something was added, moved or removed meanwhile: null asks for the list to be read again.
async function extend(path:string,have:InventoryCopy[],count:number,signal:AbortSignal):Promise<Rows|null>{
  const items=[...have],seen=new Set(items.map(item=>item.id)),goal=items.length+count;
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
  return {items,more};
}
async function readAgain(path:string,count:number,signal:AbortSignal):Promise<Rows>{
  for(let attempt=0;attempt<3;attempt++){const rows=await extend(path,[],count,signal);if(rows)return rows;}
  throw new Error('The list is changing. Wait a moment.');
}

// The items of one list. `page` reads a numbered page. Without it the list grows from the top, and keeps what it has
// while it is read again and when a read fails.
export function useItemList({path,page,refresh,off}:{path:string;page?:number;refresh:number;off:boolean}):ItemRead{
  const grows=page===undefined,key=grows?path:`${page}:${refresh}:${path}`;
  const kept=useRef(new Map<string,Rows>()),reading=useRef<AbortController|null>(null);
  const [state,setState]=useState<Read>({key:'',items:[],more:false,busy:'first',error:''});
  const [again,setAgain]=useState(0);
  // An earlier list is shown at once on Back, in full, so its position can be restored.
  const rows=state.key===key?state:grows&&kept.current.get(key)||{items:[],more:false};
  const now:Read=state.key===key?state:{key,...rows,busy:rows.items.length?'again':'first',error:''};
  const shown=useRef(now);
  useEffect(()=>{shown.current=now;});
  function keep(rows:Rows){
    if(grows){kept.current.delete(key);kept.current.set(key,rows);if(kept.current.size>KEPT)kept.current.delete(kept.current.keys().next().value!);}
    setState({key,...rows,busy:'',error:''});
  }
  useEffect(()=>{
    if(off)return;
    const controller=new AbortController(),have=grows?rows.items:[];
    reading.current=controller;
    setState({key,items:have,more:grows&&rows.more,busy:have.length?'again':'first',error:''});
    (grows?readAgain(path,Math.max(STEP,have.length),controller.signal)
      :api<InventoryCopy[]>(`inventory?limit=${PAGE+1}&offset=${page!*PAGE}${path}`,{signal:controller.signal}).then(items=>({items:items.slice(0,PAGE),more:items.length>PAGE})))
      .then(rows=>{if(!controller.signal.aborted)keep(rows);})
      .catch(problem=>{if(!controller.signal.aborted)setState(old=>({...old,busy:'',error:errorText(problem)}));});
    return()=>controller.abort();
  },[key,refresh,off,again]);
  function loadMore(){
    const {items,more,busy}=shown.current,controller=reading.current;
    if(off||busy||!more||!controller||controller.signal.aborted)return;
    shown.current={...shown.current,busy:'more'};
    setState(old=>({...old,busy:'more',error:''}));
    extend(path,items,STEP,controller.signal).then(rows=>rows||readAgain(path,items.length+STEP,controller.signal))
      .then(rows=>{if(!controller.signal.aborted)keep(rows);})
      .catch(problem=>{if(!controller.signal.aborted)setState(old=>({...old,busy:'',error:errorText(problem)}));});
  }
  return {items:now.items,more:now.more,error:now.error,loading:!off&&now.busy==='first',adding:now.busy==='more',settled:!now.busy,loadMore,
    // The whole list is read again, because what failed may have been the check of what is already here.
    retry:()=>setAgain(value=>value+1)};
}

// One heading of a grouped list. `id` is what its items share: a series, artist or title, or the place they are in.
export type Group={id:string|null;label:string|null;path?:string[];copy_count:number};
type GroupAnswer={value?:string|null;label:string|null;copy_count:number;storage_location_id?:string|null;path?:string[]};
const LOTS=100;

// Reads headings in the order of the list, only as far as `reached` says they are needed.
export function useGroups(path:string|null,refresh:number,reached:(groups:Group[])=>boolean){
  const [state,setState]=useState<{path:string|null;refresh:number;groups:Group[];done:boolean;error:string}>({path:null,refresh:0,groups:[],done:false,error:''});
  const current=path!==null&&state.path===path&&state.refresh===refresh,groups=current?state.groups:[];
  const needed=path!==null&&!(current&&(state.done||state.error||reached(groups)));
  useEffect(()=>{
    if(!needed)return;
    const controller=new AbortController();
    api<GroupAnswer[]>(`collection-groups?limit=${LOTS}&offset=${groups.length}${path}`,{signal:controller.signal})
      .then(read=>{if(!controller.signal.aborted)setState({path,refresh,done:read.length<LOTS,error:'',
        groups:[...groups,...read.map(({storage_location_id,value,label,path,copy_count})=>({id:storage_location_id===undefined?value??null:storage_location_id,label,path,copy_count}))]});})
      .catch(problem=>{if(!controller.signal.aborted)setState({path,refresh,groups,done:false,error:errorText(problem)});});
    return()=>controller.abort();
  },[path,refresh,needed,groups.length]);
  return {groups,done:current&&state.done,error:current?state.error:'',retry:()=>setState(old=>({...old,error:''}))};
}

export type CollectionCount={value:string;label:string;count:number};
const MANY=500;
// How many items each collection has for this search and place. The total is null when there are too many collections to add up.
export function useCollectionCounts(path:string|null,refresh:number){
  const [state,setState]=useState<{path:string|null;counts:CollectionCount[];total:number|null;error:string}>({path:null,counts:[],total:null,error:''});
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
      if(!controller.signal.aborted)setState({path,counts:all,total:complete?all.reduce((sum,one)=>sum+one.count,0):null,error:''});
    })().catch(problem=>{if(!controller.signal.aborted)setState({path,counts:[],total:null,error:errorText(problem)});});
    return()=>controller.abort();
  },[path,refresh,again]);
  const current=state.path===path;
  // Until the counts for a new search arrive the collections stay, without numbers.
  return {counts:state.counts,ready:current&&!state.error,total:current?state.total:null,error:current?state.error:'',retry:()=>setAgain(value=>value+1)};
}
