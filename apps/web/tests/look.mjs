// Measures what is on screen now: text size and contrast, touch targets and the space between them, filled buttons.
// Returns the problems as sentences, so a failing test names each one.
export function look(page){
 return page.evaluate(()=>{
  const problems=new Set(),round=value=>Math.round(value*10)/10;
  const visible=node=>node.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&!node.closest('.skip-link,[inert]');
  const parse=color=>{
   const [r,g,b,a=1]=color.startsWith('color(srgb')?color.match(/[\d.]+/g).map((value,at)=>at<3?value*255:+value):color.match(/[\d.]+/g).map(Number);
   return {r,g,b,a};
  };
  const over=(top,under)=>({r:top.r*top.a+under.r*(1-top.a),g:top.g*top.a+under.g*(1-top.a),b:top.b*top.a+under.b*(1-top.a),a:1});
  const light=({r,g,b})=>{const [x,y,z]=[r,g,b].map(value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;});return .2126*x+.7152*y+.0722*z;};
  const ground=node=>{
   const layers=[];
   for(let at=node;at;at=at.parentElement){const color=parse(getComputedStyle(at).backgroundColor);if(color.a)layers.push(color);if(color.a===1)break;}
   return layers.reverse().reduce((under,top)=>over(top,under),{r:255,g:255,b:255,a:1});
  };
  const name=node=>(node.getAttribute('aria-label')||node.innerText||node.id||node.tagName).trim().replace(/\s+/g,' ').slice(0,50);
  const words=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let text=words.nextNode();text;text=words.nextNode()){
   const node=text.parentElement;
   if(!text.data.trim()||node.closest('script,style,noscript,option,svg')||!visible(node))continue;
   const range=document.createRange();range.selectNodeContents(text);const box=range.getBoundingClientRect();
   // Text kept for screen readers only.
   if(box.width<2||[...function*(){for(let at=node;at;at=at.parentElement)yield at;}()].some(at=>getComputedStyle(at).clipPath==='inset(50%)'))continue;
   const style=getComputedStyle(node),size=parseFloat(style.fontSize),least=node.closest('.tab-bar .tab')&&getComputedStyle(node.closest('.tab-bar')).position==='fixed'?13:14;
   if(size<least-.01)problems.add(`“${text.data.trim().slice(0,40)}” is ${round(size)}px`);
   if(node.closest(':disabled,fieldset:disabled'))continue;
   const under=ground(node),color=over(parse(style.color),under),[a,b]=[light(color),light(under)].sort((x,y)=>y-x),contrast=(a+.05)/(b+.05);
   if(contrast<(size>=24||size>=18.66&&+style.fontWeight>=700?3:4.5))problems.add(`“${text.data.trim().slice(0,40)}” has contrast ${round(contrast)}`);
  }
  // The names of things in a list, in rows and under covers. The root size scales the range with bigger text.
  const rem=parseFloat(getComputedStyle(document.documentElement).fontSize)/16;
  for(const node of document.querySelectorAll('.copy-row strong,.collection-group-toggle strong,.audit-copy-check span,.bulk-move-review strong')){
   const size=parseFloat(getComputedStyle(node).fontSize)/rem;
   if(visible(node)&&(size<16||size>17))problems.add(`the title “${node.textContent.trim().slice(0,40)}” is ${round(size)}px`);
  }
  // The limits are 48px and 8px. The browser places boxes on a grid of 1/64px, so the two edges of one can each be off by that much.
  const least=48-2/64,between=8-2/64;
  const targets=[];
  for(const node of document.querySelectorAll('button,a[href],input,select,textarea,summary')){
   if(!visible(node)||getComputedStyle(node).display==='inline')continue;
   const small=node.matches('[type=checkbox],[type=radio]'),target=small?node.closest('label')||node:node,box=target.getBoundingClientRect();
   if(!box.width||!box.height)continue;
   // The part of a row that scrolls sideways that is out of sight has no neighbors.
   const strip=target.closest('.list-chips')?.getBoundingClientRect();
   const seen=strip?{top:box.top,bottom:box.bottom,left:Math.max(box.left,strip.left),right:Math.min(box.right,strip.right)}:box;
   if(seen.right>seen.left)targets.push({node:target,box:seen,name:name(target)});
   if(box.height<least||box.width<least)problems.add(`${name(target)} is ${round(box.width)} by ${round(box.height)}px`);
  }
  // A bar or an open menu lies over the page, so only controls in the same layer are neighbors.
  const layer=node=>node.closest('.account-actions,.frame-menu .location-more,.tab-bar,.app-frame,dialog')||document.body;
  for(const [at,one] of targets.entries())for(const two of targets.slice(at+1)){
   if(one.node.contains(two.node)||two.node.contains(one.node)||layer(one.node)!==layer(two.node))continue;
   const apart=Math.max(two.box.top-one.box.bottom,one.box.top-two.box.bottom,two.box.left-one.box.right,one.box.left-two.box.right);
   if(apart<between)problems.add(`${one.name} and ${two.name} are ${round(apart)}px apart`);
  }
  const filled=[...document.querySelectorAll('.primary')].filter(node=>visible(node)&&!node.closest('.theme-preview'));
  if(filled.length>1)problems.add(`${filled.length} filled buttons: ${filled.map(name).join(', ')}`);
  if(document.documentElement.scrollWidth>innerWidth)problems.add(`the page is ${document.documentElement.scrollWidth}px wide in a ${innerWidth}px window`);
  return [...problems];
 });
}
