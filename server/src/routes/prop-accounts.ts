import { Hono } from 'hono';
import type { Env, AuthContext } from '../bindings';
import { requiresLogin } from '../middleware/auth';
import { listPropRuleSets, writePropRuleSet, deletePropRuleSet, listPropJourneys, getPropJourney, createPropJourneySafely, resetPropCombineSafely, depositPropBudget, startPropXfa, newPropCombine, closePropXfa, back2FundedPropXfa, safely } from '../db/prop-accounts';
import { requestPropPayout, deletePropJourney } from '../db/replay-sessions';

// Simulated prop firm accounts for Virtual Trading. Owner-scoped; no broker access.
const prop = new Hono<{ Bindings: Env; Variables: AuthContext }>();
const body = async (c: { req: { json: () => Promise<unknown> } }) => { try { return await c.req.json(); } catch { return undefined; } };

prop.get('/api/prop/rule-sets', requiresLogin, c => c.json({ ruleSets: listPropRuleSets(c.get('db'), c.get('user').id) }));
prop.post('/api/prop/rule-sets', requiresLogin, async c => {
  const result = writePropRuleSet(c.get('db'), c.get('user').id, null, await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.put('/api/prop/rule-sets/:id', requiresLogin, async c => {
  const result = writePropRuleSet(c.get('db'), c.get('user').id, c.req.param('id'), await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});
prop.delete('/api/prop/rule-sets/:id', requiresLogin, async c => {
  const result = deletePropRuleSet(c.get('db'), c.get('user').id, c.req.param('id'), await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});
prop.get('/api/prop/journeys', requiresLogin, c => c.json({ journeys: listPropJourneys(c.get('db'), c.get('user').id) }));
prop.get('/api/prop/journeys/:id', requiresLogin, c => {
  const journey = getPropJourney(c.get('db'), c.get('user').id, c.req.param('id'));
  return journey ? c.json({ journey }) : c.json({ error: 'Journey not found.' }, 404);
});
prop.post('/api/prop/journeys', requiresLogin, async c => {
  const result = createPropJourneySafely(c.get('db'), c.get('user').id, await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.post('/api/prop/journeys/:id/reset', requiresLogin, c => {
  const result = resetPropCombineSafely(c.get('db'), c.get('user').id, c.req.param('id'));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.post('/api/prop/journeys/:id/deposit', requiresLogin, async c => {
  const result = depositPropBudget(c.get('db'), c.get('user').id, c.req.param('id'), await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});
prop.post('/api/prop/journeys/:id/xfa', requiresLogin, async c => {
  const raw = await body(c), db = c.get('db'), owner = c.get('user').id;
  const result = safely(() => startPropXfa(db, owner, c.req.param('id'), raw));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.post('/api/prop/journeys/:id/new-combine', requiresLogin, c => {
  const result = safely(() => newPropCombine(c.get('db'), c.get('user').id, c.req.param('id')));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.delete('/api/prop/journeys/:id', requiresLogin, c => {
  const result = deletePropJourney(c.get('db'), c.get('user').id, c.req.param('id'));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});
prop.post('/api/prop/journeys/:id/back2funded', requiresLogin, async c => {
  const raw = await body(c), db = c.get('db'), owner = c.get('user').id;
  const result = safely(() => back2FundedPropXfa(db, owner, c.req.param('id'), raw));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result, 201);
});
prop.post('/api/prop/journeys/:id/close-xfa', requiresLogin, async c => {
  const result = closePropXfa(c.get('db'), c.get('user').id, c.req.param('id'), await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});
prop.post('/api/prop/sessions/:id/payout', requiresLogin, async c => {
  const result = requestPropPayout(c.get('db'), c.get('user').id, c.req.param('id'), await body(c));
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result);
});

export default prop;
