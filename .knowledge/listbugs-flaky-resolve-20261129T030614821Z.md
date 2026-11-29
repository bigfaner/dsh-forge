---
title: 测试判例：listBugs 排序 flaky、错误码映射表覆盖真空、resolve 死方法测试去向
summary: >-
  测试判例三类（bug-ledger 容器）：flaky 史——listBugs 排序同毫秒 createdAt 靠随机 uuid 幂决偶发翻转（bug
  466fca0a）；覆盖真空——三张插件侧 ErrorCode→UI 状态映射表无行为测试、get_bug schema
  测试未钉顶层严格；测试去向——BugsRepo.resolve() 删除后用例改走 resolveIfOpen，v1 夹具三态属正确非过时。
keywords:
  - flaky
  - coverage-gap
  - listBugs-order
  - error-code-ui-map
  - stale-baseline-reds
id: listbugs-flaky-resolve
status: unconfirmed
version_ts: '2026-11-29T03:06:14.821Z'
updated: '2026-11-29T03:06:14.821Z'
type: pitfalls
candidate_of: doc-surface-conventions
slug_hint: bug-ledger-test-precedents-flaky-coverage-retired
---
## 测试判例（容器 bug-ledger-post-registration-revision 三路评审）

### flaky 史

- `listBugs` 排序：同毫秒 `createdAt` 的行由随机 uuid 幂决，偶发翻转。bug 466fca0a（open，flaky-test），1 轮。修法方向：排序加稳定次键（如 bug_id）或在测试里错开 createdAt。
- project ui 四例存量红（bug 22f2af5d）不是 flaky：knowledge 退役 pin 白名单落后、settings-section 一例 5s 超时、task-tab 两例（SSR 渲染不支持 Portal；容器切换后目标容器任务未渲染）。以 `plugins/project/ui` 为质量门的批次都会被挡，需单独清账。

### 覆盖真空（评审发现）

- 三张插件侧 `Record<ErrorCode, RpcUiStateKind>` 映射表（project / task-loop / knowledge 的 `ui/.../rpc-channels.ts`）无行为测试，只靠 TS 键穷尽守卫；apps/web 的同族表有全键 pin 测试。补键正确性（新码映射到哪种 UI 状态）无断言。
- `get_bug` schema 的测试名为「顶层严格」，但只断言嵌套节点开放，未断言顶层 `additionalProperties: false`。

### 测试去向

- `BugsRepo.resolve()` 删除后，其测试用例改走 `resolveIfOpen`（语义等价改写）。
- `connection.test.ts`「域前缀表名」结构锚由三表更新为四表（`project_bug_revisions` 入表集）；`migrations.test.ts` 里 v1 夹具仍种 open/fixed/unresolved 三态属正确（v1 本就三态），不是过时锚。

- 来源容器：bug-ledger-post-registration-revision
- 来源任务：评审波次；bug 466fca0a、22f2af5d
