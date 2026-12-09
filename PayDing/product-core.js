(function () {
  'use strict';

  const dayMs = 86400000;
  const maxMoney = 99999999;
  const prices = [{ days: 7, discount: 300 }, { days: 14, discount: 600 },
    { days: 21, discount: 900 }, { days: 28, discount: 1200 }];
  const kinds = ['debt', 'bill', 'daily', 'saving', 'invest'];
  const entryTypes = ['expense', 'income', 'credit', 'repayment', 'transfer', 'refund'];
  const membershipEntries = ['expense', 'income', 'credit', 'repayment', 'transfer'];
  const dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  class InputError extends Error {}

  function requireInput(condition, message) {
    if (!condition) throw new InputError(message);
  }

  function dateKey(now = Date.now()) {
    return dateFormatter.format(now);
  }

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const iso = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(iso) && new Date(iso).toISOString().slice(0, 10) === value;
  }

  function previousDay(date) {
    return new Date(Date.parse(date + 'T00:00:00Z') - dayMs).toISOString().slice(0, 10);
  }

  function previousMonth(month) {
    return previousDay(month + '-01').slice(0, 7);
  }

  function nextMonthDate(date, anchorDay = Number(date.slice(-2))) {
    const [year, month, day] = date.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(anchorDay, lastDay))).toISOString().slice(0, 10);
  }

  function money(value, zero = false) {
    return Number.isSafeInteger(value) && value >= (zero ? 0 : 1) && value <= maxMoney;
  }

  function validId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.:@-]{0,127}$/.test(value)
      && !Object.hasOwn(Object.prototype, value) && value !== '__proto__';
  }

  function field(value, limit = 90) {
    return typeof value === 'string' ? value.trim().slice(0, limit) : '';
  }

  function emptyState() {
    return { profiles: {}, teams: {}, invites: {} };
  }

  function newProfile(id, name) {
    return { id, name, opening: 0, openingDate: null, plan: null, salary: null, entries: [], bills: [],
      teamId: null, tier: 'free', marks: [], settled: {}, deferredPurchases: [], history: [] };
  }

  function isRigid(item) {
    return item.kind === 'debt' || item.kind === 'bill';
  }

  function byDue(first, second) {
    return (first.due || '9999-12-31').localeCompare(second.due || '9999-12-31');
  }

  function refundOf(entries, original) {
    return entries.reduce((total, entry) => total + (entry.type === 'refund' && entry.originalId === original ? entry.amount : 0), 0);
  }

  function cashBalance(profile) {
    const creditIds = new Set(profile.entries.filter(({ type }) => type === 'credit').map(({ id }) => id));
    return profile.entries.reduce((cash, entry) => {
      if (entry.date < (profile.openingDate ?? '') || entry.type === 'credit'
        || (entry.type === 'refund' && creditIds.has(entry.originalId))) return cash;
      return cash + (['income', 'salary', 'refund'].includes(entry.type) ? entry.amount : -entry.amount);
    }, profile.opening);
  }

  function budgetRows(profile, received = profile.salary) {
    const items = profile.plan?.items ?? [];
    const carry = profile.plan?.carry ?? {};
    const credits = profile.entries.filter(({ type }) => type === 'credit').map((entry) => ({
      id: entry.id, name: entry.merchant || entry.category || '信用消费', kind: 'debt',
      target: entry.amount - refundOf(profile.entries, entry.id), due: entry.due, credit: true,
      carried: Object.hasOwn(carry, entry.id),
    }));
    const byEntry = new Map(profile.entries.map((entry) => [entry.id, entry]));
    const creditIds = new Set(credits.map(({ id }) => id));
    const usedByItem = new Map();
    for (const entry of profile.entries) {
      const original = entry.type === 'refund' ? byEntry.get(entry.originalId) : null;
      const itemId = original?.itemId ?? entry.itemId;
      const withinOpening = (original?.date ?? entry.date) >= (profile.openingDate ?? '');
      if (itemId && (withinOpening || creditIds.has(itemId)) && !['income', 'salary'].includes(entry.type)) {
        const delta = original?.type === 'credit' || (original && ['income', 'salary'].includes(original.type)) ? 0
          : entry.type === 'refund' ? -entry.amount : entry.amount;
        usedByItem.set(itemId, (usedByItem.get(itemId) ?? 0) + delta);
      }
    }
    return [...items, ...credits].map((item) => {
      const used = Math.max(0, usedByItem.get(item.id) ?? 0);
      const outstanding = Math.max(0, item.target - used);
      const planned = received?.allocation?.[item.id];
      const funded = (carry[item.id] ?? 0) + (planned?.amount ?? 0) + (planned?.used ?? 0);
      const reserved = Math.min(outstanding, Math.max(0, funded - used));
      return { ...item, used, outstanding, funded, reserved, available: reserved,
        amount: planned?.amount ?? 0, gap: Math.max(0, outstanding - reserved), carried: Boolean(item.carried) };
    }).filter((item) => (!item.credit && !item.stopped) || (isRigid(item) && item.outstanding > 0));
  }

  function getBudget(profile, date) {
    const cash = cashBalance(profile);
    const rows = budgetRows(profile);
    const targetTotal = rows.reduce((total, row) => total + row.target, 0);
    const allocationGap = rows.reduce((total, row) => total + row.gap, 0);
    const reserved = rows.reduce((total, row) => total + row.reserved, 0);
    const { plan, salary } = profile;
    const plannedHorizon = plan ? (salary ? plan.nextPayday || (plan.payday ? nextMonthDate(plan.payday) : '') : plan.payday) : date;
    const horizon = plannedHorizon > date ? plannedHorizon : date;
    const earlyBills = rows.filter((row) => isRigid(row) && row.due && row.due <= horizon && row.gap > 0).sort(byDue);
    const uncovered = earlyBills.reduce((total, row) => total + row.gap, 0);
    const available = cash - reserved - uncovered;
    const necessaryRemaining = rows.filter(isRigid).reduce((total, row) => total + row.outstanding, 0);
    const goalsRemaining = rows.filter((row) => ['saving', 'invest'].includes(row.kind) && !row.stopped)
      .reduce((total, row) => total + row.outstanding, 0);
    const discretionary = Math.max(0, cash - necessaryRemaining - goalsRemaining);
    const essentialShortfall = Math.max(0, necessaryRemaining - Math.max(0, cash));
    const planShortfall = Math.max(0, necessaryRemaining + goalsRemaining - cash);
    let actualCash = Math.max(0, cash);
    const priority = [...rows].sort((a, b) => (isRigid(a) ? 0 : a.kind === 'daily' ? 2 : 1) - (isRigid(b) ? 0 : b.kind === 'daily' ? 2 : 1) || (isRigid(a) && isRigid(b) ? byDue(a, b) : 0));
    let protectedUnreserved = necessaryRemaining;
    for (const row of priority.filter(isRigid)) {
      row.actualReserved = Math.min(row.reserved, actualCash);
      actualCash -= row.actualReserved;
      protectedUnreserved -= row.actualReserved;
    }
    actualCash = Math.max(0, actualCash - protectedUnreserved);
    for (const row of priority.filter((item) => !isRigid(item))) {
      row.actualReserved = Math.min(row.reserved, actualCash);
      actualCash -= row.actualReserved;
    }
    return { cash, available, free: Math.max(0, available), shortfall: Math.max(0, -available),
      reserved, uncovered, earlyBills, rows, targetTotal, allocationGap,
      necessaryRemaining, goalsRemaining, discretionary, essentialShortfall, planShortfall };
  }

  function homeStatus(profile, budget, date) {
    const { plan, salary } = profile;
    const unpaid = budget.rows.filter((row) => isRigid(row) && row.outstanding > 0).sort(byDue);
    const nextBill = unpaid.find(({ due }) => due) ?? null;
    const missingDueDates = unpaid.filter(({ due }) => !due).length;
    const scheduledPayday = salary ? plan?.nextPayday : plan?.payday;
    const canEstimate = Boolean(scheduledPayday && scheduledPayday > date);
    let action = 'entry';
    if (!plan) action = 'plan';
    else if (!salary && plan.payday && plan.payday <= date) action = 'salary';
    else if (budget.shortfall > 0 && budget.earlyBills.length) action = 'dueBills';
    else if (salary && plan.nextPayday && plan.nextPayday <= date) action = 'nextCycle';
    else if (salary && budget.allocationGap > 0) action = 'allocation';
    return { action, canEstimate, scheduledPayday, nextBill, missingDueDates,
      dueBill: budget.earlyBills[0] ?? null };
  }

  function previewAllocation(profile, amount, date) {
    const beforeConfirmation = new Set(profile.salary?.beforeConfirmation ?? profile.entries.map(({ id }) => id));
    const entriesBeforeSalary = profile.entries.filter((entry) => entry.date < date
      || (entry.date === date && beforeConfirmation.has(entry.id)));
    const baseline = budgetRows({ ...profile, entries: entriesBeforeSalary }, null);
    const rigid = baseline.filter(isRigid).sort(byDue);
    const ordered = [...rigid, ...baseline.filter((row) => !isRigid(row))];
    const allocation = {};
    let unassigned = amount;
    for (const row of ordered) {
      const assigned = Math.min(unassigned, row.gap);
      allocation[row.id] = { amount: assigned, used: row.carried ? 0 : row.used };
      unassigned -= assigned;
    }
    const rows = budgetRows(profile, { allocation });
    const expected = profile.plan?.expected ?? 0;
    const shortfall = rows.reduce((total, row) => total + row.gap, 0);
    const targetTotal = baseline.reduce((total, row) => total + row.gap, 0);
    const oldSalary = profile.entries.filter(({ type, id }) => type !== 'salary' || id !== profile.salary?.id);
    const projected = { ...profile, salary: { allocation }, entries: [...oldSalary, { type: 'salary', amount, date }] };
    const available = getBudget(projected, date).available;
    return { rows, amount, expected, difference: amount - expected, shortfall, unassigned, available, discretionary:getBudget(projected, date).discretionary, targetTotal, allocation };
  }

  function previewSalary(state, actorId, amount, date = dateKey()) {
    const profile = state.profiles[actorId];
    if (!profile?.plan || !money(amount) || !validDate(date)) return null;
    if (!followsPreviousSalary(profile, date)) return { error: '本期到账日期必须晚于上期工资到账日。' };
    const { allocation, ...result } = previewAllocation(profile, amount, date);
    return result;
  }

  function followsPreviousSalary(profile, actualDate) {
    return !profile.entries.some((entry) => entry.type === 'salary' && entry.id !== profile.salary?.id &&
      entry.date >= actualDate);
  }

  function matchingItem(rows, entry) {
    if (entry.budgetLink === 'none') return undefined;
    const explicit = rows.find((row) => row.id === entry.itemId);
    if (entry.itemId) return explicit;
    const category = field(entry.category).toLowerCase();
    if (!category) return undefined;
    const exact = rows.filter((row) => [row.id.toLowerCase(), row.name.toLowerCase(), row.kind].includes(category));
    if (exact.length) return exact.length === 1 ? exact[0] : undefined;
    const general = rows.filter(({ kind, name }) => kind === 'daily' && /^(日常|日常消费|日常生活费|生活费)$/.test(name));
    return general.length === 1 && /^(餐饮|交通|日用|购物|娱乐|社交|娱乐社交|健康|日常|生活费|日常消费)$/.test(category)
      ? general[0] : undefined;
  }

  function purchaseImpact(state, actorId, entry, now = Date.now()) {
    const profile = state.profiles[actorId] ?? newProfile('', '');
    const date = dateKey(now);
    const budget = getBudget(profile, date);
    const home = homeStatus(profile, budget, date);
    const item = matchingItem(budget.rows.filter(({ kind }) => kind === 'daily'), entry);
    const budgetRemaining = item?.actualReserved ?? 0;
    const amount = money(entry.amount, true) ? entry.amount : 0;
    const remainder = budget.discretionary - amount;
    const budgetStatus = !item ? 'unconfigured' : amount > budgetRemaining ? 'exceeded' : 'within';
    const incomplete = !profile.plan || profile.plan.openingKnown === false || profile.plan.fixedStatus === 'unknown' || profile.plan.creditStatus === 'unknown' || home.missingDueDates > 0;
    return { overBudget: Boolean(item && amount > budgetRemaining), budgetStatus, requiresApproval: amount > 0 && (budgetStatus === 'exceeded' || (!incomplete && remainder < 0)), incomplete,
      fundingGap: Math.max(0, -remainder), remaining: remainder, budgetRemaining, available: budget.discretionary,
      itemId: item?.id ?? '', needsCashReview: !home.canEstimate || home.missingDueDates > 0 };
  }

  function cleanItems(items = []) {
    requireInput(Array.isArray(items) && items.length <= 100, '预算项目数量不正确。');
    const ids = new Set();
    return items.map((item) => {
      const name = field(item?.name, 40);
      requireInput(item && validId(item.id) && !ids.has(item.id) && name && kinds.includes(item.kind) && money(item.target, true),
        '请检查预算项目名称、类型和金额。');
      requireInput(item.kind === 'daily' || item.target > 0, '必付款和攒目标的金额应大于 ¥0。');
      const due = item.due || '';
      requireInput(!due || validDate(due), '请检查预算项目的到期日。');
      ids.add(item.id);
      const repeatDay = item.repeatDay;
      requireInput(repeatDay == null || (Number.isInteger(repeatDay) && repeatDay >= 1 && repeatDay <= 31 && due), '请检查每月重复日期。');
      return { id: item.id, name, kind: item.kind, target: item.target, due, ...(repeatDay ? { repeatDay } : {}), ...(item.monthly ? { monthly:true } : {}) };
    });
  }

  function mergeCurrentItems(profile, submitted) {
    if (!profile.plan) return submitted;
    const oldRows = budgetRows(profile);
    const carried = profile.plan.items.filter((item) => item.carried || item.stopped);
    const submittedIds = new Set(submitted.map(({ id }) => id));
    const kept = carried.map((item) => {
      if (item.stopped) return item;
      const promoted = submitted.find(({ id }) => item.id === id);
      return promoted ? { ...item, ...promoted, due: item.due } : item;
    });
    const carriedIds = new Set(carried.map(({ id }) => id));
    const lost = oldRows.some((row) => !row.credit && !row.carried && !row.stopped && !submittedIds.has(row.id)
      && (row.used > 0 || row.reserved > 0 || (isRigid(row) && row.outstanding > 0)));
    requireInput(!lost, '请从预算详情停用已有流水、预留或未付款的项目。');
    return [...kept, ...submitted.filter(({ id }) => !carriedIds.has(id))];
  }

  function savePlan(profile, action, date) {
    const openingDate = action.openingDate ?? profile.openingDate ?? date;
    requireInput(validDate(openingDate) && openingDate <= date, '请选择有效的期初日期。');
    requireInput(money(action.opening, true) && money(action.expected, true) && (validDate(action.payday) || (profile.plan && !action.payday)),
      '请输入有效的现金、预计工资和发薪日期。');
    const nextPayday = action.nextPayday ?? profile.plan?.nextPayday ?? '';
    requireInput(!nextPayday || (validDate(nextPayday) && nextPayday > action.payday), '下一期发薪日应晚于本期发薪日。');
    const items = mergeCurrentItems(profile, cleanItems(action.items));
    requireInput(!items.some((item) => profile.entries.some((entry) => entry.type === 'credit' && entry.id === item.id)),
      '预算项目与已记录的信用消费编号重复。');
    const openingChange = action.opening - (profile.plan?.opening ?? profile.opening);
    requireInput(profile.opening + openingChange >= 0, '期初现金的调整超过当前记录的范围。');
    const id = profile.plan?.id ?? 'cycle-1';
    profile.opening += openingChange;
    profile.openingDate = openingDate;
    const paydayDay = action.paydayDay ?? profile.plan?.paydayDay;
    requireInput(paydayDay == null || (Number.isInteger(paydayDay) && paydayDay >= 1 && paydayDay <= 31), '请检查每月发薪日。');
    profile.plan = { ...profile.plan, id, opening: action.opening, openingDate, openingKnown:action.openingKnown ?? true, payday: action.payday, nextPayday, expected: action.expected, expectedKnown:action.expectedKnown ?? true, ...(paydayDay ? { paydayDay } : {}),
      items, carry: profile.plan?.carry ?? {} };
    return id;
  }

  function completeOnboarding(profile, action, date) {
    requireInput(!profile.plan, '已有计划，请使用计划设置。');
    requireInput(action.opening == null || money(action.opening, true), '请检查当前资金。');
    requireInput(action.expected == null || money(action.expected, true), '请检查预计工资。');
    requireInput(action.paydayDay == null || (Number.isInteger(action.paydayDay) && action.paydayDay >= 1 && action.paydayDay <= 31), '请检查发薪日。');
    requireInput(['known','none','unknown'].includes(action.fixedStatus) && ['known','none','unknown'].includes(action.creditStatus), '请检查填写状态。');
    const items = cleanItems(action.items || []);
    const anchor = action.monthEnd ? 31 : action.paydayDay;
    let payday = '';
    if (anchor && !action.irregular) {
      const [year, month] = date.split('-').map(Number);
      const day = Math.min(anchor, new Date(Date.UTC(year, month, 0)).getUTCDate());
      payday = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
      if (payday < date) payday = nextMonthDate(payday, anchor);
    }
    profile.opening = action.opening ?? 0;
    profile.openingDate = date;
    profile.plan = { id:'cycle-1', opening:profile.opening, openingDate:date, openingKnown:action.opening != null,
      payday, nextPayday:payday ? nextMonthDate(payday, anchor) : '', ...(anchor ? {paydayDay:anchor} : {}),
      monthEnd:Boolean(action.monthEnd), irregular:Boolean(action.irregular), expected:action.expected ?? 0,
      expectedKnown:action.expected != null, fixedStatus:action.fixedStatus, creditStatus:action.creditStatus, items, carry:{} };
    return profile.plan.id;
  }

  function updateSalaryPlan(profile, action, date) {
    requireInput(profile.plan, '请先完成账本设置。');
    requireInput(action.expected == null || money(action.expected, true), '请检查预计工资。');
    requireInput(action.paydayDay == null || (Number.isInteger(action.paydayDay) && action.paydayDay >= 1 && action.paydayDay <= 31), '请检查发薪日。');
    requireInput(!action.nextDate || (validDate(action.nextDate) && action.nextDate >= date), '请选择今天或之后的下次发薪日期。');
    const plan = profile.plan;
    const anchor = action.irregular ? null : action.monthEnd ? 31 : action.paydayDay;
    let next = '';
    if (anchor) {
      const [y,m] = date.split('-').map(Number);
      next = `${y}-${String(m).padStart(2,'0')}-${String(Math.min(anchor,new Date(Date.UTC(y,m,0)).getUTCDate())).padStart(2,'0')}`;
      if (next < date || (profile.salary && next <= profile.salary.date)) next = nextMonthDate(next, anchor);
    }
    next = action.nextDate || next;
    plan.salaryNextOverride = action.nextDate || '';
    plan.expected = action.expected ?? 0; plan.expectedKnown = action.expected != null;
    plan.irregular = Boolean(action.irregular); plan.monthEnd = Boolean(action.monthEnd && !action.irregular);
    if (anchor) plan.paydayDay = anchor; else delete plan.paydayDay;
    if (profile.salary) plan.nextPayday = next; else { plan.payday = next; plan.nextPayday = next && anchor ? nextMonthDate(next, anchor) : ''; }
    return plan.id;
  }

  function settleSalary(profile, action, date) {
    requireInput(profile.plan, '先设置本期预算。');
    const actualDate = action.date || date;
    requireInput(money(action.amount) && validDate(actualDate) && actualDate <= date
      && actualDate >= (profile.openingDate ?? ''), '请输入期初以来已实际到账的工资金额和日期。');
    requireInput(followsPreviousSalary(profile, actualDate), '本期到账日期必须晚于上期工资到账日。');
    const id = 'salary:' + profile.plan.id;
    const { allocation, unassigned } = previewAllocation(profile, action.amount, actualDate);
    const beforeConfirmation = profile.salary?.beforeConfirmation ?? profile.entries.map(({ id }) => id);
    profile.salary = { id, amount: action.amount, date: actualDate, allocation, beforeConfirmation, unassigned };
    const entry = { id, type: 'salary', amount: action.amount, date: actualDate, recordedDay: profile.entries.find(record => record.id === id)?.recordedDay || date, merchant: '工资到账',
      category: '工资', source: 'salary' };
    profile.entries = profile.entries.filter((record) => record.id !== id).concat(entry);
    return id;
  }

  function startCycle(profile, action) {
    const current = profile.plan;
    requireInput(current && validDate(action.payday) && action.payday > current.payday && money(action.expected, true),
      '请选择比本期更晚的发薪日并填写预计工资。');
    const nextId = 'cycle-' + (Number(current.id.split('-')[1]) + 1);
    const currentRows = budgetRows(profile);
    const previous = currentRows.filter((row) => isRigid(row) && row.outstanding > 0);
    const carried = previous.filter((row) => !row.credit).map(({ id, name, kind, due, target, stopped }) =>
      ({ id, name, kind, due, target, carried: true, ...(stopped ? { stopped: true } : {}) }));
    const carry = Object.fromEntries(previous.map(({ id, funded }) => [id, funded]));
    const occupied = new Set([...profile.entries.map(({ id, itemId }) => [id, itemId]).flat(), ...previous.map(({ id }) => id)]);
    const reused = new Set();
    const items = cleanItems(action.items).map((item, index) => {
      const id = occupied.has(item.id) ? nextId + ':' + item.id.slice(-96) : item.id;
      const previousId = action.items[index].fromItemId;
      if (previousId) {
        const source = currentRows.find((row) => row.id === previousId && !row.credit && !row.carried && !row.stopped);
        requireInput(source && source.kind === item.kind && !reused.has(previousId), '请选择不同的在用项目沿用。');
        if (isRigid(source)) {
          requireInput(!source.due || (item.due && item.due > source.due), '新义务的到期日需晚于原义务。');
        } else {
          carry[id] = Math.min(source.reserved, item.target);
        }
        reused.add(previousId);
      }
      return { ...item, id };
    });
    requireInput(new Set(items.map(({ id }) => id)).size === items.length && items.every(({ id }) => !occupied.has(id)),
      '预算项目编号重复，请重新添加该项目。');
    profile.history = [{ plan: current, salary: profile.salary, rows: currentRows }, ...(profile.history ?? [])];
    profile.plan = { id: nextId, opening: Math.max(0, cashBalance(profile)), openingDate: profile.openingDate, payday: action.payday,
      nextPayday: current.paydayDay ? nextMonthDate(action.payday, current.paydayDay) : '', expected: action.expected, ...(current.paydayDay ? { paydayDay: current.paydayDay } : {}), items: [...carried, ...items], carry };
    profile.salary = null;
    return nextId;
  }

  function stopBudgetItem(profile, id) {
    const item = profile.plan?.items.find((candidate) => candidate.id === id && !candidate.stopped && !candidate.carried);
    requireInput(item, '找不到可停用的项目。');
    item.stopped = true;
    return id;
  }

  function normalizeEntry(raw, date) {
    requireInput(raw && validId(raw.id) && !raw.id.startsWith('salary:') && entryTypes.includes(raw.type) && money(raw.amount)
      && validDate(raw.date) && raw.date <= date, '请检查流水类型、金额和实际发生日期。');
    const entry = { id: raw.id, type: raw.type, amount: raw.amount, date: raw.date };
    for (const key of ['merchant', 'category', 'itemId', 'due', 'source', 'sourceId', 'originalId', 'originalSourceId', 'notes']) {
      const value = field(raw[key], key === 'notes' ? 180 : 160);
      if (value) entry[key] = value;
    }
    if (raw.budgetLink === 'none') entry.budgetLink = 'none';
    if (typeof raw.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(raw.time)) entry.time = raw.time;
    if (entry.type === 'credit') {
      requireInput(!entry.due || (validDate(entry.due) && entry.due >= entry.date), '请检查信用消费的还款日期。');
    }
    return entry;
  }

  function markOverBudget(profile, entry, options = {}) {
    if (!['expense', 'credit', 'repayment', 'transfer'].includes(entry.type)) return entry;
    const rows = budgetRows(profile);
    const item = matchingItem(rows, entry);
    if (entry.itemId && !item && !options.allowHistorical) throw new InputError('找不到对应的预算项目。');
    if (item) entry.itemId = item.id;
    if (!item && !entry.itemId) entry.budgetStatus = 'unlinked';
    if (['expense', 'credit'].includes(entry.type)) {
      entry.overBudget = Boolean(item?.kind === 'daily' && entry.date >= (profile.openingDate ?? '') && entry.amount > item.available);
      if (item) entry.budgetStatus = entry.overBudget ? 'exceeded' : 'linked';
    }
    return entry;
  }

  function originalFor(profile, entry) {
    const allowed = (candidate) => ['expense', 'credit', 'repayment', 'transfer'].includes(candidate.type);
    if (entry.originalId) return profile.entries.find((candidate) => allowed(candidate) && candidate.id === entry.originalId);
    if (!entry.originalSourceId) return undefined;
    const matching = profile.entries.filter((candidate) => allowed(candidate) && candidate.sourceId === entry.originalSourceId
      && (!entry.source || candidate.source === entry.source));
    return matching.length === 1 ? matching[0] : undefined;
  }

  function addEntry(profile, raw, date, options = {}) {
    const entry = normalizeEntry(raw, date);
    requireInput(!profile.entries.some(({ id }) => id === entry.id) &&
      !(entry.type === 'credit' && profile.plan?.items.some(({ id }) => id === entry.id)), '这笔流水已经存在。');
    if (entry.type === 'refund') {
      const original = originalFor(profile, entry);
      requireInput(original, '请选择一笔已记账的原交易。');
      requireInput(entry.date >= original.date, '退款日期不能早于原交易日期。');
      requireInput(refundOf(profile.entries, original.id) + entry.amount <= original.amount, '累计退款不能超过原交易金额。');
      entry.originalId = original.id;
      if (original.itemId) entry.itemId = original.itemId;
      if (!entry.category && original.category) entry.category = original.category;
    } else {
      markOverBudget(profile, entry, options);
      if (entry.type === 'repayment' && entry.itemId) {
        const credit = profile.entries.find(({ id, type }) => id === entry.itemId && type === 'credit');
        const outstanding = budgetRows(profile).find(({ id }) => id === entry.itemId)?.outstanding ?? 0;
        requireInput(!credit || entry.date >= credit.date, '还款日期不能早于信用消费。');
        requireInput(!credit || entry.amount <= outstanding, '还款金额不能超过该笔信用消费的待还金额。');
      }
    }
    if (options.origin) entry.origin = options.origin;
    if (options.requestId) entry.requestId = options.requestId;
    entry.recordedDay = raw.recordedDay || date;
    profile.entries.push(entry);
    return entry.id;
  }

  function removeEntry(profile, id) {
    const entry = profile.entries.find((candidate) => candidate.id === id);
    requireInput(entry && entry.type !== 'salary', '找不到可修改的流水。');
    requireInput(!profile.entries.some((candidate) => candidate.originalId === id
      || (entry.type === 'credit' && candidate.itemId === id)), '请先处理关联的退款或还款记录。');
    requireInput(!entry.requestId, '这笔流水关联小队申请，请保留其支付记录。');
    const index = profile.entries.indexOf(entry);
    profile.entries.splice(index, 1);
    return entry;
  }

  function editEntry(profile, id, changes, date) {
    const old = profile.entries.find((candidate) => candidate.id === id);
    requireInput(old && old.type !== 'salary', '找不到可修改的流水。');
    const references = profile.entries.filter((entry) => entry.originalId === id || (old.type === 'credit' && entry.itemId === id));
    requireInput(!old.requestId || (changes?.amount === undefined && changes?.itemId === undefined
      && changes?.category === undefined), '已关联小队的流水只可修改备注、商户或日期。');
    const next = { ...old };
    for (const key of ['amount', 'date', 'merchant', 'category', 'itemId', 'budgetLink', 'due', 'notes', 'originalId']) {
      if (Object.hasOwn(changes ?? {}, key)) next[key] = changes[key];
    }
    const refunds = references.filter(({ type }) => type === 'refund').reduce((total, entry) => total + entry.amount, 0);
    const repayments = references.filter(({ type }) => type === 'repayment').reduce((total, entry) => total + entry.amount, 0);
    requireInput(!references.some((entry) => entry.date < next.date) && (refunds + repayments <= next.amount),
      '修改后的金额及日期要与关联的退款或还款记录一致。');
    profile.entries = profile.entries.filter((entry) => entry.id !== id);
    return addEntry(profile, next, date, { allowHistorical: next.itemId === old.itemId,
      origin: old.origin, requestId: old.requestId });
  }

  function sourceKey(entry) {
    if (entry.sourceId) return [entry.source || 'wechat', entry.type === 'refund' ? 'refund' : 'payment', entry.sourceId].join('|');
    return ['record', entry.source || 'wechat', entry.id].join('|');
  }

  function duplicateCandidate(profile, draft) {
    if (!draft.merchant || draft.type === 'refund') return undefined;
    return profile.entries.find((entry) => entry.type === draft.type && entry.amount === draft.amount && entry.date === draft.date
      && entry.merchant?.toLowerCase() === draft.merchant.toLowerCase()
      && (!entry.time || !draft.time || entry.time.slice(0, 5) === draft.time.slice(0, 5))
      && (!draft.sourceId || !entry.sourceId));
  }

  function detectBills(profile, rawBills, date) {
    requireInput(Array.isArray(rawBills) && rawBills.length <= 1000, '请提供有效的账单，单次最多处理 1000 笔。');
    const keys = new Set([...profile.entries, ...profile.bills].filter((entry) => entry.source || entry.sourceId)
      .map((entry) => entry.sourceKey ?? sourceKey(entry)));
    const ids = new Set([...profile.entries, ...profile.bills].map(({ id }) => id));
    let detected = 0;
    for (const raw of rawBills) {
      const entry = normalizeEntry({ ...raw, source: raw?.source || 'wechat' }, date);
      const key = sourceKey(entry);
      if (keys.has(key) || ids.has(entry.id)) continue;
      const possible = duplicateCandidate(profile, entry);
      profile.bills.push({ ...entry, raw: entry, sourceKey: key, status: 'pending',
        ...(possible ? { possibleDuplicateId: possible.id } : {}) });
      ids.add(entry.id);
      keys.add(key);
      detected += 1;
    }
    return detected;
  }

  function billFor(profile, id) {
    const bill = profile.bills.find((candidate) => candidate.id === id && candidate.status === 'pending');
    requireInput(bill, '找不到待确认的账单。');
    return bill;
  }

  function editBill(profile, id, changes, date) {
    const bill = billFor(profile, id);
    const edited = { ...bill };
    const editable = ['amount', 'date', 'time', 'merchant', 'category', 'itemId', 'budgetLink', 'notes', 'originalId'];
    for (const key of editable) {
      if (Object.hasOwn(changes ?? {}, key)) edited[key] = changes[key];
    }
    const normalized = normalizeEntry(edited, date);
    Object.assign(bill, normalized);
    for (const key of editable) {
      if (!Object.hasOwn(normalized, key)) delete bill[key];
    }
    if (changes?.duplicateResolution === 'separate') bill.duplicateResolution = 'separate';
    return id;
  }

  function confirmBills(profile, action, date) {
    requireInput(Array.isArray(action.ids) && action.ids.length, '请选择要记账的记录。');
    let count = 0;
    for (const id of new Set(action.ids)) {
      const draft = profile.bills.find((bill) => bill.id === id);
      requireInput(draft && draft.status !== 'dismissed', '找不到要记账的记录。');
      if (draft.status === 'confirmed') continue;
      const possible = duplicateCandidate(profile, draft);
      const existingId = action.linkExisting?.[id];
      if (existingId) {
        const existing = profile.entries.find((entry) => entry.id === existingId);
        requireInput(existing && possible?.id === existingId && !existing.origin && !existing.sourceId,
          '该流水无法关联到此账单。');
        existing.source = draft.source;
        existing.sourceId = draft.sourceId;
        existing.origin = draft.id;
      } else {
        requireInput(!possible || draft.duplicateResolution === 'separate', '先核对这笔疑似重复的记录。');
        addEntry(profile, draft, date, { origin: draft.id });
      }
      draft.status = 'confirmed';
      count += 1;
    }
    return count;
  }

  function createTeam(state, profile, action) {
    const name = field(action.name, 12);
    requireInput(!profile.teamId && validId(action.id) && !Object.hasOwn(state.teams, action.id) && name,
      '请输入小队名称，或先确认你当前所属的小队。');
    state.teams[action.id] = { id: action.id, name, ownerId: profile.id, members: [profile.id], requests: [] };
    profile.teamId = action.id;
    return action.id;
  }

  function getInvite(state, id) {
    if (!validId(id)) return null;
    const invite = state.invites[id];
    const team = invite && state.teams[invite.teamId];
    return team ? { id, teamId: team.id, teamName: team.name } : null;
  }

  function teamFor(state, profile) {
    const team = state.teams[profile.teamId];
    requireInput(team && team.members.includes(profile.id), '请先创建或加入攒钱小队。');
    return team;
  }

  function requestStatus(request, now) {
    if (request.status === 'pending' && now >= request.deadline) return 'expired';
    if (request.status === 'approved' && request.decidedAt && now >= request.decidedAt + 7 * dayMs) return 'purchaseExpired';
    return request.status;
  }

  function requestPurchase(state, profile, action, now) {
    const team = teamFor(state, profile);
    const title = field(action.title, 70);
    const reason = field(action.reason, 160);
    const category = field(action.category, 40);
    requireInput(validId(action.id) && title && money(action.amount) && category, '请填写用途、金额和分类。');
    const existing = team.requests.find(({ id }) => id === action.id);
    requireInput(!existing || (existing.actorId === profile.id && !['recorded', 'withdrawn'].includes(existing.status)),
      '无法修改这笔申请。');
    const impact = purchaseImpact(state, profile.id, action, now);
    const eligible = team.members.filter((id) => id !== profile.id);
    requireInput(eligible.length > 0, '先邀请至少一位队友加入。');
    const request = { id: action.id, actorId: profile.id, title, amount: action.amount, category,
      itemId: impact.itemId, reason, alternative: field(action.alternative, 120), eligible,
      required: Math.floor(eligible.length / 2) + 1, votes: [], status: 'pending', createdAt:now, deadline: now + dayMs,
      risk: impact.incomplete ? '资金信息不足' : impact.fundingGap > 0 ? '超出可自由支配资金' : impact.overBudget ? '超出消费预算' : '计划范围内' };
    team.requests = team.requests.filter(({ id }) => id !== request.id).concat(request);
    profile.deferredPurchases = (profile.deferredPurchases ?? []).filter(({ id }) => id !== request.id);
    return request.id;
  }

  function deferPurchase(state, profile, action) {
    const title = field(action.title, 70);
    requireInput(profile.plan && validId(action.id) && title && money(action.amount), '请填写想买的物品和金额。');
    const request = state.teams[profile.teamId]?.requests.find(({ id }) => id === action.id);
    if (request) {
      requireInput(request.actorId === profile.id && !['recorded', 'withdrawn'].includes(request.status), '无法延期这笔申请。');
      request.status = 'deferred';
    }
    const deferred = { id: action.id, title, amount: action.amount, itemId: field(action.itemId),
      category: field(action.category, 40) || '其他', reason: field(action.reason, 160),
      alternative: field(action.alternative, 120), cycleId: profile.plan.id, afterSalary: Boolean(profile.salary) };
    profile.deferredPurchases = (profile.deferredPurchases ?? []).filter(({ id }) => id !== action.id).concat(deferred);
    return deferred.id;
  }

  function requestFor(team, id) {
    const request = team.requests.find((entry) => entry.id === id);
    requireInput(request, '找不到该小队申请。');
    return request;
  }

  function vote(state, profile, action, now) {
    const request = requestFor(teamFor(state, profile), action.id);
    requireInput(requestStatus(request, now) === 'pending' && request.eligible.includes(profile.id)
      && !request.votes.some(({ actorId }) => actorId === profile.id) && ['approve', 'decline'].includes(action.choice),
      '这笔申请暂不可表态，或你已表态。');
    request.votes.push({ actorId: profile.id, choice: action.choice, note: field(action.note, 100) });
    const approvals = request.votes.filter(({ choice }) => choice === 'approve').length;
    const declines = request.votes.length - approvals;
    if (approvals >= request.required) { request.status = 'approved'; request.decidedAt = now; }
    if (declines > request.eligible.length - request.required) { request.status = 'rejected'; request.decidedAt = now; }
    return request.id;
  }

  function recordPurchase(state, profile, action, now, date) {
    const request = requestFor(teamFor(state, profile), action.id);
    requireInput(request.actorId === profile.id && requestStatus(request, now) === 'approved', '当前申请不可登记购买，请重新评估。');
    const existing = profile.entries.find(({ id }) => id === action.entry?.id);
    const input = existing ?? action.entry;
    requireInput(input?.type === 'expense' && money(input.amount), '请填写实际付款金额。');
    if (existing) {
      requireInput(!existing.requestId, '这笔账单已经关联支出申请。');
      existing.requestId = request.id;
    } else {
      addEntry(profile, { ...input, category: request.category, itemId: request.itemId }, date, { requestId: request.id });
    }
    request.status = 'recorded';
    request.entryId = input.id;
    return request.id;
  }

  function recordedDays(profile) {
    return new Set([...profile.marks, ...profile.entries.filter(({ type }) => membershipEntries.includes(type)).map(({ date }) => date)]);
  }

  // Subscription progress is independent of the salary cycle and transaction date.
  function subscriptionView(profile, now) {
    const sub = profile.subscription;
    if (!sub) {
      const today = dateKey(now);
      const todayRecorded = (profile.marks || []).includes(today) || profile.entries.some(e => e.recordedDay === today && (membershipEntries.includes(e.type) || e.type === 'salary'));
      return { status: 'unknown', days: [], todayRecorded, currentStreak: 0, longestStreak: 0, discount: 0, nextPrice: 1800 };
    }
    const start = sub.start, end = sub.end;
    const today = dateKey(now), first = dateKey(start), last = dateKey(end - 1);
    const recorded = new Set([...(profile.marks || []), ...profile.entries.filter(e => membershipEntries.includes(e.type) || e.type === 'salary').map(e => e.recordedDay).filter(Boolean)]);
    const days = [...recorded].filter(d => d >= first && d <= last && d <= today).sort();
    let run = 0, longest = 0, prev = '';
    for (const d of days) { run = previousDay(d) === prev ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
    const set = new Set(days); let cursor = set.has(today) ? today : previousDay(today), current = 0;
    while (set.has(cursor)) { current++; cursor = previousDay(cursor); }
    const active = now < end;
    const cap = sub.kind === 'trial' ? 300 : 1200;
    const discount = Math.min(cap, prices.findLast(p => p.days <= longest)?.discount || 0);
    return { ...sub, status: active ? sub.kind : sub.kind === 'trial' ? 'trialEnded' : 'expired', days, first, last,
      currentStreak: active ? current : 0, longestStreak: longest, todayRecorded: set.has(today), discount, nextPrice: 1800 - discount };
  }

  function monthProgress(days, month) {
    const records = [...days].filter((date) => date.startsWith(month + '-')).sort();
    let longestStreak = 0;
    let run = 0;
    let last = '';
    for (const record of records) {
      run = previousDay(record) === last ? run + 1 : 1;
      longestStreak = Math.max(longestStreak, run);
      last = record;
    }
    const achieved = prices.findLast((price) => price.days <= longestStreak);
    const discount = achieved?.discount ?? 0;
    return { days: records, longestStreak, basePrice: 1800, discount, nextPrice: 1800 - discount,
      nextThreshold: prices.find((price) => price.days > longestStreak)?.days ?? null };
  }

  function lockPastMonths(profile, date) {
    const month = date.slice(0, 7);
    const all = recordedDays(profile);
    const months = new Set([previousMonth(month), ...[...all].map((day) => day.slice(0, 7))]);
    for (const period of months) {
      if (period < month && !Object.hasOwn(profile.settled, period)) profile.settled[period] = monthProgress(all, period);
    }
  }

  function membershipView(profile, date) {
    const month = date.slice(0, 7);
    const all = recordedDays(profile);
    const previous = previousMonth(month);
    const monthResult = monthProgress(all, month);
    const days = new Set(monthResult.days);
    let active = days.has(date) ? date : previousDay(date);
    let currentStreak = 0;
    while (days.has(active)) {
      currentStreak += 1;
      active = previousDay(active);
    }
    return { ...monthResult, tier: profile.tier, currentStreak, todayRecorded: days.has(date),
      daysToNext: monthResult.nextThreshold === null ? 0 : monthResult.nextThreshold - monthResult.longestStreak,
      currentPrice: (profile.settled[previous] ?? monthProgress(all, previous)).nextPrice,
      settled: { ...profile.settled }, thresholds: prices };
  }

  function teamView(state, profile, now) {
    const team = state.teams[profile.teamId];
    if (!team || !team.members.includes(profile.id)) return null;
    return { id: team.id, name: team.name, ownerId: team.ownerId,
      members: team.members.map((id) => ({ id, name: state.profiles[id].name })),
      requests: team.requests.slice().reverse().map((request) => {
        const status = requestStatus(request, now);
        const votes = request.votes.map((vote) => ({ ...vote, name: state.profiles[vote.actorId].name }));
        const { itemId, entryId, ...shared } = request;
        return { ...shared, authorName: state.profiles[request.actorId].name, status,
          approvals: votes.filter(({ choice }) => choice === 'approve').length,
          declines: votes.filter(({ choice }) => choice === 'decline').length,
          canVote: status === 'pending' && request.eligible.includes(profile.id) && !votes.some(({ actorId }) => actorId === profile.id),
          votes, ...(request.actorId === profile.id ? { itemId, entryId } : {}) };
      }) };
  }

  function pendingBills(profile) {
    return profile.bills.filter(({ status }) => status === 'pending').map((bill) => {
      const refundOriginal = bill.type === 'refund' ? originalFor(profile, bill) : null;
      const needsOriginal = bill.type === 'refund' && !refundOriginal;
      const possible = bill.duplicateResolution === 'separate' ? undefined : duplicateCandidate(profile, bill);
      return { ...bill, originalId: refundOriginal?.id ?? bill.originalId, possibleDuplicateId: possible?.id,
        canLinkExisting: Boolean(possible && !possible.origin && !possible.sourceId),
        canConfirm: !possible && !needsOriginal, needsReview: Boolean(possible) || needsOriginal };
    });
  }

  function view(state, actorId, now = Date.now()) {
    const original = Object.hasOwn(state.profiles, actorId) ? state.profiles[actorId] : null;
    const profile = original ?? newProfile('', '');
    const date = dateKey(now);
    const budget = getBudget(profile, date);
    const salary = profile.salary && { ...profile.salary, unassigned: profile.salary.unassigned ??
      profile.salary.amount - Object.values(profile.salary.allocation).reduce((sum, { amount }) => sum + amount, 0) };
    return structuredClone({ profile: original ? { id: profile.id, name: profile.name } : null,
      plan: profile.plan, salary, budget, home: homeStatus(profile, budget, date), history: profile.history ?? [],
      entries: [...profile.entries].reverse().sort((a, b) => b.date.localeCompare(a.date)),
      deferredPurchases: (profile.deferredPurchases ?? []).map((purchase) => ({ ...purchase,
        ready: Boolean(profile.salary) && (!purchase.afterSalary || profile.plan.id !== purchase.cycleId) })),
      bills: pendingBills(profile), team: teamView(state, profile, now), membership: membershipView(profile, date), subscription: subscriptionView(profile, now) });
  }

  function dispatch(state, action, now = Date.now()) {
    try {
      requireInput(action && typeof action.type === 'string' && Number.isFinite(now), '操作无效，请重试。');
      const date = dateKey(now);
      const next = structuredClone(state);
      if (action.type === 'createProfile') {
        const name = field(action.name, 24);
        requireInput(validId(action.id) && !Object.hasOwn(next.profiles, action.id) && name, '请填写有效的称呼。');
        next.profiles[action.id] = newProfile(action.id, name);
        return { state: next, value: action.id };
      }
      requireInput(validId(action.actorId) && Object.hasOwn(next.profiles, action.actorId), '请选择自己的账本。');
      const profile = next.profiles[action.actorId];
      lockPastMonths(profile, date);
      let value;
      switch (action.type) {
        case 'savePlan': value = savePlan(profile, action, date); break;
        case 'completeOnboarding': value = completeOnboarding(profile, action, date); if (!profile.subscription) profile.subscription = { kind:'trial', start:now, end:now + 7 * dayMs }; break;
        case 'updateSalaryPlan': value = updateSalaryPlan(profile, action, date); break;
        case 'confirmPlanInfo': {
          requireInput(profile.plan && ['fixedStatus','creditStatus'].includes(action.field) && ['known','none'].includes(action.status), '请检查计划状态。');
          profile.plan[action.field] = action.status; value = action.field; break;
        }
        case 'stopBudgetItem': value = stopBudgetItem(profile, action.id); break;
        case 'settleSalary': value = settleSalary(profile, action, date); break;
        case 'startCycle': value = startCycle(profile, action); break;
        case 'recordEntry': value = addEntry(profile, action.entry, date); break;
        case 'editEntry': value = editEntry(profile, action.id, action.changes, date); break;
        case 'removeEntry': value = removeEntry(profile, action.id).id; break;
        case 'detectBills': value = detectBills(profile, action.bills, date); break;
        case 'confirmBills': value = confirmBills(profile, action, date); break;
        case 'dismissBill': billFor(profile, action.id).status = 'dismissed'; value = action.id; break;
        case 'editBill': value = editBill(profile, action.id, action.changes, date); break;
        case 'createTeam': value = createTeam(next, profile, action); break;
        case 'createInvite': {
          const team = teamFor(next, profile);
          requireInput(validId(action.id) && !Object.hasOwn(next.invites, action.id), '请重新生成邀请链接。');
          next.invites[action.id] = { teamId: team.id };
          value = action.id;
          break;
        }
        case 'joinTeam': {
          const invite = getInvite(next, action.inviteId);
          requireInput(invite && (!profile.teamId || profile.teamId === invite.teamId), '邀请不可用，或你已加入其他小队。');
          const team = next.teams[invite.teamId];
          if (!team.members.includes(profile.id)) { requireInput(team.members.length < 5, '这个小队已经满员了。'); team.members.push(profile.id); }
          profile.teamId = team.id;
          value = team.id;
          break;
        }
        case 'requestPurchase': value = requestPurchase(next, profile, action, now); break;
        case 'deferPurchase': value = deferPurchase(next, profile, action); break;
        case 'discardDeferred': {
          profile.deferredPurchases = (profile.deferredPurchases ?? []).filter(({ id }) => id !== action.id);
          value = action.id;
          break;
        }
        case 'vote': value = vote(next, profile, action, now); break;
        case 'abandonPurchase': {
          const request = requestFor(teamFor(next, profile), action.id);
          requireInput(request.actorId === profile.id && !['recorded','withdrawn','abandoned'].includes(request.status), '无法放弃这笔申请。');
          request.status = 'abandoned'; request.closedAt = now; value = request.id; break;
        }
        case 'withdrawRequest': {
          const request = requestFor(teamFor(next, profile), action.id);
          requireInput(request.actorId === profile.id && !['recorded', 'withdrawn'].includes(request.status), '无法撤回该申请。');
          request.status = 'withdrawn';
          value = request.id;
          break;
        }
        case 'recordPurchase': value = recordPurchase(next, profile, action, now, date); break;
        case 'markNoSpend': {
          const mark = action.date || date;
          requireInput(mark === date, '仅可确认今天无消费。');
          if (!profile.marks.includes(mark)) profile.marks.push(mark);
          value = mark;
          break;
        }
        case 'undoNoSpend': profile.marks = profile.marks.filter(mark => mark !== date); value = date; break;
        case 'simulateSubscription': {
          const previous = subscriptionView(profile, now);
          requireInput(previous.status === 'trialEnded' || previous.status === 'expired', '请在当前服务到期后再开通。');
          const nextDate = nextMonthDate(date);
          const period = (Date.parse(nextDate + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z'));
          const history = [...(profile.subscription.history || []), { start:profile.subscription.start, end:profile.subscription.end, price:previous.nextPrice, days:previous.days, discount:previous.discount }];
          profile.subscription = { kind:'subscribed', start:now, end:now + period, paid:previous.nextPrice, history };
          value = previous.nextPrice; break;
        }
        case 'updateProfile': {
          const name = field(action.name, 24); requireInput(name, '请输入昵称。'); profile.name = name; value = name; break;
        }
        case 'changeMembership':
          requireInput(['free', 'pro'].includes(action.tier), '请选择可用的会员版本。');
          profile.tier = action.tier; value = action.tier; break;
        default: throw new InputError('操作无效，请重试。');
      }
      return { state: next, value };
    } catch (error) {
      if (error instanceof InputError) return { state, error: error.message };
      throw error;
    }
  }

  const api = { emptyState, today: dateKey, dispatch, view, previewSalary, purchaseImpact, getInvite, nextMonthlyDate: nextMonthDate };
  if (typeof module === 'object') module.exports = api;
  else globalThis.PayDingCore = api;
}());
