'use client';

import ItemIntake,{type CopyStart,type IntakeStart,type UnclearSave} from './item-intake';
import SignOut, { SignOutFailed } from './sign-out';
import CollectionManager,{type ManageView} from './collection-manager';
import CollectionFilter from './collection-filter';
import PhoneHome from './home';
import ChecklistProgress from './checklist-progress';
import Appearance from './appearance';
import CsvImport from './csv-import';
import ImportStorage from './import-storage';
import GroupedCollection,{type GroupPlace} from './grouped-collection';
import CollectionRows from './collection-rows';
import BulkMoveCopies from './bulk-move-copies';
import StorageFilter from './storage-filter';
import LocationDirectory from './location-directory';
import {LocationEmpty,LocationTotal,UnassignedLocationButton,useLocationCopyCounts} from './location-copy-counts';
import LocationActions from './location-actions';
import LocationEditor from './location-editor';
import OpenAuditLocations from './open-audit-locations';
import LocationAudit from './location-audit';
import AppFrame,{type Back,type Here,type Tab} from './app-frame';
import {routeHref,routeKey,type Extra,type Place,type Route,type Step} from '../lib/navigation';
import {navigation,useBackLayer} from '../lib/use-navigation';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { api, ApiError, checkSession, errorText, loginLoading, readLocationPath, sessionOver, type CollectionSettings, type CollectionTypeId, type CollectionTypes, type InventoryCopy,type Location,type RunSave } from '../lib/inventory-client';
import CopyDetail from './copy-detail';

const PAGE = 20;
const COUNT_LIMIT = 2000;
const wordsGone='Search words are not kept in the address. Search again to see those results.';
type Sort = ''|'recent'|'title'|'artist';
// Each panel covers the screen behind it, which stays mounted with its drafts.
type Panel = 'appearance'|'collection'|'import';
const ALL_GROUPS:GroupPlace={groupPage:0,code:'',page:0};
const panelOf=(route:Route):Panel|null=>route.screen==='manage'?'collection':route.screen==='appearance'||route.screen==='import'?route.screen:null;
const manageOf=(part='',selected=''):ManageView=>!part?{panel:'list',selected}:part==='new'?{panel:part,selected}
  :part==='defaults'?{panel:part,selected:part}:{panel:part.startsWith('custom:')?'custom':'prefs',selected:part};
