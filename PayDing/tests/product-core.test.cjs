const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../product-core.js');

const at = Date.parse('2026-01-10T12:00:00+08:00');
const row = (id, kind, target, due = '') => ({ id, name: id, kind, target, due });
const send = (state, type, fields = {}, now = at) => Core.dispatch(state, { type, actorId: 'owner', ...fields }, now);
function change(state, type, fields, now) {
  const result = send(state, type, fields, now);
  assert.equal(result.error, undefined);
  return result.state;
}
function base() {
  return change(Core.emptyState(), 'createProfile', { id: 'owner', name: '用户' });
}
function plan(state, items, fields = {}) {
  return change(state, 'savePlan', { opening: 65000, payday: '2026-01-20', expected: 800000, items, ...fields });
}
const view = (state, actorId = 'owner', now = at) => Core.view(state, actorId, now);
const entry = (id, amount, date = '2026-01-10', fields = {}) => ({ id, type: 'expense', amount, date, ...fields });

test('blank profiles remain private and due liabilities reduce free cash without double counting', () => {
  let state = base();
  assert.equal(view(state).plan, null);
  assert.equal(view(state).budget.cash, 0);
  state = plan(state, [row('card', 'debt', 50000, '2026-01-18')]);
  assert.equal(view(state).budget.available, 15000);
  assert.equal(Core.purchaseImpact(state, 'owner', { amount: 29900, category: '服饰' }, at).fundingGap, 14900);
  state = change(state, 'recordEntry', { entry: entry('pay-card', 50000, undefined, { type: 'repayment', itemId: 'card' }) });
  assert.equal(view(state).budget.available, 15000);
});

test('settlement pays due liabilities first and correction leaves a single salary', () => {
  let state = plan(base(), [row('daily', 'daily', 180000), row('savings', 'saving', 90000),
    row('invest', 'invest', 50000), row('rent', 'bill', 260000, '2026-01-24'), row('loan', 'debt', 220000, '2026-01-23')]);
  const preview = Core.previewSalary(state, 'owner', 700000, '2026-01-10');
  assert.equal(preview.shortfall, 100000);
  assert.equal(preview.rows.find(({ id }) => id === 'savings').gap, 50000);
  state = change(state, 'settleSalary', { amount: 700000, date: '2026-01-10' });
  state = change(state, 'recordEntry', { entry: entry('lunch', 1800, undefined, { itemId: 'daily' }) });
  state = change(state, 'settleSalary', { amount: 750000, date: '2026-01-10' });
  assert.equal(view(state).entries.filter(({ type }) => type === 'salary').length, 1);
  assert.equal(view(state).entries.find(({ id }) => id === 'lunch').amount, 1800);
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 800000, items: [row('loan', 'debt', 220000, '2026-02-23')] });
  const debt = view(state).budget.rows.filter(({ kind }) => kind === 'debt');
  assert.deepEqual(debt.map(({ due }) => due).sort(), ['2026-01-23', '2026-02-23']);
  assert.ok(debt.some(({ carried, reserved }) => carried && reserved > 0));
});

test('bill detection and dismiss do not book, and confirmation, replay and refunds post exactly once', () => {
  let state = plan(base(), []);
  const bill = entry('bill-1', 3000, undefined, { source: 'wechat', sourceId: 'payment-1', merchant: '商户' });
  state = change(state, 'detectBills', { bills: [bill, { ...bill, id: 'bill-duplicate' }] });
  assert.equal(view(state).bills.length, 1);
  assert.equal(view(state).budget.cash, 65000);
  assert.equal(view(state).membership.todayRecorded, false);
  state = change(state, 'confirmBills', { ids: ['bill-1', 'bill-1'] });
  state = change(state, 'detectBills', { bills: [bill, entry('dismiss', 123, undefined, { sourceId: 'dismiss' })] });
  state = change(state, 'dismissBill', { id: 'dismiss' });
  assert.deepEqual(view(state).bills, []);
  assert.equal(view(state).membership.todayRecorded, true);
  assert.equal(view(state).budget.cash, 62000);
  state = change(state, 'detectBills', { bills: [entry('refund', 1200, undefined, { type: 'refund', source: 'wechat', sourceId: 'ref-1', originalSourceId: 'payment-1' })] });
  state = change(state, 'confirmBills', { ids: ['refund'] });
  assert.equal(view(state).budget.cash, 63200);
  assert.deepEqual(view(state).entries.map(({ type }) => type).sort(), ['expense', 'refund']);
});

