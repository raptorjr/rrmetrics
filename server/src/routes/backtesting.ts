import { listReplayReviews, writeReplayReview } from '../db/replay-reviews';
import {readSharedLiveDrawings,writeSharedLiveDrawings} from '../db/live-shared-drawings';
import {readReplayDrawingSnapshots} from '../db/replay-drawing-snapshots';
import { readConcentrationSettings, saveConcentrationSettings, validateConcentrationSettings } from '../db/concentration-settings';
import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import * as backtestingDb from '../db/backtesting';
import { readReplayChartSettings, saveReplayChartSettings, validateReplayChartSettings, sharedIndicatorId, validateSharedIndicatorPreference, validateLiveWorkspaceLayout, liveLayoutKind, initialMobileLiveLayout, setMarketFavorite, patchOrderTicketPreferences } from '../db/replay-chart-settings';
import { readGoToSettings, saveGoToSettings, validateGoToSettings } from '../db/replay-go-to-settings';
import { readAccountView, saveAccountView, validateAccountView, initializeAccountView } from '../db/account-view-settings';
import * as replaySessions from '../db/replay-sessions';
import { requiresLogin } from '../middleware/auth';

type HonoEnv = {
  Bindings: Env;
  Variables: AuthContext;
};

const backtesting = new Hono<HonoEnv>();

// This acknowledgement is monotonic and separate from chart settings.
const VIRTUAL_INTRO_KEY='virtual-trading', VIRTUAL_INTRO_VERSION=1;
backtesting.get('/api/backtesting/virtual-introduction', requiresLogin, (c)=>{
  try {
    const row=c.get('db').prepare('SELECT version FROM feature_introductions WHERE user_id=? AND feature_key=?').get(c.get('user').id,VIRTUAL_INTRO_KEY) as {version:number}|undefined;
    return c.json({seen:(row?.version??0)>=VIRTUAL_INTRO_VERSION});
  }catch(err){
    console.error('Virtual introduction load failed:',err);
    return c.json({error:'Could not load introduction preference.'},500);
  }
});
backtesting.put('/api/backtesting/virtual-introduction', requiresLogin, (c)=>{
  try {
    c.get('db').prepare(`INSERT INTO feature_introductions(user_id,feature_key,version,dismissed_at) VALUES(?,?,?,?)
      ON CONFLICT(user_id,feature_key) DO UPDATE SET version=excluded.version,dismissed_at=excluded.dismissed_at
      WHERE feature_introductions.version<excluded.version`).run(c.get('user').id,VIRTUAL_INTRO_KEY,VIRTUAL_INTRO_VERSION,new Date().toISOString());
    return c.json({seen:true});
  }catch(err){
    console.error('Virtual introduction save failed:',err);
    return c.json({error:'Could not save introduction preference.'},500);
  }
});

// The implicit local profile, not a client-supplied ID, owns these preferences.
backtesting.get('/api/backtesting/chart-settings', requiresLogin, (c) => {
  try {
    return c.json({ settings: readReplayChartSettings(c.get('db'), c.get('user').id) });
  } catch (err) {
    console.error('Replay chart settings load failed:', err);
    return c.json({ error: 'Could not load trading settings.' }, 500);
  }
});
backtesting.put('/api/backtesting/chart-settings', requiresLogin, async (c) => {
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: 'Invalid trading settings.' }, 400); }
  const settings = validateReplayChartSettings(body);
  if (!settings) return c.json({ error: 'Invalid trading settings.' }, 400);
  try {
    saveReplayChartSettings(c.get('db'), c.get('user').id, settings);
    return c.json({ settings });
  } catch (err) {
    console.error('Replay chart settings save failed:', err);
    return c.json({ error: 'Could not save trading settings.' }, 500);
  }
});

// Ticket defaults are independent of session checkpoints and order execution.
backtesting.get('/api/backtesting/order-ticket-preferences',requiresLogin,c=>{
 try{return c.json({settings:readReplayChartSettings(c.get('db'),c.get('user').id)?.orderTicketPreferences??{}});}
 catch{return c.json({error:'Could not load order ticket preferences.'},500);}
});
backtesting.put('/api/backtesting/order-ticket-preferences',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid order ticket preferences.'},400);}
 try{const settings=patchOrderTicketPreferences(c.get('db'),c.get('user').id,body);return settings===null?c.json({error:'Invalid order ticket preferences.'},400):c.json({settings});}
 catch{return c.json({error:'Could not save order ticket preferences.'},500);}
});

