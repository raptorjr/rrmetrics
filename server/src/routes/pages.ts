import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env } from '../bindings';
import { PUBLIC_DIR } from '../config';
import { versionAssetLinks } from '../middleware/static-assets';

type HonoEnv = {
  Bindings: Env;
};

const pages = new Hono<HonoEnv>();

/** Serve a static HTML page from the public/ directory */
async function servePage(filename: string): Promise<string> {
  // Content-versioned bundle links let the browser cache the app between visits.
  return versionAssetLinks(await fs.promises.readFile(path.join(PUBLIC_DIR, filename), 'utf8'), PUBLIC_DIR);
}

// Single-user local app: the journal is the home page, no login/auth pages.
pages.get('/device-access', async c => {
  c.header('Cache-Control', 'no-store, private, max-age=0');
  c.header('Referrer-Policy', 'no-referrer');
  return c.html(await servePage('device-access.html'));
});
pages.get('/', (c) => c.redirect('/trades'));
pages.get('/trades', async (c) => {
  // Always revalidate the page itself so a new release's bundle links are picked up.
  c.header('Cache-Control', 'private, no-cache');
  return c.html(await servePage('trades.html'));
});

export default pages;
