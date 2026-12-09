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
serve({
  fetch: request => app.fetch(request, env),
  hostname: '127.0.0.1', port: 0,
  createServer,
  serverOptions: {
    key: fs.readFileSync(process.env.RR_AUTH_FIXTURE_DIR + '/fixture.key'),
    cert: fs.readFileSync(process.env.RR_AUTH_FIXTURE_DIR + '/fixture.crt'),
  },
}, info => {
  process.env.RR_DEVICE_ORIGIN = 'https://localhost:' + info.port;
  console.log('AUTH_FIXTURE_PORT ' + info.port);
});
