const {test}=require('node:test');const assert=require('node:assert/strict');
const {keepPhoneViewHome,RETRIES}=require('./phoneViewHome');

// `stubborn` ignores a scroll to 0 while scrollY already says 0, as iOS may.
function phone({scrollY=0,offsetTop=0,bodyTop=0,scale=1,typing=false,stubborn=false}={}){
 const listeners={},timers=[];let scrolls=0;
 const bus=name=>({addEventListener:(e,f)=>{(listeners[name+':'+e]??=new Set()).add(f);},removeEventListener:(e,f)=>listeners[name+':'+e]?.delete(f)});
 const state={scrollY,offsetTop,bodyTop};
 const root={style:{minHeight:''},getBoundingClientRect:()=>({top:0})};
 const win={...bus('win'),get scrollY(){return state.scrollY;},screen:{orientation:bus('orientation')},
  visualViewport:{...bus('view'),get offsetTop(){return state.offsetTop;},scale},
  document:{documentElement:root,body:{getBoundingClientRect:()=>({top:state.bodyTop})},activeElement:{matches:()=>typing}},
  setTimeout:(fn,ms)=>{const t={fn,ms};timers.push(t);return t;},clearTimeout:t=>{const i=timers.indexOf(t);if(i>=0)timers.splice(i,1);},
  scrollTo:(x,y)=>{scrolls++;if(stubborn&&y===state.scrollY)return;state.scrollY=y;if(y===0){state.offsetTop=0;state.bodyTop=0;}}};
 return {win,state,root,listeners,scrolls:()=>scrolls,shift:s=>Object.assign(state,s),fire:key=>listeners[key]?.forEach(f=>f()),run:()=>{while(timers.length)timers.shift().fn();},pending:()=>timers.length};
}

test('a page left shifted by a rotation goes home, also when scrollY says 0',()=>{
 for(const shift of [{scrollY:0,offsetTop:59,bodyTop:-59},{scrollY:-59,offsetTop:-59,bodyTop:59},{scrollY:59,offsetTop:0,bodyTop:-59}])for(const event of ['win:orientationchange','win:resize','view:resize','orientation:change']){
  const p=phone(),log=[];keepPhoneViewHome(p.win,e=>log.push(e));p.run();assert.equal(p.scrolls(),0);
  p.shift(shift);p.fire(event);p.run();
  assert.deepEqual(p.state,{scrollY:0,offsetTop:0,bodyTop:0},event);
  assert.deepEqual(log.map(e=>e.success),[false,true]);
 }
});
test('a scroll that iOS ignores is forced by the later tries, without leaving extra page height',()=>{
 const p=phone({stubborn:true});keepPhoneViewHome(p.win);p.run();
 p.shift({offsetTop:59,bodyTop:-59});p.fire('win:orientationchange');p.run();
 assert.deepEqual(p.state,{scrollY:0,offsetTop:0,bodyTop:0});assert.equal(p.root.style.minHeight,'');
});
test('a tap on a shifted page starts the correction; ordinary taps do nothing',()=>{
 const p=phone();keepPhoneViewHome(p.win);p.run();
 p.fire('win:touchend');assert.equal(p.pending(),0);
 p.shift({offsetTop:59,bodyTop:-59});p.fire('win:touchend');assert.equal(p.pending(),RETRIES.length);p.run();
 assert.equal(p.state.offsetTop,0);
});
test('an open keyboard and pinch zoom are left alone',()=>{
 for(const options of [{typing:true},{scale:1.5}]){
  const p=phone({...options,offsetTop:120});keepPhoneViewHome(p.win);p.fire('view:resize');p.run();assert.equal(p.scrolls(),0);
 }
});
test('leaving the workspace removes every listener and timer',()=>{
 const p=phone();const stop=keepPhoneViewHome(p.win);stop();
 assert.equal(p.pending(),0);assert.ok(Object.values(p.listeners).every(s=>s.size===0));
});
