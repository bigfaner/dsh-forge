# M3 状态切换与里程碑排序 · 设计

规格：[../spec.md](../spec.md)（8 Goal · 34 AC）。汇总三份专家产出，按 Goal 对齐 AC；细节以引用子文档为准。建于 M2 设计（[M2 design.md](../../forge-workbench-panorama/design/design.md)）之上，取用其预留位：浮层栈 kind `transition`、`detail/modal-shell.tsx` 的 Esc 键序捕获与焦点恢复、`StatusChip.onOpenTransition?`。

- 结构与写径：[architecture.md](architecture.md)
- 界面组合、状态、文案与令牌：[ui-usage.md](ui-usage.md)
- 测试分层与取证：[test-strategy.md](test-strategy.md)

## 1. 弹窗分层

```mermaid
flowchart LR
  CHIP[StatusChip onOpenTransition] --> PAGE[page 浮层栈 push kind=transition]
  PAGE --> DLG[detail/transition/transition-dialog.tsx<br/>官方 Modal + M2 下拉原子]
  DLG --> MODEL[detail/transition/model.ts<br/>targetsOf / actionLabelOf / canSubmit / buildRequest]
  MODEL --> EDGES[forgeSpecs.transitionEdges 读端点<br/>由 status-machines 三实例派生]
  DLG --> EXEC[page/data 切换执行器 → remote 写径]
```

三宿主（AC 连线任务行、行内详情、任务详情浮层）不持弹窗，只经 `onOpenTransition` 上抛，page 以单实例渲染。合法去向与必填说明全部由读端点下发，UI 零边表副本（Goal 1–3）。

## 2. 写径（全部透传域动词，零新状态机）

| 对象 | 写径 | 说明 |
|---|---|---|
| Roadmap | `roadmapMutate` 增 `'transition'` action → `transitionRoadmap` | 三条非 confirm 边；待验收→已完成独占既有 `confirm` 聚合守卫径，新端点对该边返回非法边（Goal 4） |
| 里程碑 | 新增 remote `milestoneTransition` → `transitionMilestone` | 全量四边；completed 链式两写，返回 `edgeWrites` 供联动提示 |
| Spec | 既有流转写径 | humanOnly 边只由页面点击发起（Goal 5） |
| 任务 | `TransitionTaskInput` 增可选 `face`；task-loop remote 整包透传 | `face:'tool'`；域层 `assertTransitionAllowed(face)` 已具备，近零改动（Goal 6） |

零自有域数据：UI 无 db 触点，前置条件全在 host，actor 恒走 ui 实例。

## 3. 里程碑排序

`blocks/roadmap/reorder-anchor.ts` 纯函数 `anchorOf` 把拖拽落点与键盘 ↑/↓ 归一为同一 before/after 换算；走既有 `roadmapMutate moveMilestone`，零新增端点；失败以进入排序前的 follow 快照序一步回滚，成功以服务端 `assignments` 覆盖本地序（Goal 8）。

## 4. 浮层栈与刷新

kind=`transition` 入栈；`modal-shell` 的 `onKeyDownCapture` 缝先给内部下拉；焦点回触发元素。三层叠开的刷新靠 `forgeTasks.follow` 流帧 + 提交后按 entityKind 精确快照重取，下层浮层不卸载；最上层 `backdropBlur={false}`（Goal 7）。

## 5. 界面要点

统一弹窗：官方 Modal 最大宽 520px（对齐原型 `.st-dlg`），正文「当前 <胶囊> › 切换到 <下拉>」，目标说明同行，终态对象只显「已是终态，没有可切换的状态」，选到「已完成」弹窗内警示条「终态不可逆：确认后将无法再切换状态。」不二次确认，被拒就地显示原因并保留已选目标与说明。动作名取原型 `STX` 定稿措辞逐边表（Roadmap/里程碑：开始推进、送验收、确认完成、退回继续；Spec：送审、批准、驳回、开始实现、送验收、确认完成、退回继续、废弃、恢复为草稿；任务：重新排队、挂起、阻塞、中断、跳过、拒绝）；「只差一个已字」规则与 Toast `<类型>「<名称>」<旧状态> → <新状态>` 见 [ui-usage.md](ui-usage.md)。拖拽视觉：本体 elevation + 半透明、原位虚线占位、目标位置 2px 主色指示线（前缘 before / 后缘 after）。零新增色、零自绘同语义件。官方件映射说明：弹窗阴影 `elevation-prominent` ↔ 原型 `--elev3`、取消钮官方 ghost `Button` ↔ 原型 11px 小钮（`.bug-fchip`），属已获准的官方件映射，不按原型逐位比对。

## 6. 诊断

`forge-workbench.transition-failed` 唯一发射点在切换执行器 catch；`forge-workbench.reorder-failed` 在排序执行器回滚后发射；均经 M2 `WorkbenchDiagFace` 注入发射，payload 含 projectId / entity / from / to / code / message。

## 7. 测试策略（摘要）

34 AC 落层：弹窗逻辑穷举归 function（按状态机元数据矩阵，humanOnly 边零出现）；写径与 face 透传归 internal-api；叠层 / Esc / 拖拽归独立壳 Playwright。「页面做不了工具不允许的流转」两层机械证明：结构 pin（推导模块只 import status-machines 真源）+ 逐边穷举对照。confirm 不被绕开：结构 pin + 集成行为断言。详见 [test-strategy.md](test-strategy.md)。

## 8. 文档同步项

task-loop `state-machine.ts` 中「face:'tool' 唯一调用点是工具」的注释随 M3 实现更新。
