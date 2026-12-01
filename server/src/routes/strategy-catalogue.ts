import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import { requiresLogin } from '../middleware/auth';
import { createStrategy, getStrategy, listStrategies, mutateStrategy } from '../db/strategy-catalogue';

const catalogue=new Hono<{Bindings:Env;Variables:AuthContext}>();
catalogue.get('/api/strategies',requiresLogin,c=>c.json({strategies:listStrategies(c.get('db'),c.get('user').id)}));
catalogue.get('/api/strategies/:id',requiresLogin,c=>{
 const strategy=getStrategy(c.get('db'),c.get('user').id,c.req.param('id'));
 return strategy?c.json({strategy}):c.json({error:'Strategy not found.'},404);
});
catalogue.post('/api/strategies',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid strategy.'},400);}
 const result=createStrategy(c.get('db'),c.get('user').id,body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result,201);
});
catalogue.put('/api/strategies/:id',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid strategy action.'},400);}
 const result=mutateStrategy(c.get('db'),c.get('user').id,c.req.param('id'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});
export default catalogue;
