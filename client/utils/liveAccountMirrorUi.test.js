const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('Live defaults to account-only monitor; selection never authenticates and monitor excludes experimental chart sessions',()=>{
 const page=read('../components/pages/LivePage.jsx'),mirror=read('../components/pages/LiveAccountMirror.jsx');
 assert.match(page,/useState\('mirror'\)/);
 assert.match(page,/mirrorActive&&id!=='mirror'/);
 assert.match(page,/feedActive&&id==='mirror'/);
 assert.match(mirror,/liveRequest\('mirror',access.current,\{connectionId:s.id\}/);
 assert.doesNotMatch(mirror,/liveRequest\('session'|startMarketSession|startDemoSession|new WebSocket/);
 assert.match(mirror,/readMirrorEvents\(access.current,s.id,controller.signal/);
 assert.match(mirror,/liveRequest\('mirror-settings'/);
 assert.match(mirror,/if\(\[401,403,404\]\.includes\(e.status\)\)\{stop\(\)/);
 assert.match(mirror,/onClick=\{\(\)=>setSelected\(String\(a.id\)\)\}/);
});
