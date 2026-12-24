const React = require('react');
const { createRoot } = require('react-dom/client');
const ContinuousHistoryPreview = require('../client/components/pages/ContinuousHistoryPreview');
const Grid = require('../client/components/pages/ReplayTradeCanvasGrid').default;
const {topstepTradingHours}=require('../client/utils/liveSessionIndicators');
const {TradingWorkspaceHeader}=require('../client/components/shared/TradingWorkspaceLayout');
const ProviderConnectionSwitch=require('../client/components/pages/ProviderConnectionSwitch');
const {ChartWidgetGrid}=require('@tradecanvas/chart/widget');
const {createReplayPageLoader}=require('../client/utils/replayPageLoader');
const PersistentMultiMarketWorkspace=require('../client/components/pages/PersistentMultiMarketWorkspace');
const {ConfirmationProvider,AppModal}=require('../client/components/shared/AppModal');
const LevelScanner=require('../client/components/settings/LevelScanner');
require('../client/styles/globals.css');

const contractId='CON.F.US.MGC.G27';
const market={key:contractId,displaySymbol:'MGC',sourceSymbol:'MGC',instrument:'MGC',baseTimeframe:'1m',availableTimeframes:['1m','1h','1d']};
const cutoff=Date.UTC(2025,10,2)/1000;
const candle=(time,open)=>({time,open,high:open+20,low:open-5,close:open+10,volume:10});
const current=candle(cutoff,3800);
const archived=Array.from({length:120},(_,i)=>({
  ...candle(cutoff-(120-i)*86400,3300+i),
  adjustmentTicks:i<50?100:0,sourceContractId:i<50?'CON.F.US.MGC.Z26':contractId
}));
function LiveFixture(){
  const mobile=window.innerWidth<=600;
  const series=React.useMemo(()=>({MGC:{candles:[current],baseTimeframe:'1m',price:3810,status:'Connected',receivedAt:Date.now(),sessionQuote:{ms:Date.now(),price:3810,previousClose:3800}}}),[]);
  const diagnostics=React.useRef(null);
  const [clock,setClock]=React.useState(Date.parse('2026-12-07T20:00:00Z'));
  const [provider,setProvider]=React.useState(true);
  const [accountNotice,setNotice]=React.useState(null);
  window.liveSessionFixture={setClock,setProvider,setNotice};
  window.liveFixtureChart=()=>diagnostics.current?.().charts[0];
  return <section data-live-workspace="true" className="relative flex flex-col" style={{height:500}}>
    <TradingWorkspaceHeader liveDesktop left={<button type="button">Connections fixture</button>} account={<div data-fixture-account>Account fixture</div>}/>
    <Grid liveMode hostStatus hostStatusAt={clock} providerTradingHours={provider?topstepTradingHours:null} accountNotice={accountNotice} mobile={mobile} fullHeight dailyCandleDiagnosticsRef={diagnostics} ticker="MGC" executionMarket={market} markets={[market]}
      marketSeries={series} baseCandles={[current]} baseTimeframe="1m" timeframe="1d"
      availableTimeframes={market.availableTimeframes} replayTime={cutoff+3600}
      spec={{tickSize:0.1,pointValue:10}} currentPrice={current.close}
      loadLiveHistory={(_symbol,_tf,_before,mode,options)=>Promise.resolve(options?.representative?{bars:[{...candle(_before-3600,3700),sourceContractId:contractId,adjustmentTicks:0}],receivedAt:Date.now(),representativeVersion:'a'.repeat(64),representativeStatus:'representative',nextBefore:null}:{bars:_tf!=='1d'||mode==='older'?[]:[current],receivedAt:Date.now()})}
      loadRepresentativeArchive={()=>new Promise(resolve=>{window.releaseLiveArchive=()=>resolve({endExclusive:'2025-11-02',bars:archived,missingWeekdays:['2025-10-31']});})}/>
  </section>;
}

