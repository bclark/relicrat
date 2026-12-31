'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, Fragment, type Dispatch, type FormEvent, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import { api, ApiError, copyName, locationNames, errorText, jsonSave, type InventoryCopy, type Location, type Photo, type Movement, type RecordField, type ComicField, type MovieField, type CollectionTypes, type RunSave } from '../lib/inventory-client';

import { GameContentsSummary } from './game-contents';
import Identification, {releaseName,type Release} from './identification';
import CopyDetailsForm, { CopyEditHistory } from './copy-details-form';
import type { SavedCollection } from './custom-collections';
import ChecklistMatch from './checklist-match';
import CopyNotes, { noteText } from './copy-notes';
import { useBackLayer, useLeaveCheck } from '../lib/use-navigation';
import type { Leave, Step } from '../lib/navigation';

const identificationLabels: Record<string,string> = {unidentified:'Not identified',partial:'Partly identified',identified:'Identified',verified:'Verified'};
type Props = { editor:Dispatch<SetStateAction<(()=>void)|null>>; startAt?:'photo'|'storage'; active?:boolean; guard?:RefObject<()=>boolean>; saveHeld?:MutableRefObject<boolean>; movieFields: MovieField[]; types: CollectionTypes | null; copyId: string; runSave: RunSave; busy: boolean; blocked: boolean; changed: () => void; recordFields: RecordField[]; comicFields: ComicField[] };
const mergeLocations = (before: Location[], after: Location[]) => [...new Map([...before, ...after].map(item => [item.id, item])).values()];

