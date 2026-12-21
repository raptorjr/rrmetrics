import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {Hono} from 'hono';
import {staticAssets,versionAssetLinks,warmStaticAssets,assetVersion,IMMUTABLE,REVALIDATE} from './static-assets';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'rr-static-'));fs.mkdirSync(path.join(root,'assets'));
 const js=Array.from({length:4000},(_,i)=>'function f'+i+'(a){return a*'+i+'+"'+(i%97).toString(36)+'";}').join('\n');
 fs.writeFileSync(path.join(root,'assets','appBundle.js'),js);fs.writeFileSync(path.join(root,'assets','app.css'),'body{color:red}'.repeat(200));
 fs.writeFileSync(path.join(root,'assets','note.txt'),'plain');
 const app=new Hono();app.use('/assets/*',staticAssets(root));app.get('*',c=>c.text('fallthrough',404));
 return {root,js,app};
}
test('versioned bundle is cached immutably, unversioned revalidates, both carry an ETag',async()=>{
 const {root,app}=fixture();
 const v=await assetVersion('/assets/appBundle.js',root);assert.match(v!,/^[0-9a-f]{16}$/);
 const pinned=await app.request('/assets/appBundle.js?v='+v);
 assert.equal(pinned.status,200);assert.equal(pinned.headers.get('Cache-Control'),IMMUTABLE);assert.equal(pinned.headers.get('ETag'),'W/"'+v+'"');
 assert.match(pinned.headers.get('Content-Type')!,/javascript/);
 const plain=await app.request('/assets/appBundle.js');assert.equal(plain.headers.get('Cache-Control'),REVALIDATE);
 const stale=await app.request('/assets/appBundle.js?v=0000000000000000');assert.equal(stale.headers.get('Cache-Control'),REVALIDATE,'old version link never becomes immutable');
});
test('If-None-Match answers 304 without a body',async()=>{
 const {root,app}=fixture();const v=await assetVersion('/assets/app.css',root);
 const res=await app.request('/assets/app.css',{headers:{'If-None-Match':'W/"'+v+'"'}});
 assert.equal(res.status,304);assert.equal((await res.arrayBuffer()).byteLength,0);
});
test('brotli once warm, gzip without brotli, raw without Accept-Encoding; bodies decode identically',async()=>{
 const {root,js,app}=fixture();await warmStaticAssets(root);
 const b=await app.request('/assets/appBundle.js',{headers:{'Accept-Encoding':'gzip, br'}});
 assert.equal(b.headers.get('Content-Encoding'),'br');const bb=Buffer.from(await b.arrayBuffer());
 assert.equal(brotliDecompressSync(bb).toString(),js);assert.ok(bb.length*4<js.length);assert.equal(b.headers.get('Content-Length'),String(bb.length));
 const g=await app.request('/assets/appBundle.js',{headers:{'Accept-Encoding':'gzip'}});
 assert.equal(g.headers.get('Content-Encoding'),'gzip');assert.equal(gunzipSync(Buffer.from(await g.arrayBuffer())).toString(),js);
 const r=await app.request('/assets/appBundle.js');assert.equal(r.headers.get('Content-Encoding'),null);assert.equal(await r.text(),js);
 const h=await app.request('/assets/appBundle.js',{method:'HEAD',headers:{'Accept-Encoding':'br'}});assert.equal(h.status,200);assert.equal((await h.arrayBuffer()).byteLength,0);
});
test('a rebuilt file gets a new version; other files and traversal fall through',async()=>{
 const {root,app}=fixture();const before=await assetVersion('/assets/app.css',root);
 await new Promise(r=>setTimeout(r,20));fs.writeFileSync(path.join(root,'assets','app.css'),'body{color:blue}');
 const after=await assetVersion('/assets/app.css',root);assert.notEqual(after,before);
 for(const p of ['/assets/note.txt','/assets/../package.json','/assets/missing.js','/assets/%2e%2e/x.js'])assert.equal((await app.request(p)).status,404,p);
});
test('page links get the content version, other links are untouched',async()=>{
 const {root}=fixture();const v=await assetVersion('/assets/appBundle.js',root),c=await assetVersion('/assets/app.css',root);
 const html='<link rel="stylesheet" href="/assets/app.css"/><link rel="icon" href="/assets/img/logo.svg"/><script id="rr-app-bundle" src="/assets/appBundle.js" defer></script><script src="/assets/missing.js"></script>';
 const out=await versionAssetLinks(html,root);
 assert.ok(out.includes('href="/assets/app.css?v='+c+'"'));assert.ok(out.includes('src="/assets/appBundle.js?v='+v+'"'));
 assert.ok(out.includes('href="/assets/img/logo.svg"'));assert.ok(out.includes('src="/assets/missing.js"'));
});
