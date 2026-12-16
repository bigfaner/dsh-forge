# Forge 工作台 M3：状态切换与里程碑排序

## 用例

```mermaid
flowchart LR
  U[开发者] --> A["在页面上切换 Roadmap、里程碑、Spec、任务的状态"]
  U --> B["拖拽或用键盘调整里程碑顺序"]
```

## 用户旅程

**一句话**：开发者本人不离开「Forge」整页，点任一对象的状态胶囊就能把它切到下一个合法状态，并能调整里程碑顺序。

**怎样算做完**：四类对象共用同一个状态切换弹窗；弹窗只列状态机允许的去向；要求说明的去向不填说明不能提交；页面上做不了对话工具不允许的流转；排序后的顺序与 `move_milestone` 的结果一致。

**意图推断**：new-feature。承接 M2 的界面，把对话里由工具发起的流转搬到页面上。

**所处位置**：Roadmap `forge-workbench` 的 M3，前置为 M2。

**设计正本**：`specs/forge-workbench-business-page/design/interactions.md` 第 3 节（弹窗流程、合法去向与说明必填、说明文字），组件规格见 `components.md` 3.12。

## 能力现状

| 能力 | 现状 |
|---|---|
| Roadmap、里程碑、Spec、任务的状态机与流转域函数 | 已具备（spec 服务与 task-loop 的域层） |
| Spec 流转的界面写径（`forgeSpecs.transition`） | 已具备 |
| Roadmap 流转的界面写径 | 部分具备：`roadmapMutate` 的 `confirm` 只覆盖待验收 → 已完成；待开始 → 进行中、进行中 → 待验收、待验收 → 进行中（说明）三条边无界面端点 |
| 里程碑流转的界面写径 | 需要开发：`forgeSpecs` 没有任何里程碑流转端点 |
| 里程碑排序的界面写径（`roadmapMutate` 的 `moveMilestone`，`before`/`after` 互斥二选一） | 已具备 |
| 任务流转的界面写径（`forgeTasks.transition`） | 已具备，但缺省走 human 纠偏面（八态互转）且全边必填说明；本期的 tool 面校验需在线协议与入参补 `face` 字段 |
| 退回说明必填、完成边人工专属、链式联动 | 已具备，在写径侧 |
| 统一的状态切换弹窗与里程碑排序界面 | 需要开发（界面） |

## 方案

### 统一切换弹窗

四类对象的状态胶囊点开的是同一个弹窗：

- 复用官方 `Modal`，一行 `当前 <状态胶囊> › 切换到 <下拉>`。下拉只列合法去向，默认选中第一项；目标状态右侧同一行显示一句说明。
- 目标为「已完成」时在弹窗内以醒目提示标明「终态不可逆」，不另加二次确认弹窗。
- 下方是说明输入框与「取消」「确认切换」。
- 合法去向与「是否要求说明」由服务端状态机元数据单源驱动，弹窗不手工硬编码边表。
- 弹窗通过 props 接收提交执行器，不直接耦合特定插件 RPC。
- **任务胶囊的三个宿主**：任务胶囊可出现在 AC 连线的任务行、行内展开的任务详情、以及任务详情浮层（由 DAG 节点或泳道卡片打开）。三处点开同一弹窗；弹窗叠在任务详情浮层之上时为第三层，流转成功后三层同步刷新（所在列表或视图、任务详情浮层、任务弹窗保持打开）。
- **Esc 逐层关闭**：状态切换弹窗是栈顶；按 Esc 只关它，下面的任务详情浮层与任务弹窗保持。

### 合法去向

与各对象的状态机逐条一致（括号内「说明」表示必须填写非空说明）：

| 对象 | 流转 |
|---|---|
| Roadmap、里程碑 | 待开始 → 进行中；进行中 → 待验收；待验收 → 已完成、进行中（说明） |
| Spec | 草稿 → 待评审、已废弃（说明）；待评审 → 已批准、草稿（说明）、已废弃（说明）；已批准 → 实现中、已废弃（说明）；实现中 → 待验收、已废弃（说明）；待验收 → 已完成、实现中（说明）、已废弃（说明）；已废弃 → 草稿（说明） |
| 任务（UI 显式传 `face: 'tool'`） | 待处理 → 已挂起（说明）、已阻塞（说明）、已跳过（说明）、已拒绝（说明）；进行中 → 已挂起（说明）、已中断（说明）；已阻塞 → 待处理（说明）、已跳过（说明）、已拒绝（说明）；已挂起 → 待处理（说明）、已跳过（说明）、已拒绝（说明）；已中断 → 待处理（说明）、已挂起（说明）、已跳过（说明）、已拒绝（说明）；已跳过 → 待处理（说明）、已拒绝（说明）；已拒绝 → 待处理（说明） |

