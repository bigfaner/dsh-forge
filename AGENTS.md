# AGENTS.md — dsh-forge 工作区约定

## 1. dsh 集成纪律

### 1.1 只插孔，不改制

- 对官方 dsh 机械（会话/工作区/发送链等）的任何拦截、包装、扩展，只允许落在官方留出的合法缝（槽位影子、inject face、adopt 正门、ignorable 事件直写、方法 wrap）；承重假设依赖前必须到官方包源码核销。正本见 `docs/conventions/official-mechanics-interception.md`（合法缝清单、六条硬约束、决策流程、交付要求）。
- 关键硬约束速记：单写者铁律（禁建后补写会话日志）、header 不可变（落点决策做在创建时点）、正确性必须 host 单点保证（客户端竞速只算体验优化）、非介入面零行为差异且零固定税（分流优先装配期）。

### 1.2 复用优先，不自造机制

- 需要能力时先核销官方同语义机械（ctx 服务键/事件/slot/loader/plugin-manager 等），有则复用；候选机制须读源码弄懂声明方式、生命周期、持久化/失效与并发语义后才能裁定——判定「官方没有」须以穷尽读懂为前提；确需自建须在提案/技术设计记录「官方缺什么、为何不自建进官方」。装配缝合优先走官方缝（cordis inject 服务键、官方 loader、plugin-manager 安装通道），不发明平行注入机制。正本见 `docs/conventions/reuse-official-mechanisms.md`。

### 1.3 插件可移植性

- **装配缝归属插件域**：插件包（根级 `plugins/*`，如 task-loop、knowledge）的装配缝（编排逻辑、与官方机械的缝合面）属于插件自身——插件面向一切满足 dsh 规范的应用，不只服务 dsh-forge。宿主只做 wiring（通道注册 / service provide / Face 注入）。正本见 `docs/conventions/plugin-portability.md`（目标分层、判据、现状漂移面）。
- **plugins 只依赖 lib（铁律）**：插件对仓内件的依赖只经 `lib/` 基座（`@dsh-forge/lib-*`），不碰宿主仓内其它实现、契约或基元——契约与基元归 lib，插件才可能脱离宿主仓的 packages 独立发版。**机械面全在 lint**（`lints/lint-imports.mjs`：前缀白名单只放 `lib-*`，全仓硬禁、无基线），本文不重复规则本体。本文只记 lint 管不了的两条：
  - **例外**：行尾 `// raw-import` 豁免须在执行记录说明理由，且不得用于「契约/基元改走 lib」这类本该修依赖边的事——豁免只给真正的过渡期兼容，不给绕路。
  - **新增插件姿势**：依赖只写 `@dsh-forge/lib-*` 子路径 + 官方 `@deepseek-ai/*` + peer cordis；跨插件协作走 ctx 服务键（`EXPERTS_SERVICE_KEY` 先例），不走 import 另一插件。

### 1.4 外部依赖装配面取证

- **外部依赖装配面结算门 = 真机端到端取证**：子进程/网络/外部文件系统/上游闭源机械的装配代码，fake 契约测试全绿不算交付。正本见 `docs/conventions/external-dependency-verification.md`（适用范围/取证方式/边界）。

### 1.5 依赖与上游

- **官方上游包允许直接 import，禁止 vendor**：「不 vendor」只约束不拷贝官方源码进仓；依赖官方 npm 公开包 + 版本精确 pin 是既定正道（forge bundle 依赖清单所列 `@deepseek-ai/*` 包为证）。
- **不存在「零上游 import」全局口径**：该纪律仅是个别产品自建模块的局部决策（事件总线裁决⑧、notify 通道等），不得放大为项目级约束，也不得据此用 `ctx.reflect.get(name)` 丢类型取法规避类型化 import。

### 1.6 跨插件服务在场性检测

- **检测永不缓存，每个消费点现查**：dsh 一切皆插件、可中途装卸——凡消费其它插件提供的服务（如 expert-squad 的 `experts`），在场性须在每次消费点调用期求值（惰性 reflect.get + try/catch），检测结果禁止 memoize；已发出的消息文本允许携带求值时快照（消息即事实）。正本见 `docs/conventions/plugin-service-presence-detection.md`（规则表、正反判据、快照边界）。
- **Cordis 可选具名服务取法**：优先 type-only import 官方包（保留 `ctx.<service>` 具名服务全量类型安全）+ 运行期存在性检查承担 fail-soft；`ctx.reflect.get` 仅限有其局部成因的既有先例，不作为新代码默认配方。
- 先例：`mobile-remote-approval/disc-1`（审批桥接面配方修正）。

