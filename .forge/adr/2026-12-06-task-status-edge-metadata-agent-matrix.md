# 任务状态机：库开放边元数据，直写边并入 agent 面

## 背景

`@dsh-forge/lib-status-machine` 是纯查询库（零 db、零运行时依赖），只回答「从一个状态可达哪些状态」：

- 边元数据 `TransitionMeta` 固定为 `humanOnly`、`noteRequired` 两个字段（`lib/status-machine/src/index.ts:5-10`）。
- 一台机器一套边表；spec、goal、milestone、roadmap 四台机器经它声明。

task-loop 的 agent、tool 两面边表经同一库声明（`plugins/task-loop/host/domain/tasks/state-machine.ts`），human 面现算。存在两处不足：

- **操作与边的对应没有程序可查的来源。** 「处于某状态可执行哪些操作」只存在于各动词内的校验调用和 `state-machine.ts` 的注释里。
- **有状态写入不在任何矩阵里。**

| 写入 | 边 | 位置 | 在 agent 矩阵内 |
|---|---|---|---|
| `releaseClaimedTask` | in_progress → pending | `domain/tasks/claim.ts:382` | 否 |
| `reviseAndRequeue` | in_progress → pending、interrupted → pending | `domain/tasks/requeue.ts:62` | 否 |
| auto-block（`add_tasks` 带 `fix_of`） | pending、suspended、interrupted → blocked | `domain/tasks/add.ts:452` | 否 |
| auto-restore（恢复钩子） | blocked → pending | `domain/tasks/transition.ts:48` | 是，但未调校验 |

这四处写入各自带有显式守卫（状态判定或带状态条件的 UPDATE），正确性不依赖矩阵。

## 决策

状态：已定向，未实施。

```mermaid
flowchart LR
  L["lib：边元数据类型开放为泛型<br/>M extends TransitionMeta = TransitionMeta"] --> S["spec：不传 M<br/>源码零改动"]
  L --> T["task-loop：TaskEdgeMeta<br/>actions?: TaskAction[]"]
  T --> O["operationsFor(状态)<br/>合并各面出边的 actions"]
  T --> V["动词校验<br/>按「动作 + 目标」双键"]
```

1. **库开放边元数据类型。** `StateDef`、`StateMachineConfig`、`StateMachine`、`TransitionCheck`、`defineStateMachine` 增加类型参数 `M extends TransitionMeta = TransitionMeta`；`edgeMeta` 与 `canTransition` 成功支的 `meta` 均返回 `M`。库不引入「操作」概念。
2. **task-loop 自行扩展元数据。** 定义 `TaskEdgeMeta extends TransitionMeta`，增加 `actions`（动作标识数组）；agent 面边表逐边声明动作。
3. **标识入表，函数留在动词。** 边表只记动作标识，以动词函数名或钩子名为标识；动词仍是导出函数，由工具直接调用。
4. **`operationsFor(status)` 放在 task-loop。** 合并各面机器出边上声明的动作；跨面合并不进库。tool 面的动作口径见「实施时确定」。
5. **直写边并入 agent 面，不另设第三个面。** agent 面的目标形态：

| 当前态 | 目标态 | 动作 |
|---|---|---|
| pending | in_progress | claimTask |
| pending | blocked | auto-block |
| in_progress | completed、blocked | submitTask |
| in_progress | interrupted | reconcileInterrupted |
| in_progress | pending | releaseClaimedTask、reviseAndRequeue |
| blocked | completed | submitTask |
| blocked | in_progress | claimTask |
| blocked | pending | unblockTask、auto-restore |
| suspended | pending | resume |
| suspended | blocked | auto-block |
| interrupted | in_progress | claimTask |
| interrupted | pending | reviseAndRequeue |
| interrupted | blocked | auto-block |
| completed、skipped、rejected | 无出边 | 无 |

并入的五条边与 resume 行，其写入不经 agent 面校验，登记只影响 `operationsFor` 的可见性。

6. **动词校验改按「动作 + 目标」双键。** 从当前态出发、目标为动词的目标态、且 `actions` 含该动词的边存在，才放行。错误类型与错误码不变（`ERR_INVALID_TRANSITION`），`data.allowed` 取携带该动作的边的目标集。纳入的动词是现有经 `assertTransitionAllowed(…, "agent")` 校验的全部四处：`claimTask`、`submitTask`、`reconcileInterrupted`、`unblockTask`。

