import {useEffect,useState} from 'react';
import {api,errorText} from '../lib/inventory-client';
import {locationLink} from '../lib/location-link';

type Row={id:string;name:string;unresolved:number};
const PAGE=20;

export default function OpenAuditLocations(){
  const [page,setPage]=useState(0);
  const [rows,setRows]=useState<Row[]|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    api<Row[]>(`storage-locations/audits/open?limit=${PAGE+1}&offset=${page*PAGE}`,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setRows(result);})
      .catch(problem=>{if(!controller.signal.aborted)setError(errorText(problem));});
    return()=>controller.abort();
  },[page]);

  function navigate(next:number){setRows(null);setError('');setPage(next);}

  return <section className="locations-needing-look" aria-label="Copies that need a look">
    <h2>Copies that need a look</h2>
    <p className="hint">Counts missing and extra copies still to review from every saved contents check. The same copy can be counted more than once if it came up in more than one check.</p>
    {error?<p role="alert">Could not load copies that need a look.</p>:!rows?<p role="status">Loading copies that need a look…</p>
      :rows.length?<ul>{rows.slice(0,PAGE).map(row=><li key={row.id}>
        <a href={locationLink(row.id)}>{row.name}</a> · {row.unresolved} missing or extra {row.unresolved===1?'copy':'copies'} to review
      </li>)}</ul>:<p>No copies need a look{page>0?' on this page':''}.</p>}
    {(page>0||(rows?.length??0)>PAGE)&&<nav aria-label="Copies that need a look pages" className="pagination">
      <button type="button" disabled={page===0} onClick={()=>navigate(page-1)}>Previous</button>
      <button type="button" disabled={!rows||rows.length<=PAGE} onClick={()=>navigate(page+1)}>Next</button>
    </nav>}
  </section>;
}
