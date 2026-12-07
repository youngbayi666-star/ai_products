# PayDing 发薪日预算

PayDing 帮助用户在发薪前安排还款、生活费、储蓄和定投，实收后按计划预留，并通过微信邀请好友加入预算小队。

[打开在线演示](https://youngbayi666-star.github.io/ai_products/PayDing/) · [产品背景](docs/PRODUCT.md) · [当前进度与交接](docs/PROGRESS.md)

## 换设备继续开发

```sh
git clone --branch main https://github.com/youngbayi666-star/ai_products.git
cd ai_products/PayDing
```

已有仓库时在仓库根目录运行 `git pull --ff-only origin main`。打开 `index.html` 即可运行网页原型。演示数据保存在当前浏览器。

## 运行和演示

运行 `node export.cjs PayDing.html` 可导出单文件。

从「本期 → 申请额外支出」查看预算影响，从「小队」切换队友完成表态。通过后的支出可登记实付，或关联已有微信账单。选择「下次发薪再看」后，到「到账」确认工资、重新核对余额，并选择加入预算或重新申请。已加入预算的款项先预留，实际付款单独记账。

从「小队 → 建队发邀请」创建仅有发起人的队伍。支持系统分享的设备可在分享菜单里选择微信，也可以复制邀请链接到好友聊天。收件人打开链接、点击「加入小队」后，接受结果保存在自己的浏览器里。演示时选「体验好友打开邀请」，可以在同一浏览器里看见小队成员变化，并切换身份继续表态。

运行 `node --test mini-data.test.cjs tests/*.test.cjs` 可验证预算、快记、申请、账单关联和小队邀请。交互和边界规则见 [预算申请设计](预算申请设计.md)。
