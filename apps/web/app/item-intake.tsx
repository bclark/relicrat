'use client';
import {Fragment,useCallback,useEffect,useLayoutEffect,useRef,useState,type MutableRefObject} from 'react';
import CollectionFilter from './collection-filter';
import { GameContentsFields } from './game-contents';
import ObservationInput from './observation-input';
import BarcodeScanner from './barcode-scanner';
import CustomField,{normalizeCustomValues,replaceCustomValue,customValueText,type CustomValues} from './custom-field';
import type {SavedCollection} from './custom-collections';
import {useLeaveCheck,keptUntilClosed} from '../lib/use-navigation';
import {api,ApiError,copyName,errorText,jsonSave,lookupErrorText,type BarcodeReading,type CollectionSettings,type CollectionTypeId,type CollectionTypes,type InventoryCopy,type GameContents,type Location,type RunSave} from '../lib/inventory-client';

// `place` is the location page intake was opened from. It is only ever offered after saving.
export type IntakeStart={target:string;scope:string;name:string;entryId?:string;place?:Location;sequence:number};
// A save whose result the collector does not have yet. 'placing' is a separate save, sent after the item is confirmed.
export type UnclearSave=''|'saving'|'unclear'|'placing';
export type CopyStart='photo'|'storage';
type Candidate={id:string;title:string;description:string;source_url:string;cover_url:string|null;fields:Record<string,string>};
type ReviewedMatch=Candidate&{provider_label:string};
type Result={byTitle?:boolean;provider:string;provider_label:string;candidates:Candidate[]};
// `visible` stays true behind Manage collections, which leaves a lookup running; `covered` is true for every panel.
type Props={start:IntakeStart;visible:boolean;covered:boolean;types:CollectionTypes|null;settings:CollectionSettings|null;busy:boolean;runSave:RunSave;guard:MutableRefObject<()=>boolean>;unclearSave:MutableRefObject<UnclearSave>;itemDraft:MutableRefObject<boolean>;close:()=>void;check:(target:string)=>void;saved:(copy:InventoryCopy)=>void;changed:()=>void;openCopy:(id:string,at?:CopyStart)=>void};

const fieldsChanged='Item not saved. The fields in this collection changed. ';
const reloadChangedFields=fieldsChanged+'Reload them, then review your draft.',reviewChangedFields=fieldsChanged+'Review your draft, then save it.';

