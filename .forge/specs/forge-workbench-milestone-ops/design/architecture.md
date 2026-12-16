# Forge 工作台 M3 · 结构与边界设计（architecture）

> 读者：M3 实现者。基准 = AGENTS.md §1、M2 设计正本 `specs/forge-workbench-panorama/design/{architecture,ui-usage}.md`（M3 建于其预留位上，不复述 M2 已定内容）、spec `../spec.md`（8 Goal）。视觉与文案归 M2 ui-usage 与设计正本 `specs/forge-workbench-business-page/design/interactions.md` §3。
>
> 状态机真源（已核对现状）：`plugins/spec/host/domain/status-machines.ts`（MILESTONE_STATES/ROADMAP_STATES 同构四态、SPEC_STATES 七态）、`plugins/task-loop/host/domain/tasks/state-machine.ts`（TOOL_STATES tool 面边表 + `transitionTargets(current, face)` 单源纯函数）、域动词 `objective-lifecycle.ts`（transitionMilestone/moveMilestone）、`roadmap-service.ts`（transitionRoadmap/confirmRoadmapAchieved）、`spec-lifecycle.ts`（transitionSpecByKey）、`tasks/transition.ts`（transitionTask 已收 `face` 先验）。

## 1. 模块清单（M3 触点）

```
plugins/forge/ui/workbench/
  detail/
    transition/                      新增——统一切换弹窗（唯一 M3 新目录）
      model.ts                       纯逻辑：合法去向推导、说明必填判定、动作名拼接、
                                     提交请求组装（function 档单测对象）
      transition-dialog.tsx          UI：官方 Modal + M2 下拉原子 + 说明输入 + 终态提示 +
                                     被拒就地呈现；props 收执行器，零 RPC
  blocks/
    roadmap/                         修改——里程碑卡拖拽与键盘排序；before/after 换算纯函数
                                     reorder-anchor.ts 落本目录（roadmap 专属，不进 shared/）
  page/
    overlay.tsx                      修改——浮层栈启用 kind='transition' 枚举位（M2 预留）
    data/faces.ts                    新增写面句柄接口：TransitionExecutorFace / ReorderExecutorFace
    data/remote.ts                   修改——新写端点方法包装（见 §3）
  atomic/status-chip.tsx             不改代码——接线 M2 预留的 onOpenTransition? 回调

plugins/spec/host/assembly/typert-remotes.ts   修改——forgeSpecs 补端点（§3.1）
plugins/task-loop/host/assembly/typert-remotes.ts  确认透传（§3.2，改动近零）
lib/api/src/dto/forge.ts                        修改——TransitionTaskInput 增可选 face（§3.2）
```

依赖方向沿用 M2 全部规则（blocks/detail 禁 rpc*、blocks 禁互引、detail 禁 blocks、page 唯一装配面），M3 无新增放宽；新增的 `detail/transition/` 受 detail/ 既有禁令约束。

```mermaid
flowchart LR
  subgraph UI["forge/ui/workbench"]
    PG[page/ overlay + data/] --> TD[detail/transition/<br/>model.ts + dialog]
    PG --> RB[blocks/roadmap/<br/>reorder-anchor.ts]
    TD --> AT[atomic/ SelectDropdown·StatusChip]
    RB --> AT
    PG -->|注入执行器句柄| TD
    PG -->|注入排序执行器| RB
    PG -->|onOpenTransition 接线| AT
  end
  PG --> RPC1["forgeSpecs remote<br/>(plugins/spec/host)"]
  PG --> RPC2["forgeTasks remote<br/>(plugins/task-loop/host)"]
  RPC1 --> DOM1["域动词（零改动）<br/>transitionRoadmap / confirmRoadmapAchieved<br/>transitionMilestone / moveMilestone / transitionSpecByKey"]
  RPC2 --> DOM2["transitionTask(face)<br/>（已支持 face，零改动）"]
  DOM1 --> SM1[status-machines.ts 边表单源]
  DOM2 --> SM2[tasks/state-machine.ts 边表单源]
```