test('only original eligible teammates vote and all other profiles remain private', () => {
  let state = plan(base(), [row('daily', 'daily', 10000)], { opening: 50000, expected: 10000 });
  state = change(state, 'settleSalary', { amount: 10000, date: '2026-01-10' });
  state = change(state, 'createTeam', { id: 'team', name: '攒钱小队' });
  state = change(state, 'createInvite', { id: 'invite' });
  for (const actorId of ['friend-1', 'friend-2', 'friend-3']) {
    state = change(state, 'createProfile', { id: actorId, name: actorId });
    state = change(state, 'joinTeam', { actorId, inviteId: 'invite' });
  }
  state = change(state, 'requestPurchase', { id: 'request', title: '打算买衣物', amount: 10100, category: 'daily', itemId: 'daily', reason: '换季' });
  const pending = view(state, 'friend-1');
  assert.equal(pending.plan, null);
  assert.equal(pending.budget.cash, 0);
  assert.equal(pending.team.requests[0].required, 2);
  assert.equal(pending.team.requests[0].canVote, true);
  assert.ok(send(state, 'vote', { id: 'request', choice: 'approve' }).error);
  state = change(state, 'vote', { actorId: 'friend-1', id: 'request', choice: 'approve' });
  assert.equal(view(state).team.requests[0].status, 'pending');
  state = change(state, 'vote', { actorId: 'friend-2', id: 'request', choice: 'approve' });
  assert.equal(view(state).team.requests[0].status, 'approved');
  assert.equal(view(state).entries.length, 1);
});

test('distinct record days establish a tier, monthly lock survives historical edits, pro downgrade preserves entries', () => {
  let state = base();
  for (let day = 1; day <= 7; day++) {
    const date = `2026-01-0${day}`;
    state = change(state, 'markNoSpend', { date }, Date.parse(`${date}T12:00:00+08:00`));
  }
  state = change(state, 'recordEntry', { entry: entry('food', 2000, '2026-01-07') });
  assert.equal(view(state).membership.longestStreak, 7);
  assert.equal(view(state).membership.nextPrice, 1500);
  const next = Date.parse('2026-02-04T12:00:00+08:00');
  state = change(state, 'changeMembership', { tier: 'pro' }, next);
  state = change(state, 'editEntry', { id: 'food', changes: { date: '2026-02-04' } }, next);
  state = change(state, 'changeMembership', { tier: 'free' }, next);
  assert.equal(view(state, 'owner', next).membership.settled['2026-01'].nextPrice, 1500);
  assert.equal(view(state, 'owner', next).entries.length, 1);
});

test('the next payday horizon protects partially funded future hard bills after settlement', () => {
  let state = plan(base(), [row('rent', 'bill', 50000, '2026-02-10')], { payday: '2026-01-31' });
  state = change(state, 'settleSalary', { amount: 20000, date: '2026-01-10' });
  assert.equal(view(state).budget.cash, 85000);
  assert.equal(view(state).budget.reserved, 20000);
  assert.equal(view(state).budget.uncovered, 30000);
  assert.equal(view(state).budget.available, 35000);
});