// Real paged replay source with a previous close, two revealed prices and
// one deliberately extreme future bar. No provider connection or network.
const virtualMarket={key:'MGC::',instrument:'MGC',sourceSymbol:'',displaySymbol:'MGC',label:'MGC',baseTimeframe:'1m',availableTimeframes:['1m','1h']};
const virtualPrevious=Date.parse('2026-12-08T21:59:00Z')/1000;
const virtualOpen=Date.parse('2026-12-08T23:00:00Z')/1000;
const virtualBars=[{time:virtualPrevious,close:100},{time:virtualOpen,close:102},{time:virtualOpen+60,close:99},{time:virtualOpen+120,close:999}].map(b=>({...b,open:b.close,high:b.close+1,low:b.close-1,volume:10,timestamp:b.time*1000}));
const virtualStart=new Date(virtualPrevious*1000).toISOString(),virtualEnd=new Date((virtualOpen+120)*1000).toISOString();
const virtualSession={id:'daily-change-fixture',startTime:virtualStart,endTime:virtualEnd};
const emptyVirtualBars=[];
function VirtualDailyFixture(){
 const [loader,setLoader]=React.useState(null),[clock,setClock]=React.useState(virtualOpen+60);
 React.useEffect(()=>{
  let active=true;
  const source='a'.repeat(64);
  const pages=[{startTime:virtualStart,endTime:virtualStart,firstIndex:0,count:1},{startTime:new Date(virtualOpen*1000).toISOString(),endTime:virtualEnd,firstIndex:1,count:3}];
  const request=async url=>{
   const q=new URLSearchParams(url.split('?')[1]);
   return {ok:true,json:async()=>q.has('replayIndex')?{replaySource:source,totalBars:4,pages}:{replaySource:source,bars:Date.parse(q.get('start'))===virtualPrevious*1000?virtualBars.slice(0,1):virtualBars.slice(1)}};
  };
  createReplayPageLoader(virtualMarket,virtualStart,virtualEnd,request).then(value=>{if(active)setLoader(value);});
  return()=>{active=false;};
 },[]);
 return <section data-replay-workspace="true" className="relative flex flex-col" style={{height:500}}>
  <TradingWorkspaceHeader left={<button type="button">Virtual fixture</button>} right={<><button onClick={()=>setClock(virtualOpen+120)}>Next Virtual bar</button><button onClick={()=>setClock(virtualOpen+60)}>Previous Virtual bar</button></>}/>
  {loader&&<Grid ticker="MGC" executionMarket={virtualMarket} markets={[virtualMarket]} fullHeight practiceSession={virtualSession} historicalStart={virtualStart} historicalEnd={virtualEnd} baseCandles={emptyVirtualBars} pagedSource={loader} pagedMode baseTimeframe="1m" timeframe="1m" availableTimeframes={virtualMarket.availableTimeframes} replayTime={clock} spec={{tickSize:.1,pointValue:10,decimals:1}} currentPrice={clock===virtualOpen+60?102:99}/>}
 </section>;
}

