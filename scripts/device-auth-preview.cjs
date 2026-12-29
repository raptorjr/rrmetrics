// Run only against an isolated temporary SQLite database and virtual WebAuthn
// authenticator. No real devices, broker credentials, or provider requests.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { createHash,createECDH,randomBytes } = require('node:crypto');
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
    const launchFixture=(port=0)=>spawn(process.execPath, ['--import','tsx','scripts/device-auth-fixture-server.ts'], {
      env: {...process.env, DATA_DIR: dir, RR_AUTH_FIXTURE_DIR: dir, RR_AUTH_FIXTURE_PORT:String(port)}, stdio:['ignore','pipe','inherit'],
    });
    child=launchFixture();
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
    // Real built HTML must stay useful without the bundle, on a startup
    // exception, and when React cannot render. All use the same valid
    // session; recovery must neither sign out nor change stored preferences.
    const startupPage=await ctx.newPage();
    await startupPage.setViewportSize({width:393,height:852});
    await startupPage.route('**/assets/appBundle.js*',route=>route.abort());
    await startupPage.goto(origin+'/trades');
    await startupPage.locator('#rr-startup[data-startup-code="RR-BOOT-ASSET"]').waitFor();
    assert.equal(await startupPage.getByRole('link',{name:'Open dashboard',exact:true}).isVisible(),true);
    assert.equal(await startupPage.getByRole('link',{name:'Device access',exact:true}).isVisible(),true);
    assert.equal((await post(startupPage,'device/status')).data.authenticated,true);
    await startupPage.unroute('**/assets/appBundle.js*');
    await startupPage.route('**/assets/appBundle.js*',route=>route.fulfill({contentType:'application/javascript',body:'throw new Error("fixture-only startup exception")'}));
    await startupPage.getByRole('link',{name:'Reload',exact:true}).click();
    await startupPage.locator('#rr-startup[data-startup-code="RR-BOOT-SCRIPT"]').waitFor();
    assert.equal(await startupPage.locator('#rr-startup-message').textContent(),'The application could not initialize. (RR-BOOT-SCRIPT)');
    await startupPage.unroute('**/assets/appBundle.js*');
    await startupPage.getByRole('link',{name:'Reload',exact:true}).click();
    await startupPage.locator('[data-live-workspace][data-mobile-trading]').waitFor();
    await startupPage.locator('#rr-startup').waitFor({state:'hidden'});
    assert.equal((await post(startupPage,'device/status')).data.authenticated,true);
    await startupPage.close();
    const brokenRender=await ctx.newPage();
    await brokenRender.addInitScript(()=>{window.matchMedia=()=>{throw Error('fixture render failure');};});
    await brokenRender.goto(origin+'/trades');
    await brokenRender.locator('#rr-startup[data-startup-code="RR-BOOT-RENDER"],#rr-startup[data-startup-code="RR-BOOT-SCRIPT"]').waitFor();
    assert.equal(await brokenRender.getByRole('link',{name:'Reload',exact:true}).isVisible(),true);
    await brokenRender.close();
    const brokenAccess=await ctx.newPage();
    await brokenAccess.route('**/assets/deviceAccessBundle.js*',route=>route.abort());
    await brokenAccess.goto(origin+'/device-access');
    await brokenAccess.getByText(/RR-BOOT-ACCESS/).waitFor();
    assert.equal(await brokenAccess.getByRole('link',{name:'Reload device access',exact:true}).isVisible(),true);
    await brokenAccess.close();
    // Set real profile preferences; a different browser locale must not override them.
    const prefs={dateFormat:'dmy-dot',timeFormat:'24h',timeZone:'Europe/Oslo'};
    await page.evaluate(async prefs=>{
      for(const [key,value] of Object.entries(prefs)){
        const res=await fetch('/api/preferences/display',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value})});
        if(!res.ok)throw Error('Could not save fixture preference '+key);
      }
      localStorage.setItem('rrmetrics_date_format','mdy-slash');
      localStorage.setItem('rrmetrics_time_format','12h');
      localStorage.setItem('rrmetrics_time_zone','America/New_York');
    },prefs);
    // Open a phone-sized page using the real built application and its
    // existing authenticated session. No provider credentials in this fixture.
    const phone=await ctx.newPage();
    await phone.setViewportSize({width:393,height:852});
    const phoneErrors=[];phone.on('pageerror',e=>phoneErrors.push(e.message));
    // Poll from the runner. Playwright's waitForFunction evaluates its predicate
    // as a string inside the page on every retry, which the real application CSP
    // (no unsafe-eval) rejects: it only passes when the condition already holds
    // on the first check. The fixture must keep that CSP, so never use it here.
    const waitInPhone=async(predicate,arg,{timeout=12000}={})=>{
      const end=Date.now()+timeout;
      do{
        if(await phone.evaluate(predicate,arg))return;
        await new Promise(resolve=>setTimeout(resolve,80));
      }while(Date.now()<end);
      throw Error('Page condition timed out: '+String(predicate).slice(0,200));
    };
    // Skip first-run onboarding only for this layout check, retain the actual
    // profile response and all other authenticated routes.
    await phone.route('**/api/account',async route=>{
      if(route.request().method()!=='GET')return route.continue();
      // Read-only GET: retry when a reused keep-alive socket was just closed
      // by the fixture server (ECONNRESET, reported as socket hang up).
      const response=await route.fetch({maxRetries:2});
      const data=await response.json();if(data.account)data.account.onboardingCompleted=true;
      return route.fulfill({response,json:data});
    });
    await phone.goto(origin+'/trades');
    const mobileRoot=phone.locator('[data-live-workspace][data-mobile-trading]');
    await mobileRoot.waitFor();
    assert.equal(await phone.getByRole('navigation',{name:'Mobile trading navigation'}).count(),0);
    const scrollToSection=async id=>phone.locator('.rr-mobile-scroll').evaluate((root,id)=>{
      const el=root.querySelector('[data-rr-mobile-section="'+id+'"]');
      if(!el)throw Error('Missing mobile section '+id);
      root.scrollTo({top:id==='trade'?0:root.scrollTop+el.getBoundingClientRect().top-root.getBoundingClientRect().top,behavior:'instant'});
    },id);
    assert.equal(await phone.locator('[data-live-workspace][data-mobile-trading]').count(),1);
    assert.equal(await phone.getByRole('button',{name:'Toggle menu'}).count(),0);
    assert.equal(await phone.getByLabel('Provider account').count(),1);
    const compactHeader=phone.locator('.rr-live-mobile-header');
    const headerGeometry=await compactHeader.evaluate(el=>{const b=k=>el.querySelector('[data-live-header-'+k+']').getBoundingClientRect(),c=b('connections'),a=b('selector'),g=b('settings'),s=b('summary');return {aligned:Math.abs(c.top-a.top)<2&&Math.abs(a.top-g.top)<2&&c.right<=a.left&&a.right<=g.left,below:s.top>=a.bottom,fields:el.querySelectorAll('.rr-live-account-summary>div').length,overflow:el.scrollWidth>el.clientWidth+1};});
    assert.deepEqual(headerGeometry,{aligned:true,below:true,fields:3,overflow:false});
    // Measure the painted controls themselves, not merely their grid wrappers.
    const checkAccountControlGeometry=async height=>{
      const geometry=await compactHeader.evaluate(el=>{
        const nodes=[el.querySelector('[data-live-header-connections] button'),el.querySelector('[data-live-header-selector] select'),el.querySelector('[data-live-header-settings] button')];
        return nodes.map(node=>{const r=node.getBoundingClientRect(),s=getComputedStyle(node);return {top:r.top,bottom:r.bottom,height:r.height,radius:s.borderTopLeftRadius,border:s.borderTopWidth,background:s.backgroundColor,appearance:s.appearance};});
      });
      assert.equal(geometry.length,3);
      for(const g of geometry){
        assert.ok(Math.abs(g.height-height)<1,JSON.stringify(geometry));
        assert.ok(Math.abs(g.top-geometry[0].top)<1&&Math.abs(g.bottom-geometry[0].bottom)<1,JSON.stringify(geometry));
        assert.equal(g.radius,geometry[0].radius);assert.equal(g.border,geometry[0].border);assert.equal(g.background,geometry[0].background);
      }
      assert.equal(geometry[1].appearance,'none');
    };
    await checkAccountControlGeometry(44);
    // Without a chart the gear still offers what needs none. The demo and the
    // technical details wait for developer tools.
    await phone.getByRole('button',{name:'Chart options',exact:true}).click();
    const gear=phone.getByRole('dialog',{name:'Chart options',exact:true});
    await gear.getByText('The chart settings appear here when a chart is open.',{exact:true}).waitFor();
    assert.equal(await gear.getByRole('link',{name:'Open demo'}).count(),0);
    await gear.getByRole('button',{name:'Report a problem',exact:true}).click();
    const reportDialog=phone.getByRole('dialog',{name:'Report a problem',exact:true});
    {
      const [download]=await Promise.all([phone.waitForEvent('download'),reportDialog.getByRole('button',{name:'Save what just happened',exact:true}).click()]);
      assert.equal(download.suggestedFilename(),'rr-problem-report.json');
      const saved=JSON.parse(await require('node:fs/promises').readFile(await download.path(),'utf8'));
      assert.equal(saved.schema,'rr-trading-trace-v1');assert.equal(saved.recording,false);
    }
    await reportDialog.getByRole('button',{name:'Start recording',exact:true}).click();
    await reportDialog.getByRole('button',{name:'Stop recording',exact:true}).click();
    await reportDialog.getByRole('button',{name:'Save recording',exact:true}).waitFor();
    await reportDialog.getByRole('button',{name:'Back',exact:true}).click();
    await gear.getByRole('button',{name:'Close',exact:true}).click();
    const openAlertSettings=async()=>{await phone.getByRole('button',{name:'Chart options',exact:true}).click();await gear.getByRole('button',{name:'Alert settings',exact:true}).click();};
    // Stub only browser subscription provisioning; use the real service
    // worker registration, built UI, authenticated API, encryption and DB.
    // The fixture server intercepts exactly this synthetic endpoint.
    const pushKey=createECDH('prime256v1');pushKey.generateKeys();
    const mockSubscription={endpoint:'https://fcm.googleapis.com/fcm/send/rr-notification-fixture',keys:{p256dh:pushKey.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
    await phone.evaluate(value=>{
      let s=null;
      window.rrFixtureSubscribeCount=0;
      PushManager.prototype.getSubscription=async()=>s;
      PushManager.prototype.subscribe=async options=>{
        window.rrFixtureSubscribeCount++;
        if(!options.userVisibleOnly||options.applicationServerKey.byteLength!==65)throw Error('Invalid push options');
        s={endpoint:value.endpoint,options,toJSON:()=>value,unsubscribe:async()=>{s=null;return true;}};
        return s;
      };
    },mockSubscription);
    await openAlertSettings();
    const alertSettings=phone.getByRole('dialog',{name:'Alert settings',exact:true});
    await alertSettings.getByRole('button',{name:'Add this device',exact:true}).waitFor();
    await alertSettings.getByText('No TopstepX connection is enabled for Live.',{exact:true}).waitFor();
    assert.equal(await phone.evaluate(()=>window.rrFixtureSubscribeCount),0,'Must not subscribe before user gesture');
    await alertSettings.getByRole('button',{name:'Add this device',exact:true}).click();
    const device=alertSettings.locator('[data-alert-device]');
    await device.getByText('This device',{exact:true}).waitFor();
    assert.equal(await phone.evaluate(()=>window.rrFixtureSubscribeCount),1);
    await device.getByRole('button',{name:/This device/}).click();
    await device.getByLabel('Device name').fill('Fixture phone');
    await device.getByRole('button',{name:'Rename',exact:true}).click();
    await device.getByText('Fixture phone',{exact:true}).waitFor();
    await alertSettings.getByRole('button',{name:'Close',exact:true}).click();
    await openAlertSettings();
    await device.getByRole('button',{name:/Fixture phone/}).click();
    await device.getByRole('button',{name:'Reconnect',exact:true}).click();
    await alertSettings.getByText(/connected again/).waitFor();
    await device.getByText('Fixture phone',{exact:true}).waitFor();
    await device.getByRole('button',{name:'Send test',exact:true}).click();
    await alertSettings.getByText(/Test sent/).waitFor();
    assert.equal(await device.getByRole('button',{name:/^Send test \(\d+s\)$/}).isDisabled(),true);
    assert.equal(await phone.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration('/'))),true);
    const sendTo=device.getByRole('checkbox',{name:'Send to Fixture phone',exact:true});
    await sendTo.click();await waitInPhone(on=>document.querySelector('[aria-label="Send to Fixture phone"]').checked===on,false);
    assert.equal((await post(phone,'notifications/status')).data.devices[0].enabled,false);
    await sendTo.click();await waitInPhone(on=>document.querySelector('[aria-label="Send to Fixture phone"]').checked===on,true);
    assert.equal((await post(phone,'notifications/status')).data.devices[0].enabled,true);
    // Seed an exact synthetic delivery into this isolated temporary DB only.
    // No token, key, scheduler or real provider socket is involved.
    const Database=require('better-sqlite3'),fixtureDb=new Database(path.join(dir,'rrmetrics.db'));
    fixtureDb.pragma('foreign_keys = ON');fixtureDb.pragma('busy_timeout = 5000');
    try{
      const owner=fixtureDb.prepare('SELECT id FROM profiles ORDER BY created_at LIMIT 1').get().id;
      fixtureDb.prepare("INSERT INTO broker_connections(id,owner,broker,label) VALUES (?,?,'projectx','Alert fixture')").run('alert-fixture',owner);
      fixtureDb.prepare("INSERT INTO projectx_connections(id,broker_connection_id) VALUES (?,?)").run('alert-fixture-px','alert-fixture');
      fixtureDb.prepare("INSERT INTO projectx_market_contracts(broker_connection_id,contract_id,market_key,name,tick_size,last_active,first_seen_ms,last_seen_ms,observation_source) VALUES (?,?,?,?,?,1,?,?,'catalogue')").run('alert-fixture','CON.F.US.MGC.G27','CON.F.US.MGC','Micro Gold',0.1,Date.now(),Date.now());
      // An alert starts its own monitoring; there is no switch to forget.
      assert.equal((await post(phone,'level-alerts/status')).data.sources[0].monitoringEnabled,false);
      const created=(await post(phone,'level-alerts/create-touch',{sourceId:'alert-fixture',contractId:'CON.F.US.MGC.G27',name:'MGC @ 100.1',level:100.1,timeframe:'1m'})).data;
      assert.equal(created.sources[0].monitoringEnabled,true);assert.equal(created.alerts[0].status,'armed');assert.equal(created.alerts[0].lastTrigger,null);
      // Four choices, off by default, saved as they are tapped.
      const messages=alertSettings.locator('[data-position-messages="alert-fixture"]');
      await messages.waitFor();
      const orders=messages.getByRole('checkbox',{name:/^Order problems/});
      assert.deepEqual(await messages.getByRole('checkbox').evaluateAll(all=>all.map(x=>x.checked)),[false,false,false,false]);
      // The explanation is behind the ?, and reading it changes nothing.
      const about=phone.getByText(/An order still working after its position is closed/);
      assert.equal(await about.count(),0);
      await messages.getByRole('button',{name:'About Order problems',exact:true}).click();
      await about.waitFor();assert.equal(await orders.isChecked(),false);
      const aboutBox=await about.boundingBox();assert.ok(aboutBox.x>=0&&aboutBox.x+aboutBox.width<=393,'The explanation must fit the phone');
      await messages.getByRole('button',{name:'About Order problems',exact:true}).click();await about.waitFor({state:'detached'});
      await orders.click();await messages.getByText(/^On ·/).waitFor();assert.equal(await orders.isChecked(),true);
      assert.equal((await post(phone,'position-monitor/status')).data.sources[0].options.orders,true);
      await orders.click();await messages.getByText(/^On ·/).waitFor({state:'detached'});
      assert.equal((await post(phone,'position-monitor/status')).data.sources[0].enabled,false);
      assert.equal(await alertSettings.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'Alert settings must fit the phone');
    }finally{
      fixtureDb.prepare("DELETE FROM broker_connections WHERE id='alert-fixture'").run();
      fixtureDb.close();
    }
    await device.getByRole('button',{name:'Remove',exact:true}).click();
    await phone.getByRole('dialog',{name:'Remove Fixture phone?'}).getByRole('button',{name:'Remove',exact:true}).click();
    await device.waitFor({state:'detached'});
    await alertSettings.getByRole('button',{name:'Close',exact:true}).click();
    const deniedPush=await outside.request.post(origin+'/api/notifications/status',{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},data:{}});
    assert.equal(deniedPush.status(),401);
    for(const [label,section] of [['Positions','positions'],['History','history'],['Stats','stats'],['Trade','trade']]){
      await scrollToSection(section);
      await phone.locator('[data-rr-mobile-section="'+section+'"]').waitFor({state:'visible'});
      const scrolled=await phone.locator('.rr-mobile-scroll').evaluate((root,id)=>{
        const rect=root.getBoundingClientRect(),target=root.querySelector('[data-rr-mobile-section="'+id+'"]').getBoundingClientRect();
        return target.bottom>rect.top&&target.top<rect.bottom;
      },section);
      assert.ok(scrolled,'Section not in viewport: '+section);
    }
    // One period control drives both Live statistics and the history title.
    await scrollToSection('stats');
    const statisticsPeriod=mobileRoot.getByRole('group',{name:'Statistics period',exact:true});
    const historySection=mobileRoot.locator('[data-rr-mobile-section="history"]');
    assert.equal(await statisticsPeriod.count(),1);
    assert.equal(await historySection.getByRole('group',{name:'History period',exact:true}).count(),0);
    for(const period of ['Month','Account','Today']){
      await statisticsPeriod.getByRole('button',{name:period,exact:true}).click();
      assert.equal(await statisticsPeriod.getByRole('button',{name:period,exact:true}).getAttribute('aria-pressed'),'true');
      await historySection.getByRole('heading',{name:new RegExp('^Trade history · '+period)}).waitFor();
    }
    await scrollToSection('trade');
    assert.ok(await phone.getByLabel('Order type',{exact:true}).isDisabled());
    const overflow=await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    assert.equal(overflow,false);
    // Nothing behind the pinned phone workspace may be left to slide.
    const pageSlide=await phone.evaluate(()=>({page:document.documentElement.scrollHeight-innerHeight,main:document.querySelector('main').getBoundingClientRect().height,lock:getComputedStyle(document.documentElement).overflowY}));
    assert.ok(pageSlide.page<=0&&pageSlide.main<100&&pageSlide.lock==='hidden',JSON.stringify(pageSlide));
    await phone.setViewportSize({width:852,height:393});
    assert.equal(await phone.locator('[data-mobile-trading]').count(),1,'Rotation must not remount into desktop');
    const oneRow=await compactHeader.evaluate(el=>{const a=el.querySelector('[data-live-header-selector]').getBoundingClientRect(),s=el.querySelector('[data-live-header-summary]').getBoundingClientRect(),g=el.querySelector('[data-live-header-settings]').getBoundingClientRect();return Math.abs((a.top+a.bottom)-(s.top+s.bottom))<3&&a.right<=s.left&&s.right<=g.left;});assert.ok(oneRow,'Landscape account summary stays on header row');
    await checkAccountControlGeometry(40);
    assert.equal(await phone.getByRole('navigation',{name:'Mobile trading navigation'}).count(),0);
    const landscapeLive=await phone.locator('.rr-mobile-scroll').evaluate(root=>{
      const chart=root.querySelector('.rr-mobile-chart').getBoundingClientRect(),ticket=root.querySelector('.rr-mobile-ticket').getBoundingClientRect(),r=root.getBoundingClientRect();
      return {chartHeight:chart.height,chartWidth:chart.width,rootHeight:r.height,sideBySide:ticket.left>=chart.right-1,visible:chart.top>=r.top-1&&chart.bottom<=r.bottom+1};
    });
    assert.ok(landscapeLive.sideBySide&&landscapeLive.visible&&landscapeLive.chartHeight>=landscapeLive.rootHeight-2&&landscapeLive.chartHeight>=210,JSON.stringify(landscapeLive));
    await scrollToSection('stats');
    await scrollToSection('trade');
    assert.equal(await phone.locator('.rr-mobile-scroll').evaluate(root=>root.scrollTop),0);
    // A resized desktop Chromium page has a fine pointer even at phone
    // dimensions. Emulate touch for the landscape cold-start assertion.
    const touch=await ctx.newCDPSession(phone);
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    assert.equal(await phone.evaluate(()=>matchMedia('(pointer: coarse)').matches),true);
    await phone.goto(origin+'/trades?tab=live');
    await mobileRoot.waitFor();
    await phone.setViewportSize({width:393,height:852});
    await phone.goto(origin+'/trades?tab=live');
    await mobileRoot.waitFor();
    // Explicit desktop URL remains a supported escape even on touch screens.
    await phone.goto(origin+'/trades?view=desktop&tab=live');
    await phone.locator('[data-live-workspace]').waitFor();
    await phone.locator('.rr-live-desktop-header').waitFor();
    assert.equal(await phone.locator('[data-live-workspace]').getByRole('group',{name:'Statistics period',exact:true}).count(),1);
    assert.equal(await phone.locator('[data-live-workspace]').getByRole('group',{name:'History period',exact:true}).count(),0);
    await phone.getByRole('button',{name:'Live settings',exact:true}).click();
    // Nothing else is in the desktop gear, so it opens on the report itself.
    const desktopGear=phone.getByRole('dialog',{name:'Report a problem',exact:true});
    await desktopGear.getByRole('button',{name:'Save what just happened',exact:true}).waitFor();
    assert.equal(await desktopGear.getByRole('button',{name:'Back',exact:true}).count(),0);
    await desktopGear.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await phone.locator('[data-mobile-trading]').count(),0);
    await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await touch.detach();
    assert.deepEqual(phoneErrors,[]);
    // Recreate the actual authenticated Live component, not just its storage helper.
    // Obtain real authorization evidence via the browser's same-origin fetch
    // before interception. Playwright route.fetch is an API client, not a
    // browser fetch, and may omit the browser's Fetch Metadata headers.
    const realResumeConnections=await post(phone,'live/connections');
    assert.equal(realResumeConnections.status,200);
    assert.match(realResumeConnections.data.resumeScope,/^[a-f0-9]{64}$/);
    assert.equal(realResumeConnections.data.deviceAuthenticated,true);
    // All intercepted responses are fixture-only and provider calls are
    // synthetic or aborted. Real server authorization is unchanged.
    let resumeMirrorReads=0,failConnectionList=false,connectionChecks=0,failJournal=false;
    const unexpected=[];
    const fixtureAccount={id:17,name:'Recovery account',balance:12345,monitored:true,canTrade:false,simulated:true};
    const resumeRoute=async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/live/connections'){
        connectionChecks++;
        if(failConnectionList){failConnectionList=false;return route.abort();}
        return route.fulfill({status:200,json:{...realResumeConnections.data,connections:[{id:'resume-fixture',label:'Resume fixture',provider:'projectx',sessionAvailable:true,sessionVersion:'a'.repeat(64)}]}});
      }
      if(path==='/api/live/mirror'){
        resumeMirrorReads++;
        return route.fulfill({json:{accounts:[fixtureAccount],snapshots:[{accountId:17,orders:[],positions:[],error:null}],accountReceivedAt:Date.now(),nextPollMs:1000,managedVersion:'fixture-'+resumeMirrorReads,managedSnapshot:true,managedCurrent:true,sharedSnapshot:true}});
      }
      if(path.startsWith('/api/live/journal-')){
        if(failJournal)return route.abort();
        const body=route.request().postDataJSON();
        assert.equal(body.accountId,17);
        return route.fulfill({json:{...body,status:'unimported',grouped:{positions:[]},trades:[],otherExecutions:[],total:0,otherTotal:0}});
      }
      if(/order|session$|execute|practice/.test(path))unexpected.push(path);
      return route.fulfill({status:502,contentType:'application/json',body:'{}'});
    };
    await phone.route('**/api/live/**',resumeRoute);
    await phone.setViewportSize({width:393,height:852});
    await phone.goto(origin+'/trades?tab=live');
    await phone.getByRole('button',{name:'Connections',exact:true}).click();
    const resumeSwitch=phone.getByRole('switch',{name:'Connect Resume fixture'});
    await resumeSwitch.waitFor();
    await Promise.all([phone.waitForRequest(req=>new URL(req.url()).pathname==='/api/live/mirror'),resumeSwitch.click()]);
    await phone.locator('[role="switch"][aria-label="Connect Resume fixture"][aria-checked="true"]').waitFor();
    // The plug holds the connection, the accounts and the lock, nothing else.
    const plug=phone.locator('[data-connections-menu]');
    const shownAccounts=plug.getByRole('button',{name:/^Accounts shown in Live/});
    await waitInPhone(()=>[...document.querySelectorAll('[data-connections-menu] button')].some(b=>b.textContent.startsWith('Accounts shown in Live')&&!b.disabled));
    await plug.getByRole('button',{name:'Lock browser',exact:true}).waitFor();
    assert.doesNotMatch(await plug.innerText(),/Diagnostics|History collection|device check|REST monitoring/);
    if(process.env.RR_MENU_SHOTS)await phone.screenshot({path:path.join(process.env.RR_MENU_SHOTS,'plug.png')});
    await shownAccounts.click();
    const accountsDialog=phone.getByRole('dialog',{name:'Accounts shown in Live',exact:true});
    const allAccounts=accountsDialog.getByRole('checkbox',{name:'All active accounts, also new ones',exact:true});
    assert.equal(await allAccounts.isChecked(),true);
    await allAccounts.uncheck();
    await accountsDialog.getByText('New accounts are not added by themselves while you choose them here.',{exact:true}).waitFor();
    if(process.env.RR_MENU_SHOTS)await phone.screenshot({path:path.join(process.env.RR_MENU_SHOTS,'accounts.png')});
    await accountsDialog.getByRole('button',{name:'Cancel',exact:true}).click();
    failConnectionList=true;
    await Promise.all([phone.waitForRequest(req=>new URL(req.url()).pathname==='/api/live/mirror',{timeout:20000}),phone.reload()]);
    // The failed first local verification retries automatically, then restores
    // the prior request without another toggle or provider login.
    await phone.getByRole('button',{name:'Connections',exact:true}).click({timeout:20000});
    await phone.locator('[role="switch"][aria-label="Connect Resume fixture"][aria-checked="true"]').waitFor({timeout:20000});
    await waitInPhone(()=>JSON.parse(localStorage.getItem('rr.live.connectionIntent.v1')).providers.some(p=>p.id==='resume-fixture'));
    assert.ok(resumeMirrorReads>=2,'Reload must initiate a fresh mirror automatically');
    // Interrupt the real app. Keep the temporary DB and restart the
    // isolated HTTPS service at exactly the original authorized origin.
    const recoveryEvidence=async e=>{
      console.error('Recovery checkpoints',JSON.stringify(await phone.evaluate(()=>window.rrRecoveryTrace?.().slice(-20))),phoneErrors.map(m=>m.slice(0,90)));
      throw e;
    };
    await waitInPhone(()=>window.rrRecoveryTrace().some(e=>e.component==='account-current'),null,{timeout:10000}).catch(recoveryEvidence);
    const offline=flag=>ctx.setOffline(flag);
    await offline(true);
    await waitInPhone(()=>!navigator.onLine);
    const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();await exited;
    child=launchFixture(port);assert.equal(await fixturePort(child),port);
    failJournal=true;
    const priorChecks=connectionChecks;
    await offline(false);
    await phone.bringToFront();
    await waitInPhone(()=>window.rrRecoveryTrace().some(e=>e.generation>0&&e.component==='journal-history'&&e.result==='unavailable'),null,{timeout:12000}).catch(recoveryEvidence);
    failJournal=false;
    const components=['connections','account-current','journal-history','journal-statistics','journal-chart-executions'];
    await waitInPhone(names=>{
      const entries=window.rrRecoveryTrace(),generation=entries.at(-1).generation;
      return names.every(name=>entries.some(e=>e.generation===generation&&e.component===name&&e.result==='ok'));
    },components,{timeout:15000}).catch(recoveryEvidence);
    const trace=await phone.evaluate(()=>window.rrRecoveryTrace());
    console.log('RECOVERY_RESULT React ms',JSON.stringify(trace.filter(e=>e.generation===trace.at(-1).generation&&components.includes(e.component)&&e.result==='ok').map(e=>[e.component,e.sinceWakeMs])));
    assert.equal(connectionChecks-priorChecks,1);
    assert.equal((await post(phone,'device/status')).data.authenticated,true);
    assert.deepEqual(unexpected,[]);
    await phone.getByText(/journal history refresh failed/).first().waitFor({state:'detached',timeout:4000});
    await resumeSwitch.click();
    await phone.locator('[role="switch"][aria-label="Connect Resume fixture"][aria-checked="false"]').waitFor();
    await phone.reload();await phone.getByRole('button',{name:'Connections',exact:true}).click({timeout:20000});
    await phone.locator('[role="switch"][aria-label="Connect Resume fixture"][aria-checked="false"]').waitFor();
    await phone.unroute('**/api/live/**',resumeRoute);
    assert.deepEqual(phoneErrors,[]);
    // Demo uses the same authenticated page but does not initialize a Live
    // adapter or issue broker mutations. Reject all Live requests explicitly.
    const liveRequests=[];
    await phone.route('**/api/live/**',route=>{liveRequests.push(new URL(route.request().url()).pathname);return route.abort();});
    await phone.setViewportSize({width:393,height:852});
    await phone.evaluate(()=>{
      localStorage.setItem('tcw:tf-favorites',JSON.stringify(['1m','5m','15m','1h','4h','1d']));
      localStorage.setItem('rr:mobile-chart-controls:v1',JSON.stringify({favorites:['1m','5m','1h','1d']}));
    });
    await phone.goto(origin+'/trades?tab=demo');
    const demo=phone.locator('[data-demo-trading]');
    await demo.waitFor();
    await demo.getByText('Simulation · Frozen synthetic prices · No broker orders',{exact:true}).waitFor();
    const buy=demo.getByRole('button',{name:/^BUY 1 @ MARKET/});
    await buy.waitFor();
    await waitInPhone(()=>[...document.querySelectorAll('[data-demo-trading] button')].some(b=>b.textContent.trim().startsWith('BUY 1 @ MARKET')&&!b.disabled));
    const compact=demo.locator('[data-rr-compact-chart="true"]');
    const chartControls=demo.getByRole('toolbar',{name:'Mobile chart controls'});
    await chartControls.waitFor();
    assert.equal(await compact.locator('.tcw-grid-active-toolbar').isVisible(),false);
    assert.equal(await compact.locator('.tcw-grid-shared-drawing-tools').isVisible(),false);
    const controlsBox=await chartControls.boundingBox(),hostBox=await compact.boundingBox();
    assert.ok(hostBox.y>=controlsBox.y+controlsBox.height-1,'Chart must sit below controls');
    assert.ok(hostBox.width>=controlsBox.width-2,'Chart fills available width');
    const tfButton=chartControls.getByRole('button',{name:/^Timeframe/});
    await tfButton.click();
    const tfPicker=phone.getByRole('dialog',{name:'Timeframe',exact:true});
    assert.equal(await tfPicker.getByRole('button',{name:/Edit|Close/}).count(),0);
    for(const tf of ['1m','5m','15m','1h','4h','1d'])await tfPicker.getByRole('button',{name:tf,exact:true}).waitFor();
    assert.equal(await tfPicker.getByRole('button',{name:'30m',exact:true}).count(),0);
    await tfPicker.getByRole('button',{name:'5m',exact:true}).click();
    await waitInPhone(()=>document.querySelector('.rr-mobile-chart-controls')?.dataset.chartTimeframe==='5m');
    await tfButton.click({delay:650});
    const tfEditor=phone.getByRole('dialog',{name:'Timeframe favourites',exact:true});
    await tfEditor.waitFor();
    assert.equal(await tfPicker.count(),0);
    await tfEditor.getByRole('button',{name:'Favourite 15m',exact:true}).click();
    assert.equal(await tfEditor.getByRole('button',{name:'Favourite 15m',exact:true}).getAttribute('aria-pressed'),'false');
    await tfEditor.getByRole('button',{name:'Close',exact:true}).click();
    await tfButton.click();
    await tfPicker.waitFor();
    // Reopening with a non-first current interval must focus that interval,
    // not make the first button look like a second selection.
    assert.equal(await tfPicker.getByRole('button',{name:'5m',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await tfPicker.getByRole('button',{name:'1m',exact:true}).getAttribute('aria-pressed'),'false');
    await waitInPhone(()=>document.activeElement?.textContent.trim()==='5m'&&document.activeElement?.closest('dialog')?.open);
    await phone.keyboard.press('Tab');
    assert.notEqual(await phone.evaluate(()=>document.activeElement?.textContent.trim()),'5m');
    assert.equal(await tfPicker.getByRole('button',{name:'5m',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await tfPicker.getByRole('button',{name:'15m',exact:true}).count(),0);
    await phone.mouse.click(3,3);
    await tfPicker.waitFor({state:'hidden'});
    // A favourite chosen in one selector is in the other; no full toolbar.
    await tfButton.click({delay:650});
    const tfFavourites=phone.getByRole('dialog',{name:'Timeframe favourites',exact:true});
    await tfFavourites.getByRole('button',{name:'Favourite 15m',exact:true}).click();
    await tfFavourites.getByRole('button',{name:'Close',exact:true}).click();
    await tfButton.click();
    await tfPicker.getByRole('button',{name:'15m',exact:true}).waitFor();
    await phone.mouse.click(3,3);
    await tfPicker.waitFor({state:'hidden'});
    const draw=chartControls.getByRole('button',{name:/^Last drawing tool/});
    await draw.click({delay:650});
    const tools=phone.getByRole('dialog',{name:'Drawing tools',exact:true});
    await tools.getByRole('button',{name:'Edit favourite tools'}).click();
    const editor=phone.getByRole('dialog',{name:'Favourite drawing tools',exact:true});
    await editor.getByRole('searchbox',{name:'Find a drawing tool'}).fill('horizontal line');
    await editor.getByRole('button',{name:'Favourite tool Horizontal line',exact:true}).click();
    assert.equal(await editor.getByRole('button',{name:'Favourite tool Horizontal line',exact:true}).getAttribute('aria-pressed'),'false');
    await editor.getByRole('searchbox',{name:'Find a drawing tool'}).fill('Anchored VWAP');
    await editor.getByRole('button',{name:'Favourite tool Anchored VWAP',exact:true}).click();
    assert.equal(await editor.getByRole('button',{name:'Favourite tool Anchored VWAP',exact:true}).getAttribute('aria-pressed'),'true');
    await editor.getByRole('button',{name:'Back',exact:true}).click();
    assert.equal(await tools.getByRole('button',{name:'Horizontal line',exact:true}).count(),0);
    await tools.getByRole('button',{name:'Anchored VWAP',exact:true}).waitFor();
    await tools.getByRole('button',{name:'Trend line',exact:true}).click();
    await waitInPhone(()=>document.querySelector('.rr-mobile-chart-controls')?.dataset.activeTool==='trendLine');
    await draw.click();
    await waitInPhone(()=>document.querySelector('.rr-mobile-chart-controls')?.dataset.activeTool==='');
    await draw.click();
    await waitInPhone(()=>document.querySelector('.rr-mobile-chart-controls')?.dataset.activeTool==='trendLine');
    await draw.click();
    // Chart options: undo what was drawn or changed, choose the chart type,
    // and save a setting by leaving its page.
    await chartControls.getByRole('button',{name:'Chart options',exact:true}).click();
    const options=phone.getByRole('dialog',{name:'Chart options',exact:true});
    assert.equal(await options.getByRole('button',{name:'Report a problem'}).count(),0,'the demo has nothing to report');
    await options.getByRole('button',{name:/^Chart type/}).click();
    const types=phone.getByRole('dialog',{name:'Chart type',exact:true});
    assert.equal(await types.locator('[aria-pressed="true"]').count(),1);
    await types.getByRole('button',{name:'Line',exact:true}).click();
    await types.waitFor({state:'detached'});
    await chartControls.getByRole('button',{name:'Chart options',exact:true}).click();
    await options.getByRole('button',{name:/^Chart type\s*Line$/}).waitFor();
    await options.getByRole('button',{name:'Undo',exact:true}).click();
    assert.equal(await options.getByRole('button',{name:/^Chart type\s*Line$/}).count(),0);
    assert.equal(await options.getByRole('button',{name:'Redo',exact:true}).isDisabled(),false);
    await options.getByRole('button',{name:/^Order labels/}).click();
    const labels=phone.getByRole('dialog',{name:'Order labels',exact:true});
    await labels.getByRole('checkbox',{name:'Ticks',exact:true}).check();
    await labels.getByRole('button',{name:'Back',exact:true}).click();
    await options.getByRole('button',{name:/^Order labels\s*\$, Ticks · right$/}).waitFor();
    await options.getByRole('button',{name:/^Trades on chart/}).click();
    const trades=phone.getByRole('dialog',{name:'Trades on chart',exact:true});
    await trades.getByRole('radio',{name:'Last',exact:true}).check();
    await trades.getByLabel('Number of completed trades').fill('0');
    await trades.getByRole('alert').waitFor();
    // A number that is not valid goes back to the last one that was.
    await trades.getByRole('button',{name:'Back',exact:true}).click();
    await options.getByRole('button',{name:/^Trades on chart\s*Last 5$/}).click();
    assert.equal(await trades.getByRole('button',{name:'Done'}).count(),0,'a page that saves itself has no Done button');
    await trades.getByLabel('Number of completed trades').fill('7');
    await trades.getByRole('button',{name:'Back',exact:true}).click();
    await options.getByRole('button',{name:/^Trades on chart\s*Last 7$/}).waitFor();
    await options.getByRole('button',{name:/^Candle change\s*Off$/}).click();
    const candle=phone.getByRole('dialog',{name:'Candle change',exact:true});
    await candle.getByRole('checkbox',{name:'Show candle change',exact:true}).check();
    await candle.getByRole('button',{name:'Back',exact:true}).click();
    await options.getByRole('button',{name:/^Candle change\s*On$/}).waitFor();
    await options.getByRole('button',{name:'More chart settings',exact:true}).click();
    const nativeSettings=phone.locator('.tcw-set[role="dialog"]');
    await nativeSettings.waitFor();
    assert.equal(await nativeSettings.locator('[data-act="ok"],[data-act="cancel"]').count(),0,'changes are kept as they are made');
    await nativeSettings.locator('.tcw-modal-back').click();
    await nativeSettings.waitFor({state:'hidden'});
    await options.getByRole('button',{name:'More chart settings',exact:true}).click();
    await nativeSettings.waitFor();
    await nativeSettings.locator('.tcw-modal-close:not(.tcw-modal-back)').click();
    await nativeSettings.waitFor({state:'hidden'});
    assert.equal(await options.count(),0);
    await compact.waitFor();
    assert.equal(await compact.locator('.tcw-grid-active-toolbar').isVisible(),false);
    await chartControls.getByRole('button',{name:'Indicators',exact:true}).click();
    const manager=phone.getByRole('dialog',{name:'Indicators on chart'});
    await manager.waitFor();
    await manager.getByRole('button',{name:'Remove Volume',exact:true}).click();
    await manager.getByText('No active indicators.',{exact:true}).waitFor();
    await manager.getByRole('button',{name:'Add indicators',exact:true}).click();
    const indicators=phone.locator('.tcw-ip[role="dialog"]');
    await indicators.waitFor();
    assert.equal(await compact.locator('.tcw-grid-active-toolbar').isVisible(),false);
    const indicatorSearch=indicators.locator('.tcw-ip-search input');
    await indicatorSearch.fill('Volume');
    await indicators.locator('.tcw-ip-row[data-ind="rr-volume"]').waitFor();
    await indicators.locator('.tcw-ip-row[data-ind="rr-volume-pane"]').waitFor();
    await indicatorSearch.fill('Sessions');
    await indicators.locator('button.tcw-ip-add[data-ind="rr-sessions"]').click();
    await indicatorSearch.fill('EMA');
    await indicators.locator('button.tcw-ip-add[data-ind="ema"]').click();
    await indicators.locator('button.tcw-ip-add[data-ind="ema"]').click();
    await indicators.locator('.tcw-modal-close').click();
    await indicators.waitFor({state:'hidden'});
    await chartControls.getByRole('button',{name:'Indicators',exact:true}).click();
    await manager.waitFor();
    assert.equal(await manager.locator('[data-indicator-id="rr-volume"]').count(),0);
    assert.equal(await manager.locator('[data-indicator-id="ema"]').count(),2);
    await manager.getByRole('button',{name:'Remove Sessions',exact:true}).click();
    assert.equal(await manager.locator('[data-indicator-id="rr-sessions"]').count(),0);
    await manager.locator('[data-indicator-id="ema"]').first().getByRole('button',{name:/^Remove/}).click();
    assert.equal(await manager.locator('[data-indicator-id="ema"]').count(),1);
    await manager.locator('[data-indicator-id="ema"]').getByRole('button',{name:/^Remove/}).click();
    await manager.getByText('No active indicators.',{exact:true}).waitFor();
    await phone.mouse.click(3,3);
    await manager.waitFor({state:'hidden'});
    assert.equal(await compact.locator('.tcw-grid-active-toolbar').isVisible(),false);
    await buy.click();
    await demo.getByRole('button',{name:'Manage SL/TP · MNQ DEMO',exact:true}).waitFor();
    const pos=demo.locator('[data-rr-mobile-section="positions"]');
    assert.match(await pos.innerText(),/Long × 1/);
    // Full screen: same mounted chart and position, everything else hidden,
    // in both orientations, and an exact return to the normal layout.
    await compact.evaluate(el=>el.dataset.fullProbe='same-chart');
    const chartShape=()=>demo.evaluate(root=>{
      const box=s=>{const r=root.querySelector(s)?.getBoundingClientRect();return r?{top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}:null;};
      return {root:box('.rr-mobile-scroll'),chart:box('.rr-mobile-chart'),canvas:box('[data-rr-compact-chart] canvas'),info:box('[data-rr-chart-info]')};
    });
    const normalShape=await chartShape(),enterFull=chartControls.getByRole('button',{name:'Full screen chart',exact:true}),exitFull=chartControls.getByRole('button',{name:'Exit full screen chart',exact:true});
    await enterFull.click();
    await exitFull.waitFor();
    for(const [width,height] of [[393,852],[320,568],[852,393],[667,320]]){
      await phone.setViewportSize({width,height});
      await waitInPhone(()=>{const c=document.querySelector('[data-demo-trading] .rr-mobile-chart').getBoundingClientRect(),v=document.querySelector('[data-demo-trading] [data-rr-compact-chart] canvas').getBoundingClientRect();return Math.abs(c.width-innerWidth)<=1&&v.width>innerWidth*.7;});
      const full=await chartShape();
      assert.ok(full.chart.bottom<=height+1&&full.chart.height>=height*.8,JSON.stringify({width,height,full}));
      assert.ok(full.info&&full.info.width>0&&full.info.right<=width&&full.info.bottom<=height+1,JSON.stringify({width,height,full}));
      for(const hidden of ['.rr-mobile-ticket','.rr-mobile-history','.rr-mobile-header'])assert.equal(await demo.locator(hidden).isVisible(),false,hidden);
      assert.equal(await exitFull.isVisible(),true);
      assert.match(await demo.locator('[data-rr-chart-info]').innerText(),/Long 1/);
      if(process.env.RR_FULL_SCREEN_SHOTS)await phone.screenshot({path:path.join(process.env.RR_FULL_SCREEN_SHOTS,'full-'+width+'x'+height+'.png')});
    }
    await phone.setViewportSize({width:393,height:852});
    await exitFull.click();
    await enterFull.waitFor();
    await waitInPhone(h=>Math.abs(document.querySelector('[data-demo-trading] .rr-mobile-chart').getBoundingClientRect().height-h)<=1,normalShape.chart.height);
    assert.equal(await compact.getAttribute('data-full-probe'),'same-chart');
    assert.equal(await demo.locator('[data-rr-chart-info]').count(),0);
    assert.match(await pos.innerText(),/Long × 1/);
    // Landscape must retain the mounted chart, timeframe, and position while
    // scrolling the independent right column. Test both common phone sizes.
    assert.equal(await demo.getByRole('navigation',{name:'Mobile trading navigation'}).count(),0);
    await compact.evaluate(el=>el.dataset.rotationProbe='same-chart');
    await phone.evaluate(()=>{
      Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X)'});
      Object.defineProperty(window,'orientation',{configurable:true,writable:true,value:90});
      window.dispatchEvent(new Event('orientationchange'));
    });
    for(const [width,height] of [[852,393],[667,320]]){
      await phone.setViewportSize({width,height});
      await scrollToSection('trade');
      const layout=await demo.locator('.rr-mobile-scroll').evaluate(root=>{
        const r=root.getBoundingClientRect(),chart=root.querySelector('.rr-mobile-chart').getBoundingClientRect(),ticket=root.querySelector('.rr-mobile-ticket').getBoundingClientRect(),scenario=root.querySelector('.rr-mobile-demo-scenario').getBoundingClientRect(),host=root.querySelector('[data-rr-compact-chart]').getBoundingClientRect();
        return {chartHeight:chart.height,rootHeight:r.height,hostHeight:host.height,sideBySide:ticket.left>=chart.right-1&&scenario.left>=chart.right-1,visible:chart.top>=r.top-1&&chart.bottom<=r.bottom+1,scrollWidth:root.scrollWidth,clientWidth:root.clientWidth};
      });
      assert.ok(layout.sideBySide&&layout.visible&&layout.chartHeight>=layout.rootHeight-2&&layout.hostHeight>=120&&layout.scrollWidth<=layout.clientWidth+1,JSON.stringify({width,height,...layout}));
      assert.equal(await compact.getAttribute('data-rotation-probe'),'same-chart');
      assert.equal(await chartControls.getAttribute('data-chart-timeframe'),'5m');
      // Emulate symmetric iOS safe insets in Chromium; both orientations
      // must protect the camera side and reduce only the opposite inset.
      await demo.evaluate(el=>{el.style.setProperty('--rr-safe-left','59px');el.style.setProperty('--rr-safe-right','59px');});
      for(const [angle,side,left,right] of [[90,'left','59px','16px'],[-90,'right','16px','59px'],[0,null,'59px','59px']]){
        await phone.evaluate(angle=>{window.orientation=angle;window.dispatchEvent(new Event('orientationchange'));},angle);
        await waitInPhone(({side,left,right})=>{
          const el=document.querySelector('[data-demo-trading]'),style=getComputedStyle(el);
          return el.getAttribute('data-rr-camera-side')===side&&style.paddingLeft===left&&style.paddingRight===right;
        },{side,left,right});
      }
      await phone.evaluate(()=>{window.orientation=90;window.dispatchEvent(new Event('orientationchange'));});
      await demo.evaluate(el=>{el.style.removeProperty('--rr-safe-left');el.style.removeProperty('--rr-safe-right');});
      const ticketRect=await demo.locator('.rr-mobile-ticket').boundingBox();
      const scrollRect=await demo.locator('.rr-mobile-scroll').boundingBox();
      await phone.mouse.move(ticketRect.x+ticketRect.width/2,scrollRect.y+scrollRect.height/2);
      await phone.mouse.wheel(0,180);
      for(let attempt=0;attempt<30&&!(await phone.locator('.rr-mobile-scroll').evaluate(root=>root.scrollTop>0));attempt++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.ok(await phone.locator('.rr-mobile-scroll').evaluate(root=>root.scrollTop>0),'Wheel should scroll right panel');
      await scrollToSection('positions');
      const visible=await demo.locator('.rr-mobile-scroll').evaluate(root=>{
        const r=root.getBoundingClientRect(),c=root.querySelector('.rr-mobile-chart').getBoundingClientRect(),p=root.querySelector('[data-rr-mobile-section="positions"]').getBoundingClientRect();
        return c.top>=r.top-1&&c.bottom<=r.bottom+1&&p.bottom>r.top&&p.top<r.bottom;
      });
      assert.ok(visible,'Chart and positions should remain visible together');
      assert.match(await pos.innerText(),/Long × 1/);
      await scrollToSection('history');
      await scrollToSection('trade');
      assert.equal(await demo.locator('.rr-mobile-scroll').evaluate(root=>root.scrollTop),0);
    }
    await phone.evaluate(()=>{window.orientation=0;window.dispatchEvent(new Event('orientationchange'));});
    await phone.setViewportSize({width:393,height:852});
    assert.equal(await compact.getAttribute('data-rotation-probe'),'same-chart');
    assert.equal(await chartControls.getAttribute('data-chart-timeframe'),'5m');
    assert.match(await pos.innerText(),/Long × 1/);
    await demo.getByRole('button',{name:'Close position',exact:true}).click();
    await pos.getByText('No open positions',{exact:true}).waitFor();
    await demo.getByLabel('Scenario').selectOption('pending');
    await phone.getByRole('button',{name:'Reset demo',exact:true}).click();
    await waitInPhone(()=>[...document.querySelectorAll('[data-demo-trading] button')].some(b=>b.textContent.trim()==='Simulate fill'&&!b.disabled));
    assert.equal(await demo.getByRole('button',{name:'Simulate fill',exact:true}).count(),2);
    await demo.getByRole('button',{name:'Simulate fill',exact:true}).first().click();
    await pos.getByText('Long × 1',{exact:true}).waitFor();
    assert.equal(await demo.getByRole('button',{name:'Simulate fill',exact:true}).count(),1);
    assert.equal(await demo.getByRole('button',{name:'Modify',exact:true}).count(),1);
    assert.equal(await demo.getByRole('navigation',{name:'Mobile trading navigation'}).count(),0);
    const savedMobile=await phone.evaluate(()=>JSON.parse(localStorage.getItem('rr:mobile-chart-controls:v1')));
    assert.ok(savedMobile.favoriteTools.includes('anchoredVWAP'));
    assert.ok(!savedMobile.favoriteTools.includes('horizontalLine'));
    assert.ok(!Object.hasOwn(savedMobile,'favorites'));
    assert.ok(await phone.evaluate(()=>JSON.parse(localStorage.getItem('tcw:tf-favorites')).includes('15m')));
    assert.equal(savedMobile.tool,'trendLine');
    assert.deepEqual(liveRequests,[]);
    assert.deepEqual(phoneErrors,[]);
    await phone.close();
    const cookies=await ctx.cookies();
    const session=cookies.find(c=>c.name==='__Host-rr_device');
    assert.ok(session?.httpOnly&&session.secure&&session.path==='/'&&session.sameSite==='Lax');
    const outsider=await outside.newPage();
    await outsider.goto(origin+'/trades');
    await outsider.waitForURL(origin+'/device-access');
    // An unknown browser asks for access; unlocking is one step away.
    const shot=async(p,name)=>{if(process.env.RR_AUTH_SCREENSHOTS)await p.screenshot({path:path.join(process.env.RR_AUTH_SCREENSHOTS,name+'.png'),fullPage:true});};
    const lockScreen=async(p,mode)=>{
      await p.locator('#device-'+(mode==='unlock'?'login':'request')).waitFor();
      assert.equal(await p.locator('#device-'+(mode==='unlock'?'request':'login')).isVisible(),false);
      assert.equal(await p.locator('#device-enroll').isVisible(),false);
    };
    await lockScreen(outsider,'request');await shot(outsider,'unknown');
    await outsider.getByRole('button',{name:'Other ways to get in'}).click();
    await outsider.getByText('Use the administrator key',{exact:true}).waitFor();await shot(outsider,'unknown-other');
    await outsider.getByRole('button',{name:'I already have a passkey'}).click();
    await lockScreen(outsider,'unlock');
    await outsider.getByRole('button',{name:'Trouble unlocking?'}).click();
    await outsider.getByRole('button',{name:'Ask another device for access'}).click();
    await lockScreen(outsider,'request');
    assert.equal((await post(outsider,'live/trading-authorization')).status,401);
    const oldCookie=session.value;
    await page.goto(origin+'/device-access');
    await page.locator('#device-list li').filter({hasText:'Virtual desktop (current)'}).waitFor();
    const deviceStatus=(await post(page,'device/status')).data;
    // developerTools is optional and was never saved here, so it reads as off.
    assert.deepEqual(deviceStatus.displayPreferences,{...prefs,developerTools:false,streamVerifiedSince:null});
    const formatted=await page.evaluate(expiry=>{
      const d=new Date(expiry),tz='Europe/Oslo';
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
      const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
      return v.day+'.'+v.month+'.'+v.year+' '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:tz});
    },deviceStatus.expiresAt);
    await page.getByText('Unlocked until '+formatted,{exact:true}).waitFor();
    assert.equal((await post(outsider,'device/status')).data.displayPreferences,null);
    await page.getByRole('button',{name:'Lock RR Metrics'}).click();
    // A browser that has unlocked before is only asked to unlock.
    await lockScreen(page,'unlock');await shot(page,'known');
    await page.getByRole('button',{name:'Trouble unlocking?'}).click();await shot(page,'known-other');
    await page.getByRole('button',{name:'Trouble unlocking?'}).click();
    await lockScreen(page,'unlock');
    assert.equal((await post(page,'live/trading-authorization')).status,401);
    await outside.addCookies([{name:'__Host-rr_device',value:oldCookie,domain:'localhost',path:'/',httpOnly:true,secure:true,sameSite:'Lax'}]);
    assert.equal((await post(outsider,'live/trading-authorization')).status,401);
    await page.getByRole('button',{name:'Unlock with passkey'}).click();
    await page.waitForURL(origin+'/trades',{timeout:20000});
    assert.equal((await post(page,'live/trading-authorization')).status,200);
    await page.goto(origin+'/device-access');
    await page.locator('#device-list li').filter({hasText:'Virtual desktop (current)'}).waitFor();
    // An entirely separate browser requests and enrolls without the recovery key.
    const cdp2=await outside.newCDPSession(outsider);
    await cdp2.send('WebAuthn.enable');
    await cdp2.send('WebAuthn.addVirtualAuthenticator',{options:{
      protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true,
    }});
    await outsider.bringToFront();
    await outsider.getByLabel('New device name').fill('Virtual laptop');
    await outsider.getByRole('button',{name:'Request access',exact:true}).click();
    await outsider.getByText('Enter this code on an already registered device.').waitFor();
    const code=await outsider.locator('#device-request-code').textContent();
    assert.match(code,/^\d{6}$/);
    assert.equal(await outsider.locator('#device-other').isVisible(),false);await shot(outsider,'waiting');
    const own=(await post(outsider,'device/status')).data.ownRequest;
    assert.equal((await post(outsider,'device/request/approve/options',{id:own.id,code})).status,401);
    assert.equal((await post(outsider,'device/request/enroll/options')).status,403);
    await page.bringToFront();
    const row=page.locator('#device-pending-list .request-row').filter({hasText:'Virtual laptop'});
    await row.waitFor();
    assert.equal(await row.getByText(code,{exact:true}).count(),0);
    const approvalData=(await post(page,'device/status')).data;
    assert.equal('code' in approvalData.accessRequests.find(r=>r.id===own.id),false);
    assert.equal(await row.getByRole('button',{name:'Approve',exact:true}).count(),0);
    await page.getByLabel('Enter the code shown on the new device').fill(code==='000000'?'000001':'000000');
    await page.getByRole('button',{name:'Verify and approve',exact:true}).click();
    await page.getByText(/The verification code does not match, or the request has expired/).waitFor();
    const approvingExpiry=(await post(page,'device/status')).data.expiresAt;
    await page.getByLabel('Enter the code shown on the new device').fill(code);
    await page.getByRole('button',{name:'Verify and approve',exact:true}).click();
    await outsider.bringToFront();
    await outsider.getByRole('button',{name:'Create approved passkey',exact:true}).waitFor();
    assert.equal((await post(page,'device/status')).data.expiresAt,approvingExpiry);
    assert.equal((await post(outsider,'live/trading-authorization')).status,401);
    assert.equal((await post(page,'device/request/enroll/options')).status,403);
    await outsider.getByRole('button',{name:'Create approved passkey',exact:true}).click();
    await outsider.waitForURL(origin+'/trades',{timeout:20000});
    assert.equal((await post(outsider,'live/trading-authorization')).status,200);
    assert.equal((await post(outsider,'device/request/enroll/options')).status,403);
    await page.bringToFront();
    const laptop=page.locator('#device-list li').filter({hasText:'Virtual laptop'});
    await laptop.getByRole('button',{name:'Revoke',exact:true}).click();
    await page.getByRole('button',{name:'Revoke passkey',exact:true}).click();
    await laptop.waitFor({state:'detached'});
    // Use the browser's shared cookie jar without racing its asynchronous
    // revocation redirect. Explicit same-origin headers mirror the page call.
    const revoked=await outside.request.post(origin+'/api/live/trading-authorization',{headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},data:{}});
    assert.equal(revoked.status(),401);
    // A revoked device is unknown again.
    await outsider.goto(origin+'/device-access');await lockScreen(outsider,'request');await outsider.close();
    await page.bringToFront();
    await page.getByRole('button',{name:'Revoke',exact:true}).click();
    await page.getByText(/This is your last passkey/).waitFor();
    await page.getByRole('button',{name:'Revoke passkey',exact:true}).click();
    await page.getByText('RR Metrics is locked.',{exact:true}).waitFor();
    const locked=await post(page,'device/status');
    assert.equal(locked.data.enabled,true);
    assert.equal(locked.data.authenticated,false);
    // No passkey left: nothing can unlock or approve, so only the key is offered.
    assert.equal(locked.data.hasPasskeys,false);
    await page.getByLabel('RR administrator access key').waitFor();
    for(const id of ['login','request','other'])assert.equal(await page.locator('#device-'+id).isVisible(),false);
    assert.equal((await post(page,'live/trading-authorization')).status,401);
    console.log('Virtual WebAuthn enrollment, login, logout, Live grant and last-credential revocation verified.');
  } finally {
    await browser?.close();
    if(child && child.exitCode===null){child.kill();await new Promise(resolve=>child.once('exit',resolve));}
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
