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
  const wechatDemoKey = 'payding.wechat-demo.enabled';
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
    utilities: { name:'水电物业', kind:'bill' },
    credit: { name:'信用卡/花呗', kind:'debt' },
    loan: { name:'贷款', kind:'debt' },
    saving: { name:'储蓄', kind:'saving' },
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
    deferred:'下次发薪再看', planned:'已加入预算', recorded:'已购买', abandoned:'已放弃', purchaseExpired:'购买确认已过期'
  };
  let state = readState();
  let actorId = readStorage('sessionStorage', actorKey) ?? (inviteId() ? null : readStorage('localStorage', primaryActorKey));
  let currentPage = 'home';
  let modalContext = {};
  let restoreFocus;
  let toastTimer;
  let lastQuickEntryId;
  let planFlowOrigin = 'home';
  let memoryState = false;
  const onboardingKey = 'payding.onboarding.v1';
  let onboarding;
  try { onboarding = JSON.parse(localStorage.getItem(onboardingKey) || 'null'); } catch { onboarding = null; }
  if (!onboarding) onboarding = {step:0, opening:'', paydayDay:'', expected:'', irregular:false, fixed:[], credit:[], fixedStatus:'unknown', creditStatus:'unknown', done:false};
  function persistOnboarding() { localStorage.setItem(onboardingKey, JSON.stringify(onboarding)); }
  function validObAmount(value, zero = false) { try { return value !== '' && cents(value,{zero}) >= (zero ? 0 : 1); } catch { return false; } }
  function onboardingFinish() {
    activate();
    const convert = list => list.filter(x => x.name.trim() && validObAmount(x.amount)).map(x => ({id:x.id,name:x.name,kind:x.kind,target:cents(x.amount),due:x.due || '',monthly:!!x.monthly, ...(x.monthly && x.due ? {repeatDay:Number(x.due.slice(-2))}: {})}));
    const payday = onboarding.irregular ? null : onboarding.paydayDay;
    const fixed=convert(onboarding.fixed), credit=convert(onboarding.credit);
    apply('completeOnboarding',{opening:validObAmount(onboarding.opening,true) ? cents(onboarding.opening,{zero:true}) : null,paydayDay:payday && payday !== 'monthEnd' ? Number(payday) : null,monthEnd:payday === 'monthEnd',irregular:onboarding.irregular,expected:validObAmount(onboarding.expected,true) ? cents(onboarding.expected,{zero:true}) : null,fixedStatus:fixed.length === onboarding.fixed.length && fixed.length ? 'known' : onboarding.fixed.length ? 'unknown' : onboarding.fixedStatus,creditStatus:credit.length === onboarding.credit.length && credit.length ? 'known' : onboarding.credit.length ? 'unknown' : onboarding.creditStatus,items:[...fixed,...credit]});
    onboarding.done = true; persistOnboarding(); document.body.classList.remove('onboarding-active'); location.hash = inviteId() ? '#team' : '#home'; render();
    showNotice('已开启 7 天免费体验，期间可使用全部功能。');
  }
  function onboardingRender() {
    document.body.classList.add('onboarding-active');
    const s=onboarding.step, titles=['现在手头还有多少钱？','你的工资通常什么时候到账？','每个月有哪些固定开销？','有哪些信用账单需要还？'], hints=['包括微信、支付宝和银行卡里可用于生活的钱。','了解你的发薪节奏，帮你安排接下来的生活。','提前留好必须花的钱，日常消费更安心。','提前为信用还款留好钱，避免影响日常生活。'];
    const moneyInput=(name,value)=>`<label class="ob-amount"><span>¥</span><input aria-label="${name === 'opening' ? '当前资金' : '预计到手工资'}" name="${name}" inputmode="decimal" placeholder="0.00" value="${escape(value)}"></label>`;
    let content=s===0 ? `${moneyInput('opening',onboarding.opening)}<p class="ob-note">不包含信用额度和已经单独存起来的钱。</p>` : s===1 ? `<label class="ob-field">每月发薪日<select name="paydayDay"><option value="">选择发薪日</option>${Array.from({length:31},(_,i)=>`<option value="${i+1}" ${onboarding.paydayDay===String(i+1)?'selected':''}>每月 ${i+1} 日</option>`).join('')}<option value="monthEnd" ${onboarding.paydayDay==='monthEnd'?'selected':''}>月末</option></select></label><label class="ob-field">预计到手工资</label>${moneyInput('expected',onboarding.expected)}<label class="ob-check"><input type="checkbox" name="irregular" ${onboarding.irregular?'checked':''}> 我的收入不固定</label>` : '';
    if (s >= 2) {
      const key = s === 2 ? 'fixed' : 'credit';
      const names = s === 2 ? ['房租','水电燃气','物业费','通信网络','其他固定开销'] : ['花呗','京东白条','信用卡','消费贷款','其他信用还款'];
      const card = x => x.closed ? `<div class="ob-item"><strong>${escape(x.name)}</strong><p>${money(cents(x.amount))}${x.due ? " · " + escape(x.due) : " · 日期待补"}</p><button type="button" class="text-button" data-ob-edit="${escape(x.id)}">编辑</button><button type="button" class="text-button" data-ob-remove="${escape(x.id)}">移除</button></div>` : `<div class="ob-item" data-ob-id="${escape(x.id)}"><label>项目名称<input data-ob-field="name" value="${escape(x.name)}" placeholder="填写名称"></label><label>${s===2?'每月支出金额':'本期待还金额'}<input inputmode="decimal" data-ob-field="amount" placeholder="0.00" value="${escape(x.amount)}"></label><label>下次${s===2?'付款':'还款'}日期（选填）<input type="date" data-ob-field="due" value="${escape(x.due)}"></label>${s===3 && x.name.includes('贷款') ? `<label class="ob-check"><input type="checkbox" data-ob-field="monthly" ${x.monthly?'checked':''}> 每月重复</label>` : ''}<button type="button" class="text-button" data-ob-done="${escape(x.id)}">完成</button><button type="button" class="text-button" data-ob-remove="${escape(x.id)}">移除</button></div>`;
      content = `<div class="ob-list">${names.map(n => `<div><button type="button" class="ob-add" data-ob-add="${escape(n)}"><span>＋</span>${escape(n)}<b>添加</b></button>${onboarding[key].filter(x => x.template === n || (!x.template && x.name === n)).map(card).join('')}</div>`).join('')}<button type="button" class="ob-add" data-ob-add="">＋ 自定义${s===2?'固定开销':'信用还款'}</button>${onboarding[key].filter(x => x.template === '' || (!x.template && !names.includes(x.name))).map(card).join('')}</div>`;
      content += `<p class="ob-total" ${onboarding[key].some(x => validObAmount(x.amount)) ? '' : 'hidden'}>${s===2?'每月固定开销合计':'本期信用还款合计'}　<span>¥0.00</span></p>`;
    }
    main.innerHTML=`<div class="ob-top">${s?'<button type="button" data-ob="back" class="ob-back" aria-label="返回上一步">‹</button>':'<strong class="ob-brand">PayDing</strong>'}<button type="button" data-ob="skipAll" class="ob-skip">跳过引导</button></div><div class="ob-progress" aria-label="第 ${s+1} 步，共 4 步">${[0,1,2,3].map(i=>`<i class="${i<=s?'active':''}"></i>`).join('')}</div><section class="ob-content"><h1>${titles[s]}</h1><p class="ob-hint">${hints[s]}</p>${content}<p class="ob-error" role="alert"></p></section><div class="ob-footer"><button type="button" data-ob="next" class="primary block">${s===3?'进入 PayDing':'继续'}</button>${s>=2?`<button type="button" data-ob="none" class="ob-secondary">没有${s===2?'固定开销':'信用还款'}</button>`:''}<button type="button" data-ob="skip" class="ob-secondary">暂时跳过</button></div>`;
    updateObTotal();
  }
  function updateObTotal() { const output=main.querySelector('.ob-total'); if(!output) return; const items=onboarding[onboarding.step===2?'fixed':'credit']; const valid=items.filter(x=>validObAmount(x.amount)); output.hidden=!valid.length; output.querySelector('span').textContent=money(valid.reduce((sum,x)=>sum+cents(x.amount),0)); }
  function onboardingNeeded() { return !onboarding.done && !view().plan && (!inviteId() || !!view().team) && (!actorId || !!readStorage('localStorage', onboardingKey)); }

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
    return Object.hasOwn(pageNames, hash) ? hash : inviteId() ? 'team' : 'home';
  }

  function navigate(page) {
    if (location.hash !== '#' + page) location.hash = page;
    else render();
  }

  function showNotice(text) {
    clearTimeout(toastTimer);
    message.textContent = text;
    if (lastQuickEntryId && text === '已记一笔') message.insertAdjacentHTML('beforeend', ` ${button('undoQuick','撤销','text-button')}`);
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

  function salaryPlanDiscard() {
    const salaryForm=sheetBody.querySelector('form[data-form="salaryPlan"]');
    return !salaryForm || salaryForm.dataset.dirty !== 'true' || window.confirm('工资计划尚未保存，确定放弃修改吗？');
  }
  function close() {
    if (sheet.open && salaryPlanDiscard()) sheet.close();
  }

  function checkoutOptions(model, selected) {
    return select('对应日常预算', 'itemId', [['', '按分类匹配'], ...model.budget.rows.filter((item) => item.kind === 'daily').map((item) => [item.id, item.name])], selected);
  }

  function isRequired(item) {
    return item.kind === 'debt' || item.kind === 'bill';
  }

  function budgetRow(item, interactive = false) {
    const required = isRequired(item);
    const face = required ? item.outstanding : item.actualReserved;
    const note = [item.carried ? '上期未付' : '', item.due ? dateLabel(item.due) + ' 到期' :
      required && item.outstanding ? '到期日待补' : '', item.stopped ? '已停止续用' : ''].filter(Boolean).join(' · ');
    const meta = required ? (face ? '待付' : '已付清') : item.kind === 'daily' ? '剩余' : '已预留';
    return row({ title:item.name, note, amount:typeof face === 'number' ? money(face) : '待计算', meta, action:interactive ? 'budgetItem' : '', key:item.id });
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
    if (!model.plan) return heading('首页', '') +
      `<div class="home-welcome"><p class="home-welcome-kicker">PAYDAY, YOUR WAY</p><h2>从下一次发薪开始，<br>安排好每一笔钱。</h2><p>记录收入，安排想留给生活和目标的钱。</p></div>
      <section class="home-start-card home-start-salary" aria-labelledby="home-salary-title"><div class="home-start-heading"><span class="home-start-icon" aria-hidden="true">薪</span><div><p class="home-start-label">收入计划</p><h2 id="home-salary-title">工资</h2></div></div><p class="intro">设置发薪时间和预计工资，到账后再确认实收。</p>${button('plan', '设置工资', 'primary block', 'salary')}</section>
      <section class="home-start-card" aria-labelledby="home-budget-title"><div class="home-start-heading"><span class="home-start-icon home-start-icon-budget" aria-hidden="true">计</span><div><p class="home-start-label">用钱计划</p><h2 id="home-budget-title">计划</h2></div></div><p class="intro">为账单、日常花销和目标留出计划。</p>${button('plan', '设置计划', 'secondary block', 'budget')}</section>`;
    const {budget, home, salary, plan} = model;
    const incomplete = plan.openingKnown === false || plan.fixedStatus === 'unknown' || plan.creditStatus === 'unknown' || budget.rows.some(item => isRequired(item) && item.outstanding > 0 && !item.due);
    const hidden = readStorage('localStorage','payding.hideAmounts') === '1';
    const amount = n => hidden ? '••••' : money(n);
    const scheduled = home.scheduledPayday;
    const days = scheduled ? Math.round((Date.parse(scheduled+'T00:00:00Z')-Date.parse(core.today()+'T00:00:00Z'))/86400000) : NaN;
    const timing = Number.isFinite(days) && days>0 ? `距下次发薪 ${days} 天 · 日均约 ${incomplete?'待计算':amount(Math.floor(budget.discretionary/days))}` : days===0 ? '今天发薪' : '';
    const wageHint = salary ? '实际到账 '+amount(salary.amount) : days===0 ? '今日预计发薪' : Number.isFinite(days)&&days<0 ? '本期工资待确认' : plan.expected ? '预计 '+amount(plan.expected) : '预计金额待补充';
    const groups = [['bill','固定开销'],['debt','信用还款'],['saving','储蓄'],['invest','定投'],['daily','消费预算']];
    const rows = groups.map(([kind,name])=>{const items=budget.rows.filter(item=>item.kind===kind); if(!items.length)return ''; const total=items.reduce((sum,item)=>sum+(kind==='daily'?Math.max(0,item.target-item.used):item.outstanding),0); const pending=items.filter(item=>item.outstanding>0).length;return `<button type="button" class="home-plan-row" data-action="managePlans" data-key="${kind}"><span><strong>${name}</strong><small>${pending ? pending+'项待处理' : '已完成'}</small></span><b>${amount(total)} ›</b></button>`}).join('');
    const wageNote = plan.irregular ? '收入不固定' : plan.monthEnd ? '每月最后一天发薪' : plan.paydayDay ? `每月${plan.paydayDay}日发薪` : plan.payday ? `预计 ${dateLabel(plan.payday)} 发薪` : '发薪日待设置';
    const wageAmount = plan.expectedKnown === false ? '待设置' : (plan.expected || plan.expectedKnown ? amount(plan.expected) : '去设置');
    const wageRow = `<button type="button" class="home-plan-row" data-action="salaryPlan"><span><strong>工资</strong><small>${escape(wageNote)} · 预计到账</small></span><b>${wageAmount} ›</b></button>`;
    const upcoming=budget.rows.filter(item=>isRequired(item)&&item.outstanding>0&&item.due&&Math.round((Date.parse(item.due+'T00:00:00Z')-Date.parse(core.today()+'T00:00:00Z'))/86400000)<=7).sort((a,b)=>a.due.localeCompare(b.due));
    return `<section class="hero home-dashboard"><div class="home-balance-head"><h1 class="eyeline">本期可自由支配</h1>${button('toggleAmounts',hidden?'显示金额':'隐藏金额','text-button')}</div><strong class="money">${incomplete?'待计算':amount(budget.discretionary)}</strong>${timing?`<p class="intro">${timing}</p>`:`<div>${button('settings','补充发薪日','text-button')}</div>`}${incomplete?'<p class="subtle">根据已填写信息尚不能准确计算，请补充资金和计划。</p>':''}<div class="hero-foot"><span class="subtle">账本现金 ${plan.openingKnown===false?'待填写':amount(budget.cash)}</span>${button('balance','余额明细 ›','text-button')}</div>${!incomplete&&budget.planShortfall>0?`<p class="warning dashboard-shortfall">本期计划还差 ${amount(budget.planShortfall)}</p>`:''}</section>
      <div class="home-shortcuts">${button('quickEntry','一句话记账','primary') }<button type="button" class="home-salary ${!salary && Number.isFinite(days)&&days<=0?'urgent':''}" data-action="salary"><strong>${salary?'本期工资':'确认工资到账'}</strong><small>${wageHint}</small></button></div>` +
      (plan.fixedStatus==='unknown'||plan.creditStatus==='unknown'?`<div class="notice">资金信息尚未完整。${button('settings','补充资金','text-button')}${plan.fixedStatus==='unknown'?button('confirmInfo','固定开销已确认','text-button','fixedStatus'):''}${plan.creditStatus==='unknown'?button('confirmInfo','信用还款已确认','text-button','creditStatus'):''}</div>`:'') +
      section('资金计划', `<div class="home-plan-card">${wageRow}${rows}${button('addArrangement','＋ 添加计划','text-button')}</div>`, button('managePlans','管理计划 ›','text-button')) +
      (upcoming.length ? section('即将到期',ledger(upcoming.slice(0,3).map(item=>row({title:item.name,note:(item.due < core.today() ? '已逾期' : item.due === core.today() ? '今天到期' : '距到期 '+Math.round((Date.parse(item.due+'T00:00:00Z')-Date.parse(core.today()+'T00:00:00Z'))/86400000)+' 天')+' · 待付',amount:amount(item.outstanding),action:'budgetItem',key:item.id})).join('')),upcoming.length>3?button('managePlans','全部 ›','text-button'):''):'');
  }

  function renderBudgetDetails(model) {
    if (!model.plan) return heading('计划', '', '<a class="text-button" href="#home">返回首页</a>') +
      empty('还没有开账', '', button('plan','设置本期预算','primary'));
    const { plan, salary, budget } = model;
    const carried = budget.rows.filter(({ carried }) => carried);
    const current = budget.rows.filter(({ carried }) => !carried);
    const stopped = plan.items.filter((item) => item.stopped && !budget.rows.some(({ id }) => id === item.id));
    const groups = [['固定开销', item => item.kind === 'bill'], ['信用欠款', item => item.kind === 'debt'], ['储蓄', item => item.kind === 'saving'], ['定投', item => item.kind === 'invest'], ['日常消费', item => item.kind === 'daily']];
    return heading('计划', '发薪日 ' + dateLabel(plan.payday), '<a class="text-button" href="#home">返回首页</a>') +
      section('资金与发薪', ledger(row({title:'账本现金', amount:money(budget.cash)}) +
        row({title:salary ? '本期实收' : '预计工资', amount:salary ? money(salary.amount) : plan.expected ? money(plan.expected) : '待补充'}) +
        row({title:'下期发薪日', amount:plan.nextPayday ? dateLabel(plan.nextPayday) : '待设置'})) +
        `<div class="actions">${button('settings','编辑资金与发薪日','text-button')}${button('salary',salary ? '更正实收' : '确认工资到账','text-button')}
        ${salary ? button('allocation','查看分配','text-button') : ''}${button('nextCycle','开启下一期','text-button')}</div>`) +
      section('计划项目', button('addArrangement','添加资金安排','primary block') + (current.length ? groups.map(([title, matches]) => { const items = current.filter(matches); return `<div class="plan-group"><h3>${title}</h3>${items.length ? ledger(items.map(item => budgetRow(item, true)).join('')) : '<p class="subtle">暂无项目</p>'}</div>`; }).join('')
        : empty('还没有计划项目', '按实际要付或想留的钱添加。')), button('plan','管理项目','secondary')) +
      (carried.length ? section('上期未付', ledger(carried.map((item) => budgetRow(item, true)).join(''))) : '') +
      (stopped.length ? section('已停用', ledger(stopped.map((item) => row({ title:item.name, meta:'流水保留' })).join(''))) : '') +
      section('历史周期', model.history.length ? ledger(model.history.map(({ plan:oldPlan, salary:oldSalary }) =>
        row({title:dateLabel(oldPlan.payday) + ' 发薪周期', amount:oldSalary ? money(oldSalary.amount) : '未确认工资',
          action:'historyCycle', key:oldPlan.id})).join('')) : empty('还没有结转的周期'));
  }

  function renderBills(model) {
    const bills = model.bills ?? [];
    const entries = [...(model.entries ?? [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return heading('账单', '每一笔收支，都能对回本期预算。', button('quickEntry', '一句话记账', 'primary')) +
      (bills.length ? `<section class="hero"><p class="eyeline">自动记账</p><h2 class="setup-title">${bills.length} 笔待确认</h2><p class="intro">确认后计入流水和预算。</p>${button('reviewBills', '核对账单', 'primary block')}</section>` : '') +
      `<div class="actions">${readStorage('localStorage', wechatDemoKey) === '1' ? '<button type="button" class="auto-record-setting" data-action="wechatDemoSettings"><span>微信自动记账</span><span class="auto-record-state">已开启 <span aria-hidden="true">›</span></span></button>' : button('wechatDemo', '接入微信自动记账', 'wechat block')}</div>` +
      section('收支流水', entries.length ? ledger(entries.map((entry) => {
        const positive = ['income','salary','refund'].includes(entry.type);
        const amount = positive ? '+' + money(entry.amount) : money(-entry.amount);
        const category = entry.category && !Object.hasOwn(kinds, entry.category) ? entry.category : transactionTypes[entry.type];
        const funding = ['expense','credit','repayment','transfer'].includes(entry.type)
          ? !entry.itemId ? '未关联预算' : entry.overBudget ? '超预算' : '' : '';
        return row({ title:entry.merchant || transactionTypes[entry.type] || '账单', note:[dateLabel(entry.date), category, billSources[entry.source], funding].filter(Boolean).join(' · '), glyph:positive ? '入' : '出', amount:entry.type === 'credit' ? money(entry.amount) : amount, action:'entryDetail', key:entry.id });
      }).join('')) : empty('还没有流水', readStorage('localStorage', wechatDemoKey) === '1' ? '记一笔收支后，将在这里显示。' : '手动记录第一笔收支，或接入微信自动记账。'));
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
      `<section class="team-welcome"><div class="team-avatars" aria-hidden="true"><span>你</span><span>友</span><span>♥</span></div><h2>一个人管钱，<br>一群人坚持。</h2><p>邀请你信任的消费搭子，一起守住预算，让计划之外的每一笔消费都经过认真考虑。</p><div class="team-features"><div><b>邀请好友</b><span>和信任的人组成攒钱小队</span></div><div><b>共同决策</b><span>计划外消费一起商量</span></div><div><b>相互监督</b><span>一起养成更好的消费习惯</span></div></div>${button('createTeam','创建我的小队','primary block')}<p class="team-privacy">你的工资、余额及日常账单不会自动向队友公开。</p></section>`;
    const mine=team.requests.filter(r=>r.actorId===model.profile?.id), pending=team.requests.filter(r=>r.canVote);
    const card=r=>`<article class="team-request"><button class="team-request-main" data-action="request" data-key="${escape(r.id)}"><span>${escape(r.authorName)} · ${escape(requestStates[r.status]||r.status)}</span><strong>${escape(r.title)} <b>${money(r.amount)}</b></strong><small>${escape(r.category)}${r.risk?' · '+escape(r.risk):''} · ${r.approvals}/${r.required} 支持</small>${r.reason?`<p>${escape(r.reason)}</p>`:''}</button>${r.canVote?`<div class="team-votes">${button('quickDecline','建议再想想','secondary',r.id)}${button('quickApprove','支持购买','primary',r.id)}</div>`:''}</article>`;
    const avatars=`<div class="team-members">${team.members.map(m=>`<div><span>${escape(m.name.slice(0,1))}</span><small>${m.id===model.profile?.id?'我':escape(m.name)}</small></div>`).join('')}${team.members.length<5?`<button data-action="invite"><span>＋</span><small>邀请好友</small></button>`:''}</div>`;
    const month=core.today().slice(0,7), decided=team.requests.filter(r=>r.decidedAt && core.today(r.decidedAt).startsWith(month)), abandoned=team.requests.filter(r=>r.status==='abandoned' && r.closedAt && core.today(r.closedAt).startsWith(month));
    const overview=team.members.length<2?`<section class="team-overview"><h2>邀请一位好友，开启你们的攒钱计划。</h2><p>至少两位成员即可共同决定计划外消费。</p>${button('invite','邀请好友','primary block')}</section>`:`<section class="team-overview"><div class="team-metrics"><div><span>共同消费决策</span><strong>${decided.length}次</strong></div><div><span>主动放弃的计划消费</span><strong>${money(abandoned.reduce((n,r)=>n+r.amount,0))}</strong></div></div>${button('purchase','＋ 发起消费申请','primary block')}</section>`;
    return heading(team.name,'',button('teamManage','···','text-button'))+avatars+overview+section('待我审批',pending.length?pending.map(card).join(''):'<p class="subtle">暂时没有需要你帮忙决定的消费。</p>')+section('我的申请',mine.length?mine.map(card).join(''):'<p class="subtle">还没有消费申请。</p>')+section('小队动态',team.requests.length?ledger(team.requests.slice(0,5).map(requestRow).join('')):'<p class="subtle">你们的共同决定会记录在这里。</p>')+`<p class="subtle team-prototype-note">小队互动仅在当前浏览器模拟，尚未连接微信或跨设备同步。</p>`;
  }

  function subscriptionStatus(s) {
    if (s.status === 'unknown') return '订阅状态待确认';
    if (s.status === 'trial') return `免费体验中 · 剩余 ${Math.ceil((s.end-Date.now())/86400000)} 天`;
    if (s.status === 'trialEnded') return '免费体验已结束';
    if (s.status === 'expired') return '订阅已到期';
    return `订阅有效 · ${dateLabel(s.last)}到期`;
  }
  function calendarMarkup(s) {
    if (!s.first) return '<p class="subtle">当前账本暂无订阅周期记录。</p>';
    const from=Date.parse(s.first+'T00:00:00Z'), to=Date.parse(s.last+'T00:00:00Z');
    const offset=(new Date(from).getUTCDay()+6)%7, today=core.today(), days=new Set(s.days);
    let cells=Array(offset).fill('<span></span>');
    for(let time=from; time<=to; time+=86400000) {
      const date=new Date(time).toISOString().slice(0,10), done=days.has(date);
      cells.push(`<button type="button" data-action="calendarDay" data-key="${date}" class="cal-day ${done?'done':''} ${date===today&&!done?'today':''}" ${date>today?'disabled':''} aria-label="${date}${done?' 已记录':''}">${Number(date.slice(-2))}${done?'<i>✓</i>':''}</button>`);
    }
    return `<div class="cal-range">${escape(dateLabel(s.first))} — ${escape(dateLabel(s.last))}</div><div class="cal-grid cal-week">${['一','二','三','四','五','六','日'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div>`;
  }
  function renderMe(model) {
    const s=model.subscription, name=model.profile?.name || '我的账本', unknown=s.status==='unknown';
    const trial=s.kind==='trial', thresholds=trial?[7]:[7,14,21,28];
    const next=thresholds.find(d=>d>s.longestStreak), remaining=s.last ? Math.max(0,Math.ceil((Date.parse(s.last+'T00:00:00Z')-Date.parse(core.today()+'T00:00:00Z'))/86400000)) : 0;
    const needed=next ? next-s.currentStreak : 0;
    const hint=unknown?'此账本创建于订阅改版之前，历史状态待确认。':!next?'已获得本期最高减免。':needed>remaining+(s.todayRecorded?0:1)?`本期已获得 ${money(s.discount)} 减免。`:`再连续记账 ${needed} 天，可解锁下一档减免。`;
    return `<div class="me-page"><button class="me-profile" data-action="profile"><span class="me-avatar">${escape(name.slice(0,1))}</span><span><strong>${escape(name)}</strong><small>${escape(subscriptionStatus(s))}</small></span><span class="me-chevron">›</span></button>`+
      `<section class="me-reward"><div class="me-reward-top"><span>${trial?'首次订阅预计价格':s.status==='expired'?'恢复订阅价格':'下期预计会员费'}</span>${button('rewardRules','奖励规则 ›','me-link')}</div><strong class="me-price">${unknown?'—':money(s.nextPrice)}</strong><p class="me-saving">原价 <del>¥18</del> · 已省 ${money(s.discount)}</p><div class="me-milestones">${[7,14,21,28].map((d,i)=>`<div class="${s.longestStreak>=d?'earned':''}"><i>${s.longestStreak>=d?'✓':''}</i><span>${d}天</span><b>¥${15-i*3}</b></div>`).join('')}</div><p class="me-hint">${escape(hint)}${trial?' 体验期最高减免 ¥3。':''}</p></section>`+
      `<section class="me-calendar"><div class="me-card-head"><h2>记账日历</h2><span>本期已记录 ${s.days.length} 天</span></div>${calendarMarkup(s)}<div class="me-today"><div class="me-today-copy"><strong>${s.todayRecorded?'今日已完成记账':'今天还没有记录收支'}</strong><p>${s.todayRecorded?(s.status==='unknown'?'今天的记录已保存。':`已连续记账 ${s.currentStreak} 天。`):'记录生活中的收支，或确认今天无收支。'}</p></div>${s.todayRecorded?'':button('noSpend','今天无收支','secondary me-no-spend')}</div></section>`+
      `<section class="me-settings">${ledger(row({title:'订阅管理',glyph:'订',meta:subscriptionStatus(s)+' ›',action:'membership'})+row({title:'消费复盘',glyph:'析',meta:'›',action:'reviewSpending'})+row({title:'记账提醒',glyph:'铃',meta:'›',action:'reminderInfo'})+row({title:'账本与数据',glyph:'账',meta:'›',action:'dataInfo'})+row({title:'帮助与反馈',glyph:'?',meta:'›',action:'helpInfo'}))}</section></div>`;
  }

  function render() {
    if (onboardingNeeded()) { onboardingRender(); return; }
    document.body.classList.remove('onboarding-active');
    currentPage = selectedPage();
    const model = view();
    const pages = { home:renderHome, budget:renderBudgetDetails, bills:renderBills, team:renderTeam, me:renderMe };
    main.innerHTML = pages[currentPage](model);
    const activeTab = currentPage === 'budget' ? 'home' : currentPage;
    nav.innerHTML = Object.entries(pageNames).map(([route,name]) => `<a href="#${route}" ${route === activeTab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${icons[route]}</svg>${name}</a>`).join('');
    document.title = 'PayDing · ' + (pageNames[currentPage] ?? '计划');
  }

  function planItem(item = {}, saved = false) {
    const choices = [['','选择留钱方式'], ['bill','固定支出'], ['debt','还款'],
      ['daily','日常消费'], ['saving','储蓄'], ['invest','定投']];
    const behavior = item.fromItemId ? [[item.kind, choices.find(([key]) => key === item.kind)[1]]] : choices;
    return `<div class="plan-item" data-plan-item data-id="${escape(item.id ?? id())}" data-from-item="${escape(item.fromItemId)}">
      <div class="section-head"><strong>${escape(item.name || '新项目')}</strong><div>${button('moveItem','上移','text-button','','aria-label="上移预算项目"')}${saved ? '' : button('removeItem','移除','text-button','','aria-label="移除预算草稿"')}</div></div>
      <div class="plan-grid">${field('名称','itemName','text',item.name ?? '', 'maxlength="28" required')}${select('留钱方式','itemKind',behavior,item.kind ?? '')}</div>
      ${amountField('计划金额（元）','itemTarget',item.target)}
      <div data-item-due ${isRequired(item) ? '' : 'hidden'}>${field('到期日（选填）','itemDue','date',item.due ?? '')}
      <label class="checkbox-line"><input type="checkbox" name="itemRepeat" data-repeat-day="${escape(item.repeatDay ?? '')}" ${item.repeatDay || item.monthly || !saved && !item.fromItemId ? 'checked' : ''}> <span>每月重复（短月按月末）</span></label></div></div>`;
  }

  function planSheet(model, mode = model.plan ? 'items' : 'setup') {
    const previous = model.plan;
    const cycle = mode === 'cycle';
    const activeItems = previous?.items.filter((item) => !item.carried && !item.stopped) ?? [];
    const settings = mode === 'setup' || mode === 'setupBudget' || mode === 'settings';
    const payday = cycle ? previous.nextPayday || (previous.paydayDay ? core.nextMonthlyDate(previous.payday, previous.paydayDay) : '') : previous?.payday ?? '';
    const funding = settings ? `<p class="intro">从期初现金和发薪日开始，预算项目可以之后添加。</p>
      ${amountField('当前现金余额（元）','opening', previous?.openingKnown === false ? undefined : previous?.opening ?? 0, mode !== 'settings')}
      ${field('本次发薪日期','payday','date',payday,mode === 'settings' ? '' : 'required')}
      ${field('以后每月发薪日（留空则按本次日期）','paydayDay','number',previous?.paydayDay ?? '', 'min="1" max="31"')}
      <p class="subtle">每月自动沿用；当月没有这一天时按月末，之后恢复原日期。</p>
      <details class="options-panel" ${mode === 'settings' ? 'open' : ''}><summary>更多发薪设置</summary>
        ${field('账本起始日','openingDate','date',previous?.openingDate ?? core.today(),`required max="${core.today()}"`)}
        ${amountField('预计工资（元，选填）','expected',previous?.expected || undefined,false)}
        ${field('下期发薪日（选填）','nextPayday','date',previous?.nextPayday ?? '')}
      </details>` : '';
    const due = model.budget.rows.filter((item) => isRequired(item) && item.outstanding > 0);
    const nextCycle = cycle ? `${field('新一期发薪日','payday','date',payday,'required')}
      ${amountField('预计工资（元，选填）','expected',previous.expected || undefined,false)}
      ${due.length ? section('上期未付会保留', ledger(due.map((item) => budgetRow(item)).join(''))) : ''}
      ${activeItems.length ? `<fieldset><legend>选择要沿用的项目</legend>
        <p class="subtle">只勾选你想在下期保留的用途。仍未付的旧账单独保留。</p>
        ${activeItems.map((item) => `<label class="checkbox-line"><input type="checkbox" data-renew-item value="${escape(item.id)}" ${item.repeatDay || item.monthly ? 'checked' : ''}> <span>${escape(item.name)}</span></label>`).join('')}</fieldset>` : ''}` : '';
    const projects = settings && mode !== 'setupBudget' ? '' : `<fieldset><legend>${cycle ? '新一期项目' : '按需添加预算项目'}</legend>
      <p class="subtle">可先保存空计划。项目的排序用于分配消费预算和攒钱目标。</p>
      <div data-plan-items>${cycle ? '' : activeItems.map((item) => planItem(item, true)).join('')}</div>
      ${button('addItem','添加项目','secondary')}
      <details class="options-panel"><summary>选择计划模板</summary>
        <p class="subtle">选择后可修改名称、金额和日期。</p><div class="actions">${Object.entries(suggestions).map(([key, item]) => button('presetItem',item.name,'secondary',key)).join('')}${button('addItem','自定义','secondary')}</div>
      </details></fieldset>`;
    const title = { setup:'设置工资', setupBudget:'添加预算', settings:'编辑资金与发薪日', items:'管理预算项目', cycle:'开启下一期' };
    show(title[mode], form(cycle ? 'nextCycle' : 'plan', mode === 'setupBudget' ? projects + funding : funding + nextCycle + projects,
      cycle ? '开始新一期' : mode === 'items' ? '保存预算项目' : '保存本期预算'));
    sheetBody.querySelector('form').dataset.planMode = mode;
    if (mode === 'setupBudget') addPlanItem({}, false);
    if (cycle) activeItems.filter(item => item.repeatDay || item.monthly).forEach(item => addPlanItem({ ...item, id:id(), fromItemId:item.id, due:item.due && item.repeatDay ? core.nextMonthlyDate(item.due, item.repeatDay) : '' }, false));
  }

  function arrangementTemplates() {
    show('添加计划', `<p class="intro">你想为哪些事情提前安排资金？</p><div class="arrangement-grid">${[['rent','固定开销'],['credit','信用还款'],['saving','储蓄'],['investment','定投'],['daily','消费预算'],['custom','自定义']].map(([key,label])=>button('arrangementTemplate',label,'arrangement-option',key)).join('')}</div>`);
  }
  function arrangementSheet(key) {
    const item = key === 'daily' ? {name:'',kind:'daily'} : suggestions[key];
    if (!item && key !== 'custom') throw new Error('请选择有效的计划类型。');
    const kind = item?.kind ?? 'bill';
    const typeField = key === 'custom' ? select('类型','kind', [['bill','固定支出'],['debt','还款'],['daily','日常消费'],['saving','储蓄'],['invest','定投']], kind) : `<input type="hidden" name="kind" value="${escape(kind)}">`;
    const fields = `${typeField}${field('名称','name','text',key === 'rent' || key === 'credit' ? '' : item?.name ?? '', 'maxlength="28" required')}${amountField('计划金额（元）','target')}
      <div data-arrangement-due ${['bill','debt'].includes(kind) ? '' : 'hidden'}>${field('到期日（选填）','due','date')}<label class="checkbox-line"><input type="checkbox" name="repeat" ${['rent','loan'].includes(key) ? 'checked' : ''}> <span>每月重复（短月按月末）</span></label><p class="subtle">设置到期日后可每月重复。</p></div>`;
    show('添加计划', button('addArrangement','‹ 返回类型','text-button') + form('addArrangement',fields + '<p class="notice" data-plan-impact>输入金额后查看资金影响。</p>','添加计划'));
  }

  function salarySheet(model) {
    const fields = `<p class="intro">本期预计工资 ${model.plan?.expected ? money(model.plan.expected) : '待补充'}。确认后工资才会计入账本。</p>${amountField('实际到账金额（元）', 'amount', model.salary?.amount ?? (model.plan?.expected || undefined))}
      ${field('到账日期', 'date', 'date', model.salary?.date ?? core.today(), `required max="${core.today()}"`)}<div data-preview aria-live="polite"></div>`;
    show(model.salary ? '更正本期实收' : '确认工资到账', form('salary', fields, model.salary ? '保存更正' : '确认到账'));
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

  let quickTimer;
  let quickComposing = false;
  let quickDirty = new Set();
  function quickChoices(name, choices, selected) {
    return `<div class="quick-choices">${choices.map(([value,label]) => `<label class="quick-choice"><input type="radio" name="${name}" value="${escape(value)}"${value === selected ? ' checked' : ''}><span>${escape(label)}</span></label>`).join('')}</div>`;
  }
  function quickForm(model) {
    const budgets = model.budget.rows.filter(item => item.kind === 'daily' && !item.stopped && !item.carried).map(item => [item.id,item.name]);
    return `<form data-form="entry"><div data-quick-summary class="quick-summary"></div><details data-quick-edit><summary>编辑识别结果</summary><fieldset><legend>类型</legend>${quickChoices('type', [['expense','支出'],['income','收入'],['credit','信用'],['repayment','还款']], 'expense')}</fieldset>
      <div class="plan-grid">${amountField('金额（元）','amount')}${field('记账日期','date','date',core.today(),'required')}</div>
      ${field('商户或用途','merchant','text','','maxlength="50"')}
      <fieldset><legend>分类</legend>${quickChoices('category', categories.map(value => [value,value]), '')}</fieldset>
      <fieldset data-quick-budget-field><legend>对应计划</legend>${budgets.length > 8 ? field('搜索预算','budgetSearch','search','','placeholder="搜索预算项目"') : ''}<div data-quick-budgets>${quickChoices('itemId', [['','按分类匹配'],['__none__','不关联预算'],...budgets,...model.budget.rows.filter(item=>['debt','bill'].includes(item.kind)&&item.outstanding>0).map(item=>[item.id,item.name+' · 待付 '+money(item.outstanding)])], '')}</div></fieldset>
      <div data-credit-field hidden>${field('预计还款日','due','date')}</div>${field('备注（选填）','notes','text','','maxlength="120"')}
      </details><p class="form-error" data-error role="alert"></p><button class="primary block" type="submit" disabled>确认记账</button></form>`;
  }
  function quickEntrySheet(model) {
    clearTimeout(quickTimer); quickDirty = new Set(); quickComposing = false;
    show('一句话记账', `<div class="quick-compose"><label class="quick-input-label" for="quick-text">说说这笔收支</label><textarea id="quick-text" name="quickText" placeholder="例如：今天午饭38元" maxlength="120"></textarea><p class="quick-hint">写下发生的事情，金额也可以稍后补充。</p><div class="quick-examples"><span>午饭38元</span><span>昨天打车25元</span><span>收到红包200元</span></div>${button('quickRecognize','识别','primary block')}</div><div data-quick-status role="status" aria-live="polite"></div><div data-quick-form hidden>${quickForm(model)}</div>${button('quickManual','手动记账','text-button')}`);
  }
  function recognizeQuick() {
    const input = sheetBody.querySelector('[name=quickText]');
    if (!input || !sheet.open || quickComposing) return;
    const status = sheetBody.querySelector('[data-quick-status]');
    const result = window.PayDingQuickEntry.parseQuickEntry(input.value, {date:core.today(), expenseCategories:categories, incomeCategories:categories});
    if (result.error) {
      status.textContent = '请补充或修改这笔记录。';
      const panel=sheetBody.querySelector('[data-quick-form]'); panel.hidden=false;
      const formElement=panel.querySelector('form');
      formElement.querySelector('[data-quick-edit]').open=true;
      if (!/\d/.test(input.value)) {
        const partial=window.PayDingQuickEntry.parseQuickEntry(input.value+' 1元', {date:core.today(), expenseCategories:categories, incomeCategories:categories});
        if (partial.entry) {
          for (const [name,value] of Object.entries({type:partial.entry.type,category:partial.entry.category,date:partial.entry.date})) {
            if (quickDirty.has(name)) continue;
            const controls=formElement.querySelectorAll(`[name="${name}"]`);
            if (controls[0]?.type==='radio') controls.forEach(control=>{control.checked=control.value===value;});
            else if (controls[0]) controls[0].value=value || '';
          }
        }
      }
      if (!quickDirty.has('merchant')) formElement.elements.merchant.value=input.value.trim();
      if (!quickDirty.has('notes')) formElement.elements.notes.value=input.value.trim();
      formElement.querySelector('[type=submit]').disabled=false;
      refreshQuickSummary(); updatePreview();
      return;
    }
    status.textContent = '已识别，请核对后保存。';
    sheetBody.querySelector('[data-quick-form]').hidden = false;
    const formElement = sheetBody.querySelector('[data-quick-form] form');
    const values = {type:result.entry.type, amount:priceValue(result.entry.amount), date:result.entry.date, category:result.entry.category, due:result.entry.due, notes:input.value.trim()};
    for (const [name,value] of Object.entries(values)) {
      if (quickDirty.has(name)) continue;
      const controls = formElement.querySelectorAll(`[name="${name}"]`);
      if (controls[0]?.type === 'radio') controls.forEach(control => { control.checked = control.value === value; });
      else if (controls[0]) controls[0].value = value || '';
    }
    const candidates = view().budget.rows.filter(item => item.outstanding > 0 && (result.entry.type === 'repayment' ? item.kind === 'debt' : result.entry.type === 'expense' ? item.kind === 'bill' : false) && input.value.includes(item.name));
    if (!quickDirty.has('itemId') && candidates.length === 1) { const selected=[...formElement.querySelectorAll('[name=itemId]')].find(el=>el.value===candidates[0].id); if(selected) selected.checked=true; }
    if (!quickDirty.has('itemId') && result.entry.type === 'repayment' && candidates.length !== 1) { formElement.querySelector('[name=itemId][value="__none__"]').checked=true; formElement.querySelector('[data-quick-edit]').open=true; status.textContent='请选择对应还款计划，或确认不关联。'; }
    const mapped = candidates.length === 1 ? candidates[0] : null;
    const direction = result.entry.type === 'income' ? 1 : result.entry.type === 'credit' ? -1 : -1;
    const offset = mapped ? Math.min(result.entry.amount,mapped.outstanding) : 0;
    const projected = Math.max(0,view().budget.discretionary + direction*result.entry.amount + offset);
    formElement.querySelector('[data-quick-summary]').innerHTML=`<strong>${escape(result.entry.category || transactionTypes[result.entry.type])}</strong><p>${escape(transactionTypes[result.entry.type])} · ${escape(dateLabel(result.entry.date))}</p><b>${result.entry.type==='income'?'+':'−'}${money(result.entry.amount)}</b><p>${mapped ? '关联计划：'+escape(mapped.name) : result.entry.type === 'repayment' ? '未关联还款，请核对' : '资金归属：自由支配资金'}</p><p>记账后可自由支配：${money(projected)}</p>`;
    formElement.querySelector('[type=submit]').disabled = false;
    updatePreview();
  }

  function refreshQuickSummary() {
    const formElement=sheetBody.querySelector('[data-quick-form] form');
    if (!formElement || formElement.closest('[hidden]')) return;
    const data=new FormData(formElement), output=formElement.querySelector('[data-quick-summary]');
    try {
      const amount=cents(data.get('amount')), type=data.get('type'), category=data.get('category') || transactionTypes[type];
      const item=view().budget.rows.find(row=>row.id===data.get('itemId'));
      const linked=item && ['bill','debt'].includes(item.kind) && ['expense','repayment'].includes(type);
      const remaining=Math.max(0,view().budget.discretionary+(type==='income'?amount:-amount)+(linked?Math.min(amount,item.outstanding):0));
      output.innerHTML=`<strong>${escape(data.get('merchant') || category || transactionTypes[type])}</strong><p>${escape(category || '')} · ${escape(dateLabel(data.get('date')))} · ${escape(transactionTypes[type])}</p><b>${type==='income'?'+':'−'}${money(amount)}</b><p>${item?'关联计划：'+escape(item.name):type==='repayment'?'未关联还款，请核对':'资金归属：自由支配资金'}</p><p>记账后可自由支配：${money(remaining)}</p>`;
    } catch { output.innerHTML='<p class="subtle">请填写有效金额以预览。</p>'; }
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
    show('识别账单', form('eventBill', `<p class="intro">录入一笔已发生的支付结果，体验识别与确认。确认前不会计入账本。</p>${select('识别来源','source',[['wechat','微信'],['alipay','支付宝']])}${entryFields(model, {date:core.today()})}
      ${field('来源交易号（选填）', 'sourceId', 'text', '', 'maxlength="120"')}`, '查看识别结果'));
    updatePreview();
  }

  function purchaseSheet(model, previous = null) {
    if (!model.plan) { planSheet(model); return; }
    const fields = `<p class="intro">有什么想买的东西，想和队友商量一下？</p>
      ${field('想买什么', 'title', 'text', previous?.title ?? '', 'maxlength="44" required')}
      ${amountField('拟支付金额（元）', 'amount', previous?.amount)}
      ${checkoutOptions(model, previous?.itemId)}
      ${select('分类', 'category', [['','选择分类'], ...categories.filter((category) => category !== '房租').map((category) => [category,category])], previous?.category)}
      <div data-preview aria-live="polite"></div>
      ${textarea('为什么想买', 'reason', previous?.reason ?? '', false)}
      <p class="subtle">队友仅能看到本次申请相关信息，你的工资及完整余额不会公开。</p>`;
    const saved = previous && Object.hasOwn(previous, 'ready');
    const controls = `<div class="actions">${button('deferPurchase', '下次发薪再看', 'secondary')}${saved ? button('discardDeferred', '移除待复核', 'text-button', previous.id) : ''}</div>`;
    show(saved ? '重新考虑' : previous ? '修改并重新申请' : '发起消费申请',
      form('requestPurchase', fields, '提交给队友') + controls,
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
      ${own && request.status === 'approved' ? `<div class="actions">${button('recordPurchase', '已购买，记一笔', 'primary', request.id)}${button('linkPurchase', '关联已记账单', 'secondary', request.id)}</div>` : ''}
      ${own && ['approved','rejected','expired','deferred'].includes(request.status)?button('abandonPurchase','放弃购买','text-button',request.id):''}`, {id:request.id, request});
  }

  function inviteSheet(invite) {
    const url = new URL(location.href);
    url.searchParams.delete('payding_device_view');
    url.searchParams.delete('device');
    url.searchParams.set('invite', invite);
    url.hash = 'team';
    show('邀请好友', `<p class="intro">在当前浏览器用另一个标签页打开邀请链接，可用独立账本加入。</p><label class="field"><span>邀请链接</span><input id="invite-link" value="${escape(url.href)}" readonly></label><div class="actions">${button('copyInvite', '复制邀请', 'wechat')}${navigator.share ? button('shareInvite','分享邀请','wechat') : ''}<a class="secondary" href="${escape(url.href)}" target="_blank" rel="noopener">打开邀请卡</a></div>`, {url:url.href});
  }

  function updatePreview() {
    const activeForm = sheetBody.querySelector('form');
    if (!activeForm) return;
    const data = new FormData(activeForm);
    const type = data.get('type');
    const quickBudget = activeForm.querySelector('[data-quick-budget-field]');
    if (quickBudget) { quickBudget.hidden = type === 'income'; quickBudget.disabled = type === 'income'; }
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
          <p class="notice">到账后预计可自由支配 <strong>${money(result.discretionary)}</strong></p>
          <div class="notice ${gap > 0 ? 'warning' : 'positive'}"><strong>${summary}</strong>${targets ? `<p>${targets}</p>` : ''}</div>
          ${result.available < 0 ? `<p class="notice warning">扣除到期款及预留后，现金还差 ${money(-result.available)}。</p>` : ''}
          ${result.rows.length ? ledger(result.rows.map((item) => row({title:item.name, note:'计划 ' + money(item.target), amount:money(item.reserved), meta:'预留'})).join('')) : ''}`;
        submit.disabled = false;
      } else if (activeForm.dataset.form === 'requestPurchase') {
        const result = core.purchaseImpact(state, actorId, {amount,category:data.get('category'),itemId:data.get('itemId') || undefined});
        const remaining = result.remaining;
        const rule = { unconfigured:'未设置对应分类预算。',
          exceeded:'超过该项预算，可以请队友共同决定。', within:'这笔金额在该项预算内。' };
        preview.innerHTML = `<p class="notice ${result.fundingGap > 0 ? 'warning' : ''}"><strong>${result.incomplete?'当前资金信息不足，暂无法准确判断':result.fundingGap > 0 ? '资金缺口 ' + money(result.fundingGap) : '买完预计剩 ' + money(remaining)}</strong><br>${rule[result.budgetStatus]}${!result.incomplete&&result.fundingGap>0?'<br>即使队友同意，仍需要额外的资金安排。':''}</p>
          ${result.needsCashReview ? '<p class="subtle">试算只使用已记录的现金和应付款。发薪或到期信息待核对。</p>' : ''}`;
        submit.disabled = false;
      }
    } catch (error) {
      preview.innerHTML = `<p class="subtle">${escape(error.message || '填写有效金额后查看计算结果。')}</p>`;
      submit.disabled = true;
    }
  }

  function managePlansSheet(model, kind = '') {
    planFlowOrigin = 'manage';
    const groups=[['bill','固定开销'],['debt','信用还款'],['saving','储蓄'],['invest','定投'],['daily','消费预算']];
    const body=groups.filter(([k])=>!kind||k===kind).map(([k,label])=>{const items=model.budget.rows.filter(item=>item.kind===k);return items.length?section(label,ledger(items.map(item=>budgetRow(item,true)).join(''))):''}).join('');
    const p=model.plan, note=p.irregular?'收入不固定':p.monthEnd?'每月最后一天发薪':p.paydayDay?`每月${p.paydayDay}日发薪`:'发薪日待设置';
    const wage=section('收入计划',ledger(row({title:'工资',note,amount:p.expectedKnown===false?'待设置':money(p.expected),action:'salaryPlan',key:'manage'})));
    show('管理计划', wage + body + `<div class="actions">${button('addArrangement','＋ 添加计划','primary block')}</div>`);
  }

  function salaryPlanSheet(model, origin = '') {
    const p=model.plan, selected=p.monthEnd?'monthEnd':p.paydayDay?String(p.paydayDay):'';
    const payday=select('每月发薪日','paydayDay',[['','暂未确定'],...Array.from({length:31},(_,i)=>[String(i+1),`每月 ${i+1} 日`]),['monthEnd','每月最后一天']],selected);
    const fields=`<p class="intro">设置你的预计收入和发薪时间，帮助 PayDing 更好地安排资金。</p>`+amountField('预计到手工资（元，选填）','expected',p.expectedKnown===false?undefined:p.expected,false)+payday+`<label class="checkbox-line"><input type="checkbox" name="irregular" ${p.irregular?'checked':''}> 我的收入不固定</label><details><summary>下次发薪日期（可单独调整）${model.home.scheduledPayday?' · '+escape(dateLabel(model.home.scheduledPayday)):''}</summary>${field('下次发薪日期','nextDate','date',p.salaryNextOverride && p.salaryNextOverride >= core.today()?p.salaryNextOverride:'','min="'+core.today()+'"')}<p class="subtle">留空时按每月发薪规律计算，不改变长期规则。</p></details><p class="subtle">预计工资不会计入当前余额，实际到账后再确认。</p>`;
    show('工资计划',(origin==='manage'?button('salaryPlanBack','‹ 返回管理计划','text-button'):'')+form('salaryPlan',fields,'保存工资计划'),{salaryPlanOrigin:origin});
  }

  function balanceSheet(model) {
    const {budget} = model;
    const amount = value => typeof value === 'number' && Number.isFinite(value) ? money(value) : '待计算';
    const parts = [['bill','固定开销待支付'],['debt','信用还款待偿还'],['saving','储蓄待转入'],['invest','定投待转入']].map(([kind,title]) => { const rows=budget.rows.filter(item=>item.kind===kind); return rows.length ? row({title,amount:'− '+amount(rows.reduce((sum,item)=>sum+item.outstanding,0))}) : ''; }).join('');
    const incomplete = model.plan?.openingKnown === false || model.plan?.fixedStatus === 'unknown' || model.plan?.creditStatus === 'unknown' || budget.rows.some(item=>isRequired(item)&&item.outstanding&&!item.due);
    show('余额明细', ledger(row({title:'账本现金',amount:model.plan?.openingKnown===false?'待填写':amount(budget.cash)}) + parts + row({title:'本期可自由支配',amount:incomplete?'待计算':amount(budget.discretionary)})) + (budget.planShortfall ? `<p class="notice warning">资金缺口 ${amount(budget.planShortfall)}</p>` : ''));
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
    const summary = budget.planShortfall > 0 ? `<p class="notice warning">本期计划还差 ${money(budget.planShortfall)}。</p>` : short.length ? `<p class="notice warning">本期计划少留 ${money(budget.allocationGap)}。</p>` :
      `<p class="notice positive">${budget.rows.length ? '已配置的预算已留足。' : '本次工资尚未分配。'}</p>`;
    show('工资分配', `<p class="intro">本期实收 ${money(salary.amount)}${salary.unassigned ? ' · 尚未分配 ' + money(salary.unassigned) : ''}</p>` + summary +
      (short.length ? ledger(short.map((item) => row({ title:item.name, note:item.due ? dateLabel(item.due) + ' 到期' : '',
        amount:money(item.gap), meta:'还未留足', action:'budgetItem', key:item.id })).join('')) : '') +
      `<div class="actions">${button('salary','更正实收并重新分配','secondary')}</div>`);
  }

  function budgetItemSheet(model, item) {
    const [ , label] = kinds[item.kind] ?? kinds.daily;
    const type = item.kind === 'debt' ? 'repayment' : ['saving','invest'].includes(item.kind) ? 'transfer' : 'expense';
    const manage = !item.carried && !item.stopped && !item.credit;
    show(item.name, `<p class="intro">${item.due ? '到期日 · ' + escape(dateLabel(item.due)) : ''}</p>` +
      ledger(row({title:'计划', amount:money(item.target)}) + row({title:isRequired(item) ? '已付款' : item.kind === 'daily' ? '已消费' : '已转入', amount:money(item.used)}) +
        row({title:'已留款', amount:typeof item.actualReserved === 'number' ? money(item.actualReserved) : '待计算'}) + row({title:label, amount:['debt','bill'].includes(item.kind) ? money(Math.max(0,item.target - item.used)) : typeof item.actualReserved === 'number' ? money(item.actualReserved) : '待计算'})) +
      `<div class="actions">${button('entry', item.kind === 'debt' ? '记录还款' : item.kind === 'bill' ? '确认付款' : item.kind === 'invest' ? '确认投资' : item.kind === 'saving' ? '确认转入' : '记一笔','primary',item.id)}${manage ? button('editArrangement','编辑计划','secondary',item.id) +
        button('stopItem','停用','text-button',item.id) : ''}</div>`,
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
    const s=model.subscription, active=s.status==='trial'||s.status==='subscribed';
    show('订阅管理', `<p class="intro">${escape(subscriptionStatus(s))}</p><div class="hero"><p class="eyeline">PayDing 月度订阅</p><strong class="money">${s.status==='unknown'?'—':money(s.nextPrice)}</strong><p class="subtle">原价 ¥18 · 已减免 ${money(s.discount)}</p></div>${s.first?`<p class="subtle">当前周期：${escape(dateLabel(s.first))} — ${escape(dateLabel(s.last))}</p>`:''}<p class="subtle">自动续费：未开启</p><p class="notice">当前为本地原型，尚未接入支付或自动续费，不会发生真实扣款。</p>${s.status==='trial'?'<p class="subtle">体验结束后可按最终奖励价格开通，不会提前收费。</p>':active?'':s.status==='unknown'?'<p class="subtle">此账本的历史订阅状态尚未迁移。</p>':button('subscriptionConfirm','查看开通方式','primary block')}${button('rewardRules','会员减免规则','text-button')}`);
  }

  function stopItemSheet(item) {
    const message = isRequired(item) && item.outstanding > 0
      ? '停止下期续用。本笔仍待付 ' + money(item.outstanding) +
        (item.due ? '，原到期日 ' + dateLabel(item.due) : '，到期日待补充') + '。已有预留继续保留。'
      : '停止使用此项目，释放未用预留 ' + (typeof item.actualReserved === 'number' ? money(item.actualReserved) : '待计算') + '。已记流水继续保留。';
    show('停用「' + item.name + '」', form('stopItem', `<p class="intro">${escape(message)}</p>`, '确认停用'), { id:item.id });
  }

  function addPlanItem(item, focus = true) {
    const list = sheetBody.querySelector('[data-plan-items]');
    list.insertAdjacentHTML('beforeend', planItem(item));
    if (focus) list.lastElementChild.querySelector('[name=itemName]').focus();
  }

  function wechatDemo() {
    show('接入微信自动记账', `<div class="wechat-demo"><p class="wechat-demo-lead">首次识别时，核对并确认一笔。之后识别到的微信收付款会自动记账。</p><div class="wechat-demo-animation" role="img" aria-label="演示画面：微信支付溪间咖啡 28.50 元，识别支出并确认记账，随后在 PayDing 账单中显示这笔记录。"><span class="wechat-demo-tag">演示画面</span><div class="wechat-demo-phone"><div class="wechat-demo-pay-screen"><div class="demo-status">9:41 <span>▴ ▰ 100%</span></div><div class="demo-wechat-nav"><span>×</span><span>全部账单</span></div><div class="demo-merchant"><span class="demo-merchant-icon">溪</span><span>溪间咖啡</span><strong>−28.50</strong></div><div class="demo-details"><div><span>当前状态</span><b>支付成功</b></div><div><span>支付时间</span><b>2026年12月8日 09:41</b></div><div><span>商品</span><b>咖啡饮品</b></div><div><span>商户全称</span><b>溪间咖啡（示例商户）</b></div><div><span>支付方式</span><b>零钱</b></div><div><span>交易单号</span><b>420000000012345678</b></div></div><div class="demo-dim"></div><div class="wechat-demo-float wechat-demo-float-confirm"><strong>识别到一笔支出</strong><small>溪间咖啡　−¥28.50</small><div class="demo-confirm-actions"><span>取消</span><span>确认记账<i class="wechat-demo-touch"></i></span></div></div><div class="wechat-demo-float wechat-demo-float-saved"><strong>✓ 已记账</strong></div></div><div class="wechat-demo-bill-screen"><div class="demo-status">9:41 <span>▴ ▰ 100%</span></div><div class="demo-payding-brand"><i>✓</i>PayDing</div><div class="demo-payding-content"><div class="demo-payding-title"><div><strong>账单</strong><small>每一笔收支，都能对回本期预算。</small></div><span>记一笔</span></div><div class="demo-payding-connect">接入微信自动记账</div><p>收支流水</p><div class="wechat-demo-bill-row"><span class="demo-row-icon">出</span><span class="demo-row-text"><strong>溪间咖啡</strong><small>12月8日 · 餐饮 · 微信账单 · 未关联预算</small></span><b>−¥28.50</b></div></div><div class="demo-payding-nav"><span>⌂<small>首页</small></span><span class="selected">▤<small>账单</small></span><span>♧<small>小队</small></span><span>○<small>我的</small></span></div></div></div></div><p class="subtle">仅为演示，不连接微信或写入真实账本。</p>${button('wechatDemoEnable','开启','wechat block')}</div>`);
  }

  const handlers = {
    salaryPlan:(key,_,model) => salaryPlanSheet(model,key==='manage'?'manage':''),
    salaryPlanBack:(_,__,model) => { if (salaryPlanDiscard()) managePlansSheet(model); },
    profile:(_,__,model) => show('个人资料',form('profile',field('昵称','name','text',model.profile?.name||'我的账本','required maxlength="24"'),'保存')),
    rewardRules:() => show('会员减免规则','<p class="intro">越会管钱，越少花钱。每期最长连续记账天数决定下期减免，断签不会取消已经获得的奖励。</p>'+ledger([[7,15],[14,12],[21,9],[28,6]].map(([d,p])=>row({title:`连续 ${d} 天`,amount:`下期 ¥${p}`})).join(''))+'<p class="subtle">免费体验期间最高减免 ¥3；奖励仅用于下一次订阅，不计入账本收入。</p>'),
    subscriptionConfirm:(_,__,model) => { const s=model.subscription; show('开通订阅',`<p class="intro">PayDing 月度订阅</p>${ledger(row({title:'原价',amount:'¥18'})+row({title:'本次减免',amount:money(s.discount)})+row({title:'本次应付',amount:money(s.nextPrice)}))}<p class="notice">支付尚未接入。以下操作仅模拟支付成功，不会真实扣款，订阅状态仅保存在此浏览器。</p>${button('simulateSubscription','模拟支付成功','primary block')}${button('membership','返回','text-button')}`); },
    simulateSubscription:() => { apply('simulateSubscription'); render(); memberOffer(view()); showNotice('模拟订阅已生效'); },
    calendarDay:(key,_,model) => { const entries=model.entries.filter(e=>e.recordedDay===key); const recorded=model.subscription.days.includes(key); show(dateLabel(key),recorded?`<p class="intro">${entries.length?'当天已完成记账':'当天已确认无收支。'}</p>${entries.length?ledger(row({title:'记录笔数',amount:String(entries.length)})+row({title:'收入',amount:money(entries.filter(e=>['income','salary'].includes(e.type)).reduce((n,e)=>n+e.amount,0))})+row({title:'支出',amount:money(entries.filter(e=>['expense','repayment'].includes(e.type)).reduce((n,e)=>n+e.amount,0))})):''}`:'<p class="intro">当天没有记录。补记账单会计入实际记账当天，不改变过去的奖励进度。</p>'+button('entry','补记账单','primary'));
    },
    reminderInfo:() => show('记账提醒','<p class="intro">提醒功能尚未接入，暂时无法发送通知。</p>'),
    dataInfo:() => show('账本与数据','<p class="intro">账本数据保存在当前浏览器。导出后请妥善保管。</p>'+button('exportData','导出账本数据','primary block')),
    exportData:() => { const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}); const url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download='PayDing-账本.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); },
    helpInfo:() => show('帮助与反馈','<p class="intro">记录真实收支，PayDing 会帮你看清资金安排。反馈渠道正在建设中。</p>'),
    editArrangement:(key,_,model) => {
      const item=model.plan?.items.find(x=>x.id===key && !x.stopped && !x.carried);
      if(!item) throw new Error('该计划不能编辑。');
      const fields=field('计划名称','name','text',item.name,'required maxlength="40"')+amountField('计划金额（元）','target',item.target)+field('日期（选填）','due','date',item.due||'')+`<label class="checkbox-line"><input name="repeat" type="checkbox" ${item.monthly||item.repeatDay?'checked':''}> 每月重复</label>`;
      show('编辑计划',button('backManagePlans','‹ 返回管理计划','text-button') + form('editArrangement',fields,'保存修改'),{id:key});
    },
    undoQuick:() => { if (!lastQuickEntryId) return; apply('removeEntry',{id:lastQuickEntryId}); lastQuickEntryId=null; render(); showNotice('已撤销'); },
    toggleAmounts:() => { localStorage.setItem('payding.hideAmounts',readStorage('localStorage','payding.hideAmounts') === '1' ? '0' : '1'); render(); },
    managePlans:(key,_,model) => managePlansSheet(model,key),
    confirmInfo:key => { apply('confirmPlanInfo',{field:key,status:'known'}); render(); showNotice('已确认'); },
    addArrangement:(_,source) => { if (!source.closest('#sheet')) planFlowOrigin='home'; arrangementTemplates(); },
    backManagePlans:(_,__,model) => managePlansSheet(model),
    arrangementTemplate:key => arrangementSheet(key),
    quickEntry:(_,__,model) => quickEntrySheet(model),
    quickRecognize:() => recognizeQuick(),
    quickManual:() => {
      const panel = sheetBody.querySelector('[data-quick-form]');
      panel.hidden = false;
      panel.querySelector('[data-quick-edit]').open = true;
      if (!quickDirty.has('notes')) panel.querySelector('[name=notes]').value = sheetBody.querySelector('[name=quickText]').value.trim();
      panel.querySelector('[type=submit]').disabled = false;
      sheetBody.querySelector('[data-quick-status]').textContent = '请手动核对并填写。';
      updatePreview();
    },
    wechatDemo:() => wechatDemo(),
    wechatDemoSettings:() => show('微信自动记账', `<p class="intro">关闭后，已记录的账单会保留。</p>${button('wechatDemoDisable', '关闭自动记账', 'secondary block')}`),
    wechatDemoEnable:() => {
      try { localStorage.setItem(wechatDemoKey, '1'); }
      catch { throw new Error('无法保存演示状态，请检查浏览器存储设置。'); }
      close(); render(); showNotice('自动记账已开启');
    },
    wechatDemoDisable:() => {
      try { localStorage.removeItem(wechatDemoKey); }
      catch { throw new Error('无法保存设置，请检查浏览器存储设置。'); }
      close(); render(); showNotice('自动记账已关闭，已记账单会保留');
    },
    close, plan:(key,__,model) => planSheet(model, !model.plan && key === 'budget' ? 'setupBudget' : undefined),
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
    createTeam:() => show('创建小队', form('createTeam',field('小队名称','name','text','攒钱搭子','maxlength="12" required')+'<p class="subtle">加入小队后，计划外消费可以邀请其他成员共同决定。每位成员的个人账本保持独立。</p>', '创建小队')),
    teamManage:(_,__,model) => show('小队管理',`<p class="intro">${escape(model.team.name)} · ${model.team.members.length}/5 人</p>${button('invite','邀请好友','primary block')}<p class="subtle">当前为浏览器内模拟，微信分享和跨设备同步尚未接入。</p>`),
    quickApprove:key => { apply('vote',{id:key,choice:'approve'}); render(); showNotice('已表达你的想法'); },
    quickDecline:key => { apply('vote',{id:key,choice:'decline'}); render(); showNotice('已表达你的想法'); },
    abandonPurchase:key => { apply('abandonPurchase',{id:key}); close(); render(); showNotice('已放弃本次计划消费'); },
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
    noSpend:() => { activate(); apply('markNoSpend',{date:core.today()}); render(); showNotice('今天已完成记录'); message.insertAdjacentHTML('beforeend',button('undoNoSpend','撤销','text-button')); },
    undoNoSpend:() => { apply('undoNoSpend'); render(); showNotice('已撤销'); },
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
      const due = isRequired({kind}) ? get('itemDue') : '';
      const repeat = item.querySelector('[name=itemRepeat]');
      return {id:item.dataset.id,name:get('itemName').trim(),kind,target, due,
        repeatDay: due && repeat.checked ? Number(repeat.dataset.repeatDay || due.slice(-2)) : undefined, monthly:repeat.checked,
        fromItemId:item.dataset.fromItem || undefined};
    });
  }

  const submissions = {
    salaryPlan:data => { const d=String(data.get('paydayDay')||''); apply('updateSalaryPlan',{expected:String(data.get('expected')).trim()?cents(data.get('expected'),{zero:true}):null,paydayDay:d&&d!=='monthEnd'?Number(d):null,monthEnd:d==='monthEnd',irregular:data.has('irregular'),nextDate:data.get('nextDate')||''}); return '工资计划已更新'; },
    profile:data => { apply('updateProfile',{name:data.get('name')}); return '个人资料已保存'; },
    editArrangement:data => {
      const plan=view().plan, original=plan.items.find(item=>item.id===modalContext.id);
      if(!original) throw new Error('找不到该计划。');
      const due=data.get('due')||'';
      const changed={...original,name:String(data.get('name')).trim(),target:cents(data.get('target'),{zero:original.kind==='daily'}),due,monthly:data.has('repeat'),repeatDay:data.has('repeat')&&due?Number(due.slice(-2)):undefined};
      apply('savePlan',{...plan,items:plan.items.filter(item=>!item.carried&&!item.stopped).map(item=>item.id===original.id?changed:item)});
      return '计划已更新';
    },
    addArrangement:data => {
      refreshState();
      const plan = view().plan;
      if (!plan) throw new Error('请先设置本期计划。');
      const kind = data.get('kind');
      const due = ['bill','debt'].includes(kind) ? data.get('due') : '';
      const item = {id:id(), name:String(data.get('name') || '').trim(), kind,
        target:cents(data.get('target'),{zero:kind === 'daily'}), due,
        ...(data.has('repeat') ? {monthly:true,...(due ? {repeatDay:Number(due.slice(-2))} : {})} : {})};
      apply('savePlan',{...plan,items:[...plan.items.filter(entry => !entry.carried && !entry.stopped),item]});
      return '资金安排已添加';
    },
    plan:(data, element) => {
      const mode = element.dataset.planMode;
      const current = view().plan;
      const fields = mode === 'items' ? { ...current, items:readItems(element) } : {
        opening:data.get('opening') === '' && current ? current.opening : cents(data.get('opening'),{zero:true,label:'现金余额'}),
        openingKnown:data.get('opening') !== '' ? true : current?.openingKnown ?? true,
        expected:cents(data.get('expected'),{zero:true,label:'预计工资'}),
        expectedKnown:data.get('expected') !== '' ? true : current?.expectedKnown ?? true,
        payday:data.get('payday'), openingDate:data.get('openingDate'),
        paydayDay:Number(data.get('paydayDay') || current?.paydayDay || data.get('payday').slice(-2)) || undefined,
        nextPayday: current?.paydayDay && Number(data.get('paydayDay')) && Number(data.get('paydayDay')) !== current.paydayDay && data.get('nextPayday') === core.nextMonthlyDate(current.payday, current.paydayDay)
          ? core.nextMonthlyDate(data.get('payday'), Number(data.get('paydayDay')))
          : data.get('nextPayday') || (data.get('payday') ? core.nextMonthlyDate(data.get('payday'), Number(data.get('paydayDay') || current?.paydayDay || data.get('payday').slice(-2))) : ''),
        items:mode === 'setupBudget' ? readItems(element) : current?.items.filter((item) => !item.carried && !item.stopped) ?? []
      };
      activate();
      apply('savePlan',fields);
      if (mode === 'setup' || mode === 'setupBudget') navigate('home');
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
      activate(); const entryId=id(); apply('recordEntry',{entry:{id:entryId,...entry}}); lastQuickEntryId=entryId; return '已记一笔';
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
      apply('requestPurchase',{id:id(),title:data.get('title'),amount:cents(data.get('amount')),category:data.get('category'),itemId:data.get('itemId') || undefined,reason});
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
    if (submit.disabled) return;
    const data = new FormData(activeForm);
    slot.textContent = '';
    submit.disabled = true;
    try {
      const notice = await submissions[activeForm.dataset.form](data,activeForm);
      if (notice !== false) {
        if (activeForm.dataset.form === 'salaryPlan') activeForm.dataset.dirty = 'false';
        if ((['addArrangement','editArrangement'].includes(activeForm.dataset.form) && planFlowOrigin === 'manage') || (activeForm.dataset.form==='salaryPlan' && modalContext.salaryPlanOrigin==='manage')) { render(); managePlansSheet(view()); if (notice) showNotice(notice); }
        else { close(); render(); if (notice) showNotice(notice); }
      }
    } catch (error) {
      slot.textContent = error.message;
    } finally {
      if (activeForm.isConnected) { submit.disabled = false; updatePreview(); }
    }
  });

  sheetBody.addEventListener('compositionstart',event => { if (event.target.name === 'quickText') { quickComposing = true; clearTimeout(quickTimer); const submit = sheetBody.querySelector('[data-quick-form] [type=submit]'); if (submit) submit.disabled = true; } });
  sheetBody.addEventListener('compositionend',event => { if (event.target.name === 'quickText') { quickComposing = false; clearTimeout(quickTimer); } });
  sheetBody.addEventListener('input',event => {
    if (event.target.form?.dataset.form === 'salaryPlan') event.target.form.dataset.dirty = 'true';
    if (event.target.form?.dataset.form === 'addArrangement') {
      const formElement=event.target.form, output=formElement.querySelector('[data-plan-impact]');
      try { const target=cents(formElement.elements.target.value); const kind=formElement.elements.kind.value; output.textContent=kind==='daily' ? '消费预算属于自由支配资金，不会重复扣减。' : `可自由支配：${money(view().budget.discretionary)} → ${money(Math.max(0,view().budget.discretionary-target))}`; } catch { output.textContent='输入金额后查看资金影响。'; }
    }
    if (event.target.name === 'quickText') {
      clearTimeout(quickTimer);
      sheetBody.querySelector('[data-quick-form] [type=submit]').disabled = true;
      sheetBody.querySelector('[data-quick-status]').textContent = '';
    } else if (event.target.closest('[data-quick-form]')) {
      if (event.target.name === 'budgetSearch') {
        const query = event.target.value.trim().toLocaleLowerCase();
        sheetBody.querySelectorAll('[data-quick-budgets] .quick-choice').forEach((label,index) => { label.hidden = index > 1 && !label.textContent.toLocaleLowerCase().includes(query); });
      } else if (event.target.name) quickDirty.add(event.target.name);
    }
    if (event.target.closest('[data-quick-form]')) refreshQuickSummary();
    updatePreview();
  });
  sheetBody.addEventListener('change',(event) => {
    if (event.target.form?.dataset.form === 'salaryPlan') event.target.form.dataset.dirty = 'true';
    if (event.target.name === 'kind' && event.target.form?.dataset.form === 'addArrangement') {
      const due = event.target.form.querySelector('[data-arrangement-due]');
      due.hidden = !['bill','debt'].includes(event.target.value);
      if (due.hidden) { due.querySelector('[name=due]').value = ''; due.querySelector('[name=repeat]').checked = false; }
    }
    if (event.target.closest('[data-quick-form]') && event.target.name !== 'budgetSearch') quickDirty.add(event.target.name);
    if (event.target.closest('[data-quick-form]')) refreshQuickSummary();
    if (event.target.name === 'itemDue' && !event.target.closest('[data-plan-item]').dataset.fromItem) {
      event.target.closest('[data-plan-item]').querySelector('[name=itemRepeat]').dataset.repeatDay = event.target.value.slice(-2);
    }
    const checkbox = event.target.closest('[data-renew-item]');
    if (checkbox) {
      if (checkbox.checked) {
        const source = view().plan.items.find(({ id }) => id === checkbox.value);
        if (source) addPlanItem({ ...source, id:id(), fromItemId:source.id, due:source.repeatDay ? core.nextMonthlyDate(source.due, source.repeatDay) : '' },false);
      } else {
        [...sheetBody.querySelectorAll('[data-plan-item]')].find((item) => item.dataset.fromItem === checkbox.value)?.remove();
      }
    }
    updatePreview();
  });
  sheet.addEventListener('close',() => {
    if (sheet.open) return;
    clearTimeout(quickTimer);
    modalContext = {};
    if (restoreFocus?.isConnected) restoreFocus.focus({preventScroll:true});
    else main.focus({preventScroll:true});
  });
  sheet.addEventListener('cancel',event => { if (!salaryPlanDiscard()) event.preventDefault(); });
  window.addEventListener('hashchange',() => {
    close(); render(); window.scrollTo(0,0); main.focus({preventScroll:true});
  });
  window.addEventListener('storage',(event) => {
    if (event.key === storageKey) { refreshState(); render(); }
  });

  main.addEventListener('input', event => {
    if (!document.body.classList.contains('onboarding-active')) return;
    const el=event.target, item=el.closest('[data-ob-id]');
    if(item) { const x=[...onboarding.fixed,...onboarding.credit].find(v=>v.id===item.dataset.obId); if(x) x[el.dataset.obField]=el.type==='checkbox'?el.checked:el.value; }
    else if(el.name) onboarding[el.name]=el.type==='checkbox'?el.checked:el.value;
    updateObTotal();
    persistOnboarding();
  });
  main.addEventListener('change', event => { if(event.target.name==='irregular') { onboarding.irregular=event.target.checked; persistOnboarding(); } });
  main.addEventListener('click', event => {
    const el=event.target.closest('button'); if(!el || !document.body.classList.contains('onboarding-active')) return;
    const s=onboarding.step,key=s===2?'fixed':'credit';
    if(el.hasAttribute('data-ob-add')) { onboarding[key].push({id:id(),name:el.dataset.obAdd,template:el.dataset.obAdd,amount:'',due:'',kind:s===2?'bill':'debt',monthly:s===2}); persistOnboarding(); onboardingRender(); return; }
    if(el.hasAttribute('data-ob-done') || el.hasAttribute('data-ob-edit')) { const x=onboarding[key].find(v=>v.id===(el.dataset.obDone || el.dataset.obEdit)); if (!x) return; if(el.hasAttribute('data-ob-done') && (!x.name.trim() || !validObAmount(x.amount))) { main.querySelector('.ob-error').textContent='请填写项目名称和有效金额。'; return; } x.closed=el.hasAttribute('data-ob-done'); persistOnboarding(); onboardingRender(); return; }
    if(el.hasAttribute('data-ob-remove')) { onboarding[key]=onboarding[key].filter(x=>x.id!==el.dataset.obRemove); persistOnboarding(); onboardingRender(); return; }
    const action=el.dataset.ob; if(!action)return;
    try {
      if(action==='back') onboarding.step=Math.max(0,s-1);
      if(action==='none') { onboarding[key]=[]; onboarding[key+'Status']='none'; if(s===3) return onboardingFinish(); onboarding.step++; }
      if(action==='next'||action==='skip'||action==='skipAll') {
        if(action==='next' && s===0 && onboarding.opening!=='' && !validObAmount(onboarding.opening,true)) throw new Error('请填写有效金额。');
        if(action==='next' && s===1 && onboarding.expected!=='' && !validObAmount(onboarding.expected,true)) throw new Error('请填写有效金额。');
        if(s>=2 && action==='next' && onboarding[key].some(x=>!x.name.trim()||x.amount===''||Number(x.amount)<=0)) throw new Error('请填写项目名称和有效金额，或移除未完成项目。');
        if(action==='skip' && s===0 && !validObAmount(onboarding.opening,true)) onboarding.opening='';
        if(action==='skip' && s===1 && !validObAmount(onboarding.expected,true)) onboarding.expected='';
        if(s>=2 && action==='next') onboarding[key+'Status']=onboarding[key].length ? 'known' : 'unknown';
        if(action==='skipAll'||s===3) return onboardingFinish(); onboarding.step++;
      }
      persistOnboarding(); onboardingRender(); window.scrollTo(0,0);
    } catch(e) { main.querySelector('.ob-error').textContent=e.message; }
  });
  render();
})();
