// Test-only host for the prop journey dialog, journey list and rules card.
const React=require('react');
const {createRoot}=require('react-dom/client');
const {ConfirmationProvider}=require('../client/components/shared/AppModal');
const {PropJourneyDialog,PropJourneyRow,usePropJourneyActions,accountLabel,accountSummary}=require('../client/components/pages/PropJourneys');
const {PropRulesCard}=require('../client/components/shared/PropRulesCard');
const ActionMenu=require('../client/components/shared/ActionMenu');
const AccountSwitcher=require('../client/components/shared/AccountSwitcher');
// Virtual accounts as the account switcher receives them.
const vAcc=(id,name,extra={})=>({id,key:'replay::'+id,name,mode:'practice',provider:'replay',...extra});
const vAccounts=[vAcc('p1','Practice account'),vAcc('c2','Topstep 50K · Combine 2',{propJourneyId:'j1',propOrder:1}),vAcc('c1','Topstep 50K · Combine 1',{propJourneyId:'j1',propOrder:0}),
 vAcc('b1','Test 2',{mode:'backtest'}),vAcc('b2','Test 3',{mode:'backtest'}),vAcc('journey:j1','Topstep 50K · journey',{journeyId:'j1'})];
const vPeriods=[1,2,13].map(sequence=>({accountId:'p1',sequence}));
function SwitcherHost(){
 const [selected,setSelected]=React.useState([]),[period,setPeriod]=React.useState('all');
 return <div data-switcher className="w-60"><AccountSwitcher trades={[]} selectedAccounts={selected} setSelectedAccounts={setSelected} accountMode="backtesting" onAccountModeChange={()=>{}}
  replayAccounts={vAccounts} replayPeriods={vPeriods} practicePeriod={period} onPracticePeriodChange={setPeriod}/>
  <p data-selection>{JSON.stringify({selected,period})}</p></div>;
}
require('../client/styles/globals.css');
const rules={format:1,firm:'Topstep',product:'Trading Combine, Standard',checkedOn:'2026-12-29',mllType:'trailing_eod',consistencyPercent:55,minTradingDays:2,microsPerMini:10,timeZone:'America/Chicago',lastEntryTime:'15:08',closeTime:'15:10',priceModel:'monthly',resetsAllowed:true,
 sizes:[{key:'50k',label:'50K',startingBalance:50000,profitTarget:3000,maxLossLimit:2000,maxMinis:5,dailyLossLimit:1000,fees:{price:49,reset:49,activation:149}}]};
const t=Date.parse('2026-01-07T19:00:00Z')/1000;
const day=(d,pnl)=>({pnl,exitTime:Date.parse('2026-01-0'+d+'T19:59:00Z')/1000,revealedAt:Date.parse('2026-01-0'+d+'T20:00:00Z')/1000});
const prop={stage:'combine',attempt:2,status:'active',rules,size:rules.sizes[0],options:{dailyLossLimit:true},history:[day(5,1500),day(6,2200)]};
const xfaRules={...rules,xfa:{payoutMinimum:125,profitSplit:90,payoutPercent:50,standard:{winningDays:5,minDayProfit:150},consistency:{tradingDays:3,bestDayPercent:40}}};
const xfaSize={...rules.sizes[0],xfa:{scaling:[{from:0,minis:2},{from:1500,minis:3},{from:2000,minis:5}],payoutCaps:{standard:2000,standardWithDll:4000,consistency:3000,consistencyWithDll:6000}}};
const xfaProp={stage:'xfa',attempt:1,status:'active',rules:xfaRules,size:xfaSize,options:{dailyLossLimit:false},payoutPath:'standard',payouts:[],history:[day(1,800),day(2,600),day(5,500),day(6,400)]};
const state={clock:t,trades:[day(7,-300)],books:[{key:'MNQ::',instrument:'MNQ',intervalSeconds:60,lastBar:{time:t-60,open:20010,high:20020,low:19990,close:20000},position:{direction:'long',entryPrice:19950,quantity:3,realizedPnl:0},pendingOrders:[]}]};
// The journey row as in the Virtual Trading table, with simple child rows.
function JourneyTable({journeys,onChanged,onOpened}){
 const {actions,modals,accountActions,accountMenu}=usePropJourneyActions({disabled:false,onChanged,onOpened});
 const [open,setOpen]=React.useState(true);
 return <div className="overflow-x-auto">{modals}<table aria-label="Virtual accounts" className="w-full min-w-[760px] text-sm"><tbody>{journeys.map(j=><React.Fragment key={j.id}>
  <PropJourneyRow journey={j} expanded={open} onToggle={()=>setOpen(o=>!o)} actions={actions}/>
  {open&&j.accounts.map(a=><tr key={a.accountId} data-child><td/><td className="p-3 pl-10"><strong>{accountLabel(a)}</strong><p className="text-xs">{accountSummary(a)}</p></td><td className="p-3 text-right">{accountActions(j,a)}<ActionMenu label={'Actions for '+accountLabel(a)} items={accountMenu(j,a)}/></td></tr>)}
 </React.Fragment>)}</tbody></table></div>;
}
function Fixture(){
 const [open,setOpen]=React.useState(true),[journeys,setJourneys]=React.useState([]),[created,setCreated]=React.useState(null);
 const load=React.useCallback(async()=>{const r=await fetch('/api/prop/journeys');setJourneys((await r.json()).journeys);},[]);
 React.useEffect(()=>{void load();const r=()=>void load();window.addEventListener('prop-reload',r);return ()=>window.removeEventListener('prop-reload',r);},[load]);
 return <main className="p-4 space-y-4 max-w-3xl">
  {open&&<PropJourneyDialog availability={{ready:true,testReady:true,automaticMarkets:['MNQ'],marketChoices:[]}} onCancel={()=>setOpen(false)} onCreated={r=>{setCreated(r);setOpen(false);void load();}}/>}
  {created&&<p data-created>{created.session.name}</p>}
  <SwitcherHost/>
  <JourneyTable journeys={journeys} onChanged={load} onOpened={s=>setCreated({session:s})}/>
  <div className="max-w-xs" data-rules><PropRulesCard prop={prop} state={state}/></div>
  <div className="max-w-xs" data-xfa><PropRulesCard prop={xfaProp} state={{...state,books:[]}} onRequestPayout={s=>setCreated({session:{name:'Payout up to '+s.payout.max}})}/></div>
 </main>;
}
createRoot(document.getElementById('root')).render(<ConfirmationProvider><Fixture/></ConfirmationProvider>);
