// Seeds an isolated benchmark DATA_DIR for one RR Metrics checkout:
// local user, one ProjectX connection with a fake token, the Live access
// kill-switch file and one passkey device session. Run with the target
// checkout as cwd and DATA_DIR pointing at a fresh temporary directory.
// Prints {cookie, connectionId, owner} as JSON on stdout.
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=process.argv[2];
if(!root||!process.env.DATA_DIR||!/rr-bench-/.test(process.env.DATA_DIR))throw Error('Usage: DATA_DIR=<tmp rr-bench-*> seed-benchmark.mts <checkout>');
const load=(p:string)=>import(pathToFileURL(join(root,'server/src',p)).href);
const config=await load('config.ts'),connection=await load('db/connection.ts'),profiles=await load('db/profiles.ts');
const crypto=await load('utils/crypto.ts'),brokerDb=await load('db/broker-connections.ts'),pxDb=await load('db/projectx-connections.ts');
const liveAccess=await load('services/live-access.ts'),device=await load('middleware/device-auth.ts');
config.ensureDataDirs();
const key=config.getEnv().ENCRYPTION_KEY;
const db=connection.initDb();
const profile=await profiles.ensureLocalUser(db);
const connectionId=await brokerDb.createWithLimitCheck(db,profile.id,'projectx','live','Benchmark',10);
await pxDb.create(db,connectionId,{username:'bench-user',api_key:await crypto.encrypt('bench-api-key',key),access_token:await crypto.encrypt('bench-token',key),token_expires_at:new Date(Date.now()+23*3600000).toISOString()});
writeFileSync(liveAccess.liveAccessPath,'b'.repeat(64),{mode:0o600});
const site=device.configuredDeviceSite();
if(!site)throw Error('RR_DEVICE_ORIGIN must be set to an https origin.');
const store=device.deviceStore(db);
store.registerVerified(profile.id,{id:'bench-device',publicKey:Uint8Array.from([1,2,3]),counter:0,name:'Benchmark',...site});
const session=store.issueSession(profile.id,'bench-device');
if(!session)throw Error('Could not issue benchmark device session.');
db.close();
process.stdout.write(JSON.stringify({cookie:device.DEVICE_COOKIE+'='+session.token,connectionId,owner:profile.id})+'\n');
