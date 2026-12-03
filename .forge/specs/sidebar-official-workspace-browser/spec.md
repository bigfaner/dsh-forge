# Spec：左栏项目列表官方 WorkspaceBrowser 直渲（呈现层换装）

> Roadmap：`project-management-officialization` · Milestone：M1（6a6e1424-c2f8-4f90-aaa6-00c8df86c002）
> 共识来源：grilling 访谈（2026-11-23）——Q1-Q18 全分支裁决，零沉默假设。
> 评审基线：design-reviewer 评审（2026-11-28）P1-P11 已全量吸收；一轮交叉评审（2026-12-02）有效意见已吸收——注册时序改「官方先建、forge 后挂」；二轮交叉评审（2026-12-03）有效意见已吸收——就绪门只留门不补跑（在场保证来自 inject 声明）、reconcileProjectRef 三调用点拆径、relink 标题对齐 forge 名、迁出清单补齐壳运行时依赖、AC 原子化与逐条回归映射。实现参考：探针 `probes/workspace-registry-readiness`、`probes/sidebar-official-ui-feasibility`。
> 参考取长（2026-12-02）：`clutch-dsh-worktree` 包——仅吸收滚动/几何对齐判据与「行为契约单列」两点；其自绘图树顶替槽的呈现层做法与本 spec「官方直渲」方向相反，不借鉴。
> 可行性核销（2026-12-02）：承重假设经官方包源码（0.2.2-rc.5）逐条核实，无推翻项；三项范围裁决见 §5 末「推迟到 M2 清单」。

## 1. 用户旅程

**根本需求界定**：简化 dsh-forge 项目管理面，尽量复用官方 dsh 的 UI 与机制。左栏项目列表现状 = 自绘 ForgeSidebarSlot 以 -100 影子顶替官方 WorkspaceBrowser，自维护项目树/交互语言；目标形态 = 卸影子归还官方直渲（树视图/拖拽/归档/置顶/快捷键全白拿），forge 侧只补三块官方面没有的：添加项目入口转接（保留 forge 项目机制）、文案改写（语言包正门）、官方删除/重命名的事件侧跟随。

**意图推断**：refactor（呈现层换装，数据层零改动）——推理：用户明确「简化现有设计，尽量利用官方的 UI 和机制」「需要保留项目机制」，且裁决数据层退役类问题为「后续批次」（Q9 Roadmap 档），故本轮范围收敛到呈现层 + 善后跟随。

**关键裁决链**：
- Q3+Q8+Q12-Q16：直用官方列表；文案改写经穷举（locale 覆盖 duplicate-throw / 子插槽零触及标题 / vendor 纪律封死）定谳唯一合法路径 = 语言包正门 + 用户手切；覆盖表 = workspace NS 全部 16 键 + common NS 1 键（行语境=Worktree，面板/入口语境=项目，树视图=按目录树）。
- Q4+Q11：hero 选择器与 hero CTA 不动；侧栏添加入口以 -100 影子占官方 `sidebar.workspaces.directoryFlow` 缝转接 AddProjectFlow。
- Q17+Q18：官方删除（domain/changed 事件订阅善后 + 对账反转）与重命名（双向同步）被跟随；删除处置经可行性核销修订（2026-12-02）——**本轮官方删除一律删 projects 行**，「目录在世=降级可恢复」推迟 M2（projects 表无降级态列，需 schema 迁移）。
- 数据层（projects 表 schema/五通道契约/归属判据/hero picker）零改动（用户裁决「保留项目机制」+「暂时不动」）。

## 2. 方案

```mermaid
flowchart LR
  subgraph official ["官方机械（零改动白拿）"]
    SB["dsh-client-ui-sidebar 声明 sidebar.workspaces"] --> WB["官方 WorkspaceBrowser 直渲<br/>树视图/拖拽/归档/置顶/快捷键"]
    WB --> REG["workspaceRegistry<br/>worktree 三径已注册·层级天然呈现"]
  end
  subgraph product ["产品插件（本轮改动面）"]
    RETIRE["退役 ForgeSidebarSlot 影子<br/>-100 登记删除"] --> WB
    FLOW["-100 影子占 directoryFlow 缝<br/>headless + Modal 承载转接"] --> WB
    LANG["语言包正门覆盖<br/>16+1 键·fallback zh"] -.回落.-> WB
  end
  FLOW --> APF["AddProjectFlow 五字段采集<br/>校验通过零写库"] -->|onPicked 回呼| WB
  WB --> REG
  REG -.官方 useWorkspaces 快照.-> ATTACH["官方先建 forge 后挂<br/>projects.register 归并键 = 官方 canonical"] --> PJT[("projects 表")]
  REG -.domain/changed 事件.-> FOLLOW["插件 host 半场事件侧跟随<br/>删 projects 行·改名双向同步"] --> PJT
```

