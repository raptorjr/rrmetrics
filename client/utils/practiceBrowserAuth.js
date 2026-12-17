// Memory-only provider authentication, shared between exact Practice scopes
// on the same mounted workspace. Never store the long-lived API key or RR key.
const {post}=require('./liveDiagnostics');
const tradingTrace=require('./tradingDiagnostics');
const {createPracticeTrafficReporter}=require('./practiceTrafficReporter');
const {createPracticeRequestTrace}=require('./practiceNativeOrderReads');
function createPracticeBrowserAuth(connectionId,{fetcher=fetch,now=Date.now,trackTraffic=false}={}){
 const traffic=trackTraffic?createPracticeTrafficReporter(connectionId,{fetcher}):null;
 const providerFetch=traffic?createPracticeRequestTrace(fetcher,now,traffic.record).fetch:fetcher;
 let token=null,expiresAt=0,generation=0;
 const has=()=>typeof token==='string'&&now()<expiresAt;
 const clear=()=>{generation++;token=null;expiresAt=0;};
 async function get({signal,secure}={}){
  if(!secure||signal?.aborted||typeof connectionId!=='string'||!connectionId)throw Error('Device login unavailable.');
  if(has())return token;
  const at=now(),epoch=++generation;
  const controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
  const timer=setTimeout(abort,12000);
  let credentials=null;
  try{
   const response=await fetcher('/api/live/device-credentials',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId,purpose:'practice-device-login'}),signal:controller.signal});
   if(!response.ok||controller.signal.aborted||generation!==epoch)throw Error('Device login unavailable.');
   credentials=await response.json();
   if(typeof credentials?.username!=='string'||!credentials.username||typeof credentials.apiKey!=='string'||!credentials.apiKey||!Number.isFinite(credentials.tradingExpiresAt)||credentials.tradingExpiresAt<=now()||credentials.tradingExpiresAt>now()+86400000||controller.signal.aborted||generation!==epoch)throw Error('Device login unavailable.');
   const deadline=credentials.tradingExpiresAt;
   const auth=await post('Auth/loginKey',{userName:credentials.username,apiKey:credentials.apiKey},null,controller.signal,providerFetch);
   credentials=null;
   if(controller.signal.aborted||generation!==epoch||typeof auth.token!=='string'||!auth.token)throw Error('Device login unavailable.');
   if(now()>=deadline)throw Error('Device authorization expired.');
   token=auth.token;expiresAt=Math.min(at+23*3600000,deadline);return token;
  }catch{throw Error('Device login unavailable.');}
  finally{credentials=null;clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 }
 async function authorize({signal}={}){
  if(!has()||signal?.aborted)return false;
  const epoch=generation,started=now();let status='error',timing={};
  try{
   const response=await fetcher('/api/live/trading-authorization',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:'{}',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(4000)]):AbortSignal.timeout(4000)});
   timing=tradingTrace.localTimingFields(response);
   if(!response.ok){status=response.status===401||response.status===403?'denied':'error';if(epoch===generation&&(response.status===401||response.status===403))clear();return false;}
   const data=await response.json(),deadline=data?.tradingExpiresAt;
   if(signal?.aborted||generation!==epoch||!has()||!Number.isFinite(deadline)||deadline<=now()||deadline>now()+86400000)return false;
   expiresAt=Math.min(expiresAt,deadline);status='ok';
   return true;
  }catch{return false;}finally{tradingTrace.record('authorization',{durationMs:Math.max(0,now()-started),status,...timing});}
 }
 return Object.freeze({has,clear,get,authorize,...(traffic?{recordTraffic:traffic.record,readBudget:traffic.readBudget}:{})});
}
module.exports={createPracticeBrowserAuth};
