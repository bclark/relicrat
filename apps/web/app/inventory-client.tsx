'use client';

import ItemIntake,{type CopyStart,type IntakeStart,type UnclearSave} from './item-intake';
import SignOut from './sign-out';
import CollectionManager from './collection-manager';
import CollectionFilter from './collection-filter';
import ChecklistProgress from './checklist-progress';
import Appearance from './appearance';
import CsvImport from './csv-import';
import ImportStorage from './import-storage';
import GroupedCollection from './grouped-collection';
import CollectionRows from './collection-rows';
import BulkMoveCopies from './bulk-move-copies';
import StorageFilter from './storage-filter';
import LocationDirectory from './location-directory';
import {LocationEmpty,LocationTotal,UnassignedLocationButton,useLocationCopyCounts} from './location-copy-counts';
import LocationActions from './location-actions';
import LocationEditor from './location-editor';
import OpenAuditLocations from './open-audit-locations';
import LocationAudit from './location-audit';
import {locationLink} from '../lib/location-link';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { api, errorText, readLocationPath, type CollectionSettings, type CollectionTypeId, type CollectionTypes, type InventoryCopy,type Location,type RunSave } from '../lib/inventory-client';
import CopyDetail from './copy-detail';

const PAGE = 20;
const COUNT_LIMIT = 2000;
type Sort = ''|'recent'|'title'|'artist';
// Each panel covers the screen behind it, which stays mounted with its drafts.
type Panel = 'appearance'|'collection'|'import';
export default function InventoryClient({initialLocationId}: {initialLocationId?:string}) {
  const [selecting,setSelecting]=useState(false);
  const [moveNotice,setMoveNotice]=useState('');
  // Set while choosing copies for one location: its path, outermost first.
  const [moveTo,setMoveTo]=useState<Location[]|null>(null);
  const [copyStart,setCopyStart]=useState<CopyStart|undefined>();
  const moveSelectButton=useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<Panel | null>(null);
  const importing=settingsPanel==='import';
  // Where the covered screen was scrolled to, so closing a panel can put it back.
  const panelScroll=useRef(0);
  // Appearance can open over Import or Manage collections; closing it goes back there.
  const [appearanceOver,setAppearanceOver]=useState<{panel:Panel;top:number}|null>(null);
  const [firstRun,setFirstRun]=useState(false);
  const [setupNotice,setSetupNotice]=useState('');
  const [intakeVisible,setIntakeVisible]=useState(false);
  const [phone,setPhone]=useState(false);
  const [phoneHome,setPhoneHome]=useState(!initialLocationId);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const phoneAdd=useRef<HTMLButtonElement>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const phoneFilters=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const width=window.matchMedia('(max-width:759px)');
    const update=()=>setPhone(width.matches);
    update();
    width.addEventListener('change',update);
    return ()=>width.removeEventListener('change',update);
  },[]);
  const detailGuard=useRef<()=>boolean>(()=>true);
  // The open copy has a save that is running or needs review.
  const copySaveHeld=useRef(false);
  const browseScroll=useRef(0);
  const [collectionName,setCollectionName]=useState('');
  const [detailOpen,setDetailOpen]=useState(false);
  const [view,setView]=useState<'list'|'bricks'>('list');
  const collectionHeading=useRef<HTMLHeadingElement>(null),intakeGuard=useRef<()=>boolean>(()=>true),unclearSave=useRef<UnclearSave>(''),signOutAccepted=useRef<HTMLButtonElement|null>(null);
  // `leaveAccepted` covers only the next page exit; `pressedFrom` is where focus was before a pointer press.
  const itemDraft=useRef(false),leaveAccepted=useRef(false),pressedFrom=useRef<Element|null>(null);
  // Browsers run window listeners in the order they were added, so this one goes in before any editor's leave warning.
  // It never warns; it only quiets them while an accepted sign-out runs, or for one exit already accepted.
  // The Sign out button is enabled again if that fails. Neither answer covers a copy save started since.
  useLayoutEffect(()=>{
    const quiet=(event:Event)=>{if(leaveAccepted.current||(signOutAccepted.current?.disabled&&!copySaveHeld.current))event.stopImmediatePropagation();leaveAccepted.current=false;};
    // A page the browser brings back is reloaded by Sign out's listener. Its item draft was already given up.
    const restored=(event:PageTransitionEvent)=>{if(event.persisted&&itemDraft.current)leaveAccepted.current=true;};
    window.addEventListener('beforeunload',quiet,true);
    window.addEventListener('pageshow',restored,true);
    return()=>{window.removeEventListener('beforeunload',quiet,true);window.removeEventListener('pageshow',restored,true);};
  },[]);
  const [intakeStart,setIntakeStart]=useState<IntakeStart>({target:'',scope:'',name:'All items',sequence:0});
  const [locationBrowse,setLocationBrowse]=useState<{path:Location[];unassigned?:boolean}|null>(null);
  const [locationEditor,setLocationEditor]=useState<'create'|'edit'|null>(null);
  const [auditLocationId,setAuditLocationId]=useState('');
  const currentLocation=locationBrowse?.path.at(-1);
  const locationIndex=!!locationBrowse&&!currentLocation&&!locationBrowse.unassigned;
  const browseTitle=locationBrowse?(currentLocation?.name||(locationBrowse.unassigned?'Unassigned':'Locations')):collectionName||'Your collection';
  function openCopy(id:string,at?:CopyStart){
    if(id!==selected&&!detailGuard.current())return;
    if(!intakeGuard.current())return;
    setCopyStart(at);
    setSelecting(false);
    if(!detailOpen&&!intakeVisible)browseScroll.current=settingsPanel?panelScroll.current:window.scrollY;
    setSettingsPanel(null);
    if(!phone)setPhoneHome(false);
    else if(toolsPanel.current)toolsPanel.current.open=false;
    setIntakeVisible(false);
    setSelected(id);
    setDetailOpen(true);
    if(id===selected)requestAnimationFrame(()=>document.getElementById('record-title')?.focus());
  }
  function backToCollection(){
    setDetailOpen(false);
    requestAnimationFrame(()=>{
      const destination=phone&&phoneHome
        ? document.getElementById('collection-home-title')
        : document.getElementById(`copy-row-${selected}`)||collectionHeading.current;
      destination?.focus({preventScroll:true});
      window.scrollTo({top:browseScroll.current});
    });
  }
  function showCollections(){
    setSelecting(false);
    setPhoneHome(true);
    requestAnimationFrame(()=>{
      const heading=document.getElementById('collection-home-title');
      const choice=heading?.parentElement?.querySelector<HTMLButtonElement>('[data-collection="'+CSS.escape(browseCollection)+'"]');
      (choice||heading)?.focus({preventScroll:true});
      window.scrollTo({top:0});
      choice?.scrollIntoView({block:'nearest'});
    });
  }
  function startIntake(target=browseCollection,entryId?:string){if(!intakeGuard.current())return;setSetupNotice('');if(!intakeVisible)browseScroll.current=window.scrollY;if(target&&target!==browseCollection){setBrowseCollection(target);setLocationBrowse(null);setImportBatchId('');setShowImportStorage(false);setPage(0);}
    // Reopening intake that is already on screen keeps its location; starting anywhere else forgets it.
    const here=target||phone&&phoneHome?undefined:currentLocation;
    setIntakeStart(old=>{const place=intakeVisible?old.place:here;return {target,scope:target,name:place?.name||(target===browseCollection?(target?browseTitle:'All items'):'collection'),entryId,place,sequence:old.sequence+1};});setIntakeVisible(true);setDetailOpen(false);}
  function closeIntake(){setIntakeVisible(false);requestAnimationFrame(()=>{(phone&&phoneHome?phoneAdd.current:collectionHeading.current)?.focus({preventScroll:true});window.scrollTo({top:browseScroll.current});});}
  const toolsPanel=useRef<HTMLDetailsElement>(null);
  const accountNav = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    function dismiss(event: PointerEvent) {
      if (!accountNav.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menuOpen]);
  useEffect(()=>{
    if(settingsPanel==='collection')setSetupNotice('');
    else if(settingsPanel!=='appearance'||appearanceOver?.panel!=='collection')setFirstRun(false);
  },[settingsPanel,appearanceOver]);
  useLayoutEffect(()=>{if(settingsPanel)window.scrollTo({top:0});},[settingsPanel]);
  function openPanel(panel: Panel) {
    if(!settingsPanel)panelScroll.current=window.scrollY;
    setAppearanceOver(panel==='appearance'&&settingsPanel?{panel:settingsPanel,top:window.scrollY}:null);
    // On a phone, closing the panel should show this screen again, not the collection list.
    if(!phone)setPhoneHome(false);
    if(panel==='import'&&phone&&toolsPanel.current)toolsPanel.current.open=false;
    setSettingsPanel(panel);
  }
  function closeSettings(message='') {
    const opener=`${settingsPanel}-control`;
    const under=settingsPanel==='appearance'?appearanceOver:null;
    setSettingsPanel(under?.panel||null);
    if(firstRun&&!under){
      setSetupNotice(message);
      requestAnimationFrame(()=>(document.getElementById('collection-home-title')||collectionHeading.current)?.focus({preventScroll:true}));
      return;
    }
    // The width may have changed while the panel was open, so use whichever way in is on screen now.
    requestAnimationFrame(()=>{
      [document.getElementById(opener),menuButton.current,toolsPanel.current?.querySelector('summary')]
        .find(control=>control?.checkVisibility())?.focus({preventScroll:true});
      window.scrollTo({top:under?under.top:panelScroll.current});
    });
  }
  function toggleSettings(panel: Panel) {
    if (settingsPanel === panel) closeSettings();
    else openPanel(panel);
    setMenuOpen(false);
  }
  const [collectionVersion,setCollectionVersion]=useState(0);
  const managementGuard=useRef<()=>boolean>(()=>true);
  const [appearanceStyles, setAppearanceStyles] = useState<CSSProperties>({});
  const [settings,setSettings]=useState<CollectionSettings|null>(null),[types,setTypes]=useState<CollectionTypes|null>(null);
  const [settingsError,setSettingsError]=useState(''),[settingsVersion,setSettingsVersion]=useState(0);
  const [busy,setBusy]=useState(false);
  const saveLock=useRef(false);
  useEffect(()=>{const c=new AbortController();setSettingsError('');Promise.all([api<CollectionSettings>('collection-settings',{signal:c.signal}),api<CollectionTypes>('collection-settings/types',{signal:c.signal}).then(value=>{if(!c.signal.aborted)setTypes(value);return value;})]).then(([value,definitions])=>{if(!c.signal.aborted){setSettings(value);setTypes(definitions);}}).catch(e=>{if(!c.signal.aborted)setSettingsError(errorText(e));});return()=>c.abort();},[settingsVersion]);
  const [browseView,setBrowseView]=useState<'groups'|'copies'|null>(null);
  const [{id:storageFilter,label:storageLabel},setStorage]=useState({id:'',label:''});
  const [sort,setSort]=useState<Sort>('');
  const [browseCollection,setBrowseCollection]=useState('');
  const [importBatchId,setImportBatchId]=useState('');
  const [showImportStorage,setShowImportStorage]=useState(false);
  const customCollectionId=browseCollection.startsWith('custom:')?browseCollection.slice(7):'';
  const typeFilter:CollectionTypeId|''=customCollectionId?'':browseCollection as CollectionTypeId|'';
  useEffect(()=>{const c=new AbortController();setCollectionName(customCollectionId?'Custom collection':typeFilter?types?.[typeFilter]?.plural_label||'Selected collection':'Your collection');if(customCollectionId)api<{name:string}>(`custom-collections/${customCollectionId}`,{signal:c.signal}).then(v=>{if(!c.signal.aborted)setCollectionName(v.name);}).catch(()=>{});return()=>c.abort();},[browseCollection,types]);
  function beginFigure(entryId?:string){startIntake(browseCollection,entryId);}
  function chooseCollection(value:string,batchId=''){
    if(busy)return;
    setSettingsPanel(null);
    setSelecting(false);setMoveNotice('');setSetupNotice('');
    if(batchId!==importBatchId){setLoading(true);setPage(0);}
    if(locationBrowse)setLoading(true);
    setLocationBrowse(null);
    setLocationEditor(null);
    setAuditLocationId('');
    setImportBatchId(batchId);
    setShowImportStorage(false);
    if(value!==browseCollection||(phone&&phoneHome))setLoading(true);
    setIntakeVisible(false);setBrowseCollection(value);setDetailOpen(false);setPhoneHome(false);
    if(value!=='record'&&sort==='artist')setSort('');
    if(value!==browseCollection||!phone){
      setPage(0);
      if(phone){setDraftQuery('');setQuery('');setStorage({id:'',label:''});setBrowseView(null);setFiltersOpen(false);}
    }
    if(phone&&toolsPanel.current)toolsPanel.current.open=false;
    if(phone)requestAnimationFrame(()=>{
      collectionHeading.current?.focus({preventScroll:true});
      window.scrollTo({top:0});
    });
  }
  function browseLocations(path:Location[]=[],unassigned=false){
    if(busy)return;
    setSettingsPanel(null);
    setSelecting(false);setMoveNotice('');setSetupNotice('');
    setLocationBrowse({path,unassigned});
    setLocationEditor(null);
    setAuditLocationId('');
    setBrowseCollection('');
    setImportBatchId('');
    setShowImportStorage(false);
    setIntakeVisible(false);
    setDetailOpen(false);
    setPhoneHome(false);
    setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setPage(0);setFiltersOpen(false);
    if(path.length||unassigned){setLoading(true);changed();}
    if(toolsPanel.current)toolsPanel.current.open=false;
    requestAnimationFrame(()=>{
      collectionHeading.current?.focus({preventScroll:true});
      window.scrollTo({top:0});
    });
  }
  const [draftQuery, setDraftQuery] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  // While setup is unfinished, navigation lists only types known to hold copies. The list never shrinks
  // during a visit; 'all' means we could not tell. Nothing is listed until the first count settles.
  const [knownTypes,setKnownTypes]=useState<CollectionTypeId[]>([]);
  const [listing,setListing]=useState<'loading'|'known'|'all'>('loading');
  // The first count alone decides whether to offer setup: null = could not tell.
  const [firstCount,setFirstCount]=useState<CollectionTypeId[]|null|undefined>();
  const setupPending=settings?.status==='not_started';
  const setupFinished=!!settings&&!setupPending;
  const listedTypes=setupFinished?null:listing==='known'?knownTypes:listing;
  const listTypes=useCallback((found:CollectionTypeId[])=>setKnownTypes(old=>[...new Set([...old,...found])]),[]);
  const settleCount=useCallback((found:CollectionTypeId[]|null)=>{
    if(found)listTypes(found);
    setListing(old=>found&&old!=='all'?'known':'all');
    setFirstCount(old=>old===undefined?found:old);
  },[listTypes]);
  useEffect(()=>{
    if(settings)return;
    if(settingsError){setListing('all');return;}
    const limit=setTimeout(()=>setListing('all'),COUNT_LIMIT);
    return()=>clearTimeout(limit);
  },[settings,settingsError]);
  // One limit covers repeated refreshes, so replacing an unanswered count cannot postpone it.
  const countLimit=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(()=>{
    if(!setupPending)return;
    const controller=new AbortController();
    countLimit.current??=setTimeout(()=>settleCount(null),COUNT_LIMIT);
    const answered=(found:CollectionTypeId[]|null)=>{
      if(controller.signal.aborted)return;
      clearTimeout(countLimit.current);countLimit.current=undefined;
      settleCount(found);
    };
    api<{collection_type:CollectionTypeId}[]>('collection-groups?limit=100',{signal:controller.signal})
      .then(groups=>answered(groups.map(group=>group.collection_type)),()=>answered(null));
    return()=>controller.abort();
  },[setupPending,refresh,settleCount]);
  useEffect(()=>()=>{clearTimeout(countLimit.current);countLimit.current=undefined;},[setupPending]);
  useEffect(()=>{if(typeFilter)listTypes([typeFilter]);},[typeFilter,listTypes]);
  // A confirmed save is known before any count answers, and ends the chance to offer setup.
  function savedCopy(copy:InventoryCopy){
    setupDecided.current=true;
    listTypes([copy.collection_type]);
    setListing(old=>old==='loading'?'known':old);
    changed();
  }
  // Offer setup once per visit, from the first answer only, and never over something already started.
  const setupDecided=useRef(!!initialLocationId);
  useEffect(()=>{
    if(setupDecided.current||!setupPending||firstCount===undefined)return;
    setupDecided.current=true;
    if(firstCount===null||firstCount.length||!types?.record||!types.comic||!types.movie)return;
    if(busy||settingsPanel||menuOpen||intakeVisible||detailOpen||locationBrowse||browseCollection||toolsPanel.current?.open||draftQuery||query||(phone&&!phoneHome))return;
    setFirstRun(true);setSettingsPanel('collection');
  },[setupPending,firstCount]);
  const [items, setItems] = useState<InventoryCopy[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const runSave: RunSave = useCallback(async function<T>(action: () => Promise<T>) {
    if (saveLock.current) return;
    saveLock.current = true;
    setBusy(true);
    try { return await action(); }
    finally { saveLock.current = false; setBusy(false); }
  }, []);
  const changed = useCallback(() => setRefresh(value => value + 1), []);
  // Reading the list again clears a selection or move review, so a panel's change waits until that is finished.
  const [refreshLater,setRefreshLater]=useState(false);
  const panelChanged=()=>setRefreshLater(true);
  useEffect(()=>{if(refreshLater&&!selecting){setRefreshLater(false);changed();}},[refreshLater,selecting,changed]);
  function reloadMoveSelection(){setLoading(true);changed();}
  function moveCopiesHere(path:Location[]){
    if(!detailGuard.current())return;
    chooseCollection('');
    setSelected(null);setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setBrowseView('copies');setPage(0);
    setMoveTo(path);setSelecting(true);
    requestAnimationFrame(()=>{collectionHeading.current?.focus({preventScroll:true});window.scrollTo({top:0});});
  }
  function finishMoveSelection(message?:string){
    // Copies chosen for one location: go back to it, and show what is there now.
    if(moveTo){browseLocations(moveTo);if(message)setMoveNotice(message);return;}
    setSelecting(false);
    if(message){setMoveNotice(message);reloadMoveSelection();}
    requestAnimationFrame(()=>moveSelectButton.current?.focus());
  }

  const [openingLocation,setOpeningLocation]=useState(!!initialLocationId);
  const [locationError,setLocationError]=useState('');
  useEffect(()=>{
    if(!initialLocationId)return;
    const controller=new AbortController();
    async function openLinkedLocation(target:string){
      const path=await readLocationPath(target,controller.signal);
      if(!controller.signal.aborted){
        setLocationBrowse({path});
        requestAnimationFrame(()=>collectionHeading.current?.focus({preventScroll:true}));
      }
    }
    openLinkedLocation(initialLocationId)
      .catch(problem=>{if(!controller.signal.aborted)setLocationError(errorText(problem));})
      .finally(()=>{if(!controller.signal.aborted)setOpeningLocation(false);});
    return()=>controller.abort();
  },[initialLocationId]);

  const grouped=!selecting && !locationBrowse && !importBatchId && !customCollectionId && (browseView??(phone?'copies':'groups'))==='groups' && (!typeFilter || !!types?.[typeFilter]?.grouping);
  const activeSort=sort==='artist'&&typeFilter!=='record'?'':sort;
  const titleSort=typeFilter==='comic'?'Series and issue':'Title A–Z';
  const sortLabel=activeSort==='title'?titleSort:activeSort==='artist'?'Artist A–Z':activeSort==='recent'?'Recently added':'';
  const copySort=activeSort?`&sort=${activeSort}`:'';
  const effectiveStorage=locationBrowse?(currentLocation?.id||(locationBrowse.unassigned?'unassigned':'')):storageFilter;
  const filters=`&q=${encodeURIComponent(query)}${importBatchId?`&import_batch_id=${importBatchId}`:''}${customCollectionId?`&custom_collection_id=${encodeURIComponent(customCollectionId)}`:typeFilter?`&collection_type=${typeFilter}${typeFilter==='other'?'&exclude_custom=true':''}`:''}${effectiveStorage==='unassigned'?'&unassigned=true':effectiveStorage?`&storage_location_id=${effectiveStorage}`:''}`;
  // Only the phone landing skips the read, so a width change elsewhere keeps a selection.
  const phoneLanding=phone&&phoneHome;
  useEffect(() => {
    if(openingLocation||locationError||grouped||locationIndex||phoneLanding){setLoading(false);return;}
    const controller = new AbortController();
    setLoading(true); setListError('');
    api<InventoryCopy[]>(`inventory?limit=${PAGE + 1}&offset=${page * PAGE}${filters}${copySort}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setItems(result.slice(0, PAGE)); setMore(result.length > PAGE);
      })
      .catch(error => { if (!controller.signal.aborted) setListError(errorText(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, copySort, page, refresh, grouped, locationIndex, phoneLanding, openingLocation, locationError]);

  function reloadInventory(){changed();}
  function search(event: FormEvent) {
    event.preventDefault(); setQuery(draftQuery.trim()); setPage(0); changed();
  }
  const locationCounts=useLocationCopyCounts(currentLocation?`location_id=${currentLocation.id}`:null,refresh);
  const itemNoun=locationBrowse?['item','items']:['copy','copies'];
  const showingPhoneHome=phoneHome&&!intakeVisible&&!detailOpen&&!importing;
  const skipTarget=settingsPanel==='appearance'?'appearance-editor':settingsPanel==='collection'?'collection-management':importing?'import-title'
    :intakeVisible?'add-find':detailOpen?'record-title':phone&&showingPhoneHome?'collection-home-title':'collection-title';
  const filterCount=Number(!locationBrowse&&!!storageFilter)+Number(!grouped&&!!activeSort);
  const viewControls=<div className="view-controls" role="group" aria-label="Collection view"><button type="button" className="quiet" aria-pressed={view==='list'} onClick={()=>setView('list')}>List</button><button type="button" className="quiet" aria-pressed={view==='bricks'} onClick={()=>setView('bricks')}>Covers</button></div>;
  return (
    <div className="themed-app collection-journey" style={appearanceStyles} onPointerDownCapture={()=>{pressedFrom.current=document.activeElement;}} onClickCapture={event=>{const target=(event.target as HTMLElement).closest<HTMLElement>('a.brand,button');
        const saveState=unclearSave.current,signingOut=target?.textContent==='Sign out';
        const goingHome=target?.matches('a.brand')&&!(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey);
        const stay=()=>{
          event.preventDefault();event.stopPropagation();
          // A pointer press took focus out of the field; a key press did not.
          const field=pressedFrom.current;
          if(event.detail&&field instanceof HTMLElement&&field.closest('.item-intake'))field.focus({preventScroll:true});
        };
        // Each answer covers one exit, so any later press ends it.
        signOutAccepted.current=null;leaveAccepted.current=false;
        // A copy save that is running or needs review comes before every question. Its guard then only explains that.
        if(copySaveHeld.current&&(signingOut||goingHome)){detailGuard.current();stay();return;}
        // Leaving would drop an unfinished or unclear Add an item save and its lock, so the brand link returns to it.
        if(saveState&&target?.matches('a.brand')){
          event.preventDefault();event.stopPropagation();setSettingsPanel(null);
          if(saveState==='unclear')startIntake();
          else if(saveState==='placing')requestAnimationFrame(()=>document.getElementById('add-find')?.focus());
          else requestAnimationFrame(()=>{document.getElementById('add-find')?.focus({preventScroll:true});document.querySelector('.item-intake button[type="submit"].primary')?.scrollIntoView({block:'nearest'});});
          return;
        }
        if(saveState==='placing'&&signingOut){event.preventDefault();event.stopPropagation();window.alert('This copy is still being placed. Wait for it to finish, then sign out.');return;}
        if(saveState&&signingOut){
          // One question covers every draft, so the other guards and the browser's leave warnings stay quiet once accepted.
          if(window.confirm(saveState==='saving'
            ?'Your item is still being saved. If you sign out now, any unsaved changes are lost, and you will not see whether your item or other unconfirmed changes were saved. Sign out anyway?'
            :'Your last Add an item save is not confirmed. If you sign out now, its draft and any other unsaved changes are lost, and you will not see whether unconfirmed changes were saved. Sign out anyway?'))signOutAccepted.current=target as HTMLButtonElement;
          else{event.preventDefault();event.stopPropagation();}
          return;
        }
        // An unfinished Add an item draft, asked about once for everything unsaved. Opening the link in another tab loses nothing.
        if(itemDraft.current&&(signingOut||goingHome)){
          // While another save runs, the other guards refuse to leave without asking anything.
          const refused=busy&&(!detailGuard.current()||!managementGuard.current());
          if(!refused&&window.confirm(`Your unfinished item in Add an item is not saved. Choose OK to ${signingOut?'sign out':'leave this page'} and lose it, along with any other unsaved changes. Choose Cancel to stay and keep it.`)){
            if(signingOut)signOutAccepted.current=target as HTMLButtonElement;else leaveAccepted.current=true;
          }else stay();
          return;
        }
        if((goingHome||signingOut)&&(!detailGuard.current()||!managementGuard.current())){event.preventDefault();event.stopPropagation();}
        }}>
      <a className="skip-link" href={'#'+skipTarget} onClick={()=>{
        // These two panels name the panel itself, so move focus to its heading.
        if(settingsPanel&&!importing)requestAnimationFrame(()=>document.querySelector<HTMLElement>(`#${skipTarget} :is(h1,h2)[tabindex]`)?.focus());
      }}>Skip to main content</a>
      <header className="masthead">
        <a className="brand" href="/">RelicRat</a><span className="brand-tagline">Your collection, one copy at a time.</span>
        <div className="account-nav" ref={accountNav} onKeyDown={event => {
          if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus(); }
        }} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMenuOpen(false);
        }}>
          {!settingsPanel&&!detailOpen&&!intakeVisible&&<button className="phone-add quiet" type="button" aria-label="Add an item" ref={phoneAdd} disabled={busy} onClick={()=>startIntake(phoneHome?'':browseCollection)}>+ Add</button>}
          <button className="menu-toggle quiet" ref={menuButton} type="button" aria-expanded={menuOpen} aria-controls="account-actions" onClick={() => setMenuOpen(value => !value)}>Menu</button>
          <div id="account-actions" className="account-actions" data-open={menuOpen}>
            <button id="appearance-control" className="quiet" type="button" aria-expanded={settingsPanel === 'appearance'} aria-controls="appearance-editor" onClick={() => toggleSettings('appearance')}>{settingsPanel === 'appearance' ? 'Close appearance' : 'Appearance'}</button>
            {<button id="collection-control" className="quiet" type="button" disabled={busy} aria-expanded={settingsPanel === 'collection'} aria-controls="collection-management" onClick={() => toggleSettings('collection')}>Manage collections</button>}
            <button type="button" className="phone-imports quiet" onClick={()=>{
              if(importing){toggleSettings('import');return;}
              setSettingsPanel(null);setMenuOpen(false);
              if(toolsPanel.current)toolsPanel.current.open=true;
              requestAnimationFrame(()=>toolsPanel.current?.querySelector('summary')?.focus());
            }}>{importing?'Close imports':'Collection tools and imports'}</button>
            <SignOut />
          </div>
        </div>
      </header>
      <main className="collection-main">
        <Appearance applied={setAppearanceStyles} open={settingsPanel === 'appearance'} close={()=>closeSettings()} back={appearanceOver?.panel==='import'?'Back to import':firstRun?'Back to setup':appearanceOver?'Back to Manage collections':'Back to collection'} />
        <CollectionManager firstRun={firstRun} listed={listedTypes} open={settingsPanel==='collection'} close={closeSettings} guard={managementGuard} types={types} settings={settings} runSave={runSave} busy={busy} saved={setSettings} changed={()=>{panelChanged();setCollectionVersion(v=>v+1);}} browse={value=>{chooseCollection(value);setSettingsPanel(null);requestAnimationFrame(()=>collectionHeading.current?.focus());}} browseLocations={()=>{browseLocations();setSettingsPanel(null);}}/>
        {settingsError && <p className="error" role="alert">{settingsError} Collection preferences are unavailable. <button disabled={busy} onClick={()=>setSettingsVersion(value=>value+1)}>Reload settings</button> <button disabled={busy} onClick={()=>{if(!detailGuard.current()||!intakeGuard.current())return;setSettingsPanel(null);setTypes(old=>old||({other:{schema_version:1,id:'other',label:'Other finds',plural_label:'Other finds',title:{key:'title',label:'Title',max_length:500,placeholder:'',suggested:true},fields:[{key:'notes',label:'Notes',max_length:10000,placeholder:'',suggested:true}],entry_order:['title','notes'],grouping:null}} as CollectionTypes));setSettings({status:'skipped',default_type:'other',records_enabled:false,record_fields:[],revision:0});setBrowseCollection('other');setLocationBrowse(null);setImportBatchId('');setShowImportStorage(false);setIntakeStart(old=>({target:'other',scope:'other',name:'Other finds',sequence:old.sequence+1}));setIntakeVisible(true);setDetailOpen(false);}}>Use generic entry</button></p>}
        {!settings && !settingsError && <p role="status">Loading collection settings…</p>}
        <details className="collection-tools" ref={toolsPanel} hidden={!!settingsPanel}><summary>Collection tools and imports</summary><button id="import-control" className="quiet" type="button" onClick={()=>openPanel('import')}>Import CSV</button></details>
        {setupNotice&&!settingsPanel&&<p role="status">{setupNotice}</p>}
        {openingLocation&&!settingsPanel&&<p role="status">Opening storage location…</p>}
        {locationError&&!settingsPanel&&<p role="alert" className="error">Could not open this location. {locationError} <a href={locationLink(initialLocationId)}>Try again</a> <a href="/">Open RelicRat</a></p>}
        <div hidden={!importing&&(!!settingsPanel||openingLocation||!!locationError)} data-phone-home={showingPhoneHome} className={`workspace${detailOpen ? ' detail-open' : ''}${selected ? ' has-selection' : ''}`}>
          <aside className="collection-sidebar" hidden={openingLocation||!!locationError}><CollectionFilter browseLocations={()=>browseLocations()} homeHeadingId={phone?"collection-home-title":undefined} value={locationBrowse?'locations':browseCollection} change={chooseCollection} types={types} listed={listedTypes} busy={busy} refresh={collectionVersion} />
          </aside>
          <CsvImport open={importing} close={()=>closeSettings()} runSave={runSave} locked={busy} changed={panelChanged} openCopy={openCopy} browse={(type,batchId)=>{
            if(toolsPanel.current)toolsPanel.current.open=false;
            setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setPage(0);chooseCollection(type,batchId);
            requestAnimationFrame(()=>collectionHeading.current?.focus());
          }}/>
          <ItemIntake start={intakeStart} visible={intakeVisible&&(!settingsPanel||settingsPanel==='collection')} covered={!!settingsPanel} guard={intakeGuard} unclearSave={unclearSave} itemDraft={itemDraft} close={closeIntake} check={target=>{chooseCollection(target);setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setBrowseView('copies');setPage(0);changed();requestAnimationFrame(()=>{collectionHeading.current?.focus({preventScroll:true});window.scrollTo({top:0});});}} openCopy={openCopy} types={types} settings={settings} busy={busy} runSave={runSave} saved={savedCopy} changed={changed}/>
          <section className="collection" hidden={intakeVisible||importing} aria-labelledby="collection-title">
            <button type="button" className="phone-back text-button" disabled={busy} onClick={showCollections}>Back to collections</button>
            <div className="section-heading collection-heading"><h1 id="collection-title" tabIndex={-1} ref={collectionHeading}>{browseTitle}</h1>{!phone&&!locationIndex&&(!grouped||!!typeFilter)&&viewControls}</div>
            {locationBrowse&&<>
              {!locationIndex&&<button className="text-button" type="button" disabled={busy} onClick={()=>browseLocations(locationBrowse.path.slice(0,-1))}>
                {locationBrowse.path.length>1?`Back to ${locationBrowse.path.at(-2)?.name}`:'All locations'}
              </button>}
              {currentLocation&&<>
                <LocationTotal path={locationBrowse.path} read={locationCounts} busy={busy}/>
                <LocationActions key={`actions:${currentLocation.id}`} location={currentLocation} busy={busy} checking={auditLocationId===currentLocation.id}
                  check={()=>setAuditLocationId(auditLocationId===currentLocation.id?'':currentLocation.id)}
                  edit={()=>setLocationEditor('edit')} nest={()=>setLocationEditor('create')} moveHere={()=>moveCopiesHere(locationBrowse.path)}/>
              </>}
              {locationIndex&&<button type="button" id="add-location" className="location-create" disabled={busy} onClick={()=>setLocationEditor('create')}>Add location</button>}
              {currentLocation&&auditLocationId===currentLocation.id&&<LocationAudit key={`audit:${auditLocationId}`} box={currentLocation} busy={busy} runSave={runSave} changed={changed}/>}
              {locationEditor&&<LocationEditor key={locationEditor} path={locationEditor==='edit'?locationBrowse.path.slice(0,-1):locationBrowse.path}
                location={locationEditor==='edit'?currentLocation:undefined} busy={busy} runSave={runSave}
                onSaved={path=>browseLocations(path)} onCancel={()=>{setLocationEditor(null);document.getElementById(currentLocation?'location-more':'add-location')?.focus();}}/>}
              {locationIndex&&<details className="location-attention"><summary>Copies that need a look</summary><OpenAuditLocations/></details>}
              {locationIndex&&<UnassignedLocationButton busy={busy} refresh={refresh} open={()=>browseLocations([],true)}/>}
              {!locationBrowse.unassigned&&<LocationDirectory key={currentLocation?.id||'root'} parentId={currentLocation?.id} open={place=>browseLocations([...locationBrowse.path,place])} busy={busy} refresh={refresh}/>}
              {locationBrowse.unassigned&&<p className="hint">Items without a location. Open one to choose where it goes.</p>}
            </>}
            {!locationIndex&&<>
            {currentLocation?<div className="location-add">
              <button type="button" disabled={busy} onClick={()=>startIntake()}>Add an item to {currentLocation.name}</button>
              <p className="hint">A new item is saved first and placed here second.</p>
            </div>:<div className="collection-actions"><button className="primary" type="button" disabled={busy} aria-expanded={intakeVisible} onClick={()=>startIntake()}>Add an item</button></div>}
            {importBatchId&&<div className="browse-active" aria-label="Import scope">
              <span>Showing copies from this import</span>
              <button className="text-button" type="button" disabled={busy} onClick={()=>{chooseCollection(browseCollection);requestAnimationFrame(()=>collectionHeading.current?.focus());}}>View full collection</button>
              {typeFilter==='comic'&&<button className="text-button" type="button" disabled={busy} aria-expanded={showImportStorage} onClick={()=>setShowImportStorage(open=>!open)}>{showImportStorage?'Close storage mapping':'Map imported storage boxes'}</button>}
            </div>}
            {importBatchId&&showImportStorage&&<ImportStorage key={importBatchId} batchId={importBatchId} locked={busy} runSave={runSave} changed={changed}/>}
            <div className={`inventory-results ${grouped&&!typeFilter?'list':view}`}>
            <div className="browse-toolbar">
            <form className="search" onSubmit={search} aria-label="Search inventory">
              <div className="search-label"><label htmlFor="query">Find a copy</label>{phone&&<label htmlFor="query" className="phone-search-hint"> by title, artist, studio or barcode</label>}</div>
              <div className="search-controls"><input id="query" ref={searchInput} type="search" maxLength={200} value={draftQuery} onChange={e => setDraftQuery(e.target.value)} placeholder="Title, artist, studio or barcode" disabled={busy} /><button type="submit" disabled={busy}>Search</button></div>
            </form>
            {phone&&(!grouped||!!typeFilter)&&viewControls}
            <button type="button" className="phone-filters quiet" ref={phoneFilters} aria-expanded={filtersOpen} aria-controls="browse-options" onClick={()=>setFiltersOpen(open=>!open)}>Filters{filterCount?` (${filterCount})`:''}</button>
            <div id="browse-options" className="browse-options" data-expanded={filtersOpen}>
              {!locationBrowse&&<div className="storage-filter"><StorageFilter value={storageFilter} change={(id,label)=>{setStorage({id,label});setPage(0);}} busy={busy} refresh={refresh} /></div>}
              <div className="browse-mode"><label htmlFor="collection-browse-view">Browse view</label><select id="collection-browse-view" value={grouped?'groups':'copies'} disabled={busy} onChange={event=>{setSelecting(false);setBrowseView(event.target.value as 'groups'|'copies');setPage(0);}}><option value="groups" disabled={!!locationBrowse||!!importBatchId||!!customCollectionId||!!typeFilter&&!types?.[typeFilter]?.grouping}>Grouped collection</option><option value="copies">Individual copies</option></select></div>
              {!grouped&&<div className="browse-sort">
                <label htmlFor="copy-sort">Sort copies</label>
                <select id="copy-sort" value={activeSort} disabled={busy} onChange={event=>{
                  const order=event.target.value as Sort;
                  if(order!==activeSort){setLoading(true);setSort(order);setBrowseView('copies');setPage(0);}
                }}>
                  <option value="">Default order</option>
                  <option value="recent">Recently added</option>
                  <option value="title">{titleSort}</option>
                  {typeFilter==='record'&&<option value="artist">Artist A–Z</option>}
                </select>
              </div>}
            </div>
            </div>
            {(query||(!locationBrowse&&storageFilter)||(!grouped&&activeSort))&&<div className="browse-active" aria-label="Active browse options">
              {query&&<div><span>Search: <strong>{query}</strong></span><button className="text-button" type="button" disabled={busy} onClick={()=>{setDraftQuery('');setQuery('');setPage(0);searchInput.current?.focus({preventScroll:true});}}>Clear search</button></div>}
              {!locationBrowse&&storageFilter&&<div><span>Storage: <strong>{storageLabel}</strong></span><button className="text-button" type="button" disabled={busy} onClick={()=>{setStorage({id:'',label:''});setPage(0);
                (phone&&!filtersOpen?phoneFilters.current:document.getElementById('collection-storage-filter'))?.focus({preventScroll:true});
              }}>Clear storage filter</button></div>}
              {!grouped&&activeSort&&<span>Sort: <strong>{sortLabel}</strong></span>}
            </div>}
            {moveNotice&&<p role="status">{moveNotice}</p>}
            {!selecting&&<button ref={moveSelectButton} type="button" className="quiet" disabled={busy||!!listError} onClick={()=>{if(!detailGuard.current())return;setSelected(null);if(!phone)setPhoneHome(false);setMoveTo(null);setSelecting(true);setMoveNotice('');setBrowseView('copies');if(grouped)setPage(0);}}>Select copies to move</button>}
            {grouped?<GroupedCollection key={filters} type={typeFilter as ''|'record'|'comic'|'movie'} noun={typeFilter?types?.[typeFilter]?.grouping?.plural_label||'Groups':'Collection types'} filters={filters} filtered={!!(query||effectiveStorage||typeFilter)} refresh={refresh} busy={busy||!types} selected={selected} open={openCopy} retry={reloadInventory} chooseType={(value,customId)=>chooseCollection(customId?'custom:'+customId:value)}/>:<>
            <div role="status" className="result-status">{loading ? `Loading ${itemNoun[1]}…` : listError ? 'Inventory unavailable' : `${items.length} ${items.length === 1 ? itemNoun[0] : itemNoun[1]}${currentLocation?' directly here':''}${page||more?' on this page':''}${typeFilter ? ` · ${types?.[typeFilter]?.plural_label || typeFilter}` : ''}`}</div>
            {listError ? <p className="error" role="alert">{listError} <button type="button" className="text-button" onClick={reloadInventory}>Try again</button></p>
              : loading ? <div className="loading-lines" aria-hidden="true"><span /><span /><span /></div>
              : items.length === 0 && currentLocation && !page ? <LocationEmpty location={currentLocation} read={locationCounts} query={query}/>
              : items.length === 0 ? <div className="empty"><h3>{page ? 'No more copies on this page' : locationBrowse && !query ? 'No unassigned items' : query || effectiveStorage || typeFilter || customCollectionId ? 'No matching copies' : 'No items yet'}</h3><p>{page ? 'Go back to the previous page.' : query ? 'Clear the search to see more copies.' : locationBrowse ? 'Items without a location appear here.' : storageFilter ? 'Clear the storage filter to see more copies.' : typeFilter || customCollectionId ? importBatchId ? 'There are no active copies from this import.' : 'There are no saved copies in this collection yet.' : 'Add an item to start your collection.'}</p></div>
              : selecting?<BulkMoveCopies startAt={moveTo||undefined} active={!settingsPanel&&!intakeVisible&&!detailOpen&&!phoneLanding} key={`${filters}:${copySort}:${page}:${refresh}`} items={items} types={types} busy={busy} runSave={runSave} selected={selected} open={openCopy} reload={reloadMoveSelection} close={()=>finishMoveSelection()} done={finishMoveSelection}/>
              : <CollectionRows paged={page>0||more} groupByType={!activeSort&&(!phone||!typeFilter&&!customCollectionId)} types={types} items={items} busy={busy} selected={selected} open={openCopy}/>}

            <nav className="pagination" data-single-page={page===0&&!more} aria-label="Inventory pages"><button disabled={busy || loading || page === 0} onClick={() => {setLoading(true);setPage(value => value - 1);}}>Previous</button><span>Page {page + 1}</span><button disabled={busy || loading || !!listError || !more} onClick={() => {setLoading(true);setPage(value => value + 1);}}>Next</button></nav>
            </>}
            {customCollectionId&&<div className="browse-checklist"><ChecklistProgress key={customCollectionId} collectionId={customCollectionId} refresh={refresh} locked={busy} addFigure={entryId=>beginFigure(entryId)} /><p className="hint">Checklist progress covers the whole collection. Search and storage filters affect the saved copies.</p></div>}
            </div>
            </>}
          </section>
          <aside className="copy-inspector" hidden={!detailOpen||importing} aria-label="Selected copy">
            <button type="button" className="text-button back-to-collection" disabled={busy} onClick={backToCollection}>{phone&&phoneHome?'Back to collections':'Back to collection'}</button>
            {selected ? <CopyDetail key={selected} startAt={copyStart} active={detailOpen&&!settingsPanel} guard={detailGuard} saveHeld={copySaveHeld} copyId={selected} runSave={runSave} busy={busy} blocked={false} changed={changed} types={types} movieFields={settings?.movie_fields || ['media_format','studio','edition','notes']} comicFields={settings?.comic_fields || []} recordFields={settings?.record_fields || []} />
              : <div className="record-placeholder"><h2>Open a copy to edit it</h2><p>Choose a saved copy to edit its title, edition, photos and storage.</p></div>}
          </aside>
        </div>
      </main>
    </div>
  );
}