## 2. 决策一：统一切换弹窗的分层边界

### 2.1 纯逻辑与 UI 的切线

`detail/transition/model.ts` 全部为 function 档纯函数，UI 不内联任何规则：

| 纯函数 | 入参 | 出参 | 对应 AC |
|---|---|---|---|
| `targetsOf(kind, status, edges)` | 对象种类、当前态、**服务端元数据 DTO**（§2.2） | 合法去向列表：`{ to, noteRequired, isTerminal, label, desc }`，默认选中第一项 | Goal 2 |
| `actionLabelOf(kind, from, to)` | from/to | 动作名（送审/批准/驳回/…/挂起/阻塞/…，按已裁决词表）；与状态名只差一个「已」字时返回 undefined（不显示动作名） | Goal 2「动作名：描述」 |
| `canSubmit(target, note)` | 选中目标 + 说明文本 | 布尔（noteRequired ∧ 空白 → false） | Goal 3 |
| `buildRequest(entity, target, note)` | 实体标识 + 目标 | 提交请求形状（含任务恒带 `face:'tool'`） | Goal 3/6 |

理由：spec 可测性节明文「纯逻辑 + 注入提交执行器」「合法去向与必填说明推导为 function 档纯函数」。动作名词表是裁决定稿的静态映射，属展示投影而非状态机——放 model.ts 而非服务端，边表仍在服务端单源，两端不重复。

### 2.2 边表元数据的来源：读端点下发，不复制边表

弹窗不硬编码边表（spec 明文）。边表元数据由 host 下发：

- `forgeSpecs.transitionEdges`（新增读端点）：一次返回 `{ roadmap, milestone, spec }` 三族边表投影——每条边 `{ from, to, noteRequired, humanOnly }`，直接由 `status-machines.ts` 的三个 machine 实例派生（`availableTransitions` + `edgeMeta`），域文件零改动。快照形状随装配取一次，随项目切换重取（过 guard 序号守卫）。
- 任务 tool 面边表：`forgeTasks` 新增 `transitionTargets` 读端点（或并入既有快照读），由 task-loop `state-machine.ts` 的 `transitionTargets(current,'tool')` 逐态投影；`face:'agent'` 与 human 面不暴露——页面做不了工具不允许的流转由 **服务端 `assertTransitionAllowed(current, to, 'tool')`** 兜底，前端列表只是呈现。
- 理由：边表单源在 `status-machines.ts` / `state-machine.ts`（契约测试已在遍历）；UI 侧任何第二份边表都会漂移，下发投影让「合法去向由状态机元数据驱动」成为数据事实而非约定。humanOnly 边（各对象 待验收→已完成、Spec 的待评审→草稿）天然出现在投影里，`targetsOf` 只须标记 `isTerminal`/说明提示，无需特判。

### 2.3 三宿主共用一个弹窗实例

- 弹窗组件**只挂一处**：`page/overlay.tsx` 按栈渲染。三个宿主（AC 连线任务行、行内详情、任务详情浮层）都不持有弹窗，只经 M2 预留的 `StatusChip.onOpenTransition(entity)` 回调把 `{ entityKind, entityId, slug?, currentStatus, triggerEl }` 上抛——M2 已定「M3 由 page 在装配处传入实现，块零改动」，此处照办。
- page 收到回调后 push 栈条目 `{ kind: 'transition', payload, triggerRef }`；`triggerRef` 供 modal-shell 关闭后焦点恢复（M2 已实现）。
- 实体分类：roadmap/milestone/spec/task 各自带 `entityKind` + 名称；缺陷不入（`onOpenTransition` 对缺陷不接线，胶囊不可点）。
- 理由：一个实例一份表单状态（已选目标/已填说明/被拒原因），三宿主零复制；「点胶囊不触发行点击」由 StatusChip 既有 `data-dswf-status-chip` 的 stopPropagation 保证，M2 结构已承载。

