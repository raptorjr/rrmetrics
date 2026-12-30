// Problem report only: which connection the browser used for a request to our
// own server after a wake. Tells a request stuck on the connection from before
// the sleep from a slow server. No address, body or timing of other sites.
const VERSIONS=['h2','h3','http/1.1','http/1.0'];
const SLOW_MS=3000;
function describeConnection(entry,origin){
 if(!entry||typeof entry.name!=='string'||!entry.name.startsWith(origin+'/api/'))return null;
 const version=VERSIONS.includes(entry.nextHopProtocol)?entry.nextHopProtocol:null;
 return {...(version?{httpVersion:version}:{}),...(version?{connectionReused:!(entry.connectEnd>entry.connectStart)}:{}),durationMs:Math.max(0,entry.duration||0)};
}
function createConnectionTrace({origin,record}){
 let first=true;
 return {
  wake(){first=true;},
  // The first request after a wake, and every slow one.
  see(entry){
   const d=describeConnection(entry,origin);if(!d||!first&&d.durationMs<SLOW_MS)return;
   first=false;record('connection',d);
  }
 };
}
let started=null;
function watchConnections(){
 if(started)return started;
 started={wake(){}};
 try{
  const trace=createConnectionTrace({origin:globalThis.location.origin,record:(...a)=>require('./tradingDiagnostics').record(...a)});
  new PerformanceObserver(list=>{for(const e of list.getEntries())trace.see(e);}).observe({type:'resource'});
  started=trace;
 }catch{/* optional diagnostics */}
 return started;
}
module.exports={createConnectionTrace,describeConnection,watchConnections};