- **卸影子**：删除 `sidebar.workspaces` 的产品 -100 影子登记（ForgeSidebarSlot 及自绘项目块退役），官方 WorkspaceBrowser 直渲；官方子槽生态（directoryFlow 挂点/行操作/菜单）随官方占用者复活。
- **零残留**：退役不是只删登记行——产品侧对 `sidebar.workspaces` 零登记、零样式注入、零子槽注册（自绘 `.dswf-sidebar-*` 样式随组件清出；壳侧 `pin-15` 的 `div:has(> [data-slot='sidebar.workspaces'])` 布局补偿对官方 `.regionArea` 冗余，按 §3 重核判据删或留）。
- **滚动/几何对齐**：官方直渲后左栏滚动容器、滚动条 gutter、行高与缩进全部由官方 WorkspaceBrowser 自带，产品侧不追加任何覆盖样式；对齐判据 = 与无插件的官方宿主实机逐位对照零偏差（长列表滚动到底、rail 折叠态、树视图缩进）。
- **添加入口转接**：产品以 **-100 影子占用** `sidebar.workspaces.directoryFlow`（复用 SIDEBAR_SHADOW_PRIORITY 既有约定）——官方 picker（native 或 browse，宿主二选一装载，均无 priority 即 0）条目留注册表落选、影子共存零抛错；「+」/Cmd+O/菜单 Add 项由缝账本非空驱动激活（`ctx.slots.entries(hole).length > 0`，产品行计入）。占缝组件形态 = **headless**（消费 owner props `{open, busy, onPicked, onCancel, onError}`）+ Modal/overlay 承载 AddProjectFlow（官方 browse picker 即 Modal 先例，向导 UI 不侵入官方 sidebar 布局）；open 时转接 AddProjectFlow；**注册时序 = 官方先建、forge 后挂**（裁决 2026-12-02）：表单只做五字段校验、零写库，校验通过即回呼 `onPicked(path)` → 官方 `createWorkspace → workspaceRegistry.create`（幂等：同一 canonical 路径返回既有实体不改标题，`dsh-workspace lib/index.js:647-648`）→ 缝组件以**状态判据**确认官方落地：经官方客户端 `ctx.workspaces.list` observable（`subscribe` 等待不轮询；可达性 = 产品 client 插件 inject 已含 `'workspaces'`，`plugins/project/ui/index.ts:245`，缝组件经闭包消费——slot register 选项里的 `inject` 是业务 props 工厂不是 cordis 服务名）等到 `phase==='ready'` 且 items 含该 canonical path 的 workspace 实体（幂等命中——路径已注册时 onPicked 前实体即在场，同样满足）后才 `projects.register`（通道 = 既有 `createForgeRpcClient().projects.register`，`plugins/project/ui/add-project/flow-actions.ts:37`；host 半场 `domain/changed` 只作善后链事件源，不用于注册确认）（`attachExistingRow` 按 ws_path 归并，**归并键 = 官方 canonical**，即 `fs.realpath` 解析后的路径）。组件按 `open` 上升沿触发一次（armed ref，open 下降沿复位——与官方 `flow.ts:46-63` 同形）。官方失败（非目录 throw、canonical 写入回滚）时 forge 零写入，由官方自弹错误对话框；残余「官方已建、forge 挂接未成」= 官方列表多一个普通工作区，重新添加同路径即自愈。**owner props 语义**：`onError` 只用于选取交互失败（官方 catch 后自弹对话框，不再接采纳失败以免双弹）；`busy=true` 期间禁提交。**注册失败静默风险**：`keyed-section.ts:53-65` 吞注册异常只 console.error——priority 写错（撞 0）不炸装配只落选，验收须显式断言 -100 + 实机「+」可点。
- **文案改写**：`addLanguage` 注册 `zh-CN`（**id 固定 `zh-CN`、fallback=`zh`**，裁决 2026-12-03；显式 label——设置页语言菜单呈现名），按覆盖表改写 workspace NS 16 键 + common NS 1 键。**自动生效、零手切**：官方 `detectBrowserLocale` 对浏览器语言标签先精确匹配区域码、再匹配主语言（`dsh-client-locale lib/client.js:1481-1488`），内建只有 `zh`/`en`，`zh-CN` 坑位空缺——中文系统浏览器报 `zh-CN` 即精确命中本语言包；`addLanguage` 注册时重检浏览器语言表（`:1289-1290`），插件晚装配同样生效；移除激活中语言只回落 fallback、不清存储偏好（`:1290-1291`）。**零 setLocale 代写**；残余：用户曾显式在设置页选过「中文」（偏好存 `zh`）时不命中精确匹配，需手切一次。浏览器报 `zh-TW` / `zh-HK` 时精确不中、主语言子串匹配按 catalog 注册序命中内建 `zh`（官方文案，不误吞覆盖包）。同 id 二次 `addLanguage` throw——`zh-CN` 全仓仅 project 插件注册一处。
- **善后跟随**：`@dsh-forge/project` 插件 host 半场（child 进程，与官方插件同 cordis 事件总线）订阅 `domain/changed`（照抄 `host-side.ts:178-186` 的 `ctx.on` 先例）——过滤 `domain === 'workspace'` **且 `table !== ''`**（官方删除一次发 3 条：2 条全局 put + 1 条 deleted）；官方删除 → 删 projects 行。**对账反转的就绪门**（裁决 2026-12-03：只留门、不补跑）：reconcileAtStartup 的 `deps.registry` 改为 `WorkspaceRegistryPort | undefined`（现 `packages/core/src/index.ts:153` 装配期快照为必填）；注册径 5 处消费（`:172`、`:411-430`、`:575`、`:631` 的 `isRefHealthy` 等）经单一 `requireRegistry(deps)` 非空收窄，只有对账径原生消费可空值，`undefined` 即未就绪——对账不执行、不删行、emitDiag warn 留痕整行、返回空报告。在场保证来自 cordis inject 声明而非运行期补跑：core 插件 `inject = ['workspaceRegistry','workspaceController']`（`core/src/index.ts:223`）、project 插件 `inject = ['workspaceRegistry','tools']`（`host/index.ts:516`）——registry 缺席时两插件整体不 apply，体内的门与订阅只可能在 registry ACTIVE 之后运行；registry 回归时 cordis 重载插件（本仓实装 cordis 4.1.0：`fiber.ts:617-646` `_refresh`/`_setEpoch`、`:681-704` `_reload`），无需自造补跑（`ctx.inject([...], cb)` 是「每次重激活都重跑 apply」语义，`registry.ts:300-302`，不采用）。缺席那次对账由**下一次应用启动**收敛（启动对账 `apps/host/src/main.ts:118` 仅进程启动触发一次；cordis 重载只重跑 apply 不补跑对账）。用户可见影响：registry 缺席会话内被官方删除的工作区，其 projects 行在下一次启动前仍显示于 hero picker 等消费面。运行期重载场景另有既有缺陷——child 桥 boot 期服务快照绑定死实例（bug 7c8fa6f7，`apps/host/src/boot/child.ts:1141,1305`），不在本 spec 范围。门后保证（官方源码核销，`Z:\project\github\deepseek-harness`，探针 `probes/workspace-registry-readiness`）：`WorkspaceRegistry extends Service`（packages/workspace/workspace/src/index.ts:187-245）的 `[Service.init]` 内依次 `storageDomain.open → recoverPendingMutation → bootstrap → rebuildEntities`；cordis `Fiber._reload` await 该 init 后才把 fiber 置 ACTIVE（源码仓 vendor/cordis/src/fiber.ts:703-731, 602-606；本仓实装 4.1.0 对应 `:681-704`），`Reflect._getImpl` strict 模式只返回 ACTIVE 提供者的服务（源码仓 reflect.ts:273-279；实装 `:251-255`）——故 registry 在场 ⇔ 官方域已打开、pending 回滚已恢复、实体缓存已重建。`plugins/project/host/assembly/projects-port.ts:107-109` 现有静默空转同批补 emitDiag。删除原因不再区分，但**删行前 emitDiag 留痕整行**（残余：官方存储损坏时仍删行，留痕可追）。**对账与注册拆径**：`reconcileProjectRef` 现有三个调用点——`:576`（mergeSameAnchorProject 归并径）、`:632`（attachExistingRow 注册自愈径）、`:903`（对账径）；拆为两条路径：对账径删行，`:576`/`:632` 注册径归并不删行。对账 `relinked` 分支（判定 `:942-944`、UPDATE `:952`）把行指向已存在的官方实体后，在 UPDATE 之后**标题对齐到 forge 项目名**（与注册径 `:580`/`:638` 同位）（调官方 setTitle——裁决 2026-12-03，与注册径 alignWorkspaceTitle 同语义），否则下一条快照 diff 会把 forge 名冲成官方名。重命名双向同步（事件侧自持 last-known registry.title 快照 diff；**快照基线 = 订阅建立时 `registry.list()` 全量**，否则 host 重启后快照为空、首条 put 必误写；回声抑制双门 = title ≠ 快照 **且** ≠ projects.name 才回写；回写 name **直写 SQL**，不走 updateProject——否则触发 `alignWorkspaceTitle` 回环；回写后同步快照。forge 侧 title 写者共三处均经门 2（= projects.name）拦截回声：core `alignWorkspaceTitle`（`project-service.ts:679-694`，触发 `:447/:580/:638/:845`）、插件 standalone `alignTitle`（`plugins/project/host/projects/register.ts:199-212`）、对账 relink 对齐。
- **术语**：影子 = single 槽 lowest-renders 顶替占用（同 priority 第二注册 throw、不同 priority 影子共存，priority 升序最低者渲染）；directoryFlow 缝 = 官方留出的目录选取子槽（槽空 = 添加入口整体不存在）。

