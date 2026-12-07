(function () {
  'use strict';

  function csvRows(text) {
    const rows = [];
    let fields = [];
    let field = '';
    let quoted = false;
    const source = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      if (quoted && char === '"' && source[index + 1] === '"') {
        field += char;
        index += 1;
        continue;
      }
      if (char === '"' && (quoted || !field.trim())) {
        quoted = !quoted;
        continue;
      }
      if (!quoted && (char === ',' || char === '\n')) {
        fields.push(field.trim());
        field = '';
        if (char === '\n') {
          if (fields.some(Boolean)) rows.push(fields);
          fields = [];
        }
        continue;
      }
      field += char;
    }
    if (quoted) throw new Error('账单 CSV 有未闭合的引号，请重新导出。');
    if (fields.length || field) rows.push([...fields, field.trim()]);
    return rows;
  }

  function suggestCategory(description) {
    if (/还款|分期|贷款|信用卡/.test(description)) return '还贷';
    if (/房租|电费|水费|燃气|物业|话费|宽带/.test(description)) return '房租与固定账单';
    if (/公交|地铁|打车|通勤|出行/.test(description)) return '交通';
    if (/饭|食堂|餐|咖啡|茶|外卖/.test(description)) return '餐饮';
    if (/便利|超市|水果|日用/.test(description)) return '日用';
    return '其他';
  }

  function readWechatCsv(text) {
    const rows = csvRows(text);
    const headerIndex = rows.findIndex((row) => row.includes('交易时间') && row.includes('收/支'));
    const labels = rows[headerIndex]?.map((cell) => cell.replaceAll('（', '(').replaceAll('）', ')'));
    if (!labels || !['交易单号', '金额(元)', '当前状态'].every((name) => labels.includes(name))) {
      throw new Error('请选择从微信支付导出的个人账单 CSV。');
    }
    const index = new Map(labels.map((label, position) => [label, position]));
    const bills = [];
    const seen = new Set();
    let skipped = 0;
    let repeated = 0;
    for (const row of rows.slice(headerIndex + 1)) {
      const get = (name) => row[index.get(name)]?.replace(/^\t+|\t+$/g, '') ?? '';
      const timestamp = get('交易时间');
      const date = timestamp.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const validDate = new Date(date);
      const transactionId = get('交易单号');
      const status = get('当前状态');
      const direction = get('收/支');
      const refund = /退款/.test(get('交易类型')) && /成功|已退款/.test(status);
      const refundId = refund ? get('退款单号') || get('微信退款单号') || get('退款订单号') : '';
      const sourceId = refundId || transactionId;
      const succeeded = /^(支付成功|已支付|已收款|已到账|收款成功|已转账|对方已收钱|已存入零钱)$/.test(status);
      const type = refund ? 'refund' : direction === '支出' && succeeded ? 'expense'
        : direction === '收入' && succeeded ? 'income' : '';
      const money = get('金额(元)').replace(/[¥￥,\s]/g, '');
      const pieces = /^(\d+)(?:\.(\d{1,2}))?$/.exec(money);
      const amount = pieces ? Number(pieces[1]) * 100 + Number((pieces[2] ?? '').padEnd(2, '0')) : 0;
      if (!Number.isFinite(validDate.getTime()) || validDate.toISOString().slice(0, 10) !== date ||
          !sourceId || !type || !Number.isSafeInteger(amount) || amount <= 0) {
        skipped += 1;
        continue;
      }
      const id = `wechat-${type}-${sourceId}`;
      if (seen.has(id)) {
        repeated += 1;
        continue;
      }
      seen.add(id);
      const originalSourceId = refund ? get('原交易单号') || get('原支付单号') || (refundId ? transactionId : '') : '';
      const merchant = get('交易对方').slice(0, 80) || '微信支付';
      const notes = get('商品').slice(0, 120);
      bills.push({ id, type, amount, date, time: timestamp.slice(11, 19), merchant, notes,
        category: suggestCategory(`${merchant} ${notes}`), source: 'wechat', sourceId,
        ...(originalSourceId ? { originalSourceId } : {}) });
    }
    return { bills, skipped, repeated };
  }

  const api = { readWechatCsv };
  if (typeof module === 'undefined') globalThis.PayDingImport = api;
  else module.exports = api;
}());
