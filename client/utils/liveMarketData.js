// Read-only live market source; source timestamps define minute boundaries.
const {post,openHub}=require('./liveDiagnostics');
const {createAccountReader}=require('./liveAccounts');
const {watchAccount}=require('./liveAccountStream');
const {subscriptionSymbols,resolveLiveContract}=require('./liveMarketCatalogue');
const {tradeEvent,quoteEvent,decodeMarketEvent}=require('./projectxMarketEvents');
const MINUTE=60000,MAX_BARS=5000,MAX_BUFFER=50000;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const minute=t=>Math.floor(t/MINUTE)*MINUTE;
function normalizeHistory(rows,cutoff){
 if(!Array.isArray(rows))throw Error('Invalid historical bars response');
 const map=new Map();
 for(const r of rows){
  const t=Date.parse(r?.t),{o,h,l,c,v}=r||{};
  if(!finite(t)||t%MINUTE||t>=cutoff||![o,h,l,c,v].every(finite)||v<0||h<Math.max(o,c,l)||l>Math.min(o,c,h))continue;
  map.set(t,{time:t/1000,open:o,high:h,low:l,close:c,volume:v});
 }
 return [...map.values()].sort((a,b)=>a.time-b.time).slice(-MAX_BARS);
}
function createMinuteSeries(history,cutoff,seed=null,requestedEndAt=cutoff){
 const initial=history.slice(-MAX_BARS),buckets=new Map();
 let latest=-Infinity;
 // REST has no last-included-trade ID. Never add overlapping volumes.
 // The seed retains the actual open; its provisional volume is the larger
 // of the REST total and the independently observed stream total.
 if(seed&&seed.time*1000===cutoff){
  buckets.set(cutoff,{bar:{...seed},first:cutoff,last:requestedEndAt,seeded:true,seedVolume:seed.volume,streamVolume:0});latest=cutoff;
 }
 return {
  add(t){
   if(!t||t.ms<cutoff)return false;
   const k=minute(t.ms);
   if(k<latest-(MAX_BARS-1)*MINUTE)return false;
   latest=Math.max(latest,k);
   let b=buckets.get(k);
   if(b?.sealed)return false;
   if(!b)b={bar:{time:k/1000,open:t.price,high:t.price,low:t.price,close:t.price,volume:t.volume},first:t.ms,last:t.ms};
   else{
    const streamVolume=b.seeded?b.streamVolume+t.volume:0;
    const bar={...b.bar,high:Math.max(b.bar.high,t.price),low:Math.min(b.bar.low,t.price),volume:b.seeded?Math.max(b.seedVolume,streamVolume):b.bar.volume+t.volume};
    b={...b,bar,...(b.seeded?{streamVolume}:{})};
    if(!b.seeded&&t.ms<b.first){b.first=t.ms;bar.open=t.price;}
    if(t.ms>=b.last){b.last=t.ms;bar.close=t.price;}
   }
   buckets.set(k,b);
   for(const k of buckets.keys())if(k<latest-(MAX_BARS-1)*MINUTE)buckets.delete(k);
   return true;
  },
  reconcile(bar){
   const k=bar?.time*1000;
   if(!Number.isSafeInteger(k)||k%MINUTE||k<cutoff||k<latest-(MAX_BARS-1)*MINUTE||![bar.open,bar.high,bar.low,bar.close,bar.volume].every(finite)||bar.volume<0||bar.high<Math.max(bar.open,bar.close,bar.low)||bar.low>Math.min(bar.open,bar.close,bar.high))return false;
   buckets.set(k,{bar:{...bar},sealed:true});latest=Math.max(latest,k);return true;
  },
  snapshot(){return [...initial,...[...buckets.values()].sort((a,b)=>a.bar.time-b.bar.time).map(b=>b.bar)].slice(-MAX_BARS);}
 };
}
// Independent bounded history/aggregation per exact contract. One shared
// Market socket delivers messages to the matching channel, never by focus.
function createMarketChannel(symbol,contract,{now,onTrade,onIntegrityIssue}){
 let series,quote=null,lastReceived=0,lastTradeReceived=0,dirty=true,barsDirty=true,publishedBars=[],buffer=[],overflow=false,cutoff=0,tradeCount=0,quoteCount=0,beforeCutoff=0,statusBefore='';
 const counts={sparseQuotes:0,invalidQuotes:0,invalidTrades:0,tradeBatches:0,quoteBatches:0};
 const invalidTradeReasons={shape:0,timestamp:0,price:0,volume:0},invalidQuoteReasons={shape:0,timestamp:0,price:0};
 return {
  contract,symbol,
  accept(target,args){
   const decoded=decodeMarketEvent(target,args,contract.id);
   for(const name of Object.keys(counts))counts[name]+=decoded[name];
   for(const name of Object.keys(invalidTradeReasons))invalidTradeReasons[name]+=decoded.invalidTradeReasons[name];
   for(const name of Object.keys(invalidQuoteReasons))invalidQuoteReasons[name]+=decoded.invalidQuoteReasons[name];
   dirty=true;
   if(decoded.invalidTrades&&series)onIntegrityIssue?.(symbol);
   if(decoded.sparseQuotes||decoded.quotes.length||decoded.trades.length)lastReceived=now();
   for(const q of decoded.quotes){quoteCount++;if(!quote||q.ms>=quote.ms)quote=q;}
   for(const t of decoded.trades){
    tradeCount++;lastTradeReceived=now();
    if(series){
     if(series.add(t)){barsDirty=true;onTrade?.({...t,receivedAt:now(),contractId:contract.id},symbol);}else beforeCutoff++;
    }else if(buffer.length<MAX_BUFFER)buffer.push(t);else overflow=true;
   }
  },
  initialize(rows,at){
   cutoff=at;
   if(overflow)throw Error('Stream buffer overflow during history load.');
   const bars=normalizeHistory(rows,cutoff);
   if(!bars.length)throw Error('No completed one-minute history returned for '+symbol+'.');
   series=createMinuteSeries(bars,cutoff);
   for(const t of buffer){if(!series.add(t))beforeCutoff++;}
   buffer=[];
  },
  publish(onData,onStatus){
   if(!series)return;
   if(barsDirty){publishedBars=series.snapshot();barsDirty=false;}
   const at=now();
   const fresh=lastReceived>0&&at>=lastReceived&&at-lastReceived<15000;
   const tradeFresh=lastTradeReceived>0&&at>=lastTradeReceived&&at-lastTradeReceived<15000;
   const status=!fresh?'Waiting for market data / stale':!tradeFresh?'Connected — waiting for market trades':publishedBars.at(-1)?.time*1000<cutoff?'Connected — waiting for streamed candles':'Connected';
   const changed=status!==statusBefore;
   if(dirty||changed){dirty=false;onData({symbol,status,bars:publishedBars,quote,lastReceived,lastTradeReceived,tradeCount,quoteCount,beforeCutoff,...counts,invalidTradeReasons:{...invalidTradeReasons},invalidQuoteReasons:{...invalidQuoteReasons},cutoff,contract});}
   if(changed){statusBefore=status;onStatus?.(status);}
  },
  clear(){buffer=[];}
 };
}
async function startMarketSession({username,apiKey,getSession,symbol,additionalSymbols=[],live,signal,onStatus,onData,onTrade,onIntegrityIssue,onAccountReader,now=Date.now,fetcher=fetch,WebSocketImpl=WebSocket}){
 const symbols=subscriptionSymbols(symbol,additionalSymbols),channels=new Map();
 let hub,token,timer,accountStop,closed=false;
 const stop=()=>{if(closed)return;closed=true;clearInterval(timer);accountStop?.();accountStop=null;hub?.close();token=null;for(const c of channels.values())c.clear();channels.clear();signal?.removeEventListener('abort',stop);};
 const ensureOpen=()=>{if(closed||signal?.aborted)throw Error('Cancelled');};
 signal?.addEventListener('abort',stop,{once:true});
 try{
  ensureOpen();onStatus('Authenticating');
  const auth=getSession?await getSession(signal):await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
  const expiresAt=Number.isFinite(auth.expiresAt)?auth.expiresAt:now()+24*60*60*1000;
  ensureOpen();username='';apiKey='';
  if(typeof auth.token!=='string'||!auth.token)throw Error('Missing session token');
  token=auth.token;
  onStatus('Discovering contracts');
  // Sequential discovery bounds startup request concurrency.
  const names=new Set();
  for(const root of symbols){
   const found=await post('Contract/search',{searchText:root,live},token,signal,fetcher);
   ensureOpen();
   const contract=resolveLiveContract(found.contracts,root);
   if(channels.has(contract.id)||names.has(contract.name))throw Error('Duplicate live contract identity.');
   names.add(contract.name);channels.set(contract.id,createMarketChannel(root,contract,{now,onTrade,onIntegrityIssue}));
  }
  onStatus('Connecting market stream');
  hub=await openHub('market',token,signal,(target,args)=>{
   if(closed||signal?.aborted||!Array.isArray(args)||!['GatewayTrade','GatewayQuote'].includes(target))return;
   channels.get(args[0])?.accept(target,args);
  },WebSocketImpl);
  ensureOpen();
  for(const c of channels.values()){
   await hub.invoke('SubscribeContractQuotes',[c.contract.id]);
   await hub.invoke('SubscribeContractTrades',[c.contract.id]);
   ensureOpen();
  }
  const cutoff=minute(now());
  onStatus('Loading historical candles');
  // Do not display a partial catalogue or fall back to another market's data.
  for(const c of channels.values()){
   const history=await post('History/retrieveBars',{contractId:c.contract.id,live,startTime:new Date(cutoff-3*86400000).toISOString(),endTime:new Date(cutoff).toISOString(),unit:2,unitNumber:1,limit:MAX_BARS,includePartialBar:false},token,signal,fetcher);
   ensureOpen();
   if(!hub.isOpen())throw Error('Stream interrupted during history load');
   c.initialize(history.bars,cutoff);
  }
  const publish=()=>{for(const c of channels.values())c.publish(onData,c.symbol===symbol?onStatus:undefined);};
  publish();
  // One account reader and one independently reconnecting User hub, using
  // the existing token regardless of the number of subscribed markets.
  const ensureAccountConnection=()=>{if(closed||!token||signal?.aborted||!hub.isOpen()||now()>=expiresAt-60000)throw Error('Account connection unavailable.');};
  if(onAccountReader)onAccountReader(createAccountReader({now,watch:(accountId,callbacks)=>{
   accountStop?.();
   const close=watchAccount({accountId,signal,...callbacks,open:(childSignal,onEvent)=>{
    ensureAccountConnection();return openHub('user',token,childSignal,onEvent,WebSocketImpl);
   }});
   accountStop=close;return ()=>{close();if(accountStop===close)accountStop=null;};
  },read:(route,body)=>{ensureAccountConnection();return post(route,body,token,signal,fetcher);}}));
  timer=setInterval(()=>{
   if(closed||signal?.aborted){stop();return;}
   if(now()>=expiresAt-60000){stop();onStatus('Disconnected — session expiring; reconnect');return;}
   if(!hub.isOpen()){stop();onStatus('Disconnected — reconnect to reload history');return;}
   publish();
  },250);
  return {close:stop};
 }catch(e){stop();throw e;}
 finally{username='';apiKey='';}
}
module.exports={normalizeHistory,tradeEvent,quoteEvent,createMinuteSeries,createMarketChannel,startMarketSession};
