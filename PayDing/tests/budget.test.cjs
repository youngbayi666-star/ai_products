const test = require('node:test');
const assert = require('node:assert/strict');
const { allocate, confirmPay, earlyBills, parseMoney, recordUse, sampleState } = require('../budget.js');

test('uses actual income and funds envelopes in the chosen order', () => {
  const state = sampleState();
  const result = allocate(700000, state.plan.items);
  assert.deepEqual(result.rows.map((row) => row.amount), [220000, 260000, 180000, 40000, 0]);
  assert.equal(result.shortfall, 100000);
  assert.equal(result.unassigned, 0);
  const changedOrder = allocate(300000, [...state.plan.items].reverse());
  assert.deepEqual(changedOrder.rows.map((row) => row.amount), [50000, 90000, 160000, 0, 0]);
});
test('preserves extra income and fractional currency amounts exactly', () => {
  const result = allocate(800099, sampleState().plan.items);
  assert.equal(result.unassigned, 99);
  assert.equal(result.shortfall, 0);
  assert.equal(parseMoney('7,000.10'), 700010);
  assert.equal(parseMoney('1.001'), null);
  assert.equal(parseMoney(''), null);
});
test('checks only bills due before payday against opening cash', () => {
  const { plan } = sampleState();
  plan.items[0].due = '2026-12-05';
  plan.items[1].due = plan.date;
  const result = earlyBills(plan);
  assert.equal(result.rows.length, 1);
  assert.equal(result.shortfall, 155000);
});
test('confirms only once and keeps allocations separate from recorded use', () => {
  const state = sampleState();
  const confirmed = confirmPay(state, 700000);
  assert.equal(confirmPay(confirmed, 800000), confirmed);
  const used = recordUse(confirmed, 'living', 20000);
  assert.equal(used.used.living, 20000);
  assert.equal(used.received.allocation.rows.find((row) => row.id === 'living').amount, 180000);
  assert.equal(recordUse(used, 'living', 160001), used);
});
