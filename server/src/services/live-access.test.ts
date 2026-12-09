import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { validLiveOrigin, verifyLiveAccess, readLiveAccessDigest,issueTrustedLiveSession,verifyTrustedLiveSession,verifyLiveAuthorization,verifyDeviceCredentialAccess,issueTradingLiveSession,tradingLiveExpiry,LIVE_TRADING_SECONDS,LIVE_TRUST_SECONDS } from './live-access';

test('Live token access requires same-origin HTTPS or explicit loopback', () => {
  assert.equal(validLiveOrigin('http://localhost:8459','localhost:8459','same-origin'), true);
  assert.equal(validLiveOrigin('https://rr.example','rr.example','same-origin'), true);
  assert.equal(validLiveOrigin('http://rrmetrics.babylon.home','rrmetrics.babylon.home'), false);
  assert.equal(validLiveOrigin('https://other.example','rr.example'), false);
  assert.equal(validLiveOrigin('https://rr.example','rr.example','cross-site'), false);
  assert.equal(validLiveOrigin(undefined,'localhost:8459'), false);
  assert.equal(validLiveOrigin('http://localhost.evil:8459','localhost.evil:8459'), false);
  assert.equal(validLiveOrigin('https://rr.example/path','rr.example'), false);
});
test('Live key is checked against only a strong digest and rejects malformed or missing keys', () => {
  const key='a'.repeat(64),digest=createHash('sha256').update(key).digest('hex');
  assert.equal(verifyLiveAccess(key,digest),true);
  assert.equal(verifyLiveAccess('b'.repeat(64),digest),false);
  assert.equal(verifyLiveAccess('a',digest),false);
  assert.equal(verifyLiveAccess(key,null),false);
  assert.equal(verifyLiveAccess(key,'not-hex'),false);
});
test('Live key file must exist, contain a digest and be private; rotation and disabling are read immediately', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rr-live-')),file=path.join(dir,'key');
  try{
    assert.equal(readLiveAccessDigest(file),null);
    fs.writeFileSync(file,'a'.repeat(64),{mode:0o600});
    assert.equal(readLiveAccessDigest(file),'a'.repeat(64));
    fs.writeFileSync(file,'b'.repeat(64));
    assert.equal(readLiveAccessDigest(file),'b'.repeat(64));
    fs.chmodSync(file,0o644);
    assert.equal(readLiveAccessDigest(file),null);
    fs.rmSync(file);
    assert.equal(readLiveAccessDigest(file),null);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('trusted device proof is owner-bound, expires and is revoked by key rotation',()=>{
 const key='a'.repeat(64),digest=createHash('sha256').update(key).digest('hex'),now=Date.now();
 const proof=issueTrustedLiveSession(digest,'owner',now);
 assert.equal(verifyTrustedLiveSession(proof,digest,'owner',now),true);
 assert.equal(verifyTrustedLiveSession(proof,digest,'different',now),false);
 assert.equal(verifyTrustedLiveSession(proof,'b'.repeat(64),'owner',now),false);
 assert.equal(verifyTrustedLiveSession(proof,null,'owner',now),false);
 assert.equal(verifyTrustedLiveSession(proof,digest,'owner',now+LIVE_TRUST_SECONDS*1000),false);
 assert.equal(verifyTrustedLiveSession(proof.slice(0,-1)+'x',digest,'owner',now),false);
 assert.equal(verifyLiveAuthorization('wrong',proof,digest,'owner'),false);
 assert.equal(verifyLiveAuthorization(undefined,proof,digest,'owner'),true);
});

test('unified unlock grants distinct short-lived trading proof, never legacy cookie alone',()=>{
 const key='a'.repeat(64),digest=createHash('sha256').update(key).digest('hex'),proof=issueTrustedLiveSession(digest,'owner'),trading=issueTradingLiveSession(digest,'owner');
 const origin='https://rr.example',host='rr.example';
 assert.equal(verifyDeviceCredentialAccess(proof,trading,digest,'owner',origin,host,'same-origin'),true);
 for(const args of [[undefined,trading,digest,'owner',origin,host,'same-origin'],[proof,undefined,digest,'owner',origin,host,'same-origin'],[proof,proof,digest,'owner',origin,host,'same-origin'],[trading,trading,digest,'owner',origin,host,'same-origin'],[proof,trading,digest,'other',origin,host,'same-origin'],[proof,trading,digest,'owner',origin,host,undefined],[proof,trading,digest,'owner',origin,host,'cross-site'],[proof,trading,digest,'owner','http://localhost','localhost','same-origin'],[proof,trading,'b'.repeat(64),'owner',origin,host,'same-origin']]){
  assert.equal(verifyDeviceCredentialAccess(...args as [unknown,unknown,string|null,string,string|undefined,string|undefined,string|undefined]),false);
 }
 const now=Date.now(),grant=issueTradingLiveSession(digest,'owner',now);
 assert.equal(tradingLiveExpiry(grant,digest,'owner',now),(Math.floor(now/1000)+LIVE_TRADING_SECONDS)*1000);
 assert.equal(tradingLiveExpiry(grant,digest,'owner',now+LIVE_TRADING_SECONDS*1000),null);
 assert.equal(tradingLiveExpiry(proof,digest,'owner',now),null);
 assert.equal(tradingLiveExpiry(grant,null,'owner',now),null);
});