test('source-less lookalikes require review, and linking preserves the previously recorded debit', () => {
  let state = plan(base(), []);
  state = change(state, 'recordEntry', { entry: entry('existing', 2200, undefined, { merchant: '书店' }) });
  state = change(state, 'detectBills', { bills: [
    entry('weak-1', 2200, undefined, { merchant: '书店', time: '12:00:30' }),
    entry('weak-2', 2200, undefined, { merchant: '书店', time: '12:01:00' }),
  ] });
  assert.equal(view(state).bills.length, 2);
  assert.equal(view(state).bills[0].possibleDuplicateId, 'existing');
  assert.equal(view(state).bills[0].time, '12:00:30');
  const attempt = send(state, 'confirmBills', { ids: ['weak-1'] });
  assert.equal(attempt.state, state);
  assert.ok(attempt.error);
  state = change(state, 'confirmBills', { ids: ['weak-1'], linkExisting: { 'weak-1': 'existing' } });
  assert.equal(view(state).budget.cash, 62800);
  assert.equal(view(state).membership.currentStreak, 1);
});

test('no-spend completion cannot use a historical or future day', () => {
  const state = base();
  assert.ok(send(state, 'markNoSpend', { date: '2026-01-09' }).error);
  assert.ok(send(state, 'markNoSpend', { date: '2026-01-11' }).error);
  const marked = change(state, 'markNoSpend', { date: '2026-01-10' });
  assert.equal(view(marked).membership.todayRecorded, true);
});

test('correcting identified amounts and dates retains source identity and books only the confirmed value', () => {
  let state = plan(base(), []);
  const source = entry('wechat-entry', 2200, undefined, { sourceId: 'original', time: '09:30:16' });
  state = change(state, 'detectBills', { bills: [source] });
  state = change(state, 'editBill', { id: source.id, changes: { amount: 2400, date: '2026-01-09' } });
  assert.equal(view(state).bills[0].raw.amount, 2200);
  assert.equal(view(state).bills[0].raw.date, '2026-01-10');
  assert.equal(view(state).budget.cash, 65000);
  state = change(state, 'confirmBills', { ids: [source.id] });
  state = change(state, 'detectBills', { bills: [{ ...source, id: 'duplicate' }] });
  assert.equal(view(state).bills.length, 0);
  assert.equal(view(state).budget.cash, 65000);
  assert.equal(view(state).entries[0].date, '2026-01-09');
  assert.equal(view(state).membership.todayRecorded, false);
});

test('opening balance excludes historical booked cash and still credits refunds received after opening', () => {
  let state = plan(base(), [row('daily', 'daily', 5000)]);
  state = change(state, 'recordEntry', { entry: entry('old-cash', 2000, '2026-01-09', { itemId: 'daily' }) });
  assert.equal(view(state).plan.openingDate, '2026-01-10');
  assert.equal(view(state).budget.cash, 65000);
  assert.equal(view(state).budget.rows[0].used, 0);
  state = change(state, 'recordEntry', { entry: entry('refund-cash', 500, '2026-01-10', { type: 'refund', originalId: 'old-cash' }) });
  assert.equal(view(state).budget.cash, 65500);
  assert.equal(view(state).entries.length, 2);
  state = change(state, 'recordEntry', { entry: entry('old-credit', 50000, '2026-01-08', { type: 'credit', due: '2026-01-19' }) });
  state = change(state, 'recordEntry', { entry: entry('old-repayment', 10000, '2026-01-09', { type: 'repayment', itemId: 'old-credit' }) });
  assert.equal(view(state).budget.cash, 65500);
  assert.equal(view(state).budget.uncovered, 40000);
});