// Visual layouts are isolated from Virtual and from provider execution state.
backtesting.get('/api/backtesting/live-layout/:kind', requiresLogin, (c)=>{
 const kind=c.req.param('kind');if(!liveLayoutKind(kind))return c.json({error:'Invalid Live layout kind.'},400);
 try{const layouts=readReplayChartSettings(c.get('db'),c.get('user').id)?.liveLayouts;return c.json({layout:layouts?.[kind]??(kind==='provider-mobile'?initialMobileLiveLayout(layouts?.provider):null)});}
 catch{return c.json({error:'Could not load Live layout.'},500);}
});
backtesting.put('/api/backtesting/live-layout/:kind',requiresLogin,async(c)=>{
 const kind=c.req.param('kind');if(!liveLayoutKind(kind))return c.json({error:'Invalid Live layout kind.'},400);
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid Live layout.'},400);}
 const layout=validateLiveWorkspaceLayout(body,kind);if(!layout)return c.json({error:'Invalid or oversized Live layout.'},400);
 try{
  const db=c.get('db'),owner=c.get('user').id,current=readReplayChartSettings(db,owner)??{version:1 as const,labelUnits:['currency' as const]};
  saveReplayChartSettings(db,owner,{...current,liveLayouts:{...current.liveLayouts,[kind]:layout}});
  return c.json({layout});
 }catch{return c.json({error:'Could not save Live layout.'},500);}
});

// Ordinary Live drawings are durable across browsers, separate from layouts
// and immutable entry evidence. Only known owner-scoped exact deliveries.
backtesting.post('/api/backtesting/live-drawings/:action',requiresLogin,async c=>{
 let body:any;try{const raw=await c.req.text();if(raw.length>210000)return c.json({error:'Drawing set too large.'},400);body=JSON.parse(raw);}catch{return c.json({error:'Invalid drawing request.'},400);}
 if(!body||typeof body!=='object'||Array.isArray(body))return c.json({error:'Invalid drawing request.'},400);
 try{
  const db=c.get('db'),owner=c.get('user').id,{sourceId,contractId}=body;
  if(c.req.param('action')==='read'){
   const value=readSharedLiveDrawings(db,owner,sourceId,contractId);
   return value?c.json(value):c.json({error:'Unknown market source.'},404);
  }
  if(c.req.param('action')==='write'){
   const result=writeSharedLiveDrawings(db,owner,sourceId,contractId,body.revision,body.drawings);
   if(!result)return c.json({error:'Invalid market or drawing set.'},400);
   return result.conflict?c.json({...result.value,error:'Drawings changed in another browser.'},409):c.json(result.value);
  }
  return c.json({error:'Unknown drawing action.'},404);
 }catch{return c.json({error:'Could not synchronize drawings.'},500);}
});

