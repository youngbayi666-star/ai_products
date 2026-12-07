# PayDing 原型实现契约

基线为 `fc92f00`。原型从空白账本开始，所有金额为整数分，日期为上海时区的 YYYY-MM-DD。普通 UI 使用同一套真实产品页面。微信账单来自用户文件或本地事件，同源浏览器可创建不同参与者用于走完整个邀请流程。

## 前端与业务模型

`product-core.js` 暴露 `window.PayDingCore`，同时可在 Node 中 require。前端保存业务状态为 JSON。业务层不读写 DOM 或 localStorage。

- `emptyState()` 返回空工作区，包含 `profiles`、`teams` 和 `invites` 三个以 ID 为键的对象。
- `today()` 返回上海日期。
- `dispatch(state, action, now?)` 为同步纯操作，成功返回 `{state, value}`，失败返回 `{state, error}`。action 有 `type`、按需使用 `actorId` 和下表字段。now 为毫秒时间戳。
- `view(state, actorId, now?)` 返回该用户的可序列化视图。同时返回首页当前行动、可花估算状态及历史周期摘要。相比直接渲染根状态，队伍视图只含成员显示名和可共享的申请数据。
- `previewSalary(state, actorId, amount, date?)` 预览本期实收分配，无副作用。
- `purchaseImpact(state, actorId, {amount, category, itemId?}, now?)` 返回是否超分类预算、资金缺口及买后余量，无副作用。

字段缺省时优先返回空数组/零值。各分配项使用 `{id,name,kind,target,due}`，kind 为 `debt|bill|daily|saving|invest`，可重复或自定义名称。流水使用 `{id,type,amount,date,merchant?,category?,itemId?,due?,source?,sourceId?,originalId?,notes?}`，type 为 `expense|income|salary|credit|repayment|transfer|refund`。itemId 表示对应预算或信用还款目标，originalId 表示退款原流水。业务层需校验同一 id、额度、日期和角色访问权限。

| 操作 type | 业务字段 |
| --- | --- |
| createProfile | id, name |
| savePlan | opening, openingDate, payday, nextPayday（可选）, expected, items |
| stopBudgetItem | id，释放柔性项目未使用的预留；刚性未付款保留义务和对应预留 |
| settleSalary | amount, date |
| startCycle | payday, expected, items；显式沿用的项目额外传 fromItemId |
| recordEntry | entry |
| editEntry | id, changes |
| removeEntry | id |
| detectBills | bills，沿用流水字段；sourceId 为可用的稳定交易号 |
| confirmBills | ids；识别记录 ID 数组，单选或批量 |
| dismissBill | id |
| editBill | id, changes |
| createTeam | id, name |
| createInvite | id |
| joinTeam | inviteId |
| requestPurchase | id, title, amount, category, itemId, reason, alternative |
| deferPurchase | id, title, amount, category, itemId, reason, alternative，可暂存到下次发薪后重新试算 |
| discardDeferred | id |
| vote | id, choice, note，choice 为 approve 或 decline |
| withdrawRequest | id |
| recordPurchase | id, entry |
| markNoSpend | date |
| changeMembership | tier，free 或 pro |

## 验收

1. 空账本可建计划，刷新继续。现金 ¥650，发薪前刚性应付 ¥500 时显示可花 ¥150，拟花 ¥299 显示缺 ¥149。
2. 工资预计 ¥8,000、实收 ¥7,000 时显示缺口及逐项分配。修改实收不增加第二笔工资。新一期实收日期晚于上期最后一次工资，已发生流水保留。
3. 跨期历史义务、到期日和预留可核对。没有延期申请也可进入下一期。
4. 外部成员用邀请进入，各自账本隔离。超分类预算时申请，发起人以外的成员过半同意后通过。审批与实付状态分别展示。
5. 来源交易识别后等待确认，确认前余额和打卡均无变化。重复来源不重复记账，退款关联原单，未确认可取消。
6. 会员自然月最长连续天数达到 7、14、21、28 时，¥18 原价分别减 ¥3、¥6、¥9、¥12。同一天有效手记、自动确认或无消费只计一次。降级保留历史账单。
7. 320–599px 使用同一产品界面与四入口底栏。桌面同一单列。错误可恢复，确认后有反馈。

## 分工和验证

- 业务引擎和新规则测试归后端。
- 入口、样式、页面及 localStorage 对接归前端，显示首页、账单、小队、我的四个入口。
- 文件导出、说明、集成与验收协调由总控负责。
- 在 PayDing 目录运行 `node --test mini-data.test.cjs tests/*.test.cjs`，用浏览器走查集成路径，并执行 `node export.cjs /tmp/PayDing.html`。
