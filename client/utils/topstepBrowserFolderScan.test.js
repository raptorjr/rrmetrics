const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createBrowserCsvScan}=require('./topstepBrowserFolderScan');
const {trades}=require('../../scripts/fixtures/topstep-csv.cjs');
test('browser automatic scanning waits for stable bytes, ignores unrelated files, retries failures and respects pause',async()=>{
 const scan=createBrowserCsvScan();
 let allowed=true,failed=true,reads=0,modified=1;
 const uploads=[];
 const source={async *entries(){
  yield ['trade.csv',{kind:'file',async getFile(){return new File([trades],'trade.csv',{lastModified:modified});}}];
  yield ['personal.csv',{kind:'file',async getFile(){return new File(['Name,Email\nA,test@example.invalid'],'personal.csv',{lastModified:1});}}];
  yield ['music.mp3',{kind:'file',async getFile(){reads++;throw Error('non-CSV was touched');}}];
  yield ['nested',{kind:'directory',async getFile(){reads++;throw Error('nested entry touched');}}];
 }};
 const run=()=>scan.scan(source,()=>allowed,async files=>{
  if(failed)throw Error('network failed');
  uploads.push(files);
 });
 await run();assert.equal(uploads.length,0);
 await assert.rejects(run,/network failed/);
 failed=false;await run();
 assert.equal(uploads.length,1);
 assert.deepEqual(uploads[0],[{name:'trade.csv',base64:Buffer.from(trades).toString('base64')}]);
 await run();assert.equal(uploads.length,1);
 modified++;
 allowed=false;await run();assert.equal(uploads.length,1);
 allowed=true;await run();assert.equal(uploads.length,1);
 await run();assert.equal(uploads.length,2);
 assert.equal(reads,0);
});
