// Same-origin, no persistent credential or bearer token storage.
const {secureOrigin}=require('./liveDiagnostics');
async function liveRequest(action,key,body={},signal,fetcher=fetch){
 if(!['connections','session'].includes(action))throw Error('Invalid Live access operation');
 if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('Enter your RR Live access key');
 let response;
 try{response=await fetcher('/api/live/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-RR-Live-Key':key},body:JSON.stringify(body),credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});}
 catch{throw Error('Could not reach Babylon for Live access');}
 if(!response.ok){
  const messages={403:'Live access denied — check the RR key and server setup',404:'Stored connection no longer exists',429:'Too many session requests — retry shortly',502:'Stored Topstep authentication failed'};
  throw Error(messages[response.status]||'Live access request failed (HTTP '+response.status+')');
 }
 let data;try{data=await response.json();}catch{throw Error('Invalid Live access response');}
 if(action==='connections'&&!Array.isArray(data?.connections))throw Error('Invalid connection list');
 if(action==='session'&&(typeof data?.token!=='string'||!data.token||!Number.isFinite(data.expiresAt)))throw Error('Invalid session response');
 return data;
}
module.exports={liveRequest};
