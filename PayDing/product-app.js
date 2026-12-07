(() => {
  'use strict';

  const core = window.PayDingCore;
  const main = document.querySelector('#view');
  if (!core) {
    main.querySelector('p').textContent = '账本组件尚未加载，请刷新后重试。';
    return;
  }

  const storageKey = 'payding.product.v2';
  const actorKey = 'payding.product.actor';
  const primaryActorKey = 'payding.product.primary-actor';
  const nav = document.querySelector('#navigation');
  const sheet = document.querySelector('#sheet');
  const sheetTitle = document.querySelector('#sheet-title');
  const sheetBody = document.querySelector('#sheet-body');
  const message = document.querySelector('#message');
  const pageNames = { home: '首页', bills: '账单', team: '小队', me: '我的' };
  const homeActions = {
    entry: ['entry', '记一笔'], salary: ['salary', '确认工资到账'],
    dueBills: ['dueBills', '查看待付'], nextCycle: ['nextCycle', '开启下一期'],
    allocation: ['allocation', '查看分配']
  };
  const icons = {
    home: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16m-12 4h4"/>',
    bills: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3zm3 5h6m-6 4h6m-6 4h3"/>',
    team: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m4 9v-2a6 6 0 0 0-3-5"/>',
    me: '<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>'
  };
  const kinds = {
    debt: ['还贷', '待还', '贷'],
    bill: ['固定支出', '待付', '付'],
    daily: ['日常消费', '可用', '日'],
    saving: ['储蓄', '待转入', '存'],
    invest: ['投资', '待转入', '投']
  };
  const suggestions = {
    rent: { name:'房租', kind:'bill' },
    repayment: { name:'还款', kind:'debt' },
    food: { name:'餐饮', kind:'daily' },
    saving: { name:'旅行基金', kind:'saving' },
    investment: { name:'投资', kind:'invest' }
  };
  const transactionTypes = {
    expense: '支出', income: '收入', salary: '工资', credit: '信用消费',
    repayment: '还款', transfer: '转入预算目标', refund: '退款'
  };
  const categories = ['餐饮', '交通', '购物', '日用', '娱乐', '房租', '水电', '医疗', '其他'];
  const billSources = { wechat: '微信账单', alipay: '支付宝账单' };
  const requestStates = {
    pending:'待同意', approved:'已通过 · 待登记付款', declined:'未通过', rejected:'未通过',
    expired:'已过期', withdrawn:'已撤回', paid:'已记账', booked:'已记账', settled:'已记账',
    deferred:'下次发薪再看', planned:'已加入预算', recorded:'已记账'
  };
  let state = readState();
  let actorId = readStorage('sessionStorage', actorKey) ?? (inviteId() ? null : readStorage('localStorage', primaryActorKey));
  let currentPage = 'home';
  let modalContext = {};
  let restoreFocus;
  let toastTimer;
  let memoryState = false;

  function escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => (
      {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]
    ));
  }

  function readStorage(storage, key) {
    try { return window[storage].getItem(key); } catch { return null; }
  }

  function readState() {
    const raw = readStorage('localStorage', storageKey);
    try { return raw ? JSON.parse(raw) : core.emptyState(); }
    catch { return core.emptyState(); }
  }

  function refreshState() {
    if (!memoryState) state = readState();
  }

  function save(result) {
    state = result.state;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      memoryState = false;
    } catch {
      memoryState = true;
    }
  }

  function setActor(id) {
    actorId = id;
    try {
      sessionStorage.setItem(actorKey, id);
      if (!inviteId() && !localStorage.getItem(primaryActorKey)) localStorage.setItem(primaryActorKey,id);
    } catch { /* Use the active identity. */ }
  }

  function id() {
    return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function view() {
    return core.view(state, actorId);
  }

  function apply(type, data = {}) {
    refreshState();
    const result = core.dispatch(state, { type, actorId, ...data });
    if (result?.error) throw new Error(result.error);
    save(result);
    return result.value;
  }

  function activate(name = '我') {
    if (view().profile) return;
    const profileId = id();
    apply('createProfile', { id: profileId, name });
    setActor(profileId);
  }

  function money(cents) {
    if (!Number.isFinite(cents)) return '—';
    const amount = Math.abs(cents) / 100;
    const decimals = cents % 100 === 0 ? 0 : 2;
    return (cents < 0 ? '−' : '') + '¥' + amount.toLocaleString('zh-CN', {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals
    });
  }

  function priceValue(cents) {
    return Number.isFinite(cents) ? String(cents / 100) : '';
  }

  function cents(value, { zero = false, label = '金额' } = {}) {
    const normalized = String(value ?? '').trim().replace(/[,，]/g, '');
    if (zero && normalized === '') return 0;
    if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error('请输入有效的' + label);
    const number = Math.round(Number(normalized) * 100);
    if (!Number.isSafeInteger(number) || number < (zero ? 0 : 1)) throw new Error('请输入有效的' + label);
    return number;
  }

  function dateLabel(date) {
    return date ? String(date).slice(0, 10).replaceAll('-', '/') : '';
  }

  function params() {
    return new URL(location.href).searchParams;
  }

  function inviteId() {
    return params().get('invite');
  }

  function selectedPage() {
    const hash = location.hash.slice(1);
    return hash === 'budget' || Object.hasOwn(pageNames, hash) ? hash : inviteId() ? 'team' : 'home';
  }

  function navigate(page) {
    if (location.hash !== '#' + page) location.hash = page;
    else render();
  }

  function showNotice(text) {
    clearTimeout(toastTimer);
    message.textContent = text;
    message.hidden = false;
    toastTimer = setTimeout(() => { message.hidden = true; }, 2700);
  }

  function button(action, text, style = 'secondary', key = '', extra = '') {
    return `<button type="button" class="${style}" data-action="${escape(action)}"${key ? ` data-key="${escape(key)}"` : ''} ${extra}>${escape(text)}</button>`;
  }

  function field(label, name, type = 'text', value = '', attrs = '') {
    return `<label class="field"><span>${escape(label)}</span><input name="${escape(name)}" type="${escape(type)}" value="${escape(value)}" ${attrs}></label>`;
  }

  function amountField(label, name, amount, required = true) {
    return field(label, name, 'text', priceValue(amount), `inputmode="decimal" autocomplete="off" ${required ? 'required' : ''}`);
  }

  function options(values, selected) {
    return values.map(([value, name]) => `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(name)}</option>`).join('');
  }

  function select(label, name, values, selected) {
    return `<label class="field"><span>${escape(label)}</span><select name="${escape(name)}">${options(values, selected)}</select></label>`;
  }

  function textarea(label, name, value = '', required = false) {
    return `<label class="field"><span>${escape(label)}</span><textarea name="${escape(name)}" maxlength="160"${required ? ' required' : ''}>${escape(value)}</textarea></label>`;
  }

  function form(kind, fields, label) {
    return `<form data-form="${kind}">${fields}<p class="form-error" data-error role="alert"></p><button class="primary block" type="submit">${escape(label)}</button></form>`;
  }

  function heading(title, helper = '', action = '') {
    return `<header class="page-head"><div><h1>${escape(title)}</h1>${helper ? `<p class="subtle">${escape(helper)}</p>` : ''}</div>${action}</header>`;
  }

  function section(title, body, action = '') {
    return `<section class="section"><div class="section-head"><h2>${escape(title)}</h2>${action}</div>${body}</section>`;
  }

  function empty(title, note = '', actions = '') {
    return `<div class="empty"><strong>${escape(title)}</strong>${note ? `<p class="subtle">${escape(note)}</p>` : ''}${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
  }

  function row({ title, note = '', amount, meta = '', glyph = '', action, key }) {
    const start = action ? `<button type="button" class="row" data-action="${escape(action)}" data-key="${escape(key)}">` : '<div class="row">';
    const end = action ? '</button>' : '</div>';
    return `<li>${start}<span class="row-main">${glyph ? `<span class="glyph" aria-hidden="true">${escape(glyph)}</span>` : ''}<span><strong>${escape(title)}</strong>${note ? `<small>${escape(note)}</small>` : ''}</span></span><span class="amount">${amount !== undefined ? escape(amount) : ''}${meta ? `<small>${escape(meta)}</small>` : ''}</span>${end}</li>`;
  }

  function ledger(rows) {
    return `<ul class="ledger">${rows}</ul>`;
  }

  function show(title, html, context = {}) {
    if (!sheet.open) restoreFocus = document.activeElement;
    modalContext = context;
    sheetTitle.textContent = title;
    sheetBody.innerHTML = html;
    if (!sheet.open) sheet.showModal();
    const firstInput = sheetBody.querySelector('input:not([type=hidden]), select, textarea');
    (firstInput ?? sheet.querySelector('[data-action=close]')).focus({ preventScroll: true });
  }

  function close() {
    if (sheet.open) sheet.close();
  }

  function checkoutOptions(model, selected) {
    return select('对应日常预算', 'itemId', [['', '按分类匹配'], ...model.budget.rows.filter((item) => item.kind === 'daily').map((item) => [item.id, item.name])], selected);
  }

  function isRequired(item) {
    return item.kind === 'debt' || item.kind === 'bill';
  }

  function budgetRow(item, interactive = false) {
    const required = isRequired(item);
    const face = required ? item.outstanding : item.reserved;
    const note = [item.carried ? '上期未付' : '', item.due ? dateLabel(item.due) + ' 到期' :
      required && item.outstanding ? '到期日待补' : '', item.stopped ? '已停止续用' : ''].filter(Boolean).join(' · ');
    const meta = required ? (face ? '待付' : '已付清') : item.kind === 'daily' ? '剩余' : '已预留';
    return row({ title:item.name, note, amount:money(face), meta, action:interactive ? 'budgetItem' : '', key:item.id });
  }

  function homeFocus(model) {
    const { budget, home } = model;
    const [action, label] = homeActions[home.action];
    const balance = home.canEstimate ? money(budget.free) : money(budget.cash);
    let caption = home.canEstimate ? '按已记录估算可花' : '账本现金';
    let amount = balance;
    let message = home.canEstimate ? '已扣除未用预留，以及发薪前尚未留足的应付款。' : '核对下次发薪日后，可更新发薪前估算。';
    if (!home.nextBill && !home.missingDueDates) message = home.canEstimate ? '还没记录必付款项。' : message;
    if (home.action === 'salary') {
      caption = '工资待确认';
      message = '账本现金 ' + money(budget.cash) + '。核对实收后，工资才会计入账本。';
      amount = '';
    } else if (home.action === 'dueBills') {
      caption = '发薪前付款还差';
      amount = money(budget.shortfall);
      message = home.dueBill.name + ' · ' + dateLabel(home.dueBill.due) + ' 到期';
    } else if (home.action === 'nextCycle') {
      caption = '新一期可以开始';
      amount = '';
      message = dateLabel(home.scheduledPayday) + ' 发薪。未结清的旧账会继续保留。';
    } else if (home.action === 'allocation') {
      caption = '本期计划少留';
      amount = money(budget.allocationGap);
      message = budget.rows.filter(({ gap }) => gap > 0).slice(0, 3)
        .map((item) => item.name + ' 少留 ' + money(item.gap)).join('、');
    }
    const missing = home.missingDueDates ? `<p class="subtle estimate-note">有 ${home.missingDueDates} 笔必付款缺少到期日，暂未计入可花估算。</p>` : '';
    const otherRisk = home.action !== 'dueBills' && budget.shortfall > 0 && budget.earlyBills.length
      ? `<p class="subtle warning estimate-note">已记录的到期款仍缺 ${money(budget.shortfall)}。</p>` : '';
    const warning = ['dueBills', 'allocation'].includes(home.action) ? ' focus-risk' : '';
    return `<section class="hero home-focus${warning}"><h2 class="${amount ? 'eyeline' : 'setup-title'}">${escape(caption)}</h2>
      ${amount ? `<strong class="money">${amount}</strong>` : ''}<p class="intro">${escape(message)}</p>${otherRisk}${missing}
      ${button(action, label, 'primary block')}
      <div class="hero-foot"><span class="subtle">${home.action === 'entry' ? '账本现金 ' + money(budget.cash) :
        home.canEstimate ? '估算可花 ' + money(budget.free) : '估算等待核对'}</span>${button('balance','余额明细','text-button')}</div></section>`;
  }

  function renderHome(model) {
    if (!model.plan) return heading('首页') +
      `<section class="hero home-focus"><h2 class="setup-title">先算清发薪前还能花多少</h2><p class="intro">填写期初现金和发薪日。预算项目可以之后按需添加。</p>${button('plan', '设置本期预算', 'primary block')}</section>`;
    const { budget, home, salary } = model;
    const bill = home.nextBill;
    const voteCount = model.team?.requests.filter(({ canVote }) => canVote).length ?? 0;
    const tasks = [
      model.bills.length && row({ title:'待确认账单', amount:model.bills.length + ' 笔', action:'reviewBills' }),
      voteCount && row({ title:'待你表态', amount:voteCount + ' 笔', action:'myVotes' }),
      ...model.deferredPurchases.filter(({ ready }) => ready).map((item) =>
        row({ title:item.title, note:'发薪后重新试算', amount:money(item.amount), action:'reviewDeferred', key:item.id }))
    ].filter(Boolean);
    const payday = home.scheduledPayday ? ' · ' + dateLabel(home.scheduledPayday) + ' 发薪' : '';
    const details = '<a class="text-button" href="#budget">预算详情</a>';
    const showRecentBill = bill && home.action !== 'dueBills';
    const remainingRows = budget.rows.filter(({ id }) => !showRecentBill || id !== bill.id).slice(0, 3);
    const summary = budget.rows.length
      ? `<p class="subtle">${budget.rows.length} 个项目${budget.reserved ? ' · 尚有 ' + money(budget.reserved) + ' 已预留' : ''}</p>` +
        (remainingRows.length ? ledger(remainingRows.map((item) => budgetRow(item)).join('')) : '')
      : empty('还没有预算项目', salary ? '本次工资尚未分配，可在预算详情按需添加项目。' : '有想留的钱，随时可以添加。');
    return heading('首页', salary ? '本期实收 ' + money(salary.amount) + payday : dateLabel(model.plan.payday) + ' 发薪') +
      homeFocus(model) +
      (showRecentBill ? section('最近待付', ledger(budgetRow(bill, true))) : '') +
      (tasks.length ? section('待处理', ledger(tasks.join(''))) : '') +
      section('本期预算', summary, details) +
      `<div class="actions">${button('purchase','试算计划外支出','text-button')}${!salary && home.action !== 'salary'
        ? button('salary','确认工资到账','text-button') : ''}</div>`;
  }

  function renderBudgetDetails(model) {
    if (!model.plan) return heading('预算详情', '', '<a class="text-button" href="#home">返回首页</a>') +
      empty('还没有开账', '', button('plan','设置本期预算','primary'));
    const { plan, salary, budget } = model;
    const carried = budget.rows.filter(({ carried }) => carried);
    const current = budget.rows.filter(({ carried }) => !carried);
    const stopped = plan.items.filter((item) => item.stopped && !budget.rows.some(({ id }) => id === item.id));
    return heading('预算详情', '发薪日 ' + dateLabel(plan.payday), '<a class="text-button" href="#home">返回首页</a>') +
      section('资金与发薪', ledger(row({title:'账本现金', amount:money(budget.cash)}) +
        row({title:salary ? '本期实收' : '预计工资', amount:salary ? money(salary.amount) : plan.expected ? money(plan.expected) : '待补充'}) +
        row({title:'下期发薪日', amount:plan.nextPayday ? dateLabel(plan.nextPayday) : '待设置'})) +
        `<div class="actions">${button('settings','编辑资金与发薪日','text-button')}${button('salary',salary ? '更正实收' : '确认工资到账','text-button')}
        ${salary ? button('allocation','查看分配','text-button') : ''}${button('nextCycle','开启下一期','text-button')}</div>`) +
      section('预算项目', current.length ? ledger(current.map((item) => budgetRow(item, true)).join(''))
        : empty('还没有预算项目', '按实际要付或想留的钱添加。'), button('plan','管理项目','secondary')) +
      (carried.length ? section('上期未付', ledger(carried.map((item) => budgetRow(item, true)).join(''))) : '') +
      (stopped.length ? section('已停用', ledger(stopped.map((item) => row({ title:item.name, meta:'流水保留' })).join(''))) : '') +
      section('历史周期', model.history.length ? ledger(model.history.map(({ plan:oldPlan, salary:oldSalary }) =>
        row({title:dateLabel(oldPlan.payday) + ' 发薪周期', amount:oldSalary ? money(oldSalary.amount) : '未确认工资',
          action:'historyCycle', key:oldPlan.id})).join('')) : empty('还没有结转的周期'));
  }

  function renderBills(model) {
    const bills = model.bills ?? [];
    const entries = [...(model.entries ?? [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return heading('账单', '每一笔收支，都能对回本期预算。', button('entry', '记一笔', 'primary')) +
      (bills.length ? `<section class="hero"><p class="eyeline">自动记账</p><h2 class="setup-title">${bills.length} 笔待确认</h2><p class="intro">确认后计入流水和预算。</p>${button('reviewBills', '核对账单', 'primary block')}</section>` : '') +
      `<div class="actions">${button('import', '导入微信账单')}${button('eventBill', '识别一笔账单', 'text-button')}</div>` +
      section('收支流水', entries.length ? ledger(entries.map((entry) => {
        const positive = ['income','salary','refund'].includes(entry.type);
        const amount = positive ? '+' + money(entry.amount) : money(-entry.amount);
        const category = entry.category && !Object.hasOwn(kinds, entry.category) ? entry.category : transactionTypes[entry.type];
        const funding = ['expense','credit','repayment','transfer'].includes(entry.type)
          ? !entry.itemId ? '未关联预算' : entry.overBudget ? '超预算' : '' : '';
        return row({ title:entry.merchant || transactionTypes[entry.type] || '账单', note:[dateLabel(entry.date), category, billSources[entry.source], funding].filter(Boolean).join(' · '), glyph:positive ? '入' : '出', amount:entry.type === 'credit' ? money(entry.amount) : amount, action:'entryDetail', key:entry.id });
      }).join('')) : empty('还没有流水', '导入微信账单，或者手工记录你的第一笔收支。'));
  }

  function requestRow(request) {
    const status = requestStates[request.status] || request.status;
    const note = [request.authorName, status, request.status === 'pending' ? `${request.approvals} / ${request.required} 同意` : ''].filter(Boolean).join(' · ');
    return row({ title:request.title, note, amount:money(request.amount), glyph:'议', action:'request', key:request.id });
  }

  function renderTeam(model) {
    const invited = inviteId();
    const invite = invited ? core.getInvite(state, invited) : null;
    const team = model.team;
    const invitation = invited && (!team || team.id !== invite?.teamId) ?
      `<div class="notice ${invite ? '' : 'warning'}"><strong>${invite ? '已收到「' + escape(invite.teamName) + '」邀请' : '此邀请在当前浏览器不可用'}</strong>${invite ? `<div class="actions">${button('joinTeam', '接受邀请', 'wechat', invited)}</div>` : ''}</div>` : '';
    if (!team) return heading('攒钱小队') + invitation +
      `<section class="hero"><h2 class="setup-title">和朋友一起守住预算</h2><p class="intro">超出计划的支出，可先发给队友商量。队友只能看到你共享的申请。</p>${button('createTeam', '创建小队', 'primary block')}</section>` +
      section('小队申请', empty('还没有小队', '通过好友发来的邀请链接可以加入小队。', button('pasteInvite', '输入邀请链接')));
    const pending = team.requests.filter((request) => request.status === 'pending' || request.status === 'approved' || request.canVote);
    const historic = team.requests.filter((request) => !pending.includes(request));
    return heading('攒钱小队', team.name, button('invite', '发邀请', 'wechat')) + invitation +
      section('待处理', pending.length ? ledger(pending.map(requestRow).join('')) : empty('暂时没有待处理的申请', '超出预算的计划外支出可以先让队友看看。')) +
      `<div class="actions">${button('purchase', '试算计划外支出', 'primary')}</div>` +
      section('成员', ledger(team.members.map((member) => row({ title:member.name, glyph:member.name.slice(0,1), meta:member.id === model.profile?.id ? '你' : '队友' })).join(''))) +
      (historic.length ? section('申请记录', ledger(historic.map(requestRow).join(''))) : '');
  }

  function renderMe(model) {
    const membership = model.membership;
    const isPro = membership.tier === 'pro';
    const threshold = membership.nextThreshold;
    const name = model.profile?.name ?? '我的账本';
    return heading('我的', name, `<span class="pill ${isPro ? 'positive' : ''}">${isPro ? 'Pro 会员' : '免费版'}</span>`) +
      `<section class="hero"><div class="eyeline"><span>会员下月预计价</span><span>原价 ${money(membership.basePrice)}</span></div><strong class="money">${money(membership.nextPrice)}</strong><p class="subtle">已减 ${money(membership.discount)} · 本月最长连续 ${membership.longestStreak ?? 0} 天</p><div class="progress" aria-label="连续记账折扣档位">${[7,14,21,28].map((day) => `<span class="${membership.longestStreak >= day ? 'earned' : ''}">${day} 天</span>`).join('')}</div><p class="subtle">${threshold ? '再连续记 ' + Math.max(0, membership.daysToNext ?? (threshold - (membership.currentStreak ?? 0))) + ' 天可达下一档' : '已达最高折扣'} </p></section>` +
      section('连续记账', `<p class="intro">${membership.todayRecorded ? '今天已记。' : '记一笔账，或确认今天无消费。'}同一天计一次。</p><div class="actions">${button('entry', '记一笔', 'primary')}${button('noSpend', '今天无消费', 'secondary', '', membership.todayRecorded ? 'disabled' : '')}</div>`) +
      section('会员权益', ledger(row({title:'免费版', note:'发薪预算、小队、微信账单识别和确认', glyph:'全', meta:'基础功能'}) +
        row({title:'Pro', note:'支付宝识别入口、账单分类复盘', glyph:'专', meta:money(membership.basePrice) + ' / 月'})) +
        `<div class="actions">${button(isPro ? 'reviewSpending' : 'membership', isPro ? '查看消费复盘' : '查看 Pro 方案', 'primary')}${isPro ? button('membership', '管理会员') : ''}</div>`) +
      section('本地账本', `<p class="subtle">数据保存在当前浏览器。</p>`);
  }

  function render() {
    currentPage = selectedPage();
    const model = view();
    const pages = { home:renderHome, budget:renderBudgetDetails, bills:renderBills, team:renderTeam, me:renderMe };
    main.innerHTML = pages[currentPage](model);
    const activeTab = currentPage === 'budget' ? 'home' : currentPage;
    nav.innerHTML = Object.entries(pageNames).map(([route,name]) => `<a href="#${route}" ${route === activeTab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${icons[route]}</svg>${name}</a>`).join('');
    document.title = 'PayDing · ' + (pageNames[currentPage] ?? '预算详情');
  }

  function planItem(item = {}, saved = false) {
    const choices = [['','选择留钱方式'], [item.kind === 'debt' ? 'debt' : 'bill','必须付'],
      ['daily','消费预算'], [item.kind === 'invest' ? 'invest' : 'saving','攒目标']];
    const behavior = item.fromItemId ? [[item.kind, choices.find(([key]) => key === item.kind)[1]]] : choices;
    return `<div class="plan-item" data-plan-item data-id="${escape(item.id ?? id())}" data-from-item="${escape(item.fromItemId)}">
      <div class="section-head"><strong>${escape(item.name || '新项目')}</strong><div>${button('moveItem','上移','text-button','','aria-label="上移预算项目"')}${saved ? '' : button('removeItem','移除','text-button','','aria-label="移除预算草稿"')}</div></div>
      <div class="plan-grid">${field('名称','itemName','text',item.name ?? '', 'maxlength="28" required')}${select('留钱方式','itemKind',behavior,item.kind ?? '')}</div>
      ${amountField('计划金额（元）','itemTarget',item.target)}
      <div data-item-due ${isRequired(item) ? '' : 'hidden'}>${field('到期日（选填）','itemDue','date',item.due ?? '')}</div></div>`;
  }

  function planSheet(model, mode = model.plan ? 'items' : 'setup') {
    const previous = model.plan;
    const cycle = mode === 'cycle';
    const activeItems = previous?.items.filter((item) => !item.carried && !item.stopped) ?? [];
    const settings = mode === 'setup' || mode === 'settings';
    const payday = cycle ? previous.nextPayday || '' : previous?.payday ?? '';
    const funding = settings ? `<p class="intro">从期初现金和发薪日开始，预算项目可以之后添加。</p>
      ${amountField('期初现金（元）','opening', previous?.opening)}
      ${field('发薪日','payday','date',payday,'required')}
      <details class="options-panel" ${mode === 'settings' ? 'open' : ''}><summary>更多发薪设置</summary>
        ${field('账本起始日','openingDate','date',previous?.openingDate ?? core.today(),`required max="${core.today()}"`)}
        ${amountField('预计工资（元，选填）','expected',previous?.expected || undefined,false)}
        ${field('下期发薪日（选填）','nextPayday','date',previous?.nextPayday ?? '')}
      </details>` : '';
    const due = model.budget.rows.filter((item) => isRequired(item) && item.outstanding > 0);
    const nextCycle = cycle ? `${field('新一期发薪日','payday','date',payday,'required')}
      ${amountField('预计工资（元，选填）','expected',undefined,false)}
      ${due.length ? section('上期未付会保留', ledger(due.map((item) => budgetRow(item)).join(''))) : ''}
      ${activeItems.length ? `<fieldset><legend>选择要沿用的项目</legend>
        <p class="subtle">只勾选你想在下期保留的用途。仍未付的旧账单独保留。</p>
        ${activeItems.map((item) => `<label class="checkbox-line"><input type="checkbox" data-renew-item value="${escape(item.id)}"> <span>${escape(item.name)}</span></label>`).join('')}</fieldset>` : ''}` : '';
    const projects = settings ? '' : `<fieldset><legend>${cycle ? '新一期项目' : '按需添加预算项目'}</legend>
      <p class="subtle">可先保存空计划。项目的排序用于分配消费预算和攒钱目标。</p>
      <div data-plan-items>${cycle ? '' : activeItems.map((item) => planItem(item, true)).join('')}</div>
      ${button('addItem','添加项目','secondary')}
      <details class="options-panel"><summary>使用建议</summary>
        <div class="actions">${Object.entries(suggestions).map(([key, item]) => button('presetItem',item.name,'text-button',key)).join('')}</div>
      </details></fieldset>`;
    const title = { setup:'设置本期预算', settings:'编辑资金与发薪日', items:'管理预算项目', cycle:'开启下一期' };
    show(title[mode], form(cycle ? 'nextCycle' : 'plan', funding + nextCycle + projects,
      cycle ? '开始新一期' : mode === 'items' ? '保存预算项目' : '保存本期预算'));
    sheetBody.querySelector('form').dataset.planMode = mode;
  }

  function salarySheet(model) {
    const fields = `<p class="intro">先为待付账单留钱，再按计划顺序分配给其他用途。</p>${amountField('本期实收工资（元）', 'amount', model.salary?.amount)}
      ${field('到账日期', 'date', 'date', model.salary?.date ?? core.today(), `required max="${core.today()}"`)}<div data-preview aria-live="polite"></div>`;
    show(model.salary ? '更正本期实收' : '确认工资到账', form('salary', fields, model.salary ? '保存并重新分配' : '确认实收并分配'));
    updatePreview();
  }

  function entryFields(model, entry = {}, subtype = '') {
    const types = entry.id ? [[entry.type, transactionTypes[entry.type]]]
      : Object.entries(transactionTypes).filter(([type]) => type !== 'salary');
    const payItem = entry.budgetLink === 'none' ? '__none__' : entry.itemId ?? '';
    const linked = model.budget.rows.filter((item) => item.id !== entry.id).map((item) => [item.id,item.name]);
    if (entry.itemId && !linked.some(([key]) => key === entry.itemId)) linked.push([entry.itemId, '原预算项目']);
    return `${select('类型', 'type', types, subtype || entry.type || 'expense')}
      <div class="plan-grid">${amountField('金额（元）', 'amount', entry.amount)}${field('记账日期', 'date', 'date', entry.date ?? core.today(), 'required')}</div>
      ${field('商户或用途', 'merchant', 'text', entry.merchant ?? '', 'maxlength="50"')}
      ${select('分类', 'category', [['','选择分类'], ...(entry.category && !categories.includes(entry.category) ? [[entry.category,entry.category]] : []), ...categories.map((category) => [category,category])], entry.category ?? '')}
      ${select('对应预算', 'itemId', [['','按分类匹配'], ['__none__','不关联预算'], ...linked], payItem)}
      <div data-credit-field hidden>${field('预计还款日', 'due', 'date', entry.due ?? '')}</div>
      <div data-refund-field hidden>${select('关联原支出', 'originalId', [['','选择原单'], ...model.entries.filter((record) => ['expense','credit'].includes(record.type) && record.id !== entry.id).map((record) => [record.id, (record.merchant || '支出') + ' · ' + money(record.amount) + ' · ' + dateLabel(record.date)])], entry.originalId)}</div>
      ${field('备注（选填）', 'notes', 'text', entry.notes ?? '', 'maxlength="120"')}`;
  }

  function entrySheet(model, entry, context = {}) {
    const fields = entry?.requestId
      ? `<p class="intro">这笔流水已关联小队申请。可更正商户、日期和备注。</p>
        ${field('商户或用途', 'merchant', 'text', entry.merchant ?? '', 'maxlength="50"')}
        ${field('记账日期', 'date', 'date', entry.date, 'required')}
        ${field('备注（选填）', 'notes', 'text', entry.notes ?? '', 'maxlength="120"')}`
      : entryFields(model, entry ?? context.entry ?? {});
    show(entry ? '更正流水' : '记一笔', form(entry ? 'editEntry' : 'entry', fields, entry ? '保存更正' : '保存记录'), { ...context, id:entry?.id, linked:Boolean(entry?.requestId) });
    updatePreview();
  }

  function readEntry(data) {
    const type = data.get('type');
    const choice = data.get('itemId');
    const itemId = choice && choice !== '__none__' ? choice : undefined;
    const entry = {
      type, amount:cents(data.get('amount')), date:data.get('date'), merchant:data.get('merchant'),
      category:data.get('category') || undefined, itemId, budgetLink:choice === '__none__' ? 'none' : undefined, notes:data.get('notes')
    };
    if (type === 'credit') entry.due = data.get('due');
    if (type === 'refund') entry.originalId = data.get('originalId');
    return entry;
  }

  function reviewSheet(model, note = '') {
    const bills = model.bills ?? [];
    const readyCount = bills.filter((bill) => bill.canConfirm !== false).length;
    const items = bills.map((bill) =>
      `<div class="row"><label class="checkbox-line"><input type="checkbox" name="bill" value="${escape(bill.id)}" ${bill.canConfirm === false ? 'disabled' : 'checked'}><span><strong>${escape(bill.merchant || '微信交易')}</strong><small>${escape(dateLabel(bill.date))}${bill.time ? ' ' + escape(bill.time) : ''} · ${escape(bill.category || transactionTypes[bill.type] || '待分类')}${bill.possibleDuplicateId ? ' · 疑似重复' : bill.needsReview ? ' · 需核对' : ''}</small></span></label><span><strong>${money(bill.amount)}</strong>${button('billDetail','详情','text-button',bill.id)}</span></div>`).join('');
    if (!bills.length) {
      show('核对账单', `<p class="notice">${escape(note || '暂时没有待确认的账单。')}</p>${button('import', '导入微信账单', 'primary block')}`);
      return;
    }
    show('核对账单', `${note ? `<p class="notice">${escape(note)}</p>` : ''}${form('confirmBills', `<p class="intro">选中的账单将在确认后入账。</p>${items}`, `确认入账 · ${readyCount} 笔`)}`);
    updatePreview();
  }

  function billSheet(model, bill) {
    const duplicate = model.entries.find((entry) => entry.id === bill.possibleDuplicateId);
    const notice = duplicate
      ? `<p class="notice warning">可能与「${escape(duplicate.merchant || '已记账单')} ${money(duplicate.amount)}」重复。</p>`
      : bill.needsReview ? '<p class="notice warning">请核对账单并补充关联原单。</p>' : '';
    const duplicateControls = duplicate ? select('重复处理', 'duplicateResolution', [
      ['', '保留待核对'], ...(bill.canLinkExisting ? [['link','关联已有流水']] : []), ['separate', '确认为独立交易']
    ]) : '';
    show('识别到新账单', `${notice}${form('editBill', entryFields(model, bill) + duplicateControls, '保存并确认入账')}${button('dismissBill', '取消这笔账单', 'text-button', bill.id)}`, { id:bill.id, bill });
    updatePreview();
  }

  function importSheet() {
    show('导入微信账单', form('import', `<p class="intro">选择从微信账单导出的 CSV，识别后逐笔核对。账单文件仅在当前浏览器处理。</p>${field('选择账单文件', 'file', 'file', '', 'accept=".csv,.txt,text/csv,text/plain" required')}`, '识别账单'));
  }

  function eventSheet(model) {
    show('识别账单', form('eventBill', `<p class="intro">录入一笔已发生的支付结果，体验识别与确认。确认前不会计入账本。</p>${model.membership.tier === 'pro' ? select('识别来源','source',[['wechat','微信'],['alipay','支付宝']]) : ''}${entryFields(model, {date:core.today()})}
      ${field('来源交易号（选填）', 'sourceId', 'text', '', 'maxlength="120"')}`, '查看识别结果'));
    updatePreview();
  }

  function purchaseSheet(model, previous = null) {
    if (!model.plan) { planSheet(model); return; }
    const fields = `<p class="intro">填入拟支付金额，先看付完还能花多少。</p>
      ${field('想买什么', 'title', 'text', previous?.title ?? '', 'maxlength="44" required')}
      ${amountField('拟支付金额（元）', 'amount', previous?.amount)}
      ${checkoutOptions(model, previous?.itemId)}
      ${select('分类', 'category', [['','选择分类'], ...categories.filter((category) => category !== '房租').map((category) => [category,category])], previous?.category)}
      <div data-preview aria-live="polite"></div>
      ${textarea('为什么想买', 'reason', previous?.reason ?? '', false)}
      ${field('备选方案（选填）', 'alternative','text',previous?.alternative ?? '','maxlength="100"')}
      <p class="subtle">提交后队友可见用途、金额、理由和备选方案。</p>`;
    const saved = previous && Object.hasOwn(previous, 'ready');
    const controls = `<div class="actions">${button('deferPurchase', '下次发薪再看', 'secondary')}${saved ? button('discardDeferred', '移除待复核', 'text-button', previous.id) : ''}</div>`;
    show(saved ? '重新试算' : previous ? '修改并重新申请' : '试算计划外支出',
      form('requestPurchase', fields, previous && !saved ? '重新发给小队' : '发给小队同意') + controls,
      {requestId:previous?.id});
    updatePreview();
  }

  function requestSheet(model, request) {
    const voting = request.canVote ? form('vote', `${select('你的意见', 'choice', [['approve','同意'],['decline','不同意']])}${textarea('留言（选填）','note')}`, '提交意见') : '';
    const own = model.profile?.id === request.actorId;
    const status = requestStates[request.status] || request.status;
    const votes = request.votes?.length ? ledger(request.votes.map((vote) =>
      row({title:vote.name, note:vote.note, amount:vote.choice === 'approve' ? '同意' : '不同意'})).join('')) : '';
    show('支出申请', `<div class="hero"><p class="eyeline">${escape(status)}</p><h2 class="setup-title">${escape(request.title)}</h2><strong class="money">${money(request.amount)}</strong><p class="subtle">${escape(request.authorName)} · ${request.approvals} / ${request.required} 同意</p></div>
      ${request.reason ? `<p class="intro">${escape(request.reason)}</p>` : ''}${request.alternative ? `<p class="subtle">备选 · ${escape(request.alternative)}</p>` : ''}${votes}${voting}
      ${own && ['pending','approved','expired','rejected'].includes(request.status) ? `<div class="actions">${button('editRequest', '修改并重新申请', 'secondary', request.id)}${request.status === 'pending' ? button('withdrawRequest', '撤回申请', 'text-button', request.id) : ''}</div>` : ''}
      ${own && request.status === 'approved' ? `<div class="actions">${button('recordPurchase', '登记实际付款', 'primary', request.id)}${button('linkPurchase', '关联已记账单', 'secondary', request.id)}</div>` : ''}`, {id:request.id, request});
  }

  function inviteSheet(invite) {
    const url = new URL(location.href);
    url.searchParams.set('invite', invite);
    url.hash = 'team';
    show('邀请好友', `<p class="intro">在当前浏览器用另一个标签页打开邀请链接，可用独立账本加入。</p><label class="field"><span>邀请链接</span><input id="invite-link" value="${escape(url.href)}" readonly></label><div class="actions">${button('copyInvite', '复制邀请', 'wechat')}${navigator.share ? button('shareInvite','分享邀请','wechat') : ''}<a class="secondary" href="${escape(url.href)}" target="_blank" rel="noopener">打开邀请卡</a></div>`, {url:url.href});
  }

  function updatePreview() {
    const activeForm = sheetBody.querySelector('form');
    if (!activeForm) return;
    const data = new FormData(activeForm);
    const type = data.get('type');
    const credit = activeForm.querySelector('[data-credit-field]');
    const refund = activeForm.querySelector('[data-refund-field]');
    if (credit) credit.hidden = type !== 'credit';
    if (refund) refund.hidden = type !== 'refund';
    for (const item of activeForm.querySelectorAll('[data-plan-item]')) {
      item.querySelector('[data-item-due]').hidden = !isRequired({ kind:item.querySelector('[name=itemKind]').value });
    }
    if (activeForm.dataset.form === 'confirmBills') {
      const count = data.getAll('bill').length;
      const submit = activeForm.querySelector('[type=submit]');
      submit.textContent = '确认入账 · ' + count + ' 笔';
      submit.disabled = !count;
    }
    const preview = sheetBody.querySelector('[data-preview]');
    if (!preview) return;
    const submit = activeForm.querySelector('[type=submit]');
    try {
      const amount = cents(data.get('amount'));
      if (activeForm.dataset.form === 'salary') {
        const result = core.previewSalary(state, actorId, amount, data.get('date'));
        if (!result || result.error) throw new Error(result?.error);
        const difference = result.difference;
        const gap = result.shortfall ?? 0;
        const targets = result.rows.filter((item) => item.gap > 0).map((item) => `${escape(item.name)}少留 ${money(item.gap)}`).join('，');
        const summary = result.rows.length ? (gap ? '还有 ' + money(gap) + ' 未留足' : '计划内款项已留足')
          : '本次工资 ' + money(result.unassigned) + ' 尚未分配';
        preview.innerHTML = `${result.expected > 0 ? `<p class="subtle">实收${difference === 0 ? '与预计一致' : (difference < 0 ? '比预计少 ' : '比预计多 ') + money(Math.abs(difference))}</p>` : ''}
          <div class="notice ${gap > 0 ? 'warning' : 'positive'}"><strong>${summary}</strong>${targets ? `<p>${targets}</p>` : ''}</div>
          ${result.available < 0 ? `<p class="notice warning">扣除到期款及预留后，现金还差 ${money(-result.available)}。</p>` : ''}
          ${result.rows.length ? ledger(result.rows.map((item) => row({title:item.name, note:'计划 ' + money(item.target), amount:money(item.reserved), meta:'预留'})).join('')) : ''}`;
        submit.disabled = false;
      } else if (activeForm.dataset.form === 'requestPurchase') {
        const result = core.purchaseImpact(state, actorId, {amount,category:data.get('category'),itemId:data.get('itemId') || undefined});
        const remaining = result.remaining;
        const rule = { unconfigured:'未设置该项预算，可按计划外支出请队友同意。',
          exceeded:'超过该项预算，需要队友同意。', within:'这笔金额在该项预算内。' };
        preview.innerHTML = `<p class="notice ${result.fundingGap > 0 ? 'warning' : ''}"><strong>${result.fundingGap > 0 ? '资金缺口 ' + money(result.fundingGap) : '买完预计剩 ' + money(remaining)}</strong><br>${rule[result.budgetStatus]}</p>
          ${result.needsCashReview ? '<p class="subtle">试算只使用已记录的现金和应付款。发薪或到期信息待核对。</p>' : ''}`;
        submit.disabled = (!result.requiresApproval && !modalContext.requestId) || result.fundingGap > 0;
      }
    } catch (error) {
      preview.innerHTML = `<p class="subtle">${escape(error.message || '填写有效金额后查看计算结果。')}</p>`;
      submit.disabled = true;
    }
  }

  function balanceSheet(model) {
    const {budget,home} = model;
    show('余额明细', `<div class="hero"><p class="eyeline">${home.canEstimate ? '按已记录估算可花' : '账本现金'}</p><strong class="money">${money(home.canEstimate ? budget.free : budget.cash)}</strong>
      ${!home.canEstimate ? '<p class="subtle">核对发薪时间和实收后，再更新发薪前估算。</p>' : ''}</div>` +
      ledger(row({title:'账本现金',amount:money(budget.cash)}) +
        row({title:'尚未使用的预留',amount:money(-budget.reserved)}) +
        row({title:'发薪前应付未获预留',amount:money(-budget.uncovered)})) +
      (budget.earlyBills?.length ? section('发薪前必付', ledger(budget.earlyBills.map((item) => row({
        title:item.name, note:dateLabel(item.due), amount:money(item.gap), meta:'尚需留出'
      })).join(''))) : ''));
  }

  function dueBillsSheet(model) {
    const { budget } = model;
    show('查看待付', `<p class="notice warning">按已记录的到期款计算，现金还差 ${money(budget.shortfall)}。</p>` +
      ledger(budget.earlyBills.map((item) => budgetRow(item, true)).join('')));
  }

  function allocationSheet(model) {
    const { budget, salary } = model;
    if (!salary) { salarySheet(model); return; }
    const short = budget.rows.filter(({ gap }) => gap > 0);
    const summary = short.length ? `<p class="notice warning">本期计划少留 ${money(budget.allocationGap)}。</p>` :
      `<p class="notice positive">${budget.rows.length ? '已配置的预算已留足。' : '本次工资尚未分配。'}</p>`;
    show('工资分配', `<p class="intro">本期实收 ${money(salary.amount)}${salary.unassigned ? ' · 尚未分配 ' + money(salary.unassigned) : ''}</p>` + summary +
      (short.length ? ledger(short.map((item) => row({ title:item.name, note:item.due ? dateLabel(item.due) + ' 到期' : '',
        amount:money(item.gap), meta:'还未留足', action:'budgetItem', key:item.id })).join('')) : '') +
      `<div class="actions">${button('salary','更正实收并重新分配','secondary')}<a class="text-button" href="#budget">预算详情</a></div>`);
  }

  function budgetItemSheet(model, item) {
    const [ , label] = kinds[item.kind] ?? kinds.daily;
    const type = item.kind === 'debt' ? 'repayment' : ['saving','invest'].includes(item.kind) ? 'transfer' : 'expense';
    const manage = currentPage === 'budget' && !item.carried && !item.stopped && !item.credit;
    show(item.name, `<p class="intro">${item.due ? '到期日 · ' + escape(dateLabel(item.due)) : ''}</p>` +
      ledger(row({title:'计划', amount:money(item.target)}) + row({title:'已记账', amount:money(item.used)}) +
        row({title:'已留款', amount:money(item.reserved)}) + row({title:label, amount:money(['debt','bill'].includes(item.kind) ? Math.max(0,item.target - item.used) : item.available)})) +
      `<div class="actions">${button('entry','记一笔','primary',item.id)}${manage ? button('plan','编辑预算项目') +
        button('stopItem','停用','text-button',item.id) : '<a class="text-button" href="#budget">预算详情</a>'}</div>`,
      { entry:{type,itemId:item.id,merchant:item.name} });
  }

  function entryDetail(model, entry) {
    if (entry.type === 'salary' && entry.id === model.salary?.id) { salarySheet(model); return; }
    show('流水详情', `<div class="hero"><p class="eyeline">${escape(transactionTypes[entry.type])}</p><h2 class="setup-title">${escape(entry.merchant || '交易记录')}</h2><strong class="money">${money(entry.amount)}</strong><p class="subtle">${escape(dateLabel(entry.date))} ${escape(entry.time || '')}</p></div>
      ${ledger(row({title:'分类', amount:entry.category || '未分类'}) + row({title:'来源', amount:billSources[entry.source] || '手工记录'}))}
      ${entry.notes ? `<p class="notice">${escape(entry.notes)}</p>` : ''}
      ${entry.type !== 'salary' ? `<div class="actions">${button('editEntry','更正流水','primary',entry.id)}${entry.requestId ? '' : button('removeConfirm','删除记录','text-button',entry.id)}</div>` : ''}`, {entry});
  }

  function memberOffer(model) {
    const {membership} = model;
    const pro = membership.tier === 'pro';
    show(pro ? '会员管理' : 'PayDing Pro', `<div class="hero"><p class="eyeline">下月预计价</p><strong class="money">${money(membership.nextPrice)}</strong><p class="subtle">连续记账可减免下月会员费。</p></div><p class="intro">Pro 可查看分类复盘，使用本地支付宝账单事件来源。</p><div class="actions">${button(pro ? 'free' : 'pro', pro ? '切换为免费版' : '使用 Pro 方案', 'primary block')}</div><p class="subtle">此操作在本机更新权益状态。</p>`);
  }

  function stopItemSheet(item) {
    const message = isRequired(item) && item.outstanding > 0
      ? '停止下期续用。本笔仍待付 ' + money(item.outstanding) +
        (item.due ? '，原到期日 ' + dateLabel(item.due) : '，到期日待补充') + '。已有预留继续保留。'
      : '停止使用此项目，释放未用预留 ' + money(item.reserved) + '。已记流水继续保留。';
    show('停用「' + item.name + '」', form('stopItem', `<p class="intro">${escape(message)}</p>`, '确认停用'), { id:item.id });
  }

  function addPlanItem(item, focus = true) {
    const list = sheetBody.querySelector('[data-plan-items]');
    list.insertAdjacentHTML('beforeend', planItem(item));
    if (focus) list.lastElementChild.querySelector('[name=itemName]').focus();
  }

  const handlers = {
    close, plan:(_,__,model) => planSheet(model),
    settings:(_,__,model) => planSheet(model,'settings'),
    nextCycle:(_,__,model) => planSheet(model,'cycle'),
    balance:(_,__,model) => balanceSheet(model),
    dueBills:(_,__,model) => dueBillsSheet(model),
    allocation:(_,__,model) => allocationSheet(model),
    salary:(_,__,model) => salarySheet(model),
    budgetItem:(key,_,model) => budgetItemSheet(model,model.budget.rows.find((item) => item.id === key)),
    stopItem:(key,_,model) => stopItemSheet(model.budget.rows.find((item) => item.id === key)),
    historyCycle:(key,_,model) => {
      const historical = model.history.find(({ plan }) => plan.id === key);
      if (!historical) return;
      const { plan, salary, rows } = historical;
      show(dateLabel(plan.payday) + ' 发薪周期',
        `<p class="intro">${salary ? '实际工资 ' + money(salary.amount) : '此周期未确认工资'}。以下是周期结束时的预算记录。</p>` +
        (rows.length ? ledger(rows.map((item) => budgetRow(item)).join('')) : empty('此周期没有预算项目')));
    },
    entry:(key,_,model) => {
      const item = model.budget.rows.find((entry) => entry.id === key);
      const entry = item ? {itemId:item.id,merchant:item.name,type:['saving','invest'].includes(item.kind) ? 'transfer' : 'expense'} : undefined;
      entrySheet(model,null,{entry});
    },
    entryDetail:(key,_,model) => entryDetail(model,model.entries.find((entry) => entry.id === key)),
    editEntry:(key,_,model) => entrySheet(model,model.entries.find((entry) => entry.id === key)),
    removeConfirm:key => show('删除这笔记录', form('removeEntry','<p class="intro">删除后会重新计算本期预算和连续记账。</p>','删除记录'), {id:key}),
    import:importSheet, eventBill:(_,__,model) => eventSheet(model),
    reviewBills:(_,__,model) => reviewSheet(model),
    myVotes:(_,__,model) => {
      const needsVote = model.team?.requests.filter(({ canVote }) => canVote) ?? [];
      show('待你表态', needsVote.length ? ledger(needsVote.map(requestRow).join('')) : empty('暂时没有需要你表态的申请'));
    },
    billDetail:(key,_,model) => billSheet(model,model.bills.find((bill) => bill.id === key)),
    dismissBill:key => { apply('dismissBill',{id:key}); close(); render(); showNotice('已取消待确认账单'); },
    purchase:(_,__,model) => purchaseSheet(model),
    reviewDeferred:(key,_,model) => purchaseSheet(model, model.deferredPurchases.find((purchase) => purchase.id === key)),
    deferPurchase:() => {
      const data = new FormData(sheetBody.querySelector('form'));
      apply('deferPurchase', {id:modalContext.requestId ?? id(), title:data.get('title'),
        amount:cents(data.get('amount')), itemId:data.get('itemId'), category:data.get('category'),
        reason:data.get('reason'), alternative:data.get('alternative')});
      close(); render(); showNotice('已保存，下次发薪后再看');
    },
    discardDeferred:key => {
      apply('discardDeferred', {id:key}); close(); render(); showNotice('已移除待复核事项');
    },
    createTeam:() => show('创建攒钱小队', form('createTeam',field('小队名称','name','text','','maxlength="20" required'), '创建小队')),
    joinTeam:(key,_,model) => show('接受小队邀请',form('joinTeam',field('你在小队里的名字','name','text',model.profile?.name ?? '', 'maxlength="20" required'), '加入小队'), {inviteId:key}),
    pasteInvite:() => show('加入小队',form('pasteInvite',field('邀请链接','url','url','','required'),'打开邀请')),
    invite:() => { const key = id(); apply('createInvite',{id:key}); inviteSheet(key); },
    copyInvite:async () => { await navigator.clipboard.writeText(modalContext.url); showNotice('已复制邀请链接'); },
    shareInvite:async () => { await navigator.share({title:'PayDing 攒钱小队邀请',url:modalContext.url}); },
    request:(key,_,model) => requestSheet(model,model.team.requests.find((request) => request.id === key)),
    editRequest:(key,_,model) => purchaseSheet(model,model.team.requests.find((request) => request.id === key)),
    withdrawRequest:key => { apply('withdrawRequest',{id:key}); close(); render(); showNotice('申请已撤回'); },
    recordPurchase:(key,_,model) => {
      const request = model.team.requests.find((item) => item.id === key);
      show('登记实际付款', form('recordPurchase', amountField('实付金额（元）','amount',request.amount) +
        field('付款日期','date','date',core.today(),'required') +
        field('用途','merchant','text',request.title,'maxlength="50"'), '保存实际付款'), { id:key, request });
    },
    linkPurchase:(key,_,model) => {
      const records = model.entries.filter((entry) => entry.type === 'expense');
      const selected = select('选择对应流水','entryId',records.map((entry) => [entry.id, (entry.merchant || '支出') + ' · ' + dateLabel(entry.date) + ' · ' + money(entry.amount)]));
      show('关联已记账单', records.length ? form('linkPurchase',selected,'关联账单') : empty('没有可关联的支出','先在账单中确认或记录该笔支出。'), {id:key});
    },
    noSpend:() => { activate(); apply('markNoSpend',{date:core.today()}); render(); showNotice('今天已完成记录'); },
    membership:(_,__,model) => memberOffer(model),
    pro:() => { activate(); apply('changeMembership',{tier:'pro'}); close(); render(); showNotice('Pro 权益已更新'); },
    free:() => { apply('changeMembership',{tier:'free'}); close(); render(); showNotice('已切换为免费版'); },
    reviewSpending:(_,__,model) => {
      const totals = Object.create(null);
      for (const entry of model.entries) {
        if (entry.type === 'expense') totals[entry.category || '未分类'] = (totals[entry.category || '未分类'] ?? 0) + entry.amount;
      }
      show('分类复盘', Object.keys(totals).length ? ledger(Object.entries(totals).sort((a,b)=>b[1]-a[1]).map(([label,total]) => row({title:label,amount:money(total)})).join('')) : empty('还没有可以复盘的支出'));
    },
    addItem:() => addPlanItem(),
    presetItem:key => addPlanItem(suggestions[key]),
    removeItem:(_,source) => {
      const item = source.closest('[data-plan-item]');
      const renew = [...sheetBody.querySelectorAll('[data-renew-item]')].find((checkbox) => checkbox.value === item.dataset.fromItem);
      if (renew) renew.checked = false;
      item.remove();
      (renew ?? sheetBody.querySelector('[data-action=addItem]'))?.focus();
    },
    moveItem:(_,source) => {
      const item = source.closest('[data-plan-item]');
      if (item.previousElementSibling) item.previousElementSibling.before(item);
    }
  };

  function readItems(formElement) {
    return [...formElement.querySelectorAll('[data-plan-item]')].map((item) => {
      const get = (name) => item.querySelector(`[name=${name}]`).value;
      const kind = get('itemKind');
      if (!kind) {
        item.querySelector('[name=itemKind]').focus();
        throw new Error('请选择项目的留钱方式。');
      }
      const target = cents(get('itemTarget'),{zero:kind === 'daily'});
      return {id:item.dataset.id,name:get('itemName').trim(),kind,target,
        due:isRequired({kind}) ? get('itemDue') : '', fromItemId:item.dataset.fromItem || undefined};
    });
  }

  const submissions = {
    plan:(data, element) => {
      const mode = element.dataset.planMode;
      const current = view().plan;
      const fields = mode === 'items' ? { ...current, items:readItems(element) } : {
        opening:cents(data.get('opening'),{zero:true,label:'现金余额'}),
        expected:cents(data.get('expected'),{zero:true,label:'预计工资'}),
        payday:data.get('payday'), openingDate:data.get('openingDate'), nextPayday:data.get('nextPayday'),
        items:current?.items.filter((item) => !item.carried && !item.stopped) ?? []
      };
      activate();
      apply('savePlan',fields);
      if (mode === 'setup') navigate('home');
      return mode === 'items' ? '预算项目已保存' : '本期预算已保存';
    },
    nextCycle:(data,element) => {
      apply('startCycle',{items:readItems(element),payday:data.get('payday'),expected:cents(data.get('expected'),{zero:true})});
      return '新一期已开启';
    },
    salary:data => {
      apply('settleSalary',{amount:cents(data.get('amount')),date:data.get('date')});
      return view().budget.rows.length ? '工资已到账，已更新分配' : '工资已记入账本';
    },
    stopItem:() => { apply('stopBudgetItem',{id:modalContext.id}); return '预算项目已停用'; },
    entry:data => {
      const entry = readEntry(data);
      activate(); apply('recordEntry',{entry:{id:id(),...entry}}); return '已记一笔';
    },
    editEntry:data => {
      const changes = modalContext.linked ? Object.fromEntries(data) : readEntry(data);
      apply('editEntry',{id:modalContext.id,changes});
      return '流水已更正';
    },
    removeEntry:() => { apply('removeEntry',{id:modalContext.id}); return '已删除记录'; },
    import:async data => {
      const file = data.get('file');
      const raw = await file.arrayBuffer();
      const utf = new TextDecoder().decode(raw);
      const decoded = utf.includes('\ufffd') ? new TextDecoder('gb18030').decode(raw) : utf;
      const parsed = window.PayDingImport.readWechatCsv(decoded);
      if (!parsed.bills.length && !parsed.repeated) throw new Error('未识别到有效交易，请确认选择的是微信账单 CSV。');
      activate();
      const detected = apply('detectBills',{bills:parsed.bills.map((bill) => ({id:id(),...bill}))});
      const repeats = parsed.repeated + parsed.bills.length - detected;
      render();
      reviewSheet(view(),`识别到 ${detected} 笔新账单${repeats > 0 ? '，跳过 ' + repeats + ' 笔重复记录' : ''}${parsed.skipped ? '，跳过 ' + parsed.skipped + ' 笔无效记录' : ''}。`);
      return false;
    },
    eventBill:data => {
      const entry = readEntry(data);
      if (entry.type === 'salary') throw new Error('工资请从首页确认到账。');
      const source = data.get('source') || 'wechat';
      activate();
      const detected = apply('detectBills',{bills:[{id:id(),...entry,source,sourceId:data.get('sourceId').trim() || undefined}]});
      render();
      reviewSheet(view(),detected ? '' : '这笔交易已识别，未生成重复记录。');
      return false;
    },
    confirmBills:data => {
      const ids = data.getAll('bill');
      if (!ids.length) throw new Error('请先选择要入账的账单。');
      const result = apply('confirmBills',{ids});
      if (!result) throw new Error('暂未入账，请核对选中的账单。');
      return '已确认入账 ' + result + ' 笔';
    },
    editBill:data => {
      const key = modalContext.id;
      const changes = readEntry(data);
      const resolution = data.get('duplicateResolution');
      const existing = modalContext.bill.possibleDuplicateId;
      if (existing && !resolution) throw new Error('请选择如何处理疑似重复。');
      if (resolution === 'separate') changes.duplicateResolution = resolution;
      apply('editBill',{id:key,changes});
      const result = apply('confirmBills',{ids:[key],...(resolution === 'link' ? {linkExisting:{[key]:existing}} : {})});
      if (!result) throw new Error('账单尚未入账，请核对后重试。');
      return resolution === 'link' ? '已关联现有流水' : '账单已确认入账';
    },
    createTeam:data => { activate(); apply('createTeam',{id:id(),name:data.get('name')}); return '小队已创建'; },
    joinTeam:data => { activate(data.get('name')); apply('joinTeam',{inviteId:modalContext.inviteId}); return '已加入小队'; },
    pasteInvite:data => {
      const url = new URL(data.get('url'));
      const key = url.searchParams.get('invite');
      if (!key || !core.getInvite(state,key)) throw new Error('这个邀请在当前浏览器不可用。');
      const current = new URL(location.href);
      current.searchParams.set('invite',key); current.hash = 'team';
      history.replaceState(null,'',current);
      render(); close();
      return false;
    },
    requestPurchase:data => {
      const reason = String(data.get('reason')).trim();
      if (!reason) throw new Error('请填写申请理由。');
      apply('requestPurchase',{id:modalContext.requestId ?? id(),title:data.get('title'),amount:cents(data.get('amount')),category:data.get('category'),itemId:data.get('itemId') || undefined,reason,alternative:data.get('alternative')});
      navigate('team'); return '已发给小队表态';
    },
    vote:data => { apply('vote',{id:modalContext.id,choice:data.get('choice'),note:data.get('note')}); return '意见已提交'; },
    recordPurchase:data => {
      const request = modalContext.request;
      apply('recordPurchase',{id:modalContext.id,entry:{id:id(),type:'expense',amount:cents(data.get('amount')),date:data.get('date'),merchant:data.get('merchant'),category:request.category,itemId:request.itemId}});
      return '实际付款已记账';
    },
    linkPurchase:data => { apply('recordPurchase',{id:modalContext.id,entry:{id:data.get('entryId')}}); return '已关联实际付款'; }
  };

  document.addEventListener('click', async (event) => {
    const source = event.target.closest('button[data-action]');
    if (!source || !handlers[source.dataset.action]) return;
    try {
      refreshState();
      await handlers[source.dataset.action](source.dataset.key,source,view());
    } catch (error) {
      if (error?.name === 'AbortError') return;
      const box = sheetBody.querySelector('[data-error]');
      if (sheet.open && box) box.textContent = error.message;
      else if (sheet.open) {
        sheetBody.querySelector('.action-error')?.remove();
        const warning = document.createElement('p');
        warning.className = 'notice warning action-error';
        warning.setAttribute('role','alert');
        warning.textContent = error.message;
        sheetBody.prepend(warning);
      } else showNotice(error.message);
    }
  });

  sheetBody.addEventListener('submit', async (event) => {
    const activeForm = event.target.closest('form[data-form]');
    if (!activeForm || !submissions[activeForm.dataset.form]) return;
    event.preventDefault();
    const slot = activeForm.querySelector('[data-error]');
    const submit = activeForm.querySelector('button[type=submit]');
    const data = new FormData(activeForm);
    slot.textContent = '';
    submit.disabled = true;
    try {
      const notice = await submissions[activeForm.dataset.form](data,activeForm);
      if (notice !== false) { close(); render(); if (notice) showNotice(notice); }
    } catch (error) {
      slot.textContent = error.message;
    } finally {
      if (activeForm.isConnected) { submit.disabled = false; updatePreview(); }
    }
  });

  sheetBody.addEventListener('input',updatePreview);
  sheetBody.addEventListener('change',(event) => {
    const checkbox = event.target.closest('[data-renew-item]');
    if (checkbox) {
      if (checkbox.checked) {
        const source = view().plan.items.find(({ id }) => id === checkbox.value);
        if (source) addPlanItem({ ...source, id:id(), fromItemId:source.id, due:'' },false);
      } else {
        [...sheetBody.querySelectorAll('[data-plan-item]')].find((item) => item.dataset.fromItem === checkbox.value)?.remove();
      }
    }
    updatePreview();
  });
  sheet.addEventListener('close',() => {
    if (sheet.open) return;
    modalContext = {};
    if (restoreFocus?.isConnected) restoreFocus.focus({preventScroll:true});
    else main.focus({preventScroll:true});
  });
  window.addEventListener('hashchange',() => {
    close(); render(); window.scrollTo(0,0); main.focus({preventScroll:true});
  });
  window.addEventListener('storage',(event) => {
    if (event.key === storageKey) { refreshState(); render(); }
  });

  render();
})();