### 1.7 产品能力与项目规则分层

- **产品能力落插件工具面与程序内，不落工作区文档**：目录解析、路径查询、行为口径等能力（如 forge_dirs / forge_resolve_path 目录查询）由代码维护并以工具暴露——查询与程序行为天然同源，文档会漂移、工具不会；工作区文档（含 AGENTS）只记项目自身规则。判别：**换一个宿主项目该能力仍成立 → 产品能力**。
- **目录事实唯一事实源 = 工具查询**：任何文档/SOP/提示词中的目录口径与工具结果不一致时，以工具为准。

### 1.8 插件真机验证方式（官方宿主安装通道）

- **e2e 与真机取证一律走经本工具起的 dsh web**（`node scripts/test-host.mjs up`，收尾 `down` / `status`）：一条命令拿到装着当前代码、数据隔离、版本可信的被测宿主，不手工拼命令，不自研 web harness 替代形态；Desktop 宿主不作 e2e 被测对象，不为取证去重启或改动 Desktop 宿主。
- **例外：`FORGE_COMBO_E2E=1` 门控的套件走自带 harness**（用户裁决 2026-12-06）：环境门由 `e2e/support/forge-combo.ts` 的 `comboGateOn` 判定，现有 `tests/forge/bundle-*` 五套件与 `forge-npm-profile-minchain`；它们不读 `E2E_OFFICIAL_WEB_URL`，接入测试宿主工具只会整组 skip。其中 bundle 套件要对自己的隔离 home 做装/卸/重启，由 `tests/forge/bundle/support.ts` 的 `launchWebHost` 自起宿主。隔离 home（`FORGE_COMBO_DSH_HOME`）与版本双校验（套件内置）要求不变。拆解取证类任务前先读目标套件的环境门与起宿主方式，按其既有环境写简报；两类套件缺环境门时都是 skip 而非失败，简报须要求回报「实际执行数」，零执行不算通过。
- **安装源 = 打包产物目录**（本工具出包目录），tgz 仅归档——tgz 的安装通道当前不可用。
- **测试宿主隔离数据目录（DSH_HOME），每个 worktree 只起一个、保持运行、各任务复用**：forge 数据、会话、工作区全部落在隔离目录，测试不读不写真实数据。
- **`.forge/tmp/test-host/` 子树豁免于「用完即清」**：实例状态、隔离 home 与出包在此保留；清理前必须先 `down`。
- **出包或取证前先检索知识库里的同象预测**（已知坑与判例已沉淀为条目）；**失败必须保留完整错误输出再归因，不按偶发重跑**。
- **被测对象 = 最新打包版本**：安装后 **manifest 版本双校验**（manifest + 服务面 bundle 特有标记）才采证据——版本不符立即停，不采任何取证。
- **官方 dsh 代际须与仓内锚核对后才采证据**（用户裁决 2026-12-06）：版本双校验只覆盖 forge 六包，官方 dsh 不在其中。PATH 上的 `dsh` 可能是任意代际的源码检出（判例 bug 7a8e2eab：PATH 上是 0.2.3-alpha.3 源码构建，仓内锚是 0.2.2-rc.5，隔代被测使 dump 形态、安装互斥等断言成片落空）。取证前先核 `dsh` 实际指向与版本（shim 目标路径 + `apps/cli/package.json` 的 version），与 `tests/forge/dsh-deps-pin.test.ts` 的锚不一致即停，对齐后再跑；对齐方式优先显式指定入口（`TEST_HOST_DSH_BIN` / `FORGE_COMBO_DSH_BIN`），不改 PATH。
- **取证顺序纪律**：先廉价校验装载版本（分钟级），再做大取证——避免全面取证后才发现被测物不对的整轮浪费。
- **侵入操作边界**：宿主带 CDP 调试端口重启、插件重装/卸载属侵入操作，重启前 `Get-Process` 回显核对目标进程清单，完成后恢复原状（无调试端口重启回去、偏好零改动、旧 generation 不删）。

### 1.9 知识条目与正本文档同步

