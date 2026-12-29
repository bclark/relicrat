import {useEffect,useLayoutEffect,useRef,type RefObject} from 'react';
import {createNavigation,type Leave,type Layer} from './navigation';

// One browser window has one history.
export const navigation=createNavigation();

const shown=(element:RefObject<HTMLElement|null>)=>!!element.current?.checkVisibility();
// Most drafts stay in memory when Back leaves their screen, so the question must not say they are lost.
export const keptUntilClosed='If you leave, this is kept until you close or reload RelicRat. Leave this screen?';

// Used where a screen has no message of its own for a save that is running or unclear.
export const holdHere=()=>window.alert('A save on this screen is still running or needs checking. Finish it here before you go back.');

// A menu, sheet, scanner or panel opened on top of a screen. Back closes it before it leaves the screen.
export function useBackLayer(name:string,element:RefObject<HTMLElement|null>,open:boolean,close:()=>void,{leave,loses}:{leave?:()=>Leave;loses?:()=>boolean}={}){
  const now=useRef({close,leave,loses}),layer=useRef<Layer|null>(null);
  useLayoutEffect(()=>{now.current={close,leave,loses};});
  useLayoutEffect(()=>{
    layer.current={name,open:false,shown:()=>shown(element),close:()=>now.current.close(),leave:()=>now.current.leave?.()??null,loses:()=>now.current.loses?.()??false};
    return navigation.layer(layer.current);
  },[name,element]);
  useLayoutEffect(()=>{
    const it=layer.current;if(!it)return;
    if(open&&!it.open)navigation.opened(it);
    it.open=open;
  },[open,name,element]);
  // Showing or hiding it changes what Back should do, not only opening it.
  useLayoutEffect(()=>{navigation.schedule();});
}

// Asked when Back would leave the screen that contains `element`.
export function useLeaveCheck(element:RefObject<HTMLElement|null>,leave:()=>Leave){
  const now=useRef(leave);
  useLayoutEffect(()=>{now.current=leave;});
  useEffect(()=>navigation.check({shown:()=>shown(element),leave:()=>now.current()}),[element]);
}
