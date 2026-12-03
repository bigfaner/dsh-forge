# AGENTS.md — dsh-forge 工作区约定

## 1. dsh 集成纪律

### 1.1 只插孔，不改制
- 对官方 dsh 机械（会话/工作区/发送链等）的任何拦截、包装、扩展，只允许落在官方留出的合法缝（槽位影子、inject face、adopt 正门、ignorable 事件直写、方法 wrap）；承重假设依赖前必须到官方包源码核销。正本见 `docs/conventions/official-mechanics-interception.md`（合法缝清单、六条硬约束、决策流程、交付要求）。
- 关键硬约束速记：单写者铁律（禁建后补写会话日志）、header 不可变（落点决策做在创建时点）、正确性必须 host 单点保证（客户端竞速只算体验优化）、非介入面零行为差异且零固定税（分流优先装配期）。

### 1.2 复用优先，不自造机制
- 需要能力时先核销官方同语义机械（ctx 服务键/事件/slot/loader/plugin-manager 等），有则复用；候选机制须读源码弄懂声明方式、生命周期、持久化/失效与并发语义后才能裁定——判定「官方没有」须以穷尽读懂为前提；确需自建须在提案/技术设计记录「官方缺什么、为何不自建进官方」。装配缝合优先走官方缝（cordis inject 服务键、官方 loader、plugin-manager 安装通道），不发明平行注入机制。正本见 `docs/conventions/reuse-official-mechanisms.md`。

### 1.3 插件可移植性
- **装配缝归属插件域**：插件包（`packages/plugins/*` 与根级 `plugins/*`，如 git-worktree、task-loop）的装配缝（编排逻辑、与官方机械的缝合面）属于插件自身——插件面向一切满足 dsh 规范的应用，不只服务 dsh-forge。宿主只做 wiring（通道注册 / service provide / Face 注入）。正本见 `docs/conventions/plugin-portability.md`（目标分层、判据、现状漂移面）。
- **plugins 只依赖 lib，不依赖 packages（铁律）**：插件对仓内件的依赖只经 `lib/` 基座（`@dsh-forge/lib-*`），不碰 `packages/*` 的实现、契约或基元——契约与基元归 lib，插件才可能脱离 dsh-forge 的 packages 独立发版。**机械面全在 lint**（`lints/lint-imports.mjs`：前缀白名单只放 `lib-*`，存量经文件级基线只减不增，缩空即删基线），本文不重复规则本体。本文只记 lint 管不了的两条：
  - **例外**：行尾 `// raw-import` 豁免须在执行记录说明理由，且不得用于「契约/基元改走 lib」这类本该修依赖边的事——豁免只给真正的过渡期兼容，不给绕路。
  - **新增插件姿势**：依赖只写 `@dsh-forge/lib-*` 子路径 + 官方 `@deepseek-ai/*` + peer cordis；跨插件协作走 ctx 服务键（`EXPERTS_SERVICE_KEY` 先例），不走 import 另一插件。

### 1.4 外部依赖装配面取证
- **外部依赖装配面结算门 = 真机端到端取证**：子进程/网络/外部文件系统/上游闭源机械的装配代码，fake 契约测试全绿不算交付。正本见 `docs/conventions/external-dependency-verification.md`（适用范围/取证方式/边界）。

### 1.5 依赖与上游
- **官方上游包允许直接 import，禁止 vendor**：「不 vendor」只约束不拷贝官方源码进仓；依赖官方 npm 公开包 + 版本精确 pin 是既定正道（host 依赖三十余个 `@deepseek-ai/*` 包为证）。
- **不存在「零上游 import」全局口径**：该纪律仅是个别产品自建模块的局部决策（事件总线裁决⑧、notify 通道等），不得放大为项目级约束，也不得据此用 `ctx.reflect.get(name)` 丢类型取法规避类型化 import。