test('a planned purchase cannot claim rent, debt, or savings reserves', () => {
  let state = plan(base(), [
    row('rent', 'bill', 30000, '2026-01-23'), row('debt', 'debt', 15000, '2026-01-23'),
    row('savings', 'saving', 10000), row('daily', 'daily', 10000),
  ], { opening: 0 });
  state = change(state, 'settleSalary', { amount: 65000, date: '2026-01-10' });
  for (const itemId of ['rent', 'debt', 'savings']) {
    const impact = Core.purchaseImpact(state, 'owner', { amount: 10000, category: itemId, itemId }, at);
    assert.equal(impact.overBudget, false);
    assert.equal(impact.fundingGap, 0);
    assert.equal(impact.itemId, '');
  }
  assert.equal(Core.purchaseImpact(state, 'owner', { amount: 10000, category: 'daily', itemId: 'daily' }, at).overBudget, false);
  state = change(state, 'recordEntry', { entry: entry('rent-paid', 30000, undefined, { itemId: 'rent' }) });
  assert.equal(view(state).budget.rows.find(({ id }) => id === 'rent').outstanding, 0);
});

test('salary correction keeps spending after settlement charged to its original salary', () => {
  let state = plan(base(), [row('daily', 'daily', 10000), row('saving', 'saving', 10000)],
    { opening: 0, expected: 20000 });
  state = change(state, 'settleSalary', { amount: 10000, date: '2026-01-10' });
  state = change(state, 'recordEntry', { entry: entry('same-day-expense-after-salary', 4000, undefined, { itemId: 'daily' }) });
  const preview = Core.previewSalary(state, 'owner', 12000, '2026-01-10');
  assert.equal(preview.rows.find(({ id }) => id === 'daily').reserved, 6000);
  assert.equal(preview.rows.find(({ id }) => id === 'saving').reserved, 2000);
  state = change(state, 'settleSalary', { amount: 12000, date: '2026-01-10' });
  assert.equal(view(state).budget.cash, 8000);
  assert.equal(view(state).budget.available, 0);
  assert.equal(view(state).entries.filter(({ type }) => type === 'salary').length, 1);
});

test('a postponed purchase remains private and becomes ready after the next salary', () => {
  let state = plan(base(), []);
  state = change(state, 'createProfile', { id: 'friend', name: '好友' });
  state = change(state, 'deferPurchase', { id: 'headphones', title: '耳机', amount: 29900 });
  assert.equal(view(state).deferredPurchases[0].ready, false);
  assert.equal(view(state, 'friend').deferredPurchases.length, 0);
  assert.equal(view(state).budget.available, 65000);
  state = change(state, 'settleSalary', { amount: 700000, date: '2026-01-10' });
  assert.equal(view(state).deferredPurchases[0].ready, true);
  state = change(state, 'deferPurchase', { id: 'headphones', title: '耳机', amount: 29900 });
  assert.equal(view(state).deferredPurchases[0].ready, false);
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 800000, items: [] });
  const next = Date.parse('2026-02-20T12:00:00+08:00');
  state = change(state, 'settleSalary', { amount: 750000, date: '2026-02-20' }, next);
  assert.equal(view(state, 'owner', next).deferredPurchases[0].ready, true);
});

test('the next cycle cannot count a prior payday a second time', () => {
  let state = plan(base(), []);
  state = change(state, 'settleSalary', { amount: 500000, date: '2026-01-10' });
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 800000, items: [] });
  assert.match(send(state, 'settleSalary', { amount: 500000, date: '2026-01-10' }).error, /晚于上期/);
  assert.equal(view(state).budget.cash, 565000);
  const next = Date.parse('2026-02-18T12:00:00+08:00');
  state = change(state, 'settleSalary', { amount: 550000, date: '2026-02-18' }, next);
  assert.equal(view(state, 'owner', next).entries.filter(({ type }) => type === 'salary').length, 2);
});

