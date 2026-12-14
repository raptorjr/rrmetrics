const {test}=require('node:test'),assert=require('node:assert/strict');
const {guardDrawingGesture}=require('./drawingGestureGuard');
test('remote drawing replacement stays blocked across pointerup and native mouseup',async()=>{
 const target=new EventTarget(),active={current:false};let settled=0;
 const stop=guardDrawingGesture(target,active,()=>settled++);
 target.dispatchEvent(new Event('pointerdown'));target.dispatchEvent(new Event('mousedown'));assert.equal(active.current,true);
 target.dispatchEvent(new Event('pointerup'));await Promise.resolve();assert.equal(active.current,true);
 target.dispatchEvent(new Event('mouseup'));assert.equal(active.current,true);assert.equal(settled,0);
 await new Promise(resolve=>setTimeout(resolve,120));assert.equal(active.current,false);assert.equal(settled,1);
 target.dispatchEvent(new Event('touchstart'));target.dispatchEvent(new Event('touchcancel'));stop();
 await new Promise(resolve=>setTimeout(resolve,100));assert.equal(settled,1);assert.equal(active.current,false);
});