- **`docs/` 正本文档改版时，同步更新对应知识条目**（`.knowledge/` 同名 id）：知识条目为自含全文形态，正本改版后条目不同步即静默过时——新增/修订/废止正本规则的同一提交内，同步 knowledge_write（version_of 链前进）或 supersede 收敛对应条目；无法同步时在提交说明中声明欠账与补齐时点。

### 1.10 schema 库分工与工具定义

- **官方 schema 库按用途分工，不混用、不自造**（用户裁决 2026-11-28）：
  - **插件配置**（cordis 插件 `Config`、设置界面）用 `@deepseek-ai/schemastery`：`static Config = z.object({...})`。
  - **工具的入参与输出 schema** 用 `@deepseek-ai/dsh-tools` 的 `defineTool` 及其内置 schema 写法（`ParameterSchemaSpec` / `ValueSchemaSpec`）：`defineTool({ parameters, output: { schema, render }, execute })`。
  - zod 只用于包内部数据；不用 zod 或 schemastery 构造工具 schema，不写 schemastery/zod 到 JSON Schema 的转换层。
- **顶层严格、嵌套不剥键**：`output.schema` 成功支顶层 `additionalProperties: false`；嵌套行对象一律 `additionalProperties: true`（行对象经变量传入时 `tsc` 不查多余键，宿主按 `false` 会拒）。
- **lint 落点**：工具定义与嵌套开放性的机械面全在 `lints/lint-tool-schema.mjs`（全仓硬禁，无基线）。

### 1.11 约束落地优先级

- **能程序实现的优先程序，其次 lint，最后才是 agent 约束**（用户裁决 2026-11-28）：一条规则落地时按此顺序选手段——类型推导、编译期断言、运行期校验能做到的不写 lint；lint 能机械拦截的不写进提示词/文档靠 agent 自觉；AGENTS.md 只收前两者做不到的行为约定。本节是该项目约束落地优先级的系统化正本，其余小节只保留各自的局部落点陈述。
- **改受保护文件须经 `ask_user_question` 取得用户显式批准**：只有主会话能发起该申请，worker 遇需要改 lint（或其它受保护文件）时上报主会话，由主会话申请并记批准复述入基线。
- **同类错误复发即沉淀机械拦截**（用户裁决 2026-12-09）：触发条件见 Forge 信条（project 插件注入的通用原则）；复发来源含 bug 台账复发链、评审与结算中的重复退回。本项目的落点：先找 oxlint/eslint 现成规则，确无才自写 lint 进 `{project_root}/lints/`（受保护文件，批准与自测按本节各条）；无法机械判定的落技能或文字约定，并在收口记录写明「为何不能 lint」。
- **确无成熟开源件（oxlint/eslint 生态无现成规则）时才自写 lint**；自写 lint 统一存放 `{project_root}/lints/`，经根 `pnpm lint` 链执行，负样例自证接入 `lint:selftest`。
- **`lints/` 是工作纪律的载体、`scripts/` 是辅助操作的载体**，按性质划分、不以输出为标准——做判定的脚本只要守的是纪律就属 `lints/`。
- **高价值的常见操作沉淀为 `scripts/` 下的脚本**（如打包插件、编译），不设次数阈值；`scripts/` 下没有受保护文件。
- **脚本全平台通用**：平台专有写法（专有命令字面、路径大小写归一）只允许出现在 `win32` 判分支内，其它平台走等价实现或直接跳过；不写反斜杠路径字面，路径拼接经 `node:path`。机械面全在 `lints/lint-platform.mjs`。
- **受保护文件 = 纳入哈希基线的文件**，枚举规则：`lints/` 全部 `*.mjs`；`tests/structure/` 全部 `lint-baseline*.test.ts`；仓库根的 `oxlint.config.*`、`prettier.config.*`、`.prettierrc*`、`eslint.config.*`、`.oxlintrc*`、`.prettierignore`。违规基线 `*.baseline.json` 不在其中；存量按 2026-12-13 保留裁决：存活面清零，冻结面（project overview 目录、`lib/ui` forge-remote-namespaces 冻结导出）与注释密度存量登记于各自 `lints/lint-*.baseline.json` 保留到工作台 M5。
- **哈希基线的保证边界（如实）**：基线只机械保证「lint 变更未同步基线即红」；agent 改完 lint 顺手重算基线并编造批准复述仍可绕过。真实批准靠基线条目里的批准复述与「agent 不得直接合 main」的人工评审，不夸大基线的保证能力。