// One user-wide market list, independent of contract month, account and chart layout.
backtesting.get('/api/backtesting/market-favorites',requiresLogin,(c)=>{
  try{return c.json({favorites:readReplayChartSettings(c.get('db'),c.get('user').id)?.marketFavorites??[]});}
  catch{return c.json({error:'Could not load market favourites.'},500);}
});
backtesting.put('/api/backtesting/market-favorites/:key',requiresLogin,async(c)=>{
  let body:unknown;
  try{body=await c.req.json();}catch{return c.json({error:'Invalid market favourite.'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return c.json({error:'Invalid market favourite.'},400);
  try{
    const favorites=setMarketFavorite(c.get('db'),c.get('user').id,c.req.param('key'),(body as {favorite?:unknown}).favorite);
    return favorites===null?c.json({error:'Invalid market favourite.'},400):c.json({favorites});
  }catch{return c.json({error:'Could not save market favourite.'},500);}
});

// Profile-scoped RR indicator preferences, independent of individual saved layouts.
backtesting.get('/api/backtesting/indicator-preferences', requiresLogin, (c) => {
  try {
    return c.json({settings:readReplayChartSettings(c.get('db'),c.get('user').id)?.indicatorPreferences??{}});
  } catch(err) {
    console.error('Indicator preferences load failed:',err);
    return c.json({error:'Could not load shared indicator settings.'},500);
  }
});
backtesting.put('/api/backtesting/indicator-preferences/:id', requiresLogin, async (c) => {
  const id=c.req.param('id');
  let body:unknown;
  try {body=await c.req.json();} catch {return c.json({error:'Invalid indicator preferences.'},400);}
  if(!sharedIndicatorId(id)||!body||typeof body!=='object')return c.json({error:'Invalid indicator preferences.'},400);
  const input=body as {settings?:unknown;initialize?:unknown};
  const settings=validateSharedIndicatorPreference(input.settings);
  if(!settings||(input.initialize!==undefined&&typeof input.initialize!=='boolean'))return c.json({error:'Invalid indicator preferences.'},400);
  try {
    const db=c.get('db'),userId=c.get('user').id;
    // Synchronous read/merge/write per indicator; an old layout may initialize only a missing key.
    const current=readReplayChartSettings(db,userId)??{version:1 as const,labelUnits:['currency' as const]};
    const prior=current.indicatorPreferences??{};
    if(input.initialize&&prior[id])return c.json({settings:prior[id]});
    if(!prior[id]&&Object.keys(prior).length>=32)return c.json({error:'Too many shared indicators.'},400);
    saveReplayChartSettings(db,userId,{...current,indicatorPreferences:{...prior,[id]:settings}});
    return c.json({settings});
  } catch(err) {
    console.error('Indicator preferences save failed:',err);
    return c.json({error:'Could not save shared indicator settings.'},500);
  }
});

backtesting.get('/api/backtesting/go-to-settings', requiresLogin, (c) => {
  try { return c.json({settings:readGoToSettings(c.get('db'),c.get('user').id)}); }
  catch(err){console.error('Go to settings load failed:',err);return c.json({error:'Could not load Go to settings.'},500);}
});
backtesting.put('/api/backtesting/go-to-settings', requiresLogin, async (c) => {
  let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid Go to settings.'},400);}
  const settings=validateGoToSettings(body);
  if(!settings)return c.json({error:'Enter valid names and times for all Go to options.'},400);
  try{saveGoToSettings(c.get('db'),c.get('user').id,settings);return c.json({settings});}
  catch(err){console.error('Go to settings save failed:',err);return c.json({error:'Could not save Go to settings.'},500);}
});

// Concentration preferences are per profile, independently of chart/account.
backtesting.get('/api/backtesting/concentration-settings', requiresLogin, (c)=>{
  try{return c.json({settings:readConcentrationSettings(c.get('db'),c.get('user').id),profileKey:c.get('user').id});}
  catch(err){console.error('Concentration settings load failed:',err);return c.json({error:'Could not load concentration settings.'},500);}
});
backtesting.put('/api/backtesting/concentration-settings', requiresLogin, async(c)=>{
  let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid concentration settings.'},400);}
  const settings=validateConcentrationSettings(body);
  if(!settings)return c.json({error:'Invalid concentration settings.'},400);
  try{saveConcentrationSettings(c.get('db'),c.get('user').id,settings);return c.json({settings});}
  catch(err){console.error('Concentration settings save failed:',err);return c.json({error:'Could not save concentration settings.'},500);}
});

backtesting.put('/api/backtesting/replay-sessions/:id/risk-profile', requiresLogin, async(c)=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid assignment.'},400);}
 const result=replaySessions.assignReplayRisk(c.get('db'),c.get('user').id,c.req.param('id'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});

// GET /api/backtesting/sessions — list all sessions with stats
backtesting.get('/api/backtesting/sessions', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  try {
    const sessions = await backtestingDb.getSessionsWithStats(db, user.id);
    return c.json({ sessions });
  } catch (err) {
    console.error('getSessions error:', err);
    return c.json({ error: 'Failed to fetch sessions' }, 500);
  }
});

// POST /api/backtesting/sessions — start a new session
backtesting.post('/api/backtesting/sessions', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const body = await c.req.json();
  const { name, ticker, startDate } = body;

  if (!ticker || !startDate) {
    return c.json({ error: 'ticker and startDate are required' }, 400);
  }

  try {
    const session = await backtestingDb.createSession(db, user.id, { name, ticker, startDate });
    return c.json(session);
  } catch (err) {
    console.error('createSession error:', err);
    return c.json({ error: 'Failed to create session' }, 500);
  }
});

// POST /api/backtesting/sessions/:id/end — end a session
backtesting.post('/api/backtesting/sessions/:id/end', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const sessionId = c.req.param('id');
  const body = await c.req.json();
  const { endDate } = body;

  if (!endDate) {
    return c.json({ error: 'endDate is required' }, 400);
  }

  try {
    const session = await backtestingDb.endSession(db, user.id, sessionId, endDate);
    return c.json(session);
  } catch (err) {
    console.error('endSession error:', err);
    return c.json({ error: 'Failed to end session' }, 500);
  }
});

// POST /api/backtesting/sessions/:id/continue — re-activate a session
backtesting.post('/api/backtesting/sessions/:id/continue', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const sessionId = c.req.param('id');

  try {
    const session = await backtestingDb.continueSession(db, user.id, sessionId);
    return c.json(session);
  } catch (err) {
    console.error('continueSession error:', err);
    return c.json({ error: 'Failed to continue session' }, 500);
  }
});

