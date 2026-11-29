---
title: 新增错误码的消费面清单——单源常量与各包穷尽表要一次补齐
summary: >-
  新增 ErrorCode 的消费面不止 ERROR_CODES 单源：还有各 UI 的 Record<ErrorCode, …>
  全键穷尽表（apps/web + project/task-loop/knowledge）与错误类。结算前对全部消费包跑 tsc -b 并全仓 grep
  新码；缺键要等编译到该包才红。判例：bug-ledger 三码分三次才补齐。
keywords:
  - error-code
  - exhaustive-map
  - Record-ErrorCode
  - tsc-all-consumers
  - checklist
id: error-code-consumer-surfaces-exhaustive-maps
status: unconfirmed
version_ts: '2026-11-29T03:06:14.757Z'
updated: '2026-11-29T03:06:14.757Z'
type: pitfalls
slug_hint: error-code-consumer-surfaces-exhaustive-maps
---
## 现象

往 `lib/api` 的 `ErrorCode` 联合类型新增错误码后，消费面不止「单源常量表」一处：

- `lib/api/src/errors.ts` 的 `ERROR_CODES`（新增码若只写在插件侧，跨 IPC 以 code 判别的对账失效——bug 0880892f）；
- 各 UI 的 `Record<ErrorCode, RpcUiStateKind>` 全键穷尽表：apps/web `rpc/ui-state`、project / task-loop / knowledge 三份 `ui/.../rpc-channels.ts`——缺键要等 `tsc -b` 跑到该包才红；
- 对应的错误类（`host/bugs/errors.ts`）与测试。

## 判例

bug-ledger 本批新增三码后：fix-a 补了单源与 pin 测试，worker 结算前没有对全部消费包跑类型编译；下一张卡做别的修复时因 UI 映射缺键编译红而阻塞，才派生 fix-2 补 project 的表，fix-c 又补 apps/web 与 task-loop 的表——同一缺口分三次收口。

## 规避

- 新增错误码的提交清单：单源常量（含注释与 data 载荷接口）→ 全部穷尽表 → 错误类 → pin 测试（插件侧码集合 ⊆ 单源）。
- 结算前对**全部消费包**跑 `npx tsc -b`（不是只跑当前包），并全仓 grep 新码字面量列出消费点。
- 范围声明：穷尽表所在的包是机械必然连带，scope 里预先列出，避免被当成夹带。

- 来源容器：bug-ledger-post-registration-revision
- 来源任务：fix-a / fix-2 / fix-c；bug 0880892f
- 交叉核验：architecture-reviewer（单源缺席）+ code-reviewer（穷尽表连带定性）
