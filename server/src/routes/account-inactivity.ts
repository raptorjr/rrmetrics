import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import {requiresLogin} from '../middleware/auth';
import {inactivityAccounts,saveInactivitySetting,validInactivityChange} from '../services/account-inactivity';
// Inactivity alerts for prop accounts: what each account's clock shows, and
// the user's own limit and warning lead time per account.
const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
app.get('/api/account-inactivity',requiresLogin,c=>{
 try{return c.json({accounts:inactivityAccounts(c.get('db'),c.get('user').id)});}
 catch{return c.json({error:'Inactivity alerts are unavailable.'},500);}
});
app.post('/api/account-inactivity',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid request.'},400);}
 const change=validInactivityChange(body);
 if(!change)return c.json({error:'Use whole days: a limit of 1–365 and a warning before it, 1–60 days.'},400);
 try{
  const db=c.get('db'),owner=c.get('user').id;
  if(!saveInactivitySetting(db,owner,change))return c.json({error:'Account not found.'},404);
  return c.json({accounts:inactivityAccounts(db,owner)});
 }catch{return c.json({error:'Inactivity alerts are unavailable.'},500);}
});
export default app;