## 3. 改动范围（file 粒度 + 复用核销）

**预期改动**：
- `plugins/project/ui/sidebar-face.ts` + `sidebar-face.test.ts`——整文件退役；`plugins/project/ui/index.ts:188`（import）与 `:370-378`（registerSidebarFace 登记 try 块）同步摘除（壳侧 apps/web/src/client-plugin/plugin.ts:399-400 仅注记）
- `plugins/project/ui/sidebar/` **整目录退役**（退役后目录不存在 + `./client-ui/sidebar` 出口不在 exports）——退役：ForgeSidebarSlot/ForgeWorkspacePanel/SidebarProjectsZone/SidebarRail/phaseBody/sidebar-actions 及各自单测（含 `sidebar-actions.test.ts`）、`sidebar-model.ts` 的 buildSidebarTree 及投影；**须迁出 5 件 + 改出口 1 件**（裁决 2026-12-03：并入本 spec），迁出落点固定为 `plugins/project/ui/workspaces-snapshot/`（types.ts / use-forge-projects.ts / index.ts），出口名 `./client-ui/workspaces-snapshot`：
  - `LedgerWorkspacesSnapshot` / `SnapshotSource` 类型 → `workspaces-snapshot/types.ts`（消费：hero-picker-face / hero-workspace-picker / self-anchor / 壳 anchored-projects、ShellHost）
  - `use-forge-projects.ts`（useForgeProjects / fetchProjectsPhase / ProjectsPhase）→ `workspaces-snapshot/use-forge-projects.ts`（消费：hero picker、壳 ShellHost）
  - `useWorkspaceProjectMap` / `resolveWorkspaceProjectMap`（anchored-projects.tsx）**保留**——插件内消费 ForgeSidebarSlot.tsx:21,108 随面板退役，但壳 `apps/web/src/workbench/anchored-projects.tsx:115-145` 与 `ShellHost.tsx:42,182,384` 经 `./client-ui/sidebar` 出口消费，是迁出口的真实理由
  - `createTypertRpcClient` / `type RpcClientFactory`（`sidebar/index.ts:26` 再导出自 `../rpc.js`）→ 迁入 `workspaces-snapshot/index.ts` 出口——壳 `apps/web/src/workbench/anchored-projects.tsx:13-15,139` **运行时消费**（`makeClient: WorktreeResolveClientFactory = createTypertRpcClient`），出口一删壳即断
  - `sidebar.css:626-642` `.dswf-sidebar-brand-mark` / `-brand-name` → 迁壳侧 `apps/web/src/views/sidebar/`（`ForgeBrand.tsx:27,61` 在役）；其余 `.dswf-sidebar-*` 随面板退役
  - 深路径 import 改址（同批）：`ui/dock-tabs/self-anchor.ts:12`、`hero-picker-face.ts:34` 及其 `.test.ts`、`worktree-picker/hero-workspace-picker.tsx:24,26`、`ui/anchored-projects.tsx:16-17`（它 import 待退役目录，且与 `sidebar/index.ts:21-25` 构成反向再导出环）、`apps/web/src/workbench/anchored-projects.test.tsx:17`、`default-client-pin.test.ts:97`（逐字 pin `sidebar/use-forge-projects.ts` 路径）改指 `workspaces-snapshot/`
  - `state/*`、`open-workspace-face` **保留不动**——只被 worktree-picker 消费，与会话创建绑定无关（WYSIWYG 红线零触及）；`anchored-projects.tsx` 本体保留，仅改 import 地址
