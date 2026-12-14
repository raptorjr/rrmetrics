const React=require('react');
const {createRoot}=require('react-dom/client');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const LiveTradeReview=require('../client/components/shared/LiveTradeReview');
const ReplayTradeHistory=require('../client/components/shared/ReplayTradeHistory');
const ReplayTradeReview=require('../client/components/shared/ReplayTradeReview');
const {ChartWidget}=require('@tradecanvas/chart/widget');
const {applyTheme,resolveTheme,PRESETS}=require('../shared/appThemes');
window.applyReviewFixtureTheme=mode=>applyTheme(document.documentElement,resolveTheme(PRESETS[1],mode));
// Fixture-only inspection of the actual mounted chart, never a production API.
const getChart=ChartWidget.prototype.getChart,destroy=ChartWidget.prototype.destroy;
let inspected=null,nextWidgetId=0;
const widgetIds=new WeakMap();
ChartWidget.prototype.getChart=function(){
 const chart=getChart.call(this);
 if(!widgetIds.has(this))widgetIds.set(this,++nextWidgetId);
 inspected=this;
 const widgetId=widgetIds.get(this);
 window.reviewChart=()=>inspected===this?{widgetId,bars:chart.getData(),drawings:chart.getDrawings(),indicators:chart.getIndicatorSetup(),theme:chart.getTheme(),overrides:chart.getOverrides({layer:'user'})}:null;
 return chart;
};
ChartWidget.prototype.destroy=function(...args){
 if(inspected===this){inspected=null;window.reviewChart=()=>null;}
 return destroy.apply(this,args);
};
require('../client/styles/globals.css');
const start=Date.UTC(2026,11,7,10)/1000,marketKey='CON.F.US.MGC.Z6',id='px:7:'+marketKey+':1',fingerprint='a'.repeat(64);
const trade={id,marketKey,instrument:'MGCZ6',decimals:1,direction:'long',entryTime:start+30,exitTime:start+120,entryPrice:4000,exitPrice:4010,quantity:1,pnl:8,grossPL:10,fees:2,commissions:0,reviewSummary:{positionKey:id,fingerprint,revision:0,completed:false},fills:[
 {kind:'entry',time:start+30,price:4000,direction:'long',quantity:1,raw:{id:1,orderId:8,profitAndLoss:null,fees:1,commissions:0}},
 {kind:'exit',time:start+120,price:4010,direction:'short',quantity:1,raw:{id:2,orderId:9,profitAndLoss:10,fees:1,commissions:0}}
]};
const virtual={id:'replay-1',instrument:'MNQ',marketKey:'MNQ::',direction:'long',entryTime:start+3600,exitTime:start+4020,entryPrice:100,exitPrice:110,quantity:1,pnl:20,fills:[{kind:'entry',time:start+3600,price:100,direction:'long',quantity:1},{kind:'exit',time:start+4020,price:110,direction:'short',quantity:1}]};
const session={id:'virtual-fixture',startTime:new Date(start*1000).toISOString(),endTime:new Date((start+79*60)*1000).toISOString(),checkpoint:{version:1,marketKey:'MNQ::',timeframe:'1m',fingerprint:'b'.repeat(64),index:79,barCount:80,time:start+79*60},trades:[virtual]};
function Fixture(){
 const [summary,setSummary]=React.useState(trade.reviewSummary),[opened,setOpened]=React.useState(null),[virtualOpen,setVirtualOpen]=React.useState(false);
 return <ConfirmationProvider><button type="button" onClick={()=>setVirtualOpen(true)}>Open Virtual review</button>{virtualOpen&&<ReplayTradeReview trade={virtual} session={session} onClose={()=>setVirtualOpen(false)}/>}<ReplayTradeHistory trades={[{...trade,reviewSummary:summary}]} session={{id:'provider-fixture'}} providerMode reviewEnabled={false} showMarket onProviderReview={setOpened}/>{opened&&<LiveTradeReview trade={opened} connectionId="fixture" accountId={7} onClose={()=>setOpened(null)} onSaved={r=>setSummary(s=>({...s,revision:r.revision,completed:r.completed}))}/>}</ConfirmationProvider>;
}
const ReplayAccountPanel=require('../client/components/shared/ReplayAccountPanel');
const {liveAccountSummary}=require('../client/utils/liveAccountStatistics');
const {mirrorView}=require('../client/utils/liveMirrorView');
function AccountFixture(){
 const [price,setPrice]=React.useState(3685.2);
 const account=React.useMemo(()=>({id:7,balance:1000,name:'Fixture'}),[]);
 const view=React.useMemo(()=>mirrorView({accounts:[account],snapshots:[{accountId:7,orders:[],
  positions:[{id:1,accountId:7,contractId:marketKey,side:'Long',size:1,averagePrice:3683.7}]}]},'7'),[account]);
 const at=Date.now();
 const series={MGCZ6:{contract:{id:marketKey,tickSize:.1,tickValue:1},
  livePriceObservation:{contractId:marketKey,price,receivedAt:at,observedAt:at}}};
 const summary=liveAccountSummary(account,view,true,null,series,at);
 return <><button onClick={()=>setPrice(3685.8)}>Next trade</button>
  <ReplayAccountPanel providerAccounts={[account]} selectedAccount="7" {...summary}/>
  <ReplayAccountPanel providerAccounts={[account]} compact part="summary" {...summary}/></>;
}
createRoot(document.getElementById('root')).render(location.search==='?pnl'?<AccountFixture/>:<Fixture/>);
