const test = require('node:test');
const assert = require('node:assert/strict');
const { readWechatCsv } = require('../product-import.js');

const header = '交易时间,交易类型,交易对方,商品,收/支,金额（元）,支付方式,当前状态,交易单号,原交易单号';
const purchase = '2026-12-06 12:21:20,商户消费,西街食堂,"午饭,加汤",支出,¥36.50,零钱,支付成功,WX-1,';
const income = '2026-12-06 13:15:02,转账,小林,代垫还款,收入,18.00,零钱,已收款,WX-2,';
const refund = '2026-12-06 16:08:02,退款,西街食堂,午饭退款,收入,￥5.00,零钱,已退款,REF-1,WX-1';
const failed = '2026-12-06 16:08:02,商户消费,其他,购物,支出,88.00,零钱,支付失败,WX-3,';

test('recognizes payment, income and a refund in a WeChat bill without committing them', () => {
  const result = readWechatCsv(['\uFEFF微信支付账单明细', header, purchase, refund, income, purchase, failed].join('\r\n'));
  assert.deepEqual(result.bills.map(({type, amount, sourceId, originalSourceId}) => [type, amount, sourceId, originalSourceId]), [
    ['expense', 3650, 'WX-1', undefined], ['refund', 500, 'REF-1', 'WX-1'], ['income', 1800, 'WX-2', undefined],
  ]);
  assert.equal(result.bills[0].category, '餐饮');
  assert.equal(result.bills[0].merchant, '西街食堂');
  assert.equal(result.bills[0].notes, '午饭,加汤');
  assert.equal(result.bills[0].time, '12:21:20');
  assert.equal(result.repeated, 1);
  assert.equal(result.skipped, 1);
});

test('rejects invalid headers and invalid transaction dates', () => {
  assert.throws(() => readWechatCsv('amount,date\n8,2026-02-15'), /微信支付/);
  assert.throws(() => readWechatCsv(header + '\n"开放引号'), /引号/);
  const result = readWechatCsv([header, purchase.replace('2026-12-06', '2026-02-30')].join('\n'));
  assert.equal(result.bills.length, 0);
  assert.equal(result.skipped, 1);
});

test('keeps separate partial refund ids for the same original payment', () => {
  const refundHeader = header + ',退款单号';
  const one = '2026-12-06 16:00:00,退款,西街食堂,第一笔部分退款,收入,5.00,零钱,已退款,WX-1,WX-1,REF-1';
  const two = '2026-12-06 16:05:00,退款,西街食堂,第二笔部分退款,收入,4.00,零钱,已退款,WX-1,WX-1,REF-2';
  const { bills, repeated } = readWechatCsv([refundHeader, one, two, one].join('\n'));
  assert.deepEqual(bills.map(({ sourceId, originalSourceId }) => [sourceId, originalSourceId]), [
    ['REF-1', 'WX-1'], ['REF-2', 'WX-1'],
  ]);
  assert.equal(repeated, 1);
});