## 理由

**库给泛型，不内置 actions。** 库不认识任务动词，内置等于让只有一方使用的词汇进入公共接口。带默认值的类型参数使 spec 四台机器源码零改动。

**元数据是标识，不是 `{ 标识, 函数 }`。**

- 依赖方向：现状是动词单向询问机器；反向持有就要把 db、events、循环登记注入到模块加载期构建的冻结常量里。
- 对应关系是多对多且带运行期条件：`submitTask` 按 `result` 分叉；`blocked → pending` 有 unblock 与 auto-restore 两个来源；`in_progress → suspended` 必须经循环面执行。
- 仓内先例：spec 把数据放边表（`humanOnly`），行为放服务的守卫循环（`plugins/spec/host/domain/specs/service.ts:383-385`）。
- 函数表只是分派表：多一层间接，代码不少，目前没有消费方。

**并入 agent 面。** agent 面的定义就是「动词与钩子拥有的边」，释放、重排、auto-block 都属于此。现状排除没有设计依据，注释只称「核心面直转」（`domain/tasks/claim.ts:370`）。另设第三个面只换来报错提示的精度。

**并入必须伴随双键校验。** 现有动词只按目标校验来源状态：`unblockTask` 的唯一来源守卫是 `assertTransitionAllowed(row.task_status, "pending", "agent")`（`domain/tasks/unblock.ts:43-44`），`submitTask` 同理（`domain/tasks/submit.ts:559`）。只按目标并入会产生两处放行：

- `unblockTask` 作用于 in_progress、interrupted 的任务，直写 pending，绕过循环面。
- `submitTask(result="blocked")` 作用于 pending、suspended、interrupted 的任务。

按动作校验后，每条边只对声明了它的动作生效。「声明的边 = 动词实际走的边」由此成为可被测试钉住的绑定。

**未采纳。**

- 动词侧自建登记表、不动库：边与动作分处两处，边表本身无法携带动作。
- 新增 core 面登记直写边：多一台机器，收益只有报错提示的精度。

## 影响

- **lib**：类型面多一个带默认值的类型参数，运行期零变化；spec 源码与状态机测试不变。lib-status-machine 升 minor。
- **task-loop**
  - agent 面新增五条边：pending → blocked、in_progress → pending、suspended → blocked、interrupted → pending、interrupted → blocked。对已 blocked 的源再次 auto-block 是自环，不登记。
  - `AGENT_TRANSITION_MATRIX` 的唯一消费方是契约测试 `tests/domain-tasks/transition-face.test.ts`，其中钉住 in_progress、pending、suspended 三行（53-55 行）需更新。
  - blocked、interrupted 两行未被钉住，其 agent 面报错的 `data.allowed` 随边集变化：补断言，或明确不钉。
  - 新增测试：四个动词的动作校验拒绝面（unblock 对 in_progress、interrupted；submit 对 pending、suspended、interrupted，均仍拒）；每个动词声明的边与其实际校验一致。
  - agent 面报错文案：`data.allowed` 改取携带该动作的边；`domain/tasks/claim.ts:301-315` 两处手工构造的 `InvalidTransitionError` 同步。
- **不变**：human 面、tool 面边集；UI 的 `allowedTransitions`（用 human 面，`domain/tasks/detail.ts:165`）；DDL。
- **不在范围**：`packages/core` 下的同名状态机副本。它保留独立边表，本决策实施后两者边表不再相同。
- **实施时确定**
  - 经 `transitionTask` 的 human 面校验执行的两个动作：暂停（in_progress → suspended）、resume（suspended → pending，`host/loop/driver.ts:3180-3186`）。agent 面登记只影响 `operationsFor` 的可见性，两者口径是否统一。
  - tool 面的动作口径：`operationsFor` 是否合并 tool 面，以何为动作标识（候选：tool 面每条边声明 `transition_task`）。
  - 四处直写是否补调矩阵校验（边已合法，行为不变）。
  - `plugins/spec/host/domain/status-machines.ts` 头部引用的 `status-machine.md` 在当前工作树中不存在，实施前需确认正本位置。
  - `docs/conventions/task-domain.md` 的 TECH-task-002 随实施同步。
