import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {brotliCompress,gzip,constants} from 'node:zlib';
import type {MiddlewareHandler} from 'hono';
import {PUBLIC_DIR} from '../config';
import {preferredEncoding} from './compress-json';

// App bundles and styles (/assets/*.js, *.css). They were sent with no
// caching headers and uncompressed: a 4.8 MB app bundle on every page load.
// Now each file is compressed once per build (gzip right away, maximum
// brotli in the background) and versioned by content hash: pages link
// `?v=<hash>`, which may be cached for a year (`immutable`); any other URL
// revalidates with the ETag (cheap 304). Still behind the device gate, so
// caching is `private`. Everything else in /assets falls through to serveStatic.
// While passkey device access is enabled the device gate still sets no-store
// on every response, except these exact versioned bundle/stylesheet responses
// (public application code from the open-source build, fetched only with a
// valid device session). Data, pages and every API response stay no-store.
const br=promisify(brotliCompress),gz=promisify(gzip);
const TYPES:Record<string,string>={'.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
export const IMMUTABLE='private, max-age=31536000, immutable';
export const REVALIDATE='private, no-cache';
type Entry={mtimeMs:number;size:number;version:string;raw:Buffer;gzip?:Buffer;br?:Buffer;gzipReady?:Promise<void>;pending?:Promise<void>};
const cache=new Map<string,Entry>();
// Responses this middleware created for an exact ?v=<content hash> match.
// Identity-tracked: a header another handler sets can never qualify.
const versionedResponses=new WeakSet<Response>();
/** The device gate keeps caching only for these (see device-auth.ts). */
export function isVersionedAssetResponse(response:Response|undefined|null){return !!response&&versionedResponses.has(response)&&response.status===200&&response.headers.get('Cache-Control')===IMMUTABLE;}
function resolveAsset(root:string,urlPath:string){
 if(!/^\/assets\/[A-Za-z0-9_.\-/]+\.(js|css)$/.test(urlPath)||urlPath.includes('..'))return null;
 const file=path.resolve(root,'.'+urlPath),base=path.resolve(root,'assets')+path.sep;
 return file.startsWith(base)?file:null;
}
async function load(file:string):Promise<Entry|null>{
 let stat:fs.Stats;try{stat=await fs.promises.stat(file);}catch{return null;}
 if(!stat.isFile())return null;
 const known=cache.get(file);
 if(known&&known.mtimeMs===stat.mtimeMs&&known.size===stat.size)return known;
 const raw=await fs.promises.readFile(file);
 const entry:Entry={mtimeMs:stat.mtimeMs,size:stat.size,version:createHash('sha256').update(raw).digest('hex').slice(0,16),raw};
 cache.set(file,entry);
 entry.gzipReady=gz(raw,{level:9}).then(b=>{entry.gzip=b;},()=>{});
 entry.pending=entry.gzipReady.then(async()=>{try{entry.br=await br(raw,{params:{[constants.BROTLI_PARAM_QUALITY]:11,[constants.BROTLI_PARAM_SIZE_HINT]:raw.length}});}catch{}});
 return entry;
}
/** Content version for a page link, or null if the file is missing. */
export async function assetVersion(urlPath:string,root=PUBLIC_DIR){
 const file=resolveAsset(root,urlPath);return file?(await load(file))?.version??null:null;
}
/** Add ?v=<content hash> to this page's bundle and stylesheet links. */
export async function versionAssetLinks(html:string,root=PUBLIC_DIR){
 const urls=[...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[A-Za-z0-9_.\-/]+\.(?:js|css))"/g)].map(m=>m[1]))];
 let out=html;
 for(const url of urls){const v=await assetVersion(url,root);if(v)out=out.split('"'+url+'"').join('"'+url+'?v='+v+'"');}
 return out;
}
/** Compress every bundle and stylesheet ahead of the first page load. */
export async function warmStaticAssets(root=PUBLIC_DIR){
 const dir=path.join(root,'assets');let names:string[]=[];
 try{names=await fs.promises.readdir(dir);}catch{return;}
 await Promise.all(names.filter(n=>/\.(js|css)$/.test(n)).map(async n=>{const e=await load(path.join(dir,n));await e?.pending;}));
}
export function staticAssets(root=PUBLIC_DIR):MiddlewareHandler{
 return async(c,next)=>{
  if(c.req.method!=='GET'&&c.req.method!=='HEAD')return next();
  const file=resolveAsset(root,c.req.path);
  if(!file)return next();
  const entry=await load(file);
  if(!entry)return next();
  const etag='W/"'+entry.version+'"',versioned=c.req.query('v')===entry.version;
  const headers:Record<string,string>={'Content-Type':TYPES[path.extname(file)],'ETag':etag,'Vary':'Accept-Encoding','Cache-Control':versioned?IMMUTABLE:REVALIDATE,'X-Content-Type-Options':'nosniff'};
  if((c.req.header('If-None-Match')??'').split(',').map(s=>s.trim()).includes(etag))return new Response(null,{status:304,headers});
  const encoding=preferredEncoding(c.req.header('Accept-Encoding'));
  // Right after a start or rebuild, wait briefly for gzip (~0.3 s for 4.8 MB) instead of sending the raw file.
  if(encoding&&!entry.gzip&&!entry.br)await Promise.race([entry.gzipReady,new Promise(r=>setTimeout(r,2000))]);
  // Before maximum brotli is ready, gzip; before gzip is ready, the file as is.
  const body=encoding==='br'&&entry.br?entry.br:encoding&&entry.gzip?entry.gzip:entry.raw;
  if(body!==entry.raw)headers['Content-Encoding']=body===entry.br?'br':'gzip';
  headers['Content-Length']=String(body.length);
  const response=new Response(c.req.method==='HEAD'?null:new Uint8Array(body),{status:200,headers});
  if(versioned)versionedResponses.add(response);
  return response;
 };
}
