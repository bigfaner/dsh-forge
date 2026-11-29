# 批 B：gate 任务类型退役

所属 Roadmap：`expert-roster-consolidation`，Milestone「批 B：gate 任务类型退役」。与批 A 无硬依赖；两批唯一可能共享的文件是 `lib/api/src/labels.ts`，派发前核对批 A 是否也改该文件。

## 用户旅程

**根本需求**：任务之间已没有 gate 的概念，gate 任务类型在代码里是残留。用户要求一并退役。

**意图推断**：cleanup（移除一个已失去语义的任务类型及其全部分支）。推理依据：不新增行为，只删除 `task_type='gate'` 的行为分支与展示面。

**术语**

- **gate 任务类型**：`TASK_TYPES` 词表中的 `gate` 值，及所有以 `task_type === 'gate'` 为判据的行为分支。本批退役的对象。
- **gate 载荷**：submit 时携带的四布尔（compile、fmt、lint、test，可选 coverage）。不在退役范围，AC 证据门依赖其 `test` 项。
- **历史 gate 行**：`task_type` 值为 `gate` 的存量任务卡。按状态分两类处置——终态行只经读面显示，非终态行走派发拒绝与改型出口。

## 方案

- **词表**：`TASK_TYPES`、`TASK_TYPE_LABELS` 移除 `gate`；`ImplementationTaskType` 的排除项相应收窄。
- **错误码**：`ERR_GATE_SUMMARY_REQUIRED` 及对应错误类、附载类型从 `lib/api` 与 `plugins/task-loop` 删除；web、task-loop、project、knowledge 四处的错误码到提示样式映射同步移除。
- **任务域**：`plugins/task-loop/host/domain/tasks/` 下的 gate 分类映射与错误类删除；`packages/core/src/forge/tasks/` 中的 gate 摘要门、gate 弹性领取、gate 分类与对应测试同步删除。该目录的 validate / phase-deriver / evidence-pointer / persona 仍被 `packages/core/src/index.ts` 活装配消费，不可整目录删除。
- **派发守卫**：两份任务域的派发径对历史 gate 行均 fail-loud 拒绝。`packages/core` 任务域保留 `TASK_TYPES` 词表守卫。`plugins/task-loop` 任务域的词表守卫此前已随专家承载任务退役（新任务不再写词表值），本批只加一条针对 `gate` 的窄守卫：空串占位与其它非 gate 值照常派发，行为不变（用户裁决 2026-11-30）。gate 弹性领取删除后，历史非终态 gate 行不再被自动领取，处置出口为 `updateTask` 改型到词表内类型。
- **UI**：删除 `plugins/project/ui/dock-tabs/overview/drawer/type-templates/gate.tsx`；`routing.ts`、`index.tsx`、`timeline.tsx` 去掉 gate 分支；`detail-model.ts` 删除 `latestSubmitGateOf`，`gateSummary` 保留（submit 记录行仍消费）。
- **历史数据**：读面对词表外的 `task_type` 旧值回落通用类型显示，不抛错；两份任务域的 list 测试保留 `gate` 旧值种行作为回落夹具。
- **保持不变**：submit 的 gate 载荷解析、all-or-none 校验、AC 证据门。
- **文档**：`docs/business-rules/task-pipeline.md` 的 BIZ-task-012 去掉 gate 摘要门描述；`docs/conventions/error-handling.md` 的错误码清单移除 `ERR_GATE_SUMMARY_REQUIRED`。
- **版本**：task-loop、project、knowledge 三个插件的 `package.json` 版本 minor 位 +1，与对应改动同提交。

## 改动范围

### lib/api

- `lib/api/src/labels.ts`、`labels.test.ts`：词表与标签（20 计数 pin 与 `V∪I∪{gate}` 并集测试同步收窄）。
- `lib/api/src/errors.ts`、`errors.test.ts`：错误码。

### 任务域

- `plugins/task-loop/host/domain/tasks/errors.ts`、`prompt/compose.ts` 及对应测试。
- `packages/core/src/forge/tasks/` 下 `submit.ts`、`claim.ts`、`errors.ts`、`prompt/compose.ts`、`prompt/persona.ts` 及对应测试（`list.test.ts` 的 gate 种行保留）。

### UI

- `plugins/project/ui/dock-tabs/overview/drawer/type-templates/` 下 `gate.tsx`（删除）、`routing.ts`、`index.tsx` 及测试。
- `plugins/project/ui/dock-tabs/overview/drawer/timeline.tsx`、`detail-model.ts` 及测试。
- 错误码提示样式映射四处：`apps/web/src/rpc/ui-state.ts`、`plugins/task-loop/ui/dock-tabs/rpc-channels.ts`、`plugins/project/ui/dock-tabs/rpc-channels.ts`、`plugins/knowledge/ui/rpc-channels.ts` 及测试。

### e2e 与文档

- `e2e/specs/m3/sc7-gate-submit.spec.ts`、`e2e/specs/m3/gate-and-submit-discipline.spec.ts`：gate 型用例删除或改写为非 gate 型任务，保留 AC 证据门与 gate 载荷落账的断言。
- `docs/business-rules/task-pipeline.md`：BIZ-task-012。
- `docs/conventions/error-handling.md`：错误码清单移除 `ERR_GATE_SUMMARY_REQUIRED`；原「现值 24 码」基线已过期，计数按 `lib/api/src/errors.ts` 现状改为 82 码（6 + 15 + 2 + 后续迭代 59）。
- `apps/web/src/views/overview/` 下两份 README：gate 族模板、gate 色族、gate 质量门现状条目的描述随代码删除。
- `.knowledge` 中含 gate 任务类型口径的条目：`task-pipeline`（随正本前进）、`task-loop-phase-gate-validation-code-to-tasks-gatedpending`、`type-fail-loud-unknown-task-type`、`suspended-loop-reentry`（前进或标注为历史口径）。

### 核对面

- `tests/structure` 下钉住本批所改文件的计数与锚 pin（裸真值断言计数、drawer 结构 pin）同步核对。

### 事实核销结论

- `packages/core` 的 forge/tasks 域中 submit / claim / errors 无仓内消费方（仅 `apps/host` telemetry 引用该包的其它导出），其 `submit.ts` 仍保留 gate 摘要门，与文档「已退役」口径不一致。
- gate 弹性领取只存在于 `packages/core/src/forge/tasks/claim.ts`；`plugins/task-loop` 的 `claim.ts` 无 gate 分支。
- `plugins/project/ui/dock-tabs/overview/spec-tab.tsx` 的原生 `title` 迁官方 Tooltip 属本批追加：`tests/structure` 的 d30 守卫被该批前遗留触红，不修则结构 pin 核对面无法转绿（fix-2，project patch +1）。
- `task_type` 列为 `TEXT NOT NULL`、无词表 CHECK 约束；读面 DTO 的 `taskType` 为 `string`。词表收窄零迁移。
- `gate` 一词另指 submit 载荷与 `baselineGate` 人格段，两者不在退役范围，检索时需区分。
- `.forge/worktrees/plugins` 检出为本次改动所在分支。

### tiers

- `pure-logic`：词表、任务域、映射表的改动与测试。
- `ui`：类型模板与时间线条目的移除，需走查 drawer 对历史 gate 行回落通用显示。
- `docs`：业务规则文档与约定文档同步。

## Goals / AC

见下方注册的 Goal 与 AC 全集。
