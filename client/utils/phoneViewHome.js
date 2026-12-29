// After rotating an iPhone Home Screen app, iOS can leave the document shifted
// by the status bar height. The pinned workspace is still drawn in place, but
// taps land that far off: the gear pressed the full screen button and the
// button to leave full screen could not be reached. window.scrollY may even
// report 0 while it happens, so three positions are compared.
const RETRIES=[0,100,300,700,1500];
const TYPING='input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="range"]),textarea,select,[contenteditable="true"]';

function viewShift(win){
 const view=win.visualViewport,root=win.document.documentElement.getBoundingClientRect(),body=win.document.body?.getBoundingClientRect();
 return {scrollY:win.scrollY||0,offsetTop:view?.offsetTop||0,rootTop:Math.abs(body?.top||0)>Math.abs(root.top)?body.top:root.top,scale:view?.scale??1};
}
const isShifted=s=>[s.scrollY,s.offsetTop,s.rootTop].some(v=>Math.abs(v)>=1);
// An open keyboard and a pinch zoom move the view on purpose.
const movedOnPurpose=(win,s)=>Math.abs(s.scale-1)>.01||!!win.document.activeElement?.matches?.(TYPING);

// Only for a workspace that is pinned over a page that must not scroll.
function keepPhoneViewHome(win=window,record=()=>{}){
 let timers=[],running=false;
 const stop=()=>{timers.forEach(t=>win.clearTimeout(t));timers=[];};
 const reset=attempt=>{
  const root=win.document.documentElement;
  // A scroll to where iOS thinks the page already is can be ignored; give the
  // page something to scroll and go there and back.
  if(attempt>=2){
   const before=root.style.minHeight;
   root.style.minHeight='calc(100vh + 2px)';win.scrollTo(0,1);win.scrollTo(0,0);root.style.minHeight=before;
  }
  win.scrollTo(0,0);
 };
 const check=attempt=>{
  const s=viewShift(win);
  if(movedOnPurpose(win,s))return;
  if(!isShifted(s)){if(running){running=false;record({...s,attempt,success:true});}return;}
  if(!running){running=true;record({...s,attempt,success:false});}
  reset(attempt);
  if(attempt===RETRIES.length-1){running=false;const after=viewShift(win);record({...after,attempt,success:!isShifted(after)});}
 };
 // iOS settles over several frames after a rotation or a closing keyboard.
 const schedule=()=>{stop();timers=RETRIES.map((ms,i)=>win.setTimeout(()=>check(i),ms));};
 // Every tap re-checks, so a shift that slipped through cannot last.
 const tapped=()=>{const s=viewShift(win);if(isShifted(s)&&!movedOnPurpose(win,s))schedule();};
 const orientation=win.screen?.orientation,view=win.visualViewport,targets=[
  [win,'resize',schedule],[win,'orientationchange',schedule],[win,'pageshow',schedule],[win,'focusout',schedule],[win,'touchend',tapped],
  [view,'resize',schedule],[view,'scroll',tapped],[orientation,'change',schedule],
 ];
 targets.forEach(([t,name,fn])=>t?.addEventListener?.(name,fn,{passive:true}));
 schedule();
 return()=>{stop();targets.forEach(([t,name,fn])=>t?.removeEventListener?.(name,fn));};
}
module.exports={keepPhoneViewHome,viewShift,isShifted,RETRIES};
