import {useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from './app-frame';
import {type Location} from '../lib/inventory-client';
import {useBackLayer} from '../lib/use-navigation';

// One main action for a location. The rest wait behind More: in the page on wide screens, in the top bar (`menu`) on phones.
export default function LocationActions({location,busy,checking,editing,menu,check,edit,nest,moveHere}:{
  location:Location;
  busy:boolean;
  checking:boolean;
  editing:boolean;
  menu:HTMLElement|null;
  check:()=>void;
  edit:()=>void;
  nest:()=>void;
  moveHere:()=>void;
}){
  const id=useId();
  const [open,setOpen]=useState(false);
  const more=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null);
  useBackLayer('location-more',list,!!menu&&open,()=>{setOpen(false);more.current?.focus({preventScroll:true});});
  const choose=(action:()=>void)=>()=>{setOpen(false);action();};
  const rest=<>
    <button type="button" id="location-more" className={menu?'quiet frame-button':undefined} ref={more} aria-label={`More for ${location.name}`} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>{menu?<Icon name="dots"/>:'More'}</button>
    <div id={id} ref={list} className="location-more" role="group" aria-label={`More for ${location.name}`} hidden={!open}>
      <button type="button" disabled={busy} onClick={choose(edit)}>Rename or move location</button>
      <a href={`/location-label/${location.id}`}>Print QR label</a>
      <button type="button" disabled={busy} onClick={choose(nest)}>Add nested location</button>
      <button type="button" disabled={busy} onClick={choose(moveHere)}>Move items here</button>
    </div>
  </>;
  return <div className="location-actions" onKeyDown={event=>{
    if(event.key==='Escape'&&open){setOpen(false);more.current?.focus();}
  }} onBlur={event=>{
    // In the top bar the list lies over the page, so it closes when focus moves on.
    if(menu&&event.relatedTarget&&!menu.contains(event.relatedTarget as Node))setOpen(false);
  }}>
    <button type="button" className={checking||editing?undefined:'primary'} disabled={busy} aria-expanded={checking} onClick={check}>{checking?'Close contents check':'Check contents'}</button>
    {menu?createPortal(rest,menu):rest}
  </div>;
}
