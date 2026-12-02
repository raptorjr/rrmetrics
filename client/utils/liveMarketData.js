// Read-only live market source; source timestamps define minute boundaries.
const {post,openHub}=require('./liveDiagnostics');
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
function tradeEvent(data){
 const ms=Date.parse(data?.timestamp);
 return finite(ms)&&finite(data?.price)&&finite(data?.volume)&&data.volume>0?{ms,price:data.price,volume:data.volume}:null;
}
function quoteEvent(data){
 const ms=Date.parse(data?.timestamp||data?.lastUpdated);
 return finite(ms)&&finite(data?.lastPrice)?{ms,price:data.lastPrice}:null;
}
function createMinuteSeries(history,cutoff){
 const initial=history.slice(-MAX_BARS),buckets=new Map();
 let latest=-Infinity;
 return {
  add(t){
   if(!t||t.ms<cutoff)return false;
   const k=minute(t.ms);
   if(k<latest-(MAX_BARS-1)*MINUTE)return false;
   latest=Math.max(latest,k);
   let b=buckets.get(k);
   if(!b)b={bar:{time:k/1000,open:t.price,high:t.price,low:t.price,close:t.price,volume:t.volume},first:t.ms,last:t.ms};
   else{
    const bar={...b.bar,high:Math.max(b.bar.high,t.price),low:Math.min(b.bar.low,t.price),volume:b.bar.volume+t.volume};
    b={...b,bar};
    if(t.ms<b.first){b.first=t.ms;bar.open=t.price;}
    if(t.ms>=b.last){b.last=t.ms;bar.close=t.price;}
   }
   buckets.set(k,b);
   for(const k of buckets.keys())if(k<latest-(MAX_BARS-1)*MINUTE)buckets.delete(k);
   return true;
  },
  snapshot(){return [...initial,...[...buckets.values()].sort((a,b)=>a.bar.time-b.bar.time).map(b=>b.bar)].slice(-MAX_BARS);}
 };
}
async function startMarketSession({username,apiKey,getSession,symbol,live,signal,onStatus,onData,now=Date.now,fetcher=fetch,WebSocketImpl=WebSocket}){
 let hub,token,timer,series,quote=null,lastReceived=0,dirty=false,buffer=[],overflow=false,cutoff=0,tradeCount=0,quoteCount=0,invalid=0;
 const stop=()=>{clearInterval(timer);hub?.close();token=null;buffer=[];signal?.removeEventListener('abort',stop);};
 signal?.addEventListener('abort',stop,{once:true});
 try{
  onStatus('Authenticating');
  const auth=getSession?await getSession(signal):await post('Auth/loginKey',{userName:username,apiKey},null,signal,fetcher);
  const expiresAt=Number.isFinite(auth.expiresAt)?auth.expiresAt:now()+24*60*60*1000;
  if(signal?.aborted)throw Error('Cancelled');
  username='';apiKey='';
  if(typeof auth.token!=='string'||!auth.token)throw Error('Missing session token');
  token=auth.token;
  onStatus('Discovering contract');
  const found=await post('Contract/search',{searchText:symbol,live},token,signal,fetcher);
  const contract=found.contracts?.find(c=>c?.activeContract&&typeof c.id==='string'&&typeof c.name==='string'&&c.name.toUpperCase().startsWith(symbol));
  if(!contract)throw Error('No matching active contract');
  onStatus('Connecting market stream');
  hub=await openHub('market',token,signal,(target,args)=>{
   if(signal?.aborted||!Array.isArray(args)||args[0]!==contract.id)return;
   if(target==='GatewayQuote'){
    const q=quoteEvent(args[1]);if(!q){invalid++;return;}
    if(!quote||q.ms>=quote.ms){quote=q;lastReceived=now();quoteCount++;dirty=true;}
   }else if(target==='GatewayTrade'){
    const t=tradeEvent(args[1]);if(!t){invalid++;return;}
    lastReceived=now();tradeCount++;
    if(series){if(series.add(t))dirty=true;}
    else if(buffer.length<MAX_BUFFER)buffer.push(t);else overflow=true;
   }
  },WebSocketImpl);
  await hub.invoke('SubscribeContractQuotes',[contract.id]);
  await hub.invoke('SubscribeContractTrades',[contract.id]);
  cutoff=minute(now());
  onStatus('Loading historical candles');
  const history=await post('History/retrieveBars',{contractId:contract.id,live,startTime:new Date(cutoff-3*86400000).toISOString(),endTime:new Date(cutoff).toISOString(),unit:2,unitNumber:1,limit:MAX_BARS,includePartialBar:false},token,signal,fetcher);
  if(signal?.aborted)throw Error('Cancelled');
  if(overflow||!hub.isOpen())throw Error('Stream interrupted during history load');
  const bars=normalizeHistory(history.bars,cutoff);
  if(!bars.length)throw Error('No completed one-minute history returned');
  series=createMinuteSeries(bars,cutoff);
  for(const t of buffer)series.add(t);
  buffer=[];
  const publish=()=>onData({bars:series.snapshot(),quote,lastReceived,tradeCount,quoteCount,invalid,cutoff,contract:{id:contract.id,name:contract.name,tickSize:contract.tickSize,tickValue:contract.tickValue}});
  publish();dirty=false;onStatus('Connected');
  let freshBefore=null;
  timer=setInterval(()=>{
   if(signal?.aborted){stop();return;}
   if(now()>=expiresAt-60000){stop();onStatus('Disconnected — session expiring; reconnect');return;}
   if(!hub.isOpen()){stop();onStatus('Disconnected — reconnect to reload history');return;}
   const fresh=lastReceived>0&&now()-lastReceived<15000;
   if(fresh!==freshBefore){freshBefore=fresh;onStatus(fresh?'Connected':'Waiting for market data / stale');}
   if(dirty){dirty=false;publish();}
  },250);
  return {close:stop};
 }catch(e){stop();throw e;}
 finally{username='';apiKey='';}
}
module.exports={normalizeHistory,tradeEvent,quoteEvent,createMinuteSeries,startMarketSession};
