const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../components/pages/PersistentMultiMarketWorkspace.jsx'),'utf8');
test('scheduled jump and next candle commit one final clock, not a series of intermediate chart renders',()=>{
 const block=source.slice(source.indexOf('const advanceToClock='),source.indexOf('const next=async()=>'));
 assert.ok(block.includes('await advanceLifecycleFrame('));
 assert.ok(block.includes('stopGoTo.current'));
 assert.ok(block.includes('!noticeRef.current?.pause'));
 assert.equal((block.match(/commit\(\{/g)||[]).length,1);
 assert.ok(block.indexOf('commit({...modelRef.current')>block.indexOf('if(!mounted.current)return false;'));
 assert.ok(source.includes("await selectedStepClock(m,'previous')"));
 assert.ok(source.includes("await selectedStepClock(m,'next')"));
 assert.ok(source.includes('practiceTimeLabel(seekDraft??state.clock,session)'));
 assert.ok(source.includes("await navigate('seek',target);}finally{setSeekDraft(null);}"));
});
