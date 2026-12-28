const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
// Leaving Live for another RR view must not remove the trading ticket or blank
// P/L: rebuilding them made the panel jump and Buy/Sell wait on return.
test('the Practice ticket and open P/L do not depend on the Live view being shown',()=>{
 const src=readFileSync(path.join(__dirname,'../components/pages/LiveMirrorWorkspace.jsx'),'utf8');
 const line=name=>src.split('\n').find(l=>l.trimStart().startsWith('const '+name+'='));
 assert.doesNotMatch(line('practiceEnabled'),/\bvisible\b/);
 assert.doesNotMatch(line('markSeries'),/\bvisible\b/);
 // Automated tests must still stop while Live is hidden.
 assert.match(src,/<PracticeEntryTicket workspaceVisible=\{visible&&!locked\}/);
});
