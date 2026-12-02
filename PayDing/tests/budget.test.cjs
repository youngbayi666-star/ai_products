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

const { actualBudget, recordEntry, paydayAllocation } = require('../budget.js');
const entry = (id, type, amount, fields = {}) => ({ id, type, amount, date: '2026-12-01', ...fields });

test('unconfirmed plans do not reserve cash and temporary income is immediately available', () => {
  const state = recordEntry(sampleState(), entry('side', 'income', 30000));
  assert.equal(actualBudget(state).available, 95000);
  assert.equal(actualBudget(state).rows.find((row) => row.id === 'living').reserved, 0);
});

test('daily spending consumes its reservation, with only the excess using free cash', () => {
  const state = confirmPay(sampleState(), 700000);
  const updated = recordEntry(state, entry('food', 'expense', 183000, { category: '餐饮' }));
  assert.equal(actualBudget(updated).available, 62000);
  assert.equal(actualBudget(updated).rows.find((row) => row.id === 'living').used, 183000);
  const edited = recordEntry(updated, entry('food', 'expense', 3600, { category: '餐饮' }));
  assert.equal(actualBudget(edited).available, 65000);
  assert.equal(actualBudget(edited).rows.find((row) => row.id === 'living').reserved, 176400);
});

test('a bill paid before payday is not reserved or charged again', () => {
  const state = recordEntry(sampleState(), entry('paid', 'payment', 50000, { itemId: 'debt' }));
  assert.equal(paydayAllocation(state, 700000).rows.find((row) => row.id === 'debt').amount, 170000);
  const confirmed = confirmPay(state, 700000);
  assert.equal(actualBudget(confirmed).rows.find((row) => row.id === 'debt').used, 50000);
  assert.equal(actualBudget(confirmed).rows.find((row) => row.id === 'debt').reserved, 170000);
});

test('paying a reserved bill or making a reserved savings transfer leaves free cash unchanged', () => {
  const state = confirmPay(sampleState(), 700000);
  const paid = recordEntry(state, entry('rent', 'payment', 260000, { itemId: 'rent' }));
  const saved = recordEntry(paid, entry('save', 'transfer', 40000, { itemId: 'savings' }));
  assert.equal(actualBudget(saved).available, 65000);
  assert.equal(actualBudget(saved).rows.find((row) => row.id === 'savings').used, 40000);
});

test('a credit purchase is categorized once and affects cash only when repaid', () => {
  const state = confirmPay(sampleState(), 700000);
  const charged = recordEntry(state, entry('charge', 'credit', 8000, { category: '购物', due: '2027-01-05' }));
  assert.equal(actualBudget(charged).available, 65000);
  assert.equal(actualBudget(charged).credit[0].remaining, 8000);
  const repaid = recordEntry(charged, entry('payment', 'credit-payment', 8000, { itemId: 'charge' }));
  assert.equal(actualBudget(repaid).available, 57000);
  assert.equal(actualBudget(repaid).credit[0].remaining, 0);
});