### 1.12 显式类型化

- **类型必须显式，不写逃逸类型**（用户裁决 2026-12-09）：不允许使用 `any`、`unknown` 等逃逸类型，以及同类的逃逸写法——`as any`、`as unknown as X`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`、以 `Function` / `object` / `Record<string, any>` 代替具体类型。源码与测试代码同一口径。
- **原则上不设例外**：不预设「边界解析」「官方包缺类型」「测试替身构造」等豁免类别。执行中遇到确实拿不准能否替换的写法，不得自行判定放行，由主会话逐条向用户询问后处置。唯一明示允许的写法：测试文件中用于类型反向断言的 `@ts-expect-error`（断言「此处应当编译报错」），须在该行写明理由；源码文件中仍然禁用。
- **在册的明示例外**（逐条经用户裁决，带退出条件；退出后本条随之删除）：
  - `lib/ui/src/forge-remote-namespaces.ts` 的远端命名空间方法返回值类型（用户裁决 2026-12-11）：它描述的是外部远端返回任意数据的函数，返回形状取决于被调用的方法，该层无从得知。退出条件（2026-12-14 已收窄）：knowledge / project / task-loop 的 UI 调用均已改指带类型远端面与泛型 `rpc-core`（`createForgeRpcCore<Face>` 调用方供型），仅剩冻结待删的 `plugins/project/ui/dock-tabs/{rpc-channels,typert-transport}.ts` 消费 `ForgeRemoteNamespaceFace`/`ForgeRemoteFace`/`namespaceFaceOf` 冻结面兼容导出——随 `forge-overview-tab-retirement` 整删该目录时同步删除这三个兼容导出、归零 `lib/ui` 逃逸基线并删除本条目。
- **官方服务一律按官方类型消费**（用户裁决 2026-12-09）：不在包内手写「结构同型镜像」再经反射取值。cordis 的 `inject` 没有可选语义，按服务性质取法：必需服务走静态 `inject` + `ctx.<service>`；可降级服务不声明静态 `inject`（强注入缺席时整个插件挂起），type-only import 官方包取得 `Context` 上的服务类型；取法优先 `ctx.inject([key], scoped => …)` 子 fiber 内按具名服务直读（用户裁决 2026-12-16：优先 ctx 具名服务、优先 inject——同批启动时提供方 fiber 尚未 active，`ctx.get(key)` 严格模式取不到，子 fiber 会在服务 active 时被重新评估），`ctx.get(key)` 现查次之；两者都在消费点做在场检查。判定「官方无类型」前必须到官方源码（`Z:\project\github\deepseek-harness`，代际须与仓内 pin 一致）核对各服务包的导出类型与 `Context` 登记，只看单个包的 `.d.ts` 不算核销。
- **外部无类型数据的入口用 schema 校验收窄**（用户裁决 2026-12-09）：接住外部数据的位置（`JSON.parse` 结果、事件载荷、进程外消息等）不写 `unknown`，用 schema 库（按 §1.10 选库）编写 schema，运行期校验通过后由校验结果推出类型；校验不过按该入口的失败路径处理。
- **本节纪律的机械面全在 `lints/`**：类型逃逸的机械面全在 `lints/lint-type-escape.mjs`；注释密度与超长函数的机械面全在 `lints/lint-comment-density.mjs` / `lints/lint-long-function.mjs`（均入根 `pnpm lint`；存量按 2026-12-13 保留裁决：存活面清零，冻结面（project overview 目录、`lib/ui` forge-remote-namespaces 冻结导出）与注释密度存量经各自 `lints/lint-*.baseline.json` 保留到工作台 M5）。

## 2. 工程环境（Windows）

- **任务执行/质量门一律 run-once 命令，禁用 `--watch` 形态**（vite build --watch / tsc -b --watch 等）——worker 结束后 watch 子进程成孤儿持续吃 commit，已实证耗尽全局内存（判例 2026-10-16：两个孤儿 watch 共 3.5GB 触发连环原生崩溃误诊）。
- **任何原生内存崩溃先查 commit charge 再定位进程**：症状族（exit 3221226505 / heap OOM / PowerShell 0x800705AF）在 commit ≥ 95% limit 时是环境级耗尽，崩在哪个进程纯看运气——对具体进程做配方排查即误诊。诊断命令与清理流程正本见 `docs/conventions/windows-commit-exhaustion.md`。根治已落地：worker 任意终态经进程树 Job Object 整树回收（`plugins/task-loop/host/spawn/job-tree.ts`）；pagefile 扩容记录暂缓（用户裁决：记录不实施）。
- **对目录做可继承 ACE 授权（icacls /grant (OI)(CI)）必须预铸时序 + 幂等短路 + 超时上界**：可继承 ACE 写入触发 NTFS 全子树物化传播——满树分钟级独占 1 核，空目录毫秒级；先建空目录授权再填充内容则文件出生即继承、零回溯成本。判例 bug f9a23367（曾阻塞会话发送链路）。正本见 `docs/conventions/ntfs-acl-grant-timing.md`。
- **CDP 调试脚本统一放 `cdp/` 目录**（真机取证/驱动 renderer 的 eval、截图、探测脚本等），不散落 `.forge/tmp` 等临时位置；过程产物（截图、解压转储）不进 git（§5.2）。
- **子进程不得包 cmd 壳，shell 包装必须隐藏窗口**（用户裁决 2026-11-28）：仓库代码与 agent 下发的命令一律不包 `cmd /c`，确需 shell 包装的调用必须带 `windowsHide: true`——机械面全在 `lints/lint-shell-spawn.mjs`（入根 `pnpm lint`，全仓硬禁、无基线，测试与 e2e 目录不在规则范围）；无等价非壳形态时行尾注 `// shell-spawn-exempt: <理由>` 豁免。agent 侧：命令用 PowerShell 原生形态，不以 `cmd /c` 包装。
- **agent 与 worker 下发的命令一律直接调 node 入口，不经 `pnpm` / `npx`**（用户裁决 2026-11-29）：Windows 上 pnpm 每执行一个脚本起两层 cmd（启动器 + 脚本壳），无控制台的父进程下每层弹一个可见窗口——实测经 pnpm 跑两步弹 4 个窗口，直接调 node 为 0。质量门入口见 §4 表；其它命令同理，取包内入口直调（如 `node node_modules/typescript/bin/tsc`、`node node_modules/vitest/vitest.mjs`、各包 `scripts/*.mjs`）。安装依赖（`pnpm install`）不在此限。

