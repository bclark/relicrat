import {useEffect,useLayoutEffect,useRef,type RefObject} from 'react';
import {createNavigation,type Leave,type Layer,type Step} from './navigation';

// One browser window has one history.
export const navigation=createNavigation();

const shown=(element:RefObject<HTMLElement|null>)=>!!element.current?.checkVisibility();
// Most drafts stay in memory when Back leaves their screen, so the question must not say they are lost.
export const keptUntilClosed='If you leave, this is kept until you close or reload RelicRat.';

// Used where a screen has no message of its own for a save that is running or unclear.
export const holdHere=()=>window.alert('A save on this screen is still running or needs checking. Finish it here before you go back.');

// A menu, sheet, scanner or panel opened on top of a screen. Back closes it before it leaves the screen.
export function useBackLayer(name:string,element:RefObject<HTMLElement|null>,open:boolean,close:()=>void,{leave,loses,replaced,above}:{above?:boolean;leave?:(next:Step|null)=>Leave;loses?:()=>boolean;replaced?:(next:Step)=>boolean}={}){
  const now=useRef({close,leave,loses,replaced}),layer=useRef<Layer|null>(null);
  useLayoutEffect(()=>{now.current={close,leave,loses,replaced};});
  useLayoutEffect(()=>{
    layer.current={name,above,open:false,shown:()=>shown(element),close:()=>now.current.close(),leave:next=>now.current.leave?.(next)??null,replaced:next=>now.current.replaced?.(next)??false,loses:()=>now.current.loses?.()??false};
    return navigation.layer(layer.current);
  },[name,element,above]);
  useLayoutEffect(()=>{
    const it=layer.current;if(!it)return;
    if(open&&!it.open)navigation.opened(it);
    it.open=open;
  },[open,name,element]);
  // Showing or hiding it changes what Back should do, not only opening it.
  useLayoutEffect(()=>{navigation.schedule();});
}

// Asked when Back would leave the screen that contains `element`, or when `replaced` says the next screen takes its draft.
export function useLeaveCheck(element:RefObject<HTMLElement|null>,leave:(next:Step|null)=>Leave,replaced?:(next:Step)=>boolean){
  const now=useRef({leave,replaced});
  useLayoutEffect(()=>{now.current={leave,replaced};});
  useEffect(()=>navigation.check({shown:()=>shown(element),leave:next=>now.current.leave(next),replaced:next=>now.current.replaced?.(next)??false}),[element]);
}
