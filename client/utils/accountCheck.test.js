const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {typeName,rows,verdict}=require('./accountCheck');
const {liveRequest}=require('./liveAccess');
const xfa={type:'xfa',simulated:true,canTrade:true,visible:true,orderRead:'complete',orders:0,errorCode:null};
test('an account passes only when TopstepX clearly says yes to everything',()=>{
 assert.equal(typeName('xfa'),'XFA');assert.equal(verdict(xfa),'TopstepX reports what RR needs.');
 for(const bad of [{simulated:null},{simulated:false},{canTrade:false},{visible:null},{orderRead:'unclear'},{orderRead:'refused'},{orderRead:'skipped'}])assert.equal(verdict({...xfa,...bad}),'Something RR needs is missing.');
 assert.equal(verdict({...xfa,type:'live_funded'}),'Live Funded stays read-only.');
});
test('a missing answer is not shown as no',()=>{
 assert.deepEqual(rows({...xfa,simulated:null,orderRead:'refused',errorCode:3}).map(r=>r[1]),['Not reported','Yes','Yes','Refused (code 3)']);
});
test('the check runs only when pressed, and its errors say what to do',async()=>{
 const page=readFileSync(join(__dirname,'../components/pages/TradingDiagnosticsPage.jsx'),'utf8'),part=page.slice(page.indexOf('function AccountCheck('),page.indexOf('const KIND_LABELS'));
 assert.ok(part.includes('onClick={check}'));assert.ok(!part.includes('useEffect'));
 await assert.rejects(liveRequest('account-check',null,{connectionId:'c'},undefined,async()=>({ok:false,status:429})),/Wait a moment/);
 await assert.rejects(liveRequest('account-check',null,{connectionId:'c'},undefined,async()=>({ok:false,status:401})),/Open Live/);
 await assert.rejects(liveRequest('account-check',null,{connectionId:'c'},undefined,async()=>({ok:true,json:async()=>({})})),/Invalid account check/);
});
