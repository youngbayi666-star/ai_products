const assert = require('node:assert/strict');
const { test } = require('node:test');
const { actualBudget, confirmPay, recordEntry, sampleState } = require('./budget');
const { applyImport, availableImports, createTeam, defer, importPreview, inviteDetails, inviteUrl, joinTeam, planRequest, propose,
  readCsv, requestStatus, revise, rollPayday, settle, teamState, vote } = require('./mini-data');

const date = '2026-12-10';
const bill = { id: 'wechat-headphones', wechatId: 'wechat-headphones', amount: 29900, date, type: 'expense', source: 'wechat' };
const parsed = { entries: [bill], skipped: 0, repeated: 0 };
const initial = () => confirmPay(sampleState(), 700000);
const approve = (state) => vote(state, 'headphones', 'nan', 'yes');

test('a manually recorded approved expense reconciles without repeating the debit', () => {
  const paid = settle(approve(initial()), 'headphones', 'me', date);
  const original = paid.entries[0];
  assert.equal(actualBudget(paid).available, 35100);
  assert.equal(applyImport(paid, parsed, {}).state, paid);
  const result = applyImport(paid, parsed, { [bill.id]: original.id });
  assert.equal(result.linked, 1);
  assert.equal(result.state.entries.length, 1);
  assert.equal(actualBudget(result.state).cash, actualBudget(paid).cash);
  assert.equal(importPreview(result.state, parsed).repeated, 1);
});

test('linking an imported approval reclassifies the spend without changing cash', () => {
  const state = applyImport(approve(initial()), parsed, {}).state;
  assert.equal(actualBudget(state).available, 65000);
  const linked = settle(state, 'headphones', 'me', date, bill.id);
  assert.equal(actualBudget(linked).cash, actualBudget(state).cash);
  assert.equal(actualBudget(linked).available, 35100);
  assert.equal(availableImports(linked, { amount: 29900 }).length, 0);
  assert.equal(settle(linked, 'headphones', 'me', date, bill.id), linked);
});

test('a CSV preview counts duplicate and out-of-period payments and parses quoted money', () => {
  const csv = ['交易时间,收/支,金额（元）,当前状态,交易单号,商品',
    '2026-12-10,支出,"￥1,020.01",支付成功,abc,"设备, 配件"',
    '2026-12-10,支出,18,支付成功,abc,重复',
    '2026-11-30,支出,20,支付成功,xyz,上一期'].join('\r\n');
  const result = readCsv(csv, '2026-12');
  assert.equal(result.entries[0].amount, 102001);
  assert.equal(result.entries[0].note, '设备, 配件');
  assert.equal(result.repeated, 1);
  assert.equal(result.skipped, 1);
});

const now = Date.UTC(2026, 11, 10);
const day = 24 * 60 * 60 * 1000;
const draft = { id: 'tickets', title: '篮球票', amount: 62000, detail: '周末约朋友看球', alternative: '看台票' };
const request = (state, id = draft.id) => teamState(state).requests.find((item) => item.id === id);

test('only funded requests can be submitted; deadline and reasons survive reload', () => {
  const state = initial();
  assert.equal(propose(state, { ...draft, amount: 65100 }, now), state);
  assert.equal(propose(state, { ...draft, detail: '' }, now), state);
  const pending = propose(state, draft, now);
  const voted = vote(pending, draft.id, 'yu', 'no', '等发薪', now + 1);
  assert.equal(actualBudget(voted).available, 65000);
  const stored = request(JSON.parse(JSON.stringify(voted)));
  assert.equal(stored.reasons.yu, '等发薪');
  assert.equal(requestStatus(stored, now + day), 'expired');
  assert.equal(vote(voted, draft.id, 'nan', 'yes', '', now + day), voted);
});

test('a revised amount needs fresh votes, and payment rechecks currently available funds', () => {
  const pending = propose(initial(), draft, now);
  const voted = vote(pending, draft.id, 'yu', 'yes', '', now + 1);
  const revised = revise(voted, draft.id, { ...draft, amount: 60000 }, now + 2);
  assert.deepEqual(request(revised).votes, {});
  let approved = vote(revised, draft.id, 'yu', 'yes', '', now + 3);
  approved = vote(approved, draft.id, 'nan', 'yes', '', now + 4);
  const spent = recordEntry(approved, { id: 'other', type: 'expense', itemId: '', date, amount: 6000 });
  assert.equal(settle(spent, draft.id, 'me', date, '', 60000), spent);
  assert.equal(settle(spent, draft.id, 'me', date, '', 60001), spent);
  const paid = settle(spent, draft.id, 'me', date, '', 59000);
  assert.equal(actualBudget(paid).available, 0);
  assert.equal(request(paid).paidAmount, 59000);
});