// Real V3 workspace with its ordinary visible/hidden lifetime; use an
// isolated deterministic indexed historical source and mocked checkpoint.
const navStart=Date.UTC(2026,0,5,15),navEnd=navStart+119*60000;
const navSession={id:'navigation-fixture',accountName:'Fixture account',name:'Fixture backtest',mode:'backtest',sequence:1,startTime:new Date(navStart).toISOString(),endTime:new Date(navEnd).toISOString(),startingBalance:50000,revision:0,checkpoint:null,riskProfile:null};
const navDatasets=[{instrument:'MNQ',source_symbol:'',data_kind:'ohlcv',timeframe:'1m',start_time:navSession.startTime,end_time:navSession.endTime}];
function NavigationFixture({onExit}){
 const [page,setPage]=React.useState('virtual'),[active,setActive]=React.useState(true);
 return <ConfirmationProvider><div className="flex" data-navigation-fixture>
  <nav className="w-40 shrink-0 flex flex-col gap-2 p-2">{['virtual','live','dashboard'].map(p=><button key={p} type="button" onClick={()=>setPage(p)}>{'Visit '+p}</button>)}<button type="button" onClick={onExit}>Close navigation fixture</button></nav>
  <main className="flex-1 min-w-0">
   {active&&<div hidden={page!=='virtual'} inert={page!=='virtual'?true:undefined} data-virtual-host><PersistentMultiMarketWorkspace visible={page==='virtual'} session={navSession} datasets={navDatasets} onExit={()=>setActive(false)}/></div>}
   {page!=='virtual'?<p>{page==='live'?'Live page fixture':'Dashboard page fixture'}</p>:!active?<p>Session exited</p>:null}
  </main>
 </div></ConfirmationProvider>;
}
let savedDrawingFixtureLayout=null;
function DrawingFixture(){
  const host=React.useRef(null);
  React.useEffect(()=>{
    const grid=new ChartWidgetGrid(host.current,{
      layout:'1x2',bar:false,layouts:false,sharedDrawingTools:true,sharedToolbar:true,
      sharedDrawingToolsStorageKey:'rr:shared-drawing-controls:v1',
      sharedSettingsStorageKey:'rr:shared-chart-settings:v1',
      widget:{watchlist:false,symbol:'MGC',timeframe:'1m'},
      cells:[{symbol:'MGC'},{symbol:'MNQ'}]
    });
    for(const w of grid.getWidgets()){w.getChart().addIndicator('ema');w.getChart().addIndicator('sma');}
    if(savedDrawingFixtureLayout)void grid.restoreLayout(savedDrawingFixtureLayout);
    window.drawingFixture={
      controls:()=>grid.getWidgets().map(w=>w.getDrawingControls()),
      renderedScales:()=>grid.getWidgets().map(w=>({
        align:w.getChart().isAxisLabelsAligned(),
        countdown:w.getChart().isBarCountdownVisible()
      })),
      crosshairProbe:async()=>{
        const [a,b]=grid.getWidgets(),source=a.getChart(),target=b.getChart();
        await b.setSymbol(a.getSymbol());
        const data=Array.from({length:60},(_,i)=>candle(cutoff+i*60,3800+i/10));
        source.setData(data);target.setData(data);
        const calls=[],original=target.setCrosshairTime;
        target.setCrosshairTime=function(time,price){calls.push({time,price:price??null});return original.call(this,time,price);};
        grid.setCrosshairSyncMode('both');
        window.crosshairProbe={
          calls:()=>calls.slice(),
          move:fraction=>{const plot=source.getPlotRect();source.setCrosshairPosition({x:plot.x+plot.width*.5,y:plot.y+plot.height*fraction});},
          different:async()=>{await b.setSymbol('MNQ');target.setData(data);calls.length=0;},
          mode:value=>{grid.setCrosshairSyncMode(value);calls.length=0;},
          clear:()=>source.setCrosshairPosition(null),
          finish:()=>{source.setCrosshairPosition(null);grid.setCrosshairSyncMode('time');target.setCrosshairTime=original;delete window.crosshairProbe;}
        };
      },
      pick:tool=>grid.getActiveWidget().getChart().setDrawingTool(tool),
      legend:()=>grid.getWidgets().map(w=>w.isIndicatorLegendCollapsed()),
      active:()=>grid.getActiveIndex(),
      grow:()=>grid.setLayout('1x3'),
      selectLines:()=>{
        grid.setActive(0);
        return grid.getWidgets().map(w=>{
          const chart=w.getChart();
          chart.setData(Array.from({length:60},(_,i)=>candle(cutoff+i*60,3800+i/10)));
          const id=chart.addDrawing({type:'horizontalLine',anchors:[{time:cutoff+1800,price:3810}],style:{color:'#e8d24c'}});
          if(!id||!chart.selectDrawing(id))throw Error('fixture drawing selection failed');
          return id;
        });
      },
      locked:()=>grid.getWidgets().map(w=>w.getChart().getDrawings().at(-1)?.locked===true)
    };
    return()=>{savedDrawingFixtureLayout=grid.captureLayout();delete window.drawingFixture;grid.destroy();};
  },[]);
  return <div ref={host} data-drawing-fixture style={{width:'100%',height:500}}/>;
}