export default function ItemIntake({start,visible,covered,types,settings,busy,runSave,guard,unclearSave,itemDraft,close,check,saved,changed,openCopy}:Props){
 const [gameContents,setGameContents]=useState<GameContents>({});
 const [target,setTarget]=useState(''),[scope,setScope]=useState(''),[scopeName,setScopeName]=useState('All items');
 const [barcodeOpen,setBarcodeOpen]=useState(false),[scannerAttention,setScannerAttention]=useState(false),[scannerReading,setScannerReading]=useState(false);
 const scannerChanged=useCallback((attention:boolean,hasReading:boolean)=>{setScannerAttention(attention);setScannerReading(hasReading);},[]);
 const [scannerVersion,setScannerVersion]=useState(0),[manualError,setManualError]=useState('');
 const keptBarcode=useRef<HTMLDivElement>(null),barcodeOutcome=useRef<HTMLDivElement>(null),reloadFields=useRef<HTMLButtonElement>(null),pickerSequence=useRef(0);
 const [values,setValues]=useState<Record<string,string>>({}),[customValues,setCustomValues]=useState<CustomValues>({}),[custom,setCustom]=useState<SavedCollection|null>(null);
 const [reading,setReading]=useState<BarcodeReading|null>(null),[manual,setManual]=useState(''),[manualOpen,setManualOpen]=useState(false),[format,setFormat]=useState('UPC_A');
 const [result,setResult]=useState<Result|null>(null),[candidate,setCandidate]=useState<ReviewedMatch|null>(null),[chosen,setChosen]=useState<string[]>([]),[includeCover,setIncludeCover]=useState(false),[coverReady,setCoverReady]=useState(false),[coverFailed,setCoverFailed]=useState(false);
 const previous=useRef<Record<string,string>>({});
 const searchingTitle=useRef(false);
 const ownedRequest=useRef<AbortController|null>(null);
 const [ownedMatches,setOwnedMatches]=useState<InventoryCopy[]>([]);
 const [checkingOwned,setCheckingOwned]=useState(false);
 const [ownedError,setOwnedError]=useState(false);
 function resetOwnedCheck(){
  ownedRequest.current?.abort();
  setOwnedMatches([]);
  setCheckingOwned(false);
  setOwnedError(false);
 }
 const [definitionVersion,setDefinitionVersion]=useState(0),[loading,setLoading]=useState(false),[lookupBusy,setLookupBusy]=useState(false),[error,setError]=useState(''),[lookupError,setLookupError]=useState(''),[uncertain,setUncertain]=useState(false),[saving,setSaving]=useState(false),[completed,setCompleted]=useState<InventoryCopy|null>(null);
 const task=useRef<HTMLElement>(null),heading=useRef<HTMLHeadingElement>(null),unclear=useRef<HTMLDivElement>(null),fieldLabels=useRef<Record<string,string>>({}),lookupRequest=useRef<AbortController|null>(null),lastStart=useRef(0),destinationChosen=useRef(false),submitting=useRef(false);
 // A checklist entry fills the title once per opening. A field recheck also needs to know what was saved or loaded since it started.
 const entryUsed=useRef(0),savedItems=useRef(0),loadedRevision=useRef(0),refusedRevision=useRef(0);
 // Fields used in this draft stay on screen when late settings would hide them.
 const [usedFields,setUsedFields]=useState<string[]>([]);
 const customId=target.startsWith('custom:')?target.slice(7):'';
 const definition=customId?null:types?.[target as CollectionTypeId];
 const name=customId?custom?.name||'Selected collection':definition?.plural_label||'Selected collection';
 const dirty=Object.keys(gameContents).length>0||!!reading||Object.values(values).some(v=>v.trim())||Object.keys(normalizeCustomValues(customValues)).length>0;
 // Leaving also loses a barcode still being typed, a scan not used yet and a match whose suggestions are all switched off.
 const unfinished=dirty||!!candidate||scannerReading||(manualOpen&&!!manual.trim());
 const locked=busy||uncertain||loading;
 function canReplace(){return !uncertain&&!busy&&(!dirty||window.confirm('Discard this unfinished item and start in another collection?'));}
 guard.current=()=>!busy;
 const [placing,setPlacing]=useState(false),[placeProblem,setPlaceProblem]=useState<''|'refused'|'check'>(''),[placeError,setPlaceError]=useState('');
 const placeAlert=useRef<HTMLParagraphElement>(null),place=start.place;
 // The placed copy's current location name, and the confirmation a panel has covered since it was made.
 const [placedIn,setPlacedIn]=useState(''),[coveredCopy,setCoveredCopy]=useState<InventoryCopy|null>(null),shown=visible&&!covered;
 useEffect(()=>{if(placeError)placeAlert.current?.focus();},[placeError]);
 // Closing a panel shows the same confirmation again, so stop stating what may have changed meanwhile.
 useEffect(()=>{
  if(shown||!completed)return;
  setCoveredCopy(completed);
  if(place&&placeProblem==='refused'){setPlaceProblem('check');setPlaceError(`This copy was not placed in ${place.name}. Check where it is before placing it again.`);}
 },[shown,completed,placeProblem,place]);
 // The remembered name may be old, so read it once for the confirmation on screen. The move is already saved:
 // a failed read only leaves the name out, and hiding or replacing the confirmation ends the read.
 useEffect(()=>{
  if(!shown||!completed?.storage_location_id||coveredCopy===completed)return;
  const c=new AbortController();
  api<Location>(`storage-locations/${completed.storage_location_id}`,{signal:c.signal}).then(now=>{if(!c.signal.aborted)setPlacedIn(now.name);},()=>{});
  return()=>{c.abort();setPlacedIn('');};
 },[shown,completed,coveredCopy]);
 const saveState=uncertain?'unclear':saving?'saving':placing?'placing':'',held=!!saveState;
 useLayoutEffect(()=>{unclearSave.current=saveState;itemDraft.current=unfinished;},[saveState,unfinished]);
 useEffect(()=>{
  if(!held&&!unfinished)return;
  function warn(e:BeforeUnloadEvent){if(unclearSave.current||itemDraft.current){e.preventDefault();e.returnValue='';}}
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[held,unfinished]);
 useLeaveCheck(task,()=>{
  if(saveState)return {hold(){
   if(unclear.current){unclear.current.focus();return;}
   heading.current?.focus({preventScroll:true});task.current?.querySelector('button.primary')?.scrollIntoView({block:'nearest'});
  }};
  return unfinished?{ask:'Your unfinished item is not saved. '+keptUntilClosed}:null;
 });
 function clear(){lookupRequest.current?.abort();resetOwnedCheck();setLookupBusy(false);searchingTitle.current=false;setValues({});setGameContents({});setCustomValues({});setReading(null);setManual('');setManualError('');setManualOpen(false);setBarcodeOpen(false);setScannerAttention(false);setScannerReading(false);setScannerVersion(v=>v+1);setResult(null);setCandidate(null);setChosen([]);setIncludeCover(false);setCoverReady(false);setCoverFailed(false);setError('');setLookupError('');setCompleted(null);setPlaceProblem('');setPlaceError('');setUsedFields([]);}
 useEffect(()=>{
  if(!visible||!start.sequence||lastStart.current===start.sequence||((!types||!settings)&&!(start.target&&target)))return;
  lastStart.current=start.sequence;
  const pickedDuringStart=pickerSequence.current===start.sequence;
  const next=pickedDuringStart?target:start.target||(!dirty&&!destinationChosen.current?(settings?.status==='configured'&&types?.[settings.default_type]?settings.default_type:''):target);
  // An unclear save keeps its own draft and collection, wherever intake was reopened from.
  if(next!==target&&uncertain){setScope('');setScopeName(start.name);requestAnimationFrame(()=>unclear.current?.focus());return;}
  if(next!==target&&target&&!canReplace()){close();return;}
  if(next!==target){if(target)clear();setTarget(next);}
  if(start.target&&!pickedDuringStart&&next!==target)destinationChosen.current=false;
  setScope(pickedDuringStart?'':start.scope);setScopeName(start.name);setCompleted(null);setPlaceProblem('');setPlaceError('');
  // Late settings run this after the collector may have started, so never take focus from the form.
  requestAnimationFrame(()=>{if(!task.current?.contains(document.activeElement))(unclear.current||heading.current)?.focus();});
 },[start.sequence,visible,settings,types]);
 useEffect(()=>{
  if(uncertain){setLoading(false);return;}
  if(!customId){setCustom(null);setLoading(false);return;}
  // Recheck on reopening, but keep a loaded draft usable while the read is pending or fails.
  const loaded=custom?.id===customId;
  if(!loaded)setCustom(null);
  const c=new AbortController(),savedBefore=savedItems.current;setLoading(!loaded);setError('');
  api<SavedCollection>(`custom-collections/${customId}`,{signal:c.signal}).then(value=>{if(c.signal.aborted||unclearSave.current==='unclear')return;for(const field of value.proposal.type_definition.optional_fields)fieldLabels.current[field.id]=field.label;setCustom(value);loadedRevision.current=value.type_revision;if(value.type_revision>refusedRevision.current)setError(old=>old===reloadChangedFields?'':old);if(start.entryId&&start.target===target&&entryUsed.current!==start.sequence){entryUsed.current=start.sequence;const entry=value.proposal.collection.checklist.find(e=>e.id===start.entryId);if(entry&&entry.title.length<=value.proposal.type_definition.title.max_length)setValues(old=>({...old,title:old.title||entry.title}));else setError('The checklist entry is unavailable or its title is too long. Enter a title and review the checklist after saving.');}}).catch(e=>{if(!c.signal.aborted&&unclearSave.current!=='unclear'&&savedItems.current===savedBefore)setError(errorText(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();
 },[customId,start.sequence,definitionVersion,uncertain]);
 useEffect(()=>{if(!visible){lookupRequest.current?.abort();setLookupBusy(false);}return()=>lookupRequest.current?.abort();},[visible]);
 useEffect(()=>()=>ownedRequest.current?.abort(),[]);
 function changeTarget(next:string){if(next!==target&&target&&!canReplace())return;destinationChosen.current=true;pickerSequence.current=start.sequence;if(next===target)return;if(target)clear();setTarget(next);}
 useLayoutEffect(()=>{if(reading&&visible)keptBarcode.current?.focus();},[reading]);
 useLayoutEffect(()=>{
  const active=document.activeElement;
  if(reading&&visible&&(ownedMatches.length||result&&!result.byTitle||lookupError||ownedError)&&(!active||active===document.body||active===keptBarcode.current||active===barcodeOutcome.current))barcodeOutcome.current?.focus();
 },[ownedMatches,result,lookupError,ownedError,reading,visible]);
 const hasBarcodeResults=!!reading&&(checkingOwned||ownedError||ownedMatches.length>0||lookupBusy||!!lookupError||!!(result&&!result.byTitle));
 function edit(key:string,value:string){
  if(key==='title'){
   if(result?.byTitle)setResult(null);
   if(searchingTitle.current){lookupRequest.current?.abort();searchingTitle.current=false;setLookupBusy(false);}
  }setValues(old=>({...old,[key]:value}));setChosen(old=>old.filter(v=>v!==key));previous.current[key]=value;}
 async function lookup(value:BarcodeReading|string){
  lookupRequest.current?.abort();const c=new AbortController();lookupRequest.current=c;setLookupError('');setResult(null);setLookupBusy(true);
  // The web app ends a silent lookup after 30 seconds. This later limit is for when the web app itself does not answer.
  const byTitle=typeof value==='string';searchingTitle.current=byTitle;
  try{
   const response=await api<Result>(byTitle?'title-lookups/game':`barcode-lookups/${definition!.id}`,
    {...jsonSave(byTitle?{title:value}:value),signal:AbortSignal.any([c.signal,AbortSignal.timeout(35000)])});
   if(!c.signal.aborted)setResult({...response,byTitle});
  }catch(e){if(!c.signal.aborted)setLookupError(lookupErrorText(e));}finally{if(!c.signal.aborted){searchingTitle.current=false;setLookupBusy(false);}}
 }
 async function observe(value:BarcodeReading){
  lookupRequest.current?.abort();
  searchingTitle.current=false;
  setLookupBusy(false);setLookupError('');
  resetOwnedCheck();
  setReading(value);setResult(null);setCandidate(null);setIncludeCover(false);setCoverReady(false);setCoverFailed(false);
  if(definition?.id==='game'){
   const request=new AbortController();
   ownedRequest.current=request;
   setCheckingOwned(true);
   const query=new URLSearchParams({collection_type:'game',barcode:value.value,barcode_format:value.format,limit:'10'});
   try{
    const copies=await api<InventoryCopy[]>(`inventory?${query}`,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000)])});
    if(request.signal.aborted)return;
    if(copies.length){setOwnedMatches(copies);return;}
   }catch{
    if(request.signal.aborted)return;
    setOwnedError(true);
   }finally{
    if(!request.signal.aborted)setCheckingOwned(false);
   }
  }
  if(definition?.lookup)void lookup(value);
 }
 function addAnotherCopy(){
  setOwnedMatches([]);
  document.getElementById('find-title')?.focus();
  if(reading&&definition?.lookup)void lookup(reading);
 }
 function useManualBarcode(){if(locked)return;if(!manual.trim()){setManualError('Enter a barcode before using it.');document.getElementById('typed-barcode')?.focus();return;}setManualError('');void observe({value:manual,format,supplement:null});setManualOpen(false);}
 function choose(value:Candidate){previous.current={...values};const keys=definition!.entry_order.filter(k=>value.fields[k]&&(result?.byTitle||!values[k]?.trim()));setValues(old=>({...old,...Object.fromEntries(keys.map(k=>[k,value.fields[k]]))}));setChosen(keys);setCandidate({...value,provider_label:result!.provider_label});setResult(null);setIncludeCover(false);setCoverReady(false);setCoverFailed(false);}
 function toggleField(key:string,on:boolean){setValues(old=>({...old,[key]:on?candidate!.fields[key]:previous.current[key]||''}));setChosen(old=>on?[...old.filter(v=>v!==key),key]:old.filter(v=>v!==key));}
 const customFields=custom?.proposal.type_definition.optional_fields||[];
 const enteredCustom=normalizeCustomValues(customValues);
 const removedFields=custom?Object.keys(enteredCustom).filter(id=>!customFields.some(field=>field.id===id)):[];
 async function submit(){
  if(!target){document.getElementById('intake-destination')?.focus();return;}
  if(customId&&!loading&&!custom){setError('The collection fields could not be loaded. Reload them before saving this item.');requestAnimationFrame(()=>reloadFields.current?.focus());return;}
  if(submitting.current||busy||loading||checkingOwned||ownedMatches.length>0||uncertain||!values.title?.trim()||(!customId&&!definition)||(customId&&!custom))return;
  const payload=customId?{request_id:crypto.randomUUID(),title:values.title.trim(),description:values.notes?.trim()||null,custom_details:Object.fromEntries(Object.entries(enteredCustom).filter(([id])=>!removedFields.includes(id))),expected_type_revision:custom!.type_revision}:{title:values.title.trim(),description:values.notes?.trim()||null,collection_type:definition!.id,...(definition!.id==='game'?{game_contents:gameContents}:{}),barcode:reading,edition_label:values.edition?.trim()||null,record_details:definition!.id==='record'?{artist:values.artist?.trim()||null,format:values.format?.trim()||null}:{},comic_details:definition!.id==='comic'?{issue_number:values.issue_number?.trim()||null,publisher:values.publisher?.trim()||null}:{},movie_details:definition!.id==='movie'?{media_format:values.media_format?.trim()||null,studio:values.studio?.trim()||null}:{},catalog_cover:includeCover&&coverReady&&candidate?{provider:definition!.lookup!.provider,candidate_id:candidate.id}:null};
  submitting.current=true;entryUsed.current=start.sequence;setSaving(true);lookupRequest.current?.abort();setLookupBusy(false);
  try{await runSave(async()=>{setError('');const copy=await api<InventoryCopy>(customId?`custom-collections/${customId}/copies`:'inventory',jsonSave(payload));savedItems.current++;clear();setCompleted(copy);saved(copy);requestAnimationFrame(()=>heading.current?.focus());});}catch(e){
   // A custom 409 means this save's identifier is already on a copy, so it does not prove that nothing was saved.
   if(e instanceof ApiError&&(e.uncertain||(customId&&e.status===409))){setUncertain(true);requestAnimationFrame(()=>unclear.current?.focus());}
   // 412 is answered before anything is written.
   else if(customId&&e instanceof ApiError&&e.status===412){
    // A recheck can bring the new fields before the refusal arrives, so there may be nothing left to reload.
    refusedRevision.current=custom!.type_revision;
    setError(loadedRevision.current>refusedRevision.current?reviewChangedFields:reloadChangedFields);
   }else setError(errorText(e));
  }finally{submitting.current=false;setSaving(false);}
 }
 // One ordinary revision-checked move, sent only when the collector asks for it.
 async function placeCopy(){
  if(!completed||!place||completed.storage_location_id||placeProblem||busy)return;
  function report(problem:'refused'|'check',message:string){setPlaceProblem(problem);setPlaceError(message);}
  await runSave(async()=>{
   setPlacing(true);
   try{
    setCompleted(await api<InventoryCopy>(`inventory/${completed.id}/location`,jsonSave({storage_location_id:place.id,expected_storage_revision:completed.storage_revision})));
    requestAnimationFrame(()=>heading.current?.focus());
   }catch(e){
    if(!(e instanceof ApiError)||e.uncertain){report('check',`Placing this copy in ${place.name} could not be confirmed. Check where it is before placing it again.`);return;}
    const reason=e.status===404?`${place.name} is no longer available.`:e.status===409?'This copy changed elsewhere.':e.message;
    // A refusal says this move did not happen, not where the copy is now. Reading it is not another try.
    const now=e.status===401?completed:await api<InventoryCopy>(`inventory/${completed.id}`).catch(()=>null);
    if(now&&!now.storage_location_id){setCompleted(now);report('refused',`${reason} This copy was not placed. It is saved and still Unassigned.`);}
    else report('check',now?`${reason} It is saved, but it is no longer Unassigned. Check where it is before placing it again.`:`This copy was not placed in ${place.name}. Check where it is before placing it again.`);
   }finally{setPlacing(false);changed();}
  });
 }
 function confirmation(copy:InventoryCopy){
  const placed=!!copy.storage_location_id,offer=!!place&&!placed&&!placeProblem,wasCovered=coveredCopy===copy;
  const status=placeProblem==='check'?'Its place needs checking.'
   :placeProblem?'This copy is still Unassigned.'
   :placed?(placedIn?`This copy is now in ${placedIn}.`:'This copy was placed. View item shows where it is.')
   :wasCovered?'':'This copy is unassigned and has no photos yet.';
  return <>
   <p role="status">Saved in {name}.{status&&` ${status}`}</p>
   {placeError&&<p ref={placeAlert} tabIndex={-1} role="alert" className="error">{placeError}</p>}
   {offer&&<div className="intake-place"><p>{wasCovered?'This copy is saved.':'This copy is saved and still Unassigned.'} Placing it is a separate save, and you can skip it.</p><button type="button" className="primary" disabled={busy} onClick={()=>void placeCopy()}>{placing?'Placing…':`Place in ${place!.name}`}</button></div>}
   <div className="intake-actions">
    {placeProblem==='check'&&<button type="button" className="primary" disabled={busy} onClick={()=>openCopy(copy.id,'storage')}>Check this copy</button>}
    {placeProblem==='refused'&&<button type="button" className="primary" disabled={busy} onClick={()=>openCopy(copy.id,'storage')}>Place in a box or shelf</button>}
    <button type="button" className={offer||placeProblem?undefined:'primary'} disabled={busy} onClick={()=>openCopy(copy.id,'photo')}>Add a photo of this copy</button>
    {!placed&&!placeProblem&&<button type="button" disabled={busy} onClick={()=>openCopy(copy.id,'storage')}>Place in a box or shelf</button>}
    <button type="button" disabled={busy} onClick={()=>openCopy(copy.id)}>View item</button>
    <button type="button" disabled={busy} onClick={()=>{setCompleted(null);setPlaceProblem('');setPlaceError('');heading.current?.focus();}}>Add another item</button>
   </div>
   <p className="hint">Photos and places save separately from this copy.</p>
  </>;
 }
 function input(key:string){
  // One control for every type, so the title field is never replaced under the cursor.
  if(key==='title')return <Fragment key={key}><label htmlFor="find-title">{customId?custom?.proposal.type_definition.title.label||'Title':definition?.title.label||'Title'}</label><ObservationInput id="find-title" required field={definition?.id==='game'?definition.title:{max_length:custom?.proposal.type_definition.title.max_length||definition?.title.max_length||500,placeholder:''}} suggestionsPath={definition?.id==='game'?'collection-settings/game-suggestions/title':undefined} value={values.title||''} change={value=>edit('title',value)}/>{definition?.title_lookup&&<><button type="button" disabled={locked||lookupBusy||checkingOwned||ownedMatches.length>0||(values.title||'').trim().length<2} onClick={()=>void lookup(values.title.trim())}>Search online by title</button><p className="hint">Sends the title you entered to the game catalog.</p></>}{result?.byTitle&&matches(result)}{suggestion(key)}</Fragment>;
  const field=definition?.fields.find(f=>f.key===key);if(!field)return null;
  const visibleFields=definition!.id==='record'?settings?.record_fields:definition!.id==='comic'?settings?.comic_fields:definition!.id==='movie'?settings?.movie_fields:undefined;
  if(visibleFields&&!visibleFields.includes(key as never)&&!values[key]&&!candidate?.fields[key]&&!usedFields.includes(`find-${key}`))return null;
  return <Fragment key={key}><label htmlFor={`find-${key}`}>{field.label} (optional)</label>{key==='notes'?<textarea id="find-notes" rows={3} maxLength={field.max_length} value={values.notes||''} onChange={e=>edit('notes',e.target.value)}/>:<ObservationInput id={`find-${key}`} field={field} value={values[key]||''} change={value=>edit(key,value)}/ >}{suggestion(key)}</Fragment>;
 }
 function matches(result:Result){
  if(!result.byTitle&&!result.candidates.length&&definition?.title_lookup){
   return <div className="intake-barcode">
    <p role="status">No match for this barcode. It stays in your draft.</p>
    <button type="button" disabled={locked}
     onClick={()=>document.getElementById('find-title')?.focus()}>
     Continue with title search
    </button>
   </div>;
  }
  return <section aria-label="Possible matches">
   <h3>Possible matches from {result.provider_label}</h3>
   {result.candidates.length ? <>
    <p className="hint">{result.byTitle?'Choose a title to use in this draft.':'Choose a release to review. A barcode does not confirm the edition.'}</p>
    <ul className="barcode-matches">{result.candidates.map(match=><li key={match.id}>
     <button type="button" disabled={locked} onClick={()=>choose(match)}>
      <strong>{match.title}</strong><span>{match.description}</span>
      <span>{result.byTitle?'Use this title':'Review this match'}</span>
     </button>
    </li>)}</ul>
   </> : <p role="status">{result.byTitle?'No matching titles found. You can enter the title manually.':'No matching releases found. Keep the barcode and enter details manually.'}</p>}
  </section>;
 }
 function suggestion(key:string){return candidate?.fields[key]?<label className="lookup-field"><input type="checkbox" checked={chosen.includes(key)} onChange={e=>toggleField(key,e.target.checked)}/><span>Use catalog suggestion: {candidate.fields[key]}</span></label>:null;}
 return <section ref={task} className="item-intake" hidden={!visible} aria-labelledby="add-find">
 <button type="button" className="text-button" disabled={busy} onClick={close}>Back to {scope&&scope===target?name:scopeName}</button>
 <h2 id="add-find" ref={heading} tabIndex={-1}>{completed?`${copyName(completed)} added.`:scope?`Add to ${name}`:'Add an item'}</h2>
 {completed?confirmation(completed):<>
 <p>{scope?'Start with a title. Everything else is optional.':'Choose a collection and start with a title. Everything else is optional.'}</p>
 {place&&<p className="intake-place-note">After you save, you can place this copy in <strong>{place.name}</strong>. Saving does not store it there.</p>}
 {visible&&!scope&&<div className="intake-destination"><CollectionFilter compact value={target} change={changeTarget} types={types} busy={busy||uncertain} refresh={start.sequence}/></div>}
 {!target&&<p id="intake-collection-needed" className="hint">Choose a collection before saving this item.</p>}
 {loading&&<p role="status">Loading collection fields…</p>}{target&&types&&!customId&&!definition&&<p role="alert">Collection fields are unavailable. Reload settings or choose {types.other.plural_label} to use generic entry.</p>}
 <form aria-label="Add an item" onFocus={e=>{const {id}=e.target;if(id)setUsedFields(old=>old.includes(id)?old:[...old,id]);}} onSubmit={e=>{e.preventDefault();void submit();}}>
 {/* Loading fields holds back Save item, not typing: a disabled field drops the cursor. */}
 <fieldset disabled={busy||uncertain}>
 {input('title')}
 {definition&&!!definition.barcode_formats?.length&&<details className="intake-barcode-options" open={barcodeOpen} onToggle={e=>{if(!e.currentTarget.open&&scannerAttention)e.currentTarget.open=true;setBarcodeOpen(e.currentTarget.open);}}>
 <summary>Scan or type a barcode (optional)</summary>
 <p className="hint">A barcode does not confirm the edition. Only Save item adds a physical copy.</p>
 <BarcodeScanner key={`${target}:${scannerVersion}`} disabled={locked||!visible||!barcodeOpen} formats={definition.barcode_formats} onUse={observe} onLookup={definition.lookup?observe:undefined} onAttentionChange={scannerChanged}/><button type="button" className="text-button" disabled={locked} onClick={()=>setManualOpen(v=>!v)}>Type a barcode instead</button>
 {manualOpen&&<div aria-label="Type barcode"><label htmlFor="typed-barcode">Barcode</label><input id="typed-barcode" inputMode="numeric" maxLength={14} value={manual} onChange={e=>{setManual(e.target.value);setManualError('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)useManualBarcode();}}}/><label htmlFor="typed-barcode-format">Barcode format</label><select id="typed-barcode-format" value={format} onChange={e=>setFormat(e.target.value)}>{definition.barcode_formats.map(v=><option key={v} value={v}>{v.replaceAll('_','-')}</option>)}</select><button disabled={locked} type="button" onKeyDown={e=>{if(e.key==='Enter'&&e.repeat)e.preventDefault();}} onClick={useManualBarcode}>Use barcode</button>{manualError&&<p role="alert" className="error">{manualError}</p>}</div>}</details>}
 {reading&&<div className="intake-barcode" ref={keptBarcode} tabIndex={-1} role="region" aria-label="Kept barcode"><p>Barcode {reading.value} · {reading.format.replaceAll('_','-')}{reading.supplement?` · Supplement ${reading.supplement}`:''}</p><p className="hint">A barcode does not confirm the edition.</p><button type="button" disabled={locked} onClick={()=>{lookupRequest.current?.abort();setReading(null);resetOwnedCheck();searchingTitle.current=false;setCandidate(null);setIncludeCover(false);setResult(null);setLookupError('');setLookupBusy(false);}}>Remove barcode from draft</button>{!definition?.lookup&&<p className="hint">Barcode kept. There is no online lookup for this type. Enter the details below.</p>}{definition?.lookup&&!ownedMatches.length&&<button type="button" disabled={locked||lookupBusy||checkingOwned} onClick={()=>void lookup(reading)}>{definition.lookup.action_label}</button>}</div>}
 <div ref={barcodeOutcome} tabIndex={hasBarcodeResults?-1:undefined} role={hasBarcodeResults?'region':undefined} aria-label={hasBarcodeResults?'Barcode results':undefined} aria-live="polite">
 {checkingOwned&&<p role="status">Checking your collection for this barcode…</p>}
 {ownedError&&<p role="status">Couldn’t check your collection for this barcode.</p>}
 {!!ownedMatches.length&&<section className="intake-barcode" aria-labelledby="owned-barcode-title">
  <h3 id="owned-barcode-title">Already in your collection</h3>
  <ul>{ownedMatches.map(copy=><li key={copy.id}>
   <strong>{copyName(copy)}</strong>
   <p>{copy.storage_location_name||'No location assigned'}</p>
   <button type="button" disabled={locked} onClick={()=>openCopy(copy.id)}>View copy</button>
  </li>)}</ul>
  <button type="button" disabled={locked} onClick={addAnotherCopy}>Add another copy</button>
 </section>}
 {lookupBusy&&<p role="status">Looking for possible matches… You can still type below.</p>}{lookupError&&<p role="alert" className="error">{lookupError}</p>}
 {result&&!result.byTitle&&matches(result)}</div>
 {candidate&&<p className="hint">Review the catalog suggestions below. Only Save item adds a physical copy.</p>}
 {candidate?.source_url&&<p className="intake-source"><a href={candidate.source_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">View release on {candidate.provider_label}</a></p>}
 {candidate?.cover_url&&definition?.lookup?.cover_art&&<div className="intake-cover"><img src={candidate.cover_url} alt={`Catalog cover for ${candidate.title}`} width={112} height={112} onLoad={()=>setCoverReady(true)} onError={()=>{setCoverReady(false);setIncludeCover(false);setCoverFailed(true);}}/><label className="lookup-field"><input type="checkbox" disabled={locked||!coverReady} checked={includeCover} onChange={e=>setIncludeCover(e.target.checked)}/><span>Include catalog cover{coverFailed&&<small>Cover preview unavailable. You can save without artwork.</small>}<small>Optional artwork, not a photo of your physical copy.</small></span></label></div>}
 {customId?<>{customFields.map(field=><CustomField key={field.id} field={field} value={customValues[field.id]} change={value=>setCustomValues(old=>replaceCustomValue(old,field.id,value))}/>)}{removedFields.map(id=><p role="status" key={id}>{fieldLabels.current[id]||'A removed field'} is no longer in this collection, so “{customValueText(enteredCustom[id])}” will not be saved. Add it to Notes to keep it.</p>)}<label htmlFor="custom-intake-notes">Notes (optional)</label><textarea id="custom-intake-notes" maxLength={10000} rows={3} value={values.notes||''} onChange={e=>edit('notes',e.target.value)}/></>:<>{definition?.entry_order.filter(key=>key!=='title'&&key!=='notes'&&key!=='edition').map(input)}{definition&&<details><summary>More details (optional)</summary>{definition.id==='game'&&<GameContentsFields value={gameContents} change={setGameContents}/>}{definition.entry_order.filter(key=>key==='notes'||key==='edition').map(input)}</details>}</>}
 <div className="intake-actions"><button className="primary" type="submit" disabled={loading||!values.title?.trim()||checkingOwned||ownedMatches.length>0}>{busy?'Saving…':'Save item'}</button></div><p className="hint">Photos and storage can be added after saving.</p></fieldset></form>
 {uncertain&&<div ref={unclear} tabIndex={-1} role="alert" className="error">Saving needs confirmation. Inspect the collection before creating another copy.<div className="intake-actions"><button type="button" disabled={busy} onClick={()=>check(target)}>Check collection</button><button type="button" disabled={busy} onClick={()=>{if(window.confirm('Only clear this draft after inspecting the collection for the original save. Clear the inspected draft?')){setUncertain(false);clear();requestAnimationFrame(()=>heading.current?.focus());}}}>Clear inspected draft</button></div></div>}
 </>}{error&&<p role="alert" className="error">{error}{customId&&!uncertain&&error!==reviewChangedFields&&<button type="button" ref={reloadFields} disabled={busy||loading} onClick={()=>setDefinitionVersion(v=>v+1)}>Reload field controls</button>}</p>}
 </section>;
}
