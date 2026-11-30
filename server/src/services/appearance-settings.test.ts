import {test} from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import account from '../routes/account';
import {findById} from '../db/profiles';
import {PRESETS} from '../../../shared/appThemes.js';

test('named theme collections persist across clients and preserve legacy profile colors',async()=>{
 const db=new Database(':memory:');
 try{
  db.pragma('foreign_keys=ON');
  const schema=fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8');db.exec(schema);
  const insert=db.prepare('INSERT INTO profiles(id,email,password_hash,created_at,theme,custom_colors_accent) VALUES(?,?,?,?,?,?)');
  insert.run('one','one@example.test','','2026-01-01','dark','#123456');
  insert.run('two','two@example.test','','2026-01-01','light',null);
  const make=(id:string)=>{
   const a=new Hono<{Bindings:Env;Variables:AuthContext}>();
   a.use('*',async(c,next)=>{const profile=(await findById(db,id))!;c.set('db',db);c.set('profile',profile);c.set('user',{id,email:profile.email});await next();});
   a.route('/',account);return a;
  };
  const desktop=make('one'),laptop=make('one'),other=make('two'),url='/api/preferences/appearance';
  const get=async(a:typeof desktop)=>(await (await a.request(url)).json() as any).settings;
  const put=(a:typeof desktop,body:unknown)=>a.request(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const legacy=await get(desktop);assert.equal(legacy.activeId,'custom:previous');assert.equal(legacy.customThemes[0].palettes.dark.accent,'#123456');
  assert.equal((await get(other)).activeId,'rr-classic');assert.equal((await get(other)).mode,'light');
  const custom={...PRESETS[1],id:'custom:my-theme',name:'My theme'};
  const settings={version:2,mode:'dark',activeId:custom.id,customThemes:[...legacy.customThemes,custom]};
  assert.equal((await put(desktop,settings)).status,200);
  assert.deepEqual(await get(laptop),settings);
  assert.equal((await get(other)).activeId,'rr-classic');assert.equal((await get(other)).mode,'light');
  assert.equal((await put(desktop,{...settings,activeId:'missing'})).status,400);
  assert.deepEqual(await get(laptop),settings);
  db.exec(schema);
  assert.deepEqual(await get(laptop),settings);
  const switched={...settings,mode:'light'};
  assert.equal((await put(laptop,switched)).status,200);
  assert.deepEqual(await get(desktop),switched);
  const v1={version:1,activeId:'custom:old',customThemes:[{id:'custom:old',name:'Old',mode:'dark',colors:PRESETS[0].palettes.dark}]};
  db.prepare('UPDATE appearance_settings SET settings_json=? WHERE user_id=?').run(JSON.stringify(v1),'one');
  const upgraded=await get(laptop);
  assert.equal(upgraded.version,2);assert.equal(upgraded.activeId,'custom:old');
  assert.deepEqual(upgraded.customThemes[0].palettes.dark,PRESETS[0].palettes.dark);
  assert.deepEqual(upgraded.customThemes[0].palettes.light,PRESETS[0].palettes.light);
  assert.equal((await findById(db,'one'))?.custom_colors_accent,'#123456');
  assert.equal((await put(desktop,{...settings,activeId:'rr-classic',customThemes:[custom]})).status,200);
  assert.equal((await get(laptop)).activeId,'rr-classic');
  assert.equal((await get(laptop)).customThemes.length,1);
 }finally{db.close();}
});
