const React=require('react');
const {pagedReplayDailyChange,replayDailyChangeContext,sameReplayDailyContext,selectReplayDailyChange}=require('../../utils/marketDailyChange');
// One in-flight lookup per visible symbol/source. A busy playback clock can
// advance while it runs; publish an earlier verified result only in the same
// session, then coalesce to the latest target. Never display a future result.
function useReplayMarketDailyChanges(rows,at,enabled,masked){
 const records=React.useRef(new Map()),latest=React.useRef([]),alive=React.useRef(false);
 const [,refresh]=React.useState(0);
 const targets=enabled?rows.filter(r=>r.series?.loader?.readBarAtOrBefore).map(r=>({...r,context:replayDailyChangeContext(r.market,r.series,at)})).filter(r=>r.context):[];
 latest.current=targets;
 React.useEffect(()=>{alive.current=true;return()=>{alive.current=false;records.current.clear();};},[]);
 React.useEffect(()=>{
  const visible=new Set(targets.map(r=>r.symbol));
  for(const symbol of records.current.keys())if(!visible.has(symbol))records.current.delete(symbol);
  for(const target of targets){
   const {symbol,context}=target;
   let record=records.current.get(symbol);
   if(!sameReplayDailyContext(record?.context,context)){
    record={context,change:null,pending:false,attempted:null};records.current.set(symbol,record);
   }
   if(record.pending||record.attempted===context.at)continue;
   record.pending=true;record.attempted=context.at;
   pagedReplayDailyChange({market:target.market,series:target.series,at:context.at,masked}).then(change=>{
    if(!alive.current||records.current.get(symbol)!==record)return;
    const current=latest.current.find(r=>r.symbol===symbol)?.context;
    if(sameReplayDailyContext(context,current)&&context.at<=current.at){record.context=context;record.change=change;}
   }).catch(()=>{
    if(records.current.get(symbol)===record){record.context=context;record.change=null;}
   }).finally(()=>{
    if(alive.current&&records.current.get(symbol)===record){record.pending=false;refresh(v=>v+1);}
   });
  }
 });
 return new Map(targets.map(target=>[target.symbol,selectReplayDailyChange(records.current.get(target.symbol),target.context)]));
}
module.exports=useReplayMarketDailyChanges;
