import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { validLiveOrigin, verifyLiveAccess, readLiveAccessDigest } from './live-access';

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
