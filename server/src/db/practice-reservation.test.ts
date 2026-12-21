import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {practiceReservation} from './practice-reservation';
test('phone and desktop exclude each other across accounts, aliases and restart; release is exact and idempotent',()=>{
 const db=new Database(':memory:');
 const phone={owner:'owner',identity:'identity',sourceId:'one',accountId:1,contractId:'A',nonce:'phone'};
 const desktop={...phone,nonce:'desktop',accountId:2,contractId:'B'};
 try{
 assert.equal(practiceReservation(db,phone,'reserve',1).owned,true);
 assert.equal(practiceReservation(db,desktop,'reserve',1).ok,false);
 assert.equal(practiceReservation(db,{...desktop,owner:'other',sourceId:'alias'},'reserve',1).ok,false);
 assert.equal(practiceReservation(db,{...desktop,identity:'different'},'reserve',1).ok,false);
 assert.equal(practiceReservation(db,desktop,'release').ok,false);
 // No timer or process-local reference may expire a possibly sent order.
 assert.equal(practiceReservation(db,desktop,'reserve',Date.now()+86400000).ok,false);
 assert.equal(practiceReservation(db,phone,'reserve',Date.now(),false).owned,true);
 assert.equal(practiceReservation(db,phone,'release').ok,true);
 assert.equal(practiceReservation(db,phone,'release').ok,true);
 assert.equal(practiceReservation(db,desktop,'reserve').owned,true);
 assert.equal(practiceReservation(db,phone,'release').ok,false);
 assert.equal(practiceReservation(db,desktop,'release').ok,true);
 assert.equal(practiceReservation(db,phone,'reserve',Date.now(),false).ok,false);
 }finally{db.close();}
});
test('a blocked client is told when the holder reserved, never who or which nonce',()=>{
 const db=new Database(':memory:');
 const phone={owner:'owner',identity:'identity',sourceId:'one',accountId:1,contractId:'A',nonce:'phone'};
 const desktop={...phone,nonce:'desktop'};
 try{
  assert.equal(practiceReservation(db,phone,'reserve',1234).owned,true);
  assert.deepEqual(practiceReservation(db,desktop,'status'),{ok:true,busy:true,owned:false,since:1234});
  assert.deepEqual(practiceReservation(db,desktop,'reserve',9999),{ok:false,busy:true,owned:false,since:1234});
  assert.deepEqual(practiceReservation(db,phone,'status'),{ok:true,busy:true,owned:true});
 }finally{db.close();}
});
import {releaseVerifiedFlat,verifiedFlatRelease} from './practice-reservation';
// Incident 2026-12-18/21: the phone kept an unresolved record of a rejected
// stop modify and re-took the lock on every attempt; no other device could
// release it, and the owner needed manual SQL twice.
test('a lock whose owner is gone is released only by a complete, later, flat provider read',()=>{
 const db=new Database(':memory:');
 const phone={owner:'owner',identity:'identity',sourceId:'one',accountId:1,contractId:'CON.F.US.MGC.G27',nonce:'phone'};
 const desktop={...phone,nonce:'desktop'};
 const taken=1_000_000,later=taken+180_000;
 const book=(over:Partial<{positions:any;orders:any;orderCoverage:string;error:string|null;accountId:number}>={},startedAt=later-5_000,receivedAt=later-1_000)=>({sourceId:'one',startedAt,receivedAt,snapshots:[{accountId:1,positions:[],orders:[],orderCoverage:'complete',error:null,...over}]});
 try{
  assert.equal(practiceReservation(db,phone,'reserve',taken).owned,true);
  const scope={owner:'owner',identity:'identity'};
  // Everything that does not prove the contract flat keeps the lock.
  assert.equal(releaseVerifiedFlat(db,scope,null,later),0);
  assert.equal(releaseVerifiedFlat(db,scope,book(),taken+60_000),0,'too young');
  assert.equal(releaseVerifiedFlat(db,scope,book({},taken+10_000,taken+20_000),later),0,'read before the lock settled');
  assert.equal(releaseVerifiedFlat(db,scope,book({},later-60_000,later-45_000),later),0,'stale read');
  assert.equal(releaseVerifiedFlat(db,scope,book({positions:[{contractId:phone.contractId}]}),later),0,'open position');
  assert.equal(releaseVerifiedFlat(db,scope,book({orders:[{contractId:phone.contractId}]}),later),0,'working order');
  assert.equal(releaseVerifiedFlat(db,scope,book({orderCoverage:'open-only'}),later),0,'incomplete order coverage');
  assert.equal(releaseVerifiedFlat(db,scope,book({positions:null,orders:null,error:'Account details unavailable.'}),later),0,'failed read');
  assert.equal(releaseVerifiedFlat(db,scope,book({accountId:2}),later),0,'other account');
  assert.equal(releaseVerifiedFlat(db,scope,{...book(),sourceId:'two'},later),0,'other connection');
  assert.equal(practiceReservation(db,desktop,'reserve',later).ok,false);
  // Other contracts do not matter; the locked contract is flat and order-free.
  assert.equal(releaseVerifiedFlat(db,scope,book({positions:[{contractId:'CON.F.US.MNQ.H27'}],orders:[{contractId:'CON.F.US.MNQ.H27'}]}),later),1);
  assert.equal(practiceReservation(db,desktop,'status',later).busy,false);
  assert.equal(practiceReservation(db,desktop,'reserve',later).owned,true);
  // The former owner's late release is harmless and cannot remove the new lock.
  assert.equal(practiceReservation(db,phone,'release',later).ok,false);
  assert.equal(practiceReservation(db,desktop,'status',later).owned,true);
 }finally{db.close();}
});
test('flat release ignores evidence received in the future',()=>{
 assert.equal(verifiedFlatRelease({sourceId:'one',accountId:1,contractId:'A',createdAt:0},{sourceId:'one',startedAt:200_000,receivedAt:300_000,snapshots:[{accountId:1,positions:[],orders:[],orderCoverage:'complete',error:null}]},250_000),false);
});
