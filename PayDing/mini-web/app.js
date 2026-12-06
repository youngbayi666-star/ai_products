(function () {
  'use strict';

  const {
    actualBudget, allocate, confirmPay, demoToday, earlyBills, formatMoney: money, membershipStatus, parseMoney,
    paydayAllocation, recordEntry, recordQuickEntry, sampleState, setMembership,
  } = globalThis.PayDingBudget;
  const { parseQuickEntry } = globalThis.PayDingQuickEntry;
  const { prepareTeam } = globalThis.PayDingMiniData;
  const storageKey = 'payding-demo-v1';
  const audioKey = 'payding-demo-sound';
  const main = document.querySelector('#phone-content');
  const footer = document.querySelector('#phone-action');
  const membershipEntry = document.querySelector('[data-action="membership"]');
  const sheet = document.querySelector('#sheet');
  const appBody = sheet.parentElement;
  const sheetTitle = sheet.querySelector('#sheet-title');
  const sheetPanel = sheet.querySelector('.sheet-panel');
  const sheetBody = sheet.querySelector('.sheet-body');
  const sheetClose = sheet.querySelector('[data-action="close"]');
  const sheetBackground = document.querySelectorAll('.app-top, .app-surface, .stage-copy');
  let sheetOpener;
  let sheetMotion;
  const announcer = document.querySelector('#announcer');
  const escape = (value) => String(value).replace(/[&<>"']/g, (symbol) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);
  const icon = (name, css = '') => `<svg class="icon ${css}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
  const valueOf = (cents) => money(cents, { currency: false });

  function labelDate(date) {
    const [year, month, day] = date.split('-');
    const yearLabel = year !== state.plan.date.slice(0, 4) ? year + '年' : '';
    return `${yearLabel}${Number(month)}月${Number(day)}日`;
  }

  let state = prepareTeam(loadState());
  let tab = 'home';
  let payDraft = valueOf(lowerPay());
  let editDraft;
  let entryDraft;
  let returnView;
  let ledgerFilter = 'all';
  const defaultCategories = ['餐饮', '交通', '日用', '购物', '娱乐社交', '健康', '其他'];
  const incomeCategories = ['奖金', '兼职', '礼金', '其他收入'];
  const groups = {
    living: { label: '日常生活费', kinds: ['bag'] },
    bills: { label: '固定账单', kinds: ['house'] },
    credit: { label: '信用还款', kinds: ['card'] },
    savings: { label: '储蓄目标', kinds: ['vault', 'trend'] },
  };
  const categories = () => state.categories ?? defaultCategories;
  let signedJustNow = false;
  let soundEnabled = readStorage(audioKey) !== 'off';
  let audio;
  const mini = globalThis.PayDingMini.create({
    getState: () => state,
    setState: (next) => { state = next; saveState(); },
    render, navigate, entryDate, showSheet, closeSheet, announce, escape, field, icon,
  });

  function readStorage(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function writeStorage(key, value) {
    try { localStorage.setItem(key, value); } catch { /* A memory-only demo still works. */ }
  }

  function loadState() {
    try {
      const saved = JSON.parse(readStorage(storageKey));
      if (saved?.plan?.items?.length && saved.used) return saved;
    } catch { /* Use sample data if the stored copy cannot be read. */ }
    return sampleState();
  }

  function saveState() { writeStorage(storageKey, JSON.stringify(state)); }
  function announce(message) { announcer.textContent = message; }

  function lowerPay() {
    const expected = state.plan.expected;
    return expected > 100000 ? expected - 100000 : Math.max(1, Math.round(expected * .875));
  }

  function playDing() {
    if (!soundEnabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio ??= new Audio();
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
      const start = audio.currentTime;
      for (const [frequency, offset] of [[1046.5, 0], [1318.5, .085]]) {
        const note = audio.createOscillator();
        const volume = audio.createGain();
        note.frequency.value = frequency;
        volume.gain.setValueAtTime(.001, start + offset);
        volume.gain.exponentialRampToValueAtTime(.105, start + offset + .016);
        volume.gain.exponentialRampToValueAtTime(.001, start + offset + .24);
        note.connect(volume).connect(audio.destination);
        note.start(start + offset);
        note.stop(start + offset + .25);
      }
    } catch { /* The visual confirmation works without audio. */ }
  }

  function categoryIcon(item) { return `<span class="category-icon tone-${item.tone}">${icon(item.kind)}</span>`; }
  function section(title, right = '') { return `<div class="section-head"><h2>${title}</h2>${right}</div>`; }

  function notice(title, detail, okay = false) {
    return `<div class="notice${okay ? ' is-ok' : ''}">${icon(okay ? 'check' : 'info')}<div><strong>${title}</strong><span>${detail}</span></div></div>`;
  }

  function allocationBar(items, key) {
    return `<div class="allocation-bar" aria-hidden="true">${items.filter((item) => item[key] > 0).map((item) => `<span class="tone-${item.tone}" style="flex:${item[key]}"></span>`).join('')}</div>`;
  }



  function allocationRows(result, confirmed = false) {
    return result.rows.map((item) => {
      const status = item.target === 0 ? (item.alreadyRecorded ? '已记录完成' : '本期未安排')
        : item.gap ? `比待分配少 ${money(item.gap)}` : confirmed ? '已预留' : '预计可留足';
      const target = item.alreadyRecorded ? `待分配 ${money(item.target)} · 已记 ${money(item.alreadyRecorded)}` : `计划 ${money(item.target)}`;
      const statusStyle = item.target ? (item.gap ? 'adjusted' : 'funded') : '';
      return `<div class="budget-row" data-allocation="${item.id}">${categoryIcon(item)}<div><div class="label">${escape(item.name)}</div><div class="subtle">${target}</div></div><div class="row-total"><strong class="amount">${money(item.amount)}</strong><div class="subtle ${statusStyle}">${status}</div></div></div>`;
    }).join('');
  }

  function groupItems(key, actual) {
    return actual.rows.filter((item) => groups[key].kinds.includes(item.kind));
  }

  function rowTotal(rows, field) {
    return rows.reduce((total, row) => total + row[field], 0);
  }

  function dueItems(key, actual) {
    const planned = groupItems(key, actual).map((item) => ({ ...item, remaining: item.target - item.used }));
    return (key === 'credit' ? [...planned, ...actual.credit] : planned)
      .filter((item) => item.remaining > 0)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  }

  function groupStatus(key, actual) {
    const rows = groupItems(key, actual);
    const used = rowTotal(rows, 'used');
    const reserved = rowTotal(rows, 'reserved');
    const target = rowTotal(rows, 'target');
    if (key === 'living') {
      const totalSpent = used + rowTotal(actual.credit.filter((entry) => !entry.archived), 'amount');
      const funded = rowTotal(rows, 'funded');
      const excess = Math.max(0, used - funded);
      return {
        amount: state.received ? (excess || reserved) : totalSpent,
        caption: state.received ? (excess ? '超出预算' : '可用') : '已记消费',
        detail: state.received ? '已记 ' + money(totalSpent) : '',
        warning: state.received && excess > 0,
      };
    }
    if (key === 'savings') {
      const stored = rowTotal(rows.filter((row) => row.kind === 'vault'), 'used');
      const invested = used - stored;
      const detail = [reserved ? '待转入 ' + money(reserved) : '', invested ? '已定投 ' + money(invested) : ''].filter(Boolean).join(' · ');
      return { amount: stored, caption: '已存', detail };
    }
    const next = dueItems(key, actual)[0];
    if (next) {
      const gap = Math.max(0, next.remaining - (next.reserved ?? 0));
      const status = state.received ? (gap ? '尚未预留 ' + money(gap) : '已留足') : '';
      return { amount: next.remaining, caption: next.due ? labelDate(next.due) + (key === 'credit' ? '还款' : '到期')
        : key === 'credit' ? '待还' : '待付', detail: status,
        warning: state.received && gap > 0 };
    }
    return used ? { amount: used, caption: '已付' } : { caption: target ? '已处理' : '暂无待付' };
  }

  function homeMarkup() {
    const actual = actualBudget(state);
    const expected = allocate(state.plan.expected, state.plan.items.filter((item) => !item.oneOff));
    const early = earlyBills(state.plan, actual);
    const balance = money(actual.available);
    const payday = labelDate(state.plan.date);
    const planAction = state.received
      ? '<button type="button" class="text-button" data-tab="pay">查看分配</button>'
      : '<button type="button" class="text-button" data-action="edit">编辑计划</button>';
    const rows = Object.entries(groups).map(([key, group]) => {
      const status = groupStatus(key, actual);
      const budgetItems = groupItems(key, actual);
      const target = rowTotal(key === 'savings' ? budgetItems.filter((row) => row.kind === 'vault') : budgetItems, 'target');
      const detail = [status.caption, status.detail].filter(Boolean).join(' · ');
      return `<button type="button" class="overview-row" data-group="${key}">
        <span class="overview-item"><span class="overview-name">${group.label}</span>
          <span class="overview-detail${status.warning ? ' negative' : ''}">${detail}</span></span>
        <span class="overview-current actual-value amount${status.warning ? ' negative' : ''}"><span class="sr-only">当前 </span>${status.amount === undefined ? '—' : money(status.amount)}</span>
        <span class="overview-plan amount"><span class="sr-only">计划 </span>${money(target)}</span>
        ${icon('chevron', 'overview-chevron')}</button>`;
    }).join('');
    const warning = !state.received && early.rows.length && early.shortfall
      ? notice('发薪前账单缺口 ' + money(early.shortfall), early.rows.map((row) => `${escape(row.name)}${labelDate(row.due)}到期`).join('、'))
      : '';
    return `<section class="home-balance" aria-labelledby="home-balance-title">
        <h2 id="home-balance-title">${actual.available < 0 ? '可支配余额缺口' : '可自由支配余额'}</h2>
        <div class="balance-heading">
          <strong class="home-balance-value amount${balance.length >= 9 ? ' is-wide' : ''}">${balance}</strong>
          <span class="balance-plan">${expected.shortfall ? '预计缺口' : '预计剩余'}<strong class="amount">${money(expected.shortfall || expected.unassigned)}</strong></span>
        </div>
        <button class="balance-details" type="button" data-action="balance">
          <span class="balance-payday">${icon('calendar')}${payday}发薪</span>
          <span class="balance-paynote">${state.received ? '实收' : '预计'} <span class="amount">${money(state.received?.amount ?? state.plan.expected)}</span></span>
          ${icon('chevron', 'balance-chevron')}<span class="sr-only">查看余额明细</span>
        </button>
        ${mini.homeMarkup()}
      </section>
      ${warning}
      <section class="budget-overview" aria-labelledby="budget-overview-title">
        <div class="overview-heading"><h2 id="budget-overview-title">本期预算</h2>${planAction}</div>
        <div class="overview-columns" aria-hidden="true"><span>项目</span><span>当前</span><span>计划</span></div>
        ${rows}
      </section>`;
  }

  function payMarkup() {
    if (state.received) return resultMarkup();
    const presets = [...new Set([lowerPay(), state.plan.expected])];
    return `<h2 class="screen-title">确认工资到账</h2><p class="screen-intro">核对实收金额，再按计划顺序预留。已经记录的项目金额会先扣除。</p>
      <form class="pay-card" id="pay-form" novalidate>
        <label class="form-label" for="actual-amount">本期实收工资</label>
        ${currencyField(`<input id="actual-amount" name="actual" inputmode="decimal" autocomplete="off" maxlength="12" value="${escape(payDraft)}" aria-describedby="pay-difference">`)}
        <div class="amount-select" aria-label="示例工资金额">${presets.map((value) => `<button type="button" class="chip amount" data-preset="${value}">${money(value)}</button>`).join('')}</div>
        <p class="difference" id="pay-difference" aria-live="polite"></p>
      </form>${mini.paydayMarkup()}
      ${section('分配预览', '<span class="subtle">按计划顺序</span>')}
      <section class="budget-card" id="allocation-preview" aria-label="按实收金额预览"></section>
      <div id="pay-preview-summary"></div>`;
  }

  function difference(value) {
    const delta = value - state.plan.expected;
    if (delta === 0) return '与发薪前计划一致';
    return `比发薪前计划${delta < 0 ? '少' : '多'} ${money(Math.abs(delta))}`;
  }

  function updatePayPreview() {
    const input = document.querySelector('#actual-amount');
    if (!input) return;
    const value = parseMoney(input.value);
    const valid = value !== null && value > 0;
    const message = document.querySelector('#pay-difference');
    const preview = document.querySelector('#allocation-preview');
    const summary = document.querySelector('#pay-preview-summary');
    const confirm = document.querySelector('#confirm-pay');
    confirm.disabled = !valid;
    input.setAttribute('aria-invalid', String(input.value.trim() !== '' && !valid));
    message.classList.toggle('is-short', !valid || value < state.plan.expected);
    message.textContent = valid ? difference(value) : '请输入大于 ¥0 的金额，最多两位小数。';
    for (const button of main.querySelectorAll('[data-preset]')) button.setAttribute('aria-pressed', String(valid && Number(button.dataset.preset) === value));
    if (!valid) {
      preview.innerHTML = '<p class="screen-intro">输入实收金额后查看各信封能分到多少。</p>';
      summary.innerHTML = '';
      return;
    }
    const result = paydayAllocation(state, value);
    preview.innerHTML = allocationBar(result.rows, 'amount') + allocationRows(result);
    summary.innerHTML = result.unassigned ? `<div class="budget-summary"><span>未分配余额</span><strong class="amount">${money(result.unassigned)}</strong></div>` : '';
  }

  function resultMarkup() {
    const { amount, allocation } = state.received;
    return `<h2 class="screen-title">工资已分配</h2>
      <div class="result-banner${signedJustNow ? ' ding' : ''}">${icon('check')}<div><strong>到账已确认</strong><span>各项预算已按顺序预留，可记录实际付款和转入。</span></div></div>
      <div class="result-card"><p class="form-label">实际到账</p><strong class="result-amount amount">${money(amount)}</strong><p class="difference ${amount < state.plan.expected ? 'is-short' : ''}">${difference(amount)}</p></div>
      ${mini.paydayMarkup()}
      ${section('本期分配结果', allocation.shortfall ? `<span class="subtle">计划缺口 ${money(allocation.shortfall)}</span>` : '')}
      <section class="budget-card" aria-label="已确认的工资分配">${allocationBar(allocation.rows, 'amount')}${allocationRows(allocation, true)}</section>
      ${allocation.unassigned ? `<div class="budget-summary"><span>未分配余额</span><strong class="amount">${money(allocation.unassigned)}</strong></div>` : ''}`;
  }

  function entryLabel(entry) {
    if (entry.type === 'salary') return '工资到账';
    const item = state.plan.items.find((row) => row.id === entry.itemId);
    if (entry.type === 'credit-payment') {
      const charge = (state.entries ?? []).find((row) => row.id === entry.itemId);
      return (charge?.note || charge?.category || '信用消费') + '还款';
    }
    return entry.category || item?.name || '支出';
  }

  function ledgerEntries(history = false) {
    const legacy = Object.entries(state.used).map(([itemId, amount]) => {
      const kind = state.plan.items.find((row) => row.id === itemId)?.kind;
      const type = kind === 'bag' ? 'expense' : ['vault', 'trend'].includes(kind) ? 'transfer' : 'payment';
      return { type, itemId, amount, date: state.plan.date };
    });
    const salary = state.received ? [{ type: 'salary', amount: state.received.amount, date: state.plan.date }] : [];
    const entries = (state.entries ?? []).filter((entry) => history || !entry.archived);
    return [...(history ? state.archive ?? [] : []), ...legacy, ...salary, ...entries].reverse().sort((a, b) => b.date.localeCompare(a.date));
  }

  function journalMarkup(entries) {
    if (!entries.length) return '<p class="quiet-message">暂无记录</p>';
    return entries.map((entry) => {
      const positive = entry.type === 'income' || entry.type === 'salary';
      const requestLabel = entry.requestPlanned ? '已排入预算' : entry.teamRequestId ? '小队已同意' : '';
      const source = [entry.wechatId || entry.source === 'wechat' ? '微信账单' : '', requestLabel].filter(Boolean);
      const detail = [labelDate(entry.date), entry.type === 'credit' ? '信用消费' : '', ...source, entry.note].filter(Boolean).join(' · ');
      const body = `<span><strong>${escape(entryLabel(entry))}</strong><small>${escape(detail)}</small></span>
        <strong class="amount${positive ? ' positive' : ''}">${money(positive ? entry.amount : -entry.amount, { showPlus: positive })}</strong>`;
      return entry.id && !entry.archived ? `<button class="journal-row" type="button" data-entry="${escape(entry.id)}">${body}</button>`
        : `<div class="journal-row">${body}</div>`;
    }).join('');
  }

  function ledgerMarkup() {
    const filters = { all: '全部', income: '收入', expense: '消费', settlements: '还款与转入' };
    const types = { income: ['income', 'salary'], expense: ['expense', 'credit'], settlements: ['payment', 'transfer', 'credit-payment'] };
    const entries = ledgerEntries(true).filter((entry) => ledgerFilter === 'all' || types[ledgerFilter].includes(entry.type));
    return `<div class="mini-page-head"><h2 class="screen-title">收支流水</h2><button type="button" class="text-button" data-mini="import">导入微信账单</button></div>
      <div class="amount-select ledger-filters" aria-label="流水筛选">${Object.entries(filters).map(([key, label]) =>
        `<button type="button" class="chip" data-filter="${key}" aria-pressed="${ledgerFilter === key}">${label}</button>`).join('')}</div>
      <div class="budget-card wallet-card">${journalMarkup(entries)}</div>`;
  }

  function render({ focus = false, resetScroll = true } = {}) {
    membershipEntry.textContent = membershipStatus(state).mode === 'trial' ? 'Pro 试用' : 'Pro';
    if (tab === 'home') {
      main.innerHTML = homeMarkup();
      footer.innerHTML = `${state.received ? '' : '<button type="button" class="secondary" data-tab="pay">确认工资到账</button>'}
        <button type="button" class="primary" data-action="record">${icon('plus')}记一笔</button>`;
    } else if (tab === 'pay') {
      main.innerHTML = payMarkup();
      footer.innerHTML = state.received
        ? `<button type="button" class="primary" data-tab="home">${icon('wallet')}回到本期预算</button>`
        : `<button type="submit" form="pay-form" id="confirm-pay" class="primary">${icon('check')}确认到账并分配</button>`;
      updatePayPreview();
    } else if (tab === 'team') {
      main.innerHTML = mini.teamMarkup();
      footer.innerHTML = main.querySelector('[data-mini="actor"][data-key="me"][aria-pressed="true"]')
        ? '<button type="button" class="primary" data-mini="apply">申请额外支出</button>' : '';
    } else {
      main.innerHTML = ledgerMarkup();
      footer.innerHTML = '<button type="button" class="primary" data-action="record">记一笔</button>';
    }
    for (const button of document.querySelectorAll('[data-tab]')) {
      if (button.dataset.tab === tab) button.setAttribute('aria-current', button.classList.contains('journey-step') ? 'step' : 'page');
      else button.removeAttribute('aria-current');
    }
    signedJustNow = false;
    if (resetScroll) main.scrollTop = 0;
    if (focus) {
      const heading = main.querySelector('h2') || main;
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  function navigate(destination) {
    if (destination !== 'team') mini.resetRole();
    if (destination === 'ledger' && tab !== 'ledger') ledgerFilter = 'all';
    tab = destination;
    render({ focus: true });
  }

  function waitForSheetMotion() {
    return Promise.allSettled([...sheet.getAnimations(), ...sheetPanel.getAnimations()]
      .map((animation) => animation.finished));
  }

  function fitSheetToViewport() {
    if (sheet.hidden) return;
    const bounds = appBody.getBoundingClientRect();
    const viewportTop = window.visualViewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (window.visualViewport?.height ?? window.innerHeight);
    const clippedTop = Math.min(bounds.height, Math.max(0, viewportTop - bounds.top));
    const clippedBottom = Math.min(bounds.height - clippedTop, Math.max(0, bounds.bottom - viewportBottom));
    sheet.style.setProperty('--sheet-clip-top', `${clippedTop}px`);
    sheet.style.setProperty('--sheet-clip-bottom', `${clippedBottom}px`);
  }

  function showSheet(title, body) {
    if (!sheet.hidden && !sheet.classList.contains('is-visible')) return;
    sheetTitle.innerHTML = title;
    sheetBody.innerHTML = body;
    sheetBody.scrollTop = 0;
    if (!sheet.hidden) {
      sheetClose.focus({ preventScroll: true });
      return;
    }
    sheetOpener = document.activeElement;
    sheet.hidden = false;
    fitSheetToViewport();
    sheetPanel.inert = true;
    sheet.focus({ preventScroll: true });
    for (const region of sheetBackground) region.inert = true;
    // Keep focus on the stationary dialog while the panel moves into view.
    sheetPanel.getBoundingClientRect();
    sheet.classList.add('is-visible');
    const entrance = waitForSheetMotion();
    sheetMotion = entrance;
    entrance.then(() => {
      if (sheetMotion !== entrance) return;
      sheetPanel.inert = false;
      if (document.activeElement === sheet) sheetClose.focus({ preventScroll: true });
    });
  }

  async function closeSheet() {
    if (sheet.hidden || !sheet.classList.contains('is-visible')) return;
    sheet.focus({ preventScroll: true });
    sheet.classList.remove('is-visible');
    sheetPanel.inert = true;
    sheetMotion = waitForSheetMotion();
    await sheetMotion;
    sheet.hidden = true;
    sheetPanel.inert = false;
    for (const region of sheetBackground) region.inert = false;
    if (sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
    else if (sheetOpener?.dataset.mini) {
      const button = [...main.querySelectorAll('[data-mini]')].find((element) =>
        element.dataset.mini === sheetOpener.dataset.mini && element.dataset.key === sheetOpener.dataset.key);
      (button ?? document.querySelector('.tabbar [aria-current="page"]'))?.focus({ preventScroll: true });
    }
  }

  function field(label, name, value, options = {}) {
    const type = options.type ?? 'text';
    const attributes = options.decimal ? ' inputmode="decimal" maxlength="12"' : '';
    const input = `<input name="${name}" type="${type}" value="${escape(value)}" autocomplete="off"${attributes}${options.required ? ' required' : ''}>`;
    return `<label class="control${options.wide ? ' wide' : ''}">${label}${options.decimal ? currencyField(input) : input}</label>`;
  }

  function currencyField(input) {
    return `<span class="currency-field amount"><span aria-hidden="true">¥</span>${input}</span>`;
  }

  function captureEdit() {
    const data = new FormData(document.querySelector('#edit-form'));
    for (const key of ['date', 'opening', 'expected']) editDraft[key] = data.get(key);
    editDraft.items.forEach((item) => {
      item.target = data.get(`target-${item.id}`);
      if (data.has(`due-${item.id}`)) item.due = data.get(`due-${item.id}`);
      if (data.has(`name-${item.id}`)) item.name = data.get(`name-${item.id}`);
      if (data.has(`kind-${item.id}`)) {
        item.kind = data.get(`kind-${item.id}`);
        item.tone = item.kind === 'house' ? 'blue' : 'violet';
      }
    });
  }

  function editMarkup() {
    const { items } = editDraft;
    const rows = items.map((item, index) => {
      const name = escape(item.name);
      const custom = item.id.startsWith('bill-');
      const recorded = actualBudget(state).rows.some((row) => row.id === item.id && row.used > 0);
      return `<div class="edit-item"><div class="item-head"><strong>${index + 1}. ${name || '新账单'}</strong><div class="item-controls">
        <button type="button" class="icon-button" data-move="-1" data-id="${item.id}" aria-label="上移${name}" ${index === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button type="button" class="icon-button" data-move="1" data-id="${item.id}" aria-label="下移${name}" ${index === items.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        ${custom && !recorded ? `<button type="button" class="icon-button" data-remove="${item.id}" aria-label="移除${name}">${icon('close')}</button>` : ''}
        </div></div><div class="sheet-grid two">${custom ? `<label class="control wide">类型<select name="kind-${item.id}" ${recorded ? 'disabled' : ''}>
          <option value="house" ${item.kind === 'house' ? 'selected' : ''}>固定账单</option><option value="card" ${item.kind === 'card' ? 'selected' : ''}>信用还款</option>
        </select></label>${field('账单名称', `name-${item.id}`, item.name, { wide: true, required: true })}` : ''}${field('预留金额', `target-${item.id}`, item.target, { decimal: true, required: true })}${item.kind === 'card' || item.kind === 'house' ? field('到期日期', `due-${item.id}`, item.due, { type: 'date' }) : ''}</div></div>`;
    }).join('');
    return `<p>先设发薪日期和金额，再用上下按钮调整信封的分配顺序。</p>
      <form id="edit-form" novalidate><div class="sheet-grid two">${field('发薪日期', 'date', editDraft.date, { type: 'date', wide: true, required: true })}${field('预计工资', 'expected', editDraft.expected, { decimal: true, required: true })}${field('本期期初现金', 'opening', editDraft.opening, { decimal: true, required: true })}</div>
      ${rows}
      <button type="button" class="secondary" data-action="add-bill" ${items.length >= 10 ? 'disabled' : ''}>添加账单</button>
      <p role="alert" class="form-error" id="edit-error"></p><button class="primary" type="submit">保存发薪计划</button></form>`;
  }

  function openEdit() {
    if (state.received) return;
    const plan = state.plan;
    editDraft = { ...plan, expected: valueOf(plan.expected), opening: valueOf(plan.opening), items: plan.items.map((item) => ({ ...item, target: valueOf(item.target) })) };
    showSheet('编辑发薪计划', editMarkup());
  }

  function updateEdit(mutation, focusSelector) {
    const scroll = sheetBody.scrollTop;
    captureEdit();
    mutation(editDraft.items);
    showSheet('编辑发薪计划', editMarkup());
    sheetBody.scrollTop = scroll;
    const target = focusSelector && sheet.querySelector(focusSelector);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }

  async function saveEdit() {
    captureEdit();
    const expected = parseMoney(editDraft.expected);
    const opening = parseMoney(editDraft.opening);
    const items = editDraft.items.map((item) => ({ ...item, name: item.name.trim(), target: parseMoney(item.target) }));
    const invalid = items.find((item) => !item.name || item.name.length > 24 || item.target === null);
    const error = document.querySelector('#edit-error');
    if (!editDraft.date || expected === null || expected <= 0 || opening === null || invalid) {
      error.textContent = '请填写有效的发薪日和金额，账单名称限 24 个字。预计工资须大于 ¥0。';
      return;
    }
    state = { ...state, plan: { date: editDraft.date, expected, opening, items } };
    payDraft = valueOf(lowerPay());
    saveState();
    await closeSheet();
    render({ resetScroll: false });
    main.querySelector('[data-action="edit"]')?.focus({ preventScroll: true });
    announce('发薪计划已保存。');
  }

  function detailButton(label, body, attrs) {
    return `<button type="button" class="journal-row" ${attrs}><span><strong>${escape(label)}</strong><small>${escape(body)}</small></span>${icon('chevron', 'chevron')}</button>`;
  }

  function groupDetail(key, filter = '') {
    const actual = actualBudget(state);
    const group = groups[key];
    returnView = { key, filter };
    if (key === 'living') {
      const entries = ledgerEntries().filter((entry) => entry.type === 'credit' || (entry.type === 'expense' && entry.itemId));
      const totals = new Map();
      for (const entry of entries) {
        const label = entry.category || '其他';
        totals.set(label, (totals.get(label) ?? 0) + entry.amount);
      }
      const used = entries.reduce((sum, entry) => sum + entry.amount, 0);
      const breakdown = totals.size ? `<div class="amount-select category-summary"><button type="button" class="chip" data-living-filter="" aria-pressed="${!filter}">全部</button>
        ${[...totals].sort((a, b) => b[1] - a[1]).map(([label, amount]) => `<button type="button" class="chip" data-living-filter="${escape(label)}" aria-pressed="${label === filter}">${escape(label)} · ${money(amount)}</button>`).join('')}</div>` : '';
      showSheet(group.label, `<p>本期已记消费 ${money(used)}，其中信用消费在还款时扣除现金。</p>
        <button class="primary" type="button" data-action="record-living">记日常消费</button>
        ${breakdown}
        ${journalMarkup(entries.filter((entry) => !filter || (entry.category || '其他') === filter))}
        <button class="text-button" type="button" data-action="categories">管理支出分类</button>`);
      return;
    }
    const rows = groupItems(key, actual).filter((row) => row.kind !== 'trend' || row.target || row.used);
    const items = rows.map((row) => {
      const action = key === 'savings' ? '记录转入' : '记录付款';
      const helper = key === 'savings' ? '已转入 ' + money(row.used) : '已付 ' + money(row.used);
      const detail = [row.due && labelDate(row.due) + '到期', helper, '已预留 ' + money(row.reserved), '计划 ' + money(row.target)].filter(Boolean).join(' · ');
      return detailButton(row.name + ' · ' + action, detail, `data-item="${escape(row.id)}"`);
    });
    if (key === 'credit') {
      items.push(...actual.credit.map((charge) => {
        const label = charge.note || charge.category || '信用消费';
        const detail = labelDate(charge.due) + '到期 · ' + (charge.remaining ? '待还 ' + money(charge.remaining) : '已还清');
        return charge.remaining
          ? detailButton(label + ' · 记录还款', detail, `data-credit-payment="${escape(charge.id)}"`)
          : `<div class="journal-row"><span><strong>${escape(label)}</strong><small>${detail}</small></span></div>`;
      }));
    }
    const entries = ledgerEntries().filter((entry) => rows.some((row) => row.id === entry.itemId) ||
      (key === 'credit' && entry.type === 'credit-payment'));
    showSheet(group.label, `${items.join('') || '<p class="quiet-message">暂无项目</p>'}
      <h3 class="detail-heading">实际记录</h3>${journalMarkup(entries)}`);
  }

  function entryForm() {
    const { type, id, itemId, amount, category, date, due, note, editableType } = entryDraft;
    const item = state.plan.items.find((row) => row.id === itemId);
    const ordinary = type === 'expense' || type === 'credit' || type === 'income';
    const labels = { expense: '支出', income: '收入', credit: '信用消费', payment: '付款', transfer: '转入', 'credit-payment': '还款' };
    const options = type === 'income' ? incomeCategories : categories();
    const title = id ? '修改' + labels[type] : ordinary ? '记一笔' : '记录' + labels[type];
    const { remaining, limit } = membershipStatus(state);
    const quick = editableType ? `<form class="quick-entry" id="quick-entry-form">
      <div class="quick-entry-heading"><label class="form-label" for="quick-entry-text">一句话记账</label>
        <span>${remaining === null ? 'Pro · 不限次数' : `本期剩 ${remaining}/${limit} 笔`}</span></div>
      <div class="quick-entry-controls">
        <input id="quick-entry-text" name="sentence" type="text" maxlength="120" autocomplete="off"
          placeholder="例如：今天午饭 36 元" aria-describedby="quick-entry-status" value="${escape(entryDraft.quickText ?? '')}" ${remaining === 0 ? 'disabled' : ''}>
        <button type="submit" class="secondary" ${remaining === 0 ? 'disabled' : ''}>填入</button>
      </div>
      <p id="quick-entry-status" class="quick-entry-status" role="status" tabindex="-1">${remaining === 0
        ? '本期快记额度已用完，仍可在下方手动记账。' : escape(entryDraft.quickMessage ?? '')}</p>
    </form>` : '';
    const chooser = editableType ? `<div class="amount-select record-types" aria-label="记录类型">
      ${['expense', 'income', 'credit'].map((key) => `<button class="chip" type="button" data-entry-type="${key}" aria-pressed="${type === key}">${labels[key]}</button>`).join('')}</div>` : '';
    const selectedLabel = item?.name || (type === 'credit-payment' ? entryLabel(entryDraft) : '');
    showSheet(title, `${quick}${chooser}${selectedLabel && !ordinary ? `<p>${escape(selectedLabel)}</p>` : ''}
      <form id="entry-form" novalidate>
        ${ordinary ? `<fieldset class="record-categories"><legend>分类</legend><div class="amount-select">
          ${options.map((name) => `<label class="category-choice"><input type="radio" name="category" value="${escape(name)}" ${category === name ? 'checked' : ''}><span class="chip">${escape(name)}</span></label>`).join('')}</div></fieldset>` : ''}
        <div class="sheet-grid two">${field('金额', 'amount', amount, { decimal: true, required: true })}
          ${field('日期', 'date', date, { type: 'date', required: true })}
          ${type === 'credit' ? field('还款日期', 'due', due, { type: 'date', wide: true, required: true }) : ''}
          ${field('备注（选填）', 'note', note, { wide: true })}</div>
        ${type === 'expense' && !id ? '<label class="check-row"><input type="checkbox" name="from-balance">直接从可支配余额扣除</label>' : ''}
        <p role="alert" class="form-error" id="entry-error"></p>
        <button class="primary" type="submit">保存${labels[type]}</button>
      </form>`);
  }

  function openEntry(type = 'expense', itemId, existing) {
    const actual = actualBudget(state);
    const item = actual.rows.find((row) => row.id === itemId);
    const charge = actual.credit.find((entry) => entry.id === itemId);
    const amount = type === 'payment' ? Math.max(0, item.target - item.used)
      : type === 'transfer' ? item.reserved : charge?.remaining;
    entryDraft = {
      type, itemId, amount: amount ? valueOf(amount) : '',
      date: entryDate(), due: '', note: '', category: '',
      editableType: !existing && !itemId,
      ...(existing ? { ...existing, amount: valueOf(existing.amount) } : {}),
    };
    entryForm();
  }

  function entryDate() {
    return state.received && state.plan.date > demoToday ? state.plan.date : demoToday;
  }

  function captureEntry() {
    const data = new FormData(document.querySelector('#entry-form'));
    for (const key of ['category', 'amount', 'date', 'due', 'note']) {
      if (data.has(key)) entryDraft[key] = data.get(key);
    }
    const quickInput = document.querySelector('#quick-entry-text');
    if (quickInput) entryDraft.quickText = quickInput.value;
    return data;
  }

  function fillQuickEntry(form) {
    if (membershipStatus(state).remaining === 0) return;
    const input = form.elements.sentence;
    const result = parseQuickEntry(input.value, {
      date: entryDate(),
      expenseCategories: categories(),
      incomeCategories,
    });
    if (result.error) {
      input.setAttribute('aria-invalid', 'true');
      document.querySelector('#quick-entry-status').textContent = result.error;
      input.focus({ preventScroll: true });
      return;
    }
    const { entry } = result;
    entryDraft = {
      ...entryDraft, ...entry, amount: valueOf(entry.amount), quickText: input.value, quickFilled: true,
      quickMessage: entry.type === 'credit' && !entry.due
        ? '已填入，请补充还款日期后保存。'
        : '已填入，请核对后保存。',
    };
    entryForm();
    document.querySelector('#quick-entry-status').focus({ preventScroll: true });
  }

  async function refreshEntryView() {
    if (returnView?.key) {
      groupDetail(returnView.key, returnView.filter);
      render({ resetScroll: false });
      return;
    }
    const openerEntry = sheetOpener?.dataset.entry;
    await closeSheet();
    render({ resetScroll: false });
    const entryButton = [...main.querySelectorAll('[data-entry]')].find((button) => button.dataset.entry === openerEntry);
    (entryButton ?? footer.querySelector('[data-action="record"]'))?.focus({ preventScroll: true });
  }

  async function saveEntry() {
    const data = captureEntry();
    const { id, type, amount, date, due, note, category } = entryDraft;
    const actualAmount = parseMoney(amount);
    const error = document.querySelector('#entry-error');
    if (!actualAmount || !date || (['expense', 'income', 'credit'].includes(type) && !category)) {
      error.textContent = '请填写日期、大于 ¥0 的金额，并为收支选好分类。';
      return;
    }
    if (type === 'credit' && (!due || due < date)) {
      error.textContent = '请选择消费当天或之后的还款日期。';
      return;
    }
    const itemId = data.has('from-balance') ? '' : entryDraft.itemId;
    const existing = id && (state.entries ?? []).find((item) => item.id === id);
    const reconciled = existing && (existing.wechatId || existing.teamRequestId);
    if (reconciled && (actualAmount !== existing.amount || date !== existing.date)) {
      error.textContent = '已关联的账单保留原交易金额和日期，可以修改备注与分类。';
      return;
    }
    const entry = { ...existing, id: id ?? (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)), type, amount: actualAmount, date, note: note.trim().slice(0, 80), itemId };
    if (category) entry.category = category;
    if (type === 'credit') entry.due = due;
    if (entryDraft.quickFilled && membershipStatus(state).remaining === 0) {
      error.textContent = '本期快记额度已用完，请重新打开「记一笔」后手动记录。';
      return;
    }
    const next = entryDraft.quickFilled ? recordQuickEntry(state, entry) : recordEntry(state, entry);
    if (next === state) {
      error.textContent = '请核对金额。信用还款不能超过待还金额，信用消费不能改为低于已还金额。';
      return;
    }
    state = next;
    saveState();
    await refreshEntryView();
    announce(`记录已保存。可支配余额 ${money(actualBudget(state).available)}。`);
  }

  function categorySettings() {
    returnView = { key: 'living' };
    showSheet('管理支出分类', `<form id="categories-form" novalidate>
      <div class="sheet-grid two">${categories().map((label, index) => field('分类名称', 'category-' + index, label)).join('')}
      ${field('新增类别（选填）', 'new-category', '', { wide: true })}</div>
      <p role="alert" class="form-error" id="category-error"></p>
      <button class="primary" type="submit">保存分类</button>
    </form>`);
  }

  function saveCategories(form) {
    const data = new FormData(form);
    const current = categories();
    const names = current.map((_, index) => data.get('category-' + index).trim());
    const added = data.get('new-category').trim();
    if (added) names.push(added);
    if (new Set(names).size !== names.length || names.some((name) => !name || name.length > 12)) {
      document.querySelector('#category-error').textContent = '分类需有名称、互不重复，且每项最多 12 个字。';
      return;
    }
    const entries = (state.entries ?? []).map((entry) => {
      const index = current.indexOf(entry.category);
      return index !== -1 && ['expense', 'credit'].includes(entry.type) ? { ...entry, category: names[index] } : entry;
    });
    state = { ...state, categories: names, entries };
    saveState();
    groupDetail('living');
  }

  function balanceDetail() {
    returnView = null;
    const { cash, reservedTotal, available } = actualBudget(state);
    const entries = ledgerEntries().filter((entry) => entry.type === 'income' || (entry.type === 'expense' && !entry.itemId));
    showSheet('可支配余额明细', `<dl class="balance-breakdown">
      <div><dt>本期现金余额</dt><dd>${money(cash)}</dd></div>
      <div><dt>各项尚未动用的预留</dt><dd>${money(reservedTotal)}</dd></div>
      <div><dt>可自由支配余额</dt><dd>${money(available)}</dd></div></dl>
      <h3 class="detail-heading">临时收入与直接支出</h3>${journalMarkup(entries)}`);
  }

  function openMembership() {
    const { mode, remaining, limit } = membershipStatus(state);
    const trial = mode === 'trial';
    showSheet('PayDing Pro', `
      <p class="membership-status">${trial ? '当前体验 Pro 试用' : `当前为免费版 · 本期快记剩 ${remaining}/${limit} 笔`}</p>
      <div class="membership-card">
        <div class="membership-plan"><h3>免费版</h3><strong class="amount">${money(0)}</strong></div>
        <p>手动记账、流水、工资预算分配和账单管理。本期可试用 ${limit} 笔一句话记账。</p>
      </div>
      <div class="membership-card pro-plan">
        <div class="membership-plan"><h3>PayDing Pro</h3><strong class="membership-price"><span class="amount">${money(990)}</span>/月 · <span class="amount">${money(6800)}</span>/年</strong></div>
        <p><strong>已可用</strong>　不限次数的一句话记账</p>
        <p><strong>规划中</strong>　批量导账、购买力模拟、浮动工资自动分配、跨期趋势分析</p>
      </div>
      <button type="button" class="primary" data-action="switch-membership">${trial ? '切换到免费版体验' : '开启 Pro 试用演示'}</button>
      <p class="membership-disclaimer">价格和试用仅用于演示，不会产生扣费。</p>`);
  }

  function openSettings() {
    showSheet('演示设置', `<p>PayDing 使用本浏览器里的演示数据。确认分配会在预算里预留金额。</p><div class="sheet-grid"><button type="button" class="secondary" data-action="sound" aria-pressed="${soundEnabled}">到账提示音 · ${soundEnabled ? '已开启' : '已关闭'}</button><button type="button" class="danger" data-action="reset">重置演示</button></div>`);
  }

  function askReset() {
    showSheet('重置演示', '<p>本浏览器内编辑的计划和已记录的支出会恢复为初始样例。</p><div class="sheet-grid"><button class="danger" type="button" data-action="confirm-reset">恢复示例</button><button class="secondary" type="button" data-action="close">取消</button></div>');
  }

  async function reset() {
    state = prepareTeam(sampleState());
    payDraft = valueOf(lowerPay());
    ledgerFilter = 'all';
    mini.resetRole();
    saveState();
    await closeSheet();
    tab = 'home';
    render({ focus: true });
    announce('已恢复发薪计划示例。');
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.mini) { mini.handleClick(button); return; }
    if (button.dataset.tab) {
      navigate(button.dataset.tab);
      return;
    }
    if (button.dataset.preset) {
      payDraft = valueOf(Number(button.dataset.preset));
      document.querySelector('#actual-amount').value = payDraft;
      updatePayPreview();
      return;
    }
    if (button.dataset.group) { groupDetail(button.dataset.group); return; }
    if (button.hasAttribute('data-living-filter')) { groupDetail('living', button.dataset.livingFilter); return; }
    if (button.dataset.filter) {
      ledgerFilter = button.dataset.filter;
      render({ resetScroll: false });
      main.querySelector(`[data-filter="${ledgerFilter}"]`).focus();
      return;
    }
    if (button.dataset.entry) {
      if (!sheet.contains(button)) returnView = null;
      const entry = (state.entries ?? []).find((record) => record.id === button.dataset.entry);
      if (entry) openEntry(entry.type, entry.itemId, entry);
      return;
    }
    if (button.dataset.item) {
      const item = state.plan.items.find((row) => row.id === button.dataset.item);
      if (item) openEntry(['vault', 'trend'].includes(item.kind) ? 'transfer' : 'payment', item.id);
      return;
    }
    if (button.dataset.creditPayment) { openEntry('credit-payment', button.dataset.creditPayment); return; }
    if (button.dataset.entryType) {
      if (button.dataset.entryType !== entryDraft.type) {
        captureEntry();
        entryDraft.type = button.dataset.entryType;
        entryDraft.category = '';
        entryForm();
        sheet.querySelector('[aria-pressed="true"]').focus();
      }
      return;
    }
    if (button.dataset.move) {
      const { move, id } = button.dataset;
      updateEdit((items) => {
        const index = items.findIndex((item) => item.id === id);
        const destination = index + Number(move);
        if (destination < 0 || destination >= items.length) return;
        [items[index], items[destination]] = [items[destination], items[index]];
      }, `[data-move="${move}"][data-id="${id}"]:not(:disabled), [data-id="${id}"]:not(:disabled)`);
      return;
    }
    if (button.dataset.remove) {
      updateEdit((items) => items.splice(items.findIndex((item) => item.id === button.dataset.remove), 1), '[data-action="add-bill"]');
      return;
    }
    switch (button.dataset.action) {
      case 'edit': openEdit(); break;
      case 'balance': balanceDetail(); break;
      case 'record': returnView = null; openEntry(); break;
      case 'record-living': openEntry(); break;
      case 'categories': categorySettings(); break;
      case 'membership': openMembership(); break;
      case 'switch-membership':
        state = setMembership(state, membershipStatus(state).mode === 'trial' ? 'free' : 'trial');
        saveState();
        render({ resetScroll: false });
        openMembership();
        announce(membershipStatus(state).mode === 'trial' ? '已切换到 Pro 试用。' : '已切换到免费版。');
        break;
      case 'settings': openSettings(); break;
      case 'close': closeSheet(); break;
      case 'reset': askReset(); break;
      case 'confirm-reset': reset(); break;
      case 'sound':
        soundEnabled = !soundEnabled;
        writeStorage(audioKey, soundEnabled ? 'on' : 'off');
        button.setAttribute('aria-pressed', String(soundEnabled));
        button.textContent = `到账提示音 · ${soundEnabled ? '已开启' : '已关闭'}`;
        if (soundEnabled) playDing();
        break;
      case 'add-bill': {
        const id = `bill-${Date.now()}`;
        updateEdit((items) => items.push({ id, name: '新账单', target: '0', due: '', kind: 'house', tone: 'blue' }), `[name="name-${id}"]`);
        sheet.querySelector(`[name="name-${id}"]`)?.scrollIntoView({ block: 'center' });
        break;
      }
      default: break;
    }
  });

  document.addEventListener('change', (event) => {
    if (event.target.id === 'mini-bill-file') mini.loadFile(event.target);
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'quick-entry-text') {
      event.target.removeAttribute('aria-invalid');
      document.querySelector('#quick-entry-status').textContent = '';
      entryDraft.quickMessage = '';
    } else if (event.target.id === 'actual-amount') {
      payDraft = event.target.value;
      updatePayPreview();
    } else mini.handleInput(event.target);
  });

  document.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.id === 'pay-form') {
      const next = confirmPay(state, parseMoney(payDraft));
      if (next === state) return;
      state = next;
      saveState();
      playDing();
      signedJustNow = true;
      render({ focus: true });
      announce(`工资 ${money(state.received.amount)} 已确认并分配。`);
    } else if (form.id === 'edit-form') saveEdit();
    else if (form.id === 'quick-entry-form') fillQuickEntry(form);
    else if (form.id === 'entry-form') saveEntry();
    else if (form.id === 'categories-form') saveCategories(form);
    else if (form.id.startsWith('mini-')) mini.handleSubmit(form, event.submitter);
  });

  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) closeSheet();
  });
  sheet.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSheet();
      return;
    }
    if (event.key !== 'Tab') return;
    if (sheetPanel.inert) {
      event.preventDefault();
      return;
    }
    const controls = [...sheetPanel.querySelectorAll('button, input, select, textarea, a[href]')]
      .filter((control) => !control.disabled && control.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    const active = document.activeElement;
    if (active === sheet || active === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });
  window.addEventListener('resize', fitSheetToViewport);
  window.addEventListener('scroll', fitSheetToViewport, { passive: true });
  window.visualViewport?.addEventListener('resize', fitSheetToViewport);
  window.visualViewport?.addEventListener('scroll', fitSheetToViewport, { passive: true });
  saveState();
  render();
}());
