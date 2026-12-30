import {useEffect,useLayoutEffect,useRef,useState,type ReactNode,type Ref} from 'react';
import {Lettering,Rat} from './brand';

export type Tab='home'|'items'|'add'|'places';
// `exact` is false on a record inside the area, such as an item opened from Items.
export type Here={tab:Tab|'more';exact:boolean}|null;
export type Back={run:()=>void;disabled:boolean}|null;

const icons:Record<Tab|'more'|'back'|'dots',ReactNode>={
  home:<path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z"/>,
  items:<path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z"/>,
  add:<path d="M12 5v14M5 12h14"/>,
  places:<path d="M4 8.5 12 4l8 4.5v7.5L12 20.5 4 16zM4 8.5l8 4.5 8-4.5M12 13v7.5"/>,
  more:<path d="M4 7h16M4 12h16M4 17h16"/>,
  back:<path d="M19 12H5.5M11.5 5.5 5 12l6.5 6.5"/>,
  dots:<path d="M12 5.5v.01M12 12v.01M12 18.5v.01" strokeWidth="3"/>,
};
export function Icon({name}:{name:keyof typeof icons}){
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

const tabs:[Tab,string][]=[['home','Home'],['items','Items'],['add','Add'],['places','Places']];

// The page keeps these heights clear, so neither bar covers what is scrolled to or focused.
function useBarSpace(frame:{current:HTMLElement|null},bar:{current:HTMLElement|null}){
  useLayoutEffect(()=>{
    const root=document.documentElement;
    const measure=()=>{
      if(!frame.current||!bar.current)return;
      root.style.setProperty('--frame-top',`${frame.current.offsetHeight}px`);
      root.style.setProperty('--frame-bottom',`${getComputedStyle(bar.current).position==='fixed'?bar.current.offsetHeight:0}px`);
    };
    const watch=new ResizeObserver(measure);
    for(const part of [frame.current,bar.current])if(part)watch.observe(part,{box:'border-box'});
    measure();window.addEventListener('resize',measure);
    return()=>{watch.disconnect();window.removeEventListener('resize',measure);root.style.removeProperty('--frame-top');root.style.removeProperty('--frame-bottom');};
  },[frame,bar]);
}

// True while an on-screen keyboard takes part of the window. The bottom bar would otherwise sit on top of it.
function useKeyboard(){
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    const view=window.visualViewport,tallest=new Map<number,number>();
    const check=()=>{
      const height=Math.min(window.innerHeight,view?view.height*view.scale:Infinity),width=window.innerWidth;
      const full=Math.max(tallest.get(width)||0,height);tallest.set(width,full);
      setOpen(!!document.activeElement?.matches('input:not([type=checkbox],[type=radio],[type=file],[type=color]),textarea')&&full-height>120);
    };
    check();
    // Focus moves between fields by way of the body, so look again once it has settled.
    const later=()=>requestAnimationFrame(check);
    window.addEventListener('resize',check);view?.addEventListener('resize',check);
    document.addEventListener('focusin',later);document.addEventListener('focusout',later);
    return()=>{window.removeEventListener('resize',check);view?.removeEventListener('resize',check);document.removeEventListener('focusin',later);document.removeEventListener('focusout',later);};
  },[]);
  return open;
}

// When an on-screen keyboard closes, the bars return over a page that did not move. If that covers the field in use
// or its label, bring both back between the bars. Anything else on the page, and a page being scrolled, stays put.
function useFieldInView(frame:{current:HTMLElement|null},bar:{current:HTMLElement|null}){
  useEffect(()=>{
    let width=window.innerWidth,lowest=window.innerHeight,touching=false,scrolled=-Infinity,timer:ReturnType<typeof setTimeout>|undefined;
    const uncover=()=>{
      timer=undefined;lowest=window.innerHeight;
      const field=document.activeElement;
      if(touching||performance.now()-scrolled<1000||!frame.current||!bar.current)return;
      if(!(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement||field instanceof HTMLSelectElement)||field.closest('.app-frame,dialog'))return;
      const own=field.getBoundingClientRect(),fixed=getComputedStyle(bar.current).position==='fixed'&&bar.current.offsetHeight>0;
      const top=frame.current.getBoundingClientRect().bottom,bottom=fixed?bar.current.getBoundingClientRect().top:window.innerHeight;
      // Scrolled out of the window by hand, or as tall as the space there is.
      if(own.bottom<=0||own.top>=window.innerHeight||own.height>bottom-top-16)return;
      const label=field.labels?.[0]?.checkVisibility()?field.labels[0].getBoundingClientRect():own;
      const all={top:Math.min(own.top,label.top),bottom:Math.max(own.bottom,label.bottom)},box=all.bottom-all.top>bottom-top-16?own:all;
      if(box.top<top)window.scrollBy({top:box.top-top-8,behavior:'instant'});
      else if(box.bottom>bottom)window.scrollBy({top:box.bottom-bottom+8,behavior:'instant'});
    };
    const resized=()=>{
      if(window.innerWidth!==width){width=window.innerWidth;lowest=window.innerHeight;}
      lowest=Math.min(lowest,window.innerHeight);
      // The window can grow in steps, and the bars are drawn again after it, so wait until it is still.
      if(timer||window.innerHeight-lowest>120){clearTimeout(timer);timer=setTimeout(uncover,100);}
    };
    const touch=(event:TouchEvent)=>{touching=event.touches.length>0;if(event.type==='touchmove')scrolled=performance.now();};
    const wheel=()=>{scrolled=performance.now();};
    const touches=['touchstart','touchmove','touchend','touchcancel'] as const;
    window.addEventListener('resize',resized);window.addEventListener('wheel',wheel,{passive:true});
    for(const type of touches)window.addEventListener(type,touch,{passive:true});
    return()=>{clearTimeout(timer);window.removeEventListener('resize',resized);window.removeEventListener('wheel',wheel);for(const type of touches)window.removeEventListener(type,touch);};
  },[frame,bar]);
}

