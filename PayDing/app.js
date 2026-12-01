(function () {
  'use strict';

  const { allocate, confirmPay, demoToday, earlyBills, parseMoney, recordUse, sampleState } = globalThis.PayDingBudget;
  const storageKey = 'payding-demo-v1';
  const audioKey = 'payding-demo-sound';
  const main = document.querySelector('#phone-content');
  const footer = document.querySelector('#phone-action');
  const sheet = document.querySelector('#sheet');
  const announcer = document.querySelector('#announcer');
  const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
  const escape = (value) => String(value).replace(/[&<>"']/g, (symbol) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);
  const icon = (name, css = '') => `<svg class="icon ${css}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;
  const num = (cents) => numbers.format(cents / 100);
  const money = (cents) => `¥${num(cents)}`;
  const labelDate = (date) => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`;
  const valueOf = (cents) => String(cents / 100);

  let state = loadState();
  let tab = state.received ? 'wallet' : 'plan';
  let payDraft = valueOf(lowerPay());
  let editDraft;
  let useRow;
  let signedJustNow = false;
  let soundEnabled = readStorage(audioKey) !== 'off';
  let audio;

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

  function bigAmount(value) { return `<strong class="hero-amount amount"><span class="currency">¥</span>${num(value)}</strong>`; }
  function categoryIcon(item) { return `<span class="category-icon tone-${item.tone}">${icon(item.kind)}</span>`; }
  function artwork() { return '<img class="hero-art" src="assets/payday-envelope.png" alt="" width="155" height="155" draggable="false">'; }
  function dueCopy(item) { return item.due ? `${labelDate(item.due)}到期` : ({ bag: '本期待用', vault: '短期目标', trend: '长期目标' })[item.kind] || '本期预算'; }
  function section(title, right = '') { return `<div class="section-head"><h2>${title}</h2>${right}</div>`; }

  function notice(title, detail, okay = false) {
    return `<div class="notice${okay ? ' is-ok' : ''}">${icon(okay ? 'check' : 'info')}<div><strong>${title}</strong><span>${detail}</span></div></div>`;
  }

  function allocationBar(items, key) {
    return `<div class="allocation-bar" aria-hidden="true">${items.filter((item) => item[key] > 0).map((item) => `<span class="tone-${item.tone}" style="flex:${item[key]}"></span>`).join('')}</div>`;
  }

  function planRows(items) {
    return items.map((item) => `<div class="budget-row">${categoryIcon(item)}<div><div class="label">${escape(item.name)}</div><div class="subtle">${dueCopy(item)}</div></div><span class="row-total"><strong class="amount">${money(item.target)}</strong></span></div>`).join('');
  }

  function allocationRows(result) {
    return result.rows.map((item) => {
      const status = item.target === 0 ? '本期未安排' : item.gap ? `比计划少 ${money(item.gap)}` : '已预留';
      const statusStyle = item.target ? (item.gap ? 'adjusted' : 'funded') : '';
      return `<div class="budget-row" data-allocation="${item.id}">${categoryIcon(item)}<div><div class="label">${escape(item.name)}</div><div class="subtle">计划 ${money(item.target)}</div></div><div class="row-total"><strong class="amount">${money(item.amount)}</strong><div class="subtle ${statusStyle}">${status}</div></div></div>`;
    }).join('');
  }

  function planMarkup() {
    const plan = state.plan;
    const days = Math.round((Date.parse(plan.date) - Date.parse(demoToday)) / 86400000);
    const daysLabel = days > 0 ? `还有 ${days} 天发薪` : days === 0 ? '今天发薪' : '发薪日期已到';
    const early = earlyBills(plan);
    const preview = allocate(plan.expected, plan.items);
    const earlyNames = early.rows.map((item) => escape(item.name)).join('、');
    const earlyNotice = early.rows.length ? notice('发薪前有账单到期', `${earlyNames}共 ${money(early.total)}。${early.shortfall ? `当前余额还差 ${money(early.shortfall)}。` : '当前余额可覆盖。'}`, !early.shortfall) : '';
    const editButton = state.received ? '<span class="subtle">本期已确认</span>' : `<button type="button" class="text-button" data-action="edit">编辑计划${icon('chevron')}</button>`;
    return `<section class="hero" aria-label="下次发薪">${artwork()}<p class="hero-date">${icon('calendar')}发薪日 · ${labelDate(plan.date)}</p><p class="hero-label">预计到账</p>${bigAmount(plan.expected)}<p class="hero-hint">${state.received ? '本期工资已确认' : daysLabel}</p></section>
      ${earlyNotice}
      ${section('这笔工资怎么分', editButton)}
      <section class="budget-card" aria-label="预计支出和储蓄">${allocationBar(plan.items, 'target')}${planRows(plan.items)}</section>
      <div class="budget-summary"><span>计划分配合计</span><strong class="amount">${money(preview.targetTotal)}</strong></div>
      ${preview.shortfall ? notice('计划高于预计工资', `按当前计划还差 ${money(preview.shortfall)}。`) : ''}`;
  }

  function payMarkup() {
    if (state.received) return resultMarkup();
    const presets = [...new Set([lowerPay(), state.plan.expected])];
    return `<h2 class="screen-title">确认工资到账</h2><p class="screen-intro">核对实收金额，再按计划顺序分配。</p>
      <form class="pay-card" id="pay-form" novalidate>
        <label class="form-label" for="actual-amount">本期实收工资</label>
        <div class="money-field"><span aria-hidden="true">¥</span><input id="actual-amount" name="actual" inputmode="decimal" autocomplete="off" maxlength="12" value="${escape(payDraft)}" aria-describedby="pay-difference"></div>
        <div class="amount-select" aria-label="示例工资金额">${presets.map((value) => `<button type="button" class="chip" data-preset="${value}">${money(value)}</button>`).join('')}</div>
        <p class="difference" id="pay-difference" aria-live="polite"></p>
      </form>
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
    const result = allocate(value, state.plan.items);
    preview.innerHTML = allocationBar(result.rows, 'amount') + allocationRows(result);
    summary.innerHTML = result.unassigned ? `<div class="budget-summary"><span>未分配余额</span><strong class="amount">${money(result.unassigned)}</strong></div>` : '';
  }

  function resultMarkup() {
    const { amount, allocation } = state.received;
    return `<h2 class="screen-title">工资已分配</h2>
      <div class="result-banner${signedJustNow ? ' ding' : ''}">${icon('check')}<div><strong>到账已确认</strong><span>各信封已按顺序预留。</span></div></div>
      <div class="result-card"><p class="form-label">实际到账</p>${bigAmount(amount)}<p class="difference ${amount < state.plan.expected ? 'is-short' : ''}">${difference(amount)}</p></div>
      ${section('本期分配结果', allocation.shortfall ? `<span class="subtle">计划缺口 ${money(allocation.shortfall)}</span>` : '')}
      <section class="budget-card" aria-label="已确认的工资分配">${allocationBar(allocation.rows, 'amount')}${allocationRows(allocation)}</section>
      ${allocation.unassigned ? `<div class="budget-summary"><span>未分配余额</span><strong class="amount">${money(allocation.unassigned)}</strong></div>` : ''}`;
  }

  function walletMarkup() {
    if (!state.received) return `<h2 class="screen-title">我的信封</h2><div class="empty"><span class="category-icon tone-violet">${icon('envelope')}</span><h3>等工资到账后再装入信封</h3><p>确认本期实收后，这里会显示各项可用余额。</p></div>`;
    const { allocation } = state.received;
    const totalUsed = Object.values(state.used).reduce((sum, value) => sum + value, 0);
    const remaining = state.received.amount - totalUsed;
    const rows = allocation.rows.map((row) => {
      const used = state.used[row.id] ?? 0;
      const balance = row.amount - used;
      const status = row.target === 0 ? '本期未安排' : row.amount === 0 ? '本期未分配' : used ? `已记录 ${money(used)}` : `已预留 ${money(row.amount)}`;
      const bar = row.amount > 0 ? `<div class="progress-track tone-${row.tone}" aria-hidden="true"><span style="width:${Math.round(100 * balance / row.amount)}%"></span></div>` : '';
      return `<button type="button" class="budget-row wallet-row" data-use="${row.id}" ${balance > 0 ? '' : 'disabled'}>${categoryIcon(row)}<span><span class="label">${escape(row.name)}</span><span class="subtle" style="display:block">${status}</span>${bar}</span><span class="row-total"><strong class="amount">${money(balance)}</strong></span>${icon('chevron', 'chevron')}</button>`;
    }).join('');
    const nextBill = allocation.rows.filter((row) => row.due && row.target > (state.used[row.id] ?? 0)).sort((a, b) => a.due.localeCompare(b.due))[0];
    return `<h2 class="screen-title">我的信封</h2>
      <section class="hero wallet-hero" aria-label="本期剩余">${artwork()}<p class="hero-label">本期现金剩余</p>${bigAmount(remaining)}<p class="hero-hint">含已预留与未分配金额</p></section>
      ${nextBill ? notice(`下一笔账单 · ${labelDate(nextBill.due)}`, `${escape(nextBill.name)}还需支付 ${money(nextBill.target - (state.used[nextBill.id] ?? 0))}。${nextBill.gap ? `可用预算还差 ${money(nextBill.gap)}。` : ''}`, !nextBill.gap) : ''}
      ${section('信封余额', '<span class="subtle">点按记录支出</span>')}
      <section class="budget-card wallet-card" aria-label="信封可用余额">${rows}</section>
      <div class="budget-summary"><span>未分配余额</span><strong class="amount">${money(allocation.unassigned)}</strong></div>`;
  }

  function render({ focus = false, resetScroll = true } = {}) {
    for (const button of document.querySelectorAll('[data-tab]')) {
      if (button.dataset.tab === tab) button.setAttribute('aria-current', button.classList.contains('journey-step') ? 'step' : 'page');
      else button.removeAttribute('aria-current');
    }
    if (tab === 'plan') {
      main.innerHTML = planMarkup();
      footer.innerHTML = `<button type="button" class="primary" data-tab="pay">${icon('ding')}${state.received ? '查看到账结果' : '确认工资到账'}</button>`;
    } else if (tab === 'pay') {
      main.innerHTML = payMarkup();
      footer.innerHTML = state.received ? `<button type="button" class="primary" data-tab="wallet">${icon('envelope')}查看我的信封</button>` : `<button type="submit" form="pay-form" id="confirm-pay" class="primary">${icon('check')}确认到账并分配</button>`;
      updatePayPreview();
    } else {
      main.innerHTML = walletMarkup();
      footer.innerHTML = state.received ? '' : `<button type="button" class="primary" data-tab="pay">${icon('ding')}去确认工资到账</button>`;
    }
    signedJustNow = false;
    if (resetScroll) main.scrollTop = 0;
    if (focus) {
      const heading = main.querySelector('h2') || main;
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  function positionSheet() {
    if (!sheet.open) return;
    const device = document.querySelector('#device');
    const bounds = device.querySelector('.device-screen').getBoundingClientRect();
    const gap = Number.parseFloat(getComputedStyle(device).getPropertyValue('--sheet-gap'));
    const bottom = Math.max(gap, innerHeight - bounds.bottom + gap);
    const left = Math.max(gap, bounds.left + gap);
    const right = Math.min(innerWidth - gap, bounds.right - gap);
    sheet.style.setProperty('--sheet-left', `${left}px`);
    sheet.style.setProperty('--sheet-width', `${right - left}px`);
    sheet.style.setProperty('--sheet-bottom', `${bottom}px`);
    sheet.style.setProperty('--sheet-max-height', `${Math.max(180, Math.min(innerHeight - bottom - 16, bounds.height - 18))}px`);
  }

  function showSheet(title, body) {
    sheet.innerHTML = `<div class="sheet-grabber" aria-hidden="true"></div><div class="sheet-header"><h2 id="sheet-title">${title}</h2><button type="button" class="icon-button" data-action="close" aria-label="关闭" autofocus>${icon('close')}</button></div>${body}`;
    if (!sheet.open) sheet.showModal();
    positionSheet();
  }

  function field(label, name, value, options = {}) {
    const type = options.type ?? 'text';
    const attributes = options.decimal ? ' inputmode="decimal" maxlength="12"' : '';
    return `<label class="control${options.wide ? ' wide' : ''}">${label}<input name="${name}" type="${type}" value="${escape(value)}" autocomplete="off"${attributes}${options.required ? ' required' : ''}></label>`;
  }

  function captureEdit() {
    const data = new FormData(document.querySelector('#edit-form'));
    for (const key of ['date', 'opening', 'expected']) editDraft[key] = data.get(key);
    editDraft.items.forEach((item) => {
      item.target = data.get(`target-${item.id}`);
      if (data.has(`due-${item.id}`)) item.due = data.get(`due-${item.id}`);
      if (data.has(`name-${item.id}`)) item.name = data.get(`name-${item.id}`);
    });
  }

  function editMarkup() {
    const { items } = editDraft;
    const rows = items.map((item, index) => {
      const name = escape(item.name);
      const custom = item.id.startsWith('bill-');
      return `<div class="edit-item"><div class="item-head"><strong>${index + 1}. ${name || '新账单'}</strong><div class="item-controls">
        <button type="button" class="icon-button" data-move="-1" data-id="${item.id}" aria-label="上移${name}" ${index === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button type="button" class="icon-button" data-move="1" data-id="${item.id}" aria-label="下移${name}" ${index === items.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        ${custom ? `<button type="button" class="icon-button" data-remove="${item.id}" aria-label="移除${name}">${icon('close')}</button>` : ''}
        </div></div><div class="sheet-grid two">${custom ? field('账单名称', `name-${item.id}`, item.name, { wide: true, required: true }) : ''}${field('预留金额', `target-${item.id}`, item.target, { decimal: true, required: true })}${item.kind === 'card' || item.kind === 'house' ? field('到期日期', `due-${item.id}`, item.due, { type: 'date' }) : ''}</div></div>`;
    }).join('');
    return `<p>先设发薪日期和金额，再用上下按钮调整信封的分配顺序。</p>
      <form id="edit-form" novalidate><div class="sheet-grid two">${field('发薪日期', 'date', editDraft.date, { type: 'date', wide: true, required: true })}${field('预计工资', 'expected', editDraft.expected, { decimal: true, required: true })}${field('发薪前可用余额', 'opening', editDraft.opening, { decimal: true, required: true })}</div>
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
    const scroll = sheet.scrollTop;
    captureEdit();
    mutation(editDraft.items);
    showSheet('编辑发薪计划', editMarkup());
    sheet.scrollTop = scroll;
    const target = focusSelector && sheet.querySelector(focusSelector);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }

  function saveEdit() {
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
    sheet.close();
    render({ resetScroll: false });
    main.querySelector('[data-action="edit"]')?.focus({ preventScroll: true });
    announce('发薪计划已保存。');
  }

  function openUse(id) {
    const row = state.received?.allocation.rows.find((item) => item.id === id);
    if (!row) return;
    const remaining = row.amount - (state.used[id] ?? 0);
    if (remaining <= 0) return;
    useRow = id;
    const action = row.kind === 'vault' || row.kind === 'trend' ? '记录转入' : row.due ? '记录付款' : '记录支出';
    showSheet(`${escape(row.name)} · ${action}`, `<p>当前信封可用 ${money(remaining)}。</p><form id="use-form" novalidate>${field('实际金额', 'amount', row.kind === 'bag' ? '' : valueOf(remaining), { decimal: true, required: true })}<p class="form-error" role="alert" id="use-error"></p><button class="primary" type="submit">${action}</button></form>`);
  }

  function saveUse(form) {
    const amount = parseMoney(new FormData(form).get('amount'));
    const next = recordUse(state, useRow, amount);
    if (next === state) {
      document.querySelector('#use-error').textContent = '请输入大于 ¥0 且不超过信封可用余额的金额。';
      return;
    }
    state = next;
    saveState();
    sheet.close();
    render({ resetScroll: false });
    announce(`已记录 ${money(amount)}，信封余额已更新。`);
  }

  function openSettings() {
    showSheet('演示设置', `<p>PayDing 使用本浏览器里的演示数据。确认分配会在预算里预留金额。</p><div class="sheet-grid"><button type="button" class="secondary" data-action="sound" aria-pressed="${soundEnabled}">到账提示音 · ${soundEnabled ? '已开启' : '已关闭'}</button><button type="button" class="danger" data-action="reset">重置演示</button></div>`);
  }

  function askReset() {
    showSheet('重置演示', '<p>本浏览器内编辑的计划和已记录的支出会恢复为初始样例。</p><div class="sheet-grid"><button class="danger" type="button" data-action="confirm-reset">恢复示例</button><button class="secondary" type="button" data-action="close">取消</button></div>');
  }

  function reset() {
    state = sampleState();
    payDraft = valueOf(lowerPay());
    saveState();
    sheet.close();
    tab = 'plan';
    render({ focus: true });
    announce('已恢复发薪计划示例。');
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.tab) {
      tab = button.dataset.tab;
      render({ focus: true });
      return;
    }
    if (button.dataset.preset) {
      payDraft = valueOf(Number(button.dataset.preset));
      document.querySelector('#actual-amount').value = payDraft;
      updatePayPreview();
      return;
    }
    if (button.dataset.use) { openUse(button.dataset.use); return; }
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
      case 'settings': openSettings(); break;
      case 'close': sheet.close(); break;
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
        updateEdit((items) => items.push({ id, name: '新账单', target: '0', due: '', kind: 'card', tone: 'violet' }), `[name="name-${id}"]`);
        sheet.querySelector(`[name="name-${id}"]`)?.scrollIntoView({ block: 'center' });
        break;
      }
      default: break;
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'actual-amount') {
      payDraft = event.target.value;
      updatePayPreview();
    }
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
    else if (form.id === 'use-form') saveUse(form);
  });

  window.addEventListener('resize', positionSheet);
  window.addEventListener('scroll', positionSheet, { passive: true });
  render();
}());
