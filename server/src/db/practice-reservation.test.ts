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
