// Preloaded (node --require) into the RR Metrics server ONLY by the
// communication benchmark. Redirects TopstepX REST and hub traffic to the
// loopback fake provider named in RR_BENCH_PROVIDER, and refuses every
// other non-loopback request so a benchmark run can never reach the real
// provider or the internet. Never used by the application itself.
'use strict';
const Module=require('node:module');
const target=process.env.RR_BENCH_PROVIDER;
if(!target||!/^http:\/\/127\.0\.0\.1:\d+$/.test(target))throw Error('RR_BENCH_PROVIDER must be a loopback fake provider origin.');
const REST='https://api.topstepx.com/',HUB='wss://rtc.topstepx.com/';
const realFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
 if(url.startsWith(REST)){
  const redirected=target+'/'+url.slice(REST.length);
  return typeof input==='string'||input instanceof URL?realFetch(redirected,init):realFetch(new Request(redirected,input),init);
 }
 const host=new URL(url).hostname;
 if(host==='127.0.0.1'||host==='localhost')return realFetch(input,init);
 return new Response('Benchmark network disabled',{status:503});
};
const load=Module._load;
let patched=null;
Module._load=function(request,parent,isMain){
 const exported=load.apply(this,arguments);
 if(request!=='ws')return exported;
 if(!patched){
  const WS=exported;
  patched=class BenchWebSocket extends WS{
   constructor(url,...rest){
    const text=String(url);
    if(text.startsWith(HUB))url='ws://'+target.slice('http://'.length)+'/'+text.slice(HUB.length);
    else if(/^wss?:\/\//.test(text)&&!/^wss?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(text))throw Error('Benchmark network disabled');
    super(url,...rest);
   }
  };
 }
 return patched;
};
