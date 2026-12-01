(function () {
  'use strict';

  const demoToday = '2026-12-01';
  const maxMoney = 99999999;

  function sampleState() {
    return {
      plan: {
        date: '2026-12-10',
        opening: 65000,
        expected: 800000,
        items: [
          { id: 'debt', name: '信用卡还款', target: 220000, due: '2026-12-12', kind: 'card', tone: 'violet' },
          { id: 'rent', name: '房租', target: 260000, due: '2026-12-15', kind: 'house', tone: 'blue' },
          { id: 'living', name: '日常生活费', target: 180000, due: '', kind: 'bag', tone: 'peach' },
          { id: 'savings', name: '储蓄', target: 90000, due: '', kind: 'vault', tone: 'green' },
          { id: 'invest', name: '定投', target: 50000, due: '', kind: 'trend', tone: 'pink' },
        ],
      },
      received: null,
      used: {},
    };
  }

  function parseMoney(input) {
    const amount = String(input).trim().replaceAll(',', '');
    if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null;
    const [whole, fraction = ''] = amount.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(cents) && cents <= maxMoney ? cents : null;
  }

  function allocate(income, items) {
    let available = income;
    let targetTotal = 0;
    const rows = items.map((item) => {
      const amount = Math.min(available, item.target);
      available -= amount;
      targetTotal += item.target;
      return { ...item, amount, gap: item.target - amount };
    });
    return { rows, targetTotal, unassigned: available, shortfall: Math.max(0, targetTotal - income) };
  }

  function earlyBills(plan) {
    const rows = plan.items.filter((item) => item.due && item.due < plan.date && item.target > 0);
    const total = rows.reduce((sum, item) => sum + item.target, 0);
    return { rows, total, shortfall: Math.max(0, total - plan.opening) };
  }

  function confirmPay(state, amount) {
    if (state.received || !Number.isSafeInteger(amount) || amount <= 0 || amount > maxMoney) return state;
    return { ...state, received: { amount, allocation: allocate(amount, state.plan.items) } };
  }

  function recordUse(state, id, amount) {
    const row = state.received?.allocation.rows.find((item) => item.id === id);
    if (!row || !Number.isSafeInteger(amount) || amount <= 0) return state;
    const alreadyUsed = state.used[id] ?? 0;
    if (alreadyUsed + amount > row.amount) return state;
    return { ...state, used: { ...state.used, [id]: alreadyUsed + amount } };
  }

  const api = { allocate, confirmPay, demoToday, earlyBills, parseMoney, recordUse, sampleState };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.PayDingBudget = api;
}());
