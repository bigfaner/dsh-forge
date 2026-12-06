# 任务状态机：库开放边元数据，程序写入并入 agent 面并按动作校验

## 背景

`@dsh-forge/lib-status-machine` 是纯查询库（零 db、零运行时依赖），只回答「从一个状态可达哪些状态」：

- 边元数据 `TransitionMeta` 固定为 `humanOnly`、`noteRequired` 两个字段（`lib/status-machine/src/index.ts:5-10`）。
- 一台机器一套边表；spec、goal、milestone、roadmap 四台机器经它声明。

task-loop 的 agent、tool 两面边表经同一库声明（`plugins/task-loop/host/domain/tasks/state-machine.ts`），human 面现算。存在两处不足：

- **操作与边的对应没有程序可查的来源。** 「处于某状态可执行哪些操作」只存在于各动词内的校验调用和 `state-machine.ts` 的注释里。
- **有状态写入不在任何矩阵里。** task-loop host 内的状态写入分两类：
  - 直接写 `task_status` 的 SQL 九处：五处经矩阵校验（claimTask、reconcileInterrupted、submitTask、unblockTask、transitionTask），四处直写（表一）。
  - 程序调用 `transitionTask` 六处（表二），按 human 面校验目标，其中两处把终态转回 interrupted。

表一，直写：

| 写入 | 边 | 位置 | 在 agent 矩阵内 |
|---|---|---|---|
| `releaseClaimedTask` | in_progress → pending | `domain/tasks/claim.ts:382` | 否 |
| `reviseAndRequeue` | in_progress → pending、interrupted → pending | `domain/tasks/requeue.ts:62` | 否 |
| auto-block（`add_tasks` 带 `fix_of`） | pending、suspended、interrupted → blocked | `domain/tasks/add.ts:452` | 否 |
| auto-restore（恢复钩子） | blocked → pending | `domain/tasks/transition.ts:48`，触发源为 submitTask、transitionTask、updateTask | 是，但未调校验 |

表二，经 `transitionTask` 的程序调用：

| 写入 | 边 | 位置 |
|---|---|---|
| `driver.pause`（suspended 径） | in_progress → suspended | `host/loop/driver.ts:1686` |
| `onRecurrenceEscalation` | in_progress → suspended | `host/loop/driver.ts:2389` |
| `restorePausedCards` | suspended → pending | `host/loop/driver.ts:3180` |
| `interruptedize` | in_progress → interrupted | `host/loop/driver.ts:3141`，调用点 6 处：1360、1681、2132、2235、2264、3110 |
| `rejectLanding` | completed → interrupted | `host/dispatch-core/settle.ts:527` |
| `reviewTaskAc` | completed、skipped、rejected → interrupted | `domain/tasks/service.ts:334` |

表二按写入函数计，一个函数可以有多个调用点。

表一的四处写入各自带有显式守卫（状态判定或带状态条件的 UPDATE），正确性不依赖矩阵。表二里 `restorePausedCards` 按 suspended 筛选任务，`rejectLanding` 只在结算状态为 completed 时被调用（`host/dispatch-core/settle.ts:639`），`reviewTaskAc` 有显式守卫（`domain/tasks/service.ts:333`）；`interruptedize` 自身只过滤终态（`host/loop/driver.ts:3130`），in_progress 是由调用时序决定的名义源态。

## 决策

状态：已实施。

```mermaid
flowchart LR
  L["lib：边元数据类型开放为泛型<br/>M extends TransitionMeta = TransitionMeta"] --> S["spec：不传 M<br/>源码零改动"]
  L --> T["task-loop：TaskEdgeMeta<br/>actions?: string[]"]
  T --> A["agent 面<br/>全部程序写入 + 动作"]
  T --> B["tool 面<br/>边集不变，动作 = transition_task"]
  A --> O["operationsFor(状态)<br/>两面动作合并去重"]
  A --> V["八个写入点按「动作 + 目标」校验<br/>直写补调"]
```

1. **库开放边元数据类型。** `StateDef`、`StateMachineConfig`、`StateMachine`、`TransitionCheck`、`defineStateMachine` 增加类型参数 `M extends TransitionMeta = TransitionMeta`；`edgeMeta` 与 `canTransition` 成功支的 `meta` 均返回 `M`。`M` 不从配置推断：要么显式给出，要么回落缺省 `TransitionMeta`。库不引入「操作」概念。
2. **task-loop 自行扩展元数据。** 定义 `TaskEdgeMeta extends TransitionMeta`，增加 `actions`（动作标识数组）；agent、tool 两面边表逐边声明动作。
3. **标识入表，函数留在动词。** 边表只记动作标识；动词仍是导出函数，由工具直接调用。标识一律是入口标识，取实际执行写入的函数名，可以按名检索到写入点；工具取工具名；两个钩子取动作名（`auto-block`、`auto-restore`）。`driver.pause` 是循环驱动器对象上的方法，标识取「对象.方法」名，检索落到驱动器的 pause 方法体。
4. **agent 面登记全部由程序执行的状态写入**，包括动词、钩子、循环动作，不论写入经哪个面校验。动作挂在边上，不挂在状态上：某状态下可执行的动作，是从该态出发的各条边上的动作并集。

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending: initial

    pending --> in_progress: claimTask
    pending --> blocked: auto-block
    in_progress --> completed: submitTask
    in_progress --> blocked: submitTask
    in_progress --> interrupted: reconcileInterrupted / interruptedize
    in_progress --> pending: releaseClaimedTask / reviseAndRequeue
    in_progress --> suspended: driver.pause / onRecurrenceEscalation
    blocked --> completed: submitTask
    blocked --> in_progress: claimTask
    blocked --> pending: unblockTask / auto-restore
    suspended --> pending: restorePausedCards
    suspended --> blocked: auto-block
    interrupted --> in_progress: claimTask
    interrupted --> pending: reviseAndRequeue
    interrupted --> blocked: auto-block
    completed --> interrupted: rejectLanding / reviewTaskAc
    skipped --> interrupted: reviewTaskAc
    rejected --> interrupted: reviewTaskAc

    note right of completed
        completed、skipped、rejected 各有一条出边
    end note