// DELETE /api/backtesting/sessions/:id — delete a session and its trades
backtesting.delete('/api/backtesting/sessions/:id', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const sessionId = c.req.param('id');

  try {
    await backtestingDb.deleteSession(db, user.id, sessionId);
    return c.json({ message: 'Session deleted' });
  } catch (err) {
    console.error('deleteSession error:', err);
    return c.json({ error: 'Failed to delete session' }, 500);
  }
});

// GET /api/backtesting/sessions/:id/trades — list trades for a session
backtesting.get('/api/backtesting/sessions/:id/trades', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const sessionId = c.req.param('id');

  try {
    const trades = await backtestingDb.getTradesForSession(db, user.id, sessionId);
    return c.json({ trades });
  } catch (err) {
    console.error('getTradesForSession error:', err);
    return c.json({ error: 'Failed to fetch trades' }, 500);
  }
});

// GET /api/backtesting/trades — list all trades across sessions
backtesting.get('/api/backtesting/trades', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');

  try {
    const trades = await backtestingDb.getTrades(db, user.id);
    return c.json({ trades });
  } catch (err) {
    console.error('getTrades error:', err);
    return c.json({ error: 'Failed to fetch trades' }, 500);
  }
});

// POST /api/backtesting/trades — add a trade to the active session
backtesting.post('/api/backtesting/trades', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const body = await c.req.json();
  const { sessionId, result, profitFactor, timeOfDay } = body;

  if (!sessionId || !result || profitFactor == null || !timeOfDay) {
    return c.json({ error: 'sessionId, result, profitFactor, and timeOfDay are required' }, 400);
  }
  if (result !== 'win' && result !== 'loss') {
    return c.json({ error: 'result must be "win" or "loss"' }, 400);
  }

  try {
    const trade = await backtestingDb.addTrade(db, user.id, { sessionId, result, profitFactor, timeOfDay });
    return c.json(trade);
  } catch (err) {
    console.error('addTrade error:', err);
    return c.json({ error: 'Failed to add trade' }, 500);
  }
});

// DELETE /api/backtesting/trades/:id — delete a trade
backtesting.delete('/api/backtesting/trades/:id', requiresLogin, async (c) => {
  const user = c.get('user');
  const db = c.get('db');
  const tradeId = c.req.param('id');

  try {
    await backtestingDb.deleteTrade(db, user.id, tradeId);
    return c.json({ message: 'Trade deleted' });
  } catch (err) {
    console.error('deleteTrade error:', err);
    return c.json({ error: 'Failed to delete trade' }, 500);
  }
});

// Separate, read-only analytics catalogue and profile-scoped account selection.
backtesting.get('/api/backtesting/replay-analytics', requiresLogin, (c) =>
  c.json(replaySessions.replayAnalytics(c.get('db'),c.get('user').id)));
backtesting.get('/api/backtesting/account-view', requiresLogin, (c) =>
  c.json({settings:readAccountView(c.get('db'),c.get('user').id)}));
backtesting.put('/api/backtesting/account-view', requiresLogin, async (c) => {
  let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid account selection.'},400);}
  const settings=validateAccountView(body);
  if(!settings)return c.json({error:'Invalid account selection.'},400);
  if(c.req.query('initialize')==='1')return c.json({settings:initializeAccountView(c.get('db'),c.get('user').id,settings)});
  saveAccountView(c.get('db'),c.get('user').id,settings);
  return c.json({settings});
});

// Independent virtual replay accounts. Never write to broker or manual journal tables.
backtesting.get('/api/backtesting/replay-sessions', requiresLogin, (c) =>
  c.json({ sessions: replaySessions.listReplaySessions(c.get('db'),c.get('user').id) }));
