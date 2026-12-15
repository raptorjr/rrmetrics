import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localJournalAccountAllowed} from './ProjectXLocalJournalScope';
test('local journal scope survives a long app suspension but cannot widen current monitored account scope',()=>{
 const known={owner:'owner',monitored:[7,8],at:Date.now()-3600000};
 assert.equal(localJournalAccountAllowed(known,'owner',7,null),true);
 assert.equal(localJournalAccountAllowed(known,'owner',7,[7]),true);
 assert.equal(localJournalAccountAllowed(known,'owner',8,[7]),false);
 assert.equal(localJournalAccountAllowed(known,'owner',9,[7,9]),false);
 assert.equal(localJournalAccountAllowed(known,'other',7,null),false);
 assert.equal(localJournalAccountAllowed(undefined,'owner',7,null),false);
 assert.equal(localJournalAccountAllowed(known,'owner',0,null),false);
});