### 1.6 跨插件服务在场性检测
- **检测永不缓存，每个消费点现查**：dsh 一切皆插件、可中途装卸——凡消费其它插件提供的服务（如 expert-squad 的 `experts`），在场性须在每次消费点调用期求值（惰性 reflect.get + try/catch），检测结果禁止 memoize；已发出的消息文本允许携带求值时快照（消息即事实）。正本见 `docs/conventions/plugin-service-presence-detection.md`（规则表、正反判据、快照边界）。
- **Cordis 可选具名服务取法**：优先 type-only import 官方包（保留 `ctx.<service>` 具名服务全量类型安全）+ 运行期存在性检查承担 fail-soft；`ctx.reflect.get` 仅限有其局部成因的既有先例，不作为新代码默认配方。
- 先例：`mobile-remote-approval/disc-1`（审批桥接面配方修正）。

### 1.7 产品能力与项目规则分层
- **产品能力落插件工具面与程序内，不落工作区文档**：目录解析、路径查询、行为口径等能力（如 forge_dirs / forge_resolve_path 目录查询）由代码维护并以工具暴露——查询与程序行为天然同源，文档会漂移、工具不会；工作区文档（含 AGENTS）只记项目自身规则。判别：**换一个宿主项目该能力仍成立 → 产品能力**。
- **目录事实唯一事实源 = 工具查询**：任何文档/SOP/提示词中的目录口径与工具结果不一致时，以工具为准。

### 1.8 插件真机验证方式（官方宿主安装通道）
- **dsh web 启动命令**：用 `dsh --profile web` 命令启动官方 dsh web 宿主（用户裁定 2026-11-13）——取证/走查一律经该命令拉起（后台 job 方式，`--no-open --port <port>` 按需加，boot 日志 token 落盘待用）；不自研 web harness 替代形态。
- **被测对象 = plugin-manager 正式安装的最新打包版本**：插件真机取证一律先打包（离手门通过）→ 经 plugin-manager 正式安装进官方宿主（目标宿主 dsh web / dsh desktop，web 优先）→ 安装后 **manifest 版本双校验**（详情页 manifest + 服务面 bundle 特有标记）才采证据——版本不符立即停，不采任何取证。
- **junction/dist 直载形态一律不作验收证据**：Desktop harness 客户端束服务面按安装世代快照服务，profile maintenance 在启动期把 junction 回写安装生成目录——junction 重指不达服务面（判例 2026-11-13：三轮取证误测陈旧 0.15.0 后经抓包定谳）；dev 宿主（dsh-forge-dev）只作开发期冒烟，其取证不作为验收依据。
- **取证顺序纪律**：先廉价校验装载版本（分钟级），再做大取证——避免全面取证后才发现被测物不对的整轮浪费。
- **侵入操作边界**：宿主带 CDP 调试端口重启、插件重装/卸载属侵入操作，重启前 `Get-Process` 回显核对目标进程清单（§2 进程名纪律），完成后恢复原状（无调试端口重启回去、偏好零改动、旧 generation 不删）。

### 1.9 知识条目与正本文档同步
- **`docs/` 正本文档改版时，同步更新对应知识条目**（`.knowledge/` 同名 id）：知识条目为自含全文形态，正本改版后条目不同步即静默过时——新增/修订/废止正本规则的同一提交内，同步 knowledge_write（version_of 链前进）或 supersede 收敛对应条目；无法同步时在提交说明中声明欠账与补齐时点。

### 1.10 schema 库分工与工具定义
- **官方 schema 库按用途分工，不混用、不自造**（用户裁决 2026-11-28）：
  - **插件配置**（cordis 插件 `Config`、设置界面）用 `@deepseek-ai/schemastery`：`static Config = z.object({...})`。
  - **工具的入参与输出 schema** 用 `@deepseek-ai/dsh-tools` 的 `defineTool` 及其内置 schema 写法（`ParameterSchemaSpec` / `ValueSchemaSpec`）：`defineTool({ parameters, output: { schema, render }, execute })`。
  - zod 只用于包内部数据；不用 zod 或 schemastery 构造工具 schema，不写 schemastery/zod 到 JSON Schema 的转换层。
