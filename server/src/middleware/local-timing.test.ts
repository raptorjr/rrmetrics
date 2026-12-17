import {test} from 'node:test';import assert from 'node:assert/strict';import {Hono} from 'hono';import type {Env,AuthContext} from '../bindings';import {localTiming} from './local-timing';
test('timing isolates auth and handler, leaves denied requests denied, and excludes unrelated routes',async()=>{
 let at=0,denied=false;const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
 app.use('*',localTiming('X-RR-Server-Ms',()=>at));app.use('*',async(c,next)=>{at+=5;if(denied)return c.json({error:'denied'},403);await next();});
 app.use('*',localTiming('X-RR-Handler-Ms',()=>at));app.post('/api/live/practice-reservation',c=>{at+=2;return c.json({ok:true});});app.post('/other',c=>c.json({}));
 const response=await app.request('/api/live/practice-reservation',{method:'POST'});assert.equal(response.status,200);assert.equal(response.headers.get('X-RR-Server-Ms'),'7.000');assert.equal(response.headers.get('X-RR-Handler-Ms'),'2.000');
 denied=true;const no=await app.request('/api/live/practice-reservation',{method:'POST'});assert.equal(no.status,403);assert.equal(no.headers.get('X-RR-Server-Ms'),'5.000');assert.equal(no.headers.get('X-RR-Handler-Ms'),null);
 denied=false;const other=await app.request('/other',{method:'POST'});assert.equal(other.headers.get('X-RR-Server-Ms'),null);assert.equal(other.headers.get('X-RR-Handler-Ms'),null);
});
