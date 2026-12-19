import {test} from 'node:test';
import assert from 'node:assert/strict';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {Hono} from 'hono';
import {streamSSE} from 'hono/streaming';
import {compressJson,preferredEncoding} from './compress-json';

const big={history:Array.from({length:500},(_,i)=>({id:i,price:2000+i%7,side:i%2,creationTimestamp:'2026-12-19T10:00:00.000Z'}))};
function app(){
 const a=new Hono();a.use('/api/*',compressJson);
 a.post('/api/big',c=>{c.header('X-RR-Handler-Ms','1');return c.json(big);});
 a.post('/api/small',c=>c.json({ok:true}));
 a.post('/api/error',c=>c.json(big,409));
 a.post('/api/sse',c=>streamSSE(c,async s=>{await s.writeSSE({data:JSON.stringify(big)});}));
 return a;
}
const post=(path:string,encoding?:string)=>app().request(path,{method:'POST',headers:encoding?{'Accept-Encoding':encoding}:{}});

test('large JSON is brotli-compressed and decodes to the identical body',async()=>{
 const res=await post('/api/big','gzip, deflate, br');
 assert.equal(res.headers.get('Content-Encoding'),'br');
 assert.match(res.headers.get('Vary')??'',/Accept-Encoding/);
 assert.equal(res.headers.get('X-RR-Handler-Ms'),'1');
 const raw=Buffer.from(await res.arrayBuffer());
 assert.deepEqual(JSON.parse(brotliDecompressSync(raw).toString()),big);
 assert.ok(raw.length*10<Buffer.byteLength(JSON.stringify(big)));
});
test('gzip when brotli is not offered; status is kept',async()=>{
 const res=await app().request('/api/error',{method:'POST',headers:{'Accept-Encoding':'gzip'}});
 assert.equal(res.status,409);assert.equal(res.headers.get('Content-Encoding'),'gzip');
 assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()),big);
});
test('no compression without Accept-Encoding, for small bodies, or for event streams',async()=>{
 const plain=await post('/api/big');
 assert.equal(plain.headers.get('Content-Encoding'),null);assert.deepEqual(await plain.json(),big);
 const small=await post('/api/small','br');
 assert.equal(small.headers.get('Content-Encoding'),null);assert.deepEqual(await small.json(),{ok:true});
 const sse=await post('/api/sse','br');
 assert.equal(sse.headers.get('Content-Encoding'),null);assert.match(await sse.text(),/data: /);
});
test('Accept-Encoding parsing honours q=0 and wildcards',()=>{
 assert.equal(preferredEncoding('br;q=0, gzip'),'gzip');
 assert.equal(preferredEncoding('identity'),null);
 assert.equal(preferredEncoding('*'),'br');
 assert.equal(preferredEncoding('gzip;q=0.5, br;q=0'),'gzip');
 assert.equal(preferredEncoding(undefined),null);
});
