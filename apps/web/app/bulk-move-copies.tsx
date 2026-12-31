'use client';

import {useEffect,useId,useLayoutEffect,useRef,useState,type MutableRefObject} from 'react';
import CollectionRows from './collection-rows';
import {keptUntilClosed,useBackLayer,useLeaveCheck} from '../lib/use-navigation';
import type {Step} from '../lib/navigation';
import {copyCodes,api,ApiError,copyName,errorText,jsonSave,readLocationPath,type CollectionTypes,type InventoryCopy,type Location,type RunSave} from '../lib/inventory-client';

// `waiting` means `items` are rows from the list before, shown until this page is read. None of them can be chosen.
// `startAt` is a location's path, outermost first, chosen as the destination before copies are.
type Props={cancel:MutableRefObject<(()=>void)|null>;replaced:(next:Step)=>boolean;startAt?:Location[];active:boolean;items:InventoryCopy[];waiting?:boolean;busy:boolean;runSave:RunSave;types:CollectionTypes|null;selected:string|null;open:(id:string)=>void;reload:()=>void;close:()=>void;done:(message:string)=>void};

export default function BulkMoveCopies({cancel,replaced,startAt=[],active,items:listed,waiting=false,busy,runSave,types,selected,open,reload,close,done}:Props){
 const id=useId(),reviewDialog=useRef<HTMLDialogElement>(null);
 const selectionHeading=useRef<HTMLHeadingElement>(null),reviewHeading=useRef<HTMLHeadingElement>(null),errorMessage=useRef<HTMLParagraphElement>(null);
 const [picked,setCopies]=useState<InventoryCopy[]>([]);
 const [loaded,setLocations]=useState<Location[]>([]);
 // The starting location may be beyond the first page of destinations.
 const locations=[...loaded,...startAt.filter(place=>!loaded.some(other=>other.id===place.id))],started=startAt.at(-1);
 const [offset,setOffset]=useState(0),[version,setVersion]=useState(0),[more,setMore]=useState(false);
 const [loading,setLoading]=useState(true),[readError,setReadError]=useState('');
 const [destination,setDestination]=useState(started?.id||'');
 // Copies already in the starting location have nowhere to go while it is the destination.
 const movable=(copy:InventoryCopy)=>!started||destination!==started.id||copy.storage_location_id!==started.id;
 const items=listed.filter(movable),copies=picked.filter(movable);
 // The path shown for review is the path the save requires; never a cached label.
 const [review,setReview]=useState<Location[]|null>(null),[confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState(''),[blocked,setBlocked]=useState(false);
 const [checking,setChecking]=useState(false),pathRead=useRef<AbortController|null>(null);
 const locked=busy||checking,reviewedPath=review?.map(place=>place.name).join(' / ');
 const code=copyCodes(items),ids=new Set(copies.map(copy=>copy.id));
 // Phones get a modal sheet; wider screens keep the review in the page. The same
 // dialog is reopened when the width changes, so the draft review is kept.
 // While another screen covers this one it is closed: a hidden modal would freeze the page.
 // This runs with the change that covers or shows it, so a late close event never finds it closed and uncovered.
 useLayoutEffect(()=>{
  const panel=reviewDialog.current;
  if(!active||!review||!panel)return;
  const compact=window.matchMedia('(max-width:760px)');
  const place=()=>{
   const focused=panel.contains(document.activeElement)?document.activeElement as HTMLElement:null;
   if(panel.open)panel.close();
   if(compact.matches)panel.showModal();else panel.show();
   (focused||reviewHeading.current)?.focus();
  };
  place();compact.addEventListener('change',place);
  return()=>{compact.removeEventListener('change',place);if(panel.open)panel.close();};
 },[review,active]);
 // Starting a selection or ending a review moves here; coming back from another screen does not.
 useEffect(()=>{if(!review)selectionHeading.current?.focus();},[review]);
 useEffect(()=>()=>pathRead.current?.abort(),[]);
 useEffect(()=>{if(error)errorMessage.current?.focus();},[error]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setReadError('');
  api<Location[]>(`storage-locations?limit=100&offset=${offset}`,{signal:controller.signal})
   .then(result=>{if(!controller.signal.aborted){setLocations(old=>offset?[...old,...result]:result);setMore(result.length===100);}})
   .catch(problem=>{if(!controller.signal.aborted)setReadError(errorText(problem));})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[offset,version]);
 function path(place:Location){
  const names=[place.name],seen=new Set([place.id]);let parent=place.parent_id;
  while(parent&&!seen.has(parent)){seen.add(parent);const ancestor=locations.find(l=>l.id===parent);if(!ancestor){names.unshift('…');break;}names.unshift(ancestor.name);parent=ancestor.parent_id;}
  return names.join(' / ');
 }
 function toggle(copy:InventoryCopy){if(waiting)return;setCopies(old=>old.some(c=>c.id===copy.id)?old.filter(c=>c.id!==copy.id):[...old,copy]);setError('');}
 async function startReview(){
  const controller=new AbortController();pathRead.current=controller;setChecking(true);setError('');
  try{
   const path=await readLocationPath(destination,controller.signal);
   if(!controller.signal.aborted){setReview(path);setConfirmed(false);}
  }catch(problem){if(!controller.signal.aborted)setReadError(errorText(problem));}
  finally{if(!controller.signal.aborted)setChecking(false);}
 }
 async function move(){
  if(!review||!confirmed||blocked||!copies.length)return;
  try{
   await runSave(async()=>{
    const result=await api<{moved_count:number;unchanged_count:number}>(`storage-locations/${destination}/move-copies`,jsonSave({expected_path:review.map(({id,name})=>({id,name})),copies:copies.map(copy=>({id:copy.id,expected_storage_revision:copy.storage_revision}))}));
    done(`Moved ${result.moved_count} ${result.moved_count===1?'copy':'copies'} to ${reviewedPath}.${result.unchanged_count?` ${result.unchanged_count} already there; no extra history added.`:''}`);
   });
  }catch(problem){
   setError(errorText(problem));setConfirmed(false);
   if(problem instanceof ApiError&&(problem.status===409||problem.status===404||problem.uncertain))setBlocked(true);
  }
 }
 function changeSelection(){setReview(null);setConfirmed(false);setError('');}
 function cancelSelection(){if(blocked)reload();close();}
 // The top bar's Back does the same as Cancel selection.
 useLayoutEffect(()=>{cancel.current=cancelSelection;return()=>{cancel.current=null;};});
 // Browsers can close a modal without a cancelable request. Never hide a save or its outcome.
 function reviewClosed(){
  const panel=reviewDialog.current;
  if(!panel||panel.open||!active)return;
  if(busy||blocked)panel.showModal();else changeSelection();
 }
 const panel=useRef<HTMLElement>(null);
 // The sheet already says what the save is doing, so a refused Back only returns to those words.
 useBackLayer('move-review',reviewDialog,!!review,changeSelection,{leave:()=>busy||blocked?{hold:()=>(errorMessage.current||reviewHeading.current)?.focus()}:null});
 useLeaveCheck(panel,next=>copies.length?{ask:`You have ${copies.length} ${copies.length===1?'copy':'copies'} selected and nothing has moved. ${!next||replaced(next)?'If you leave, the selection is lost.':keptUntilClosed}`}:null,replaced);
 // Count places by identity: two boxes can share a name.
 const places=new Map(copies.filter(copy=>copy.storage_location_id).map(copy=>[copy.storage_location_id,copy.storage_location_name||'Assigned location']));
 const loose=copies.filter(copy=>!copy.storage_location_id).length;
 const assigned=places.size===1?[...places.values()][0]:`${places.size} places`;
 const from=!places.size?'Unassigned':`${assigned}${loose?`, and ${loose} unassigned ${loose===1?'copy':'copies'}`:''}`;
 return <section ref={panel} className="bulk-move" data-reviewing={!!review} aria-label="Move selected copies">
  {!review?<>
   <div className="bulk-move-actions"><h3 ref={selectionHeading} tabIndex={-1}>{copies.length} {copies.length===1?'copy':'copies'} selected</h3><button type="button" disabled={busy} onClick={cancelSelection}>Cancel selection</button></div>
   <p>Select individual copies on this page. Changing the search, filters or page clears the selection.</p>
   <div className="bulk-move-actions"><button type="button" disabled={locked||waiting||copies.length===items.length} onClick={()=>setCopies(items)}>Select all copies on this page</button><button type="button" disabled={locked||!copies.length} onClick={()=>setCopies([])}>Clear selection</button></div>
   {started&&destination===started.id&&<p>{items.length?`Copies already in ${started.name} are not listed.`:`Every copy on this page is already in ${started.name}. Try another page or search for a copy.`}</p>}
   <CollectionRows items={items} busy={locked||waiting} selected={selected} open={open} types={types} selection={{ids,toggle}}/>
   <label htmlFor={id+'-destination'}>Move selected copies to</label>
   <select id={id+'-destination'} value={destination} disabled={locked||loading||!!readError} onChange={e=>setDestination(e.target.value)}><option value="">Choose a box or shelf</option>{locations.map(place=><option key={place.id} value={place.id}>{path(place)}</option>)}</select>
   {loading&&<p role="status">Loading destinations…</p>}
   {checking&&<p role="status">Checking the destination…</p>}
   {readError&&<p className="error" role="alert">{readError} <button type="button" disabled={locked||loading} onClick={()=>{setDestination(started?.id||'');setOffset(0);setVersion(v=>v+1);}}>Reload destinations</button></p>}
   {more&&<button type="button" disabled={locked||loading||!!readError} onClick={()=>setOffset(offset+100)}>Load more destinations</button>}
   <button type="button" className="primary" disabled={locked||loading||!!readError||!copies.length||!destination} onClick={()=>void startReview()}>Review move</button>
  </>:<>
   <div className="move-review-selection" inert><h3>{copies.length} {copies.length===1?'copy':'copies'} selected</h3><CollectionRows items={copies} busy={false} selected={null} open={open} types={types}/></div>
   <dialog className="move-review" ref={reviewDialog} aria-labelledby={id+'-review'} onCancel={event=>{event.preventDefault();if(!busy&&!blocked)changeSelection();}} onClose={reviewClosed}>
   <h4 id={id+'-review'} ref={reviewHeading} tabIndex={-1}>Review move to {reviewedPath}</h4>
   <dl className="move-route"><div><dt>From</dt><dd>{from}</dd></div><div><dt>To</dt><dd>{reviewedPath}</dd></div></dl>
   <ul className="bulk-move-review">{copies.map(copy=><li key={copy.id}><strong>{copyName(copy)}</strong><span>{[copy.edition_label||'Edition not entered',code(copy)].filter(Boolean).join(' · ')}</span><span>From {copy.storage_location_name||(copy.storage_location_id?'assigned location':'Unassigned')}{copy.storage_location_id===destination?' · Already at destination':''}</span></li>)}</ul>
   <p>Each moved copy keeps its own history. If any selection or this destination has changed, none will move.</p>
   <label className="bulk-review-confirm"><input type="checkbox" checked={confirmed} disabled={busy||blocked} onChange={e=>setConfirmed(e.target.checked)}/><span>I reviewed these copies and their destination.</span></label>
   <div className="bulk-move-actions"><button type="button" className="primary" disabled={busy||blocked||!confirmed} onClick={()=>void move()}>Move {copies.length} {copies.length===1?'copy':'copies'}</button><button type="button" disabled={busy||blocked} onClick={changeSelection}>Change selection</button><button type="button" className="text-button" disabled={busy} onClick={cancelSelection}>Cancel selection</button></div>
   {busy&&<p role="status">Saving move… Keep this page open.</p>}
   {error&&<p ref={errorMessage} tabIndex={-1} className="error" role="alert">{error}</p>}
   {blocked&&<><p>Reload the copies to see where they are now, then start a new review.</p><button type="button" disabled={busy} onClick={reload}>Reload copies to review</button></>}
   </dialog>
  </>}
 </section>;
}
