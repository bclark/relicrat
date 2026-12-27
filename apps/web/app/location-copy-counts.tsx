import {useEffect,useRef,useState} from 'react';
import {api} from '../lib/inventory-client';

type Counts={locations:Record<string,number>;unassigned:number|null};

export function copyCountText(count:number|undefined|null){
  return count==null?'Count unavailable':count===0?'No copies':`${count} ${count===1?'copy':'copies'}`;
}

export function useLocationCopyCounts(query:string|null,refresh:number){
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
        if(!counts?.locations||parameters.getAll('location_id').some(id=>!validCount(counts.locations[id]))
          ||(parameters.get('include_unassigned')==='true'&&!validCount(counts.unassigned))){
          throw new Error('Unreadable copy counts');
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
  const text=read.counts?copyCountText(read.counts.unassigned):read.failed?'Count unavailable':'Loading count…';
  return <div className="location-count-entry">
    <button ref={button} className="text-button location-directory-link" type="button" disabled={busy} onClick={open} aria-label="Unassigned copies" aria-description={text}>
      <span>Unassigned copies</span><span className="location-copy-count" aria-hidden="true">{text}</span>
    </button>
    {read.failed&&<button type="button" disabled={busy} onClick={()=>{button.current?.focus();read.retry();}}>Retry unassigned count</button>}
  </div>;
}