test('spending without a budget is distinct from exceeding an explicit zero budget', () => {
  let state = plan(base(), [row('coffee', 'daily', 0)]);
  const noPlan = Core.purchaseImpact(state, 'owner', { amount: 2500, category: '交通' }, at);
  assert.equal(noPlan.budgetStatus, 'unconfigured');
  assert.equal(noPlan.requiresApproval, false);
  const zero = Core.purchaseImpact(state, 'owner', { amount: 2500, itemId: 'coffee' }, at);
  assert.equal(zero.budgetStatus, 'exceeded');
  state = change(state, 'recordEntry', { entry: entry('travel', 2500, undefined, { category: '交通' }) });
  assert.equal(view(state).entries[0].budgetStatus, 'unlinked');
  assert.equal(view(state).entries[0].overBudget, false);
  state = change(state, 'recordEntry', { entry: entry('coffee-entry', 2500, undefined, { itemId: 'coffee' }) });
  assert.equal(view(state).entries.find(({ id }) => id === 'coffee-entry').overBudget, true);
  assert.match(send(state, 'savePlan', { opening: 0, payday: '2026-01-20', expected: 0, items: [row('rent', 'bill', 0)] }).error, /大于/);
});

test('home selects a real next action and marks incomplete estimates', () => {
  assert.equal(view(base()).home.action, 'plan');
  let state = plan(base(), [row('rent', 'bill', 50000, '2026-01-18')]);
  assert.equal(view(state).home.action, 'entry');
  assert.equal(view(state).home.canEstimate, true);
  assert.equal(view(state).budget.available, 15000);
  assert.equal(view(state).home.nextBill.id, 'rent');
  state = plan(base(), [row('rent', 'bill', 90000, '2026-01-18'), row('insurance', 'bill', 10000)]);
  assert.equal(view(state).home.action, 'dueBills');
  assert.equal(view(state).home.missingDueDates, 1);
  const payday = Date.parse('2026-01-20T12:00:00+08:00');
  assert.equal(view(state, 'owner', payday).home.action, 'salary');
  assert.equal(view(state, 'owner', payday).home.canEstimate, false);
  assert.equal(view(state, 'owner', payday).budget.cash, 65000);
  state = change(plan(base(), []), 'settleSalary', { amount: 700000, date: '2026-01-10' });
  assert.equal(view(state).home.canEstimate, false, 'settling salary does not confirm the following payday date');
});

test('stopping a goal releases unused money and keeps ledger links and unpaid obligations', () => {
  let state = plan(base(), [row('rent', 'bill', 10000, '2026-01-18'), row('goal', 'saving', 30000)]);
  state = change(state, 'settleSalary', { amount: 40000, date: '2026-01-10' });
  state = change(state, 'recordEntry', { entry: entry('deposit', 5000, undefined, { type: 'transfer', itemId: 'goal' }) });
  state = change(state, 'stopBudgetItem', { id: 'goal' });
  assert.equal(view(state).budget.reserved, 10000);
  assert.equal(view(state).budget.available, 90000);
  assert.equal(view(state).entries.find(({ id }) => id === 'deposit').itemId, 'goal');
  state = change(state, 'stopBudgetItem', { id: 'rent' });
  assert.equal(view(state).budget.rows.find(({ id }) => id === 'rent').reserved, 10000);
  assert.equal(view(state).plan.items.find(({ id }) => id === 'rent').stopped, true);
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 0, items: [] });
  assert.deepEqual(view(state).budget.rows.map(({ id, due }) => [id, due]), [['rent','2026-01-18']]);
  assert.equal(view(state).history[0].plan.id, 'cycle-1');
});

test('selected soft-project reserves roll once and a confirmed next payday controls home', () => {
  let state = plan(base(), [row('goal', 'saving', 30000), row('shopping', 'daily', 10000)], { nextPayday: '2026-02-20' });
  state = change(state, 'settleSalary', { amount: 40000, date: '2026-01-10' });
  const nextDate = Date.parse('2026-02-20T12:00:00+08:00');
  assert.equal(view(state, 'owner', nextDate).home.action, 'nextCycle');
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 0,
    items: [{ ...row('goal-next', 'saving', 30000), fromItemId: 'goal' }] });
  assert.deepEqual(view(state).budget.rows.map(({ id, reserved }) => [id, reserved]), [['goal-next',30000]]);
  state = change(state, 'settleSalary', { amount: 30000, date: '2026-02-20' }, nextDate);
  assert.equal(view(state, 'owner', nextDate).budget.reserved, 30000);
});

