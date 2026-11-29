---
title: 主行写与留痕写须同事务——同一服务多写径的事务口径要一致
summary: >-
  一次动作写主行与留痕两表时，两条写入须同一事务；同一服务的多条写径事务口径必须一致（不能只有带预检的径包事务）。只读预检留在事务外。测试用真库覆写留痕写方法使其抛错，断言主行回滚。判例
  bug 79b9dde6。
keywords:
  - transaction
  - audit-trail
  - runInTransaction
  - two-table-write
  - rollback-test
id: main-row-and-audit-row-same-transaction
status: unconfirmed
version_ts: '2026-11-29T03:06:14.779Z'
updated: '2026-11-29T03:06:14.779Z'
type: lessons
procedure: true
slug_hint: main-row-and-audit-row-same-transaction
---
## 规则

一次业务动作若写两张表（主行 + 留痕/审计行），两条写入必须在同一事务内；同一服务里的多条写径事务口径必须一致——不能因为某条径「多了预检」才包事务，其余径裸调。

## 判例（bug 79b9dde6）

bug 台账的 `update_bug` 环检测径用 `runInTransaction` 包了主行写与 `bug_revisions` 留痕写；非环径与 `resolve_bug` 的 closed 径却裸调 `commit()`。进程在两语句间崩溃 → 主行已变、留痕缺行。服务层单测没有覆盖「留痕写失败」路径，所以一直没红。

## 做法

- 仓储层暴露 `runInTransaction(fn)`（本项目 = `db.transaction(fn)()`，嵌套走 savepoint、抛错自动回滚）。
- 只读预检（目标存在性、终态判定、必填校验）留在事务外，保持报错形态不变。
- 测试：覆写实仓储实例的留痕写方法使其抛错，断言主行回滚（重查仍为原状态、零留痕）；用真 `:memory:` 库，不 mock 事务机械。去掉事务包裹该用例必红。

## 已知遗留

「duplicate 目标非 closed」的预检读在事务外，仍有并发竞窗（修前即如此）；当前单进程持库，低风险，多进程共库时须移入事务并把修订序号改为事务内 `MAX(seq)+1`。

- 来源容器：bug-ledger-post-registration-revision
- 来源任务：fix-b；bug 79b9dde6
- 交叉核验：architecture-reviewer 发现 + code-reviewer 反例论证