// The top bar, and the five destinations: a bottom bar on phones, inside the top bar on wider screens.
export default function AppFrame({home,task,title,back,here,busy,itemHeld,go,addButton,screenMenu,moreButton,moreOpen,setMoreOpen,notice,children}:{
  // Home shows the lettering at every width. Other screens show their title on phones.
  home:boolean;
  // A task that takes the whole phone screen, so the bottom bar is hidden there.
  task:boolean;
  title:string;
  back:Back;
  here:Here;
  busy:boolean;
  // Add stays usable during its own save, because it returns to that save.
  itemHeld:boolean;
  go:(tab:Tab)=>void;
  addButton:Ref<HTMLButtonElement>;
  // Where a screen puts its own menu on phones.
  screenMenu:Ref<HTMLDivElement>;
  moreButton:{current:HTMLButtonElement|null};
  moreOpen:boolean;
  setMoreOpen:(open:boolean)=>void;
  // More is open to show a message, so the bottom bar shows with it even over a task or a keyboard.
  notice:boolean;
  children:ReactNode;
}){
  const frame=useRef<HTMLElement>(null),bar=useRef<HTMLElement>(null),more=useRef<HTMLDivElement>(null),keyboard=useKeyboard();
  useBarSpace(frame,bar);
  useFieldInView(frame,bar);
  useEffect(()=>{
    if(!moreOpen)return;
    const dismiss=(event:PointerEvent)=>{if(!more.current?.contains(event.target as Node))setMoreOpen(false);};
    document.addEventListener('pointerdown',dismiss);
    return()=>document.removeEventListener('pointerdown',dismiss);
  },[moreOpen]);
  const current=(tab:Tab|'more')=>here?.tab===tab?here.exact?'page' as const:'true' as const:undefined;
  return <header ref={frame} className="app-frame" data-home={home} data-task={task} data-keyboard={keyboard} data-notice={notice}>
    <div className="frame-bar">
      {back&&<button type="button" id="screen-back" className="quiet frame-button" aria-label="Back" disabled={back.disabled} onClick={back.run}><Icon name="back"/></button>}
      <a className="brand" href="/"><Rat/><Lettering/></a>
      <p className="frame-title">{title}</p>
      <div className="frame-menu" ref={screenMenu}/>
    </div>
    <nav ref={bar} className="tab-bar" aria-label="Main">
      {tabs.map(([tab,label])=><button key={tab} type="button" className="quiet tab" data-tab={tab} ref={tab==='add'?addButton:undefined} aria-current={current(tab)} disabled={busy&&!(tab==='add'&&itemHeld)} onClick={()=>go(tab)}><Icon name={tab}/><span>{label}</span></button>)}
      <div className="tab-more" ref={more} onKeyDown={event=>{
        if(event.key==='Escape'&&moreOpen){setMoreOpen(false);moreButton.current?.focus();}
      }} onBlur={event=>{
        if(!event.currentTarget.contains(event.relatedTarget as Node|null))setMoreOpen(false);
      }}>
        <button type="button" className="quiet tab" data-tab="more" ref={moreButton} aria-current={current('more')} aria-expanded={moreOpen} aria-controls="account-actions" onClick={()=>setMoreOpen(!moreOpen)}><Icon name="more"/><span>More</span></button>
        {children}
      </div>
    </nav>
  </header>;
}
