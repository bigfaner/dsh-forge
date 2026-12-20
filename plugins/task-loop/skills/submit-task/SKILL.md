---
name: submit-task
description: 通过 `submitTask` 结算你执行的任务——一段经得起审计的如实 summary，带验收判据的任务须逐条给 `ac_results` 证据，并按工作区提交规范（`AGENTS.md`）或常识性 Conventional Commits 附上 commit hash。先以 preflight 取本任务骨架，再按本技能填判断性字段。在执行完任务简报并通过质量门后使用。
user-invocable: false
---

# 结算任务（Submit Task）

只结算你亲手执行的那个任务，以容器 `slug` + `local_id` 定位。只结算一次，且如实结算：`submitTask` 是 agent 唯一能离开 `in_progress` 的出口，而记录是一份审计工件。本技能讲的是工具无法替你做的判断：那些字段里*填什么*。

## 先预检取骨架，再填判断

调用格式以工具为准，不自己拼。首次调用先预检——工具按本任务定义（判据条数、档位、结果形态）返回最小合法骨架与逐字段校验结果，**不落账**：

```text
submit_task({ slug: "<简报 TASK_ID 行斜杠前段>", local_id: "<同行的斜杠后段>", result: "<success 或 blocked>", preflight: true })
```

回执给三样东西：骨架（照抄字段形态）、未满足项（逐字段列出缺什么错什么）、判据条数。按下面各节把判断性内容填进骨架——`summary`、`ac_results[].evidence`、`evidence` 路径——填完可再预检一次直到未满足项为空，然后去掉 `preflight` 正式提交。被拒时按回显的修法改，不凭猜测试第二轮。

骨架遵守的形状约束（供理解，不必背）：

- `ac_results` 条数 = 本任务验收判据条数、同序；每项只有 `met` 与 `evidence`，不写判据原文；零判据的任务不给该字段。
- `gate` 四项同给；定义了验收判据的任务 `test` 必须为 true。
- 声明了 created/modified 文件就必须带 `commit_hash`。
- `evidence` 一经给出，`face` 与 `artifacts` 必须同给（纯单测/集成档的任务也不例外，此时 `face` 是形状占位），且 `tiers` 里的每个路径必须同时出现在 `artifacts` 中、盘上在场。

| 本任务档位                             | 骨架给出的 `evidence` 形状                                                                                                               |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 只含 `function`                        | `{ face: "ui", artifacts: ["<单测文件>"], tiers: { unit: ["<单测文件>"] } }`                                                             |
| 只含 `internal-api`                    | `{ face: "ui", artifacts: ["<集成测试文件>"], tiers: { integration: ["<集成测试文件>"] } }`                                              |
| 只含 `ui` 或 `public-api`              | `{ face: "<ui 或 public-api>", artifacts: ["<截图/日志/trace 路径>"] }`                                                                  |
| 真机档叠加 `function` / `internal-api` | `{ face: "<ui 或 public-api>", artifacts: ["<真机工件>", "<测试文件>"], tiers: { unit: ["<测试文件>"] } }`（集成档同理填 `integration`） |
| 只含 `chore` / `docs`，或未声明档位    | 不给 `evidence`                                                                                                                          |

## 成功路径——组织记录

质量门序列与失败分诊在你的派发简报里，在那里执行。结算时，记录是结构化的——拆进各字段，不要把所有东西塞进自由文本：

- **`summary`**——一句话说明结果。它是记录的首行兼结果行：对照任务的 `brief`（"要达成什么"）说明目标是否及如何达成——评审者不看 diff 也该信这一行。只复述任务标题的 summary 即属失败的 summary。
- **`key_decisions`**——塑造结果的决策，作为独立数组（≤3 条：选了的方案而非备选、遵守的约束、划定的边界）。不要混进 `summary`。
- **`files`**——实际改动的文件对象 `{ created[], modified[], removed[] }`：正斜杠路径，按新建/修改/删除三组给出。包含测试夹具与生成产物——这是供日后审计的 diff 清单。
- **`notes`**——自由语境补充（过程旁注、假设声明、范围外发现）。只承载叙述性内容，不承载证据：判定类事实一律走结构化字段，`notes` 里不埋门禁与 AC 结论。
- **`gate`**——跑了什么就报什么：compile、fmt、lint、test 四个布尔同给（all-or-none），gate 整体缺席不触发同给校验。不报没跑过的门，不把失败的门报成通过，不编造覆盖率数字。

### AC 证据——`ac_results` 单数组，逐项给，不要写成散文

带 `acceptance_criteria` 创建的任务，只有当 `gate` 的 test 项为 true、且站在一次叫得出名字的真实测试运行之上时才过证据门。每条标准以**单个数组** `ac_results` 逐项提交：

```text
ac_results: [
  { met: true, evidence: "<一行证据>" },
  ...
]
```