- **工具一律经 `defineTool` 定义**：入参类型由 `parameters` 推导（`InferArgs`），返回值类型由 `output.schema` 推导（`InferValue`）——schema 是唯一真源，返回值少键、多顶层键由 `tsc` 拦截，不手写 JSON Schema 白名单。
- **顶层严格、嵌套不剥键**：`output.schema` 成功支顶层 `additionalProperties: false`；嵌套行对象一律 `additionalProperties: true`（行对象经变量传入时 `tsc` 不查多余键，宿主按 `false` 会拒）。
- **lint 落点**：`lints/lint-tool-schema.mjs`——工具必须经 `defineTool` 定义、嵌套 object 节点必须开放；未迁移工具走计数级基线（文件 → 违规条数），只减不增。

### 1.11 约束落地优先级
- **能程序实现的优先程序，其次 lint，最后才是 agent 约束**（用户裁决 2026-11-28）：一条规则落地时按此顺序选手段——类型推导、编译期断言、运行期校验能做到的不写 lint；lint 能机械拦截的不写进提示词/文档靠 agent 自觉；AGENTS.md 只收前两者做不到的行为约定。
- **lint 脚本统一存放 `{project_root}/lints/`**，经根 `pnpm lint` 链执行，负样例自证接入 `lint:selftest`；文件级基线只减不增，缩空即删基线。

## 2. 工程环境（Windows）

- **任务执行/质量门一律 run-once 命令，禁用 `--watch` 形态**（vite build --watch / tsc -b --watch 等）——worker 结束后 watch 子进程成孤儿持续吃 commit，已实证耗尽全局内存（判例 2026-10-16：两个孤儿 watch 共 3.5GB 触发连环原生崩溃误诊）。
- **任何原生内存崩溃先查 commit charge 再定位进程**：症状族（exit 3221226505 / heap OOM / PowerShell 0x800705AF）在 commit ≥ 95% limit 时是环境级耗尽，崩在哪个进程纯看运气——对具体进程做配方排查即误诊。诊断命令与清理流程正本见 `docs/conventions/windows-commit-exhaustion.md`。根治已落地：worker 任意终态经进程树 Job Object 整树回收（`plugins/task-loop/host/spawn/job-tree.ts`）；pagefile 扩容记录暂缓（用户裁决：记录不实施）。
- **对目录做可继承 ACE 授权（icacls /grant (OI)(CI)）必须预铸时序 + 幂等短路 + 超时上界**：可继承 ACE 写入触发 NTFS 全子树物化传播——满树分钟级独占 1 核，空目录毫秒级；先建空目录授权再填充内容则文件出生即继承、零回溯成本。判例 bug f9a23367（曾阻塞会话发送链路）。正本见 `docs/conventions/ntfs-acl-grant-timing.md`。
- **CDP 调试脚本统一放 `cdp/` 目录**（真机取证/驱动 renderer 的 eval、截图、探测脚本等），不散落 `.forge/tmp` 等临时位置；过程产物（截图、解压转储）不进 git（§5.2）。
- **进程名区分（dev 清理/重启防误伤安装包）**：安装包形态的宿主进程名为 `dsh-forge`，dev 形态为 `dsh-forge-dev`。清理/重启 dev 实例的**全流程**（杀进程、启动、验证）都只允许作用于 `dsh-forge-dev`——过滤条件必须精确匹配（`Get-Process dsh-forge-dev` / `-like 'dsh-forge-dev*'`），**禁用 `dsh-forge*` 前缀通配与裸 `Stop-Process -Name dsh-forge`**（通配会同时命中安装包进程；判例 2026-10-31：清理 dev 孤儿进程时误用 `dsh-forge*` 全量 Stop-Process，幸被中断未遂）。杀进程前先 `Get-Process` 回显目标清单核对，再执行；dev 重启完成后回显确认安装包 `dsh-forge` 进程仍在、未受影响。
- **dev 宿主经 profile.dev junction 装载插件——junction 绑定的是目录，不是分支**：`apps/host/profile.dev/node_modules/@dsh-forge/<pkg>` 用 Windows junction 链接包源（dev 态零拷贝即时生效），junction 指谁就读谁、目标停在旧分支/旧 worktree 不报错。**worktree 合回 main 后必须把指向该 worktree 的 junction 改指 main 检出**，否则 dev 实例永远装载旧产物——症状（改源码/提交/重启 dev 均「UI 不变」）与 Git/构建层无关，极易误诊。判例 2026-10-27：expert-squad junction 残留指向 expert-squad worktree，五次「提交到 main 但 dev 界面无变化」实为装载面读旧检出。诊断口诀：`Get-Item profile.dev\node_modules\@dsh-forge\<pkg>` 看 `Target`；修正 = `rmdir` 旧 junction + `New-Item -ItemType Junction -Target <main 检出包路径>`。
- **子进程不得包 cmd 壳，shell 包装必须隐藏窗口**（用户裁决 2026-11-28）：仓库代码与 agent 下发的命令一律不包 `cmd /c`（含 `cmd /k`、`ComSpec`）；确需 shell 包装时（pnpm/npm 的 `.cmd` 垫片解析等），同一调用必须带 `windowsHide: true`——Windows 上 shell 包装即 `cmd.exe /d /s /c`，不隐藏即弹出可见控制台窗口，长命令就是常驻黑窗。机械面全在 `lints/lint-shell-spawn.mjs`（入根 `pnpm lint`）；无等价非壳形态时行尾注 `// shell-spawn-exempt: <理由>` 豁免。**凡从 `node:child_process` 导入的启动调用（含 `as` 改名）一律带 `windowsHide: true`**——无控制台的父进程（宿主主进程）裸启任何控制台程序都会新建一个带窗口的控制台宿主，与是否包壳无关；存量经 `lints/lint-shell-spawn.baseline.json` 文件级基线只减不增，测试与 e2e 目录不在该规则范围。agent 侧：命令用 PowerShell 原生形态，不以 `cmd /c` 包装。
- **agent 与 worker 下发的命令一律直接调 node 入口，不经 `pnpm` / `npx`**（用户裁决 2026-11-29）：Windows 上 pnpm 每执行一个脚本起两层 cmd（启动器 + 脚本壳），无控制台的父进程下每层弹一个可见窗口——实测经 pnpm 跑两步弹 4 个窗口，直接调 node 为 0。质量门入口见 §4 表；其它命令同理，取包内入口直调（如 `node node_modules/typescript/bin/tsc`、`node node_modules/vitest/vitest.mjs`、各包 `scripts/*.mjs`）。安装依赖（`pnpm install`）不在此限。