function ScannerChartFixture(){
 const mobile=window.innerWidth<=600;
 const [ready,setReady]=React.useState(false),[scannerOpen,setScannerOpen]=React.useState(false);
 const bars=React.useMemo(()=>Array.from({length:60},(_,i)=>candle(cutoff+i*60,3800+i/10)),[]);
 const series=React.useMemo(()=>({MGC:{candles:bars,baseTimeframe:'1m',price:3810,status:'Connected',receivedAt:Date.now(),sessionQuote:{ms:Math.floor(Date.now()/1000)*1000,price:3810,previousClose:3800}}}),[bars]);
 return <section data-scanner-chart-fixture data-scanner-ready={ready?'true':'false'} data-live-workspace="true" className="relative flex flex-col" style={{height:500}}>
  <Grid mobile={mobile} compactLiveHeader={mobile} liveMode fullHeight onReady={setReady} onRestoreError={message=>{window.scannerRestoreError=message;}} chartAlertSourceId="scanner-fixture" chartAlertsVisible showChartAlertControls={window.innerWidth===1280} onManageChartAlerts={()=>setScannerOpen(true)} ticker="MGC" executionMarket={market} markets={[market]}
    marketSeries={series} baseCandles={bars} baseTimeframe="1m" timeframe="1m" availableTimeframes={market.availableTimeframes}
    replayTime={cutoff+3600} spec={{tickSize:.1,pointValue:10}} currentPrice={bars.at(-1).close}/>
  {scannerOpen&&<AppModal title="Level Scanner" wide onCancel={()=>setScannerOpen(false)}><LevelScanner initialSourceId="scanner-fixture" initialContractId={market.key}/><button type="button" onClick={()=>setScannerOpen(false)}>Close</button></AppModal>}
 </section>;
}
// Fixture-only introspection of the actual Grid, without a production
// debug endpoint. The test drives the public drawing API and selection event.
const originalGetWidgets=ChartWidgetGrid.prototype.getWidgets;
ChartWidgetGrid.prototype.getWidgets=function(...args){
 const widgets=originalGetWidgets.apply(this,args);
 if(document.querySelector('[data-scanner-chart-fixture]')&&widgets[0]?.getSymbol()==='MGC'){
  const grid=this;
  window.scannerWidget=()=>grid.getWidgets()[0];
  window.scannerChart=()=>window.scannerWidget()?.getChart();
 }
 if(document.querySelector('[data-live-workspace]')&&widgets[0]?.getSymbol()==='MGC'){const grid=this;window.newsFixtureWidget=()=>grid.getWidgets()[0];}
 if(document.querySelector('[data-mobile-persistence-fixture]')&&widgets[0]?.getSymbol()==='MGC'){const grid=this;window.mobilePersistenceWidget=()=>grid.getWidgets()[0];}
 return widgets;
};


const LiveMirrorWorkspace=require('../client/components/pages/LiveMirrorWorkspace');
const noAdvisory=()=>{};
// One synthetic Practice account with a position, so the real ticket mounts.
function practiceSnapshot(){
 const now=Date.now();
 return {accountReceivedAt:now,nextPollMs:10000,accounts:[{id:7,name:'PRAC-V2-FIXTURE',displayName:'Practice fixture',balance:50000,canTrade:true,practiceEligible:true}],
  snapshots:[{accountId:7,orderCoverage:'complete',positions:[{id:70,contractId,side:'Long',size:2,averagePrice:3805}],orders:[]}],histories:[]};
}
function MobilePersistenceFixture({mobile=true,shortRange=false,practice=false}){
 const [snapshot,setSnapshot]=React.useState(()=>practice?practiceSnapshot():null);
 React.useEffect(()=>{if(!practice)return;const t=setInterval(()=>setSnapshot(practiceSnapshot()),5000);return()=>clearInterval(t);},[practice]);
 const sampleBar=(time,open)=>shortRange?{time,open:3800,high:3802.1,low:3800,close:3801,volume:10}:candle(time,open);
 const request=React.useCallback(async(action,body)=>{
  const receivedAt=Date.now(),end=Math.floor(receivedAt/60000)*60;
  if(action==='market-catalogue')return {contracts:[{id:contractId,name:'MGC',description:'Micro Gold fixture',tickSize:.1,tickValue:1,activeContract:true}]};
  if(action==='market-bars'){
   if(body.history){
    const {timeframe,before,representative}=body.history,step=Number(timeframe.slice(0,-1))*(timeframe.endsWith('h')?3600:timeframe.endsWith('d')?86400:60);
    const boundary=Math.floor((before/1000-1)/step)*step;
    return {contractId,timeframe,before,receivedAt,bars:Array.from({length:60},(_,i)=>sampleBar(boundary-(59-i)*step,3800+i/10)),searchedFrom:(boundary-59*step)*1000,nextBefore:null,...(representative?{representativeVersion:'exact',representativeStatus:'exact-only'}:{})};
   }
   return {contractId,receivedAt,requestedEndAt:receivedAt,bars:Array.from({length:120},(_,i)=>sampleBar(end-(120-i)*60,3800+i/10))};
  }
  throw Error('Fixture does not support '+action);
 },[]);
 return <ConfirmationProvider><div data-mobile-persistence-fixture style={shortRange?{height:"100dvh",display:"flex",flexDirection:"column"}:undefined}><LiveMirrorWorkspace mobile={mobile} visible chartEnabled locked={false} connectionId="scanner-fixture" requestMarket={request} accountGroups={[]} selected={practice?'7':''} selectedKey={practice?'scanner-fixture:7':''} snapshot={snapshot} onAdvisory={noAdvisory} left={<button>Connections fixture</button>} right={<button>Settings fixture</button>}/></div></ConfirmationProvider>;
}