- `keyed-section.ts`（registerKeyedSection，**仓内封装——官方无此 API，本质是 single 槽 priority 遮蔽**）**保留**——hero-picker / hero-panel / official-seams / overview-dock / settings-section / detail-section / knowledge / task-loop 仍在用
- 测试联动：`tests/structure/d30-native-title-retirement.test.ts:123,165`（扫 sidebar 目录文件）与 `d42-session-row-actions.test.ts:28`（读 sidebar.css）同批改/删；`tests/structure/web-shell.test.ts:587`、壳 `plugin.test.ts:446` 的「壳零登记」负断言退役后空真，改/删；`no-bare-truthy-assertions.test.ts:84` 基线摘 sidebar-face.test.ts 条目；`dock-tabs/overview/task-tab/default-client-pin.test.ts:114` 路径 pin 改锚。
- 契约 pin 联动（退役后必红，同批改锚）：`tests/contract/pin-03-sidebar-slots.test.ts:18`（import `SIDEBAR_WORKSPACES_SLOT` 产品常量）、`:119`（常量值断言）随常量退役删除，`:55-60` 洞声明断言改为官方 `dsh-client-ui-sidebar` 契约锚；`pin-15-wco-shell-compensation.test.ts:186`（`div:has(> [data-slot='sidebar.workspaces'])` display:flex）——该规则是官方直渲布局补偿、与产品影子无关；重核判据 = 删除该规则后与无插件官方宿主在折叠/展开两态逐位对照（Windows 标题栏态与非标题栏态各一），零偏差即删规则与 pin 条目，有偏差才保留并归档偏差截图
- `FORGE_HEALTH_SLOT_KEYS`（apps/web/src/client-plugin/plugin.ts:624）**保留** `sidebar.workspaces` 键——官方直渲后仍占洞；仅改 :904-905 注记与看门基线
- e2e（裁决 2026-12-02：只改左栏 3 个，其余跳过 + 另立 spec）：重建 `e2e/specs/web-shell.spec.ts:69`、`sidebar-loop-tri-state-1-6`、`p1mvp/sidebar-view-align` 为官方锚
- 影子锚依赖 spec（盘点 23 个文件，退役后必红）：共享开关 `e2e/support/anchors.ts` 的 `SIDEBAR_SHADOW_RETIRED`（现值 false 照常跑）+ 各文件 `test.skip(SIDEBAR_SHADOW_RETIRED, SIDEBAR_SHADOW_SKIP_NOTE)`；**退役提交同一批翻为 true**，合入时 e2e 零红灯。迁移由 spec `e2e-sidebar-anchor-migration` 承载（改走官方建会话入口、逐文件撤 skip、删开关）
- 新增：directoryFlow 缝占用组件（headless + Modal 承载，plugins/project/ui 内定名；按 `open` 上升沿触发一次、`return null`，与官方 native occupant 同形态；失败不另弹提示）+ AddProjectFlow 转接适配
- 新增：语言包注册模块（addLanguage `zh-CN` + 覆盖表 dict，fallback=zh；插件 inject 声明 `'locale'`）
- 新增：`@dsh-forge/project` 插件 host 半场 workspace `domain/changed` 事件订阅（删行 + 改名回写：集成态经 ctx 服务键委托 core——lib-api 新增「按 workspaceId 解析项目」与 `deleteProject` 两动词、改名走 `updateProject`；单装态走插件自有 repo。**共库≠同表**：core 写 `projects` 表，插件 repo 读 `project_projects`/`project_workspaces`，直写插件表在集成态落空——裁决 2026-12-03；插件不 import packages/core，AGENTS §1.3；事件侧与对账侧终态单源）
- `packages/core/src/forge/project-service.ts`——reconcileAtStartup 对账策略反转：**先过就绪门**（`deps.registry` 改 `WorkspaceRegistryPort | undefined`，`undefined` = 未就绪，不执行不删行、emitDiag 留痕；在场保证来自 inject 声明，不自造补跑；注册径 5 处经 `requireRegistry(deps)` 收窄）；`:938-949` 重建分支改为删 projects 行（删前 emitDiag 留痕整行）；`relinked` 分支 UPDATE（`:952`）后对齐标题到 forge 名；`:977-994` 孤儿语义不变；`reconcileProjectRef` 三调用点 `:576`/`:632`（注册径归并）与 `:903`（对账径删行）拆径，允许事件与对账交错时一轮延迟收敛。`plugins/project/host/projects/reconcile.ts:82-85` 为 standalone 兜底实现（仅 `projects-port.ts:105-111` 接线；与 core 差异：重建带标题 `registry.create(row.wsPath, projectTitle)`、健康判据不同表模型），同步改删行语义并在 `:107-109` 空转分支补 emitDiag
- 注释级引用同批清理（零运行时依赖）：`plugins/task-loop/ui/dispatch-events-panel/DispatchEventsPanel.tsx:47`、`plugins/knowledge/shared/kit-types.ts:4-7`、`vitest.config.ts:77`、`e2e/support/fixtures.ts:205`、`e2e/specs/smoke-skeleton.spec.ts:490`、`p1mvp/session-workbench.spec.ts:26`、`plugins/project/ui/session-actions.ts:311`、`add-project/DirectoryBrowser.tsx:6`、`dir-source.ts:3`、`browser.css:3`、`dock-tabs/overview/overview.css:14`、`project-tree/use-project-tree.ts:3`
- 退役触点：`apps/web/src/workbench/anchored-projects.tsx:127-130` 与 `plugins/project/ui/anchored-projects.tsx:141` 的 buildSidebarTree 注记清理（零值消费）；knowledge-retirement.pin 等锚定测试退役/改锚
- `apps/web/src/views/sidebar/` **仅注记非退役**：ForgeBrand（品牌件，占 sidebar.brand.* 槽）不在本轮退役面
- `tests/`（左栏 e2e 旅程锚更新 + 新增缝占用/语言包/善后链契约测试）
- `docs/conventions/official-face-contract-anchors.md`——登记升版漂移面
- `docs/architecture/web-ui-composition.md`——§2 名册/§6 左栏同步回写
- `.knowledge/` 对应条目同步（AGENTS §1.9——sidebar-face 影子语义等核销结论随正本更新）