## 3. UI 与设计

### 3.1 官方对齐
- **完全对齐官方 dsh 逻辑，尽量复用官方组件**：本项目自建 host 与 UI 层，组合官方组件需要写的**胶水代码**（装配、透传、状态缝合）是允许且预期的交付物；但**不自行编写组件**——官方已有同语义组件/机械（Modal、Switch、dialog 形态、配对/认证流程等）一律复用官方件，产品层只做组合与注入。
- 对齐判据 = 官方实机形态逐位对照（布局、交互词汇、状态语义、刷新/超时机制），不是「语义近似」；走查取证截图归档 `.forge/docs/proposals/<slug>/walkthrough/`（留盘不进 git）。

### 3.2 DESIGN.md
- 根目录 `DESIGN.md` = 本项目设计系统规范：从源码提取（官方 `@deepseek-ai/dsh-client-ui-theme` 令牌 + 产品自绘面 `.dswf-*`），首要原则是**样式尽量跟 dsh 对齐**，非独立设计语言。
- **何时使用**：写任何 UI 代码（新视图、组件、样式）前先读 `DESIGN.md`——取色/字/距/圆角/阴影一律按其令牌表与 Do's/Don'ts，不凭记忆猜值；做 ui-design 类技能或设计走查时是设计侧唯一基准；评审 UI 改动、判断「像不像 dsh」以其对齐判据为口径。
- **何时更新**：令牌消费面出现新自绘形态、或官方包版本升级导致令牌值变化时，同步回写；文档只呈现当前事实，不记调整修复叙事。