- 全部合法边与必填说明由各对象状态机元数据驱动（Spec 全部 5 条废弃边与恢复边均 `humanOnly + noteRequired`；任务 `tool` 面边表与 `transition_task` 工具同源且服务端 `transitionTask` 对全部边强制要求 `reason` 非空），页面不放宽任何前置条件。
- 缺陷不在此列：缺陷状态的变更走修复流程的回填，不走状态机切换，胶囊不可点。

### 里程碑排序

- 拖拽调整里程碑顺序，结果映射为 `moveMilestone` 的 `before`（放到目标前）或 `after`（放到目标后），二者互斥二选一。
- 提供键盘替代路径：聚焦里程碑卡头后用上移、下移调整顺序，与拖拽走同一条写径。
- 排序失败时回滚本地顺序并就地提示。

### 界面写径补端点（本期新增）

- `plugins/spec/host`：为 `forgeSpecs` 补里程碑流转端点（透传 `transitionMilestone` 域函数）与 Roadmap 的待开始 → 进行中、进行中 → 待验收、待验收 → 进行中三条边的界面写径（透传 `transitionRoadmap` 域函数），复用既有状态机校验与联动，不另写状态机。
- `plugins/task-loop/host` 与 `lib/api/src/dto/forge.ts`：`TransitionTaskInput` 与 `forgeTasks.transition` 补可选 `face` 字段，缺省 `human` 保持既有 UI/RPC 行为零变化；工作台显式传 `face: 'tool'`。

### 规则

- **与工具同一套前置条件**：页面不放宽任何条件。
- **完成边只认人**：Roadmap、里程碑、Spec 的待验收 → 已完成只由开发者在页面上的点击发起（任务的完成仍走结算流程，不经本弹窗）。
- **失败就地呈现**：流转被拒时在弹窗内显示原因，弹窗保持打开且保留已选目标与已填说明，对象状态不变；同时触发当前对象快照刷新。
- **联动由服务端完成**：里程碑下 Spec 全部完成则里程碑转待验收；Roadmap 下里程碑全部完成则 Roadmap 转待验收。页面呈现结果并经官方 `Toast` 提示。
- **可观测性**：流转与排序失败输出 `forge-workbench.transition-failed` / `forge-workbench.reorder-failed` 诊断日志，禁止直落 `console`。

### 已裁决事项（无未决项）

1. **动作名定稿**：按原型与 `ui-usage.md` §3 定稿（送审、批准、驳回、开始实现、送验收、确认完成、退回继续、废弃、恢复为草稿，以及任务的重新排队、挂起、阻塞、中断、跳过、拒绝），随 `tool` 面边表定稿。
2. **「已完成」二次确认**：不另加二次确认弹窗，选到「已完成」时在统一弹窗内以醒目提示标明「终态不可逆」。

## 关键术语

- **校验面（`face`）**：任务流转的边矩阵来源。`human` 为人工纠偏面（八态互转），`tool` 为工具面（与 `transition_task` 同源）。工作台显式传 `tool`。

## 可测性与取证口径

UI 口径与禁用词清单沿用 M1（容器/建卡/任务卡/就绪 等不出现在界面文案；自绘下拉、禁原生 select 与原生 title；DESIGN.md 令牌）。「切换到」下拉沿用 M2 的下拉原子实例（官方 MenuSurface 浮面、统一键盘模型）。弹窗内的下拉、行内详情等非 dialog 层经官方 `Modal.onKeyDownCapture` 键序捕获缝先吃 Esc，不同时关闭弹窗——Esc 只关栈顶层的规则对它们同样成立。

Roadmap / 里程碑的待验收→已完成走既有 `confirm` 写径（含聚合派生前置守卫），本 Spec 只新增其余三条边的写径端点，不新建第四条端点。