// The location whose name and parents a screen needs before it can be shown.
const placeId=(route:Route)=>['location','check','move','add'].includes(route.screen)?route.id||(route.inside&&route.storage!=='unassigned'?route.storage:undefined):undefined;
// `initial` is the address the page was opened on. After that, lib/navigation.ts follows what is on screen.
export default function InventoryClient({initial}: {initial:{route:Route;bad?:true}}) {
  const first=initial.route;
  const [selecting,setSelecting]=useState(first.screen==='move');
  const [moveNotice,setMoveNotice]=useState('');
  // Set while choosing copies for one location: its path, outermost first.
  const [moveTo,setMoveTo]=useState<Location[]|null>(null);
  const [copyStart,setCopyStart]=useState<CopyStart|undefined>();
  const moveSelectButton=useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<Panel | null>(panelOf(first));
  const [manageView,setManageView]=useState(()=>manageOf(first.part));
  const importing=settingsPanel==='import';
  const [firstRun,setFirstRun]=useState(false);
  const [setupNotice,setSetupNotice]=useState('');
  const [intakeVisible,setIntakeVisible]=useState(first.screen==='add'&&!first.id);
  const [phone,setPhone]=useState(false);
  const [phoneHome,setPhoneHome]=useState(!['items','move','locations','unassigned','location','check'].includes(first.screen));
  const [filtersOpen,setFiltersOpen]=useState(false);
  const addTab=useRef<HTMLButtonElement>(null),homeControl=useRef<HTMLElement|null>(null);
  // Where a screen's own menu goes on a phone, and how Back leaves an open edit form or a selection.
  const [screenMenu,setScreenMenu]=useState<HTMLDivElement|null>(null);
  const [closeEdit,setCloseEdit]=useState<(()=>void)|null>(null);
  // An Add an item save that is running or unclear, so Add can return to it.
  const [itemHeld,setItemHeld]=useState(false);
  const cancelMove=useRef<(()=>void)|null>(null);
  const searchInput=useRef<HTMLInputElement>(null);
  const phoneFilters=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const width=window.matchMedia('(max-width:760px)');
    const update=()=>setPhone(width.matches);
    update();
    width.addEventListener('change',update);
    return ()=>width.removeEventListener('change',update);
  },[]);
  const detailGuard=useRef<()=>boolean>(()=>true);
  // The open copy has a save that is running or needs review.
  const copySaveHeld=useRef(false);
  const [collectionName,setCollectionName]=useState('');
  const [detailOpen,setDetailOpen]=useState(first.screen==='item');
  const [view,setView]=useState<'list'|'bricks'>(first.covers?'bricks':'list');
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
  const [intakeStart,setIntakeStart]=useState<IntakeStart>(()=>{const scope=first.screen==='add'&&first.collection||'';return {target:scope,scope,name:scope?'collection':'All items',sequence:Number(first.screen==='add'&&!first.id)};});
  const [locationBrowse,setLocationBrowse]=useState<{path:Location[];unassigned?:boolean}|null>(first.screen==='locations'?{path:[]}:first.screen==='unassigned'||first.inside&&first.storage==='unassigned'?{path:[],unassigned:true}:null);
  const [directoryPage,setDirectoryPage]=useState(first.places||0);
  const [locationEditor,setLocationEditor]=useState<'create'|'edit'|null>(null);
  const [auditLocationId,setAuditLocationId]=useState('');
  const currentLocation=locationBrowse?.path.at(-1);
  const locationIndex=!!locationBrowse&&!currentLocation&&!locationBrowse.unassigned;
  const browseTitle=locationBrowse?(currentLocation?.name||(locationBrowse.unassigned?'Unassigned':'Locations')):collectionName||'Your collection';
  function openCopy(id:string,at?:CopyStart){navigation.open(()=>showCopy(id,at));}
  function showCopy(id:string,at?:CopyStart){
    if(id!==selected&&!detailGuard.current())return;
    if(!intakeGuard.current())return;
    setCopyStart(at);
    setSelecting(false);
    // A finished Add an item screen has nothing to go back to, so the copy takes its place.
    if(intakeVisible&&!settingsPanel&&!itemDraft.current&&!unclearSave.current)navigation.replaceNext();
    setSettingsPanel(null);
    if(!phone)setPhoneHome(false);
    else if(toolsPanel.current)toolsPanel.current.open=false;
    setIntakeVisible(false);
    setSelected(id);
    setDetailOpen(true);
    if(id===selected){checkSession();requestAnimationFrame(()=>document.getElementById('record-title')?.focus());}
  }
  function backToCollection(){
    navigation.up(route=>route.screen!=='item',()=>showPlace({route:{screen:'home'},extra:{}}));
  }
  function showCollections(){
    navigation.up(route=>route.screen==='home',()=>{showPlace({route:{screen:'home'},extra:{}});window.scrollTo({top:0});});
  }
  function startIntake(target=browseCollection,entryId?:string){navigation.open(()=>showIntake(target,entryId));}
  function showIntake(target:string,entryId?:string){if(!intakeGuard.current())return;setSetupNotice('');if(target&&target!==browseCollection){setBrowseCollection(target);setLocationBrowse(null);setImportBatchId('');setShowImportStorage(false);setPage(0);setGroupPlace(ALL_GROUPS);}
    // Reopening intake that is already on screen keeps its location; starting anywhere else forgets it.
    const here=target||phone&&phoneHome?undefined:currentLocation;
    setIntakeStart(old=>{const place=intakeVisible?old.place:here;return {target,scope:target,name:place?.name||(target===browseCollection?(target?browseTitle:'All items'):'collection'),entryId,place,sequence:old.sequence+1};});setIntakeVisible(true);setDetailOpen(false);}
  // Its label names a list, so it passes an item opened in between.
  function closeIntake(){navigation.up(route=>['home','items','move','locations','unassigned','location','check'].includes(route.screen),()=>showPlace({route:opening||badAddress?{screen:'home'}:listRoute()||{screen:'home'},extra:listExtra}));}
  const toolsPanel=useRef<HTMLDetailsElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(settingsPanel==='collection')setSetupNotice('');
    else if(settingsPanel!=='appearance')setFirstRun(false);
  },[settingsPanel]);
  useLayoutEffect(()=>{if(settingsPanel)window.scrollTo({top:0});},[settingsPanel]);
  // The panels are destinations too, so a save that is running or unclear holds them like the four buttons.
  function openPanel(panel: Panel) { navigation.go({route:{screen:panel==='collection'?'manage':panel},extra:{}},() => showPanel(panel)); }
  function showPanel(panel: Panel) {
    // On a phone, closing the panel should show this screen again, not the collection list.
    if(!phone)setPhoneHome(false);
    if(panel==='import'&&phone&&toolsPanel.current)toolsPanel.current.open=false;
    if(panel==='collection')setManageView(old=>({...old,panel:'list'}));
    checkSession();
    setSettingsPanel(panel);
  }
  function closeSettings(message='') {
    if(firstRun&&settingsPanel==='collection'){
      navigation.open(()=>{
        setSettingsPanel(null);
        setSetupNotice(message);
        requestAnimationFrame(()=>(document.getElementById('collection-home-title')||collectionHeading.current)?.focus({preventScroll:true}));
      });
      return;
    }
    navigation.up(route=>panelOf(route)!==settingsPanel,()=>showPlace({route:listRoute()||{screen:'home'},extra:listExtra}));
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
  const [browseView,setBrowseView]=useState<'groups'|'copies'|null>(first.mode||null);
  const [groupPlace,setGroupPlace]=useState<GroupPlace>({groupPage:first.groupPage||0,code:first.group||'',page:first.groupItems||0});
  const [{id:storageFilter,label:storageLabel},setStorage]=useState({id:!first.inside&&first.storage||'',label:''});
  const [sort,setSort]=useState<Sort>(first.sort||'');
  const [browseCollection,setBrowseCollection]=useState(first.screen!=='add'&&first.collection||'');
  const [importBatchId,setImportBatchId]=useState(first.batch||'');
  const [showImportStorage,setShowImportStorage]=useState(false);
  const customCollectionId=browseCollection.startsWith('custom:')?browseCollection.slice(7):'';
  const typeFilter:CollectionTypeId|''=customCollectionId?'':browseCollection as CollectionTypeId|'';
  const [collectionGone,setCollectionGone]=useState(false);
  useEffect(()=>{const c=new AbortController();setCollectionGone(false);setCollectionName(customCollectionId?'Custom collection':typeFilter?types?.[typeFilter]?.plural_label||'Selected collection':'Your collection');if(customCollectionId)api<{name:string}>(`custom-collections/${customCollectionId}`,{signal:c.signal}).then(v=>{if(!c.signal.aborted)setCollectionName(v.name);}).catch(e=>{if(!c.signal.aborted&&e instanceof ApiError&&e.status===404)setCollectionGone(true);});return()=>c.abort();},[browseCollection,types]);
  function beginFigure(entryId?:string){startIntake(browseCollection,entryId);}
  function chooseCollection(value:string,batchId=''){navigation.open(()=>showCollection(value,batchId));}
  function showCollection(value:string,batchId:string){
    if(busy)return;
    setSettingsPanel(null);setOpening(null);setBadAddress(false);
    setSelecting(false);setMoveNotice('');setSetupNotice('');
    if(batchId!==importBatchId||value!==browseCollection)setGroupPlace(ALL_GROUPS);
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
  function browseLocations(path:Location[]=[],unassigned=false){return navigation.open(()=>showLocations(path,unassigned));}
  function showLocations(path:Location[],unassigned:boolean){
    if(busy)return;
    keepPath(path);
    setSettingsPanel(null);setOpening(null);setBadAddress(false);
    setSelecting(false);setMoveNotice('');setSetupNotice('');
    setDirectoryPage(0);setGroupPlace(ALL_GROUPS);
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
  const [page, setPage] = useState(first.page||0);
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
  const setupDecided=useRef(!!initial.bad||first.screen!=='home');
  useEffect(()=>{
    if(setupDecided.current||!setupPending||firstCount===undefined)return;
    setupDecided.current=true;
    if(firstCount===null||firstCount.length||!types?.record||!types.comic||!types.movie)return;
    if(busy||settingsPanel||menuOpen||intakeVisible||detailOpen||locationBrowse||browseCollection||toolsPanel.current?.open||draftQuery||query||(phone&&!phoneHome))return;
    navigation.open(()=>{setFirstRun(true);setSettingsPanel('collection');});
  },[setupPending,firstCount]);
  const [items, setItems] = useState<InventoryCopy[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [selected, setSelected] = useState<string | null>(first.screen==='item'&&first.id||null);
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
  function moveCopiesHere(path:Location[]){navigation.open(()=>showMoveHere(path));}
  function showMoveHere(path:Location[]){
    if(!detailGuard.current())return;
    chooseCollection('');
    setSelected(null);setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setBrowseView('copies');setPage(0);setGroupPlace(ALL_GROUPS);
    setMoveTo(path);setSelecting(true);
    requestAnimationFrame(()=>{collectionHeading.current?.focus({preventScroll:true});window.scrollTo({top:0});});
  }
  function finishMoveSelection(message?:string){
    // Copies chosen for one location: go back to it, and show what is there now.
    if(moveTo){
      navigation.up(route=>route.screen==='location'&&route.id===moveTo.at(-1)?.id,()=>browseLocations(moveTo),()=>{if(message){setMoveNotice(message);reloadMoveSelection();}});
      return;
    }
    navigation.up(route=>['home','items','unassigned','location'].includes(route.screen),()=>setSelecting(false),()=>{
      if(message){setMoveNotice(message);reloadMoveSelection();}
      requestAnimationFrame(()=>moveSelectButton.current?.focus({preventScroll:true}));
    });
  }

  // A screen that waits for its location's name and parents, or could not get them.
  const [opening,setOpening]=useState<{route:Route;extra:Extra;error?:string}|null>(()=>placeId(first)?{route:first,extra:{}}:null);
  const [badAddress,setBadAddress]=useState(!!initial.bad);
  // Paths already read, so Back shows a location at once. A rename or move here clears them.
  const paths=useRef(new Map<string,Location[]>());
  function keepPath(path:Location[]){path.forEach((place,at)=>paths.current.set(place.id,path.slice(0,at+1)));}
  useEffect(()=>{
    // Nothing is replaced under an item or panel opened meanwhile. It starts again when that closes.
    const target=opening&&!opening.error&&!settingsPanel&&!detailOpen&&!intakeVisible&&placeId(opening.route);
    if(!target)return;
    const controller=new AbortController();
    readLocationPath(target,controller.signal).then(path=>{
      if(controller.signal.aborted)return;
      keepPath(path);
      if(!navigation.open(()=>showPlace(opening)))setOpening({...opening,error:'Session ended. Sign in again.'});
    }).catch(problem=>{if(!controller.signal.aborted)setOpening({...opening,error:errorText(problem)});});
    return()=>controller.abort();
  },[opening,settingsPanel,detailOpen,intakeVisible]);
  function openLocation(id:string){navigation.open(()=>showLocation(id));}
  function showLocation(id:string){
    const path=paths.current.get(id);
    if(path){browseLocations(path);return;}
    setMoveNotice('');setSetupNotice('');setLocationEditor(null);
    setOpening({route:{screen:'location',id},extra:{}});
    window.scrollTo({top:0});
  }

  // Home's own ways into the lists. Each starts from every item, without what an earlier list was narrowed to.
  function openAllItems(words:string,order:Sort){navigation.open(()=>{
    if(busy)return;
    showCollection('','');
    setDraftQuery(words);setQuery(words);setSort(order);setStorage({id:'',label:''});setBrowseView(null);setPage(0);setGroupPlace(ALL_GROUPS);setFiltersOpen(false);
  });}
  function openCheck(id:string){navigation.open(()=>{
    if(busy)return;
    const path=paths.current.get(id);
    if(path){showLocations(path,false);setAuditLocationId(id);return;}
    setMoveNotice('');setSetupNotice('');setPhoneHome(false);
    setOpening({route:{screen:'check',id},extra:{}});
    window.scrollTo({top:0});
  });}
  function openChecks(){navigation.open(()=>{
    showLocations([],false);
    requestAnimationFrame(()=>{
      const list=document.querySelector<HTMLDetailsElement>('.location-attention');
      if(list){list.open=true;list.querySelector('summary')?.focus();}
    });
  });}

  const grouped=!selecting && !locationBrowse && !importBatchId && !customCollectionId && (browseView??(phone?'copies':'groups'))==='groups' && (!typeFilter || !!types?.[typeFilter]?.grouping);
  const activeSort=sort==='artist'&&typeFilter!=='record'?'':sort;
  const titleSort=typeFilter==='comic'?'Series and issue':'Title A–Z';
  const sortLabel=activeSort==='title'?titleSort:activeSort==='artist'?'Artist A–Z':activeSort==='recent'?'Recently added':'';
  const copySort=activeSort?`&sort=${activeSort}`:'';
  const effectiveStorage=locationBrowse?(currentLocation?.id||(locationBrowse.unassigned?'unassigned':'')):storageFilter;
  const filters=`&q=${encodeURIComponent(query)}${importBatchId?`&import_batch_id=${importBatchId}`:''}${customCollectionId?`&custom_collection_id=${encodeURIComponent(customCollectionId)}`:typeFilter?`&collection_type=${typeFilter}${typeFilter==='other'?'&exclude_custom=true':''}`:''}${effectiveStorage==='unassigned'?'&unassigned=true':effectiveStorage?`&storage_location_id=${effectiveStorage}`:''}`;
  const listExtra:Extra=opening?opening.extra:{search:query||undefined,storageLabel:storageFilter&&storageLabel||undefined};
  // The list behind any item, form or panel. On a wide window the plain list of all items is the opening screen.
  function listRoute():Route|null{
    if(badAddress)return null;
    if(opening)return opening.route;
    const list={sort:activeSort,covers:view==='bricks',page,searching:!!query},mode=browseView||undefined;
    const plain=!locationBrowse&&!selecting&&!browseCollection&&!importBatchId&&!storageFilter&&!query&&!activeSort&&!browseView&&!page&&!groupPlace.groupPage&&view==='list';
    if(phone?phoneHome:plain)return {screen:'home'};
    if(selecting)return {screen:'move',id:moveTo?.at(-1)?.id,inside:!!locationBrowse,storage:effectiveStorage,collection:browseCollection,batch:importBatchId,mode,...list};
    if(locationBrowse)return currentLocation?{screen:auditLocationId===currentLocation.id?'check':'location',id:currentLocation.id,places:directoryPage,...list}
      :locationBrowse.unassigned?{screen:'unassigned',...list}:{screen:'locations',places:directoryPage};
    return {screen:'items',collection:browseCollection,batch:importBatchId,storage:storageFilter,mode,...list,...(grouped?{groupPage:groupPlace.groupPage,group:groupPlace.code,groupItems:groupPlace.page}:{})};
  }
  function shownRoute():Route|null{
    if(settingsPanel==='collection')return firstRun?null:{screen:'manage',part:manageView.panel==='list'?'':manageView.panel==='new'?'new':manageView.selected};
    if(settingsPanel)return {screen:settingsPanel};
    if(detailOpen&&selected)return {screen:'item',id:selected};
    if(intakeVisible)return {screen:'add',collection:intakeStart.scope,id:intakeStart.place?.id};
    return listRoute();
  }
  const listShown=!settingsPanel&&!detailOpen&&!intakeVisible;
  // Shows a screen again from its address, for Back, Forward and on-screen Back controls.
  function showPlace({route,bad,extra}:Pick<Place,'route'|'bad'|'extra'>){
    const left={panel:settingsPanel,item:detailOpen&&selected,add:intakeVisible},panel=panelOf(route);
    setSetupNotice('');setMoveNotice('');checkSession();
    if(route.screen==='manage')setManageView(old=>manageOf(route.part,old.selected));
    // The width may have changed while a panel was open, so use whichever way in is on screen now.
    const opener=()=>left.panel?[document.getElementById(`${left.panel}-control`),menuButton.current,toolsPanel.current?.querySelector('summary')].find(control=>control?.checkVisibility()):undefined;
    // Setup is still open under Appearance on a first visit.
    const under=panel||(firstRun&&settingsPanel==='appearance'?'collection':null);
    if(under){
      setSettingsPanel(under);
      if(left.panel!==under)requestAnimationFrame(()=>opener()?.focus({preventScroll:true}));
      return;
    }
    const path=paths.current.get(placeId(route)||''),waits=!!placeId(route)&&!path;
    setSettingsPanel(null);
    setDetailOpen(route.screen==='item');
    setIntakeVisible(route.screen==='add'&&!waits);
    if(route.screen==='item'){
      setSelecting(false);
      if(route.id!==selected){setCopyStart(undefined);setSelected(route.id||null);}
    }else if(route.screen==='add'){
      const scope=route.collection||'';
      // A draft or an unclear save stays, wherever Add an item was opened from.
      const kept=intakeStart.sequence>0&&(itemDraft.current||!!unclearSave.current||intakeStart.scope===scope&&intakeStart.place?.id===route.id);
      if(kept)setIntakeVisible(true);
      else if(waits)setOpening({route,extra});
      else setIntakeStart(old=>({target:scope,scope,name:path?.at(-1)?.name||(scope?types?.[scope as CollectionTypeId]?.plural_label||'collection':'All items'),place:path?.at(-1),sequence:old.sequence+1}));
      if(!waits)setOpening(null);
    }else showList(route,bad,extra,path,waits);
    requestAnimationFrame(()=>{
      const home=document.getElementById('collection-home-title'),phoneTop=phone&&route.screen==='home';
      const target=opener()||(route.screen==='item'?document.getElementById('record-title'):route.screen==='add'?document.getElementById('add-find')
        :phoneTop?left.add?addTab.current:homeControl.current?.isConnected?homeControl.current:home
        :left.item&&document.getElementById(`copy-row-${left.item}`)||collectionHeading.current);
      target?.focus({preventScroll:true});
      if(phoneTop)homeControl.current=null;
    });
  }
  const wide=(r:Route):Route=>!phone&&r.screen==='home'?{...r,screen:'items'}:r;
  function sameList({route,extra}:Step,change=wide){
    const now=listRoute();
    return !!now&&routeHref(change(now))===routeHref(change(route))&&(extra.search||'')===(listExtra.search||'');
  }
  // True when a step opens another list over this one, or the phone's list of collections. Either drops the forms on it.
  // An item, a form or a panel only covers the list and keeps them.
  const listReplaced=(next:Step)=>!panelOf(next.route)&&next.route.screen!=='item'&&next.route.screen!=='add'&&!sameList(next);
  const selectionReplaced=(next:Step)=>next.route.screen==='item'||listReplaced(next);
  function showList(route:Route,bad:true|undefined,extra:Extra,path:Location[]|undefined,waits:boolean){
    const plainLocation=(r:Route):Route=>r.screen==='check'?{...r,screen:'location'}:r;
    if(bad){setOpening(null);setBadAddress(true);return;}
    if(!opening?.error){
      // Only something on top of this list was closed, so keep its rows, selection and forms.
      if(sameList({route,extra})&&!(opening&&path))return;
      if(!opening&&sameList({route,extra},plainLocation)){setAuditLocationId(route.screen==='check'?route.id||'':'');return;}
    }
    setBadAddress(false);
    if(waits){setPhoneHome(false);setOpening({route,extra});return;}
    setOpening(null);
    setPhoneHome(route.screen==='home');
    setSelecting(route.screen==='move');
    // The phone's Home keeps the last list as it was behind it, but not a contents check: that is a full-screen task.
    if(phone&&route.screen==='home'){setAuditLocationId('');return;}
    const locations=route.screen==='locations'||route.screen==='location'||route.screen==='check'||!!route.inside;
    const unassigned=route.screen==='unassigned'||!!route.inside&&route.storage==='unassigned';
    setMoveTo(route.screen==='move'&&route.id&&path?path:null);
    setLocationBrowse(unassigned?{path:[],unassigned:true}:locations?{path:path||[]}:null);
    setLocationEditor(null);setAuditLocationId(route.screen==='check'?route.id||'':'');setDirectoryPage(route.places||0);
    setBrowseCollection(route.collection||'');setImportBatchId(route.batch||'');setShowImportStorage(false);
    setStorage(route.storage&&!route.inside?{id:route.storage,label:extra.storageLabel||''}:{id:'',label:''});
    setDraftQuery(extra.search||'');setQuery(extra.search||'');
    if(route.searching&&!extra.search)setMoveNotice(wordsGone);
    setSort(route.sort||'');setView(route.covers?'bricks':'list');setBrowseView(route.mode||null);setPage(route.page||0);
    setGroupPlace({groupPage:route.groupPage||0,code:route.group||'',page:route.groupItems||0});
    setLoading(true);changed();
  }
  // The same draft as it was left, not a new start of the form.
  function showKeptDraft(){
    if(unclearSave.current!=='saving'&&unclearSave.current!=='unclear')return;
    setSettingsPanel(null);setDetailOpen(false);setIntakeVisible(true);
    requestAnimationFrame(()=>document.getElementById('add-find')?.focus());
  }
  const handlers=useRef({showPlace,showKeptDraft});
  useLayoutEffect(()=>{handlers.current={showPlace,showKeptDraft};});
  useLayoutEffect(()=>{
    const {route,extra}=navigation.start(window,{
      show:place=>handlers.current.showPlace(place),
      // Unsaved work can keep a screen open after its session ends.
      ended:()=>{if(sessionOver())checkSession(true);return sessionOver();},
      rescue:()=>handlers.current.showKeptDraft(),
      leaving:loginLoading,
    });
    if(extra.search||extra.storageLabel){
      if(placeId(route))setOpening({route,extra});
      if(extra.search){setDraftQuery(extra.search);setQuery(extra.search);}
      if(extra.storageLabel&&route.storage)setStorage({id:route.storage,label:extra.storageLabel});
    }
    if(route.searching&&!extra.search)setMoveNotice(wordsGone);
    return ()=>navigation.stop();
  },[]);
  const [signOutFailed,setSignOutFailed]=useState(false);
  const accountActions=useRef<HTMLDivElement>(null),browseOptions=useRef<HTMLDivElement>(null);
  useBackLayer('menu',accountActions,menuOpen,()=>{setMenuOpen(false);menuButton.current?.focus({preventScroll:true});});
  useBackLayer('filters',browseOptions,phone&&filtersOpen,()=>{setFiltersOpen(false);phoneFilters.current?.focus({preventScroll:true});});
  useEffect(()=>{
    const seen=()=>{if(document.visibilityState==='visible')checkSession();};
    document.addEventListener('visibilitychange',seen);
    return()=>document.removeEventListener('visibilitychange',seen);
  },[]);
  useLayoutEffect(()=>{const route=shownRoute();navigation.set(route&&{route,extra:listShown?listExtra:{}},!phone);});
  // An address holds a storage location's ID only, so read its name once.
  useEffect(()=>{
    if(!storageFilter||storageLabel)return;
    if(storageFilter==='unassigned'){setStorage({id:storageFilter,label:'Not assigned'});return;}
    const controller=new AbortController();
    readLocationPath(storageFilter,controller.signal).then(path=>{if(!controller.signal.aborted)setStorage({id:storageFilter,label:path.map(place=>place.name).join(' / ')});})
      .catch(problem=>{
        if(controller.signal.aborted)return;
        if(!(problem instanceof ApiError)||problem.status!==404){setStorage({id:storageFilter,label:'Chosen location'});return;}
        setStorage({id:'',label:''});setMoveNotice('That storage location could not be found, so the storage filter was cleared.');
      });
    return()=>controller.abort();
  },[storageFilter,storageLabel]);
  // Closing a group goes back to the list it was opened from.
  function goGroup(next:GroupPlace){
    if(!groupPlace.code||next.code){navigation.open(()=>setGroupPlace(next));return;}
    const list=routeKey({...listRoute()!,group:undefined},!phone);
    navigation.up(route=>routeKey(route,!phone)===list,()=>setGroupPlace(next),()=>setGroupPlace(next));
  }
  // A filter changes the list it is on, so a group or selection that it closes does not stay behind as an earlier screen.
  function refilter(){setPage(0);if(groupPlace.code||selecting)navigation.replaceNext();setGroupPlace(ALL_GROUPS);}
  function clearSearch(){
    const show=()=>{setDraftQuery('');setQuery('');refilter();setSort(sort);setView(view);setBrowseView(browseView);setStorage({id:storageFilter,label:storageLabel});searchInput.current?.focus({preventScroll:true});};
    if(!query||selecting){navigation.open(show);return;}
    const list=routeKey({...listRoute()!,searching:false,group:undefined},!phone);
    navigation.up(route=>routeKey(route,!phone)===list,show,show);
  }
  const blocked=!!opening||badAddress;
  // Only the phone landing skips the read, so a width change elsewhere keeps a selection.
  const phoneLanding=phone&&phoneHome;
  useEffect(() => {
    if(blocked||grouped||locationIndex||phoneLanding){setLoading(false);return;}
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
  }, [filters, copySort, page, refresh, grouped, locationIndex, phoneLanding, blocked]);

  function reloadInventory(){changed();}
  function search(event: FormEvent) {
    event.preventDefault();
    const words=draftQuery.trim();
    if(!words&&query){navigation.open(()=>{clearSearch();changed();});return;}
    navigation.open(()=>{setMoveNotice('');setQuery(words); setPage(0); setGroupPlace(ALL_GROUPS); changed();});
  }
  const locationCounts=useLocationCopyCounts(currentLocation?`location_id=${currentLocation.id}`:null,refresh);
  const itemNoun=locationBrowse?['item','items']:['copy','copies'];
  const showingPhoneHome=phoneHome&&!intakeVisible&&!detailOpen&&!importing;
  const skipTarget=settingsPanel==='appearance'?'appearance-editor':settingsPanel==='collection'?'collection-management':importing?'import-title'
    :intakeVisible?'add-find':detailOpen?'record-title':phone&&showingPhoneHome?'collection-home-title':'collection-title';
  const filterCount=Number(!locationBrowse&&!!storageFilter)+Number(!grouped&&!!activeSort);
  const viewControls=<div className="view-controls" role="group" aria-label="Collection view"><button type="button" className="quiet" aria-pressed={view==='list'} onClick={()=>setView('list')}>List</button><button type="button" className="quiet" aria-pressed={view==='bricks'} onClick={()=>setView('bricks')}>Covers</button></div>;
  const auditing=!!currentLocation&&auditLocationId===currentLocation.id;
  // A phone's Home opens a contents check and the items without a place directly, so Back from either returns to it.
  const fromHome=(route:Route)=>phone&&route.screen==='home';
  function toggleCheck(){
    if(!currentLocation)return;
    if(!auditing){navigation.open(()=>setAuditLocationId(currentLocation.id));return;}
    navigation.up(route=>route.screen==='location'&&route.id===currentLocation.id||fromHome(route),()=>setAuditLocationId(''));
  }
  // The one Back control on a screen. It is null where there is nothing on screen to go back from.
  function backControl():Back{
    if(settingsPanel==='collection')return {disabled:busy,run:()=>{if(manageView.panel==='list'||firstRun)closeSettings();else backToManageList();}};
    if(settingsPanel)return {disabled:false,run:()=>closeSettings()};
    if(detailOpen)return {disabled:busy,run:closeEdit||backToCollection};
    if(intakeVisible)return {disabled:busy,run:closeIntake};
    if(blocked)return null;
    if(selecting)return {disabled:busy,run:()=>(cancelMove.current||finishMoveSelection)()};
    if(auditing)return {disabled:busy,run:toggleCheck};
    if(locationBrowse&&!locationIndex)return {disabled:busy,run:()=>{
      const path=locationBrowse.path.slice(0,-1),id=path.at(-1)?.id;
      navigation.up(route=>id?route.screen==='location'&&route.id===id:route.screen==='locations'||!!locationBrowse.unassigned&&fromHome(route),()=>browseLocations(path));
    }};
    return phone&&!phoneHome?{disabled:busy,run:showCollections}:null;
  }
  function backToManageList(){navigation.up(route=>route.screen==='manage'&&!route.part,()=>setManageView(old=>({...old,panel:'list'})));}
  const atHome=badAddress&&listShown||showingPhoneHome&&!settingsPanel;
  const title=settingsPanel?{appearance:'Appearance',collection:'Manage collections',import:'Import'}[settingsPanel]
    :detailOpen?closeEdit?'Edit item':'Item':intakeVisible?'Add an item':selecting?'Move items':auditing?'Contents check'
    :locationBrowse||opening?'Places':'Items';
  function here():Here{
    if(settingsPanel)return firstRun?null:{tab:'more',exact:true};
    if(intakeVisible&&!detailOpen)return {tab:'add',exact:true};
    if(badAddress)return null;
    const places=!!locationBrowse||opening?.route.screen==='location'||opening?.route.screen==='check';
    // On a wide window Home and all items are one list, so the one that was chosen is marked.
    const tab=places?'places':phoneHome&&listRoute()?.screen==='home'?'home':'items';
    return detailOpen?{tab:tab==='home'?'items':tab,exact:false}:{tab,exact:!selecting&&!auditing};
  }
  function focusTop(id:string){requestAnimationFrame(()=>{(document.getElementById(id)||collectionHeading.current)?.focus({preventScroll:true});window.scrollTo({top:0});});}
  // Back to an Add an item save that is running or unclear. It never starts another item.
  function returnToItem(){
    const saveState=unclearSave.current;
    navigation.open(()=>{
      if(settingsPanel&&intakeVisible)navigation.up(route=>route.screen==='add',()=>setSettingsPanel(null));else setSettingsPanel(null);
      if(saveState==='unclear')startIntake();
      else if(saveState==='placing')requestAnimationFrame(()=>document.getElementById('add-find')?.focus());
      else requestAnimationFrame(()=>{document.getElementById('add-find')?.focus({preventScroll:true});document.querySelector('.item-intake button[type="submit"].primary')?.scrollIntoView({block:'nearest'});});
    },true);
  }
  function goTo(tab:Tab){
    setMenuOpen(false);
    if(tab==='add'&&unclearSave.current)navigation.go({route:{screen:'add',collection:intakeStart.scope},extra:{}},returnToItem,true);
    else if(tab==='add'){
      const scope=intakeVisible?intakeStart.scope:phoneHome?'':browseCollection;
      navigation.go({route:{screen:'add',collection:scope},extra:{}},()=>startIntakeHere(scope));
    }else if(tab==='home')navigation.go({route:{screen:'home'},extra:{}},()=>navigation.open(()=>{
      showPlace({route:{screen:'home'},extra:{}});setSettingsPanel(null);setPhoneHome(true);focusTop('collection-home-title');
    }));
    // Pressing Places again on the list of places only returns to its top, so an open form there is kept.
    else if(tab==='places'&&locationIndex&&listShown&&!showingPhoneHome&&!opening)focusTop('collection-title');
    else if(tab==='places')navigation.go({route:{screen:'locations'},extra:{}},()=>browseLocations());
    else navigation.go({route:{screen:'items'},extra:{}},()=>{chooseCollection('');focusTop('collection-title');});
  }
  function startIntakeHere(scope:string){navigation.open(()=>{showIntake(scope);setSettingsPanel(null);window.scrollTo({top:0});});}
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
          event.preventDefault();event.stopPropagation();
          returnToItem();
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
      <a className="skip-link" href={'#'+skipTarget} onClick={event=>{
        // Move focus here. Following the link would add a history entry for the same screen.
        event.preventDefault();
        const target=document.getElementById(skipTarget),heading=target?.querySelector<HTMLElement>(':is(h1,h2)[tabindex]')||target;
        heading?.focus();heading?.scrollIntoView({block:'start'});
      }}>Skip to main content</a>
      <AppFrame home={atHome} title={title} back={backControl()} here={here()} busy={busy} itemHeld={itemHeld} go={goTo} addButton={addTab} screenMenu={setScreenMenu}
        task={listShown?selecting||auditing:intakeVisible&&!settingsPanel&&!detailOpen} moreButton={menuButton} moreOpen={menuOpen} setMoreOpen={setMenuOpen}>
        <div id="account-actions" ref={accountActions} className="account-actions" data-open={menuOpen}>
          <button id="appearance-control" className="quiet" type="button" aria-expanded={settingsPanel === 'appearance'} aria-controls="appearance-editor" onClick={() => toggleSettings('appearance')}>{settingsPanel === 'appearance' ? 'Close appearance' : 'Appearance'}</button>
          <button id="collection-control" className="quiet" type="button" disabled={busy} aria-expanded={settingsPanel === 'collection'} aria-controls="collection-management" onClick={() => toggleSettings('collection')}>Manage collections</button>
          <button type="button" className="quiet" onClick={()=>{
            if(importing){toggleSettings('import');return;}
            setMenuOpen(false);
            navigation.go({route:{screen:'import'},extra:{}},()=>{
              if(settingsPanel)closeSettings();
              if(toolsPanel.current)toolsPanel.current.open=true;
              requestAnimationFrame(()=>toolsPanel.current?.querySelector('summary')?.focus());
            });
          }}>{importing?'Close imports':'Collection tools and imports'}</button>
          <SignOut failed={()=>{
            // Pressed in More, so closing the message returns there.
            if(document.activeElement===document.body&&accountActions.current?.checkVisibility())menuButton.current?.focus({preventScroll:true});
            setMenuOpen(false);setSignOutFailed(true);
          }} />
        </div>
      </AppFrame>
      {signOutFailed&&<SignOutFailed close={()=>setSignOutFailed(false)} />}
      <main className="collection-main">
        <Appearance applied={setAppearanceStyles} open={settingsPanel === 'appearance'} />
        <CollectionManager view={manageView} setView={setManageView} toList={backToManageList} firstRun={firstRun} listed={listedTypes} open={settingsPanel==='collection'} close={closeSettings} guard={managementGuard} types={types} settings={settings} runSave={runSave} busy={busy} saved={setSettings} changed={()=>{panelChanged();setCollectionVersion(v=>v+1);}} browse={value=>navigation.open(()=>{chooseCollection(value);setSettingsPanel(null);requestAnimationFrame(()=>collectionHeading.current?.focus());})} browseLocations={()=>navigation.open(()=>{browseLocations();setSettingsPanel(null);})}/>
        {settingsError && <p className="error" role="alert">{settingsError} Collection preferences are unavailable. <button disabled={busy} onClick={()=>setSettingsVersion(value=>value+1)}>Reload settings</button> <button disabled={busy} onClick={()=>navigation.open(()=>{if(!detailGuard.current()||!intakeGuard.current())return;setSettingsPanel(null);setTypes(old=>old||({other:{schema_version:1,id:'other',label:'Other finds',plural_label:'Other finds',title:{key:'title',label:'Title',max_length:500,placeholder:'',suggested:true},fields:[{key:'notes',label:'Notes',max_length:10000,placeholder:'',suggested:true}],entry_order:['title','notes'],grouping:null}} as CollectionTypes));setSettings({status:'skipped',default_type:'other',records_enabled:false,record_fields:[],revision:0});setBrowseCollection('other');setLocationBrowse(null);setImportBatchId('');setShowImportStorage(false);setIntakeStart(old=>({target:'other',scope:'other',name:'Other finds',sequence:old.sequence+1}));setIntakeVisible(true);setDetailOpen(false);})}>Use generic entry</button></p>}
        {!settings && !settingsError && <p role="status" className="settings-loading">Loading collection settings…</p>}
        <details className="collection-tools" ref={toolsPanel} hidden={!!settingsPanel}><summary>Collection tools and imports</summary><button id="import-control" className="quiet" type="button" onClick={()=>openPanel('import')}>Import CSV</button></details>
        {setupNotice&&!settingsPanel&&<p role="status">{setupNotice}</p>}
        {opening&&!opening.error&&listShown&&<p role="status">Opening storage location…</p>}
        {opening?.error&&listShown&&<p role="alert" className="error">Could not open this location. {opening.error} <a href={routeHref(opening.route)}>Try again</a> <a href="/">Open RelicRat</a></p>}
        {badAddress&&listShown&&<p role="alert" className="error">This address does not match a screen in RelicRat. Check it, or start from your collection. <a href="/">Open RelicRat</a></p>}
        <div hidden={!importing&&(!!settingsPanel||blocked&&listShown)} data-phone-home={showingPhoneHome} className={`workspace${detailOpen ? ' detail-open' : ''}${selected ? ' has-selection' : ''}`}>
          <aside className="collection-sidebar" hidden={blocked}>{!phone&&<CollectionFilter browseLocations={()=>browseLocations()} value={locationBrowse?'locations':browseCollection} change={chooseCollection} types={types} listed={listedTypes} busy={busy} refresh={collectionVersion} />}
          </aside>
          <PhoneHome headingId={phone?'collection-home-title':undefined} active={phone&&showingPhoneHome&&listShown&&!blocked} busy={busy} refresh={refresh} pressed={homeControl} openCopy={openCopy} openCollection={chooseCollection}
            search={words=>openAllItems(words,'')} seeAll={()=>openAllItems('','recent')} openUnplaced={()=>browseLocations([],true)} openCheck={openCheck} openChecks={openChecks} add={()=>startIntakeHere('')}/>
          <CsvImport open={importing} runSave={runSave} locked={busy} changed={panelChanged} openCopy={openCopy} browse={(type,batchId)=>navigation.open(()=>{
            if(toolsPanel.current)toolsPanel.current.open=false;
            setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setPage(0);setGroupPlace(ALL_GROUPS);chooseCollection(type,batchId);
            requestAnimationFrame(()=>collectionHeading.current?.focus());
          })}/>
          <ItemIntake start={intakeStart} visible={intakeVisible&&(!settingsPanel||settingsPanel==='collection')} covered={!!settingsPanel} guard={intakeGuard} unclearSave={unclearSave} heldChanged={setItemHeld} itemDraft={itemDraft} close={closeIntake} check={target=>navigation.open(()=>{chooseCollection(target);setDraftQuery('');setQuery('');setStorage({id:'',label:''});setSort('');setBrowseView('copies');setPage(0);setGroupPlace(ALL_GROUPS);changed();requestAnimationFrame(()=>{collectionHeading.current?.focus({preventScroll:true});window.scrollTo({top:0});});})} openCopy={openCopy} types={types} settings={settings} busy={busy} runSave={runSave} saved={savedCopy} changed={changed}/>
          <section className="collection" hidden={intakeVisible||importing} aria-labelledby="collection-title">
            <div className="section-heading collection-heading"><h1 id="collection-title" tabIndex={-1} ref={collectionHeading}>{browseTitle}</h1>{!phone&&!locationIndex&&(!grouped||!!typeFilter)&&viewControls}</div>
            {locationBrowse&&<>
              {currentLocation&&<>
                <LocationTotal path={locationBrowse.path} read={locationCounts} busy={busy}/>
                <LocationActions key={`actions:${currentLocation.id}`} location={currentLocation} busy={busy} checking={auditing} editing={!!locationEditor} menu={phone?screenMenu:null}
                  check={toggleCheck}
                  edit={()=>setLocationEditor('edit')} nest={()=>setLocationEditor('create')} moveHere={()=>moveCopiesHere(locationBrowse.path)}/>
              </>}
              {locationIndex&&<button type="button" id="add-location" className="location-create" disabled={busy} onClick={()=>setLocationEditor('create')}>Add location</button>}
              {currentLocation&&auditLocationId===currentLocation.id&&<LocationAudit key={`audit:${auditLocationId}`} box={currentLocation} busy={busy} runSave={runSave} changed={changed} replaced={listReplaced}/>}
              {locationEditor&&<LocationEditor key={locationEditor} path={locationEditor==='edit'?locationBrowse.path.slice(0,-1):locationBrowse.path}
                location={locationEditor==='edit'?currentLocation:undefined} busy={busy} runSave={runSave}
                replaced={listReplaced} onSaved={path=>{paths.current.clear();if(!browseLocations(path))setLocationEditor(null);}} onCancel={()=>{setLocationEditor(null);document.getElementById(currentLocation?'location-more':'add-location')?.focus();}}/>}
              {locationIndex&&<details className="location-attention" onClick={event=>{
                // Open the location in this page, so an unfinished item elsewhere is kept.
                const link=(event.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="/?location="]');
                if(!link||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
                event.preventDefault();openLocation(link.search.slice('?location='.length));
              }}><summary>Copies that need a look</summary><OpenAuditLocations/></details>}
              {locationIndex&&<UnassignedLocationButton busy={busy} refresh={refresh} open={()=>browseLocations([],true)}/>}
              {!locationBrowse.unassigned&&<LocationDirectory page={directoryPage} onPage={setDirectoryPage} key={currentLocation?.id||'root'} parentId={currentLocation?.id} open={place=>browseLocations([...locationBrowse.path,place])} busy={busy} refresh={refresh}/>}
              {locationBrowse.unassigned&&<p className="hint">Items without a location. Open one to choose where it goes.</p>}
            </>}
            {collectionGone&&<p role="alert" className="error">This collection could not be found. It may have been removed. <a href="/">Open RelicRat</a></p>}
            {!locationIndex&&!collectionGone&&<>
            {currentLocation?<div className="location-add">
              <button type="button" disabled={busy} onClick={()=>startIntake()}>Add an item to {currentLocation.name}</button>
              <p className="hint">A new item is saved first and placed here second.</p>
            </div>:<div className="collection-actions"><button className={selecting?undefined:'primary'} type="button" disabled={busy} aria-expanded={intakeVisible} onClick={()=>startIntake()}>Add an item</button></div>}
            {importBatchId&&<div className="browse-active" aria-label="Import scope">
              <span>Showing copies from this import</span>
              <button className="text-button" type="button" disabled={busy} onClick={()=>navigation.open(()=>{chooseCollection(browseCollection);requestAnimationFrame(()=>collectionHeading.current?.focus());})}>View full collection</button>
              {typeFilter==='comic'&&<button className="text-button" type="button" disabled={busy} aria-expanded={showImportStorage} onClick={()=>setShowImportStorage(open=>!open)}>{showImportStorage?'Close storage mapping':'Map imported storage boxes'}</button>}
            </div>}
            {importBatchId&&showImportStorage&&<ImportStorage replaced={listReplaced} key={importBatchId} batchId={importBatchId} locked={busy} runSave={runSave} changed={changed}/>}
            <div className={`inventory-results ${grouped&&!typeFilter?'list':view}`}>
            <div className="browse-toolbar">
            <form className="search" onSubmit={search} aria-label="Search inventory">
              <div className="search-label"><label htmlFor="query">Find a copy</label>{phone&&<label htmlFor="query" className="phone-search-hint"> by title, artist, studio or barcode</label>}</div>
              <div className="search-controls"><input id="query" ref={searchInput} type="search" maxLength={200} value={draftQuery} onChange={e => setDraftQuery(e.target.value)} placeholder="Title, artist, studio or barcode" disabled={busy} /><button type="submit" disabled={busy}>Search</button></div>
            </form>
            {phone&&(!grouped||!!typeFilter)&&viewControls}
            <button type="button" className="phone-filters quiet" ref={phoneFilters} aria-expanded={filtersOpen} aria-controls="browse-options" onClick={()=>setFiltersOpen(open=>!open)}>Filters{filterCount?` (${filterCount})`:''}</button>
            <div id="browse-options" ref={browseOptions} className="browse-options" data-expanded={filtersOpen}>
              {!locationBrowse&&<div className="storage-filter"><StorageFilter value={storageFilter} change={(id,label)=>navigation.open(()=>{setStorage({id,label});refilter();})} busy={busy} refresh={refresh} /></div>}
              <div className="browse-mode"><label htmlFor="collection-browse-view">Browse view</label><select id="collection-browse-view" value={grouped?'groups':'copies'} disabled={busy} onChange={event=>{const mode=event.target.value as 'groups'|'copies';navigation.open(()=>{refilter();setSelecting(false);setBrowseView(mode);});}}><option value="groups" disabled={!!locationBrowse||!!importBatchId||!!customCollectionId||!!typeFilter&&!types?.[typeFilter]?.grouping}>Grouped collection</option><option value="copies">Individual copies</option></select></div>
              {!grouped&&<div className="browse-sort">
                <label htmlFor="copy-sort">Sort copies</label>
                <select id="copy-sort" value={activeSort} disabled={busy} onChange={event=>{
                  const order=event.target.value as Sort;
                  if(order!==activeSort)navigation.open(()=>{setLoading(true);setSort(order);setBrowseView('copies');setPage(0);});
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
              {query&&<div><span>Search: <strong>{query}</strong></span><button className="text-button" type="button" disabled={busy} onClick={clearSearch}>Clear search</button></div>}
              {!locationBrowse&&storageFilter&&<div><span>Storage: <strong>{storageLabel||'Loading…'}</strong></span><button className="text-button" type="button" disabled={busy} onClick={()=>navigation.open(()=>{setStorage({id:'',label:''});refilter();
                (phone&&!filtersOpen?phoneFilters.current:document.getElementById('collection-storage-filter'))?.focus({preventScroll:true});
              })}>Clear storage filter</button></div>}
              {!grouped&&activeSort&&<span>Sort: <strong>{sortLabel}</strong></span>}
            </div>}
            {moveNotice&&<p role="status">{moveNotice}</p>}
            {!selecting&&<button ref={moveSelectButton} type="button" className="quiet" disabled={busy||!!listError} onClick={()=>navigation.open(()=>{if(!detailGuard.current())return;setSelected(null);if(!phone)setPhoneHome(false);setMoveTo(null);setSelecting(true);setMoveNotice('');setBrowseView('copies');if(grouped)setPage(0);setGroupPlace(ALL_GROUPS);})}>Select copies to move</button>}
            {grouped?<GroupedCollection at={groupPlace} go={goGroup} closeGroup={()=>goGroup({...groupPlace,code:'',page:0})} key={filters} type={typeFilter as ''|'record'|'comic'|'movie'} noun={typeFilter?types?.[typeFilter]?.grouping?.plural_label||'Groups':'Collection types'} filters={filters} filtered={!!(query||effectiveStorage||typeFilter)} refresh={refresh} busy={busy||!types} selected={selected} open={openCopy} retry={reloadInventory} chooseType={(value,customId)=>chooseCollection(customId?'custom:'+customId:value)}/>:<>
            <div role="status" className="result-status">{loading ? `Loading ${itemNoun[1]}…` : listError ? 'Inventory unavailable' : `${items.length} ${items.length === 1 ? itemNoun[0] : itemNoun[1]}${currentLocation?' directly here':''}${page||more?' on this page':''}${typeFilter ? ` · ${types?.[typeFilter]?.plural_label || typeFilter}` : ''}`}</div>
            {listError ? <p className="error" role="alert">{listError} <button type="button" className="text-button" onClick={reloadInventory}>Try again</button></p>
              : loading ? <div className="loading-lines" aria-hidden="true"><span /><span /><span /></div>
              : items.length === 0 && currentLocation && !page ? <LocationEmpty location={currentLocation} read={locationCounts} query={query}/>
              : items.length === 0 ? <div className="empty"><h3>{page ? 'No more copies on this page' : locationBrowse && !query ? 'No unassigned items' : query || effectiveStorage || typeFilter || customCollectionId ? 'No matching copies' : 'No items yet'}</h3><p>{page ? 'Go back to the previous page.' : query ? 'Clear the search to see more copies.' : locationBrowse ? 'Items without a location appear here.' : storageFilter ? 'Clear the storage filter to see more copies.' : typeFilter || customCollectionId ? importBatchId ? 'There are no active copies from this import.' : 'There are no saved copies in this collection yet.' : 'Add an item to start your collection.'}</p></div>
              : selecting?<BulkMoveCopies cancel={cancelMove} replaced={selectionReplaced} startAt={moveTo||undefined} active={!settingsPanel&&!intakeVisible&&!detailOpen&&!phoneLanding} key={`${filters}:${copySort}:${page}:${refresh}`} items={items} types={types} busy={busy} runSave={runSave} selected={selected} open={openCopy} reload={reloadMoveSelection} close={()=>finishMoveSelection()} done={finishMoveSelection}/>
              : <CollectionRows paged={page>0||more} groupByType={!activeSort&&(!phone||!typeFilter&&!customCollectionId)} types={types} items={items} busy={busy} selected={selected} open={openCopy}/>}

            <nav className="pagination" data-single-page={page===0&&!more} aria-label="Inventory pages"><button disabled={busy || loading || page === 0} onClick={() => navigation.open(() => {setLoading(true);setPage(value => value - 1);})}>Previous</button><span>Page {page + 1}</span><button disabled={busy || loading || !!listError || !more} onClick={() => navigation.open(() => {setLoading(true);setPage(value => value + 1);})}>Next</button></nav>
            </>}
            {customCollectionId&&<div className="browse-checklist"><ChecklistProgress key={customCollectionId} collectionId={customCollectionId} refresh={refresh} locked={busy} addFigure={entryId=>beginFigure(entryId)} /><p className="hint">Checklist progress covers the whole collection. Search and storage filters affect the saved copies.</p></div>}
            </div>
            </>}
          </section>
          <aside className="copy-inspector" hidden={!detailOpen||importing} aria-label="Selected copy">
            {selected ? <CopyDetail key={selected} editor={setCloseEdit} startAt={copyStart} active={detailOpen&&!settingsPanel} guard={detailGuard} saveHeld={copySaveHeld} copyId={selected} runSave={runSave} busy={busy} blocked={false} changed={changed} types={types} movieFields={settings?.movie_fields || ['media_format','studio','edition','notes']} comicFields={settings?.comic_fields || []} recordFields={settings?.record_fields || []} />
              : <div className="record-placeholder"><h2>Open a copy to edit it</h2><p>Choose a saved copy to edit its title, edition, photos and storage.</p></div>}
          </aside>
        </div>
      </main>
    </div>
  );
}