### 3.3 选段引用插件（quote-reference / super-composer）
- 两插件构成「划选引用 → 替身呈现 → 发送」一条链；架构、与宿主的交互机制、核心流程与验收流程的正本：
  - `docs/architecture/quote-plugins-architecture.md`——插件包结构与构建、装配链路（双真源校验 + 官方模块系统装载）、两插件模块图、数据架构（草稿单一事实源 + 可见性门控分层）。
  - `docs/architecture/quote-plugins-flows.md`——核心流程（划选插入、替身四态状态机、发送序列化、构建生效）与验收流程（分层矩阵、质量门、新增功能验收清单）。
- 改动这两个插件时先读对应文档；交互流程、序列化格式、构建装载链或验收分层变化时同步回写（只写当前事实，不记修复叙事）。

### 3.4 所见即所得（WYSIWYG）
- **控件显示的状态 = 实际生效的状态**：选中哪个 worktree，创建的会话就属于哪个；会话一出生即归属所选树，不经过「先落别处、稍后纠正」的中间态。
- 判据是用户视角，不是实现视角：绑定决策不得依赖用户看不见的内部态（如「上一个活跃工作区」锚点、「延迟到发送时点再纠正」）；凡显示与行为可能分叉的路径，以显示为准收口。
- 创建绑定 = 创建请求显式传参（显示什么传什么，主树也是显式传项目根），host 零猜测；chip 选中记忆（host 单源）只做显示恢复与哨兵判读，不参与创建路由。判例 2026-10-24：创建时点消费选中记忆即「猜测用户看到什么」——host 重启记忆清空而显示残留（绑 root）、点选与创建时序错位（绑上一个选中的树）两种错位均实证；记忆劫持退役收口。

## 4. 常用工程命令（质量门参考）

工具链：pnpm + TypeScript（tsc -b）+ oxlint + vitest + Playwright。一律 run-once，禁 `--watch`。

| 门 | 命令 | 说明 |
|---|---|---|
| compile | `node node_modules/typescript/bin/tsc -b` | 全量类型编译；完整产物构建用 `pnpm build` |
| fmt | `node node_modules/oxlint/bin/oxlint -c oxlint.config.ts --fix <路径>` | 无独立 formatter；oxlint --fix 承担自动修复 |
| lint | `node scripts/lint-all.mjs` | 全量门 = ox + imports + tokens + shell-spawn + selftest + types + test-types；快速单项用 `node lints/lint-<名>.mjs` |
| test | `node node_modules/vitest/vitest.mjs run <受影响的测试文件或目录>` | **针对性执行受影响功能的测试**；e2e 用 `pnpm test:e2e` |

- **质量门命令直接调 node 入口，不经 `pnpm`/`npx`（agent 与 worker 均适用，见 §2）**：Windows 上 pnpm 执行每个脚本都起一层 `cmd.exe`，`.cmd` 垫片再起一层——无控制台的父进程下每层弹一个窗口，且整条 `lint` 链曾展开为十余个进程。`scripts/lint-all.mjs` 在单进程内串行拉起全部步骤（子进程带 `windowsHide`，macOS/Linux 上忽略）。`package.json` 的同名脚本保留供人手工调用。
- **代码不写死平台专有命令**（含 lint、脚本、测试用例）：不写死 `cmd.exe`——命令解释器经 `process.env.ComSpec` 取；`taskkill`、`icacls`、`where.exe` 等 Windows 专有命令须位于 `process.platform === 'win32'` 分支内，其它平台走等价实现或直接跳过。`lints/lint-shell-spawn.mjs` 规则 1 机械拦截写死 cmd 的启动；其自测夹具内的 `cmd.exe` 字面量是规则的靶数据，不在此限。
- **测试边界纪律**：
  - 测试替身（stub/mock/回放）只落测试进程与测试目录，正式代码路径不触达任何替身。
  - 临时桩须在提交说明中声明，并配套退出任务；正式装配不得以测试开关选择替身，默认关闭 ≠ 边界正确。
  - 不能为通过测试而随意更改正式代码——测试失败先归因（实现缺陷→修复实现 / 断言过时→经主会话裁决后再改 / 环境问题→上抛），不为红转绿擅动实现。
