const React = require('react');
const { createRoot } = require('react-dom/client');
const ContinuousHistoryPreview = require('../client/components/pages/ContinuousHistoryPreview');
const Grid = require('../client/components/pages/ReplayTradeCanvasGrid').default;
const ProviderConnectionSwitch=require('../client/components/pages/ProviderConnectionSwitch');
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
const series={MGC:{candles:[current],baseTimeframe:'1m'}};
function LiveFixture(){
  const diagnostics=React.useRef(null);
  window.liveFixtureChart=()=>diagnostics.current?.().charts[0];
  return <section data-live-workspace="true" className="relative flex flex-col" style={{height:500}}>
    <Grid liveMode hostStatus fullHeight dailyCandleDiagnosticsRef={diagnostics} ticker="MGC" executionMarket={market} markets={[market]}
      marketSeries={series} baseCandles={[current]} baseTimeframe="1m" timeframe="1d"
      availableTimeframes={market.availableTimeframes} replayTime={cutoff+3600}
      spec={{tickSize:0.1,pointValue:10}} currentPrice={current.close}
      loadLiveHistory={(_symbol,_tf,_before,mode,options)=>Promise.resolve(options?.representative?{bars:[{...candle(_before-3600,3700),sourceContractId:contractId,adjustmentTicks:0}],receivedAt:Date.now(),representativeVersion:'a'.repeat(64),representativeStatus:'representative',nextBefore:null}:{bars:_tf!=='1d'||mode==='older'?[]:[current],receivedAt:Date.now()})}
      loadRepresentativeArchive={()=>new Promise(resolve=>{window.releaseLiveArchive=()=>resolve({endExclusive:'2025-11-02',bars:archived,missingWeekdays:['2025-10-31']});})}/>
  </section>;
}

function Fixture() {
  const [live,setLive]=React.useState(false);
  const [provider,setProvider]=React.useState(false);
  const [open, setOpen] = React.useState(false);
  return <>
    <ProviderConnectionSwitch label="Fixture provider" active={provider} status={provider?'Connected':'Disconnected'} onToggle={async next=>setProvider(next)}/>
    <button type="button" onClick={() => {localStorage.setItem('tcw:tf-favorites',JSON.stringify(['1d']));setLive(true);}}>Open Live fixture</button>
    {live&&<LiveFixture/>}
    <button type="button" onClick={() => setOpen(true)}>Open MGC preview</button>
    {open && <ContinuousHistoryPreview connectionId={1}
      market={{ contractId: 'CON.F.US.MGC.G27', marketKey: 'F.US.MGC' }}
      onClose={() => setOpen(false)} />}
  </>;
}

createRoot(document.getElementById('root')).render(<Fixture />);
