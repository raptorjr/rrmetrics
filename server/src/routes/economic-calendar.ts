import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import {requiresLogin} from '../middleware/auth';
import {readCalendarSettings,saveCalendarSettings,calendarStatus,calendarEvents,parseArchive,storeEvents,boundedText,MAX_ARCHIVE} from '../services/EconomicCalendar';
const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
app.get('/api/economic-calendar/settings',requiresLogin,c=>{
 const db=c.get('db'),owner=c.get('user').id;
 return c.json({...readCalendarSettings(db,owner),status:calendarStatus(db,owner)});
});
app.put('/api/economic-calendar/settings',requiresLogin,async c=>{
 try{
  const db=c.get('db'),owner=c.get('user').id;
  const saved=saveCalendarSettings(db,owner,JSON.parse(await boundedText(new Response(c.req.raw.body),8192)));
  return saved?c.json({...saved,status:calendarStatus(db,owner)}):c.json({error:'Invalid settings or missing source permission acknowledgement.'},400);
 }catch{return c.json({error:'Could not save calendar settings.'},400);}
});
app.get('/api/economic-calendar/events',requiresLogin,c=>{
 try{
  const db=c.get('db'),owner=c.get('user').id,start=Number(c.req.query('start')),end=Number(c.req.query('end'));
  return c.json({events:calendarEvents(db,owner,start,end),status:calendarStatus(db,owner),feedEnabled:readCalendarSettings(db,owner).feedEnabled});
 }catch{return c.json({error:'Could not load calendar range.'},400);}
});
app.post('/api/economic-calendar/archive',requiresLogin,async c=>{
 if(c.req.header('X-RR-Calendar-UTC')!=='yes'||c.req.header('X-RR-Calendar-Permission')!=='yes')return c.json({error:'Confirm UTC timestamps and permission to retain this file.'},400);
 try{
  const db=c.get('db'),owner=c.get('user').id;
  const rows=parseArchive(await boundedText(new Response(c.req.raw.body),MAX_ARCHIVE));
  return c.json({imported:storeEvents(db,owner,rows),status:calendarStatus(db,owner)});
 }catch(err){return c.json({error:err instanceof Error?err.message:'Archive import failed'},400);}
});
export default app;