const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {uncertainOrderMessage,hiddenTicketMessage,chartStatusInfo}=require('./chartFullScreen');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');

test('uncertain order results stay on the chart and plain refusals fade',()=>{
 for(const text of ['Market close unresolved. Check position and orders in TopstepX immediately; do not repeat.','Verification unavailable. Check TopstepX; do not repeat the action.','Linked orders were cancelled while the position remains open. Check remaining protection in TopstepX.','Nothing confirmed. RR could not start or finish this action. Check TopstepX before trying again.'])assert.equal(uncertainOrderMessage(text),true,text);
 for(const text of ['Check the SL and TP fields. Nothing was sent.','Order price changed. Review the current working order.',''])assert.equal(uncertainOrderMessage(text),false,text);
});
test('a locked order outranks other messages and stays',()=>{
 const locked=hiddenTicketMessage({blocked:true,owned:true,error:'Market close unresolved.',trailWarning:'x'});
 assert.equal(locked.sticky,true);assert.match(locked.text,/^Market close unresolved\. New orders are locked/);
 assert.match(hiddenTicketMessage({blocked:true,otherMarket:true}).text,/may be unresolved, possibly in another market or account/);
 // Normal verification takes a moment and must not flash a lock warning.
 assert.equal(hiddenTicketMessage({blocked:true,settling:true}),null);
 assert.equal(hiddenTicketMessage({blocked:true,busy:true}),null);
 assert.equal(hiddenTicketMessage({blocked:true,settling:true,settlingSlow:true}).sticky,true);
});
test('ordinary messages, close all and other devices reach the chart',()=>{
 assert.equal(hiddenTicketMessage(),null);
 assert.deepEqual(hiddenTicketMessage({error:'Order price changed.'}),{text:'Order price changed.',sticky:false});
 assert.equal(hiddenTicketMessage({closeAll:{status:'flat',message:'Flat.'}}),null);
 assert.equal(hiddenTicketMessage({closeAll:{status:'open',message:'2 orders remain.'}}).sticky,true);
 assert.equal(hiddenTicketMessage({otherDevice:true}).sticky,true);
});
test('status text shows the position, never an invented profit',()=>{
 const position={direction:'long',quantity:2,unrealizedPnl:84};
 assert.deepEqual(chartStatusInfo({position}),{label:'Long 2',pnl:84,suffix:'',tone:null});
 assert.equal(chartStatusInfo({position:{...position,unrealizedPnl:null}}).pnl,null);
 assert.equal(chartStatusInfo({position,elsewhere:1}).label,'Long 2 +1');
 assert.equal(chartStatusInfo({}).label,'Flat');
 assert.equal(chartStatusInfo({orderCount:2}).label,'2 orders');
 assert.equal(chartStatusInfo({elsewhere:1}).label,'1 other position');
 assert.deepEqual(chartStatusInfo({available:false,position}),{label:'Account outdated',tone:'warning'});
 assert.equal(chartStatusInfo({position,locked:true,paused:true}).suffix,'Order locked');
});
test('full screen is chart-only on the phone and whole-workspace on desktop',()=>{
 const live=read('components/pages/LiveMirrorWorkspace.jsx'),hook=read('components/shared/useWorkspaceFullscreen.jsx');
 assert.match(live,/const chartFull=mobile&&chartFullWanted&&visible&&!locked&&chartReady;/);
 assert.match(live,/onToggleChartFull=\{mobile\?toggleChartFull:undefined\}/);
 assert.match(live,/!mobile&&desktopFullscreen\.available&&/);
 assert.match(hook,/ref\.current\?\.requestFullscreen\(\)/);
 // The ticket carries every chart gesture; it must stay mounted when hidden.
 assert.doesNotMatch(live,/chartFull[^\n]{0,20}<PracticeEntryTicket/);
 assert.match(live,/onTicketMessage=\{setTicketMessage\}/);
});
