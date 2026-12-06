(function () {
  'use strict';

  const demoToday = '2026-12-01';
  const maxMoney = 99999999;
  const freeQuickEntryLimit = 5;
  const wholeCurrency = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
  const fractionalCurrency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

  function formatMoney(cents, { currency = true, showPlus = false } = {}) {
    const sign = cents < 0 ? '−' : showPlus && cents > 0 ? '+' : '';
    const formatter = cents % 100 === 0 ? wholeCurrency : fractionalCurrency;
    return `${sign}${currency ? '¥' : ''}${formatter.format(Math.abs(cents) / 100)}`;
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

  function earlyBills(plan, actual) {
    const rows = (actual?.rows ?? plan.items)
      .filter((item) => item.due && item.due < plan.date)
      .map((item) => ({ ...item, target: Math.max(0, item.target - (item.used ?? 0)) }))
      .filter((item) => item.target > 0);
    const total = rows.reduce((sum, item) => sum + item.target, 0);
    return { rows, total, shortfall: Math.max(0, total - Math.max(0, actual?.cash ?? plan.opening)) };
  }

  function paydayAllocation(state, income) {
    const items = actualBudget(state).rows.filter((item) => !item.oneOff).map(({ reserved, used, funded, ...item }) => {
      const alreadyRecorded = Math.min(used, item.target);
      return { ...item, target: item.target - alreadyRecorded, alreadyRecorded };
    });
    return allocate(income, items);
  }

  function confirmPay(state, amount) {
    if (state.received || !Number.isSafeInteger(amount) || amount <= 0 || amount > maxMoney) return state;
    return { ...state, received: { amount, allocation: paydayAllocation(state, amount) } };
  }

  function recordUse(state, id, amount) {
    const row = state.received?.allocation.rows.find((item) => item.id === id);
    if (!row || !Number.isSafeInteger(amount) || amount <= 0) return state;
    const alreadyUsed = state.used[id] ?? 0;
    if (alreadyUsed + amount > row.amount) return state;
    return { ...state, used: { ...state.used, [id]: alreadyUsed + amount } };
  }

  function actualBudget(state) {
    const entries = state.entries ?? [];
    const paid = { ...state.used };
    const repayments = Object.create(null);
    let cash = state.plan.opening + (state.received?.amount ?? 0)
      - Object.values(paid).reduce((sum, amount) => sum + amount, 0);
    for (const entry of entries) {
      if (!entry.archived) {
        if (entry.type === 'income') cash += entry.amount;
        else if (entry.type !== 'credit') cash -= entry.amount;
      }
      if (entry.type === 'credit-payment') {
        repayments[entry.itemId] = (repayments[entry.itemId] ?? 0) + entry.amount;
      } else if (!entry.archived && entry.itemId) {
        paid[entry.itemId] = (paid[entry.itemId] ?? 0) + entry.amount;
      }
    }
    let reservedTotal = 0;
    const rows = state.plan.items.map((item) => {
      const allocation = state.received?.allocation.rows.find((row) => row.id === item.id);
      const used = paid[item.id] ?? 0;
      const funded = (allocation ? allocation.amount + (allocation.alreadyRecorded ?? 0) : 0) + (state.balanceReserves?.[item.id] ?? 0);
      const reserved = Math.max(0, funded - used);
      reservedTotal += reserved;
      return { ...item, used, funded, reserved };
    });
    const credit = entries.filter((entry) => entry.type === 'credit').map((entry) => ({
      ...entry, remaining: entry.amount - (repayments[entry.id] ?? 0),
    }));
    return { cash, available: cash - reservedTotal, reservedTotal, rows, credit };
  }

  function recordEntry(state, entry) {
    if (!entry.id || !Number.isSafeInteger(entry.amount) || entry.amount <= 0 ||
      entry.amount > maxMoney || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return state;
    if (entry.type === 'expense' && entry.itemId === undefined) {
      entry = { ...entry, itemId: state.plan.items.find((item) => item.kind === 'bag')?.id };
    }
    const entries = state.entries ?? [];
    const previous = entries.find((record) => record.id === entry.id);
    const others = entries.filter((record) => record.id !== entry.id);
    const actual = actualBudget({ ...state, entries: others });
    const item = actual.rows.find((row) => row.id === entry.itemId);
    let valid = false;
    switch (entry.type) {
      case 'income':
        valid = !entry.itemId;
        break;
      case 'expense':
        valid = !entry.itemId || item?.kind === 'bag';
        break;
      case 'payment':
        valid = ['card', 'house'].includes(item?.kind);
        break;
      case 'transfer':
        valid = ['vault', 'trend'].includes(item?.kind);
        break;
      case 'credit': {
        const repaid = others.filter((record) => record.type === 'credit-payment' && record.itemId === entry.id)
          .reduce((sum, record) => sum + record.amount, 0);
        valid = !entry.itemId && /^\d{4}-\d{2}-\d{2}$/.test(entry.due) &&
          entry.due >= entry.date && entry.amount >= repaid;
        break;
      }
      case 'credit-payment': {
        const charge = actual.credit.find((record) => record.id === entry.itemId);
        valid = Boolean(charge && entry.amount <= charge.remaining);
        break;
      }
    }
    if (!valid || (previous && (entry.type !== previous.type || entry.itemId !== previous.itemId))) return state;
    return { ...state, entries: previous ? entries.map((record) => record.id === entry.id ? entry : record) : [...entries, entry] };
  }

  function membershipStatus(state) {
    const mode = state.membership?.mode === 'free' ? 'free' : 'trial';
    return {
      mode,
      remaining: mode === 'free' ? Math.max(0, freeQuickEntryLimit - (state.membership?.quickEntriesUsed ?? 0)) : null,
      limit: freeQuickEntryLimit,
    };
  }

  function setMembership(state, mode) {
    if (!['free', 'trial'].includes(mode) || membershipStatus(state).mode === mode) return state;
    return { ...state, membership: { ...state.membership, mode } };
  }

  function recordQuickEntry(state, entry) {
    const { mode, remaining } = membershipStatus(state);
    if (remaining === 0 || state.entries?.some((record) => record.id === entry.id)) return state;
    const next = recordEntry(state, entry);
    if (next === state || mode === 'trial') return next;
    return { ...next, membership: { mode, quickEntriesUsed: (state.membership?.quickEntriesUsed ?? 0) + 1 } };
  }

  const api = {
    actualBudget, allocate, confirmPay, demoToday, earlyBills, formatMoney, membershipStatus, parseMoney,
    paydayAllocation, recordEntry, recordQuickEntry, recordUse, sampleState, setMembership,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.PayDingBudget = api;
}());
