import {useId,useRef,useState} from 'react';
import {type Location} from '../lib/inventory-client';

// One main action for a location. The rest wait behind More, which opens in the page like Filters.
export default function LocationActions({location,busy,checking,check,edit,nest,moveHere}:{
  location:Location;
  busy:boolean;
  checking:boolean;
  check:()=>void;
  edit:()=>void;
  nest:()=>void;
  moveHere:()=>void;
}){
  const id=useId();
  const [open,setOpen]=useState(false);
  const more=useRef<HTMLButtonElement>(null);
  const choose=(action:()=>void)=>()=>{setOpen(false);action();};
  return <div className="location-actions" onKeyDown={event=>{
    if(event.key==='Escape'&&open){setOpen(false);more.current?.focus();}
  }}>
    <button type="button" className="primary" disabled={busy} aria-expanded={checking} onClick={check}>{checking?'Close contents check':'Check contents'}</button>
    <button type="button" id="location-more" ref={more} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>More</button>
    <div id={id} className="location-more" role="group" aria-label={`More for ${location.name}`} hidden={!open}>
      <button type="button" disabled={busy} onClick={choose(edit)}>Rename or move location</button>
      <a href={`/location-label/${location.id}`}>Print QR label</a>
      <button type="button" disabled={busy} onClick={choose(nest)}>Add nested location</button>
      <button type="button" disabled={busy} onClick={choose(moveHere)}>Move items here</button>
    </div>
  </div>;
}