- 每条标准一个数组项，与任务定义同数同序；判据原文不写——工具按任务定义逐字补齐；
- `met`——每条标准一个布尔；
- `evidence`（可选）——每条标准一行证据：覆盖用例/命令 + 其结果（"AC-2 由 `dispatch-task.test.ts` 的 describe 块 'pool verdict' 覆盖——通过"）。证据输出过长时，按工件归档约定归档，叙述里只引用子目录路径。

数组与任务定义同数同序；任一条 `met: false` 即拒绝 success——要么补测试，要么以 blocked 结算并点名未覆盖的标准。

### 交付档位结算——证据两形

**档位判定**（按任务定义的 `tiers` 键声明，六档词表：`ui` `public-api` `internal-api` `function` `chore` `docs`；query_task 快照可见）。结算门按任务自身的档位逐档核对，多档为「且」，一条错误报齐未满足的档位：

| 任务的档位                        | success 结算证据                        | 能否申报欠账           |
| --------------------------------- | --------------------------------------- | ---------------------- |
| 含 `ui` 或 `public-api`           | 真机 `evidence`，或申报 `evidence_debt` | 能——欠账只对这两档开放 |
| 含 `internal-api`                 | `evidence.tiers.integration` 至少一项   | 不能，申报即拒         |
| 含 `function`                     | `evidence.tiers.unit` 至少一项          | 不能                   |
| 只含 `chore` / `docs`，或档位为空 | 不设取证门（质量门 + `ac_results`）     | 不适用                 |

e2e 档——**证据两形二选一**：

- **取证完成形**：`evidence` = `{ face, artifacts[], tiers: { integration[], unit[] }, note? }`。`face` = 真机取证所属档（`ui` / `public-api`）；`artifacts` 每项盘上在场；`tiers` 声明各档证据，路径必须取自 `artifacts`，缺省的组视为空；`tiers.integration` 承担 `internal-api` 档、`tiers.unit` 承担 `function` 档——一份 `evidence` 可同时覆盖 e2e 与其余档。真机取证工件（截图/trace/日志）归档路径进 `artifacts`；fake 契约测试全绿不算取证。
- **债务声明形**：`evidence_debt` = `{ suite, specs[], note? }`——实现 + 单测绿、唯一缺口是真机取证时，声明欠账照常结算（实现态），欠账 test-run 任务由循环自动派生。前提如实：声明的只是「尚未取得的真机取证」，不是「不需要取证」。

**`evidence.tiers` 声明须属实、会被复核**：集成档证据 = 测试进程内组装真实模块、进程外依赖用接口级替身的测试；单元档证据 = 白盒单测。机械门不按文件名判断测试属于哪一档，`tiers` 声明是否属实由主会话与交叉评审对照项目的测试文件规范核对——虚报档位等同伪造记录。

两条红线：

- 欠账只对 `ui` 与 `public-api` 开放。`internal-api` 档取不到环境属于环境问题，修环境，不记欠账；其余档申报 `evidence_debt` 直接被拒。
- 档位一经判别确定，不得为满足结算门而升层或降层重定档。

两形各自可带一个可选 `note`——只写取证方式与环境说明/欠账缘由，语境性内容；判定事实不进 note。已取得取证证据的，同时在 `ac_results` 对应条目的 `evidence` 引用归档子目录路径。带取证门档位的任务 `result=success` 证据皆缺，提交即被拒。

### 三类测试任务的证据口径

工作区测试策略文档（结算时探测常规约定目录）在场则遵从其细则，缺席不破环——本节正文自含结算判据，不硬编码任何仓内路径；项目特化由拆解期解析进任务简报。以下只谈结算口径，与工作区策略一致、不分叉：

- **旅程/契约任务（`test-gen-journeys` / `test-gen-contracts`）**：
  - `ac_results` 的 `evidence` 引契约路径（所属容器目录的 `testing/<旅程名>/` 下的 journey.md 与 contracts/；容器目录经 forge_resolve_path 解析——spec 容器 `dest=spec.dir`（入参 slug），feature 容器为文档根下 `features/<slug>/`——不硬编码仓内路径）；
  - 结算证据须列**覆盖的明确行为清单**并逐条标注**分层正当性**——每条旅程回答「为何值得一条 E2E、单元测试为何覆盖不了」（价值标准把门：空契约/恒真断言/单元测试可覆盖的旅程不可 success）。
- **脚本任务（`test-gen-scripts`）**：
  - `evidence` 引落盘的 spec 路径；每条断言须带**断言-契约溯源标注**（来源契约条目 id）；
  - 待实现锚已回填实锚并盖 `last_anchor_sync`；契约与实现不一致不上报调和、只走 fix/disc 链——就地调和不可 success。