## 3. UI 与设计

### 3.1 官方对齐

- **完全对齐官方 dsh 逻辑，尽量复用官方组件**：插件 UI 层组合官方组件需要写的**胶水代码**（装配、透传、状态缝合）是允许且预期的交付物；但**不自行编写组件**——官方已有同语义组件/机械（Modal、Switch、dialog 形态、配对/认证流程等）一律复用官方件，产品层只做组合与注入。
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

| 门      | 命令                                                               | 说明                                                                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| compile | `node node_modules/typescript/bin/tsc -b`                          | 全量类型编译；完整产物构建用 `pnpm build`                                                                                                                                                                                                                      |
| fmt     | `node node_modules/prettier/bin/prettier.cjs --write <路径>`       | prettier 承担格式化                                                                                                                                                                                                                                            |
| lint    | `node lints/lint-all.mjs`                                          | 全量门 = git-head（HEAD 归属）+ ox + prettier 检查 + imports + optional-service-access + shell-spawn + weak-assertions + tool-schema + expert-archives + package-json + comment-density + type-escape + long-function + selftest + platform 检查 + baseline 检查 + types + test-types；快速单项用 `node lints/lint-<名>.mjs` |
| test    | `node node_modules/vitest/vitest.mjs run <受影响的测试文件或目录>` | **针对性执行受影响功能的测试**；e2e 用 `pnpm test:e2e:bundle`                                                                                                                                                                                                  |
| e2e (harness) | `node node_modules/@playwright/test/cli.js test -c e2e/playwright.workbench-harness.config.ts` | workbench-harness 独立壳真浏览器套件（fixture 快门，不挂 `FORGE_COMBO_E2E=1` 环境门，直接调 node 入口不经 pnpm/npx）；bundle 五套件仍走 `pnpm test:e2e:bundle` |