**复用核销结论（源码级，全部已核；版本基线 = apps/web 当前 pin 0.2.2-rc.5 全套，起源核销自 0.2.0-rc.2/0.2.2-rc.1 注记保留）**：
- **slots 语义**：register 进未声明槽 throw（src/index.ts:1267-1270）；single 同 priority throw、**不同 priority 影子共存 lowest renders**（:1279-1282 报错文案即写明；选举 :1427+）；inject 声明在场同步执行、cb 失败永久退役不重试（dsh-client-ui-renderer src/client/registry.ts:209-271）。
- **directoryFlow 声明归属**：`sidebar.workspaces.directoryFlow` 由 **dsh-client-ui-workspace** `contract/slots.ts:149` 声明，并以官方 WorkspaceBrowser 注册的 children 表落地（`ui-workspace/src/client/index.ts:380-395`，children `:383-389`）——卸影子后官方条目当选、children 生效方可注册；官方 ui-workspace 缺席 = 子槽不可注册（fail-soft）。
- **官方 picker**：native（`dsh-client-ui-directory-picker-native/src/client/index.ts:32-45`，仅 remote access 授予时装）与 browse（`:176-188`）均无 priority 即 0，宿主配置二选一装载；产品 -100 恒胜，零竞态。
- 官方添加链：owner props 契约 `{open, busy, onPicked, onCancel, onError}`（`contract/slots.ts:80-91`）；`createWorkspace({path})` → `workspaceRegistry.create`（`dsh-workspace/src/index.ts:532-535` 按 canonical path 幂等；非目录 throw `:256-258`）。
- **官方 locale**：包 `@deepseek-ai/dsh-client-locale`；`addLanguage({id,label,fallback})`（`src/client/index.ts:276-298`，同 id throw `:279`、fallback 须先注册 `:280-283`）；内建 `LOCALE_IDS=['zh','en']`（`locale-settings.ts:15`，**无 zh-CN**），id 须匹配 `LOCALE_ID_PATTERN`（`:12` BCP 47 简式）；设置页语言菜单由 catalog 同步（`index.ts:622-629`）；17 个覆盖键逐键核实存在；**区域码检测**（rc.5 `lib/client.js`）：`detectBrowserLocale` `:1476-1488` 按 `navigator.languages` 顺序逐标签「精确匹配 → 主语言子串匹配」，`addLanguage` 注释 `:1289-1291`「Registration rechecks an unresolved Host preference and the browser's ordered language list ... removing an active language falls back without clearing the stored id」。
- **UI 侧可行性核销（2026-12-03，官方源码 HEAD 7d8503904c；rc.5 语义经 workspace-controller 逐字比对一致，ui-workspace/ui-slots/ui-renderer 三包版本差异未实证，列为升版重核销点）**：
  - 槽声明：`'sidebar.workspaces': { kind: 'single', scope: 'root', inject: SIDEBAR_SECTION_INJECT }`（`packages/client/ui-sidebar/src/client/index.ts:105`）；官方 WorkspaceBrowser 注册无 priority 即 0（`packages/client/ui-workspace/src/client/index.ts:380-395`）；选举 = 同 cell 按 priority 升序最低者渲染、同值第二注册 throw `single slot "..." already has a registration`（`packages/client/ui-slots/src/client/index.ts:1277-1283, 1359-1361`）；负 priority 合法（纯数值比较）；落选条目留在 `slots.entries()`、仅 `entriesOfSlot` 为胜出视图（`registry.ts:422,435`）；disposer 撤销即 markDirty 重算 → 官方条目自动回位。
  - 官方直渲布局：官方侧栏容器 `.regionArea { display:flex; flex-direction:column }`（`SidebarRoot.module.css:853-860`，渲染点 `SidebarRoot.tsx:424-429`），槽锚点 `display: contents`（`ui-renderer scoped-slots.tsx:1357,1402-1405`）——壳侧 `pin-15` 的 display:flex 补偿对官方布局**冗余**（无害），重核时只保留 Windows 标题栏折叠态仍需的部分。
  - directoryFlow 契约：`'sidebar.workspaces.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }`（`contract/slots.ts:149`）——**无 order 字段，「排前面」只能是 priority<0 遮蔽**；children **无条件渲染、不按 open 门控**（`WorkspacePicker.tsx:243`），owner 构造 `:197-210`：`onPicked` → `adoptDirectory` 置 busy → `createWorkspace({path})`；官方 native occupant 即 headless 形态（`flow.ts:46-63` 按 open 上升沿触发一次、`return null`）——产品组件同形态。
  - 官方失败自处理：`adoptDirectory.catch` 自设 modalError 并开 Modal（`WorkspacePicker.tsx:163-171`，Modal `:244-259` 含「Choose again」重试）——**不调 onError**；`onError` 仅接 chooser 缺失/列举被拒。产品组件不另弹提示即无双弹。
  - 入口可见性：`directoryFlowAvailable = ctx.slots.entries(hole).length > 0`（`index.ts:189-193`）计入落选条目——产品条目在场即激活「+」/快捷键/菜单项（`shortcuts.ts:70`）。
  - 客户端数据面：`useWorkspaces` 只经 slot 标准 kit props 下发（`index.ts:108-111, 170-171`），非 slot 组件用 `ctx.workspaces.list`（observable，`inject=['remote','remote.workspace']`）；快照 `WorkspaceSnapshot { items, state:'idle'|'loading'|'error', phase:'pending'|'ready', ... }`（`workspace-controller src/client/model.ts:29-41`），行含 `path`/`title`（`types.ts:18-25`）——Goal 2 落地确认以 `phase==='ready'` 且 items 含 canonical path 为判据。
  - 官方组件库：Modal/Button/Tooltip/Toast 在 `@deepseek-ai/dsh-client-ui-primitives/client`（`Modal.tsx:9-27`：`open/onClose/title/closeLabel` 必填），**ui-theme 无组件**；`ModalProps` 未导出，类型经 `ComponentProps<typeof Modal>` 推导。
- **善后链现状**：官方删除保目录保会话（`dsh-workspace/src/index.js:219-226`，无 fs 调用）→ 本轮一律删行；官方事件源 `domain/changed`（dsh-storage-domain `lib/index.js:217-219`；`{domain:'workspace', table:'workspaces', key, operation:'put'|'deleted', value?}`，无旧值；**全局写 table 为 ''**，官方 feed `feed.js:83` 同款过滤）；现有对账重建分支 `project-service.ts:938-949`；core 无目录探测缝（插件侧 `reconcile.ts:20-21` 有 `pathPresent` 可照抄）。
- worktree 三径注册官方 registry——官方树视图层级天然呈现，零新机制。
- **项目级菜单扩展缝（前瞻事实，本轮零影响）**：workspace 行菜单经 `contextMenus` 服务（0.2.2 起一等 target kind）——M2 后挂 forge 动作走该缝，本轮不触及。
- **善后链现状（零事件订阅定谳）**：官方删除被启动对账重建回滚、官方改名被 alignWorkspaceTitle 覆盖回、knowledge 两表无删除锚只增不删；
- vendor 路径排除：AGENTS §1.5 禁 vendor + §1.1 只插孔不改制。

**零改动面（回归红线）**：`forge:projects/*` 五通道契约、INV-B/INV-U 归属判据、ForgeHeroWorkspacePicker、`conversation.hero.workspace.directoryFlow`、AddProjectFlow 五字段表单与 projects 表 schema（仅注册时点后移到官方落地之后，见 Goal 2；行为面其余仅 Goal 4 善后链触及行级删除/改名）。

## 3.1 行为契约表

交互规则单列（触发条件 → 可观察结果 → 恢复条件）；每条对应回归测试，正本后续落 `docs/conventions/`。

