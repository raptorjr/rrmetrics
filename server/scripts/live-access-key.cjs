// Run only from a trusted server terminal. Never paste the printed key into logs/chat.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=process.env.DATA_DIR||path.join(process.cwd(),'data');
const file=path.join(dir,'live-access.sha256');
const mode=process.argv[2]||'--create';
if(!['--create','--rotate','--disable'].includes(mode)){console.error('Usage: node server/scripts/live-access-key.cjs [--create|--rotate|--disable]');process.exit(1);}
fs.mkdirSync(dir,{recursive:true});
if(mode==='--disable'){fs.rmSync(file,{force:true});console.log('Stored-connection access disabled. Previously issued ProjectX tokens may remain valid until expiry.');process.exit(0);}
const key=crypto.randomBytes(32).toString('hex');
const digest=crypto.createHash('sha256').update(key).digest('hex')+'\n';
if(mode==='--create'){
 try{fs.writeFileSync(file,digest,{mode:0o600,flag:'wx'});}
 catch(e){if(e.code==='EEXIST'){console.error('Live access already configured. Use --rotate if you lost your key.');process.exit(1);}throw e;}
}else{
 const temp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
 try{fs.writeFileSync(temp,digest,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{fs.rmSync(temp,{force:true});}
}
console.log('RR Live access key (save privately; shown only once):\n'+key);
