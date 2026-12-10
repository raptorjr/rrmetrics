// Durable, bounded attempt collection. Storage operations are deliberately
// separate from this pure model and must be protected by the browser Web Lock.
// A ledger entry is not permission to send a mutation.
const VERSION=3,MAX_ENTRIES=16,MAX_BYTES=200000;
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const nonceValid=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const revisionValid=v=>Number.isSafeInteger(v)&&v>=0;
const fail=()=>{throw Error('Practice attempt ledger unavailable or changed.');};
function validEntry(e){
 return object(e)&&nonceValid(e.nonce)&&revisionValid(e.revision)&&object(e.record)&&Object.keys(e).every(k=>['nonce','revision','record'].includes(k));
}
function validLedger(l){
 return object(l)&&l.version===VERSION&&Array.isArray(l.entries)&&l.entries.length<=MAX_ENTRIES&&l.entries.every(validEntry)&&new Set(l.entries.map(e=>e.nonce)).size===l.entries.length&&Object.keys(l).every(k=>['version','entries'].includes(k));
}
function encode(l){
 if(!validLedger(l))fail();
 if(l.entries.length===0)return null;
 const raw=JSON.stringify(l);
 if(raw.length>MAX_BYTES)fail();
 return raw;
}
// Legacy v2 records are adopted as revision zero. Opaque old markers and
// malformed/unsupported data are NOT treated as an empty ledger.
function decode(raw){
 if(raw===null)return {version:VERSION,entries:[]};
 if(typeof raw!=='string'||raw.length>MAX_BYTES)fail();
 let parsed;try{parsed=JSON.parse(raw);}catch{fail();}
 if(object(parsed)&&parsed.version===2&&nonceValid(parsed.nonce)&&object(parsed.record))return {version:VERSION,entries:[{nonce:parsed.nonce,revision:0,record:parsed.record}]};
 if(!validLedger(parsed)||parsed.entries.length===0)fail();
 return parsed;
}
const checked=l=>{if(!validLedger(l))fail();};
function find(l,nonce){checked(l);return l.entries.find(e=>e.nonce===nonce)??null;}
function append(l,nonce,record){
 checked(l);
 if(l.entries.length>=MAX_ENTRIES||!nonceValid(nonce)||find(l,nonce)||!object(record))fail();
 const entry={nonce,revision:0,record};
 const next={version:VERSION,entries:[...l.entries,entry]};encode(next);return next;
}
function update(l,nonce,revision,record){
 checked(l);const entry=find(l,nonce);
 if(!entry||entry.revision!==revision||!object(record)||!Number.isSafeInteger(revision+1))fail();
 const next={version:VERSION,entries:l.entries.map(e=>e.nonce===nonce?{nonce,revision:revision+1,record}:e)};encode(next);return next;
}
function remove(l,nonce,revision){
 checked(l);const entry=find(l,nonce);
 if(!entry||entry.revision!==revision)fail();
 return {version:VERSION,entries:l.entries.filter(e=>e.nonce!==nonce)};
}
module.exports={VERSION,MAX_ENTRIES,MAX_BYTES,decode,encode,find,append,update,remove};