backtesting.get('/api/backtesting/practice-availability', requiresLogin, (c) =>
  c.json(replaySessions.practiceAvailability(c.get('db'),c.get('user').id)));
backtesting.post('/api/backtesting/replay-sessions', requiresLogin, async (c) => {
  let body: unknown; try { body = await c.req.json(); } catch { return c.json({error:'Invalid session.'},400); }
  const session = replaySessions.createReplaySession(c.get('db'),c.get('user').id,body);
  return session ? c.json({session},201) : c.json({error:'Choose a valid name and positive starting balance. Backtesting requires a covered date range; virtual practice requires twelve fully covered historical months. Only a completed practice month with positive capital can continue. Refresh the list or restore missing historical data if it changed.'},400);
});
backtesting.get('/api/backtesting/replay-sessions/:id', requiresLogin, (c) => {
  const session = replaySessions.getReplaySession(c.get('db'),c.get('user').id,c.req.param('id'));
  return session ? c.json({session}) : c.json({error:'Session not found.'},404);
});
backtesting.patch('/api/backtesting/replay-sessions/:id', requiresLogin, async (c) => {
  let body: unknown; try { body = await c.req.json(); } catch { return c.json({error:'Invalid session.'},400); }
  const result = replaySessions.renameReplaySession(c.get('db'),c.get('user').id,c.req.param('id'),body);
  return 'error' in result ? c.json({error:result.error},result.status) : c.json(result);
});
backtesting.delete('/api/backtesting/replay-sessions/:id', requiresLogin, async (c) => {
  let body: unknown; try { body = await c.req.json(); } catch { return c.json({error:'Invalid session.'},400); }
  const result = replaySessions.deleteReplaySession(c.get('db'),c.get('user').id,c.req.param('id'),body);
  return 'error' in result ? c.json({error:result.error},result.status) : c.json(result);
});
backtesting.delete('/api/backtesting/replay-accounts/:id', requiresLogin, async (c) => {
  let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid account.'},400);}
  const result=replaySessions.deleteReplayAccount(c.get('db'),c.get('user').id,c.req.param('id'),body);
  return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});
backtesting.post('/api/backtesting/replay-sessions/:id/upgrade-execution',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid execution upgrade request.'},400);}
 const result=await replaySessions.upgradeLegacyReplaySession(c.get('db'),c.get('user').id,c.req.param('id'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});
backtesting.put('/api/backtesting/replay-sessions/:id/checkpoint', requiresLogin, async (c) => {
  let body: unknown; try { body = await c.req.json(); } catch { return c.json({error:'Invalid checkpoint.'},400); }
  const checkpoint=body&&typeof body==='object'?(body as {checkpoint?:{version?:unknown}}).checkpoint:null;
  const result = (checkpoint?.version===2||checkpoint?.version===3)
    ? await replaySessions.saveMultiMarketReplaySession(c.get('db'),c.get('user').id,c.req.param('id'),body)
    : replaySessions.saveReplaySession(c.get('db'),c.get('user').id,c.req.param('id'),body);
  return 'error' in result ? c.json({error:result.error},result.status) : c.json(result);
});
backtesting.get('/api/backtesting/replay-sessions/:id/reviews',requiresLogin,c=>{
 const reviews=listReplayReviews(c.get('db'),c.get('user').id,c.req.param('id'));
 return reviews?c.json({reviews}):c.json({error:'Session not found.'},404);
});
backtesting.get('/api/backtesting/replay-sessions/:id/reviews/:tradeId/drawings',requiresLogin,c=>{
 const snapshots=readReplayDrawingSnapshots(c.get('db'),c.get('user').id,c.req.param('id'),c.req.param('tradeId'));
 return snapshots?c.json({snapshots}):c.json({error:'Saved completed trade not found.'},404);
});
backtesting.put('/api/backtesting/replay-sessions/:id/reviews/:tradeId',requiresLogin,async c=>{
 let body:unknown;try{body=await c.req.json();}catch{return c.json({error:'Invalid review.'},400);}
 const result=writeReplayReview(c.get('db'),c.get('user').id,c.req.param('id'),c.req.param('tradeId'),body);
 return 'error' in result?c.json({error:result.error},result.status):c.json(result);
});
export default backtesting;
