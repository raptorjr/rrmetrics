// Run only against an isolated temporary SQLite database and virtual WebAuthn
// authenticator. No real devices, broker credentials, or provider requests.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

async function fixturePort(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Isolated HTTPS fixture startup timed out')), 20000);
    child.stdout.on('data', data => {
      output += data.toString();
      const port = output.match(/AUTH_FIXTURE_PORT (\d+)/);
      if (port) { clearTimeout(timer); resolve(Number(port[1])); }
    });
    child.on('exit', code => { clearTimeout(timer); reject(Error('Fixture exited: ' + code)); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
  });
}
async function main() {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'rr-auth-fixture-'));
  let browser, child;
  try {
    const key = 'a'.repeat(64); // synthetic, not an actual administrator key
    await fs.writeFile(path.join(dir, 'live-access.sha256'), createHash('sha256').update(key).digest('hex') + '\n', {mode: 0o600});
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
      '-addext','subjectAltName=DNS:localhost','-keyout',path.join(dir,'fixture.key'),'-out',path.join(dir,'fixture.crt')], {stdio:'ignore'});
    child = spawn(process.execPath, ['--import','tsx','scripts/device-auth-fixture-server.ts'], {
      env: {...process.env, DATA_DIR: dir, RR_AUTH_FIXTURE_DIR: dir}, stdio:['ignore','pipe','inherit'],
    });
    const port = await fixturePort(child), origin = 'https://localhost:' + port;
    browser = await chromium.launch({
      ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH}:{}),
      args: ['--ignore-certificate-errors'],
    });
    const ctx = await browser.newContext({ignoreHTTPSErrors:true, viewport:{width:900,height:720}});
    const outside = await browser.newContext({ignoreHTTPSErrors:true});
    for(const context of [ctx,outside]) {
      await context.route('**/*', route => new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    }
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {options:{
      protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true,
      isUserVerified:true, automaticPresenceSimulation:true,
    }});
    const post = (page, action, body={}) => page.evaluate(async ({action,body}) => {
      const response=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      return {status:response.status, data:await response.json().catch(()=>null)};
    }, {action,body});
    await page.goto(origin+'/device-access');
    await page.getByText('Passkey protection is not enabled yet.').waitFor();
    await page.getByLabel('Passkey name').fill('Virtual desktop');
    await page.getByLabel('RR administrator access key').fill(key);
    await page.getByRole('button',{name:'Create passkey',exact:true}).click();
    await page.waitForURL(origin+'/trades',{timeout:20000});
    assert.equal((await post(page,'device/status')).data.authenticated,true);
    assert.equal((await post(page,'live/trading-authorization')).status,200);
    const cookies=await ctx.cookies();
    const session=cookies.find(c=>c.name==='__Host-rr_device');
    assert.ok(session?.httpOnly&&session.secure&&session.path==='/'&&session.sameSite==='Lax');
    const outsider=await outside.newPage();
    await outsider.goto(origin+'/trades');
    await outsider.waitForURL(origin+'/device-access');
    await outsider.getByRole('button',{name:'Unlock with passkey'}).waitFor();
    assert.equal((await post(outsider,'live/trading-authorization')).status,401);
    const oldCookie=session.value;
    await page.goto(origin+'/device-access');
    await page.locator('#device-list li').filter({hasText:'Virtual desktop (current)'}).waitFor();
    await page.getByRole('button',{name:'Lock RR Metrics'}).click();
    await page.getByRole('button',{name:'Unlock with passkey'}).waitFor();
    assert.equal((await post(page,'live/trading-authorization')).status,401);
    await outside.addCookies([{name:'__Host-rr_device',value:oldCookie,domain:'localhost',path:'/',httpOnly:true,secure:true,sameSite:'Lax'}]);
    assert.equal((await post(outsider,'live/trading-authorization')).status,401);
    await page.getByRole('button',{name:'Unlock with passkey'}).click();
    await page.waitForURL(origin+'/trades',{timeout:20000});
    assert.equal((await post(page,'live/trading-authorization')).status,200);
    await page.goto(origin+'/device-access');
    await page.locator('#device-list li').filter({hasText:'Virtual desktop (current)'}).waitFor();
    await page.getByRole('button',{name:'Revoke',exact:true}).click();
    await page.getByText(/This is your last passkey/).waitFor();
    await page.getByRole('button',{name:'Revoke passkey',exact:true}).click();
    await page.getByText('RR Metrics is locked.',{exact:true}).waitFor();
    const locked=await post(page,'device/status');
    assert.equal(locked.data.enabled,true);
    assert.equal(locked.data.authenticated,false);
    assert.equal((await post(page,'live/trading-authorization')).status,401);
    console.log('Virtual WebAuthn enrollment, login, logout, Live grant and last-credential revocation verified.');
  } finally {
    await browser?.close();
    if(child && child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve));}
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