test('deferred requests recheck a newly confirmed payday and can fund a plan item once', () => {
  const approved = approve(initial());
  const held = defer(approved, 'headphones');
  assert.equal(request(held, 'headphones').status, 'deferred');
  assert.equal(planRequest(held, 'headphones'), held);
  const state = recordEntry(held, { id: 'earlier', type: 'expense', date, amount: 10000 });
  const next = rollPayday(state, '2027-01-10', 850000);
  assert.equal(next.entries[0].archived, true);
  assert.equal(actualBudget(next).available, 115000);
  assert.equal(actualBudget(next).rows.find((row) => row.id === 'living').reserved, 350000);
  const planned = planRequest(next, 'headphones');
  assert.equal(actualBudget(planned).cash, actualBudget(next).cash);
  assert.equal(actualBudget(planned).available, 85100);
  assert.equal(planRequest(planned, 'headphones'), planned);
  const paid = settle(planned, 'headphones', 'me', '2027-01-10', '', 19900);
  assert.equal(actualBudget(paid).available, 95100);
  assert.equal(request(paid, 'headphones').paidAmount, 19900);
});

test('the new cycle keeps unpaid credit and does not match unrelated archived payments', () => {
  const paid = settle(approve(initial()), 'headphones', 'me', date);
  const credit = recordEntry(paid, { id: 'credit', type: 'credit', date, due: '2027-01-15', amount: 40000 });
  const partial = recordEntry(credit, { id: 'repayment', type: 'credit-payment', date, itemId: 'credit', amount: 20000 });
  const next = rollPayday(partial, '2027-01-10', 800000);
  const actual = actualBudget(next);
  assert.equal(actual.available, 15100);
  assert.equal(actual.credit[0].remaining, 20000);
  assert.equal(importPreview(next, { ...parsed, entries: [{ ...bill, date: '2027-01-10' }] }).rows[0].matches.length, 0);
  const repaid = recordEntry(next, { id: 'repaid-next', type: 'credit-payment', date: '2027-01-10', itemId: 'credit', amount: 20000 });
  assert.equal(actualBudget(repaid).credit[0].remaining, 0);
});

test('a new squad grows through invitations and approval uses its original electorate', () => {
  const invite = { id: 'squad-2026', name: '发薪不吃土' };
  const state = createTeam(initial(), invite);
  assert.deepEqual(teamState(state).members, { me: '我' });
  assert.equal(propose(state, draft, now), state);
  const joined = joinTeam(state, invite, '阿予');
  assert.deepEqual(teamState(joined).members, { me: '我', yu: '阿予' });
  assert.equal(joinTeam(joined, invite, '阿予'), joined);
  assert.equal(joinTeam(joined, { ...invite, id: 'other-squad' }, '小南'), joined);
  const pending = propose(joined, draft, now);
  const expanded = joinTeam(pending, invite, '小南');
  assert.equal(vote(expanded, draft.id, 'nan', 'yes', '', now + 1), expanded);
  assert.equal(request(vote(expanded, draft.id, 'yu', 'yes', '', now + 1)).status, 'approved');
});

test('an invitation contains squad identity only and an offline export uses the public site', () => {
  const details = { id: 'sample-test-123', name: '月底&不吃土', amount: 65000 };
  const shared = new URL(inviteUrl(details, 'file:///C:/PayDing.html'));
  assert.equal(shared.origin, 'https://youngbayi666-star.github.io');
  assert.equal(shared.pathname, '/ai_products/PayDing/');
  assert.equal(inviteUrl(details, shared.origin + '/ai_products/PayDing/mini-web/?old=1'), shared.href);
  assert.deepEqual(inviteDetails(shared.hash), { id: details.id, name: details.name });
  assert.equal(inviteDetails('#invite=http%3A%2F%2Fexample.com&team=好友'), null);
});
