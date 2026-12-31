import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {ProjectXDayChanges} from './ProjectXDayChanges';
const MGC='CON.F.US.MGC.G27',ES='CON.F.US.EP.H27',ms=(s:string)=>Date.parse(s);
const fixture=()=>{
 const db=new Database(':memory:');db.pragma('foreign_keys=ON');
 const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');
 db.exec(schema);db.exec(schema);
 db.exec("INSERT INTO profiles(id,email,password_hash) VALUES('a','a@test.invalid','fixture'); INSERT INTO broker_connections(id,owner,broker) VALUES('one','a','projectx'),('two','a','projectx');");
 return db;
};
const quote=(contractId:string,at:number,price:number,previousClose?:number)=>({kind:'data' as const,contractId,trades:[],quote:{ms:at,price,...(previousClose===undefined?{}:{previousClose})}});
test('keeps the last price and reference of the session, also after a restart, and ignores quotes after the close',()=>{
 const db=fixture(),now=()=>ms('2027-01-01T00:00:00Z'),days=new ProjectXDayChanges(db,now);
 try{
  const t=ms('2026-12-31T21:50:00Z');
  days.observe('one',quote(MGC,t,3588,3533.5));
  days.observe('one',quote(MGC,t+1000,3588.5));
  days.observe('one',{kind:'data',contractId:MGC,trades:[{ms:t+2000,price:3589,volume:1}]});
  days.observe('one',quote(MGC,t+500,1));
  days.observe('one',quote(MGC,ms('2026-12-31T22:00:05Z'),3589,3589));
  days.observe('one',quote(ES,t,7000,6900));
  days.close();
  const restarted=new ProjectXDayChanges(db,now),rows=restarted.read('one');
  assert.deepEqual(rows.find(r=>r.contractId===MGC),{contractId:MGC,previousClose:3533.5,referenceMs:t,price:3589,priceMs:t+2000});
  assert.equal(rows.find(r=>r.contractId===ES)?.previousClose,6900);
  assert.deepEqual(restarted.read('two'),[]);
  db.prepare("DELETE FROM broker_connections WHERE id='one'").run();
  assert.deepEqual(restarted.read('one'),[]);
  restarted.observe('one',quote(MGC,t+3000,3590,3533.5));assert.deepEqual(restarted.read('one'),[]);
 }finally{days.close();db.close();}
});
test('a new session never pairs its price with the previous reference',()=>{
 const db=fixture(),days=new ProjectXDayChanges(db,()=>ms('2026-12-11T00:00:00Z'));
 try{
  const first=ms('2026-12-09T21:00:00Z'),next=ms('2026-12-09T23:00:01Z');
  days.observe('one',quote(MGC,first,103,100));days.observe('one',quote(MGC,next,104));
  days.save();assert.deepEqual(days.read('one'),[]);
  days.observe('one',quote(MGC,next+1000,105,103));
  assert.deepEqual(days.read('one'),[{contractId:MGC,previousClose:103,referenceMs:next+1000,price:105,priceMs:next+1000}]);
 }finally{days.close();db.close();}
});
