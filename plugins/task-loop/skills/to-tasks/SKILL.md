---
name: to-tasks
description: 把共识终态（spec / 用户直接拆解）转化为任务容器内的任务批次——spec 探测分叉、逐 AC 拆解、单次 add_tasks 全批提交与提交前自查。
---

# to-tasks：拆解为任务

## 一、适用与前置

- 何时用本 skill：spec 共识终态后拆解任务；或用户直接给出口头/文字目标要求拆解（两入口同一文档、同一收尾模板）。
- 前置：
  - 容器 slug 已定（任务容器 = slug 本身；向用户确认或从上下文取用，不得臆造）。
  - spec 在场时，以其 AC 判据清单为拆解输入；task 侧零 spec 感知——判据经拆解逐字下发到任务 `acceptance_criteria`。
  - 拆解只对 `approved` 态的 spec：`awaiting_approval` 态须先经用户批准，`completed` 态冻结不可拆解（后续需求走新 spec）。

## 二、spec 在场探测分叉

1. 先调 spec 域查询工具探测 spec 是否在场（工具返回值即事实，零服务依赖）。
2. 在场 → 读其 AC 判据清单（逐条 AC 判据原文），整理为判据清单后进入第三节。
3. 缺席 → 独立拆解路径照常：判据由用户/你自己直接给出并逐条列明，继续第三节。

## 三、拆解规则

- 粒度：一任务 = agent 一次可独立收口的委派粒度；逐 AC 映射承担——每条 AC 判据原文落到恰好一个任务的 `acceptance_criteria`（一格一 AC）。
  - 粒度过大上限：验收判据 >3 条，或 `scope` 跨 ≥4 个互不相关的目录。命中上限即粒度过大信号——建议再拆，由拆解 agent 自行斟酌。
- 依赖排序：拆解产出按执行序排列；`depends_on` 用批内 `local_id` 表达（批内互引合法）。要让既有任务等待新任务：新任务建卡时写 `depends_on`，再用 update_task 调整后继任务的依赖（两步，不原子）；依赖边错误（漏边、多边、时序颠倒）经 update_task 的 `depends_on` 增删（`add` / `remove`）修正。
- 专家指派：每任务**必填** `expert` = 专家键（形制 ^[a-z][a-z0-9-]*$，如 ui-craftsman / feature-builder）；可用专家键经 list_experts 查询——专家团在场时键须存在且启用，缺席时只校验键形制。
- facets：每任务**必填非空**，声明交付触及的运行期装配面（取值限工具 schema 词表；多个面从严）。spec 在场时可参考交付档位期望面取值。
- facets 提示：spec 在场时，另把交付档位期望面（档位→面映射：ui / api / pure-logic / docs）经 `context` 的 `facets` 键逗号分隔预填进任务定义（如 `facets=ui,api`）——纯文本随 acceptance_criteria 走，task 侧零 spec 感知；worker 结算自报 facets ≠ 该提示时 submit_task 仅 warn 提示（不拒写）。无 spec 或无面可判时省略该键。
- 其余格填空：`brief` 写清任务目标正文（spec 缺席时它是 worker 的唯一定义源；估时、破坏性标记、覆盖率期望以普通文字写在这里）；`scope` 用结构化三键（created/modified/removed，相对项目根路径）；`context` 用 KEY=VALUE 数组（键唯一）。

## 四、收尾模板（抄写降为填空——模板即合法入参）

1. 先列出 AC 判据清单（spec 在场时逐条判据原文；缺席时列自定判据）。
2. 用**单次** `add_tasks({ slug, tasks: [ ... ] })` 提交全批，每任务格填空：

```text
add_tasks({
  slug: "<容器 slug>",
  tasks: [
    {
      local_id: "<批内唯一 id>",
      title: "<任务标题>",
      expert: "<专家键>",
      facets: ["<运行期装配面>"],        // 必填非空，词表见工具 schema
      brief: "<任务目标正文>",
      acceptance_criteria: ["<对应 AC 判据原文——逐字一致>"],
      priority: "P1",                    // 可选
      complexity: "medium",              // 可选
      scope: { created: [], modified: [], removed: [] },  // 可选，相对路径
      context: ["KEY=VALUE", "facets=<ui,api>"],  // facets 提示格：交付档位期望面逗号分隔；无面省略
      depends_on: ["<批内 local_id>"],   // 可选，批内互引或同容器既有任务
      fix_of: { slug: "<源任务 slug>", local_id: "<源任务 local_id>" },  // 可选，修复链
    },
  ],
})
```