- **质量门命令直接调 node 入口，不经 `pnpm`/`npx`（agent 与 worker 均适用，见 §2）**：Windows 上 pnpm 执行每个脚本都起一层 `cmd.exe`，`.cmd` 垫片再起一层——无控制台的父进程下每层弹一个窗口，且整条 `lint` 链曾展开为十余个进程。`lints/lint-all.mjs` 在单进程内串行拉起全部步骤（子进程带 `windowsHide`，macOS/Linux 上忽略）。`package.json` 的同名脚本保留供人手工调用。
- **代码不写死平台专有命令**（含 lint、脚本、测试用例）：规则正文机械面全在 `lints/lint-platform.mjs`——平台专有命令字面须位于 `win32` 判分支内，不写反斜杠路径字面；豁免一律逐处行尾注释放行，`lint-shell-spawn` 自测夹具内的 `cmd.exe` 字面量是规则靶数据，不在此限。
- **测试边界纪律**：
  - 测试替身（stub/mock/回放）只落测试进程与测试目录，正式代码路径不触达任何替身。
  - 临时桩须在提交说明中声明，并配套退出任务；正式装配不得以测试开关选择替身，默认关闭 ≠ 边界正确。
  - 不能为通过测试而随意更改正式代码——测试失败先归因（实现缺陷→修复实现 / 断言过时→经主会话裁决后再改 / 环境问题→上抛），不为红转绿擅动实现。
- **测试基线（主会话职责）**：
  - **例外条款**：容器循环开跑后，发起会话先跑一次全量单元/集成测试作为基线（命令按项目自决，不含 e2e——e2e 红灯基线机械另行在位）；其余场合仍只跑受影响的测试（全局 `vitest run` 仅作参考口径，跨包重构或收口验收时才全局跑）。
  - 红灯清单与时点（commit/时间）记入测试基线文档（容器文档目录下的 test-baseline.md），修复任务结算后刷新基线。
  - 基线缺席或时点早于近期 HEAD 前进时，worker 遇失败默认按新回归上报（宁误报不漏报）。
- **专家并行上限**：主会话同时派发的子代理（专家/子会话）**最多 3 位**，超出分批串行派发，避免触发 LLM 限流。
- **任务循环收口必须归拢验收证据呈给用户审阅**（用户裁决 2026-12-16）：收口第③段呈报不得只列测试数字与评审结论——逐 Goal 把可审阅的证据原件摆出来：测试/评审结论给落盘路径或关键输出；**涉及 UI 的交付必须有截图**（独立壳或真机，经 `present` 呈现并注明取证方式与被测版本），没有截图就如实写「无截图」，不以「测试全绿」代替。Desktop 真壳才能取证的项单列为欠账清单，写明需要用户做什么。
- **测试策略正本**：测试分层、执行树布局、旅程/脚本目录约定与环境约束见 `docs/conventions/testing/core.md`——应用向 forge 测试链（test-gen-journeys → test-gen-contracts → test-gen-scripts → test-run）声明的策略与约束；技能在仓内探测该目录，在场即装载遵循。

## 5. Git 与提交

### 5.1 分支合并纪律

- **禁止 agent 直接合并到 main**：任何分支合入 main 必须先经人类审核——agent 列出合并范围（commit 清单 + diffstat + 回归证据），人类明示批准后才可执行 `git merge`；不得以「上一次获批」为由沿用授权。

### 5.2 提交纪律

