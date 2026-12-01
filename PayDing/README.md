# PayDing 发薪日预算

PayDing 帮助有还款、房租和储蓄目标的用户在发薪前安排资金用途，再按实收工资分配预算。本原型覆盖一个发薪周期。

![PayDing 的桌面演示与 iPhone 15 Pro 原型](docs/preview.png)

## 换设备继续开发

```sh
git clone https://github.com/youngbayi666-star/ai_products.git
cd ai_products/PayDing
```

已有仓库时，在仓库根目录运行 `git pull --ff-only`，再进入 `PayDing`。项目的样例、界面和说明随 Git 同步。用户编辑后的演示数据保存在各自的浏览器中。

续做时先读[产品背景与决策](docs/PRODUCT.md)，再看[当前进度与交接](docs/PROGRESS.md)和[设计系统](design-system/payding/MASTER.md)。

## 怎么运行

在 Chrome、Edge 或 Safari 打开 `index.html`。原型使用原生 HTML、CSS 和 JavaScript，支持离线运行。也可在项目目录运行 `python -m http.server 8765 --bind 127.0.0.1`，再访问 `http://localhost:8765/`。

桌面预览采用 iPhone 15 Pro 的 393 × 852 逻辑像素屏幕。窗口较小时可以滚动查看整机。手机浏览器会适配设备的实际视口。

## 演示流程

1. 在「计划」查看 ¥8,000 的发薪安排。打开「编辑计划」，可改金额、发薪日期、账单到期日和分配优先级。将信用卡账单改到 12 月 5 日，可以看到发薪前的现金缺口。
2. 点「确认工资到账」，选择实收 **¥7,000**。还款、房租和生活费留足，储蓄由 ¥900 调整为 ¥400，定投由 ¥500 调整为 ¥0。点「确认到账并分配」保存本期结果。
3. 点「查看我的信封」。可点开相应信封记录付款、支出或转入。演示设置里可以切换到账提示音和恢复样例。

## 数据与技术

- 金额以分存储。按照用户确认的优先级逐项分配，超出目标的收入留在「未分配余额」。
- 示例日期、工资和账单为虚构数据。工资到账和各信封的付款、转入都由用户手动确认，金额和状态存于当前浏览器。本原型只更新预算记录。
- `budget.js` 提供预算计算，`app.js` 驱动交互。运行 `node --test tests/budget.test.cjs` 可验证核心规则。
- Demo 使用 OpenAI Codex 辅助实现，以 ui-ux-pro-max 辅助制定设计系统，信封图由 OpenAI ImageGen 生成。
