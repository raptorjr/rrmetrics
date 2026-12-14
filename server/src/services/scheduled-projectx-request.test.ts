import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { createScheduledProjectXSyncRequest, consumeScheduledProjectXSyncRequest } from './scheduled-projectx-request';

test('only original in-process request gets one narrowly scoped scheduler authorization', async () => {
  const original = createScheduledProjectXSyncRequest('connection-1');
  assert.equal(original.method, 'POST');
  assert.equal(original.url, 'http://localhost/api/projectx/sync');
  const copy = original.clone();
  assert.equal(consumeScheduledProjectXSyncRequest(copy), false);
  assert.equal(consumeScheduledProjectXSyncRequest(new Request(original.url, {
    method: 'POST', headers: { 'X-RR-Internal': 'true', 'Content-Type': 'application/json' },
    body: JSON.stringify({ connectionId: 'connection-1' }),
  })), false);
  assert.deepEqual(await copy.json(), { connectionId: 'connection-1' });

  const app = new Hono();
  app.post('/api/projectx/sync', async c => {
    if (!consumeScheduledProjectXSyncRequest(c.req.raw)) return c.json({ error: 'not internal' }, 401);
    return c.json(await c.req.json());
  });
  const accepted = await app.fetch(original);
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { connectionId: 'connection-1' });
  assert.equal((await app.fetch(original)).status, 401);
  assert.equal((await app.fetch(new Request(original.url, { method: 'POST' }))).status, 401);
});

test('scheduled request preserves abort propagation', () => {
  const controller = new AbortController();
  const request = createScheduledProjectXSyncRequest('connection-1', controller.signal);
  assert.equal(request.signal.aborted, false);
  controller.abort();
  assert.equal(request.signal.aborted, true);
});

test('internal recovery can request full reconciliation without a new endpoint',async()=>{
 const request=createScheduledProjectXSyncRequest('fixture',undefined,{fullHistory:true});
 assert.ok(consumeScheduledProjectXSyncRequest(request));
 assert.deepEqual(await request.json(),{connectionId:'fixture',fullHistory:true});
});

test('event-triggered imports can refuse credential renewal',async()=>{
 const request=createScheduledProjectXSyncRequest('fixture',undefined,{eventTriggered:true});
 assert.ok(consumeScheduledProjectXSyncRequest(request));
 assert.deepEqual(await request.json(),{connectionId:'fixture',eventTriggered:true});
});