## 3. 决策二：写径与 DTO 落点

### 3.1 forgeSpecs（plugins/spec/host/assembly/typert-remotes.ts）

| 端点 | 动作/形状 | 域动词 | 覆盖边 |
|---|---|---|---|
| `roadmapMutate`（既有） | action 联合值域 `'create'\|'update'\|'moveMilestone'\|'confirm'` **增 `'transition'`**（入参 `to: 'pending'→'in_progress'｜'in_progress'→'awaiting_acceptance'｜'awaiting_acceptance'→'in_progress'` + note；`to='completed'` 拒绝 invalidInput，completed 唯一走 confirm） | `uiTools.transitionRoadmap`（actor='ui'） | 待开始→进行中、进行中→待验收、待验收→进行中（说明） |
| `roadmapMutate` confirm（既有，零改动） | `action='confirm'` | `uiTools.transitionRoadmap` → 聚合派生守卫 | 待验收→已完成（终态不可逆提示在前端） |
| `milestoneTransition`（新增 remote） | `{ projectId, slug, milestoneId, to, note? }` → `{ milestone, edgeWrites }` | `uiTools.transitionMilestone`（actor='ui'，域函数内含 milestoneMachine 守卫、noteRequired、completed 时边沿一/边沿三链式两写） | 里程碑全量四边（含待验收→已完成——AC「forgeSpecs 暴露里程碑全量流转写径端点」） |
| `transitionEdges`（新增读端点） | 见 §2.2 | machine 实例派生 | 三族元数据投影 |

理由：

- Roadmap 三条边不各开一个端点、也不新建第四个 remote——`roadmapMutate` 是 roadmap 写面既有的封闭动作通道，加一个 `transition` 动作即最小影响面；`confirm` 聚合守卫径保持独占 completed 边，避免出现两条 completed 写径（spec 已裁决「不新增第四条端点」）。
- 里程碑流转独立成 remote 而非塞进 `roadmapMutate`：其返回形状（milestone 行 + edgeWrites 链式写入清单，供联动 Toast）与 `RoadmapMutateSnapshot`（RoadmapRow 或全量新序）不同型，且域动词签名不同；`moveMilestone` 留在 `roadmapMutate`（既有，零改动）。
- 入参/出参类型落 host 本文件（对齐 `RoadmapMutateSnapshot` 等既有 host-local DTO 模式），不动 `lib/api/dto`——spec 改动范围表对 lib/api 只列了 `TransitionTaskInput.face` 一项。
- actor 一律走 `requireUiTools` 的 'ui' 实例（对齐 confirm 现状注释「actor 不降级伪装，uiTools 缺席 = typed unavailable」）——完成边「只认人」由 actor 通道机械保证，页面无需传任何标记。

### 3.2 任务 face 透传（lib/api/dto/forge.ts + task-loop）

- `lib/api/src/dto/forge.ts` `TransitionTaskInput`（:748）增可选 `face?: 'human' | 'tool' | 'agent'`，注释注明缺省 'human' 行为零变化。
- `plugins/task-loop/host/assembly/typert-remotes.ts` `transition`（:735）现状 `svc.transitionTask({ ...input, projectKey })` 整包透传——DTO 加字段后 **wire 契约自动携带 face，remote 本体近零改动**（仅需更新 :167 注释「host 内传 face:'tool' 的调用点只有该工具」的不变量表述：M3 后 UI 工作台为第二个显式调用点，边矩阵单源仍是 `state-machine.ts`）。
- 域层 `tasks/transition.ts` 已收 `face`（:124、:146-150 `assertTransitionAllowed(row.task_status, input.toStatus, input.face ?? 'human')`）且 **reason 全边必填**（:140 先于转移校验）——M3 零域改动，前端传 `face:'tool'` 即与 `transition_task` 工具同边表；被拒抛 `InvalidTransitionError` / `ReasonRequiredError`，经 failureOf 保真过 wire。

