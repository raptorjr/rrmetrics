import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import {requiresLogin} from '../middleware/auth';
import {listCsvTestAccounts,saveCsvTestAccount,deleteCsvTestAccount,csvTestAudit} from '../services/CsvTestJournal';
const csv=new Hono<{Bindings:Env;Variables:AuthContext}>();
csv.get('/api/csv-test/accounts',requiresLogin,c=>c.json({accounts:listCsvTestAccounts(c.get('db'),c.get('user').id)}));
csv.post('/api/csv-test/save',requiresLogin,async c=>{
 try{
  const contentLength=Number(c.req.header('Content-Length')??0);
  if(contentLength>32*1024*1024)return c.json({error:'Test batch too large.'},413);
  const raw=await c.req.text();if(raw.length>32*1024*1024)return c.json({error:'Test batch too large.'},413);
  return c.json(saveCsvTestAccount(c.get('db'),c.get('user').id,JSON.parse(raw)));
 }catch(e:any){return c.json({error:e?.message??'Could not save test account.'},400);}
});
csv.delete('/api/csv-test/accounts/:id',requiresLogin,c=>{
 try{return c.json(deleteCsvTestAccount(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.message??'Could not delete test account.'},400);}
});
csv.get('/api/csv-test/accounts/:id/audit',requiresLogin,c=>{
 try{c.header('Cache-Control','no-store');return c.json(csvTestAudit(c.get('db'),c.get('user').id,c.req.param('id')));}
 catch(e:any){return c.json({error:e?.message??'Could not export test account.'},400);}
});
export default csv;