function Fixture() {
  const [live,setLive]=React.useState(false),[virtualDaily,setVirtualDaily]=React.useState(false);
  const [provider,setProvider]=React.useState(false),[scanner,setScanner]=React.useState(false),[mobilePersistence,setMobilePersistence]=React.useState(false);
  const [open, setOpen] = React.useState(false),[drawing,setDrawing]=React.useState(false),[navigation,setNavigation]=React.useState(false);
  return <>
    <ProviderConnectionSwitch label="Fixture provider" active={provider} status={provider?'Connected':'Disconnected'} onToggle={async next=>setProvider(next)}/>
    <button type="button" onClick={() => {localStorage.setItem('tcw:tf-favorites',JSON.stringify(['1d']));setLive(true);}}>Open Live fixture</button>
    {live&&<LiveFixture/>}
    <button type="button" onClick={()=>{setLive(false);setVirtualDaily(v=>!v);}}>{virtualDaily?'Close Virtual daily fixture':'Open Virtual daily fixture'}</button>
    {virtualDaily&&<VirtualDailyFixture/>}
    <button type="button" onClick={()=>{setLive(false);setVirtualDaily(false);setDrawing(false);setNavigation(true);}}>Open Virtual navigation fixture</button>
    {navigation&&<NavigationFixture onExit={()=>setNavigation(false)}/>}
    <button type="button" onClick={()=>{setLive(false);setVirtualDaily(false);setDrawing(v=>!v);}}>{drawing?'Close drawing fixture':'Open drawing fixture'}</button>
    {drawing&&<DrawingFixture/>}
    <button type="button" onClick={()=>{setLive(false);setDrawing(false);setVirtualDaily(false);setScanner(v=>!v);}}>{scanner?'Close scanner chart fixture':'Open scanner chart fixture'}</button>
    {scanner&&<ConfirmationProvider><ScannerChartFixture/></ConfirmationProvider>}
    <button type="button" onClick={()=>{setScanner(false);setLive(false);setMobilePersistence(v=>!v);}}>{mobilePersistence?'Close mobile persistence fixture':'Open mobile persistence fixture'}</button>
    {mobilePersistence&&<MobilePersistenceFixture/>}
    <button type="button" onClick={() => setOpen(true)}>Open MGC preview</button>
    {open && <ContinuousHistoryPreview connectionId={1}
      market={{ contractId: 'CON.F.US.MGC.G27', marketKey: 'F.US.MGC' }}
      onClose={() => setOpen(false)} />}
  </>;
}

const CalendarView=require('../client/components/pages/CalendarView');
const EconomicCalendarSettings=require('../client/components/settings/EconomicCalendarSettings');
function CalendarFixture(){const [virtual,setVirtual]=React.useState(false);return <><button onClick={()=>setVirtual(v=>!v)}>Toggle virtual calendar</button><EconomicCalendarSettings/><CalendarView key={String(virtual)} trades={[]} dailyNotes={[]} tags={[]} readOnly={virtual} virtualPeriods={virtual?[]:null}/></>;}
const calendarMode=new URLSearchParams(location.search).has('calendar');
const atrMode=new URLSearchParams(location.search).get('atr');
const fullMode=new URLSearchParams(location.search).get('full');
createRoot(document.getElementById('root')).render(calendarMode?<CalendarFixture/>:fullMode?<MobilePersistenceFixture mobile={fullMode==='phone'} shortRange practice/>:atrMode
  ? <MobilePersistenceFixture mobile={atrMode==='phone'} shortRange />
  : <Fixture />);