test('zero items stay empty after payday settlement and the next cycle', () => {
  let state = plan(base(), []);
  assert.deepEqual(view(state).budget.rows, []);
  state = change(state, 'settleSalary', { amount: 700000, date: '2026-01-10' });
  assert.equal(view(state).salary.unassigned, 700000);
  assert.deepEqual(view(state).budget.rows, []);
  state = change(state, 'startCycle', { payday: '2026-02-20', expected: 0, items: [] });
  assert.deepEqual(view(state).plan.items, []);
});

test('monthly rules retain the original day through short months and carry unpaid bills separately', () => {
  assert.equal(Core.nextMonthlyDate('2026-01-31', 31), '2026-02-28');
  assert.equal(Core.nextMonthlyDate('2026-02-28', 31), '2026-03-31');
  assert.equal(Core.nextMonthlyDate('2028-01-31', 31), '2028-02-29');
  assert.equal(Core.nextMonthlyDate('2026-12-31', 31), '2027-01-31');
  let state = plan(base(), [{ ...row('rent', 'bill', 30000, '2026-01-31'), repeatDay: 31 }], { payday: '2026-01-31', paydayDay: 31 });
  assert.equal(view(state).plan.paydayDay, 31);
  assert.equal(view(state).plan.items[0].repeatDay, 31);
  state = change(state, 'startCycle', { payday: '2026-02-28', expected: 800000, items: [{ ...row('next-rent', 'bill', 30000, '2026-02-28'), repeatDay: 31, fromItemId: 'rent' }] });
  assert.equal(view(state).plan.paydayDay, 31);
  assert.equal(view(state).plan.items.find(i => i.id === 'next-rent').repeatDay, 31);
  assert.equal(view(state).plan.items.find(i => i.id === 'rent').due, '2026-01-31');
  assert.equal(view(state).entries.length, 0);
});

test('discretionary funds account for unpaid obligations and unfinished goals exactly once', () => {
  let state = plan(base(), [row('rent','bill',300000,'2026-01-15'), row('loan','debt',150000,'2026-01-18'), row('save','saving',200000), row('invest','invest',100000), row('daily','daily',250000)], {opening:1000000, expected:0});
  const check = (cash, necessary, goals, free) => { const b = view(state).budget; assert.deepEqual([b.cash,b.necessaryRemaining,b.goalsRemaining,b.discretionary], [cash,necessary,goals,free]); };
  check(1000000,450000,300000,250000);
  state = change(state,'recordEntry',{entry:entry('rent-paid',300000,undefined,{itemId:'rent'})});
  check(700000,150000,300000,250000);
  state = change(state,'recordEntry',{entry:entry('loan-paid',50000,undefined,{type:'repayment',itemId:'loan'})});
  check(650000,100000,300000,250000);
  state = change(state,'recordEntry',{entry:entry('save-paid',200000,undefined,{type:'transfer',itemId:'save'})});
  check(450000,100000,100000,250000);
  state = change(state,'recordEntry',{entry:entry('daily-paid',30000,undefined,{itemId:'daily'})});
  check(420000,100000,100000,220000);
});

test('discretionary shortfall distinguishes essential shortfall from full plan gap', () => {
  const items = [row('rent','bill',300000),row('loan','debt',150000),row('save','saving',200000),row('invest','invest',100000)];
  const funded = view(plan(base(),items,{opening:600000,expected:0})).budget;
  assert.deepEqual([funded.discretionary,funded.essentialShortfall,funded.planShortfall],[0,0,150000]);
  const short = view(plan(base(),items,{opening:300000,expected:0})).budget;
  assert.deepEqual([short.discretionary,short.essentialShortfall,short.planShortfall],[0,150000,450000]);
});