- **test-runner 收口任务**：
  - 失败一律 `result=blocked`，归因三路——脚本产物 / 实现产物 / 契约文档；执行体不裁决分叉、不改任何一方产物。
  - 提案交付准绳 = **最终一次收口 `success`**——中间收口失败不算失败终点，处置后由新收口任务重跑。

### e2e 取证债——实现态部分结算，不为欠账 blocked

真机 e2e 断言取证是外部依赖装配面的结算门，但它不挂死实现任务：实现 + 单测绿、唯一缺口是真机 e2e 断言取证时，走债务声明形（见上节）照常 `success` 结算——欠账 test-run 任务由循环自动生成（依赖你的实现任务），取证在后继任务完成。前提如实：声明的只是「尚未取得的真机取证」，不是「不需要取证」；单测/门禁没绿就不许走这条路（那是 blocked）。债务声明形只对 `ui` / `public-api` 档任务开放——`internal-api` 档任务的验证靠集成测试、无真机可断言面，债务任务按构造不可达，交集成测试证据结算。

简报带 `E2E_BASELINE_RED` 行时：清单内 spec 的失败 = e2e 套件入场前既有失败，机械判定为非本任务回归——比对归因，不顺手修；只有清单外的新红灯才可能归因到你的改动。

### 结算清单

1. `submitTask` 前 **todo 全部 `completed`**——提交时不允许残留未关闭的 todo（两步以内的琐碎任务可整体跳过 todo 纪律）。
2. 工件落盘按 worker 基座「产物落盘」约定执行（目录结构与序号命名以该约定为正本）；结算增量：记录的叙述部分（summary/证据/notes）**只写子目录路径**，绝不粘贴大段内容。
3. `TASK_ID` 形如 `slug/local_id`——按斜杠拆开填入两个定位字段。
4. 结算回执列出验收判据时，用 `ac_results` 逐条核对回显（与提交逐位对应）。

## 提交规范（两种状态）

结算前先提交，让 `commit_hash` 记录改动。适用哪套规范取决于工作区：

1. **存在带提交规范的 `AGENTS.md`** → 遵循它——消息格式、scope 词汇、暂存规则，凡它钉死的一律照办。
2. **无此类规范** → 退回常识性 Conventional Commits：`<type>(<scope>): <subject>`——subject 小写祈使句、72 字符内，type 取 `feat` / `fix` / `docs` / `test` / `refactor` / `chore`，scope 取被改动的包或层。

无论哪种：只暂存**显式文件路径**——绝不 `git add -A` / `git add .` / `git add --all`（大范围暂存会把无关改动卷进提交）；只提交与本任务相关的文件，绝不提交无关的既有改动。

**git 缺失**——若 `git` 不可用（命令不存在、不是仓库），不伪造 `commit_hash`：以 reason `git unavailable: <detail>` 结算 `result=blocked`，交给 fix 链或用户处理。

## Blocked 路径

`result=blocked`，`reason` 带具体原因，按简报的失败分诊归类（挺过约 3 次内联尝试的简单/瞬时问题，或复杂/复发问题——不要循环）。组织方式：你尝试了什么、什么失败了、拿什么证据（命令输出摘录、错误文本）。结算按固定三步次序执行：

1. **先提交**——把过质量门的完成部分 git commit（消息带任务键；暂存与提交规范同上「提交规范」节，不含过程文件）；
2. **再写 resume.md**——把 {task_loop.task_dir}/resume.md 覆盖写为固定三段——「已完成（含 commit hash）／进行中／待办」，仅保留最新状态（commit hash 供接手 worker 从 hash diff 续跑不重做）；
3. **后结算**——`result=blocked`，`reason` 附 commit hash 与剩余范围描述。

**不自派 fix 任务**：任务派生权限归主会话与循环处置层——blocked 只如实结算（原因+证据），后继 fix 任务由处置方派生。执行会话调用 `addTask` 会被拒（`ERR_WORKER_ADDTASK_DENIED`）；这不是需要绕行的错误，是流程边界——正确动作就是本节的 blocked 结算。

修复完成后，其被阻塞的源任务自动恢复——`submitTask` 结果会列出已恢复的任务；无需再做任何事。

## 禁止操作

| 操作                                       | 原因                         |
| ------------------------------------------ | ---------------------------- |
| 带着失败、未运行或无依据的门提交 `success` | 伪造记录                     |
| 手工编辑状态——数据库、任务记录、索引       | 状态只能经 pipeline 动词变更 |
| 重复提交或流转已结算的任务                 | 终态流转仅限人类             |
| 提交一个你没有执行的任务                   | 只结算你跑过的东西           |

## 如果 submitTask 调用本身失败

错误文本会写明被违反的预期（缺 summary、`ac_results` 形状/条数不符、门只给了一半、取证门档位缺证据两形）。按其所列修好输入后重试。若工具不可达，上报派发方或用户——绝不改用文件编辑作为变通。
