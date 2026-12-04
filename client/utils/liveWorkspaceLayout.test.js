const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compatibleLiveLayout,loadLiveWorkspaceLayout,saveLiveWorkspaceLayout}=require('./liveWorkspaceLayout');
test('Live layout restores only exact subscribed symbols and uses a separate profile endpoint',async()=>{
 const layout={cells:[{symbol:'DEMO ES'},{symbol:'DEMO MNQ'}]};
 assert.equal(compatibleLiveLayout(layout,[{displaySymbol:'DEMO ES'}]),null);
 assert.equal(compatibleLiveLayout(layout,[{displaySymbol:'DEMO ES'},{displaySymbol:'DEMO MNQ'}]),layout);
 const calls=[],request=async(url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>({layout})};};
 await loadLiveWorkspaceLayout(request,'demo');await saveLiveWorkspaceLayout(request,'provider',layout);
 assert.equal(calls[0][0],'/api/backtesting/live-layout/demo');
 assert.equal(calls[1][0],'/api/backtesting/live-layout/provider');
 assert.equal(calls[1][1].method,'PUT');
});