test('displayed reserved funds cannot exceed actual remaining cash', () => {
  let state = plan(base(), [row('rent','bill',10000,'2026-01-20')], {opening:0, expected:10000});
  state = change(state, 'settleSalary', {amount:10000, date:'2026-01-10'});
  state = change(state, 'recordEntry', {entry:entry('unplanned',8000)});
  const budget = view(state).budget;
  assert.equal(budget.rows.find(item => item.id === 'rent').actualReserved, 2000);
  assert.equal(budget.discretionary, 0);
  assert.equal(budget.essentialShortfall, 8000);
});

test('goal reservations cannot claim cash needed for unfunded essential obligations', () => {
  let state = plan(base(), [row('save','saving',10000)], {opening:0, expected:10000});
  state = change(state,'settleSalary',{amount:10000,date:'2026-01-10'});
  state = plan(state, [row('save','saving',10000), row('rent','bill',10000,'2026-01-20')], {opening:0, expected:10000});
  const b = view(state).budget;
  assert.equal(b.rows.find(item => item.id === 'rent').actualReserved, 0);
  assert.equal(b.rows.find(item => item.id === 'save').actualReserved, 0);
});

test('purchase preview protects unfinished goals using the same discretionary basis as the homepage', () => {
  const state = plan(base(), [row('rent','bill',300000), row('loan','debt',150000), row('save','saving',200000), row('invest','invest',100000)], {opening:1000000, expected:0});
  const impact = Core.purchaseImpact(state, 'owner', {amount:260000, category:'购物'}, at);
  assert.equal(impact.available, 250000);
  assert.equal(impact.fundingGap, 10000);
});

test('onboarding preserves unknown and zero independently and initializes monthly plans', () => {
  let state = change(base(), 'completeOnboarding', {opening:0, paydayDay:31, monthEnd:false, irregular:false, expected:1000000, fixedStatus:'known',creditStatus:'none',items:[{id:'rent-onboarding',name:'房租',kind:'bill',target:300000,due:'2026-01-15',repeatDay:15}]});
  let model = view(state);
  assert.equal(model.plan.openingKnown,true);
  assert.equal(model.plan.opening,0);
  assert.equal(model.plan.payday,'2026-01-31');
  assert.equal(model.plan.expected,1000000);
  assert.equal(model.budget.cash,0);
  assert.equal(model.plan.creditStatus,'none');
  state = change(base(), 'completeOnboarding', {opening:null,paydayDay:null,monthEnd:false,irregular:true,expected:null,fixedStatus:'unknown',creditStatus:'unknown',items:[]});
  model = view(state);
  assert.equal(model.plan.openingKnown,false);
  assert.equal(model.plan.payday,'');
  assert.equal(model.plan.fixedStatus,'unknown');
  assert.equal(model.plan.expectedKnown,false);
});

test('onboarding without payday can add a plan without changing unknown money to zero', () => {
  let state = change(base(), 'completeOnboarding', {opening:null,paydayDay:null,expected:null,fixedStatus:'unknown',creditStatus:'unknown',items:[]});
  const old = view(state).plan;
  state = change(state, 'savePlan', {...old,items:[{id:'later-rent',name:'房租',kind:'bill',target:300000,due:'',monthly:true}]});
  const result = view(state).plan;
  assert.equal(result.openingKnown,false);
  assert.equal(result.expectedKnown,false);
  assert.equal(result.payday,'');
  assert.equal(result.items[0].monthly,true);
});

test('credit spending without known due date immediately reduces discretionary funds without changing cash', () => {
  let state=plan(base(),[],{opening:500000,expected:0});
  state=change(state,'recordEntry',{entry:entry('credit-undated',30000,undefined,{type:'credit',category:'购物'})});
  const b=view(state).budget;
  assert.equal(b.cash,500000); assert.equal(b.discretionary,470000);
});
