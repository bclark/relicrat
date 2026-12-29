import {useEffect,useRef,useState} from 'react';
import {api} from '../lib/inventory-client';

type Counts={locations:Record<string,number>;totals:Record<string,number>;unassigned:number|null};
export type CountRead={counts?:Counts;failed:boolean;retry:()=>void};

export function itemCountText(count:number){
  return `${count} ${count===1?'item':'items'}`;
}

// A pending or failed read says so; only a confirmed zero reads as empty.
function pendingText(read:CountRead){
  return read.failed?'Count unavailable':'Loading count…';
}

// Everything in a location. What is directly there is worth adding only when more is nested inside.
export function locationCountText(read:CountRead,id:string){
  if(!read.counts)return pendingText(read);
  const total=read.counts.totals[id],direct=read.counts.locations[id];
  if(!total)return 'Empty';
  return itemCountText(total)+(direct&&direct!==total?`, ${direct} directly here`:'');
}

export function useLocationCopyCounts(query:string|null,refresh:number):CountRead{
  const [retry,setRetry]=useState(0);
  const key=`${query}:${refresh}:${retry}`;
  const [read,setRead]=useState<{key:string;counts?:Counts;failed?:boolean}>();
  useEffect(()=>{
    if(query===null)return;
    const controller=new AbortController();
    api<Counts>(`storage-locations/copy-counts?${query}`,{signal:controller.signal})
      .then(counts=>{
        const parameters=new URLSearchParams(query);
        const validCount=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
        if(!counts?.locations||!counts.totals
          ||parameters.getAll('location_id').some(id=>!validCount(counts.locations[id])||!validCount(counts.totals[id])||counts.totals[id]<counts.locations[id])
          ||(parameters.get('include_unassigned')==='true'&&!validCount(counts.unassigned))){
          throw new Error('Unreadable item counts');
        }
        if(!controller.signal.aborted)setRead({key,counts});
      })
      .catch(()=>{if(!controller.signal.aborted)setRead({key,failed:true});});
    return()=>controller.abort();
  },[query,key]);
  const current=read?.key===key?read:undefined;
  return {counts:current?.counts,failed:!!current?.failed,retry:()=>setRetry(value=>value+1)};
}

export function UnassignedLocationButton({busy,refresh,open}:{busy:boolean;refresh:number;open:()=>void}){
  const button=useRef<HTMLButtonElement>(null);
  const read=useLocationCopyCounts('include_unassigned=true',refresh);
  const text=read.counts?itemCountText(read.counts.unassigned??0):pendingText(read);
  return <div className="location-count-entry">
    <button ref={button} className="location-directory-link" type="button" disabled={busy} onClick={open} aria-label="Unassigned" aria-description={text}>
      <span>Unassigned</span><span className="location-copy-count" aria-hidden="true">{text}</span>
    </button>
    {read.failed&&<button type="button" disabled={busy} onClick={()=>{button.current?.focus();read.retry();}}>Retry unassigned count</button>}
  </div>;
}

// The open location's own path and total, straight under its name.
export function LocationTotal({path,read,busy}:{path:{id:string;name:string}[];read:CountRead;busy:boolean}){
  const text=useRef<HTMLParagraphElement>(null);
  return <div className="location-total">
    {path.length>2&&<p className="hint">In {path.slice(0,-1).map(place=>place.name).join(' / ')}</p>}
    <p ref={text} tabIndex={-1}>{locationCountText(read,path[path.length-1].id)}</p>
    {read.failed&&<button type="button" disabled={busy} onClick={()=>{text.current?.focus();read.retry();}}>Retry item count</button>}
  </div>;
}

// Nothing is placed directly in this location. Say where its items are, if they are further in.
export function LocationEmpty({location,read,query}:{location:{id:string;name:string};read:CountRead;query:string}){
  if(query)return <div className="empty"><h3>No matching items directly here</h3><p>This search covers only items placed directly in {location.name}. Clear the search to see them all.</p></div>;
  const total=read.counts?.totals[location.id],direct=read.counts?.locations[location.id];
  if(total===0)return <div className="empty"><h3>Nothing here yet</h3><p>Add an item to {location.name}, or choose More, then Move items here.</p></div>;
  return <div className="empty"><h3>No items directly here</h3><p>{
    read.failed?'Items in nested locations could not be counted.'
      :total===undefined?'Counting items in nested locations…'
      :total===direct?'Reload the page to see what changed.'
      :`${itemCountText(total)} ${total===1?'is':'are'} in the locations inside ${location.name}. Open one above to look inside.`
  }</p></div>;
}