| # | 触发条件 | 可观察结果 | 恢复条件 | 所属 |
|---|---|---|---|---|
| B1 | 官方 `sidebar.workspaces` 渲染 | 官方 WorkspaceBrowser 直渲，产品侧无登记/样式/子槽 | — | Goal 1 |
| B2 | 长列表滚动 / rail 折叠 / 树缩进 | 与无插件官方宿主逐位一致 | — | Goal 1 |
| B3 | directoryFlow 缝账本非空（entries>0） | 「+」/Cmd/Ctrl+O/菜单 Add 项激活 | 缝空 = 入口整体不存在 | Goal 2 |
| B4 | 缝组件 open=true | Modal 承载 AddProjectFlow，官方 sidebar 布局不变 | 关闭 Modal | Goal 2 |
| B5 | 五字段校验通过 | 回呼 `onPicked(path)` → 官方 createWorkspace；`ctx.workspaces.list` 快照 `phase==='ready'` 且 items 含该 canonical path（幂等命中时 onPicked 前即在场）→ `projects.register` 归并挂接；等待期无超时 | 用户关闭 Modal = onCancel，放弃本次挂接 | Goal 2 |
| B6a | 校验失败 / 取消 | 不回呼 onPicked；projects 表零写入 | 重新发起 | Goal 2 |
| B6b | onPicked 后官方 createWorkspace 失败（onPicked 已回呼） | 不产生 projects 写入；`onError` 不触发（官方自弹对话框） | 重新发起 | Goal 2 |
| B6c | 选取交互自身失败（chooser 缺失/列举被拒） | 调用 `onError(message)` 一次 | 重新发起 | Goal 2 |
| B7 | owner `busy=true` | 提交禁用，Modal 内按钮不可点；官方入口（菜单/「+」/快捷键）同被 `flowBusy` 禁用 | busy=false | Goal 2 |
| B7a | occupant 中途卸载（HMR/升版）而 flow 打开 | 官方 snap-back 关闭 flow（`WorkspacePicker.tsx:103-110`） | 重新打开 | 官方自处理 |
| B7b | 官方错误 Modal 打开期间再触发入口 | 官方清错重开一次 flow（`WorkspacePicker.tsx:173-178`） | — | 官方自处理 |
| B8 | 官方删除（deleted 事件，table≠''） | projects 行删除，emitDiag 留痕整行 | 重新注册 | Goal 4 |
| B9 | 启动对账：registry 在场，且 registry 无行 + projects 行在 | 删行（与事件侧同终态），emitDiag 留痕整行 | 重新注册 | Goal 4 |
| B9a | 启动对账时 `deps.registry === undefined` | 对账不执行、零删行，emitDiag warn 留痕，返回空报告；该会话内官方删除的行在下次启动前仍显示于 hero picker | 下一次应用启动的对账 | Goal 4 |
| B10 | 官方重命名 | 回写 projects.name | — | Goal 4 |
| B11 | put 事件 title = 自持快照，或 = projects.name | 跳过回写（回声抑制双门） | — | Goal 4 |
| B12 | 善后动作抛错 | fail-soft，官方操作不受阻 | 下次启动对账收敛同一终态 | Goal 4 |
| B13 | 删除事件与启动对账交错（行已被对账删除） | 事件侧 getRow 为 undefined 视为已收敛，不抛错 | — | Goal 4 |
| B14 | 对账 relink：行指向已存在的官方实体 | 官方标题对齐为 forge 项目名（setTitle） | — | Goal 4 |

## 4. tiers 交付档位

`ui`（官方列表走查 + E2E：列表呈现/树层级/添加转接/语言包生效/删除改名跟随）+ `api`（directoryFlow 缝占用、语言包注册与善后链的契约测试）。

## 5. Goals / AC 全集

**Goal 1 卸影子：官方 WorkspaceBrowser 直渲左栏**
- 产品对 `sidebar.workspaces` 的 -100 影子登记退役；证据：`tests/structure/web-shell.test.ts` 改锚为「`plugins/project/ui/index.ts` 源码零 `registerSidebarFace` 引用」（结构测试，壳与插件两侧同一断言面）
- 官方 WorkspaceBrowser 直渲左栏项目列表（B1）；证据：e2e `web-shell` 断言官方工作区区锚在场
- `plugins/project/ui/sidebar/` 目录退役；证据：结构测试断言目录不存在
- `./client-ui/sidebar` 出口退役；证据：结构测试断言 `plugins/project/package.json` exports 不含该键
- 渲染树零残留：左栏渲染后 DOM 无 `.dswf-sidebar-` 前缀 class（品牌件 `.dswf-sidebar-brand-mark` / `-brand-name` 白名单）；证据：e2e `web-shell` 断言
- 迁出件在场：`plugins/project/ui/workspaces-snapshot/{types.ts,use-forge-projects.ts,index.ts}` 承载 `LedgerWorkspacesSnapshot`/`SnapshotSource`、`useForgeProjects` 族、`useWorkspaceProjectMap`/`resolveWorkspaceProjectMap`、`createTypertRpcClient`/`RpcClientFactory`，出口 `./client-ui/workspaces-snapshot`；证据：`anchored-projects.test.tsx:17` 与 `ShellHost.tsx:384` 改走新出口后单测绿
- 深路径 import 全部改址（§3 清单）；证据：`hero-picker-face` / `self-anchor` 单测绿 + `default-client-pin.test.ts` 路径 pin 改为新路径后绿
- 滚动/几何对齐：长列表滚动到底、rail 折叠态、树视图缩进与无插件官方宿主一致（B2）；证据：`p1mvp/sidebar-view-align` 以官方结构锚断言（滚动到底可达、rail 态容器锚、树层级锚）并绿；真机两态对照截图归档 `walkthrough/` 为人工旁证（e2e 禁视觉坐标断言）
- 官方能力走查可用：groupBy 切换菜单可开且含「按目录树」项、行菜单含重命名/置顶/归档、Cmd/Ctrl+O 打开工作区搜索、拖拽排序可触发；证据：`web-shell.spec.ts` 以官方锚断言并绿
- 添加入口激活（B3）：「+」按钮在场可点并打开缝组件 Modal；证据：e2e `web-shell` 断言（入口激活只在真实装配可观察）
- E2E：`web-shell` / `sidebar-loop-tri-state-1-6` / `p1mvp/sidebar-view-align` 三 spec 锚重建为官方锚并绿（`anchors.ts:85-89` 的 `sidebarOf` / `SIDEBAR_ANY` / `SIDEBAR_SKELETON` 由迁移 spec 处置，本 spec 不动）
- 退役提交同批 `e2e/support/anchors.ts` 的 `SIDEBAR_SHADOW_RETIRED` 翻为 true；证据：三点名 spec 全绿，全量其余失败中与本 spec 无关的既有红灯登记 test-baseline 与 bug 台账另修（裁决 2026-12-03；skip 态 23 个除外，计数守卫由迁移 spec 承载）
- 升版漂移面（8 项）登记 official-face-contract-anchors 台账并各配锚定测试：WorkspaceBrowser 内部 JSX、directoryFlow owner props、locale addLanguage/register/fallback 链（含 fallback 传递依赖与区域码检测）、`domain/changed` 载荷形状（domain/table/key/operation/value，全局单例 table=''）、`createWorkspace` canonical 幂等、`deleteKnown` order-before-table 写序、`createCanonical` 三段写回滚、`WorkspacePicker.tsx:103-110`（occupant 卸载 snap-back）与 `:173-178`（错误 Modal 上重触发）语义
- pin-15 补偿 CSS 按 §3 重核判据处置；证据：`pin-15-wco-shell-compensation.test.ts:186` 条目随规则删除，或保留并附两态偏差截图

