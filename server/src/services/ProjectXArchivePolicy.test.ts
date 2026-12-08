import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scheduleProjectXArchivePoll} from './ProjectXArchivePolicy';

test('archive polling waits two seconds between polls and recovers from failures without overlap', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let starts = 0, errors = 0, finish!: () => void;
  scheduleProjectXArchivePoll(async () => {
    starts++;
    if (starts === 1) await new Promise<void>(resolve => { finish = resolve; });
    if (starts === 2) throw new Error('fixture');
  }, () => { errors++; });

  t.mock.timers.tick(1999);
  assert.equal(starts, 0);
  t.mock.timers.tick(1);
  assert.equal(starts, 1);
  t.mock.timers.tick(30_000);
  assert.equal(starts, 1);

  finish();
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(1999);
  assert.equal(starts, 1);
  t.mock.timers.tick(1);
  assert.equal(starts, 2);
  await Promise.resolve();
  assert.equal(errors, 1);
  t.mock.timers.tick(2000);
  assert.equal(starts, 3);
});