```

图上是 agent 面，边上的标注即该边声明的动作。三个面共用同一组状态，各有一张边表：

- **agent 面**：上图。全部程序写入，每条边声明动作。没有零出边的状态。
- **tool 面**：边集不变，每条边的动作都是 `transition_task`。completed 无出边。
- **human 面**：任意可达，不声明动作。

同一条边可以出现在多个面，动作各不相同：`in_progress → suspended` 在 agent 面是 `driver.pause` 或 `onRecurrenceEscalation`，在 tool 面是 `transition_task`。

逐边表（实施与契约测试的对照基准）：

| 当前态 | 目标态 | 动作 |
|---|---|---|
| pending | in_progress | claimTask |
| pending | blocked | auto-block |
| in_progress | completed、blocked | submitTask |
| in_progress | interrupted | reconcileInterrupted、interruptedize |
| in_progress | pending | releaseClaimedTask、reviseAndRequeue |
| in_progress | suspended | driver.pause、onRecurrenceEscalation |
| blocked | completed | submitTask |
| blocked | in_progress | claimTask |
| blocked | pending | unblockTask、auto-restore |
| suspended | pending | restorePausedCards |
| suspended | blocked | auto-block |
| interrupted | in_progress | claimTask |
| interrupted | pending | reviseAndRequeue |
| interrupted | blocked | auto-block |
| completed | interrupted | rejectLanding、reviewTaskAc |
| skipped | interrupted | reviewTaskAc |
| rejected | interrupted | reviewTaskAc |

登记分两类：

- **校验性登记**：八个写入点，写入前按「动作 + 目标」双键校验。四个动词是 `claimTask`、`submitTask`、`reconcileInterrupted`、`unblockTask`；四处直写是 `releaseClaimedTask`、`reviseAndRequeue`、auto-block、auto-restore。
- **标注性登记**：表二的六处，经 `transitionTask` 按 human 面校验目标。登记只描述写入事实，不参与双键；源态由各自守卫或调用时序决定。

5. **tool 面边集不变，每条边的动作声明为 `transition_task`。** 非在飞任务的转移经 `face: "tool"` 校验。in_progress 的两条边（→ suspended、→ interrupted）由工具交给循环面执行，写入按 human 面校验，属标注性登记。human 面不变：现算，不声明动作。
6. **`operationsFor(status)` 放在 task-loop。** 合并 agent、tool 两面出边上的动作并去重。人工可达目标仍由 `transitionTargets(status, "human")` 回答，不并入。
7. **状态写入一律经矩阵校验。** 校验方式两种：八个写入点按「动作 + 目标」双键，从当前态出发、目标为写入的目标态、且 `actions` 含该动作的边存在才放行；表二六处经 `transitionTask` 按 human 面校验目标，通道不变。
   - 既有按目标校验的四个动词改为双键：`claimTask`、`submitTask`、`reconcileInterrupted`、`unblockTask`。
   - 四处直写补调双键校验：`releaseClaimedTask`、`reviseAndRequeue`、auto-block、auto-restore。auto-block 对已是 blocked 的源任务状态不变，不校验。
   - 错误类型与错误码不变（`ERR_INVALID_TRANSITION`），`data.allowed` 取携带该动作的边的目标集。

## 理由

**库给泛型，不内置 actions。** 库不认识任务动词，内置等于让只有一方使用的词汇进入公共接口。带默认值的类型参数使 spec 四台机器源码零改动。`M` 不从配置推断是实施中由编译器确定的：按配置推断时，各边元数据形状不同（有的 `humanOnly`、有的 `noteRequired`）会取首条边的形状而拒绝其余边，spec 四台机器全部编译失败；不推断则两种使用方式都成立。库的设计文档已预留这个方向：业务边表归各插件，「task-loop 未来可定义自身状态机实例复用同一 lib 组件」（`status-machine.md` §7）。

**元数据是标识，不是 `{ 标识, 函数 }`。**

- 依赖方向：现状是动词单向询问机器；反向持有就要把 db、events、循环登记注入到模块加载期构建的冻结常量里。
- 对应关系是多对多且带运行期条件：`submitTask` 按 `result` 分叉；`blocked → pending` 有 unblock 与 auto-restore 两个来源；`in_progress → suspended` 必须经循环面执行。
- 仓内先例有两条：库的设计文档否决了函数式边，理由是「会把守卫逻辑散进边表、毁边表即测试矩阵」（`status-machine.md` §6）；spec 把数据放边表（`humanOnly`），行为放服务的守卫循环（`plugins/spec/host/domain/specs/service.ts:383-385`）。
- 函数表只是分派表：多一层间接，代码不少，目前没有消费方。

**标识取函数名。** 函数名能直接检索到写入点，登记完整性测试可以按名核对。

**agent 面登记全部程序写入。** 只登记一部分会让 `operationsFor` 的回答不完整，现状把直写边排除在外也没有设计依据，注释只称「核心面直转」（`domain/tasks/claim.ts:370`）。另设第三个面只换来报错提示的精度。登记不影响任何校验：按双键校验后，每条边只对声明了它的动作生效。

**终态也登记出边。** `rejectLanding` 与 `reviewTaskAc` 会把 completed、skipped、rejected 转回 interrupted 再派修复卡，这是真实存在的程序写入。登记后 agent 面没有零出边的状态；终态判定在代码里由状态集常量承担（如 `host/loop/driver.ts:3130` 的 `TERMINAL_TASK_STATUSES`），不依赖矩阵。

**tool 面以 `transition_task` 为动作。** host 内传 `face: "tool"` 的调用点只有 transition_task 工具自身（`host/tools/transition-task.ts:187-194`）。动作标识记入口：in_progress 的两个目标由工具交给循环面执行、不经 `face: "tool"` 校验，入口仍是这个工具。

**并入必须伴随双键校验。** 现有动词只按目标校验来源状态：`unblockTask` 的唯一来源守卫是 `assertTransitionAllowed(row.task_status, "pending", "agent")`（`domain/tasks/unblock.ts:43-44`），`submitTask` 同理（`domain/tasks/submit.ts:559`）。现状下这两个动词对错误来源是被拒的。若只并入边、动词仍只按目标校验，会产生两处放行：

- `unblockTask` 作用于 in_progress、interrupted 的任务，直写 pending，绕过循环面。
- `submitTask(result="blocked")` 作用于 pending、suspended、interrupted 的任务。

按动作校验后，每条边只对声明了它的动作生效。直写补调后，三件事成为可被测试钉住的事实：每个状态写入都经矩阵校验；每个程序写入函数都在边表中有登记；八个双键写入点声明的边与校验一致。边已合法，行为不变。

**未采纳。**

- 动词侧自建登记表、不动库：边与动作分处两处，边表本身无法携带动作。
- 新增 core 面登记直写边：多一台机器，收益只有报错提示的精度。

## 影响

- **lib**：类型面多一个带默认值的类型参数，运行期零变化；spec 源码与状态机测试不变。lib-status-machine 0.2.0。
- **task-loop 0.67.0**
  - agent 面含九条原不在矩阵内的边：pending → blocked、in_progress → pending、in_progress → suspended、suspended → blocked、interrupted → pending、interrupted → blocked、completed → interrupted、skipped → interrupted、rejected → interrupted。对已 blocked 的源再次 auto-block 是自环，不登记。
  - 逐边表与每条边的动作由 `tests/domain-tasks/state-machine-actions.test.ts` 钉住；`AGENT_TRANSITION_MATRIX` 的另一消费方 `tests/domain-tasks/transition-face.test.ts` 钉 agent 面 in_progress、pending、suspended、completed 四行与 tool 面边集。
  - 测试覆盖三件事：双键校验按动作的放行与拒绝面（八个写入点各自以函数名为动作调用同一校验入口；unblock 对 in_progress、interrupted 与 submit 对 pending、suspended、interrupted 均仍拒）；`operationsFor` 逐态结果；登记完整性（表一、表二的每个写入函数都出现在边表动作中，标注性登记只查在场，不断言校验）。
  - 双键被拒的报错：`InvalidTransitionError` 带 `action`，`data.allowed` 取携带该动作的边；`domain/tasks/claim.ts:301-315` 两处手工构造的错误同口径。其余转移报错文案不变。
  - `driver.pause` 的标识检索落到驱动器的 pause 方法体，方法体内有含标识的注释锚点。
- **不变**：human 面、tool 面边集；UI 的 `allowedTransitions`（用 human 面，`domain/tasks/detail.ts:165`）；DDL。
- **不在范围**：`packages/core` 下的同名状态机副本。它保留独立边表，两者边表不再相同。
- **随本决策同步的文档**
  - `docs/conventions/task-domain.md` 的 TECH-task-002。
  - `docs/business-rules/task-pipeline.md` 的 BIZ-task-001 与知识条目 `task-pipeline-business-rules`（AGENTS §1.9）。
  - `status-machine.md` §1 的类型签名。正本在 `project.docs_dir` 下的 `proposals/plugin-spec-roadmaps/status-machine.md`，是盘上文件、不入 git，所以工作树里看不到。
