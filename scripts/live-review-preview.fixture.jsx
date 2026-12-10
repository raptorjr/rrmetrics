const React=require('react');
const {createRoot}=require('react-dom/client');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const LiveTradeReview=require('../client/components/shared/LiveTradeReview');
const ReplayTradeHistory=require('../client/components/shared/ReplayTradeHistory');
require('../client/styles/globals.css');
const start=Date.UTC(2026,11,7,10)/1000,marketKey='CON.F.US.MGC.Z6',id='px:7:'+marketKey+':1',fingerprint='a'.repeat(64);
const trade={id,marketKey,instrument:'MGCZ6',decimals:1,direction:'long',entryTime:start+30,exitTime:start+120,entryPrice:4000,exitPrice:4010,quantity:1,pnl:8,grossPL:10,fees:2,commissions:0,reviewSummary:{positionKey:id,fingerprint,revision:0,completed:false},fills:[
 {kind:'entry',time:start+30,price:4000,direction:'long',quantity:1,raw:{id:1,orderId:8,profitAndLoss:null,fees:1,commissions:0}},
 {kind:'exit',time:start+120,price:4010,direction:'short',quantity:1,raw:{id:2,orderId:9,profitAndLoss:10,fees:1,commissions:0}}
]};
function Fixture(){
 const [summary,setSummary]=React.useState(trade.reviewSummary),[opened,setOpened]=React.useState(null);
 return <ConfirmationProvider><ReplayTradeHistory trades={[{...trade,reviewSummary:summary}]} session={{id:'provider-fixture'}} providerMode reviewEnabled={false} showMarket onProviderReview={setOpened}/>{opened&&<LiveTradeReview trade={opened} connectionId="fixture" accountId={7} onClose={()=>setOpened(null)} onSaved={r=>setSummary(s=>({...s,revision:r.revision,completed:r.completed}))}/>}</ConfirmationProvider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
