// Isolated HTTPS fixture: the normal app with a temporary database but no
// broker scheduler, archive collector, or real provider credentials.
import { serve } from '@hono/node-server';
import { createServer } from 'node:https';
import fs from 'node:fs';
import app from '../server/src/index';
import { getEnv, ensureDataDirs } from '../server/src/config';
import { initDb } from '../server/src/db/connection';

if (!process.env.RR_AUTH_FIXTURE_DIR || process.env.DATA_DIR !== process.env.RR_AUTH_FIXTURE_DIR)
  throw new Error('Temporary fixture data directory required');
ensureDataDirs();
initDb();
const env = getEnv();
// The only outbound push in this isolated fixture targets an invented
// subscription. Never send it to a real external push provider.
const originalFetch=globalThis.fetch;
globalThis.fetch=async (input,init)=>{
  if(input==='https://fcm.googleapis.com/fcm/send/rr-notification-fixture'){
    const headers=new Headers(init?.headers);
    if(init?.method!=='POST'||init.redirect!=='error'||headers.get('content-encoding')!=='aes128gcm'||!headers.get('authorization')||!init.body)throw Error('Invalid fixture push request');
    return new Response(null,{status:201});
  }
  return originalFetch(input,init);
};
serve({
  fetch: request => app.fetch(request, env),
  hostname: '127.0.0.1', port: Number(process.env.RR_AUTH_FIXTURE_PORT||0),
  createServer,
  serverOptions: {
    key: fs.readFileSync(process.env.RR_AUTH_FIXTURE_DIR + '/fixture.key'),
    cert: fs.readFileSync(process.env.RR_AUTH_FIXTURE_DIR + '/fixture.crt'),
  },
}, info => {
  process.env.RR_DEVICE_ORIGIN = 'https://localhost:' + info.port;
  console.log('AUTH_FIXTURE_PORT ' + info.port);
});
