import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimitBody } from '../app/chatgpt-spend-limits-utils.ts';

test('daily limit creation uses micros, revision and a separate rule', () => {
  assert.deepEqual(dailyLimitBody({ amount: '12.50', start: '2026-12-18', end: '', revision: 3 }), {
    amount_micros: 12500000, expected_revision: 3, window_id: null, start_date: '2026-12-18', end_date: null,
  });
});
test('daily limit edits retain start date and target the selected rule', () => {
  assert.deepEqual(dailyLimitBody({ amount: '20', start: '2026-12-18', end: '2026-12-30', windowId: 'rule_1', revision: 4 }), {
    amount_micros: 20000000, expected_revision: 4, window_id: 'rule_1', end_date: '2026-12-30',
  });
});
test('invalid amounts, revisions and dates are rejected', () => {
  const valid = { amount: '1', start: '2026-12-18', end: '', revision: 0 };
  for (const bad of [{ amount: '' }, { amount: '-1' }, { amount: 'Infinity' }, { amount: '1000000001' },
    { start: '2026-02-30' }, { end: '2026-12-17' }, { revision: -1 }, { windowId: '../other' }]) {
    assert.throws(() => dailyLimitBody({ ...valid, ...bad }));
  }
});