- 提交按逻辑单元分批，指名路径 add，禁 `add -A/.` 一把梭；不夹带无关改动与过程产物。
- **工作区 HEAD 恒挂在分支上，不得检出提交**（判例 bug 36c1827e：worktree 被 `git checkout <提交>` 后遗留游离 HEAD，其后 10 个提交不属于任何分支）。对比历史用 `git show <提交>:<路径>` 或 `git diff <提交> -- <路径>`；需要另一份检出用 `git worktree add <路径> -b <新分支>`，用完 `git worktree remove`。机械面全在 `lints/lint-git-head.mjs`（入根 `pnpm lint` 首位；当前工作区游离、同仓任一 worktree 游离即红）。
- **插件版本按批次 bump**（`plugins/*/package.json`，semver 位；用户裁决 2026-12-18）：修 bug → patch 位 +1（0.1.**x**）；功能升级/新增 → minor 位 +1（0.**x**.0）。一个批次（一个 spec / 里程碑）视为一次交付，只 bump 一次：**任务循环内各卡的提交不动版本号**，版本在收口的发版卡统一 bump——成员包有功能变化则整批升一个 minor，只有修复则升 patch。守卫在 `scripts/bump-version.mjs`：dsh agent shell 下拒绝 bump，除非发版卡经主会话授权（`FORGE_RELEASE_BUMP=1` 且 `--release "<理由>"`）；人在普通终端手工 bump 不受影响。判例：forge-workbench-panorama 逐卡 bump 致 forge 33 小时内 0.44.3→0.58.19、`forge-v` 标签链断档，已回退为 `forge-v0.45.0`（更正提交 `bd2f24d6`）。
- **全家桶 `@dsh-forge/forge` 版本递增即打版本 tag**（用户裁决 2026-11-30）：版本提交落地后，在该提交上打注解标签 `forge-v<版本号>`（如 `forge-v0.14.0`），说明写本版承载的交付；tag 与版本提交同一批完成，不等合并后才补。仓内多包并存，标签带 `forge-` 前缀以免与成员包版本混淆；成员包不打 tag。先例：`forge-v0.14.0`。
- **全家桶 `@dsh-forge/forge` 的升版位随成员包的最大变化位**（用户裁决 2026-12-02）：`plugins/forge/package.json` dependencies 所列成员（spec、task-loop、project、knowledge、expert-squad）与基座 `lib/api` 自上一个 `forge-v*` 标签以来有版本变化时，forge 取其中最高的 semver 变化位——成员只有 patch 变化则 forge 升 patch，任一成员升了 minor 则 forge 升 minor，出现 breaking 才升 major；无成员变化不升版。对照口径：`git show forge-v<上一版>:plugins/<包>/package.json` 与当前比较。版本提交同样走 node JSON 往返并打 `forge-v` 标签。先例：`forge-v0.16.0`（spec、task-loop、project 升 minor，lib-api 0.5.2 → 0.6.0）。
- **package.json 变更唯一正道 = node JSON 往返**（`node scripts/bump-version.mjs <目录> <新版本>`，写后自检；`pnpm build`/`pnpm dev` 前置 `lints/lint-package-json.mjs` 全仓机检）：**禁任何非 UTF-8 文本替换重写**（PowerShell Set-Content 等）——多字节截断损坏已六度复发（判例家族 eaea8cea）；bump 后跑 pin-19（`npx vitest run tests/contract/pin-19-package-json-encoding.test.ts`）。
- **不要提交过程文件**：走查截图、临时取证图、探针脚本输出等过程产物一律不进 git 提交。
- **取证用的临时出包不改版本号，版本号只随交付改动递增**：临时出包（`.forge/tmp/test-host/out/`）以内容哈希标识代码形态，不动 `release/` 归档版本。
  - `.forge/docs/**/*.png` 已被 `.gitignore` 默认忽略——**禁止 force-add**（d32/d35 的 force-add 归档是旧先例，已被本裁决取代）。
  - 过程文件归档到 `.forge/docs/proposals/<slug>/walkthrough/` 等工作区目录即可（留在盘上、留在 git 外），在提交说明里用相对路径引用。
  - 提交只含代码、测试与文档（`.md` 台账/走查记录属文档，可提交）。

## 7. 可观测性

- **各功能必须确保可观测性**：关键流程（成功里程碑与失败路径）必须经现有事件式日志系统输出诊断日志——host 侧统一走 `emitDiag(ctx, payload)`（`lib/diag/src/diag.ts`，官方 cordis `diag/log` 事件域，info/warn/error 三级），新增错误源 = 新增 emit 点、订阅侧零改动；不得以「异常被 fail-soft 吞掉」为由静默失败。
- **禁直落 console（插件/包侧正本）**：宿主侧包禁止新增直落 `console.warn`/`console.error` 的诊断站点——一律经装配期注入的诊断发射面 + `DIAG_EVENT` 类型化 emit（client 束早窗豁免）。规则表、process 进程位、兜底按级分流、正反判据与交付审计要求正本见 `docs/conventions/diagnostic-emit-discipline.md`。
- 埋点规范：payload 就地携带可得字段（`event` 类别、`message`、`projectId`/`sessionId`/`cwd`/`traceId`），`event` 命名用功能域前缀（如 `worktree-create`、`session-bind`）；提案/设计文档中随流程写明埋点面。
