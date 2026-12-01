import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import { listRiskProfiles, writeRiskProfile, deleteRiskProfile } from '../db/risk-profiles';
import { requiresLogin } from '../middleware/auth';

const risk = new Hono<{Bindings:Env;Variables:AuthContext}>();

// Personal risk profiles are optional and owner-scoped, not broker rules.
risk.get('/api/risk-profiles', requiresLogin, (c)=>c.json({profiles:listRiskProfiles(c.get('db'),c.get('user').id)}));
risk.post('/api/risk-profiles', requiresLogin, async(c)=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid profile.'},400);}
 const result=writeRiskProfile(c.get('db'),c.get('user').id,null,body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result,201);
});
risk.put('/api/risk-profiles/:id', requiresLogin, async(c)=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid profile.'},400);}
 const result=writeRiskProfile(c.get('db'),c.get('user').id,c.req.param('id'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});
risk.delete('/api/risk-profiles/:id', requiresLogin, async(c)=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid profile.'},400);}
 const result=deleteRiskProfile(c.get('db'),c.get('user').id,c.req.param('id'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});

export default risk;
