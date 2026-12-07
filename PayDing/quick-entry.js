(function () {
  'use strict';

  const isNode = typeof module !== 'undefined';
  const { parseMoney } = isNode ? require('./budget.js') : globalThis.PayDingBudget;

  const expenseHints = {
    餐饮: /早饭|早餐|午饭|午餐|晚饭|晚餐|外卖|饭|吃|咖啡|奶茶|饮料|聚餐/,
    交通: /地铁|公交|打车|滴滴|高铁|车票|车费|停车|加油|骑行/,
    日用: /日用品|超市|纸巾|牙膏|洗衣液|买菜|家用/,
    购物: /网购|淘宝|京东|买书|耳机|衣服|鞋|购物/,
    娱乐社交: /电影|游戏|展览|演出|唱歌|聚会|门票/,
    健康: /买药|药房|医院|体检|挂号|健身|看病/,
  };
  const incomeHints = {
    奖金: /奖金|红包补贴|提成/,
    兼职: /兼职|稿费|接单/,
    礼金: /礼金|红包/,
  };
  const datePattern = /(?<year>\d{4})[-/.年](?<fullMonth>\d{1,2})[-/.月](?<fullDay>\d{1,2})(?:日|号)?|(?<month>上月|本月|下月|\d{1,2}月)(?<day>\d{1,2})(?:日|号)|(?<relative>前天|昨天|今天|明天)/g;
  const creditPattern = /信用卡|花呗|白条|信用消费/;

  function isoDate(year, month, day) {
    const value = new Date(Date.UTC(year, month - 1, day));
    return value.getUTCFullYear() === year && value.getUTCMonth() + 1 === month && value.getUTCDate() === day
      ? value.toISOString().slice(0, 10)
      : '';
  }

  function resolveDate(parts, reference, repayment) {
    const [year, month, day] = reference.split('-').map(Number);
    if (parts.year) return isoDate(Number(parts.year), Number(parts.fullMonth), Number(parts.fullDay));
    if (parts.relative) {
      const offset = { 前天: -2, 昨天: -1, 今天: 0, 明天: 1 }[parts.relative];
      return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
    }
    if (/^\d/.test(parts.month)) {
      const targetMonth = Number(parts.month.slice(0, -1));
      return isoDate(year + (repayment && targetMonth < month ? 1 : 0), targetMonth, Number(parts.day));
    }
    const offset = { 上月: -1, 本月: 0, 下月: 1 }[parts.month];
    const target = new Date(Date.UTC(year, month - 1 + offset, 1));
    return isoDate(target.getUTCFullYear(), target.getUTCMonth() + 1, Number(parts.day));
  }

  function categoryFor(text, options, hints, fallback) {
    return [...options].sort((a, b) => b.length - a.length).find((option) => text.includes(option))
      || options.find((option) => hints[option]?.test?.(text))
      || (options.includes(fallback) ? fallback : '');
  }

  function parseQuickEntry(input, { date: defaultDate, expenseCategories, incomeCategories }) {
    const note = input.trim();
    const text = note.normalize('NFKC');
    if (/\bAA\b|垫付|分摊|报销/i.test(text)) return { error: '请把本人承担的金额用下方表单单独记录。' };
    if (/^(?:刚刚|昨天|今天)?\s*(?:还了|还款|偿还)|(?:信用卡|花呗|白条)(?:账单)?还款\s*(?:人民币|¥|\d)/.test(text)) {
      return { error: '还款请从「信用还款」里的对应账单记录。' };
    }

    const income = /收入|入账|到账|奖金|兼职|稿费|礼金|提成|红包|收款|(?:收到|收了)\s*(?:[¥\d]|.{0,8}(?:转账|款|补贴|工资))/.test(text);
    if (/工资|薪水|薪资|发薪/.test(text) && income) return { error: '工资请通过「确认工资到账」记录和分配。' };
    const type = income ? 'income' : creditPattern.test(text) ? 'credit' : 'expense';
    let transactionDate;
    let repaymentDate;
    let duplicateDate = false;
    const amountText = text.replace(datePattern, (match, ...args) => {
      const [offset, source, parts] = args.slice(-3);
      const previous = source.slice(Math.max(0, offset - 8), offset);
      const following = source.slice(offset + match.length);
      const repayment = type === 'credit' && (/^\s*(?:还|到期)/.test(following) || /(?:还款日[期]?|到期日?)\s*[:：]?\s*$/.test(previous));
      if (repayment) {
        duplicateDate ||= Boolean(repaymentDate);
        repaymentDate = parts;
      } else {
        duplicateDate ||= Boolean(transactionDate);
        transactionDate = parts;
      }
      return ' ';
    });
    if (duplicateDate) return { error: '这句话里有多个日期，请明确消费日和还款日。' };
    const date = transactionDate ? resolveDate(transactionDate, defaultDate, false) : defaultDate;
    const due = repaymentDate && date ? resolveDate(repaymentDate, date, true) : '';
    if (!date || (repaymentDate && (!due || due < date))) return { error: '请检查消费日期和还款日期。' };

    const matches = amountText.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
    const candidate = matches[0]?.replace(/,+$/, '');
    const valid = matches.length === 1 && /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(candidate);
    const amount = valid ? parseMoney(candidate) : null;
    if (!amount) return { error: '每次只填一笔正金额，例如「午饭 36.5 元」。' };

    const category = income
      ? categoryFor(text, incomeCategories, incomeHints, '其他收入')
      : categoryFor(text, expenseCategories, expenseHints, '其他');
    return { entry: { type, amount, category, date, due, note } };
  }

  const api = { parseQuickEntry };
  if (isNode) module.exports = api;
  else globalThis.PayDingQuickEntry = api;
}());
