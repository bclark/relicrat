import {useEffect,useRef,useState} from 'react';
import {api,errorText,type Location} from '../lib/inventory-client';
import {locationCountText,useLocationCopyCounts} from './location-copy-counts';

const PAGE_SIZE = 20;

export default function LocationDirectory({parentId,open,busy,refresh,excludedId,page:shownPage,onPage}:{
  parentId?:string;
  excludedId?:string;
  open:(location:Location)=>void;
  busy:boolean;
  refresh:number;
  // Set together to keep the page number with the screen, so Back returns to it.
  page?:number;
  onPage?:(page:number)=>void;
}){
  const [ownPage,setOwnPage]=useState(0);
  const page=shownPage??ownPage,setPage=onPage??setOwnPage;
  const [locations,setLocations]=useState<Location[]|null>(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const countQuery=locations?.length?locations.slice(0,PAGE_SIZE).map(location=>`location_id=${location.id}`).join('&'):null;
  const counts=useLocationCopyCounts(countQuery,refresh);

  useEffect(()=>{
    const controller=new AbortController();
    const parent=parentId?`parent_id=${parentId}`:'root_only=true';
    api<Location[]>(`storage-locations?${parent}&limit=${PAGE_SIZE+1}&offset=${page*PAGE_SIZE}`,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted){setLocations(result);setError('');}})
      .catch(problem=>{if(!controller.signal.aborted)setError(errorText(problem));});
    return ()=>controller.abort();
  },[parentId,page,refresh,retry]);

  function changePage(next:number){
    setLocations(null);
    setError('');
    setPage(next);
  }

  // With nothing nested, one line is enough: the items below matter more.
  const quiet=!!parentId&&!error&&!page&&!locations?.length;
  return <section className="location-directory" data-quiet={quiet} aria-label={parentId?'Nested locations':'Top-level locations'}>
    <h2 ref={heading} tabIndex={-1}>{parentId?'Inside this location':'Top-level locations'}</h2>
    {error?<p role="alert" className="error">{error} <button type="button" disabled={busy} onClick={()=>{heading.current?.focus();setError('');setRetry(value=>value+1);}}>Retry locations</button></p>
      :locations===null?<p role="status">Loading locations…</p>
      :locations.length?<ul role="list">{locations.slice(0,PAGE_SIZE).map(location=>{
        const count=locationCountText(counts,location.id);
        return <li key={location.id}>
          <button type="button" className="location-directory-link" disabled={busy||location.id===excludedId} onClick={()=>open(location)} aria-label={location.name} aria-description={count}>
            <span>{location.name}</span><span className="location-copy-count" aria-hidden="true">{count}</span>
          </button>
        </li>;
      })}</ul>:<p>{parentId?'No nested locations.':'No locations yet. Choose Add location to create your first one.'}</p>}
    {!error&&counts.failed&&!!locations?.length&&<p role="status">Item counts could not be loaded. <button type="button" disabled={busy} onClick={()=>{heading.current?.focus();counts.retry();}}>Retry item counts</button></p>}
    {(page>0||(locations?.length??0)>PAGE_SIZE)&&<nav aria-label="Location pages" className="pagination">
      <button type="button" disabled={busy||page===0} onClick={()=>changePage(page-1)}>Previous locations</button>
      <span>Page {page+1}</span>
      <button type="button" disabled={busy||!locations||locations.length<=PAGE_SIZE} onClick={()=>changePage(page+1)}>Next locations</button>
    </nav>}
  </section>;
}
