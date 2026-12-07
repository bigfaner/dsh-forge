# Spec 阶段问询、提示段与任务循环交接

## 用户旅程

用户在协作态让 spec 送审或批准时，会被弹框追问下一步意图（是否派评审、是否做设计）。现状的答案是一份裁决数据，执行规则散在提示段里，模型要把两边拼起来才知道做什么；自由输入会报错或被翻译成相反的意思。用户重新打开一个已有 spec 时，提示词只告诉模型锚和状态，不告诉它属于哪条线、到了哪一步、接下来能做什么。拆解之后，spec 的协作规则和任务循环的规则同时注入，两套叠在一起。

意图推断：`enhancement`。五块改动都是对既有能力的修订：问询与 `next` 重设计、提示段重组、新增一条与任务循环的交接、状态钮调整、相关技能与系统提示段的口径同步。它们共同回答一个问题：spec 走到每一步时，模型怎么知道该做什么。

## 方案

### 一、阶段问询

- **送审**（draft → awaiting_approval）：一道单选题，三个选项——「派评审，评审方面按 spec 内容确定」「派评审，我来指定重点评审哪些方面」「不派评审，等我自己审阅」。选第二项后追加一道**多选题**「重点评审哪些方面」，四个固定方面：架构与设计、自洽性、可测试性、量级与拆批。
- **批准**（awaiting_approval → approved）：一道单选题，三个选项——「做设计，范围按 spec 内容确定」「做设计，只出设计文档（只写 design.md，不做线框图、原型和接口手册）」「不做设计」。选项文案不随 spec 的 tier 变化。
- **应答归属**：

| 应答形态 | 单选题 | 多选题 |
|---|---|---|
| 点选 | 按选项映射 | 按勾选映射 |
| 只有文字 | 未作答，不流转，原话回传 | 算文字提议，照常流转，原话进 `note` |
| 勾选加文字 | 不可能出现（官方弹框清空勾选） | 勾选进 `extra`，原话进 `note` |
| 既没勾选也没文字 | 未作答，不流转 | 未作答，不流转 |
| 取消 | 收束回合，不流转 | 收束回合，不流转 |

- **流转确认与退出确认**：跳过或只打字都按未决处理——不流转、协作状态不变、原话回传，不按用户拒绝处理。`exit_spec` 的返回补一个提示字段承载原话。

### 二、`next` 指令对象

- `action`：六个封闭枚举值，题面每个选项恰映射到一个——`dispatch-review-auto`、`dispatch-review-focused`、`no-review`、`design-auto`、`design-doc-only`、`no-design`。
- `hint`：一句固定中文短句，程序按模板生成，一动作一句，不拼接用户原话。不做设计时逐字为「不做设计；等用户下一步指令，不自行开始拆解任务。」
- `extra`：按动作分型的参数对象；`note`：用户原话，位于 `extra` 之外。
- **工具返回的呈现**：先一句「用户已在问询弹框中做出决定」，再给 `hint` 与可读的要点（评审方面、范围、备注），不附裸 JSON。模型不感知弹框提问过程，全靠这一行识别用户决定。
- **阶段规则的执行前提**：写作「用户在问询弹框或对话消息中要求…时即执行，弹框里的选择等同用户的明确指令」，不把弹框选择排除在「用户要求」之外。
- 非送审、批准的流转，`next` 为 null。

### 三、提示段