export default function CopyDetail({ types, copyId, runSave: runAnySave, saveHeld, busy, blocked, changed, recordFields, comicFields, movieFields, guard, active=true, startAt, editor }: Props) {
  const [editing,setEditing]=useState(false);
  const [detailsDirty,setDetailsDirty]=useState(false);
  const [detailsReview,setDetailsReview]=useState(false);
  const [inspected,setInspected]=useState<InventoryCopy|null>(null);
  const [inspectionPhotos,setInspectionPhotos]=useState<Photo[]>([]);
  const detailsState=useRef({dirty:false,uncertain:false});
  const [catalogDirty,setCatalogDirty]=useState(false);
  const [checklistDirty,setChecklistDirty]=useState(false);
  const otherDirty=catalogDirty||checklistDirty;
  // The open note editor's text, or null while it is closed. Only one of Notes and Edit details is open at a time.
  const [noteDraft,setNoteDraft]=useState<string|null>(null);
  const [noteSaving,setNoteSaving]=useState(false);
  const [noteReview,setNoteReview]=useState(false);
  const [noteError,setNoteError]=useState('');
  const [noteNotice,setNoteNotice]=useState('');
  const saveRecovery=useRef<HTMLElement>(null);
  const record=useRef<HTMLElement>(null);
  const detailsChanged=useCallback((dirty:boolean,uncertain:boolean)=>{detailsState.current={dirty,uncertain};setDetailsDirty(dirty);setDetailsReview(uncertain);},[]);
  const [copy, setCopy] = useState<InventoryCopy | null>(null);
  const [saving,setSaving]=useState(false);
  const runSave:RunSave=useCallback(action=>runAnySave(async()=>{setSaving(true);try{return await action();}finally{setSaving(false);}}),[runAnySave]);
  const notesOpen=noteDraft!==null;
  // While a save needs review neither button works, so do not suggest them.
  const noteHint=(rest:string)=>`Save or cancel your note to ${rest}.`;
  const notesDirty=notesOpen&&noteText(noteDraft)!==noteText(copy?.description);
  const [gameRelease,setGameRelease] = useState<{id:string;label:string}|null>(null);
  useEffect(() => {
    if (copy?.collection_type!=='game'||!copy.catalog_item_id||!copy.release_id) return;
    const controller = new AbortController();
    api<Release>(`catalog/items/${copy.catalog_item_id}/releases/${copy.release_id}`, {signal:controller.signal})
      .then(release=>{if(!controller.signal.aborted)setGameRelease({id:release.id,label:releaseName(release)});})
      .catch(()=>{if(!controller.signal.aborted)setGameRelease({id:copy.release_id!,label:'Release details could not load'});});
    return ()=>controller.abort();
  }, [copy?.collection_type,copy?.catalog_item_id,copy?.release_id]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [relatedLocations, setRelatedLocations] = useState<Location[]>([]);
  const [unavailableLocations, setUnavailableLocations] = useState<ReadonlySet<string>>(() => new Set());
  const [locationOffset, setLocationOffset] = useState(0);
  const [moreLocations, setMoreLocations] = useState(false);
  const [moves, setMoves] = useState<Movement[]>([]);
  const [moreMoves, setMoreMoves] = useState(false);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);
  const [photoNotice, setPhotoNotice] = useState('');
  const [inspectedLocation, setInspectedLocation] = useState<string | null>(null);
  useEffect(() => {
    setPreviewFailed(false);
    const url = file && file.size <= 15 * 1024 * 1024 &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? URL.createObjectURL(file) : '';
    setPreviewUrl(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [file]);
  const photoInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const createPlace = useRef<HTMLElement>(null);
  const [loading, setLoading] = useState(true);
  const [readBusy, setReadBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [storageNotice, setStorageNotice] = useState('');
  const [storageResult, setStorageResult] = useState<{id:string;created:boolean}|null>(null);
  const [requestedLocation, setRequestedLocation] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [version, setVersion] = useState(0);
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [catalogRequested, setCatalogRequested] = useState(false);
  const readLock = useRef(false);
  // Panels on this page. A caller that asked for a photo or a place starts with that panel open.
  const [movingOpen, setMovingOpen] = useState(startAt === 'storage');
  const [addingPhoto, setAddingPhoto] = useState(startAt === 'photo');
  const [collection, setCollection] = useState<SavedCollection | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const options = { signal: controller.signal };
    Promise.all([
      api<InventoryCopy>(`inventory/${copyId}`, options),
      api<Photo[]>(`inventory/${copyId}/photos`, options),
      api<Location[]>('storage-locations?limit=100&offset=0', options),
      api<Movement[]>(`inventory/${copyId}/locations?limit=11&offset=0`, options),
    ]).then(async ([record, images, places, history]) => {
      const pageSize = places.length;
      let currentLocationUnknown = false;
      if (record.storage_location_id && !places.some(location => location.id === record.storage_location_id)) {
        try {
          const current = await api<Location>(`storage-locations/${record.storage_location_id}`, options);
          places = [...places, current];
        } catch (problem) {
          if (controller.signal.aborted) throw problem;
          currentLocationUnknown = true;
        }
      }
      if (controller.signal.aborted) return;
      setEditing(false); setDetailsDirty(false); setDetailsReview(false); setInspected(null); setInspectedLocation(null);
      setNoteDraft(null); setNoteReview(false); setNoteError(''); setNoteNotice('');
      setCatalogDirty(false); setChecklistDirty(false); setCatalogRequested(false);
      detailsState.current = { dirty: false, uncertain: false };
      setName(''); setParent(''); setFile(null);
      if (photoInput.current) photoInput.current.value = '';
      setNotice(''); setStorageNotice(''); setStorageResult(null); setPhotoNotice(''); setRequestedLocation(null);
      setRelatedLocations([]);
      setUnavailableLocations(new Set(currentLocationUnknown && record.storage_location_id ? [record.storage_location_id] : []));
      setCopy(record); setPhotos(images); setLocations(places); setLoadedVersion(version);
      // Current-location lookup is not part of the first paginated page.
      setLocationOffset(pageSize);
      setMoreLocations(pageSize === 100);
      setMoves(history.slice(0, 10)); setMoreMoves(history.length > 10);
      setReview(false);
    }).catch(problem => { if (!controller.signal.aborted) setError(version ? 'Could not reload the copy. Any local draft is still here.' : errorText(problem)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [copyId, version]);
  // Opened to add a photo or choose a place: go to that control once, and never act on it.
  const startHere = useRef(startAt);
  useEffect(() => {
    if (!copy || loading) return;
    const at = startHere.current; startHere.current = undefined;
    const control = at === 'photo' ? photoInput.current : at === 'storage'
      ? locations.length ? document.getElementById('copy-location') : createPlace.current : null;
    if (!control) { heading.current?.focus(); return; }
    control.closest('section')?.scrollIntoView({ block: 'start' });
    control.focus();
  }, [copy?.id, loading]);

  // One of this copy's own saves is running or needs review. Nothing may leave the page over it.
  const held=saving||review||detailsReview;
  useLayoutEffect(()=>{if(saveHeld)saveHeld.current=held;return()=>{if(saveHeld)saveHeld.current=false;};},[held]);
  const leaveAccepted=useRef(false),leavingNow=useRef(false);
  const alreadyAsked=()=>leaveAccepted.current&&(leavingNow.current||!!document.querySelector('.owner-controls button:disabled'));
  const unsaved=()=>!!(detailsState.current.dirty||detailsState.current.uncertain||notesDirty||noteReview||otherDirty||file||name||parent);
  function canLeave(){
    const needsReview=review||detailsState.current.uncertain;
    // Reloading during a save could drop it, so only a save that ended unclearly says to reload.
    if(saving||busy&&!needsReview){window.alert('A save is still running. Stay on this screen until it finishes.');return false;}
    if(needsReview){window.alert('A save needs review. Reload this copy and inspect the saved record before opening another item.');return false;}
    if(blocked||readBusy||(loading&&copy)){window.alert('This copy is still loading. Wait for it to finish, then try again.');return false;}
    if(!unsaved())return true;
    if(!window.confirm('Discard the unsaved changes to this copy and open another item?'))return false;
    // The brand link unloads the page at once and Sign out does when it finishes, so the browser need not
    // ask again. This answer covers nothing else: it ends with this click, a failed sign-out or the next action.
    leaveAccepted.current=true;leavingNow.current=true;
    setTimeout(()=>{leavingNow.current=false;});
    for(const type of ['click','input','keydown'])window.addEventListener(type,()=>{leaveAccepted.current=false;},{capture:true,once:true});
    return true;
  }
  // Back keeps the draft in memory. A save it cannot leave says so.
  const opensAnother=(next:Step)=>next.route.screen==='item'&&next.route.id!==copyId;
  const leave=(next:Step|null):Leave=>held||detailsState.current.uncertain?{hold:()=>{canLeave();}}
    :!unsaved()?null:{ask:next&&opensAnother(next)?`${copy?`“${copyName(copy)}”`:'The copy you had open'} has unsaved changes. If you leave, they are lost, because another copy opens.`
      :'This copy has unsaved changes. If you leave, they are kept until you open another copy, or close or reload RelicRat.'};
  useLeaveCheck(record,leave,opensAnother);
  useBackLayer('edit',record,editing,()=>{setEditing(false);requestAnimationFrame(()=>document.getElementById('copy-edit')?.focus({preventScroll:true}));},{leave});
  // The top bar's Back leaves the edit form for the item while the form is open.
  useLayoutEffect(()=>{if(!editing)return;editor(()=>()=>{setEditing(false);requestAnimationFrame(()=>document.getElementById('copy-edit')?.focus());});return()=>editor(null);},[editing,editor]);
  useLayoutEffect(()=>{if(guard)guard.current=canLeave;return()=>{if(guard)guard.current=()=>true;};});
  useEffect(()=>{function warn(e:BeforeUnloadEvent){if(held||(unsaved()&&!alreadyAsked())){e.preventDefault();e.returnValue='';}}window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[held,notesDirty,noteReview,otherDirty,file,name,parent]);
  function failed(problem: unknown) {
    if (problem instanceof ApiError && (problem.uncertain || problem.status === 409)) setReview(true);
    setError(problem instanceof ApiError && problem.status === 409
      ? 'This copy changed elsewhere. Reload the copy and review its saved details before saving again.'
      : errorText(problem));
  }
  const knownLocations = mergeLocations(relatedLocations, locations);
  const locationReadFailed = unavailableLocations.size > 0;
  const locationName = locationNames(knownLocations, [
    ...locations.map(place => place.id),
    ...moves.flatMap(move => [move.before_location_id, move.after_location_id]),
    copy?.storage_location_id, requestedLocation, inspectedLocation, storageResult?.id,
  ].filter((id): id is string => !!id), loading ? new Set<string>() : unavailableLocations);
  // Ancestors and history can be outside the paginated choices. Read them without
  // adding them to that page or changing its offset.
  // Updating failed labels alone must not restart the other pending reads.
  useEffect(() => {
    const controller = new AbortController();
    const known = new Set(knownLocations.map(place => place.id));
    const missing = [...new Set([
      ...knownLocations.map(place => place.parent_id),
      ...moves.flatMap(move => [move.before_location_id, move.after_location_id]),
      copy?.storage_location_id, inspectedLocation,
    ].filter((id): id is string => !!id && !known.has(id) && !unavailableLocations.has(id)))];
    if (!missing.length) return;
    void Promise.all(missing.map(async id => {
      try { return await api<Location>(`storage-locations/${id}`, {signal:controller.signal}); }
      catch { if (!controller.signal.aborted) setUnavailableLocations(before => new Set([...before, id])); return null; }
    })).then(places => {
      if (!controller.signal.aborted) setRelatedLocations(before => mergeLocations(before, places.filter((place): place is Location => place !== null)));
    });
    return () => controller.abort();
  }, [locations, relatedLocations, moves, inspectedLocation, copy?.storage_location_id]);
  async function upload(event: FormEvent) {
    event.preventDefault();
    if (!file || locked) return;
    if (!file.size || file.size > 15 * 1024 * 1024) { setError('Choose a photo between 1 byte and 15 MB.'); return; }
    try {
      await runSave(async () => {
        setError(''); setPhotoNotice('Uploading photo…');
        const form = new FormData(); form.set('file', file);
        const photo = await api<Photo>(`inventory/${copyId}/photos`, { method: 'POST', body: form });
        setPhotos(before => [photo, ...before]); setFile(null);
        if (photoInput.current) photoInput.current.value = '';
        setPhotoNotice('Photo saved. The copy and its existing history are unchanged.');
        changed();
      });
    } catch (problem) { setPhotoNotice(''); failed(problem); }
  }
  async function assign(locationId: string) {
    if (!copy || locked || locationId === (copy.storage_location_id || '')) return;
    try {
      await runSave(async () => {
        setError(''); setNotice(''); setStorageResult(null); setStorageNotice('Saving location…');
        setRequestedLocation(locationId || '');
        const record = await api<InventoryCopy>(`inventory/${copyId}/location`, jsonSave({ storage_location_id: locationId || null, expected_storage_revision: copy.storage_revision }));
        setCopy(record); changed(); setRequestedLocation(null);
        setStorageNotice(record.storage_location_id ? '' : 'Copy is now unassigned.');
        setStorageResult(record.storage_location_id ? {id:record.storage_location_id,created:false} : null);
        // A follow-up read failure does not turn a confirmed save into a retry.
        try {
          const history = await api<Movement[]>(`inventory/${copyId}/locations?limit=11&offset=0`);
          setMoves(history.slice(0, 10)); setMoreMoves(history.length > 10);
        } catch { setError('Location was saved, but history could not be refreshed. Reload the copy to view it.'); }
      });
    } catch (problem) {
      setStorageNotice('');
      if (!(problem instanceof ApiError && (problem.uncertain || problem.status === 409))) setRequestedLocation(null);
      failed(problem);
    }
  }
  // What to do next is shown above the note, which can be a long way up. Go there once, when it appears,
  // unless the collector moved to something else while the save ran. Only a note save sets noteReview.
  useLayoutEffect(()=>{
    const at=document.activeElement;
    if(!noteReview||!active||(at&&at!==document.body&&!at.matches('.copy-notes-form [type=submit]')))return;
    saveRecovery.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'start'});
  },[noteReview]);
  function closeNotes() { setNoteDraft(null); setNoteError(''); }
  async function saveNotes(event: FormEvent) {
    event.preventDefault();
    if (!copy || locked || noteDraft === null || !notesDirty) return;
    const description = noteText(noteDraft) || null;
    setNoteSaving(true);
    try {
      await runSave(async () => {
        setError(''); setNoteError(''); setNoteNotice('');
        const record = await api<InventoryCopy>(`inventory/${copyId}/notes`, jsonSave({ description, expected_details_revision: copy.details_revision, expected_identification_revision: copy.identification_revision }));
        setCopy(record); setNoteNotice(description ? 'Note saved.' : 'Note removed.'); closeNotes(); changed();
      });
    } catch (problem) {
      if (problem instanceof ApiError && (problem.uncertain || problem.status === 409)) {
        setNoteReview(true); failed(problem);
      } else setNoteError(errorText(problem));
    } finally { setNoteSaving(false); }
  }
  async function createLocation(event: FormEvent) {
    event.preventDefault(); if (!name.trim() || locked) return;
    try {
      await runSave(async () => {
        setError(''); setNotice('');
        const place = await api<Location>('storage-locations', jsonSave({ name: name.trim(), parent_id: parent || null }));
        setLocations(before => mergeLocations(before, [place])); setName(''); setParent('');
        setStorageNotice(''); setStorageResult({id:place.id,created:true});
      });
    } catch (problem) { failed(problem); }
  }
  async function loadMore(kind: 'locations' | 'moves') {
    if (readLock.current) return;
    readLock.current = true; setReadBusy(true); setError('');
    try {
      if (kind === 'locations') {
        const result = await api<Location[]>(`storage-locations?limit=100&offset=${locationOffset}`);
        setUnavailableLocations(before => { const remaining = new Set(before); for (const place of result) remaining.delete(place.id); return remaining; });
        setLocations(before => mergeLocations(before, result)); setLocationOffset(before => before + result.length); setMoreLocations(result.length === 100);
      } else {
        const result = await api<Movement[]>(`inventory/${copyId}/locations?limit=11&offset=${moves.length}`);
        setMoves(before => [...before, ...result.slice(0, 10)]); setMoreMoves(result.length > 10);
      }
    } catch (problem) { setError(errorText(problem)); }
    finally { readLock.current = false; setReadBusy(false); }
  }
  async function inspectSavedCopy() {
    if (readLock.current) return;
    readLock.current = true; setReadBusy(true); setInspected(null);
    try {
      const [record, images] = await Promise.all([
        api<InventoryCopy>(`inventory/${copyId}`), api<Photo[]>(`inventory/${copyId}/photos`),
      ]);
      const location = record.storage_location_id
        ? await api<Location>(`storage-locations/${record.storage_location_id}`).catch(() => { setUnavailableLocations(before => new Set([...before, record.storage_location_id!])); return null; })
        : null;
      if (location) { setUnavailableLocations(before => new Set([...before].filter(id => id !== location.id))); setRelatedLocations(before => mergeLocations(before, [location])); }
      setInspectedLocation(record.storage_location_id);
      setInspectionPhotos(images); setInspected(record);
    } catch (problem) { setError(errorText(problem)); }
    finally { readLock.current = false; setReadBusy(false); }
  }
  function reloadCopy(){if(unsaved()&&!window.confirm('Reload the saved copy and discard its local draft?'))return;setLoading(true);setVersion(value=>value+1);}
  const locked = busy || blocked || review || loading || readBusy || !copy;
  return <section ref={record} className={`copy-record${editing?' editing':''}`} aria-labelledby="record-title" onChangeCapture={event=>{const target=event.target as HTMLElement;if(target.closest('.identification'))setCatalogDirty(true);else if(target.closest('[aria-label="Review checklist match"]'))setChecklistDirty(true);}}>
    <div className="detail-trail">{detailsReview||noteReview?<span role="status">Save needs review</span>:notesDirty?<span>Unsaved changes</span>:detailsDirty?<span>{editing?'Unsaved changes':'Draft retained'}</span>:null}</div>
    <div className={`item-lead${!editing&&photos.length?' with-photo':''}`}>
    {copy && <section hidden={editing} className="item-photos" aria-label="Photos of your copy">
      <CopyPhotos lead images={photos} copy={copy} />
    </section>}
    <div className="item-lead-text">
    <div className="section-heading"><h2 ref={heading} tabIndex={-1} id="record-title">{editing?'Edit details':copy ? copyName(copy) : 'Copy record'}</h2><button className="quiet" disabled={busy || loading || readBusy} hidden={!review&&!error&&!locationReadFailed} onClick={reloadCopy}>Reload copy</button></div>
    {copy && <p className="detail-context">{copy.custom_collection_name||types?.[copy.collection_type]?.plural_label||copy.collection_type}{editing?` · ${copyName(copy)}`:''}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {locationReadFailed && <p className="error" role="alert">Some location names could not be loaded. Reload this copy to try again.</p>}
    {review && <section ref={saveRecovery} tabIndex={-1} className="save-inspection" aria-label="Save recovery"><p>Inspect the saved record before replacing your draft.</p>{requestedLocation!==null&&<p>Requested location: <strong>{locationName(requestedLocation)}</strong></p>}{file&&<p>Selected photo: <strong>{file.name}</strong>. Compare it with the saved photos before uploading again.</p>}<button type="button" disabled={busy||readBusy} onClick={inspectSavedCopy}>Inspect saved details</button>{inspected&&<>{notesDirty&&<><h3>Your draft note</h3><p className="copy-notes">{noteText(noteDraft)||'No note'}</p></>}<h3>Saved record — separate from your draft</h3><dl className="copy-summary"><dt>Storage</dt><dd>{locationName(inspectedLocation)}</dd><dt>Title</dt><dd>{copyName(inspected)}</dd><dt>Collection</dt><dd>{inspected.custom_collection_name||types?.[inspected.collection_type]?.label||inspected.collection_type}</dd><dt>Barcode</dt><dd>{inspected.barcode?.value?`${inspected.barcode.value} · ${inspected.barcode.format}${inspected.barcode.supplement?` · ${inspected.barcode.supplement}`:''}`:'Not entered'}</dd><dt>Edition</dt><dd>{inspected.edition_label||'Not entered'}</dd><dt>Notes</dt><dd className="copy-notes">{noteText(inspected.description)||'No note'}</dd>{Object.entries({...inspected.record_details,...inspected.comic_details,...inspected.movie_details,...inspected.custom_details}).map(([key,value])=><Fragment key={key}><dt>{types&&Object.values(types).flatMap(t=>t.fields).find(f=>f.key===key)?.label||key.replaceAll('_',' ')}</dt><dd>{value===null?'Not recorded':Array.isArray(value)?value.join(', ')||'None selected':typeof value==='boolean'?(value?'Yes':'No'):value||'Not entered'}</dd></Fragment>)}</dl><h4>Saved photos of your copy</h4>
    <CopyPhotos images={inspectionPhotos} copy={inspected} />
    <p>Saved catalog covers: {inspectionPhotos.filter(photo=>photo.role==='catalog_cover').length}</p>{inspectionPhotos.filter(photo=>photo.role==='catalog_cover').map(photo=><figure key={photo.id} className="inspector-cover"><img src={`/api/v1/inventory/${copyId}/photos/${photo.id}`} alt="Saved catalog artwork"/><figcaption>Catalog artwork, not a photo of your copy.</figcaption></figure>)}<p className="hint">Your draft is still preserved. Use Reload copy above only after inspection; it replaces the local draft with the saved record.</p></>}</section>}
    <p className="notice" role="status">{notice}</p>
    {loading && <p role="status">{copy ? 'Refreshing saved copy…' : 'Loading copy, photos, and storage…'}</p>}
    {!copy ? !loading && <p>Reload this copy to try again, or open another copy. <a href="/">Open RelicRat</a></p> : <>
      <section hidden={editing} className="item-place" aria-label="Storage">
      <p className="saved-location">Current location: <strong>{locationName(copy.storage_location_id)}</strong></p>
      {!copy.storage_location_id && !review && <p className="hint">This copy has no place yet.</p>}
      <button className={addingPhoto?undefined:"primary"} type="button" id="copy-move" aria-expanded={movingOpen} aria-controls="copy-move-panel" onClick={() => {
        setMovingOpen(!movingOpen);
        if (!movingOpen) requestAnimationFrame(() => (locations.length ? document.getElementById('copy-location') : createPlace.current)?.focus());
      }}>{copy.storage_location_id ? 'Move' : 'Choose a place'}</button>
      <p className="notice" role="status">{storageResult ? storageResult.created ? `${locationName(storageResult.id)} created. Choose it under Location to move this copy there.` : `Added to ${locationName(storageResult.id)}.` : storageNotice}</p>
      {!movingOpen && name.trim() && <p className="hint">The new location “{name.trim()}” is not created yet.</p>}
      <div id="copy-move-panel" hidden={!movingOpen}>
      <fieldset disabled={locked||detailsDirty||notesOpen} aria-label="Assign storage"><label htmlFor="copy-location">Location</label><select id="copy-location" value={copy.storage_location_id || ''} onChange={e => { void assign(e.target.value); }} aria-describedby="storage-help"><option value="">Unassigned</option>{copy.storage_location_id&&!locations.some(place=>place.id===copy.storage_location_id)&&<option value={copy.storage_location_id}>{locationName(copy.storage_location_id)}</option>}{locations.map(location => <option key={location.id} value={location.id}>{locationName(location.id)}</option>)}</select></fieldset>
      <p className="hint" id="storage-help">{notesOpen&&!review?noteHint('change the location'):detailsDirty&&!review?'Save or cancel your unsaved details first.':'Choosing a location saves it immediately.'}</p>
      {moreLocations && <button className="quiet" disabled={busy || readBusy || loading} onClick={() => loadMore('locations')}>Load more locations</button>}
      <details className="new-location"><summary ref={createPlace}>Create a storage location</summary><form onSubmit={createLocation} aria-label="Create storage"><fieldset disabled={locked}><label htmlFor="location-name">Location name</label><input id="location-name" value={name} maxLength={250} required onChange={e => setName(e.target.value)} placeholder="e.g. Comic box A" /><label htmlFor="location-parent">Inside another location</label><select id="location-parent" value={parent} onChange={e => setParent(e.target.value)}><option value="">No parent location</option>{locations.map(location => <option key={location.id} value={location.id}>{locationName(location.id)}</option>)}</select><button type="submit">Create location</button></fieldset></form></details>
      </div>
      </section>
      <section hidden={editing} className="item-photo-add" aria-label="Edit or add a photo">
      <div className="item-actions">
        {!editing&&<button type="button" id="copy-edit" disabled={locked||notesOpen} aria-describedby={notesOpen&&!review?'copy-edit-blocked':undefined} onClick={()=>{setNotice('');setNoteNotice('');setEditing(true);requestAnimationFrame(()=>(document.querySelector('.copy-details-form form input') as HTMLInputElement|null)?.focus());}}>{detailsDirty?'Continue editing':'Edit details'}</button>}
        <button type="button" id="copy-add-photo" aria-expanded={addingPhoto} aria-controls="copy-photo-panel" onClick={() => {
          setAddingPhoto(!addingPhoto);
          if (!addingPhoto) requestAnimationFrame(() => photoInput.current?.focus());
        }}>Add photo</button>
      </div>
      {notesOpen&&!review&&<p className="hint" id="copy-edit-blocked">{noteHint('edit details')}</p>}
      {!addingPhoto && file && <p className="hint">{file.name} is chosen but not saved. Use Add photo to finish.</p>}
      <div id="copy-photo-panel" hidden={!addingPhoto}>
      <form onSubmit={upload} aria-label="Add photo">
        <fieldset disabled={locked}>
          <label htmlFor="photo">Photo file</label>
          <input ref={photoInput} id="photo" type="file" accept="image/jpeg,image/png,image/webp"
            onChange={e => { setFile(e.target.files?.[0] || null); setPhotoNotice(''); }} aria-describedby="photo-help" />
          <p className="hint" id="photo-help">JPEG, PNG, or WebP. Up to 15 MB. Photos save separately from the copy.</p>
          {file && <figure className="copy-photo-preview">
            {previewUrl && !previewFailed && <img src={previewUrl} alt="Preview of the selected photo" onError={() => setPreviewFailed(true)} />}
            <figcaption><strong>Selected photo · not saved</strong><br />{file.name}
              {(!previewUrl || previewFailed) && <><br />Preview unavailable for this file.</>}
            </figcaption>
          </figure>}
          <div className="form-actions">
            <button className="primary" disabled={!file} type="submit">Upload photo</button>
            {file && <button type="button" onClick={() => {
              setFile(null);
              if (photoInput.current) { photoInput.current.value = ''; photoInput.current.focus(); }
            }}>Clear selection</button>}
          </div>
        </fieldset>
        <p className="notice" role="status">{photoNotice}</p>
      </form>
      </div>
      </section>
    </>}
    </div>
    </div>
    {copy && <>
      <div hidden={editing}>
      {copy.collection_type==='game'&&<>
        <p>Release: {copy.release_id ? (gameRelease?.id===copy.release_id ? gameRelease.label : 'Loading release…') : 'Unspecified'}</p>
        <GameContentsSummary value={copy.game_contents||{}}/>
      </>}
      </div>
      <CopyDetailsForm key={loadedVersion} collectionChanged={setCollection} active={active} editing={editing} cancel={()=>{setEditing(false);requestAnimationFrame(()=>document.getElementById('copy-edit')?.focus());}} stateChanged={detailsChanged} types={types} fields={recordFields} movieFields={movieFields} comicFields={comicFields} copy={copy} runSave={runSave} locked={locked} saved={(record,artwork) => { setCopy(record);setEditing(false);detailsState.current={dirty:false,uncertain:false};setDetailsReview(false);setInspected(null);setNotice('Changes saved.');requestAnimationFrame(()=>document.getElementById('copy-edit')?.focus()); changed(); if(artwork)void api<Photo[]>(`inventory/${copyId}/photos`).then(setPhotos).catch(()=>setError('Details saved, but artwork could not reload. Reload this copy.')); }} failed={failed} />
      <div className="copy-operations" hidden={editing}>
      <CopyNotes note={copy.description} draft={noteDraft} locked={locked} saving={noteSaving} review={noteReview} detailsDraft={detailsDirty} error={noteError} notice={noteNotice}
        change={value=>{setNoteDraft(value);setNoteError('');}}
        open={()=>{setNotice('');setNoteNotice('');setNoteError('');setNoteDraft(copy.description||'');requestAnimationFrame(()=>document.getElementById('copy-note')?.focus());}}
        cancel={()=>{if(!notesDirty||window.confirm('Discard the unsaved note for this copy?'))closeNotes();}} save={saveNotes}/>
      {!editing&&copy.custom_collection_id&&<ChecklistMatch key={loadedVersion} collectionId={copy.custom_collection_id} copyId={copy.id} locked={locked} runSave={runSave} changed={()=>{setChecklistDirty(false);changed();}} />}
      {/* CSS shows these lines only while More is closed over something that needs a look. */}
      <details className="item-more"><summary>More</summary>
      <CopyEditHistory key={loadedVersion} copy={copy} types={types} collection={collection} locked={locked} />
      <details className="movement-history"><summary>Movement history · {moves.length}{moreMoves ? '+' : ''} recorded</summary><p className="hint">Oldest first.</p>{moves.length ? <ol>{moves.map(move => <li key={move.id}><span>{locationName(move.before_location_id)} to {locationName(move.after_location_id)}</span><small>{new Date(move.created_at).toLocaleString()}</small></li>)}</ol> : <p>No movements recorded.</p>}{moreMoves && <button disabled={busy || readBusy || loading} onClick={() => loadMore('moves')}>Load more movements</button>}</details>
      <details key={loadedVersion} className="new-location" onToggle={event => { if (event.currentTarget.open) setCatalogRequested(true); }}><summary>{copy.collection_type==='game'?'Game release and catalog match':'Advanced: catalog matching'}</summary>{notesOpen&&!review&&<p className="hint">{noteHint('change the catalog match')}</p>}{catalogRequested && <Identification copy={copy} runSave={runSave} locked={locked||detailsDirty||notesOpen} saved={record => {setCatalogDirty(false);setCopy(record);changed();}} failed={failed} />}</details>
      {photos.some(photo=>photo.role==='catalog_cover')&&<details aria-label="Catalog artwork"><summary>Artwork source</summary><p className="hint">Imported artwork, not photographs of your physical copy.</p><div className="photos catalog-sources">{photos.filter(photo=>photo.role==='catalog_cover').map(photo=><div key={photo.id}><a href={`/api/v1/inventory/${copyId}/photos/${photo.id}`} target="_blank" rel="noreferrer"><img src={`/api/v1/inventory/${copyId}/photos/${photo.id}`} alt={`Catalog cover for ${copyName(copy)}`} loading="lazy"/></a><p>{photo.source_url&&<a href={photo.source_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Source: {photo.source_provider}</a>}</p></div>)}</div></details>}
      <details className="copy-meta"><summary>Record information</summary><dl><dt>Physical copy ID</dt><dd>{copy.id}</dd><dt>Added</dt><dd>{new Date(copy.created_at).toLocaleString()}</dd><dt>Ownership</dt><dd>{copy.ownership_status[0].toUpperCase()+copy.ownership_status.slice(1)}</dd><dt>Identification</dt><dd>{identificationLabels[copy.identification_status]||copy.identification_status}</dd>{copy.catalog_item_id && <><dt>Catalog reference</dt><dd>{copy.catalog_item_id}</dd></>}</dl></details>
      </details>
      <p className="hint more-problem">Something under More could not be loaded or saved. Open More to see it.</p>
      {catalogDirty && <p className="hint more-draft">You have an unsaved catalog match under More.</p>}
      </div>
    </>}
  </section>;
}

/** In one column a long name or place takes height from the photo, so Move stays on the first screen. */
function useRoomForMove(photos: RefObject<HTMLDivElement | null>, shown: boolean) {
  useLayoutEffect(() => {
    const strip = photos.current, lead = strip?.closest('.item-lead');
    if (!strip || !lead) return;
    const find = (selector: string) => lead.querySelector<HTMLElement>(selector);
    function fit() {
      const image = strip!.querySelector('img'), name = find('h2'), kind = find('.detail-context'), place = find('.item-place'), move = find('#copy-move');
      if (!image?.offsetHeight || !name || !kind || !place || !move) return;
      const block = strip!.parentElement!.getBoundingClientRect();
      // Only the name and the way to Move count: an error or an open panel must not resize the photo.
      const text = name.offsetHeight + kind.offsetHeight + move.getBoundingClientRect().bottom - place.getBoundingClientRect().top;
      // clientHeight, unlike innerHeight, holds still while a phone's address bar slides away. 64px covers the gaps and some room below.
      const room = document.documentElement.clientHeight - (parseFloat(document.documentElement.style.getPropertyValue('--frame-bottom')) || 0) - (block.top + window.scrollY) - (block.height - image.offsetHeight) - text - 64;
      strip!.style.setProperty('--lead-photo', `${Math.round(Math.min(240, Math.max(120, room)))}px`);
    }
    fit();
    const watch = new ResizeObserver(fit);
    for (const selector of ['h2', '.saved-location']) { const part = find(selector); if (part) watch.observe(part); }
    window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); };
  }, [shown]);
}

function CopyPhotos({ images, copy, lead = false }: { images: Photo[]; copy: InventoryCopy; lead?: boolean }) {
  const photos = images.filter(photo => photo.role !== 'catalog_cover');
  const cover = lead ? images.find(photo => photo.role === 'catalog_cover') : undefined;
  const strip = useRef<HTMLDivElement>(null);
  useRoomForMove(strip, lead && !!(photos.length || cover));
  return <>
    {(!!photos.length || cover) && <div ref={strip} className={`photos${lead ? ' item-photo-strip' : ''}`}>
      {photos.map((photo, index) => {
        const url = `/api/v1/inventory/${copy.id}/photos/${photo.id}`;
        return <a key={photo.id} href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={`Photo ${index + 1} of ${copyName(copy)}`} loading="lazy" />
          <span>View photo {index + 1}</span>
        </a>;
      })}
      {cover && <figure className="inspector-cover"><img src={`/api/v1/inventory/${copy.id}/photos/${cover.id}`} alt={`Catalog cover for ${copyName(copy)}`} /><figcaption>Catalog artwork, not a photo of your copy.</figcaption></figure>}
    </div>}
    {!photos.length && <p className="no-photos">No photos yet.</p>}
  </>;
}