**Goal 2 添加项目入口：官方缝影子转接 AddProjectFlow**
- 产品以 -100 影子占用 `sidebar.workspaces.directoryFlow` single 缝；证据：单测断言注册 priority === -100（keyed-section 吞注册异常，写错会静默落选）且 `ctx.slots.entries(hole)` 含产品条目
- 缝组件形态：headless、`open` 上升沿触发一次 Modal 承载 AddProjectFlow、`return null`；证据：缝组件单测（`createRoot` 形态，模板 `use-forge-projects-mount-race.test.tsx`）断言 open→Modal 挂载、连续 open=true 只触发一次
- `busy=true` 期间提交禁用（B7）——缝组件把 busy 透传给 AddProjectFlow，提交钮暴露可定位的 disabled 面；证据：缝组件单测断言 busy→提交按钮 disabled
- **注册时序 = 官方先建、forge 后挂**：onPicked 调用时 `projects.register` 尚未调用；`ctx.workspaces` 快照 `phase==='ready'` 且 items 含 canonical path 后调用且 ws_path = canonical（B5）；证据：缝组件 createRoot 单测 + 测试树内新写 observable fake（emit 快照；经 factory prop 注入 `workspaces.list`，`makeClient` 注入 RPC 工厂——`use-forge-projects-mount-race.test.tsx:48-55` 先例）
- 幂等归并：对已注册路径再添加 → 官方 registry 幂等不新建、projects 行按 ws_path 归并；证据：集成测试
- 校验失败/取消零写入：onPicked 未调用且 projects 表零新增（B6a）；证据：缝组件单测
- 采纳失败零写入：onPicked 已回呼、官方 createWorkspace 失败 → projects 表零新增，且 `onError` 调用次数 = 0（B6b）；证据：缝组件单测
- 选取失败走 `onError`：chooser 缺失/列举被拒 → `onError(message)` 恰一次（B6c）；证据：缝组件单测
- `conversation.hero.workspace.directoryFlow` 缝与 ForgeHeroWorkspacePicker 零改动；证据：既有 hero 单测绿

**Goal 3 文案改写：语言包正门全 NS 覆盖**
- addLanguage 注册 `zh-CN`（**fallback=`zh`**，label「中文（中国）」），按下方覆盖表覆盖 `workspace` NS 全部 16 个含「工作区」字样用户可见键 + `common` NS `workspace.defaultName`，并新增等待态键 `workspace.adding`（「正在添加项目…」，官方无此键，仅缝组件消费）；其余键 fallback 回落；证据：单测枚举覆盖表全部 18 键逐键断言注册值，另抽 2 个未覆盖键断言解析到官方 zh 值
- 覆盖表与官方同步；证据：契约测试断言官方 zh 字典中「工作区」键集合 == 覆盖表 workspace NS 16 键（升版新增键即红）
- 零 setLocale 代写；证据：语言包模块单测断言注册流程未调用 setLocale（`plugins/project/` 源码零 `setLocale` 引用由结构测试承载）
- 自动生效：浏览器语言 `zh-CN` 且无已存偏好 → 注册后 active === 'zh-CN'；偏好已存 `zh` → active 仍为 'zh'；证据：单测
- 卸载安全：disposer 调用后 active === 'zh' 且偏好字段未写；证据：单测
- 测试构造约束：三条语言包单测在 node 环境（不引入 jsdom）下，以测试树内 fake ClientContext（`configForms` 可读写偏好 store、`slots.installLocale/inject/register`、`remote` 桩、`ctx.effect`、`ctx.emit` spy，经插件 `inject 'locale'` 注入缝）+ `vi.stubGlobal('window', {})` 与 `vi.stubGlobal('navigator', { languages: [...] })` 构造（官方 `detectBrowserLocale` 先判 `typeof window`，不 stub window 则恒落 en），断言经 locale 服务公开面读取；替身只落 `plugins/project/ui/` 测试树
- 语言包升版重核销点登记台账：addLanguage/register/fallback 链语义（`zh-CN` 依赖官方 zh 在场）、区域码检测规则（精确→主语言，zh-TW/zh-HK 落 `zh`）、同 id 双注册 throw、新增含「工作区」键的补盖

**覆盖表（映射原则：列表行/行操作语境=Worktree，面板/入口语境=项目）**

| 键 | 现值 zh | 覆盖值 |
|---|---|---|
| section.workspaces | 工作区 | 项目 |
| groupBy.workspace | 按工作区 | 按 Worktree |
| groupBy.workspaceTree | 按工作区树 | 按目录树 |
| workspace.add | 添加工作区 | 添加项目 |
| menu.addWorkspace | 添加工作区… | 添加项目… |
| rename.workspace.title | 重命名工作区 | 重命名 Worktree |
| field.workspaceName | 工作区名称 | Worktree 名称 |
| conflict.named | 已存在名为"{name}"的工作区。 | 已存在名为"{name}"的 Worktree。 |
| delete.workspace | 删除工作区 | 删除 Worktree |
| delete.desc | 将把"{name}"从工作区列表中移除。… | 将把"{name}"从项目列表中移除。… |
| delete.pending | 正在删除工作区… | 正在删除 Worktree… |
| picker.loading | 正在加载工作区… | 正在加载项目… |
| defaultWorkspace.failed | 无法创建默认工作区，请通过"选择工作区"选择文件夹 | 无法创建默认项目，请通过"选择项目"选择文件夹 |
| shortcut.directoryBusy | 正在选择或添加工作区 | 正在选择或添加项目 |
| actions.workspace.aria | 工作区"{name}"的操作 | Worktree"{name}"的操作 |
| draft.workspaceRequired | 请先选择工作区 | 请先选择项目 |
| common NS `workspace.defaultName` | 默认工作区 | 默认项目 |
| workspace.adding（新增，官方无） | — | 正在添加项目… |