- **测试基线（主会话职责）**：
  - **例外条款**：容器循环开跑后，发起会话先跑一次全量单元/集成测试作为基线（命令按项目自决，不含 e2e——e2e 红灯基线机械另行在位）；其余场合仍只跑受影响的测试（全局 `vitest run` 仅作参考口径，跨包重构或收口验收时才全局跑）。
  - 红灯清单与时点（commit/时间）记入测试基线文档（容器文档目录下的 test-baseline.md），修复任务结算后刷新基线。
  - 基线缺席或时点早于近期 HEAD 前进时，worker 遇失败默认按新回归上报（宁误报不漏报）。
- **循环收口顺序（用户裁决 2026-12-01）**：任务循环全部完成后，主会话按循环结束指示**依次**执行：评审与决断（spec-reviewer / architecture-reviewer / code-reviewer）→ 复盘（`retro-reviewer`）与知识沉淀（learn）及 bug 台账回填 → 呈报；复盘与沉淀不得排到呈报之后。
- **点名专家的派发一律经 `delegate_expert`**：凡以专家名义派发的工作（三面评审、复盘、拆解复核等），必须用 `delegate_expert` 绑定对应专家档案——不用通用 `subagent` 在指令里手写职责，也不给通用子代理取专家名。点名专家 = 该专家的职责面与工具白名单生效，这是派发方式的一部分，不是可选项。
- **专家并行上限**：主会话同时派发的子代理（专家/子会话）**最多 3 位**，超出分批串行派发，避免触发 LLM 限流。
- **测试策略正本**：测试分层、执行树布局、旅程/脚本目录约定与环境约束见 `docs/conventions/testing/core.md`——应用向 forge 测试链（test-gen-journeys → test-gen-contracts → test-gen-scripts → test-run）声明的策略与约束；技能在仓内探测该目录，在场即装载遵循。

## 5. Git 与提交

### 5.1 分支合并纪律
- **禁止 agent 直接合并到 main**：任何分支合入 main 必须先经人类审核——agent 列出合并范围（commit 清单 + diffstat + 回归证据），人类明示批准后才可执行 `git merge`；不得以「上一次获批」为由沿用授权。

### 5.2 提交纪律
- 提交按逻辑单元分批，指名路径 add，禁 `add -A/.` 一把梭；不夹带无关改动与过程产物。
- **插件版本随改动同步 bump**（`plugins/*/package.json` 与 `packages/plugins/*/package.json`，semver 位）：修 bug → patch 位 +1（0.1.**x**）；功能升级/新增 → minor 位 +1（0.**x**.0）；bump 与对应改动同一提交落。先例：input-history 0.1.1（bug ce803be8 修复）。
- **全家桶 `@dsh-forge/forge` 版本递增即打版本 tag**（用户裁决 2026-11-30）：版本提交落地后，在该提交上打注解标签 `forge-v<版本号>`（如 `forge-v0.14.0`），说明写本版承载的交付；tag 与版本提交同一批完成，不等合并后才补。仓内多包并存，标签带 `forge-` 前缀以免与成员包版本混淆；成员包不打 tag。先例：`forge-v0.14.0`。
- **全家桶 `@dsh-forge/forge` 的升版位随成员包的最大变化位**（用户裁决 2026-12-02）：`plugins/forge/package.json` dependencies 所列成员（spec、task-loop、project、knowledge、expert-squad）与基座 `lib/api` 自上一个 `forge-v*` 标签以来有版本变化时，forge 取其中最高的 semver 变化位——成员只有 patch 变化则 forge 升 patch，任一成员升了 minor 则 forge 升 minor，出现 breaking 才升 major；无成员变化不升版。对照口径：`git show forge-v<上一版>:plugins/<包>/package.json` 与当前比较。版本提交同样走 node JSON 往返并打 `forge-v` 标签。先例：`forge-v0.16.0`（spec、task-loop、project 升 minor，lib-api 0.5.2 → 0.6.0）。
- **package.json 变更唯一正道 = node JSON 往返**（`node scripts/bump-version.mjs <目录> <新版本>`，写后自检；`pnpm build`/`pnpm dev` 前置 `scripts/check-package-json.mjs` 全仓机检）：**禁任何非 UTF-8 文本替换重写**（PowerShell Set-Content 等）——多字节截断损坏已六度复发（判例家族 eaea8cea）；bump 后跑 pin-19（`npx vitest run tests/contract/pin-19-package-json-encoding.test.ts`）。
- **不要提交过程文件**：走查截图、临时取证图、探针脚本输出等过程产物一律不进 git 提交。
  - `.forge/docs/**/*.png` 已被 `.gitignore` 默认忽略——**禁止 force-add**（d32/d35 的 force-add 归档是旧先例，已被本裁决取代）。
  - 过程文件归档到 `.forge/docs/proposals/<slug>/walkthrough/` 等工作区目录即可（留在盘上、留在 git 外），在提交说明里用相对路径引用。
  - 提交只含代码、测试与文档（`.md` 台账/走查记录属文档，可提交）。


