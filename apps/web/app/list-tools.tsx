'use client';
import {useEffect,useLayoutEffect,useRef,type FormEvent,type ReactNode,type RefObject} from 'react';
import {useBackLayer} from '../lib/use-navigation';
import type {CollectionCount} from '../lib/item-list';

const SearchIcon=()=><svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>;
const OptionsIcon=()=><svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/></svg>;

type Chips={counts:CollectionCount[];ready:boolean;total:number|null;error:string;retry:()=>void;value:string;name:string;choose:(value:string)=>void};

// What a phone shows above a list: one search field, the collections, and one control for everything else.
export default function ListTools({draft,setDraft,searched,search,clear,input,busy,empty,chips,changes,options,open,setOpen}:{
  draft:string;setDraft:(value:string)=>void;
  // True while the list shows search results.
  searched:boolean;
  search:(event:FormEvent)=>void;clear:()=>void;
  input:RefObject<HTMLInputElement|null>;busy:boolean;
  // Nothing here to search or sort. Other collections can still be chosen.
  empty:boolean;
  // A location's list has no collections to choose from.
  chips:Chips|null;
  // How many settings in the sheet are not the default.
  changes:number;
  options:RefObject<HTMLButtonElement|null>;open:boolean;setOpen:(open:boolean)=>void;
}){
  const row=useRef<HTMLDivElement>(null);
  const chosen=chips?.value,listed=chips?.counts.length;
  // The marked collection may start beyond the edge of the row. Only the row moves, never the page.
  useEffect(()=>{
    const strip=row.current,chip=strip?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!strip||!chip)return;
    const left=chip.offsetLeft-strip.offsetLeft,right=left+chip.offsetWidth;
    if(left<strip.scrollLeft)strip.scrollLeft=left-16;
    else if(right>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=right-strip.clientWidth+16;
  },[chosen,listed]);
  const button=<button type="button" className="list-options-button" ref={options} disabled={busy} aria-haspopup="dialog" aria-expanded={open} data-changed={!!changes} onClick={()=>setOpen(true)}>
    <OptionsIcon/><span>Options</span>{changes>0&&<span className="list-options-count"><span aria-hidden="true">{changes}</span><span className="heard-only">, {changes} changed</span></span>}
  </button>;
  // The chosen collection stays marked when nothing in it matches.
  const shown=chips?[...chips.counts,...chips.value&&!chips.counts.some(one=>one.value===chips.value)?[{value:chips.value,label:chips.name,count:chips.total===null?null:0}]:[]]:[];
  const chip=(value:string,label:string,count:number|null)=><button type="button" key={value} className="list-chip" data-collection={value} aria-pressed={value===chips!.value} disabled={busy} onClick={()=>{if(value!==chips!.value)chips!.choose(value);}}>{label}{count!==null&&<> <span>{count}</span></>}</button>;
  return <div className="list-tools" data-scope={chips?'items':'place'}>
    {!empty&&<div className="list-search-band">
      <form className="list-search" role="search" aria-label="Search items" onSubmit={search}>
        <label htmlFor="query"><SearchIcon/><span>Search</span></label>
        <input id="query" ref={input} type="search" enterKeyHint="search" autoComplete="off" maxLength={200} value={draft} onChange={event=>setDraft(event.target.value)} placeholder="Title, artist, barcode" disabled={busy}/>
        {(draft||searched)&&<button type="button" className="quiet" aria-label="Clear search" disabled={busy} onClick={clear}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button>}
      </form>
      {!chips&&button}
    </div>}
    {chips&&(!empty||chips.counts.length>0||!!chips.value)&&<div className="list-chip-bar">
      <div className="list-chips" ref={row} role="group" aria-label="Collections">
        {chip('','All',chips.ready?chips.total:null)}
        {shown.map(one=>chip(one.value,one.label,chips.ready?one.count:null))}
      </div>
      {!empty&&button}
    </div>}
    {chips?.error&&<p className="error" role="alert">Item counts could not be loaded. {chips.error} <button type="button" className="text-button" onClick={chips.retry}>Try again</button></p>}
  </div>;
}

// The same bottom sheet as a move review. Choices in it apply at once to the list behind it.
export function ListOptions({close,changes,reset,children}:{close:()=>void;changes:number;reset:()=>void;children:ReactNode}){
  const sheet=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{const it=sheet.current!;it.showModal();heading.current?.focus();return()=>it.close();},[]);
  useBackLayer('filters',sheet,true,close);
  return <dialog className="list-options" ref={sheet} aria-labelledby="list-options-title" onCancel={event=>{event.preventDefault();close();}} onClick={event=>{if(event.target===event.currentTarget)close();}}>
    <div className="list-options-body">
      <h2 id="list-options-title" ref={heading} tabIndex={-1}>Options</h2>
      {children}
      <div className="list-options-end"><button type="button" disabled={!changes} onClick={()=>{reset();heading.current?.focus();}}>Reset</button><button type="button" className="primary" onClick={close}>Done</button></div>
    </div>
  </dialog>;
}