### 3.3 forge 零自有域数据、零直读 db 的保证点

- workbench UI 侧无任何 SQL/db import（lint 既有规则 + M2「数据通道只进 page」）；M3 新触点全部是 `page/data/remote.ts` 的 typed face 包装。
- 全部前置条件（边合法性、noteRequired、humanOnly、聚合派生守卫、链式联动）都在 host 域动词内完成——前端不预判、不放宽；服务端拒绝是唯一裁决。
- 联动结果（里程碑/roadmap 链式转待验收）不由前端推断，而由 `milestoneTransition` 返回的 `edgeWrites` 与快照重取呈现。

## 4. 决策三：里程碑排序

### 4.1 换算纯函数（blocks/roadmap/reorder-anchor.ts）

```ts
anchorOf(order: readonly string[], draggedId: string, targetId: string,
         position: 'before' | 'after'): { before?: string; after?: string }
```

- 拖拽与键盘（聚焦卡头 ↑/↓）产出同一中间形状 `(draggedId, targetId, position)` 再入本函数——两条输入路径一条写径（AC 要求）。
- 键盘 ↑/↓ 的 targetId/position 由相邻卡推导（上移 = 前一张卡的 `after`，下移 = 后一张卡的 `before`），同样过本函数，不做第二套换算。
- 边界自检：目标为自身 → 返回 undefined（不发请求）；首/尾越界由相邻推导天然不产生。互斥二选一（对象形状上 `before`/`after` 恰一字段）与 host `moveMilestone` 的 anchorKind!==1 守卫（objective-lifecycle :402-410）对锁。
- 理由：function 档单测可直接穷举首/中/尾/自身/相邻退化；放 `blocks/roadmap/` 而非 `blocks/shared/`——排序是 roadmap 块专属，进 shared 反而暗示跨块复用。

### 4.2 调用面与失败回滚

- 执行器经 `page/data/faces.ts` 新增 `ReorderExecutorFace { move(input): Promise<{ assignments }> }` 注入 roadmap 块；实现 = 既有 `roadmapMutate action='moveMilestone'` 包装（端点零新增）。
- 数据流：拖/键落下 → 本地乐观重排（立即反映）→ 调执行器 → 成功以返回的 `assignments`（服务端 seq 全量）覆盖本地序（服务端为序的唯一真源，C1 重排重判开工等链式结果随快照/follow 收敛）→ 失败：恢复重排前快照序、就地提示、经回调上抛 page 记 `forge-workbench.reorder-failed`。
- 回滚基准是**进入排序前的 follow 快照序**而非手工逆操作——不做多步撤销，失败一步还原，杜绝中间态累积。
- 与 M2 装配关系：roadmap 块的顺序状态仍来自 `forgeSpecs.follow` 快照，乐观序只是渲染覆盖层；`guard.ts` 序号守卫保证并发 follow 帧不吞回滚。

## 5. 决策四：浮层栈与 Esc（M2 预留位的取用）

```mermaid
sequenceDiagram
  participant Chip as StatusChip(三宿主任一)
  participant OV as page/overlay.tsx(栈)
  participant TD as transition-dialog
  participant EX as 执行器(page/data)
  Chip->>OV: onOpenTransition({entityKind,id,currentStatus,triggerEl})
  OV->>OV: push {kind:'transition',payload,triggerRef}
  OV->>TD: 渲染(栈顶, backdropBlur=false 由 modal-shell 定)
  TD->>TD: targetsOf(边表快照) → 下拉/说明/终态提示
  TD->>EX: executor(buildRequest)   // 提交
  EX-->>TD: Ok(snapshot) → Toast + pop 栈 + 触发对象快照刷新
  EX-->>TD: Err(reason) → 弹窗保持,保留已选目标与说明,就地呈现原因
  Note over TD,EX: Esc: modal-shell onKeyDownCapture 缝先给内部下拉,<br/>不消费才落到官方 Esc 监听 → 只 pop 栈顶
```