## 6. mobile 端（apps/mobile）

移动端项目架构、与 host 的交互逻辑（forge:proxy 通道 + forge-stream 镜像 + ask 桥）、核心流程（流式/折叠/ask/TODO/元信息行/文档卡）与验收流程的正本在 `docs/mobile/`，改 mobile 前必读：

- **架构**：`docs/mobile/architecture.md`——目录职责、路由、两条数据通道（durable 历史重拉 + 瞬态流式直传）与渲染合帧。
- **host 交互**：`docs/mobile/host-interaction.md`——`/remote/__rpc` 通道族与 allowlist、forge-stream 镜像事件来源、mobile-bridge 插件缝（waterfall 应答者组合期注册）与已排除路径清单、已读游标 host 单点、配对/审批/模型等其它宿主面索引。
- **API 与加密**：`docs/mobile/api-and-crypto.md`——RPC/推送接口清单（含示例载荷）、隧道域 PSK 加密解密全过程（密钥层级/信封/签名/防重放，配流程图）。
- **核心流程**：`docs/mobile/core-flows.md`——建会话/发送、流式与 turn 折叠、ask_user_question 全链、消息元信息行、TODO 面板、文档卡、已读/未读的当前语义（含用户裁决日期锚）。
- **验收**：`docs/mobile/acceptance.md`——质量门序列、生效路径判据（bundle 刷新 vs host 重启 vs 仅新数据）、六条验收规则与真机 WiFi 验收程序；规则判例见 `docs/mobile/acceptance-examples.md`。

## 7. 可观测性

- **各功能必须确保可观测性**：关键流程（成功里程碑与失败路径）必须经现有事件式日志系统输出诊断日志——host 侧统一走 `emitDiag(ctx, payload)`（`apps/host/src/telemetry/diag-events.ts`，官方 cordis `diag/log` 事件域，info/warn/error 三级），新增错误源 = 新增 emit 点、订阅侧零改动；不得以「异常被 fail-soft 吞掉」为由静默失败。
- **禁直落 console（插件/包侧正本）**：宿主侧包禁止新增直落 `console.warn`/`console.error` 的诊断站点——一律经装配期注入的诊断发射面 + `DIAG_EVENT` 类型化 emit（client 束与 host main 早窗豁免）。规则表、process 进程位、兜底按级分流、正反判据与交付审计要求正本见 `docs/conventions/diagnostic-emit-discipline.md`。
- 埋点规范：payload 就地携带可得字段（`event` 类别、`message`、`projectId`/`sessionId`/`cwd`/`traceId`），`event` 命名用功能域前缀（如 `worktree-create`、`session-bind`）；提案/设计文档中随流程写明埋点面。
