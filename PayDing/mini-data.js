(function () {
  'use strict';

  const { actualBudget, confirmPay, parseMoney, recordEntry } = typeof module === 'undefined' ? globalThis.PayDingBudget : require('./budget');
  const people = { me: '我', yu: '阿予', nan: '小南', lin: '林林' };
  const voters = ['yu', 'nan', 'lin'];
  const day = 24 * 60 * 60 * 1000;
  const publicPreview = 'https://youngbayi666-star.github.io/ai_products/PayDing/';

  function teamState(state) {
    return state.teamDemo ?? {
      id: 'sample', name: '月底不吃土',
      requests: [{ id: 'headphones', title: '降噪耳机', amount: 29900, detail: '通勤时用，想周末买。', alternative: '¥199 的同款二手',
        votes: { yu: 'yes' }, reasons: { yu: '每天通勤都能用上。' }, status: 'pending' }],
    };
  }

  function updateRequest(state, request) {
    const team = teamState(state);
    return { ...state, teamDemo: { ...team, requests: team.requests.map((item) => item.id === request.id ? request : item) } };
  }

  function membersOf(team) {
    return team.members ?? people;
  }

  function eligibleVoters(team, request) {
    return request?.voterIds ?? voters.filter((key) => Object.hasOwn(membersOf(team), key));
  }

  function approvalThreshold(electorate) {
    return Math.floor(electorate.length / 2) + 1;
  }

  function createTeam(state, { id, name }) {
    const title = name.trim();
    if (!title || title.length > 14 || !/^[a-zA-Z0-9-]{8,80}$/.test(id) ||
        teamState(state).requests.some((request) => request.status === 'planned')) return state;
    return { ...state, teamDemo: { id, name: title, members: { me: '我' }, requests: [] } };
  }

  function joinTeam(state, invite, displayName) {
    const team = teamState(state);
    const members = membersOf(team);
    const slot = voters.find((key) => !Object.hasOwn(members, key));
    const name = displayName.trim();
    if (invite.id !== team.id || invite.name !== team.name || !slot || !name || name.length > 12 || Object.values(members).includes(name)) return state;
    return { ...state, teamDemo: { ...team, members: { ...members, [slot]: name } } };
  }

  function inviteUrl(team, pageUrl) {
    const current = new URL(pageUrl);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(current.hostname);
    const publicSite = new URL(publicPreview);
    const link = !local && current.origin !== publicSite.origin && ['http:', 'https:'].includes(current.protocol) ? current : publicSite;
    link.search = '';
    link.hash = new URLSearchParams({ invite: team.id, team: team.name }).toString();
    return link.href;
  }

  function inviteDetails(hash) {
    const values = new URLSearchParams(hash.replace(/^#/, ''));
    const id = values.get('invite');
    const name = values.get('team')?.trim();
    return id && /^[a-zA-Z0-9-]{8,80}$/.test(id) && name && name.length <= 14 ? { id, name } : null;
  }

  function prepareTeam(state, now = Date.now()) {
    const team = teamState(state);
    if (!team.requests.some((request) => request.status === 'pending' && !request.deadline)) return state;
    return { ...state, teamDemo: { ...team, requests: team.requests.map((request) => request.status === 'pending' && !request.deadline
      ? { ...request, deadline: now + day } : request) } };
  }

  function requestStatus(request, now = Date.now()) {
    return request.status === 'pending' && request.deadline && now >= request.deadline ? 'expired' : request.status;
  }

  function canFund(state, amount) {
    return Number.isSafeInteger(amount) && amount > 0 && amount <= 99999999 && actualBudget(state).available >= amount;
  }

  function validDraft(draft) {
    return draft?.title?.trim() && draft.detail?.trim() && Number.isSafeInteger(draft.amount) && draft.amount > 0 && draft.amount <= 99999999;
  }

  function pendingRequest(draft, electorate, now) {
    return { ...draft, voterIds: electorate, votes: {}, reasons: {}, status: 'pending', deadline: now + day };
  }

  function propose(state, draft, now = Date.now()) {
    const team = teamState(state);
    const electorate = eligibleVoters(team);
    if (!electorate.length || !validDraft(draft) || !canFund(state, draft.amount) || team.requests.some((item) => item.id === draft.id)) return state;
    const request = pendingRequest(draft, electorate, now);
    return { ...state, teamDemo: { ...team, requests: [request, ...team.requests] } };
  }

  function revise(state, id, draft, now = Date.now()) {
    const team = teamState(state);
    const request = team.requests.find((item) => item.id === id);
    const electorate = eligibleVoters(team);
    if (!request || !electorate.length || ['booked', 'planned'].includes(request.status) || !validDraft(draft) || !canFund(state, draft.amount)) return state;
    return updateRequest(state, pendingRequest({ ...draft, id }, electorate, now));
  }

  function vote(state, id, actor, choice, reason = '', now = Date.now()) {
    const team = teamState(state);
    const request = team.requests.find((item) => item.id === id);
    const electorate = eligibleVoters(team, request);
    if (!request || requestStatus(request, now) !== 'pending' || !electorate.includes(actor) || request.votes[actor] || !['yes', 'no'].includes(choice)) return state;
    const votes = { ...request.votes, [actor]: choice };
    const choices = Object.values(votes);
    const required = approvalThreshold(electorate);
    const status = choices.filter((item) => item === 'yes').length >= required ? 'approved'
      : choices.filter((item) => item === 'no').length > electorate.length - required ? 'rejected' : 'pending';
    return updateRequest(state, { ...request, votes, reasons: { ...request.reasons, [actor]: reason.trim().slice(0, 80) }, status });
  }

  function defer(state, id, draft) {
    const team = teamState(state);
    const request = team.requests.find((item) => item.id === id);
    if (request ? ['planned', 'booked', 'withdrawn'].includes(request.status) : !validDraft(draft)) return state;
    const afterPay = state.received ? state.plan.date : '';
    const deferred = { votes: {}, reasons: {}, ...draft, ...request, id, afterPay, status: 'deferred' };
    return request ? updateRequest(state, deferred)
      : { ...state, teamDemo: { ...team, requests: [deferred, ...team.requests] } };
  }

  function withdraw(state, id) {
    const request = teamState(state).requests.find((item) => item.id === id);
    if (!request || ['booked', 'withdrawn'].includes(request.status)) return state;
    const next = request.fundItemId ? { ...state, balanceReserves: { ...state.balanceReserves, [request.fundItemId]: 0 },
      plan: { ...state.plan, items: state.plan.items.filter((item) => item.id !== request.fundItemId) } } : state;
    return updateRequest(next, { ...request, status: 'withdrawn' });
  }

  function readyToReview(state, request) {
    return request.status === 'deferred' && Boolean(state.received) && state.plan.date > (request.afterPay ?? '');
  }

  function nextMonth(date) {
    const [year, month, dateNumber] = date.split('-').map(Number);
    const daysInNextMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(dateNumber, daysInNextMonth))).toISOString().slice(0, 10);
  }

  function rollPayday(state, date, amount) {
    if (!state.received || date !== nextMonth(state.plan.date)) return state;
    const actual = actualBudget(state);
    const balanceReserves = Object.fromEntries(actual.rows.filter((row) => row.reserved).map((row) => [row.id, row.reserved]));
    const items = state.plan.items.filter((item) => !item.oneOff || balanceReserves[item.id]).map((item) =>
      item.due ? { ...item, due: nextMonth(item.due) } : item);
    const archive = [...(state.archive ?? []), { type: 'salary', date: state.plan.date, amount: state.received.amount },
      ...state.plan.items.filter((item) => state.used[item.id]).map((item) => ({
        type: item.kind === 'bag' ? 'expense' : ['vault', 'trend'].includes(item.kind) ? 'transfer' : 'payment',
        itemId: item.id, category: item.name, date: state.plan.date, amount: state.used[item.id],
      }))];
    const next = { ...state, balanceReserves, archive, plan: { ...state.plan, date, opening: actual.cash, items },
      entries: (state.entries ?? []).map((entry) => ({ ...entry, archived: true })), used: {}, received: null };
    if (next.membership) next.membership = { ...next.membership, quickEntriesUsed: 0 };
    const funded = confirmPay(next, amount);
    return funded === next ? state : funded;
  }

  function planRequest(state, id) {
    const request = teamState(state).requests.find((item) => item.id === id);
    if (!request || !readyToReview(state, request) || !canFund(state, request.amount)) return state;
    const fundItemId = `planned-${teamState(state).id}-${id}`;
    const item = { id: fundItemId, name: request.title, target: request.amount, due: '', kind: 'bag', tone: 'peach', oneOff: true };
    return updateRequest({ ...state, balanceReserves: { ...state.balanceReserves, [fundItemId]: request.amount },
      plan: { ...state.plan, items: [...state.plan.items, item] } }, { ...request, fundItemId, status: 'planned' });
  }

  function availableImports(state, request) {
    return (state.entries ?? []).filter((entry) => !entry.archived && entry.source === 'wechat' && (entry.amount === request.amount ||
      (entry.amount < request.amount && entry.note?.trim() && entry.note.trim() === request.title.trim())) &&
      entry.type === 'expense' && !entry.teamRequestId && !teamState(state).requests.some((item) => item.entryId === entry.id));
  }

  function settle(state, id, actor, date, linkId, amount) {
    const team = teamState(state);
    const request = team.requests.find((item) => item.id === id);
    if (actor !== 'me' || !request || !['approved', 'planned'].includes(request.status)) return state;
    let next;
    const teamRequestId = `${team.id}-${id}`;
    const entryId = linkId || `approval-${teamRequestId}`;
    const itemId = request.fundItemId || '';
    const requestLink = { teamRequestId, requestPlanned: Boolean(itemId) };
    if (linkId) {
      const linked = availableImports(state, request).find((entry) => entry.id === linkId);
      if (!linked) return state;
      amount = linked.amount;
      next = { ...state, entries: state.entries.map((entry) => entry.id === linkId ? { ...entry, itemId, ...requestLink } : entry) };
    } else {
      amount ??= request.amount;
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > request.amount || (!itemId && !canFund(state, amount))) return state;
      next = recordEntry(state, { id: entryId, itemId, date, type: 'expense', amount,
        note: request.title, category: request.category || '其他', source: 'team', ...requestLink });
      if (next === state) return state;
    }
    if (itemId) next = { ...next, balanceReserves: { ...next.balanceReserves, [itemId]: amount } };
    return updateRequest(next, { ...request, status: 'booked', entryId, paidAmount: amount });
  }

  const exampleCsv = [
    '微信支付账单样例',
    '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号',
    '2026-12-10 12:20:00,商户消费,午间食堂,午饭,支出,¥36.00,零钱,支付成功,DEMO-01',
    '2026-12-10 08:35:00,商户消费,公交,通勤,支出,¥3.00,零钱,支付成功,DEMO-02',
  ].join('\n');

  function csvRows(source) {
    const rows = [];
    let row = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < source.length; index += 1) {
      const character = source[index];
      if (character === '"' && quoted && source[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"' && (quoted || value === '')) quoted = !quoted;
      else if (!quoted && (character === ',' || character === '\n')) {
        row.push(value.trim());
        value = '';
        if (character === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else if (character !== '\r') value += character;
    }
    if (quoted) throw new Error('CSV 有未闭合的引号。');
    if (row.length || value) rows.push([...row, value.trim()]);
    return rows;
  }

  function categoryFor(note) {
    if (/公交|地铁|打车|通勤|出行/.test(note)) return '交通';
    if (/饭|食堂|餐|咖啡|茶|外卖/.test(note)) return '餐饮';
    if (/便利|超市|水果|日用/.test(note)) return '日用';
    return '其他';
  }

  function readCsv(source, period) {
    const rows = csvRows(String(source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
    const first = rows.findIndex((row) => row.includes('交易时间') && row.includes('收/支'));
    const header = rows[first]?.map((item) => item.replace('（', '(').replace('）', ')'));
    if (!header || !['交易单号', '金额(元)', '当前状态'].every((field) => header.includes(field))) {
      throw new Error('请选择微信支付导出的个人对账 CSV。');
    }
    const entries = [];
    const seen = new Set();
    let skipped = 0;
    let repeated = 0;
    for (const row of rows.slice(first + 1)) {
      const get = (label) => row[header.indexOf(label)] || '';
      const date = get('交易时间').slice(0, 10);
      const parsed = Date.parse(date);
      const order = get('交易单号');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const amount = parseMoney(get('金额(元)').replace(/[¥￥]/g, ''));
      if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date ||
          !date.startsWith(`${period}-`) || get('收/支') !== '支出' || get('当前状态') !== '支付成功' || !order || !amount) {
        skipped += 1;
        continue;
      }
      const id = `wechat-${order}`;
      if (seen.has(id)) { repeated += 1; continue; }
      seen.add(id);
      const note = (get('商品') || get('交易对方') || '微信支出').slice(0, 80);
      entries.push({ id, wechatId: id, date, amount, note, category: categoryFor(`${note} ${get('交易对方')}`), source: 'wechat', type: 'expense' });
    }
    return { entries, skipped, repeated };
  }

  function importPreview(state, parsed) {
    const existing = state.entries ?? [];
    const seen = new Set(existing.flatMap((entry) => [entry.id, entry.wechatId]));
    const candidates = parsed.entries.filter((entry) => !seen.has(entry.id));
    const rows = candidates.map((entry) => ({ ...entry, matches: existing.filter((record) =>
      record.type === 'expense' && !record.wechatId && record.amount === entry.amount &&
      (record.date === entry.date || (record.source === 'team' && !record.archived))) }));
    return { rows, skipped: parsed.skipped, repeated: parsed.repeated + parsed.entries.length - rows.length };
  }

  function applyImport(state, parsed, choices) {
    let next = state;
    const { rows } = importPreview(state, parsed);
    let added = 0;
    let linked = 0;
    for (const row of rows) {
      const { matches, ...entry } = row;
      const choice = choices[entry.id] ?? (matches.length ? 'skip' : 'new');
      if (choice === 'new') {
        const recorded = recordEntry(next, entry);
        if (recorded !== next) { next = recorded; added += 1; }
      } else if (matches.some((record) => record.id === choice)) {
        const current = next.entries.find((record) => record.id === choice);
        if (current.wechatId) continue;
        next = { ...next, entries: next.entries.map((record) => record.id === choice ? { ...record, wechatId: entry.id } : record) };
        linked += 1;
      }
    }
    return { state: next, added, linked };
  }

  const data = { applyImport, approvalThreshold, availableImports, createTeam, defer, eligibleVoters, exampleCsv, importPreview,
    inviteDetails, inviteUrl, joinTeam, membersOf, nextMonth, planRequest, prepareTeam, propose, readCsv, readyToReview,
    requestStatus, revise, rollPayday, settle, teamState, vote, withdraw };
  if (typeof module !== 'undefined') module.exports = data;
  else globalThis.PayDingMiniData = data;
}());