- **入栈**：kind='transition' 是 M2 预留枚举位，modal-shell 的 Esc 键序捕获、焦点回 `triggerRef`、最顶层 blur 豁免全部复用，M3 零新增叠层逻辑。
- **三层叠开的数据流**（任务弹窗 → 任务详情浮层 → 切换弹窗）：任务两层的刷新不靠切换弹窗逐层广播，而靠既有 `forgeTasks.follow` 流——`transitionTask` 尾部 `emitTasksChanged`，流帧经 guard 守卫后各层就地更新；切换弹窗自身提交成功后 pop 并触发当前对象快照重取。Roadmap/里程碑/Spec 不在流面，提交成功后由 page 按 `entityKind` 精确重取该对象快照（roadmapMutate/milestoneTransition 返回行即最新快照，直接落入快照缓存）。三层「保持打开」= 任务详情浮层与任务弹窗只消费流帧，不因栈顶变化卸载。
- 被拒时「对象状态不变并刷新快照」：执行器 catch 后照发快照重取（防竞态下状态已变而表单未觉），表单态保留在弹窗组件内。

## 6. 诊断面

| 事件 | 发射点 | payload |
|---|---|---|
| `forge-workbench.transition-failed`（error） | `page/data/remote.ts` 切换执行器包装的 catch（唯一发射点；弹窗内呈现由执行器结果承载） | `projectId, entityKind, entityId, slug?, from, to, face?, code, message` |
| `forge-workbench.reorder-failed`（error） | `ReorderExecutorFace` 包装 catch（回滚完成后发射） | `projectId, roadmapSlug, milestoneId, before?/after?, code, message` |
| 链式联动提示 | 非 diagnostics——`milestoneTransition` 返回 `edgeWrites` 逐条 → 官方 Toast「<类型>「<名称>」<旧> → <新>」 | — |

- 全部经 M2 `page/data/diag.ts` 装配的 `WorkbenchDiagFace` 注入发射，禁 `console`（沿用 M2 §6 前缀约定，事件名已在 M2 登记位）。
- 弹窗层不直接发射诊断——失败经执行器返回值上抛，由 page 统一记，与 M2「blocks 不直接发射」同一纪律。

## 7. 决策理由汇总与跨 Spec 核对

| 决策 | 理由 |
|---|---|
| 边表元数据读端点下发，UI 零边表 | 状态机边表已有契约测试遍历锚；前端任何副本必然漂移 |
| roadmapMutate 加 `transition` 动作而非新 remote | 封闭动作通道最小影响面；completed 独占 confirm 径，杜绝第二条 completed 写径 |
| 里程碑流转独立 remote | 返回形状（edgeWrites 联动清单）与域动词签名独立，塞进 roadmapMutate 需 Union 快照，成本更高 |
| 任务 face 走 DTO 可选字段整包透传 | 域层已收 face、reason 已全边必填——零域改动即满足「缺省 human 行为零变化」 |
| 排序复用 moveMilestone 既有端点 | 端点已具备且含 C1 重排重判；新增只是 UI 面 |
| 回滚以快照序为基准 | 一步还原，不做逆操作链；服务端 assignments 成功后覆盖，序真源唯一 |
| 弹窗单实例挂 overlay、宿主只上抛 | 一份表单状态；三宿主零复制；焦点/键序逻辑全在 modal-shell（M2 已实现） |

跨 Spec 规则冲突核对（list_specs 候选 = forge-workbench-panorama 已完成、本 Spec 已批准）：M3 规则与 M2 预留位一一对应（kind 枚举、onKeyDownCapture 缝、onOpenTransition 位、诊断事件名），无相交冲突。唯一需要**文档同步**（非冲突）的点：task-loop `state-machine.ts` 头注释「host 内传 face:'tool' 的调用点只有该工具」在 M3 落地后失效，实现期随 §3.2 更新该注释与相关结构测试的表述，边矩阵单源不变。
