const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dropDestinations,filesForDropDestination}=require('./topstepCsvFileInspection');
const orders=(...accounts)=>({format:'TopstepX Orders',accounts});
const trades={format:'TopstepX Trades',accounts:[]};
test('workspace drop routes only proven single-account Orders directly',()=>{
 const existing=dropDestinations([orders('A'),orders('A')],['A','B']);
 assert.deepEqual(existing.automatic,{key:'account:A',name:'A',saved:true});
 assert.equal(dropDestinations([orders('NEW')],['A']).automatic.saved,false);
 assert.equal(dropDestinations([orders('A','B')],['A']).automatic,null);
 assert.equal(dropDestinations([orders('A'),trades],['A']).automatic,null);
 assert.equal(dropDestinations([trades],['A']).automatic,null);
 assert.equal(dropDestinations([trades],[]).automatic.name,null);
 assert.deepEqual(dropDestinations([trades],['A']).options.map(o=>o.name),['A',null]);
});
test('explicit partition keeps original files only for the chosen destination',()=>{
 const files=[{name:'a'},{name:'b'},{name:'multi'},{name:'trades'}];
 const metadata=[orders('A'),orders('B'),orders('A','B'),trades];
 assert.deepEqual(filesForDropDestination(files,metadata,'B'),[files[1],files[2],files[3]]);
 assert.throws(()=>filesForDropDestination(files,metadata.slice(0,2),'A'),/changed/);
 assert.throws(()=>filesForDropDestination(files,metadata,'unknown'),/identified/);
});