- 段名两个：`forge:spec`（协作总纲）与 `forge:spec-state`（状态信息 + 当前阶段规则）。原 `forge:spec-collab`、`forge:spec-stage` 两名退役。
- **协作总纲**是不含阶段参数的常量文本，只有段首行随有无锚变化。四条：需求探索与成文按 grilling 技能进行（一句原则、指向技能，不复述步骤）、AC 原子性、事实与决策的分界、流转授权纪律。任何阶段都适用的做事原则放总纲，只对某个阶段成立的做法放阶段规则。
- **三处分工**：探索与成文的方法归 grilling 技能；文档落在哪里归协作状态注入的「成文位置」行；slug 怎么取只在「slug 取值」行写一份（小写英文、连字符分词、概括需求主题、项目内唯一，成文前用 list_specs 查重）。grilling 技能去掉文档落点与注册路径的描述，改为指向协作状态注入。
- **状态信息**：锚、所属挂链、当前阶段与中文含义、进入当前阶段的时间、该阶段规则、接下来可做什么。挂了 milestone 写所属 roadmap 与 milestone；独立 Spec 写明不隶属于任何 roadmap 或 milestone，视为正常形态。「接下来可做」由状态机边表推出，任何阶段不设默认动作，统一等用户下令。提示词不描述程序自动行为。逐阶段内容与完整示例见同目录 `prompt-sections.md`。
- **起步阶段**的状态段：当前未关联 spec 且首要任务是弄清真实需求；成文位置（基目录来自目录查询，slug 用 `<slug>` 占位）；slug 取值；一行可用工具（create_roadmap、create_milestone、create_spec、list_specs，不讲用法）。草稿起成文位置整条路径都是真实值。
- **查询规则**：进入时间取流转台账中最近一条目标态为当前状态的记录，草稿阶段无流转记录时取 spec 的创建时间。目录查询不可用时不输出成文位置行，并发 warn 诊断，不退回相对路径。
- **渲染方式**：状态段文本由段的 `text(context)` 函数现算——每次装配求值，函数内按当前状态分支（有无挂链、锚是否失效、各阶段规则），用 TypeScript 自带的模板字符串拼出完整文本。真实值现查后直接进入字符串，不注册系统提示词变量，不经 `{{变量}}` 替换。条件与循环都写在函数里，不引入第二套模板语法。唯一的字面占位是无锚成文位置里的 `<slug>`：那时 slug 确实还没生成，它是给模型看的说明。
- **与其他段的关系**：待验收告知与阶段规则同时出现时，告知在前。协作中或非协作中，只要交接标记里有待验收的 spec 就注入告知；告知文本写明已告知而用户未回应时不重复催促。子会话装配下两段恒为空串。
- **`forge:pipeline` 系统提示段**同步三处：approved → in_progress 的推进条件不再写「开始派发」；已退役的 `batch_add_tasks` 改为 `add_tasks`；不再写 Spec 文档落点路径。「用户明确指向某阶段即视为赞同」的规则保留。

### 四、与任务循环的交接

- **写入方是 spec 插件**（任务循环事件化后写入点由 task-loop 迁至 spec 侧）。spec 装配层监听 `forge/loop-started`（与 `forge/task-settled` 同一处理函数）：任务循环首次派发时发射该事件，spec 侧幂等开工；确实发生 approved → in_progress 流转且载荷带会话 id 时，向该会话写入交接事件，载荷含 slug。spec 已处于实现中不写；子会话（`header.origin === 'subagent'`）不写；会话注册表取不到会话对象不写；append 失败留警告诊断不重试，开工与推进照常。
- **写入时点**：写入方在首次派发时写——首次派发触发 approved → in_progress 流转即写交接事件，这是交接事件的唯一写入时点；拆解任务不写。
- **例外**：`finalize_goal` 的存量自愈（`plugins/spec/host/domain/specs/goal-finalize.ts`，Goals 全 completed 时对仍处已批准的 spec 补写 approved → in_progress 流转）不写交接事件——交接事件只由首次派发触发的写点写入，spec 自身的状态流转一律不写交接事件。
- **契约**：事件类型名与载荷 schema 定义在 `@dsh-forge/lib-api`，两个插件均从该定义取用；与官方会话事件类型的声明合并留在插件侧，与现有 `forge/progress` 事件同一做法。
- **spec 投影折叠**：遇到交接事件，把 slug 并入会话的交接标记集合，同时把协作状态置为未激活；遇到 spec 自己的进入、退出事件，只覆盖协作状态与锚，交接标记集合不变。旧日志里没有交接事件的会话，折叠结果与改动前一致。结构版本号升为 2。
- 交接事件写入前挂起的进入协作意图，写入后不再生效。
- **客户端视图**为 `{ active, slug, stage }`，`stage` 是当前阶段的中文阶段名；交接标记集合不下发客户端。
- **执行任务由用户决定**：首次派发时 spec 的状态流转是程序行为；任务是否执行必须由用户明确指示，程序不自动派发。拆解任务的工具回执写明这一点，覆盖拆解后到任务循环启动前的空窗。
- **待验收告知**：交接标记中的 slug，当前确实处于待验收的，按 slug 升序以有序列表列出，静默注入，由模型转告用户；以 spec 表为准。告知本身不伴随状态钮：协作状态未激活时工具栏没有状态钮。用户此时若重新进入某个 spec 的协作，状态钮显示的是当前锚，与告知并存。

### 五、设计产物与状态钮

- **设计产物**全部落在 spec 目录下的 `design` 子目录：`design/design.md`、`design/wireframe.md`、`design/prototype/`、`design/api-handbook.md`。to-design 技能与其契约测试同步；用户选「只出设计文档」时只出 `design/design.md`。
- **状态钮**：删除图标画进胶囊尾部，只有图标可点，标签不响应。悬停提示：有锚显示 `Spec · <slug> · <阶段中文名>`；无锚显示「Spec · 正在探索中」。采用官方「计划」钮没有的形态，产出一份架构决策记录说明原因。

## 改动范围

### 触点

spec 插件（`plugins/spec/`，minor 位 +1）：

