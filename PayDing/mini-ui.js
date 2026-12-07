(function () {
  'use strict';

  const { actualBudget, formatMoney: money, parseMoney } = globalThis.PayDingBudget;
  const { applyImport, approvalThreshold, availableImports, createTeam, defer, eligibleVoters, exampleCsv, importPreview, inviteDetails,
    inviteUrl, joinTeam, membersOf, nextMonth, planRequest, propose, readCsv, readyToReview, requestStatus, revise, rollPayday, settle,
    teamState, vote, withdraw } = globalThis.PayDingMiniData;
  const statusLabels = { pending: '待表态', approved: '已同意 · 待付款', rejected: '建议调整', booked: '已记账',
    deferred: '等发薪再看', expired: '已过期', withdrawn: '已撤回', planned: '已排入预算' };
  const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function create({ getState, setState, render, navigate, entryDate, showSheet, closeSheet, announce, escape, field, icon }) {
    let actor = 'me';
    let selected;
    let importData;
    let inviteView;
    let teamFilter = 'todo';
    const votesOf = (request) => Object.values(request.votes).filter((item) => item === 'yes').length;
    const badge = (request) => {
      const status = requestStatus(request);
      return `<span class="mini-badge ${status}">${statusLabels[status]}</span>`;
    };
    const control = (label, action, kind = 'secondary', key = '') => `<button class="${kind}" type="button" data-mini="${action}"${key ? ` data-key="${escape(key)}"` : ''}>${label}</button>`;
    const error = '<p class="form-error" role="alert" id="mini-error"></p>';
    const setError = (message) => { const element = document.querySelector('#mini-error'); if (element) element.textContent = message; };
    const requestFor = (id) => teamState(getState()).requests.find((item) => item.id === id);
    const amountText = (cents) => money(cents, { currency: false });
    const dateText = (date) => date.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/, '$1年$2月$3日');
    const currentTeam = () => teamState(getState());
    const electorateOf = (request) => eligibleVoters(currentTeam(), request);

    function progress(request) {
      if (requestStatus(request) !== 'pending') return '';
      const votes = votesOf(request);
      const time = request.deadline ? new Intl.DateTimeFormat('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(request.deadline) : '';
      const required = approvalThreshold(electorateOf(request));
      return `已有 ${votes} 位同意，还差 ${Math.max(0, required - votes)} 位${time ? ` · ${time} 截止` : ''}`;
    }

    function requestCard(request) {
      return `<button type="button" class="mini-request" data-mini="request" data-key="${escape(request.id)}">
        <span class="mini-line">${badge(request)}<span class="mini-state-amount amount">${money(request.paidAmount ?? request.amount)}</span></span>
        <strong class="mini-request-title">${escape(request.title)}</strong>
        ${progress(request) ? `<small>${progress(request)}</small>` : ''}</button>`;
    }

    function homeMarkup() {
      const count = teamState(getState()).requests.filter((request) => ['pending', 'approved', 'planned'].includes(requestStatus(request))).length;
      return `<div class="mini-home-actions">${control('申请额外支出', 'apply', 'text-button')}
        ${count ? control(`查看申请 · ${count}`, 'team', 'text-button') : ''}</div>`;
    }

    function paydayMarkup() {
      const state = getState();
      const deferred = teamState(state).requests.filter((request) => request.status === 'deferred');
      const planned = teamState(state).requests.filter((request) => request.status === 'planned');
      const waiting = deferred.some((request) => !readyToReview(state, request));
      return `${deferred.length ? `<section class="mini-pay-review" aria-labelledby="mini-pay-review-title">
        <div class="section-head"><h2 id="mini-pay-review-title">发薪再看</h2><span class="subtle">${deferred.length} 笔</span></div>
        <p>${waiting ? '确认相应一期到账后，再用新余额判断。' : '工资已分配，可以重新看看这几笔支出。'}</p>
        ${deferred.map(requestCard).join('')}
        ${state.received && waiting ? control('模拟下次工资到账', 'next-pay') : ''}</section>` : ''}
        ${planned.length ? `<section class="mini-pay-review" aria-labelledby="mini-planned-title">
        <div class="section-head"><h2 id="mini-planned-title">已加入预算</h2><span class="subtle">${planned.length} 笔待付款</span></div>
        ${planned.map(requestCard).join('')}</section>` : ''}`;
    }

    function teamMarkup() {
      const team = currentTeam();
      const members = membersOf(team);
      const joined = Object.keys(members).length - 1;
      const sample = !team.members;
      const shared = team.requests.filter((request) => request.deadline || request.afterPay === undefined);
      const todo = shared.filter((request) => requestStatus(request) === 'pending' && electorateOf(request).includes(actor) && !request.votes[actor]);
      const requests = actor === 'me' ? team.requests : teamFilter === 'todo' ? todo : shared;
      const filters = actor === 'me' ? '<h2>我的申请</h2>' : `<div class="amount-select" aria-label="小队申请列表">
        <button type="button" class="chip" data-mini="team-filter" data-key="todo" aria-pressed="${teamFilter === 'todo'}">待我表态 · ${todo.length}</button>
        <button type="button" class="chip" data-mini="team-filter" data-key="all" aria-pressed="${teamFilter === 'all'}">申请记录</button></div>`;
      const teamHint = sample ? '4 位体验成员 · 可切换身份' : joined ? `${joined + 1} 位成员 · 已加入 ${joined} 位好友` : '等待好友接受邀请';
      const invite = actor === 'me' && (sample || joined < 3)
        ? control(sample ? '建队发邀请' : '邀请微信好友', sample ? 'new-team' : 'invite', 'mini-wechat') : '';
      return `<div class="mini-page-head"><h2 class="screen-title">预算小队</h2>${invite}</div>
        <section class="mini-team-card"><div class="mini-team-heading"><span class="mini-team-mark">${icon('team')}</span><div><h3>${escape(team.name)}</h3><p>${teamHint}</p></div></div>
        <div class="mini-team-bottom"><div class="mini-avatars" aria-label="小队成员">${Object.values(members).map((name, index) => `<span class="mini-avatar avatar-${index}" title="${escape(name)}">${escape(Array.from(name).at(-1))}</span>`).join('')}</div>${control('审批规则', 'team-rules', 'text-button')}</div></section>
        ${joined ? `<div class="section-head"><h2>体验身份</h2><span class="subtle">切换队友表态</span></div>
        <div class="mini-actors" aria-label="体验身份">${Object.entries(members).map(([id, name]) => `<button type="button" class="chip" data-mini="actor" data-key="${id}" aria-pressed="${actor === id}">${escape(name)}</button>`).join('')}</div>` : ''}
        <div class="section-head mini-request-heading">${filters}</div>
        ${requests.map(requestCard).join('') || `<div class="budget-card mini-empty">${joined ? '这里暂时没有申请。' : '第一位好友加入后，就可以发起小队申请。'}</div>`}`;
    }

    function teamFooter() {
      return actor === 'me' && eligibleVoters(currentTeam()).length ? control('申请额外支出', 'apply', 'primary') : '';
    }

    function inviteCard(team, subtitle) {
      return `<div class="mini-invite-card"><span class="mini-team-mark">${icon('team')}</span><div><span class="mini-invite-brand">PayDing · 小队邀请</span>
        <strong>${escape(team.name)}</strong><p>${subtitle}</p></div></div>`;
    }

    function showInvite() {
      const team = currentTeam();
      if (!team.members || eligibleVoters(team).length >= 3) return;
      const url = inviteUrl(team, location.href);
      showSheet('邀请微信好友', `${inviteCard(team, '好友打开邀请后，点「加入小队」。')}
        <div class="sheet-grid">${control('发给微信好友', 'share-invite', 'mini-wechat')}
          <label class="control mini-invite-link">邀请链接<input id="mini-invite-url" value="${escape(url)}" readonly></label>
          ${control('复制邀请链接', 'copy-invite')}${control('体验好友打开邀请', 'preview-invite', 'text-button')}</div>
        <p id="mini-invite-status" class="mini-form-note" role="status"></p>`);
    }

    async function copyInvitation() {
      const input = document.querySelector('#mini-invite-url');
      if (!input) return;
      const feedback = document.querySelector('#mini-invite-status');
      try {
        await navigator.clipboard.writeText(input.value);
        feedback.textContent = '邀请链接已复制，可粘贴到微信聊天。';
      } catch {
        if (!input.isConnected) return;
        input.focus();
        input.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { /* Manual copy remains available. */ }
        feedback.textContent = copied ? '邀请链接已复制，可粘贴到微信聊天。' : '请复制选中的链接，然后在微信聊天中发送。';
      }
    }

    async function shareInvitation() {
      const team = currentTeam();
      const data = { title: `加入 PayDing 小队「${team.name}」`, url: inviteUrl(team, location.href) };
      const feedback = document.querySelector('#mini-invite-status');
      if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) { await copyInvitation(); return; }
      try {
        feedback.textContent = '请在系统分享菜单中选择微信好友。';
        await navigator.share(data);
        feedback.textContent = '邀请链接已交给系统分享。';
      } catch (cause) {
        if (!feedback.isConnected) return;
        if (cause.name === 'AbortError') feedback.textContent = '已取消分享。';
        else await copyInvitation();
      }
    }

    function inviteAccepted(invite, local) {
      showSheet(local ? '好友已加入' : '已接受邀请', `${inviteCard(invite, local ? '小队成员已更新。' : '接受结果已记录在当前浏览器。')}
        ${local ? control('回到小队', 'team-after-invite', 'primary') : `<p>这是网页演示版，接受结果不会跨设备同步。</p>${control('完成', 'close-invite', 'primary')}`}`);
    }

    function openInvite(invite, simulate = false) {
      if (!invite) return;
      inviteView = { invite, simulate };
      if (!simulate && getState().joinedInvites?.includes(invite.id)) { inviteAccepted(invite, false); return; }
      const limit = eligibleVoters(currentTeam()).length;
      const join = simulate ? `<form id="mini-join-form" novalidate>${field('好友昵称', 'name', `微信好友 ${limit + 1}`, { required: true })}
        ${error}<button type="submit" class="primary">加入小队</button></form>` : `${control('加入小队', 'accept-invite', 'primary')}
        <p class="mini-form-note">网页版演示 · 接受邀请记录保存在当前浏览器。</p>`;
      showSheet(simulate ? '好友视角 · 小队邀请' : '加入预算小队', `${inviteCard(invite, '一起为计划外的花费把把关。')}${join}`);
    }

    async function finishInvite() {
      if (inviteDetails(location.hash)) {
        const url = new URL(location.href);
        url.hash = '';
        history.replaceState(null, '', url);
      }
      await closeSheet();
    }

    function requestPanel() {
      const state = getState();
      const request = requestFor(selected);
      if (!request) return;
      const status = requestStatus(request);
      const owner = actor === 'me';
      const electorate = electorateOf(request);
      const members = membersOf(currentTeam());
      const canVote = !owner && electorate.includes(actor) && status === 'pending' && !request.votes[actor];
      const canBook = owner && ['approved', 'planned'].includes(status);
      const review = owner && readyToReview(state, request);
      const showImpact = owner && !['booked', 'withdrawn', 'planned'].includes(status) && (status !== 'deferred' || review);
      const links = canBook ? availableImports(state, request) : [];
      let actions = '';
      if (canVote) {
        actions = `<div class="sheet-grid mini-vote-form">${field('给一句建议（选填）', 'reason', '')}<div class="amount-select" aria-label="快捷建议">
          ${control('等发薪', 'vote-reason', 'chip', '等发薪')}${control('看看便宜的', 'vote-reason', 'chip', '看看便宜的')}</div>
          <div class="mini-pair">${control('建议暂缓', 'vote-no')}${control('同意', 'vote-yes', 'primary')}</div></div>`;
      } else if (owner) {
        const change = !['booked', 'withdrawn', 'planned', 'deferred'].includes(status) || review;
        const delay = !['booked', 'withdrawn', 'planned', 'deferred'].includes(status) || review;
        actions = `<div class="sheet-grid">
          ${links.map((entry) => control(`关联 ${escape(entry.note || '微信支出')} · ${money(entry.amount)}`, 'book-link', 'secondary', entry.id)).join('')}
          ${canBook && !links.length ? control('记录实际付款', 'book', 'primary') : ''}
          ${review ? control('加入本期预算', 'plan', 'primary') : ''}
          ${change ? control(status === 'pending' || status === 'approved' ? '修改并重新申请' : '重新申请', 'revise') : ''}
          ${delay ? control('下次发薪再看', 'defer') : ''}
          ${!['booked', 'withdrawn'].includes(status) ? control(status === 'planned' ? '取消预留' : '撤回申请', 'withdraw', 'text-button') : ''}</div>`;
      }
      const voteLog = request.deadline || Object.keys(request.votes).length ? `<div class="mini-votes">${electorate.map((id) =>
        `<div><div class="mini-line"><span>${escape(members[id])}</span><span class="subtle">${({ yes: '同意', no: '建议暂缓' })[request.votes[id]] ?? '未表态'}</span></div>
        ${request.reasons?.[id] ? `<p>${escape(request.reasons[id])}</p>` : ''}</div>`).join('')}</div>` : '';
      showSheet('预算申请', `<div class="mini-detail"><div class="mini-line"><strong>${escape(request.title)}</strong><strong class="amount">${money(request.paidAmount ?? request.amount)}</strong></div>
        <div class="mini-state-line">${badge(request)}${progress(request) ? `<small>${progress(request)}</small>` : ''}</div>
        ${request.detail ? `<p>${escape(request.detail)}</p>` : ''}${request.alternative ? `<p>备选 · ${escape(request.alternative)}</p>` : ''}
        ${owner && status === 'deferred' && !review ? '<p>在「到账」页确认下次工资后回看。</p>' : ''}
        ${status === 'planned' ? '<p>已从自由支配余额预留，登记付款后按实际金额结算。</p>' : ''}
        ${!owner ? '<p>资金来源 · 自由支配余额</p>' : ''}</div>
        ${showImpact ? impactPanel(request.amount) : ''}${voteLog}${actions}${error}`);
    }

    function impact(amount) {
      const state = getState();
      const { available } = actualBudget(state);
      const remaining = Number.isSafeInteger(amount) && amount > 0 ? available - amount : null;
      return `<div class="mini-impact-head"><span>本期自由支配</span><strong class="amount">${money(available)}</strong></div>
        ${remaining === null ? '<p>填写金额后查看预计余额。</p>' : `<div class="mini-impact-result${remaining < 0 ? ' negative' : ''}">
          <span>${remaining < 0 ? '预计还差' : '买完预计剩'}</span><strong class="amount">${money(remaining < 0 ? -remaining : remaining)}</strong></div>`}
        <p>${remaining < 0 ? '可以调整金额，或等下次发薪再看。' : '已分配的房租、还款和储蓄不动。'}${state.received ? '' : ' 预计工资未计入。'}</p>`;
    }

    function impactPanel(amount) {
      return `<section class="mini-impact" id="mini-impact" role="status">${impact(amount)}</section>`;
    }

    function openApplication(request = {}) {
      actor = 'me';
      showSheet(request.id ? '重新申请' : '申请额外支出', `<form id="mini-apply-form" data-key="${escape(request.id || '')}" novalidate>
        <div class="sheet-grid two">${field('想买什么', 'title', request.title || '', { wide: true, required: true })}
        ${field('预计金额', 'amount', request.amount ? amountText(request.amount) : '', { wide: true, decimal: true, required: true })}
        <label class="control wide">为什么想买<textarea name="detail" rows="2" maxlength="80" required>${escape(request.detail || '')}</textarea></label>
        ${field('备选方案（选填）', 'alternative', request.alternative || '', { wide: true })}</div>
        ${impactPanel(request.amount)}${error}<p class="mini-form-note">队友会看到用途、金额、理由和备选方案。</p>
        <div class="sheet-grid">${electorateOf().length ? `<button type="submit" class="primary">${request.id ? '重新发给小队' : '发给小队'}</button>` :
          control('先邀请一位微信好友', 'invite', 'primary')}
        ${request.id ? '' : '<button type="submit" class="secondary" value="defer">下次发薪再看</button>'}</div></form>`);
    }

    function handleInput(input) {
      if (input.form?.id !== 'mini-apply-form' || input.name !== 'amount') return;
      document.querySelector('#mini-impact').innerHTML = impact(parseMoney(input.value));
      setError('');
    }

    function paymentPanel(request) {
      showSheet('记录实际付款', `<p>${escape(request.title)} · ${request.status === 'planned' ? '已预留' : '已同意'} ${money(request.amount)}</p>
        <p>${request.status === 'planned' ? '实付低于预留时，差额回到自由支配余额。' : '可登记更低的实付金额。超出同意金额时，请修改并重新申请。'}</p>
        <form id="mini-book-form" novalidate>${field('实付金额', 'amount', amountText(request.amount), { decimal: true, required: true })}
        ${error}<button type="submit" class="primary">确认已付款</button></form>`);
    }

    function nextPayPanel() {
      const state = getState();
      if (!state.received) return;
      const date = nextMonth(state.plan.date);
      showSheet('模拟下次工资到账', `<p>${dateText(date)} · 沿用本期的常规预算。上期未用的预留继续保留。</p>
        <form id="mini-next-pay-form" novalidate>${field('下次实收工资', 'amount', amountText(state.plan.expected), { decimal: true, required: true })}
        ${error}<button type="submit" class="primary">确认下次到账并分配</button></form>`);
    }

    function finishPayment(state, request, key, amount) {
      const next = settle(state, request.id, actor, entryDate(), key, amount);
      if (next === state) {
        setError(key ? '这笔账单已经处理，或与申请不匹配。' : '自由支配余额不足。可关联已付款账单，或返回申请调整金额。');
        return;
      }
      setState(next);
      render({ resetScroll: false });
      requestPanel();
      announce('实际付款已登记。');
    }

    function importPanel(message = '') {
      importData = null;
      showSheet('导入微信账单', `<p>从微信支付账单下载「用于个人对账」的 CSV。支持导入本发薪月份已成功支付的支出。</p>
        <div class="sheet-grid"><label class="mini-file">选择 CSV 文件<input id="mini-bill-file" type="file" accept=".csv,text/csv" aria-label="选择 CSV 文件"></label>${control('试用示例账单', 'sample-import')}</div><p class="form-error" role="alert" id="mini-error">${escape(message)}</p>`);
    }

    function showImportReview(text, name) {
      const period = getState().plan.date.slice(0, 7);
      importData = readCsv(text, period);
      const { rows, repeated, skipped } = importPreview(getState(), importData);
      showSheet('核对待入账记录', `<p>${escape(name)} · ${rows.length} 笔待核对 · ${repeated} 笔重复 · ${skipped} 笔跳过</p><form id="mini-import-form">
        <div class="mini-review">${rows.map((entry) => `<div class="mini-detail"><div class="mini-line"><strong>${escape(entry.note)}</strong><span class="amount">${money(entry.amount)}</span></div><small>${escape(entry.category)} · ${entry.date}</small>
          ${entry.matches.length ? `<label class="control mini-match">可能已记账<select name="${escape(entry.id)}"><option value="skip">暂不导入</option>${entry.matches.map((item) => `<option value="${escape(item.id)}">关联 ${escape(item.note || item.category || '已有流水')} · ${item.date}</option>`).join('')}<option value="new">作为新支出入账</option></select></label>` : ''}</div>`).join('')}</div>${error}
        ${rows.length ? '<button type="submit" class="primary">确认处理账单</button>' : control('返回导入', 'import')}</form>`);
    }

    async function loadFile(input) {
      const [file] = input.files;
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { setError('请选择不超过 5 MB 的 CSV。'); return; }
      try {
        const buffer = await file.arrayBuffer();
        let content;
        try { content = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
        catch { content = new TextDecoder('gb18030', { fatal: true }).decode(buffer); }
        if (input.isConnected) showImportReview(content, file.name);
      } catch (cause) {
        if (input.isConnected) { input.value = ''; setError(cause.message || '无法读取 CSV。'); }
      }
    }

    async function handleSubmit(form, submitter) {
      if (!form.id.startsWith('mini-')) return;
      const values = new FormData(form);
      const state = getState();
      if (form.id === 'mini-team-form') {
        const name = String(values.get('name')).trim().slice(0, 14);
        if (!name) { setError('请输入小队名称。'); return; }
        const next = createTeam(state, { id: newId(), name });
        if (next === state) { setError('请先记账或取消当前小队已排入预算的申请。'); return; }
        setState(next);
        actor = 'me';
        render({ resetScroll: false });
        showInvite();
      } else if (form.id === 'mini-join-form' && inviteView?.simulate) {
        const { invite } = inviteView;
        const name = String(values.get('name')).trim();
        const next = joinTeam(state, invite, name);
        if (next === state) { setError('请输入 1 至 12 个字的未使用昵称，或检查小队是否已满。'); return; }
        setState(next);
        actor = 'me';
        render({ resetScroll: false });
        inviteAccepted(invite, true);
      } else if (form.id === 'mini-apply-form') {
        const key = form.dataset.key;
        const draft = { id: key || newId(), title: String(values.get('title')).trim().slice(0, 40), amount: parseMoney(values.get('amount')),
          detail: String(values.get('detail')).trim().slice(0, 80), alternative: String(values.get('alternative')).trim().slice(0, 80) };
        if (!draft.title || !draft.amount || !draft.detail) { setError('请填写想买的物品、有效金额和理由。'); return; }
        const delay = submitter?.value === 'defer';
        const next = delay ? defer(state, draft.id, draft) : key ? revise(state, key, draft) : propose(state, draft);
        if (next === state) { setError('当前余额不足以支付这笔支出。可以调整金额，或返回后等下次发薪。'); return; }
        setState(next);
        await closeSheet();
        navigate(delay ? 'pay' : 'team');
        announce(delay ? '已加入发薪再看。' : '申请已发给小队。');
      } else if (form.id === 'mini-book-form') {
        const request = requestFor(selected);
        if (!request) return;
        const amount = parseMoney(values.get('amount'));
        if (!amount || amount > request.amount) { setError(`实付金额需在 ¥0 以上，且不超过 ${money(request.amount)}。`); return; }
        finishPayment(state, request, '', amount);
      } else if (form.id === 'mini-next-pay-form') {
        const next = rollPayday(state, nextMonth(state.plan.date), parseMoney(values.get('amount')));
        if (next === state) { setError('请输入有效的实收工资。'); return; }
        setState(next);
        await closeSheet();
        navigate('pay');
        announce('下次工资已确认。可回看延期的支出。');
      } else if (form.id === 'mini-import-form' && importData) {
        const result = applyImport(state, importData, Object.fromEntries(values));
        if (!result.added && !result.linked) { setError('当前没有选择可处理的账单。'); return; }
        setState(result.state);
        await closeSheet();
        navigate('ledger');
        announce(`已入账 ${result.added} 笔，关联 ${result.linked} 笔。`);
      }
    }

    function handleClick(button) {
      const { mini, key } = button.dataset;
      const state = getState();
      const request = requestFor(selected);
      switch (mini) {
        case 'actor': actor = key; teamFilter = 'todo'; render({ resetScroll: false }); document.querySelector(`[data-mini="actor"][data-key="${actor}"]`)?.focus({ preventScroll: true }); break;
        case 'team-filter': teamFilter = key; render({ resetScroll: false }); document.querySelector(`[data-mini="team-filter"][data-key="${key}"]`)?.focus({ preventScroll: true }); break;
        case 'new-team': showSheet('建队发邀请', `<form id="mini-team-form" novalidate>${field('小队名称', 'name', '', { required: true })}
          <p class="mini-form-note">好友接受微信邀请后加入。第一位好友加入后可以发申请。</p>${error}<button type="submit" class="mini-wechat">生成微信邀请</button></form>`); break;
        case 'invite': showInvite(); break;
        case 'share-invite': shareInvitation(); break;
        case 'copy-invite': copyInvitation(); break;
        case 'preview-invite': openInvite(currentTeam(), true); break;
        case 'accept-invite': {
          if (!inviteView || inviteView.simulate) break;
          const { invite } = inviteView;
          const joined = new Set(state.joinedInvites ?? []);
          joined.add(invite.id);
          setState({ ...state, joinedInvites: [...joined] });
          inviteAccepted(invite, false);
          break;
        }
        case 'team-after-invite': closeSheet().then(() => navigate('team')); break;
        case 'close-invite': finishInvite(); break;
        case 'team-rules': showSheet('审批规则', '<p>申请发出后开放 24 小时。发起人之外，当时已经加入的队友一人一票，过半同意即可通过。工资、个人余额和其他流水仅本人可见。体验小队最多四人。</p>'); break;
        case 'apply': openApplication(); break;
        case 'team': navigate('team'); break;
        case 'request': selected = key; requestPanel(); break;
        case 'revise': if (request) openApplication(request); break;
        case 'defer': {
          const next = defer(state, selected);
          if (next === state) break;
          setState(next);
          closeSheet().then(() => { navigate('pay'); announce('已加入发薪再看。'); });
          break;
        }
        case 'plan': {
          const next = planRequest(state, selected);
          if (next === state) { setError('当前自由支配余额不足。可调整金额或继续等下次发薪。'); break; }
          setState(next);
          render({ resetScroll: false });
          requestPanel();
          announce('已从自由支配余额预留，尚未记账。');
          break;
        }
        case 'withdraw': {
          const next = withdraw(state, selected);
          if (next === state) break;
          setState(next);
          render({ resetScroll: false });
          requestPanel();
          announce('申请已撤回。');
          break;
        }
        case 'next-pay': nextPayPanel(); break;
        case 'vote-reason': {
          const input = document.querySelector('[name="reason"]');
          if (input) { input.value = key; input.focus(); }
          break;
        }
        case 'vote-no':
        case 'vote-yes': {
          const reason = document.querySelector('[name="reason"]')?.value || '';
          const next = vote(state, selected, actor, mini.slice(5), reason);
          setState(next);
          render({ resetScroll: false });
          requestPanel();
          if (next !== state) announce('表态已提交。');
          break;
        }
        case 'book': if (request) paymentPanel(request); break;
        case 'book-link': if (request) finishPayment(state, request, key); break;
        case 'import': importPanel(); break;
        case 'sample-import': {
          const sample = exampleCsv.replace(/2026-12-10/g, entryDate());
          showImportReview(sample, '微信支付示例');
          break;
        }
      }
    }

    return { homeMarkup, paydayMarkup, teamMarkup, teamFooter, handleClick, handleInput, handleSubmit, loadFile,
      readInvite: () => openInvite(inviteDetails(location.hash)), resetRole: () => { actor = 'me'; } };
  }

  globalThis.PayDingMini = { create };
}());