- **铁律 1（禁散调）**：一次 `add_tasks` 调用提交全批（单项 = 长度 1 的数组）——禁止散调拼批。
- **铁律 2（判据逐字一致）**：`acceptance_criteria` 每条 = 对应 AC 判据原文逐字复制——禁转述、缩写、改写（下游投影按判据文本逐字对齐，转述即断链）。
- **修复链格**：`fix_of` 的 slug + local_id 成对指向同容器既有任务；block_source 缺省即 true（源已 blocked 时必为 true）。带 fix_of 的任务项 `local_id` 形制：block_source 为 true 时 `fix-<n>`，否则 `disc-<n>`——循环按该形制识别修复任务。

## 五、判例检索提示（拆解径——查好预填，不零注入）

1. **历史判例检索**：拆解涉及修复/加固性质的任务时，先检索缺陷台账历史判例，把命中项经 `context` 预填进对应任务（`BUG_LESSON=<bug_id> + 一句话根因/教训`，多条分行）；只保留与改动面直接相关的判例——宁缺勿滥，无命中零注入。
2. **测试判例检索提示**：测试类任务（或改动触及测试策略/用例的任务）另检索 `.knowledge/` 测试判例域三类——**flaky 史**（用例 + 环境 + 复发轮次）、**测试退役理由**（被测物变更 → 用例去向）、**覆盖真空**（评审发现的缺席面）；命中同样经 `context` 预填，无命中零注入。

判例检索只服务拆解径（拆解时查好、预填进简报）；程序派生的修复任务不由本技能经手，其判例事实由派发链路结构化携带。

## 六、收尾复核（建卡后、派发前）

全批建卡、自查清单过完后，收尾固定委派拆解复核专家 `task-reviewer` 对整批任务卡做一轮复核。委派由**主会话**执行（该档案主会话可见，worker 子会话不可见）。

- 输入来源：主会话委派前经 forge_resolve_path（spec.dir，入参 spec slug）解析出 spec.md 绝对路径，连同容器 slug 一并写入委派指令；专家不自行解析目录，读 spec.md 与任务卡复核。
- 无 spec 的拆解径：委派指令不带 spec.md 路径，复核跳过「对 spec 的忠实度」面，其余三面照常。
- 复核的四个面：
  1. 对 spec 的忠实度——每条判据落到恰好一个任务且逐字一致；spec 方案的承诺都有任务承载；任务不夹带 spec 没要求的内容。
  2. 判据自身矛盾——同一任务的判据两两不互斥，合并起来可满足。
  3. 任务间冲突——对同一文件的改动相反、`scope` 重叠冲突、依赖成环或时序颠倒、内容互为前提。
  4. 可执行性——判据要求的动作 worker 做得到；做不到的应声明取证欠账。
- 结论分两级：
  - **阻断级**（穷举）：漏判据、判据改写、判据互斥、任务冲突、不可执行、任务夹带 spec 没要求的内容、spec 方案的承诺无任务承载。阻断级问题必须修订后才进入派发。
  - **建议级**：除阻断级枚举项外的其余意见，由拆解 agent 自行斟酌；粒度过大（命中第三节上限）属建议级。
- 修订：只经 update_task 改写任务卡；依赖边错误经 update_task 的 `depends_on` 增删（`add` / `remove`）修正；现有工具不能删任务，无法改写的多余任务呈给用户。
- 复审：修订后交同一专家复审一轮；仍有阻断级问题则停下呈给用户。
- 问题出在 spec 自身（如判据互斥）时不改 spec，停下呈给用户。

## 七、自查清单（提交前逐条对照）

1. `local_id`：批内唯一（重复拒全批）；带 `fix_of` 时形制 `fix-<n>`（block_source true）或 `disc-<n>`。
2. `title` 非空；`expert` 为合法专家键（见拆解规则·专家指派）；`facets` 非空且属强制域词表。
3. `brief` 正文格已填（spec 缺席任务的定义源）。
4. `scope`：结构化三键 created/modified/removed；元素为相对项目根路径；同一路径不得跨数组重复；未知键即错。
5. `context`：KEY=VALUE 数组，键唯一。
6. `acceptance_criteria`：与 AC 判据逐字一致（禁转述/缩写/改写）。
7. `depends_on`：批内 local_id 或同容器既有任务；无悬空引用、无环。
8. fix 链：`fix_of` 的 slug + local_id 成对；源任务已 blocked 时 block_source 必为 true；修复链深有上限（沿修复关系列计算）。
9. facets 提示：交付档位期望面经 `context` 的 `facets` 键逗号分隔预填（如 `facets=ui,api`）；无面可判时明确省略，不留空串。
10. 粒度：对照第三节上限逐任务检查——验收判据 ≤3 条且 `scope` 不跨 ≥4 个互不相关的目录；命中即建议再拆。