- **注入缝与替身边界**：状态切换弹窗拆为「纯逻辑 + 注入提交执行器」；合法去向与必填说明推导为 `function` 档纯函数（由状态机元数据驱动）；拖拽/键盘落点 → `before`/`after` 换算为纯函数。组件逻辑测试通过注入 fake 执行器验证：成功就地更新与提示、被拒保留已选目标与已填说明、终态不可逆提示、联动提示呈现、排序失败回滚。
- **契约先行与资产落位**：真实写径属 UI 装配面与网络通道装配面，拆解期按 `docs/conventions/testing/core.md` 落本容器 `testing/` 目录，断言锚采用稳定 `data-dswf-*` 属性。
- **布局与拖拽不进 vitest 单测原则**：弹窗层叠、真实鼠标拖拽与键盘排序交互、提示呈现一律在**独立壳（Fixture 模式）Playwright 真浏览器测试**中自动验证。
- **独立壳双模式（沿用 M1 底座 `tests/workbench-harness/`）**：
  - **Fixture 模式（默认，本期必选）**：接入四类对象状态切换（含全部合法边、必填说明拦截、被拒保留表单、终态不可逆提示、叠在详情浮层之上、链式联动提示）与里程碑真实拖拽/键盘排序（含失败回滚）；任务胶囊覆盖三个宿主（AC 连线任务行、行内详情、任务详情浮层）并验证三层叠开与 Esc 逐层关闭，供人工独立打开验交互并由 Playwright 自动回归。
  - **实连模式（可选增强，前置 `test-host` 在跑 + 隔离 home 已造数）**：经测试目录同源代理直连 `test-host` 验证真实状态机写径、落库持久化与链式联动；落地时同步登记入 `AGENTS.md` §1.8 `FORGE_COMBO_E2E=1` 例外枚举并遵守版本双校验、官方 dsh 代际核对与单 worktree 串行排队约束（Spike 结论见 `.forge/spikes/workbench-live-mode/README.md`）。
- **四层验证分工**：
  - `function`（vitest 单测）：合法去向与必填说明推导、拖拽/键盘落点 → `before`/`after` 换算、动作名拼接规则、表单校验。
  - `internal-api`（vitest 集成测试）：`plugins/spec/host` 新增流转端点、`forgeTasks.transition` 传 `face: 'tool'` 的前置条件与 `ReasonRequiredError`、注入执行器的进程内交互状态流。
  - **独立壳 Playwright 真浏览器测试（Fixture 默认，实连可选）**：覆盖弹窗渲染与浮层叠层、终态不可逆醒目提示、真实拖拽与键盘排序（含持久化与失败回滚）、联动 `Toast` 提示，不记欠账。
  - `ui` Desktop 人工走查欠账（**收窄至 1 项纯 Desktop 真壳项**）：
    1. Desktop 真机下至少一条真实写径流转与链式联动抽验（确认真实壳内弹窗叠层与 `Toast` 行为与独立壳一致）

## tiers 交付档位

`ui`、`internal-api`、`function`。

- `ui`：独立壳 Playwright 真浏览器自动取证（Fixture 默认、实连可选）+ 一项 Desktop 真壳人工走查欠账。
- `internal-api`：`plugins/spec/host` 新增界面写径端点、`forgeTasks.transition` 补 `face` 入参的集成测试，以及注入执行器的组件交互测试。
- `function`：合法去向与必填说明推导、排序 `before`/`after` 换算、动作名拼接与表单校验的纯函数单测。

## 改动范围

| 路径 | 动作 | 说明 |
|---|---|---|
| `plugins/forge/ui/workbench/detail/**` | 修改 | 统一状态切换弹窗（M2 已建 `detail/`，只收属性与执行器回调） |
| `plugins/forge/ui/workbench/blocks/spec/**` | 修改 | 里程碑拖拽排序与键盘替代排序 |
| `plugins/forge/ui/workbench/page/**` | 修改 | 写径执行器注入与联动提示装配 |
| `plugins/spec/host/assembly/typert-remotes.ts` | 修改 | 补里程碑全量流转与 Roadmap 三条非 `confirm` 边的界面写径端点 |
| `plugins/task-loop/host/assembly/typert-remotes.ts` | 修改 | `forgeTasks.transition` 透传可选 `face` 字段 |
| `lib/api/src/dto/forge.ts` | 修改 | `TransitionTaskInput` 增可选 `face` 字段（缺省保持 `human` 兼容） |
| `tests/workbench-harness/**` | 修改 | 接入 M3 状态切换与里程碑排序 Fixture 场景及 Playwright 真浏览器断言；可选挂实连模式写径联调（不进正式产物） |

## 不在本 Spec 范围

- 缺陷状态变更（走修复流程回填）。
- 任务结算（`submit_task`）与任务创建。
- Goal 复核提交（`review_goal`）。
