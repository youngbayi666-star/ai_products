const test = require('node:test');
const assert = require('node:assert/strict');
const { parseQuickEntry } = require('../quick-entry.js');

const options = {
  date: '2026-12-10',
  expenseCategories: ['餐饮', '交通', '日用', '购物', '娱乐社交', '健康', '其他', '宠物'],
  incomeCategories: ['奖金', '兼职', '礼金', '其他收入'],
};
const parse = (text) => parseQuickEntry(text, options);

test('fills a cash expense from a short sentence, including yesterday and decimals', () => {
  const { entry } = parse('昨天微信午饭 ３６.５０ 元');
  assert.deepEqual(entry, { type: 'expense', amount: 3650, category: '餐饮',
    date: '2026-12-09', due: '', note: '昨天微信午饭 ３６.５０ 元' });
});

test('recognizes income and grouped currency amounts', () => {
  const { entry } = parse('收到兼职 ¥1,200.50');
  assert.equal(entry.type, 'income');
  assert.equal(entry.category, '兼职');
  assert.equal(entry.amount, 120050);
  assert.equal(parse('收到的外卖 36 元').entry.type, 'expense');
});

test('recognizes credit payments at purchase time and separates the repayment date', () => {
  const { entry } = parse('招行信用卡点外卖48元，1月12号还');
  assert.equal(entry.type, 'credit');
  assert.equal(entry.amount, 4800);
  assert.equal(entry.category, '餐饮');
  assert.equal(entry.date, '2026-12-10');
  assert.equal(entry.due, '2027-01-12');
  assert.equal(parse('花呗买书 59，下月12日还').entry.due, '2027-01-12');
  assert.equal(parse('白条买耳机 399 元').entry.due, '');
});

test('matches a custom category and requires one unambiguous positive amount', () => {
  assert.equal(parse('宠物 88').entry.category, '宠物');
  for (const input of ['买咖啡', '午饭36元咖啡15元', '晚上点外卖 0 元', '餐饮 -36 元', '餐饮 36.001 元']) {
    assert.ok(parse(input).error, input);
  }
});

test('rejects invalid dates and leaves AA and salary for their own flows', () => {
  for (const input of ['2月30日买咖啡36元', '4人聚餐AA垫付320元', '工资到账7000元']) {
    assert.ok(parse(input).error, input);
  }
});

test('recognizes credit repayment as repayment rather than expense', () => {
  const result = parse('今天还了800元花呗');
  assert.equal(result.entry.type, 'repayment');
  assert.equal(result.entry.amount, 80000);
});
