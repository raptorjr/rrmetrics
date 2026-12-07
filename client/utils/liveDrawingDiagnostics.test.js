const {test}=require('node:test');
const assert=require('node:assert/strict');
const {captureDrawingDiagnostics}=require('./liveDrawingDiagnostics');
test('diagnostics retain divergent raw prices and IDs instead of normalizing same-symbol drawings',()=>{
 const widget=(tf,price)=>({getSymbol:()=> 'MGCG7',getTimeframe:()=>tf,getChart:()=>({getDrawingMagnetMode:()=> 'strong',getDrawings:()=>[{id:'d1',type:'horizontalRay',anchors:[{time:1796652000,price}],visible:true,style:{text:'private note'}}]})});
 const grid={getSync:()=>({drawings:true}),getActiveIndex:()=>0,getWidgets:()=>[widget('5m',3778.7),widget('1m',3781.2)]};
 const report=captureDrawingDiagnostics(grid);
 assert.equal(report.drawingSync,true);
 assert.equal(report.charts[0].drawings[0].id,report.charts[1].drawings[0].id);
 assert.deepEqual(report.charts.map(c=>c.drawings[0].anchors[0].price),[3778.7,3781.2]);
 assert.equal(JSON.stringify(report).includes('private note'),false);
});
