import {Hono} from 'hono';
import type {Env,AuthContext} from '../bindings';
import {requiresLogin} from '../middleware/auth';
import {readCalendarSettings,saveCalendarSettings,calendarStatus,calendarEvents,calendarCoverage,parseArchive,isUtcArchiveFilename,importArchiveEvents,boundedText,MAX_ARCHIVE} from '../services/EconomicCalendar';
const app=new Hono<{Bindings:Env;Variables:AuthContext}>();
app.get('/api/economic-calendar/settings',requiresLogin,c=>{
 const db=c.get('db'),owner=c.get('user').id;
 return c.json({...readCalendarSettings(db,owner),status:calendarStatus(db,owner)});
});
app.put('/api/economic-calendar/settings',requiresLogin,async c=>{
 try{
  const db=c.get('db'),owner=c.get('user').id;
  const saved=saveCalendarSettings(db,owner,JSON.parse(await boundedText(new Response(c.req.raw.body),8192)));
  return saved?c.json({...saved,status:calendarStatus(db,owner)}):c.json({error:'Invalid calendar settings.'},400);
 }catch{return c.json({error:'Could not save calendar settings.'},400);}
});
app.get('/api/economic-calendar/events',requiresLogin,c=>{
 try{
  const db=c.get('db'),owner=c.get('user').id,start=Number(c.req.query('start')),end=Number(c.req.query('end'));
  return c.json({events:calendarEvents(db,owner,start,end),coverageDays:calendarCoverage(db,owner,start,end),status:calendarStatus(db,owner),feedEnabled:readCalendarSettings(db,owner).feedEnabled});
 }catch{return c.json({error:'Could not load calendar range.'},400);}
});
app.post('/api/economic-calendar/archive',requiresLogin,async c=>{
 try{
  const filename=decodeURIComponent(c.req.header('X-RR-Calendar-Filename')||'');
  if(!isUtcArchiveFilename(filename))return c.json({error:'Select the archive CSV ending in UTC.csv, not the NYC version.'},400);
  const db=c.get('db'),owner=c.get('user').id;
  const rows=parseArchive(await boundedText(new Response(c.req.raw.body),MAX_ARCHIVE));
  return c.json({imported:importArchiveEvents(db,owner,rows),status:calendarStatus(db,owner)});
 }catch(err){return c.json({error:err instanceof Error?err.message:'Archive import failed'},400);}
});
export default app;