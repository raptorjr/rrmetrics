import {promisify} from 'node:util';
import {brotliCompress,gzip,constants} from 'node:zlib';
import type {MiddlewareHandler} from 'hono';

// Compress JSON API responses on the wire. Live account payloads repeat the
// same trade history several times and are resent every few seconds; brotli
// shrinks a 326 KB payload to ~4 KB. The decoded body is byte-for-byte the
// same, so no client logic changes. Never touches event streams (SSE would
// be buffered), WebSocket upgrades, already-encoded or small responses.
const br=promisify(brotliCompress),gz=promisify(gzip);
export const COMPRESS_MIN_BYTES=1024;
export function preferredEncoding(header:string|undefined):'br'|'gzip'|null{
 const offered=new Map<string,number>();
 for(const part of (header??'').toLowerCase().split(',')){
  const [name,...params]=part.trim().split(';');if(!name)continue;
  const q=params.map(p=>p.trim()).find(p=>p.startsWith('q='));
  offered.set(name,q?Number(q.slice(2)):1);
 }
 const ok=(n:string)=>{const q=offered.get(n)??offered.get('*');return q!==undefined&&Number.isFinite(q)&&q>0;};
 return ok('br')?'br':ok('gzip')?'gzip':null;
}
export const compressJson:MiddlewareHandler=async(c,next)=>{
 await next();
 const res=c.res,type=res.headers.get('Content-Type')??'';
 if(!res.body||res.headers.has('Content-Encoding')||!/^application\/json\b/i.test(type)||res.status===204||res.status===304)return;
 const encoding=preferredEncoding(c.req.header('Accept-Encoding'));
 if(!encoding)return;
 const body=Buffer.from(await res.arrayBuffer());
 const headers=new Headers(res.headers);
 headers.append('Vary','Accept-Encoding');
 if(body.length<COMPRESS_MIN_BYTES){c.res=new Response(body,{status:res.status,statusText:res.statusText,headers});return;}
 // Low brotli quality: frequent, latency-sensitive responses, still ~80x on repeated JSON.
 const packed=encoding==='br'?await br(body,{params:{[constants.BROTLI_PARAM_QUALITY]:4,[constants.BROTLI_PARAM_SIZE_HINT]:body.length}}):await gz(body,{level:6});
 headers.set('Content-Encoding',encoding);headers.delete('Content-Length');
 c.res=new Response(packed,{status:res.status,statusText:res.statusText,headers});
};