- `host/collab/stage-questions.ts`：题型、选项文案、应答归属表、`next` 构造。
- `host/collab/projection.ts`：状态加交接标记集合，折叠按事件类型分支，结构版本 2，客户端视图与状态 schema 分开。
- `host/collab/pending.ts`：事件载荷不变；挂起的进入意图在交接后失效的处置。
- `host/index.ts`：投影注册处接入阶段查询缝；forge/spec 与交接事件的会话事件类型声明合并（照 task-loop 的 forge/progress 做法）。
- `package.json`：增加 `@deepseek-ai/dsh-session` 依赖（精确 pin，版本同 task-loop），minor 位 +1。
- `host/collab/sections.ts`：两段重组、段名、状态信息、成文位置与 slug 取值、待验收告知、目录查询与台账查询缝。
- `host/faces.ts`：问询条目补 `multiSelect`；目录查询与台账读取的切片。
- `host/tools/transition-spec.ts`、`host/tools/exit-spec.ts`、`host/tools/enter-spec.ts`：确认题按未决处理；`next` 输出 schema 与类型同源；`exit_spec` 返回补提示字段；段名引用同步。
- `host/prompt/index.ts`：`forge:pipeline` 段三处口径同步。
- `skills/grilling/SKILL.md`：去掉文档落点与注册路径，指向协作状态注入。
- `skills/to-design/SKILL.md`：设计正文移入 `design` 子目录；只出设计文档时的产物范围。
- `ui/spec-chip.tsx`、`ui/spec-chip.css`：形态与悬停文案。
- `tests/`：上述各面的测试，含 `tests/skills/to-design-contract.test.ts`、`tests/prompt/index.test.ts` 的段名与路径迁移。

task-loop 插件（`plugins/task-loop/`，patch 位 +1）：

- `host/tools/add-tasks.ts`：按开工返回值写交接事件；回执写明执行任务由用户指示。
- `host/assembly/tool-family.ts`：spec 开工服务的窄面改为带返回类型。
- `host/progress/index.ts`：交接事件并入已知会话事件类型的声明。
- `tests/`：交接事件写入用例与回执文案用例。

lib 基座：

- `lib/api/src/dto/forge.ts`：交接事件类型名与载荷 schema。
- `lib/api/package.json`（patch 位 +1）与 `plugins/forge/package.json` 的版本 pin。

文档：

- `.forge/adr/<日期>-spec-chip-inline-exit-icon.md`：状态钮形态的架构决策记录。

### 复用核销

- **官方问询弹框应答格式**：每题自带自由输入与「跳过」，无法禁用。单选题只要有文字，提交时清空已选项只回传 `custom`；多选题文字与勾选并存（`packages/client/ui-user-questions/src/client/QuestionComposer.tsx:385-396`）。这是应答归属表的依据。
- **官方 ask 支持多选**：问询条目有 `multiSelect` 字段，缺省单选（`packages/interaction/user-questions/src/types.ts:66`）。现有 `SpecAskQuestion` 漏了该字段，维度题实际按单选发出，本次补上。
- **会话投影折叠接收全部事件**：非本域事件原样返回同引用（`plugins/spec/host/collab/projection.ts:47`）。折叠改为按事件类型分支不违反该约定；结构版本升级即满足「同键须同版本同折叠」的注册约束。
- **协作状态的唯一写入面在 spec 插件**（`plugins/spec/host/collab/pending.ts:120-136`），载荷受 strict schema 约束。task-loop 不写该事件；「协作状态结束」由折叠识别交接事件时完成，零新写入缝。
- **spec 开工服务返回 `{ from, to } | null`**（`plugins/spec/host/domain/specs/service.ts:470-485`），`null` 兼表「已开工」与「非 spec 容器」，写入判据须先区分两者。
- **task-loop 已有会话事件写入先例**：`forge/progress` 事件（`plugins/task-loop/host/progress/index.ts:33`、`:288`），交接事件照此形态。
- **目录事实来源**：`forge_dirs` 同源解析（`plugins/spec/host/prompt/index.ts:172-177` 已有先例）；目录事实是异步取，段函数现为同步，取值经查询缝注入。
- **状态钮形态**：官方「计划」钮是一整个按钮、点任意位置退出（`packages/client/ui-plan/src/client/PlanModeControl.tsx`）。本 Spec 的偏离以架构决策记录留档。

### 待核实

- `SpecAskQuestion` 补 `multiSelect` 后，官方宿主上多选题须以多选形态呈现——真机走查确认。
- `next` 的输出 schema 若迁到 `defineTool` 派生，`extra` 按动作分型的 `oneOf` 写法须在官方 schema 子集内——实现时核。

## tiers

`ui`、`pure-logic`：问询弹框的多选形态、状态钮形态与悬停须真机走查；应答归属、`next` 构造、投影折叠、提示段渲染、技能文本走单测。
