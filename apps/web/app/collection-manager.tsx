'use client';
import {useEffect,useLayoutEffect,useRef,useState,type Dispatch,type RefObject,type SetStateAction} from 'react';
import CollectionFilter from './collection-filter';
import CollectionSetup from './collection-setup';
import CollectionAuthoring from './collection-authoring';
import CustomDefinitionEditor from './custom-definition-editor';
import CollectionDefinitionExport from './collection-definition-export';
import type {SavedCollection} from './custom-collections';
import {api,errorText,type CollectionSettings,type CollectionTypes,type CollectionTypeId,type RunSave} from '../lib/inventory-client';
import type {Step} from '../lib/navigation';
import {navigation} from '../lib/use-navigation';
type Props={firstRun:boolean;listed:CollectionTypeId[]|'loading'|'all'|null;open:boolean;close:(message?:string)=>void;guard:RefObject<()=>boolean>;types:CollectionTypes|null;settings:CollectionSettings|null;runSave:RunSave;busy:boolean;saved:(v:CollectionSettings)=>void;changed:()=>void;browse:(value:string)=>void;browseLocations:()=>void;view:ManageView;setView:Dispatch<SetStateAction<ManageView>>;toList:()=>void};
type Choice={id:string;name:string};
// Which part of this panel is open, and whose settings it holds. The list keeps the last ones, with any draft.
export type ManageView={panel:'list'|'new'|'prefs'|'custom'|'defaults';selected:string};
export default function CollectionManager({firstRun,listed,open,close,guard,types,settings,runSave,busy,saved,changed,browse,browseLocations,view:{panel,selected},setView,toList}:Props){
 const setPanel=(panel:ManageView['panel'])=>setView(old=>({...old,panel})),setSelected=(selected:string)=>setView(old=>({...old,selected}));
 const [choices,setChoices]=useState<Choice[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false),[listBusy,setListBusy]=useState(false),[listError,setListError]=useState(''),[version,setVersion]=useState(0);
 const [collection,setCollection]=useState<SavedCollection|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[readVersion,setReadVersion]=useState(0),[loadedVersion,setLoadedVersion]=useState(0),[notice,setNotice]=useState('');
 const [navigationNotice,setNavigationNotice]=useState('');
 const [created,setCreated]=useState(''),[wizardVersion,setWizardVersion]=useState(0),[authorVersion,setAuthorVersion]=useState(0);
 const setupGuard=useRef<()=>boolean>(()=>true),wizardGuard=useRef<()=>boolean>(()=>true),definitionGuard=useRef<()=>boolean>(()=>true),authorGuard=useRef<()=>boolean>(()=>true),heading=useRef<HTMLHeadingElement>(null);
 useLayoutEffect(()=>{guard.current=()=>setupGuard.current()&&wizardGuard.current()&&definitionGuard.current()&&authorGuard.current();return()=>{guard.current=()=>true;};});
 // Opening another type's settings replaces the ones this panel holds.
 const replaced=({route}:Step)=>route.screen==='manage'&&!!route.part&&route.part!=='new'&&route.part!==selected;
 // First sign-in opens setup directly. Leaving it returns this panel to the list with any draft kept.
 useLayoutEffect(()=>{if(!firstRun)return;setSelected('defaults');setPanel('defaults');return()=>setPanel('list');},[firstRun]);
 useLayoutEffect(()=>{if(open)heading.current?.focus();},[open,panel,selected]);
 useEffect(()=>{if(!open)return;heading.current?.focus();const c=new AbortController();setListBusy(true);setListError('');setChoices([]);setMore(false);api<Choice[]>(`custom-collections?limit=51&offset=${page*50}`,{signal:c.signal}).then(v=>{if(!c.signal.aborted){setChoices(v.slice(0,50));setMore(v.length>50);}}).catch(e=>{if(!c.signal.aborted)setListError(errorText(e));}).finally(()=>{if(!c.signal.aborted)setListBusy(false);});return()=>c.abort();},[open,page,version]);
 useEffect(()=>{if(!selected.startsWith('custom:'))return;const c=new AbortController();setLoading(true);setError('');api<SavedCollection>(`custom-collections/${selected.slice(7)}`,{signal:c.signal}).then(v=>{if(!c.signal.aborted){setCollection(v);setLoadedVersion(n=>n+1);}}).catch(e=>{if(!c.signal.aborted)setError(errorText(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[selected,readVersion]);
 function manage(id:string){navigation.open(()=>showSettings(id));}
 function showSettings(id:string){if(busy)return;if(id!==selected&&(!setupGuard.current()||!wizardGuard.current()||!definitionGuard.current())){setNavigationNotice('Your current settings draft is retained. Reopen its entry preferences or field controls to continue or inspect the save.');return;}if(id!==selected)setWizardVersion(v=>v+1);setNavigationNotice('');setSelected(id);setPanel(id.startsWith('custom:')?'custom':'prefs');setNotice('');requestAnimationFrame(()=>heading.current?.focus());}
 function defaults(){navigation.open(showDefaults);}
 function showDefaults(){if(busy)return;if(selected!=='defaults'&&(!setupGuard.current()||!definitionGuard.current())){setNavigationNotice('Your current settings draft is retained. Reopen it before replacing these settings.');return;}setNavigationNotice('');setNotice('');setSelected('defaults');setPanel('defaults');}
 function leaveSetup(finished?:'configured'|'skipped'){
  const message=finished==='skipped'?'Setup skipped. You can choose what you collect anytime in Manage collections.':!finished?'':settingUp?'Your collection is set up. Only a title is needed to add an item.':'New-item defaults saved. Existing items are unchanged.';
  if(firstRun){close(message);return;}
  setNotice(message);toList();requestAnimationFrame(()=>heading.current?.focus());
 }
 const settingUp=settings?.status==='not_started';
 const custom=selected.startsWith('custom:')&&collection?.id===selected.slice(7)?collection:null;
 return <section id="collection-management" className="collection-management" hidden={!open} aria-label="Manage collections">
 <aside className="management-navigation"><CollectionFilter browseLocations={firstRun?browseLocations:undefined} value={selected==='defaults'?'':selected} change={browse} types={types} listed={listed} busy={busy} refresh={version}/></aside><div className="management-body"><div className="management-heading"><h1 ref={heading} tabIndex={-1}>{panel==='list'?'Manage collections':panel==='new'?'New collection':panel==='defaults'?settingUp?'Set up your collection':'New-item defaults':custom?.name||types?.[selected as CollectionTypeId]?.plural_label||'Collection settings'}</h1></div>
 {navigationNotice&&<p role="status">{navigationNotice}</p>}{panel==='list'&&notice&&<p role="status">{notice}</p>}
 {settings&&types?.record&&types?.comic&&types?.movie&&(settingUp||selected==='defaults')&&<div hidden={panel!=='defaults'&&panel!=='list'}><CollectionSetup key={`${settings.revision}-${wizardVersion}`} guard={wizardGuard} replaced={settingUp?undefined:replaced} preserveDraft offer={defaults} open={open&&panel==='defaults'} close={leaveSetup} types={types} settings={settings} runSave={runSave} locked={busy} saved={saved} reload={()=>{}}/></div>}
 <div hidden={panel!=='list'}><div className="management-intro"><p>Choose what you track and how you add it.</p><button className="primary" type="button" disabled={busy} onClick={()=>navigation.open(()=>{if(created){setCreated('');setAuthorVersion(v=>v+1);}setPanel('new');})}>Start new collection</button></div>
 <ul className="management-list">{types&&Object.values(types).map(type=><li key={type.id}><div><h2>{type.plural_label}</h2><p>{type.id==='game'?'Release details and physical copy contents.':type.id==='other'?'Basic fields, always available.':'Choose optional fields for new items.'}</p></div><div className="management-row-actions"><button disabled={busy||!settings} onClick={()=>browse(type.id)}>Browse collection</button>{type.id!=='game'&&<button disabled={busy||!settings} onClick={()=>manage(type.id)}>{type.id==='other'?'View fields':'Entry preferences'}</button>}</div></li>)}{choices.map(item=><li key={item.id}><div><h2>{item.name}</h2><p>Figure checklist · Configurable field controls</p></div><button disabled={busy} onClick={()=>manage('custom:'+item.id)}>Field controls</button></li>)}</ul>
 {listBusy&&<p role="status">Loading collection choices…</p>}{listError&&<p className="error" role="alert">Collection choices could not load. {listError} <button disabled={busy||listBusy} onClick={()=>setVersion(v=>v+1)}>Reload collections</button></p>}
 <nav className="management-pages" aria-label="Manage collection pages"><button disabled={busy||listBusy||page===0} onClick={()=>setPage(v=>v-1)}>Previous collections</button><span>Custom collection page {page+1}</span><button disabled={busy||listBusy||!more} onClick={()=>setPage(v=>v+1)}>More collections</button></nav>
 <button className="text-button" disabled={busy||!settings||!types?.record||!types?.comic||!types?.movie} onClick={defaults}>New-item defaults and supported types</button><p className="hint">Choose which tailored types to offer and the default when adding from All items. An explicitly selected collection still sets its own destination.</p></div>
 <div hidden={panel!=='new'}><CollectionAuthoring key={authorVersion} embedded guard={authorGuard} runSave={runSave} locked={busy} onCreated={id=>{setCreated(id);setVersion(v=>v+1);changed();}}/>{created&&<div className="management-actions"><button className="primary" disabled={busy} onClick={()=>browse('custom:'+created)}>Browse collection</button><button disabled={busy} onClick={toList}>View collections</button></div>}</div>
 {settings&&types?.record&&types?.comic&&types?.movie&&selected&&selected!=='defaults'&&!selected.startsWith('custom:')&&<div hidden={panel!=='prefs'}><CollectionSetup key={selected} guard={setupGuard} replaced={replaced} preserveDraft focusType={selected as CollectionTypeId} open={open&&panel==='prefs'} close={toList} types={types} settings={settings} runSave={runSave} locked={busy} saved={saved} reload={()=>{}}/></div>}
 <div hidden={panel!=='custom'}>{loading&&<p role="status">Loading collection definition…</p>}{error&&<p className="error" role="alert">{error} Your existing draft is unchanged.</p>}{notice&&<p role="status">{notice}</p>}{custom&&<><p>This checklist describes a collecting goal. Editing its fields does not create ownership or qualify checklist matches.</p><div className="management-actions"><button disabled={busy||loading} onClick={()=>browse(selected)}>Browse collection</button><button disabled={busy||loading} onClick={()=>{if(window.confirm('Reload saved field controls and discard this local field draft?'))setReadVersion(v=>v+1);}}>Reload field controls</button></div>
 <CustomDefinitionEditor embedded guard={definitionGuard} replaced={replaced} key={custom.id+'-'+custom.type_revision+'-'+loadedVersion} collection={custom} locked={busy||loading} runSave={runSave} saved={next=>{setCollection(next);setNotice('Field controls saved. Existing figures and checklist entries are unchanged.');changed();}}/>
 <details><summary>Saved definition and checklist</summary><CollectionDefinitionExport collectionId={custom.id} locked={busy||loading}/><p>{custom.proposal.collection.completion.eligibility}</p><ul>{custom.proposal.collection.checklist.map(entry=><li key={entry.id}>{entry.title}</li>)}</ul><p>These are goals, not owned copies. Review your actual owned items in the collection.</p></details></>}{!custom&&!loading&&<p>Choose a collection from the management list.</p>}</div>
 </div></section>;
}