不覆盖：`groupBy.flat`（单列表）、排序/筛选/会话级文案（无「工作区」字样或语义不变）。

**Goal 4 善后跟随：官方删除/重命名的事件侧跟随**
- `@dsh-forge/project` 插件 host 半场（child 进程，与官方插件同 cordis 事件总线）新增 workspace `domain/changed` 事件订阅——过滤 `domain === 'workspace'` 且 `table !== ''`；证据：契约测试以官方载荷形状（domain/table/key/operation/value）喂入，断言 table='' 事件被过滤
- 官方删除（删注册行，保目录保会话）→ 删对应 projects 行；处置单态（裁决 2026-12-02：降级可恢复推迟 M2）；证据：事件 handler 单测断言删行调用 + emitDiag 留痕整行
- 就绪门（只留门、不补跑，裁决 2026-12-03）：`ProjectServiceDeps.registry` 改 `WorkspaceRegistryPort | undefined`，`undefined` 时对账不执行、零删行、emitDiag warn、返回空报告（B9a）；证据：`reconcile-queries.test.ts` `setup()` 加可选参数跳过 registry 注入，新增「缺席 → 零删行 + emitDiag」用例；`plugins/project/host/assembly/projects-port.ts:107-109` 静默空转同批补 emitDiag（单测）
- 对账反转：registry 在场时对「registry 已删、projects 行仍在」（`project-service.ts:938-949` 重建分支）不再 registry.create 重建，改为删行并 emitDiag 留痕整行（B9）；孤儿语义（`:977-994` 仅提示）不变；`reconcileProjectRef` 三调用点拆径——`:903` 对账径删行、`:576`/`:632` 注册径归并不删行；证据：`reconcile-queries.test.ts` 改锚「找不回 → 删行」+ 新增「mergeSameAnchorProject / attachExistingRow 路径仍归并」用例
- relink 对齐：对账 `relinked` 分支 UPDATE（`:952`）后调官方 setTitle 对齐 forge 项目名（B14）；证据：`reconcile-queries.test.ts` 断言 relink 后 `rename` 端被以 projects.name 调用
- 平行实现同步：`plugins/project/host/projects/reconcile.ts:82-85`（standalone 兜底）同步删行语义；证据：`reconcile.test.ts:117-134` 改锚
- 官方重命名（registry.setTitle，只改显示名不动目录）→ 双向同步：事件消费侧自持 last-known registry.title 快照做 diff，快照基线 = 订阅建立时 `registry.list()` 全量；回声抑制双门 = title ≠ 快照 且 ≠ projects.name 才直写 SQL 回写（不走 updateProject），回写后同步快照；既有 projects.name→registry.title 单向链保留（forge 侧三写者均经门 2 拦回声）；证据：集成测试三条——首启快照为空不误写、alignWorkspaceTitle 回声不回写、真实官方改名回写一次（B10/B11）
- 交错与失败：事件侧遇行已不存在视为已收敛不抛错（B13）；善后动作抛错 fail-soft 不阻断官方操作（B12）；证据：事件 handler 单测两条（getRow undefined / 抛错）+ 「失败后下次启动对账收敛同一终态」用例
- 善后链可观测：删行/回写/就绪门缺席经 emitDiag 输出诊断日志（AGENTS §7）

**Goal 5 质量门与回归**
- `node node_modules/typescript/bin/tsc -b` / `node scripts/lint-all.mjs` 通过；受影响单测针对性通过（`node node_modules/vitest/vitest.mjs run <路径>`），清单：`plugins/project/ui/**/*.test.ts`、`plugins/project/host/projects/reconcile.test.ts`、`packages/core/src/forge/reconcile-queries.test.ts`、`tests/structure/{d30-native-title-retirement,d42-session-row-actions,web-shell,no-bare-truthy-assertions,default-client-pin}.test.ts`、`tests/contract/{pin-03-sidebar-slots,pin-15-wco-shell-compensation}.test.ts`、`apps/web/src/client-plugin/plugin.test.ts`
- 对账反转必改用例 `packages/core/src/forge/reconcile-queries.test.ts:124-125`（AC2 重建）与 `:263`（AC5）改锚为删行语义；`projects 表、forge:projects/* 五通道、INV-B/INV-U` 契约锚定测试全绿
- 行为契约逐条回归映射（每条至少一个具名测试）：

| 契约 | 回归承载 |
|---|---|
| B1 | 结构测试（index.ts 零 registerSidebarFace）+ `web-shell` e2e |
| B2 | `p1mvp/sidebar-view-align` e2e（结构锚断言；截图为人工旁证） |
| B3 | 缝组件单测（priority / entries 含产品条目）+ `web-shell` e2e（入口在场可点） |
| B4/B7 | 缝组件单测（open 上升沿 / busy） |
| B5 | 缝组件 createRoot 单测 + 幂等归并集成测试 |
| B6a/B6b/B6c | 缝组件单测三条 |
| B7a/B7b | 官方自处理，不设产品回归 |
| B8 | 事件 handler 单测 + 载荷契约测试 |
| B9/B9a/B14 | `reconcile-queries.test.ts` |
| B10/B11 | 改名集成测试三条 |
| B12 | 事件 handler fail-soft 单测 + 下次启动收敛用例 |
| B13 | 事件 handler getRow-undefined 单测 |

- e2e 合入门：`SIDEBAR_SHADOW_RETIRED=true` 后 M1 面 spec（web-shell / sidebar-loop-tri-state-1-6 / p1mvp/sidebar-view-align）全绿；全量其余失败逐族归因，与 M1 无关者记 bug 并入迁移 spec（7933c83b / 71f8c2ef / aa151c59），不计本门

**推迟到 M2 清单（裁决 2026-12-02，本 spec 不做）**：
- 官方删除后「目录在世 = projects 行降级可恢复」——需 projects 表加降级态列 + schema 迁移（core 与插件侧双份）
- knowledge_registry.remove 级联——需 knowledge 服务面新增 `unregisterProject`（跨插件）；绑定解析为现查无缓存，无「刷新」步骤
- 23 个影子锚依赖 e2e spec 改走官方建会话入口并撤跳过——由 spec `e2e-sidebar-anchor-migration` 承载，M1 内紧随落地；间隔内该批 spec 为 skip 态（原因注明指向该 spec）
