import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectXContractRoot,projectXContractTicker} from './ProjectXTradeIdentity';

test('journal ticker is the contract root, matching the provider name without month/year',()=>{
 // Provider names (MGCG7, MNQH7, ESZ6, 6EH7) with the month/year suffix
 // stripped, as the former Contract/searchById lookup produced them.
 for(const [id,name] of [['CON.F.US.MGC.G27','MGCG7'],['CON.F.US.MNQ.H27','MNQH7'],['CON.F.US.EP.Z26','ESZ6'],['CON.F.US.EU6.H27','6EH7'],['CON.F.US.CLE.G27','CLG7'],['CON.F.US.MES.Z25','MESZ5']] as const){
  assert.equal(projectXContractTicker(id),name.replace(/[A-Z]\d+$/i,'').toUpperCase());
  assert.equal(projectXContractRoot(id),projectXContractTicker(id));
 }
});
test('unusual contract IDs keep the previous fallbacks',()=>{
 assert.equal(projectXContractRoot('CON.F.US.MGC'),null);
 assert.equal(projectXContractTicker('CON.F.US.MGC'),'MGC');
 assert.equal(projectXContractRoot('OPT.X.US.ABC.1'),null);
 assert.equal(projectXContractTicker('OPT.X.US.ABC.1'),'ABC');
 assert.equal(projectXContractTicker('MGC'),'MGC');
});
