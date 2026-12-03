# 架构设计：左栏官方 WorkspaceBrowser 直渲（spec `sidebar-official-workspace-browser`）

> 面向 Goal 1–4 的模块划分、依赖方向、装配缝归属。仓库根锚均相对
> `Z:\project\dsh\dsh-forge\.forge\worktrees\plugins`（下称「仓根」）；官方源码锚相对
> `Z:\project\github\deepseek-harness`。示意签名均已标注，非最终代码。
> 核心原则 = 最小必要：不新增抽象层，新增面收敛到三个插件内目录 + 两处 core 签名收窄。

## 0. 全局依赖方向（目标态）

```mermaid
flowchart LR
  subgraph shell ["apps/web 壳"]
    SH["ShellHost.tsx"] --> APW["workbench/anchored-projects.tsx"]
    APW -->|"./client-ui/workspaces-snapshot"| WS["workspaces-snapshot 出口"]
    SH -->|type re-export :384| WS
    BRAND["views/sidebar/ForgeBrand"] <-. ".dswf-sidebar-brand-* 迁入" .-> CSS["壳侧 css"]
  end
  subgraph plugin_ui ["plugins/project/ui"]
    WS2["workspaces-snapshot/{types,use-forge-projects,index}"] --> RPC["rpc.ts"]
    AP["anchored-projects.tsx"] -->|"深文件 import"| T["workspaces-snapshot/types.ts"]
    AP -->|"深文件 import"| UF["workspaces-snapshot/use-forge-projects.ts"]
    IDX["workspaces-snapshot/index.ts"] --> AP
    DF["directory-flow-face.ts + directory-flow/"] --> KS["keyed-section.ts"]
    DF --> APF["add-project/（零改动红线）"]
    DF --> WS2
    LP["locale/{face,zh-cn}"] -->|"ctx.locale.addLanguage/register"| OFF["官方 locale"]
    APPLY["ui/index.ts apply"] --> DF
    APPLY --> LP
    APPLY --> KS
  end
  subgraph host ["plugins/project/host + packages/core"]
    PPLUGIN["host/index.ts 插件体"] --> WF["projects/workspace-follow.ts"]
    WF --> REPOS["db/repositories"]
    CORE["core project-service.ts"] -->|"独立实现（lint 边界封死共享）"| REPOS2["projects.db"]
  end
  APPLY --> WS2
```

纪律核对：

- 插件 → `packages/core` 的 import 被 AGENTS §1.3 lint 边界封死——Goal 4 事件侧与 core
  对账侧**不做代码级单源**，靠「同一终态 + 下次启动收敛」对齐（见 §4）。
- 官方机械零改动、零 vendor；所有缝走官方槽/inject/事件正门（探针
  `sidebar-official-ui-feasibility` §8 约束清单全采纳）。

---

## 1. Goal 1：卸影子 + `workspaces-snapshot` 迁出

### 1.1 迁出件落点与导出面

| 文件 | 导出面（示意，非最终代码） | 内容来源 |
|---|---|---|
| `plugins/project/ui/workspaces-snapshot/types.ts` | `interface SnapshotSource<T>`、`interface LedgerWorkspacesSnapshot`（含 `LedgerWorkspaceRow` 等被 hero-picker/self-anchor 消费的邻接类型，按编译需要最小搬迁） | 自 `sidebar/sidebar-model.ts:15-18,69-95` 迁出 |
| `plugins/project/ui/workspaces-snapshot/use-forge-projects.ts` | `type ProjectsPhase`、`fetchProjectsPhase`、`useForgeProjects` | 自 `sidebar/use-forge-projects.ts` 整文件平移（含 rpc 竞速逻辑，import 改 `../rpc.js`） |
| `plugins/project/ui/workspaces-snapshot/index.ts` | 桶出口：再导出上两文件 + `useWorkspaceProjectMap` / `resolveWorkspaceProjectMap` / `type WorktreeResolveClientFactory`（再导出自 `../anchored-projects.js`）+ `createTypertRpcClient` / `type RpcClientFactory`（再导出自 `../rpc.js`） | 新建；形状 = 现 `sidebar/index.ts:16-26` 的存活子集 |

依赖方向（断环关键）：

```mermaid
flowchart TD
  IDX["workspaces-snapshot/index.ts（桶）"] --> AP["anchored-projects.tsx"]
  IDX --> RPC["rpc.ts"]
  AP -->|"./workspaces-snapshot/types.js（深文件）"| T["types.ts"]
  AP -->|"./workspaces-snapshot/use-forge-projects.js（深文件）"| UF["use-forge-projects.ts"]
  UF --> RPC
  T -.纯类型.-> UF
```

**反向再导出环的断法**：现环 = `sidebar/index.ts:21-25` 再导出 `../anchored-projects.js`，
而 `anchored-projects.tsx:16-17` 反向 import `./sidebar/sidebar-model.js` /
`./sidebar/use-forge-projects.js`。断法 = **深文件单向边**：`anchored-projects.tsx` 只 import
`workspaces-snapshot/{types,use-forge-projects}` 两个具体文件（不经桶），桶 `index.ts` 单向
import `anchored-projects.tsx`——环消失为 DAG。禁止 `anchored-projects.tsx` import 桶出口。

### 1.2 深路径改址清单（同批，全部改指 `workspaces-snapshot/`）

| 消费点 | 现锚 | 改法 |
|---|---|---|
| `plugins/project/ui/dock-tabs/self-anchor.ts:12` | `../sidebar/...` | 改 `../workspaces-snapshot/...` |
| `plugins/project/ui/hero-picker-face.ts:34` 及 `.test.ts` | `./sidebar/...` | 同上 |
| `plugins/project/ui/worktree-picker/hero-workspace-picker.tsx:24,26` | `../sidebar/...` | 同上 |
| `plugins/project/ui/anchored-projects.tsx:16-17` | `./sidebar/sidebar-model.js` / `./sidebar/use-forge-projects.js` | 改 `./workspaces-snapshot/{types,use-forge-projects}.js`（深文件，见 §1.1） |
| `apps/web/src/workbench/anchored-projects.tsx:10-15` | `@dsh-forge/project/client-ui/sidebar` | 改 `@dsh-forge/project/client-ui/workspaces-snapshot`（`createTypertRpcClient` 由新桶递达） |
| `apps/web/src/workbench/anchored-projects.test.tsx:17` | 同上 | 同上 |
| `apps/web/src/workbench/ShellHost.tsx:384` | `export type { ProjectsPhase } from '@dsh-forge/project/client-ui/sidebar'` | 改新出口（纯 type re-export 零运行时载荷） |
| `plugins/project/ui/dock-tabs/overview/task-tab/default-client-pin.test.ts:97,114` | 逐字 pin `sidebar/use-forge-projects.ts` | pin 改 `workspaces-snapshot/use-forge-projects.ts` |

### 1.3 出口与退役

- `plugins/project/package.json` exports：删 `"./client-ui/sidebar"`（:39-42），新增
  `"./client-ui/workspaces-snapshot": { types: "./dist/client/ui/workspaces-snapshot/index.d.ts", default: "./ui/workspaces-snapshot/index.ts" }`（形状与邻项同型）。
- 整目录退役面：`ui/sidebar/` 全部 + `ui/sidebar-face.ts` + `ui/sidebar-face.test.ts`；
  `ui/index.ts` 摘 `:188` import 与 `:370-378` registerSidebarFace try 块。
- 品牌件 css：`sidebar.css:626-642` 的 `.dswf-sidebar-brand-mark/-name` 迁壳侧
  `apps/web/src/views/sidebar/`（`ForgeBrand.tsx:27,61` 在役消费）；其余 `.dswf-sidebar-*`
  随目录退役。壳侧消费点 `apps/web/src/client-plugin/plugin.ts:399-400` 仅注记清理。
- 壳侧消费改接方式 = **只改 import 地址、零逻辑改动**：壳经新窄子路径出口取到的符号面与
  旧出口逐字同形（桶出口再导出同源实现），`ShellHost` / `anchored-projects` 的运行时行为
  零变化；这是迁出口存在的唯一理由（spec §3「迁出 5 件」裁决）。

### 1.4 开放问题（Goal 1）

1. `LedgerWorkspaceRow` / `LedgerSessionsSnapshot` 等邻接类型是否随 `types.ts` 迁出——按
   「hero-picker / self-anchor 编译所需」最小集合定，迁移实施时以 tsc 收敛结果为准。
2. pin-15 补偿 CSS 的重核判据（spec §3）需要无插件官方宿主实机两态截图，属实机取证任务，
   架构面不预判删/留。

---

## 2. Goal 2：directoryFlow 缝占用

### 2.1 模块位置（`plugins/project/ui/` 内，最小三件）

| 文件 | 职责 |
|---|---|
| `ui/directory-flow-face.ts` | 注册编排面（与 `hero-picker-face.ts` 同型）：`registerDirectoryFlowFace(rec, slots)` 经 `slots.inject('sidebar.workspaces.directoryFlow', cb)` 声明缝 + `registerKeyedSection`（priority: -100）落座；返回撤销器 |
| `ui/directory-flow/DirectoryFlowSeam.tsx` | headless 占缝组件：消费官方 owner props `{open, busy, onPicked, onCancel, onError}`（官方契约 `ui-workspace/src/client/contract/slots.ts:80-91`）；`open` 上升沿触发一次（armed ref、下降沿复位——官方 native 同形 `flow.ts:46-63`）；`return null`；Modal 承载 AddProjectFlow |
| `ui/directory-flow/attach.ts` | 注册时序纯逻辑：`attachAfterOfficialLand(deps, path)`——等待官方落地后调 `projects.register`（详见 §2.2） |

### 2.2 依赖注入缝（两根，均为 prop 注入，测试替身只落测试树）

```ts
// 示意签名（非最终代码）
interface AttachDeps {
  /** 官方快照 observable 工厂——生产 = ctx 闭包取 workspaces.list；测试注入内存 fake */
  readonly workspacesSource: () => WorkspaceSourceLike | undefined
  /** RPC 工厂——生产 = createForgeRpcClient（ui/rpc.ts 正典）；测试注入计数桩 */
  readonly makeClient: RpcClientFactory
}
async function attachAfterOfficialLand(deps: AttachDeps, canonicalPath: string): Promise<void>
```

- **observable factory prop**：缝组件经**插件闭包**取 `ctx.workspaces.list`（spec §2 裁决：
  slot register 选项里的 `inject` 是业务 props 工厂不是 cordis 服务名；`'workspaces'` 已在
  `ui/index.ts:245` 主 inject 边声明，闭包消费合法）。`subscribe` 等待、不轮询；判据
  `phase === 'ready'` 且 `items` 含 canonical path（官方 `WorkspaceSnapshot`，探针 §5）。
- **RPC 工厂**：`projects.register` 通道复用既有 `createForgeRpcClient().projects.register`
  （`ui/add-project/flow-actions.ts:37` 同径），工厂注入 = 测试缝。

### 2.3 与 AddProjectFlow 的边界（零改动红线）

`AddProjectFlow` 五字段表单**零改动**——注册时点后移全部收在缝组件传入的 `register`
源上（`FlowActionsDeps.register`，`flow-actions.ts:41-58` 既有注入缝）：缝组件把
`RegisterSource` 换成「校验通过后回调 onPicked → attachAfterOfficialLand」的适配闭包，
表单仍只做五字段校验、自身零写库。失败语义照官方契约：`onError` 只接选取交互失败
（B6c），采纳失败由官方 owner 自弹（B6b，产品组件不另弹——无双弹，探针 §4）。

### 2.4 装配点

`ui/index.ts` apply 内、现 sidebar-face try 块位置（`:370-378` 退役后原位）新增：

```ts
// 示意（装配点 = plugins/project/ui/index.ts apply，退役 :373-378 的原位替换）
try {
  const flow = registerDirectoryFlowFace(rec, slots)
  console.info(`[dsh-forge/project] directory flow face registered=${flow !== undefined}`)
} catch (error) { console.warn('...降级不注册', error) }
```

注册编排经 `slots.inject` 声明缝（官方 ui-workspace 缺席 = 槽未声明 = cb 不触发 =
fail-soft 不注册，官方 `ui-workspace/src/client/index.ts:380-395` children 落地前置）。

### 2.5 与 `keyed-section.ts` 的关系

**复用、不扩改**。`registerKeyedSection`（`keyed-section.ts:71-91`）本质是 single 槽
两段注册（inject 声明缝 + priority 遮蔽落座）的仓内封装，directoryFlow 缝逐字同型——
`registerDirectoryFlowFace` 以
`registerKeyedSection(slots, { slot: 'sidebar.workspaces.directoryFlow', priority: -100, component })`
落座，`keyed-section.ts` 本体零改动。已知风险按 spec 预案对冲：`:53-65` 吞注册异常只
console.error，priority 写错会静默落选——单测显式断言 `priority === -100` 且
`ctx.slots.entries(hole)` 含产品条目（AC 已载）。

### 2.6 开放问题（Goal 2）

1. `WorkspaceSourceLike` 的类型来源：官方 `WorkspaceSnapshot` 消费切片窄结构类型（镜像
   `sidebar-model.ts` 同纪律）落 `ui/directory-flow/` 本地声明，还是并入
   `workspaces-snapshot/types.ts`——建议本地声明（消费方只有缝组件），避免共享类型面
   过早扩权。
2. 官方 createWorkspace 失败后产品残余态（onPicked 已回呼、官方回滚）为零写入 + 官方
   自弹，产品侧无需补偿径——AC B6b 已载，实施时确认 AddProjectFlow 的 `finish` 通知
   在该径不会二次开 Modal。

---

## 3. Goal 3：语言包正门

### 3.1 模块位置（两件，`plugins/project/ui/locale/`）

| 文件 | 职责 |
|---|---|
| `ui/locale/zh-cn.ts` | 覆盖表 dict（workspace NS 16 键 + common NS `workspace.defaultName`，spec §5 覆盖表逐键）+ 注册元数据 `{ id: 'zh-CN', label, fallback: 'zh' }` |
| `ui/locale-face.ts` | 注册编排：`registerLocaleFace(ctx)`——`ctx.locale.addLanguage({...})` + 逐 NS `register`；返回聚合撤销器；经 `ctx.effect` 挂接 fiber 级联拆卸 |

### 3.2 inject `'locale'` 声明点

**已在场**：`ui/index.ts:248` 主插件 `inject` 数组已含 `'locale'`——Goal 3 无需新增声明边，
只需消费。装配点 = `ui/index.ts` apply 内新 try 块（与 §2.4 同位段），示意：

```ts
// 示意（装配点 = plugins/project/ui/index.ts apply）
try { ctxEffect(rec, () => registerLocaleFace(rec)) } catch (e) { console.warn('...降级', e) }
```

### 3.3 disposer 归属

`addLanguage` 返回撤销器（官方 `locale/src/client/index.ts:276-298`），逐 NS `register`
同理；`registerLocaleFace` 聚合为单一撤销器后经 **`ctx.effect(cb)`** 登记——随插件 fiber
卸载级联撤销（AC「卸载安全」：active 回落 `zh`、偏好字段未写）。**不得**由 apply 返回
撤销器：`ui/index.ts:222` 铁律「apply 返回值必须 undefined（cordis 组合把返回值当 effect
消费）」。AC 的测试 fake 已含 `ctx.effect`（spec §5 Goal 3 测试构造约束），边界自洽。

### 3.4 开放问题（Goal 3）

1. 覆盖表与官方 zh 字典键集合的契约测试（AC「升版新增键即红」）读官方包产物路径需在
   实施时定锚（devDependencies 的 `@deepseek-ai/dsh-client-locale` dist）——架构面不锁定
   具体文件路径。
2. 同 id 双注册 throw（官方 `:279`）依赖「`zh-CN` 全仓仅此一处注册」——结构测试兜底
   （`plugins/project/` 源码 grep `zh-CN` 注册面唯一）是否加，实施时裁决（最小必要倾向：
   现无第二注册源，暂不加）。

---

## 4. Goal 4：host 半场事件订阅 + 对账反转

### 4.1 订阅落点：**插件体**（`plugins/project/host/index.ts`），非 `assembly/host-side.ts`

判据 = 生命周期归属：

- `assembly/host-side.ts` 的 `assembleProjectHostSide` 由**宿主** boot 段调用
  （`apps/host/src/boot/child.ts:588`），是 worktree 域装配段——其生命周期归宿主 boot，
  不随插件 fiber 卸载；且其职责面是 worktree RPC/拦截，workspace 善后域放进去即越界。
- 事件订阅要求「与官方插件同 cordis 事件总线 + 随插件装卸级联」——落
  `host/index.ts` 插件体 apply 内 `ctx.on('domain/changed', ...)`（`host-side.ts:178-186`
  的 `ctx.on` 是**用法先例**，不是落点先例），返回的撤销器随插件 fiber 级联。
  `projectPlugin.inject = ['workspaceRegistry','tools']`（`host/index.ts:516`）已保证
  registry 在场才 apply——订阅体内 `ctx.workspaceRegistry` 现查即真身
  （探针 `workspace-registry-readiness` 结论 1/2）。

```mermaid
flowchart TD
  P["projectPlugin.apply（host/index.ts）"] -->|"ctx.on('domain/changed')"| SUB["订阅登记"]
  SUB --> H["workspace-follow.ts handleWorkspaceChanged(deps, event)"]
  H -->|"domain==='workspace' 且 table!==''"| DEL["删行 + emitDiag 留痕整行 / 改名回写"]
  H -->|"其余（table==='' 全局写）"| SKIP["过滤跳过"]
  REPO["db/repositories（ProjectsRepo/WorkspacesRepo）"] --> H
  CORE["packages/core reconcileAtStartup（对账径）"] -.「同一终态，非代码共享」.-> DEL
```

### 4.2 域本体与装配分工

- **域本体**：新文件 `plugins/project/host/projects/workspace-follow.ts`——纯 handler
  `handleWorkspaceChanged(deps: FollowDeps, event: DomainChangedEvent)`（示意）：载荷过滤、
  deleted → 删行（删前 emitDiag 留痕整行）、put → 自持 last-known title 快照 diff +
  回声抑制双门（title ≠ 快照 且 ≠ projects.name 才直写 SQL 回写，不走 updateProject）。
  快照基线 = 订阅建立时 `registry.list()` 全量。数据通路 = `host/db/repositories`
  （与 `reconcile.ts` / `projects-port.ts` 同源），fail-soft 吞错 + emitDiag（B12）。
- **装配**：`host/index.ts` apply 内取 `repos`（与 `createProjectsServicePort` 同源
  domainDb）+ registry 惰性现查闭包，注册 handler。delet 径消费的 registry face 走
  `projects-port.ts:61-73` 同款惰性适配（缺席 = 事件侧零动作 + emitDiag warn，与 B9a
  门同语义）。

### 4.3 与 core 对账侧的「单源」答案

**不做代码级单源，做终态单源**。理由：

1. AGENTS §1.3 铁律「plugins 只依赖 lib，不依赖 packages」——插件事件侧 import
   `packages/core` 的处置函数被 `lints/lint-imports.mjs` 机械封死；反向（core import
   插件）同样不成立。
2. 双实现已是既定架构事实：`plugins/project/host/projects/reconcile.ts`（standalone
   兜底，健康判据/标题语义本就与 core 不同表模型）与 `packages/core/.../project-service.ts`
   并存；Goal 4 只要求两者**删行终态一致**（B9/B12/B13：交错时事件侧 getRow-undefined
   视为已收敛、失败由下次启动对账收敛同一终态）。
3. core 对账径的删行逻辑（原 `:938-949` 重建分支改删行 + emitDiag 留痕整行）单点落在
   `reconcileProjectRef` 拆径后的对账函数内；插件侧删行单点落在 `workspace-follow.ts`。
   「单源」约束转化为契约测试双锚：两侧删行行为各由具名测试承载（AC 已列）。

### 4.4 core 侧签名收窄（示意，非最终代码）

```ts
// ProjectServiceDeps（project-service.ts:66-100）：
registry: WorkspaceRegistryPort | undefined   // 原 :70 必填；undefined = 未就绪

// 非空收窄缝（唯一入口，注册径消费）：
function requireRegistry(deps: ProjectServiceDeps): WorkspaceRegistryPort
// 语义：undefined → throw（typed，与 projects-port.ts absentRegistry 'registry face 缺席'
// 同语义——注册拒绝零副作用）；非 undefined → 返回。消费点 = 注册径 5 处：
// :172（assertNoRegistrationCollision present 确认）、:411-430（isRefHealthy 族）、
// :575（mergeSameAnchorProject）、:631（attachExistingRow）等。

// reconcileAtStartup 就绪门（:859 前置）：
// deps.registry === undefined → 对账不执行、零删行、emitDiag warn、返回空报告（B9a）。
```

装配点 `packages/core/src/index.ts:153` 的 `registry: ctx.workspaceRegistry` 快照随签名
变可空（inject 边 `:223` 不动——缺席时插件整体不 apply，门只在场后运行）。

### 4.5 `reconcileProjectRef` 三调用点拆径（示意，非最终代码）

```ts
// 注册径（:576 mergeSameAnchorProject、:632 attachExistingRow）——归并修引用，永不删行：
async function repairProjectRef(deps, row: ProjectRefRow): Promise<'relinked' | 'recreated' | undefined>
//   · isRefHealthy(requireRegistry(deps), row) 通过 → undefined（无需修）
//   · 找回 → relink（UPDATE workspace_id）；找不回 → registry.create 重建（幂等）→ recreated

// 对账径（:903 reconcileRowDegrade）——找不回 → 删行 + emitDiag 留痕整行（B9）：
async function reconcileProjectRow(deps, row: ProjectRefRow, report: ReconcileReport): Promise<void>
//   · 健康 → return；找回 → relink + UPDATE 后 setTitle 对齐 forge 项目名（B14）
//   · 找不回 → DELETE 行（删前 emitDiag 留痕整行），report 或新增 disposition 字段承载

// 事件侧（插件域）删除动作与 core 对账径删除动作互不调用——终态由 B12/B13 收敛语义对齐。
```

`:938-949` 重建分支与 `:977-994` 孤儿语义（仅提示）归属：重建分支逻辑并入
`reconcileProjectRow`；孤儿检测 `detectOrphanWorkspaces` 原样保留。

### 4.6 插件侧 standalone 对账同步

`plugins/project/host/projects/reconcile.ts:82-85` recreate 分支改删行语义（删前 diag
留痕），`:107-109` 空转分支（`projects-port.ts:105-111`）补 emitDiag warn——与 core 门
同语义、各自实现（理由同 §4.3）。

### 4.7 开放问题（Goal 4）

1. **删除动词的宿主通路**：事件侧经 `WorkspacesRepo` 直写 SQL（与回写同径）还是经
   `forgeProjects` 服务新增 delete 动词？直写最小（无服务面扩权），倾向直写；但若
   core 服务未来要承担删除审计，需在 core 侧加动词——实施时按「最小必要」先直写。
2. 回写「直写 SQL 不走 updateProject」与 projects 表 `updated_at` 触碰面（hero picker
   排序消费？）需实施前核对查询面排序键——若排序消费 updated_at，回写需保持行序稳定
   的取舍需裁决。
3. `DomainChangedEvent` 载荷类型：官方 `domain/changed` 载荷形状（domain/table/key/
   operation/value）以消费切片窄结构类型本地声明于 `workspace-follow.ts`（升版漂移面
   已列台账，配契约测试喂形状）。

---

## 5. Goal 1–4 实施顺序与并行性

```mermaid
flowchart LR
  subgraph wave1 ["波 1（可三线并行）"]
    A["A：Goal 1 迁出（workspaces-snapshot + 改址 + 出口）"]
    B1["B1：Goal 2 缝组件三件（additive）"]
    B2["B2：Goal 3 语言包两件（additive）"]
    C["C：Goal 4 host 半场（完全独立——host/index.ts + core）"]
  end
  A --> D["D：Goal 1 退役（删 sidebar/ + sidebar-face + 出口 + 契约 pin 改锚 + SIDEBAR_SHADOW_RETIRED 翻 true）"]
  B1 --> E["E：ui/index.ts apply 装配行落位"]
  B2 --> E
  D --> F["质量门 + e2e 三 spec 重建"]
  E --> F
  C --> F
```

- **A 先于 D**：退役删除 `sidebar/index.ts` 出口前，深路径消费与壳消费必须已改址，
  否则出口删除即断壳（`createTypertRpcClient` 运行时消费）。
- **B1/B2 additive**：与 A/C 零文件交集（B 只新增 `ui/directory-flow*` / `ui/locale*`），
  可并行；E（apply 装配行）是唯一共用编辑点（`ui/index.ts`），与 D 的摘除同文件——
  建议 E 与 D 同提交收口，避免 apply 段双改冲突。
- **C 完全并行**：触点在 `plugins/project/host/` 与 `packages/core/`，与 UI 面零交集。
- **迁移 spec 出口契约**（本 spec 交付边界）：
  - 本 spec **删**：产品常量 `SIDEBAR_WORKSPACES_SLOT`（随 `sidebar-face.ts` 退役，
    `tests/contract/pin-03-sidebar-slots.test.ts:18,119` 同批删）、`./client-ui/sidebar`
    出口、`sidebar/` 目录、`SIDEBAR_SHADOW_RETIRED` **翻 true**（不删开关本身）。
  - 迁移 spec `e2e-sidebar-anchor-migration` **独占**：`e2e/support/anchors.ts` 的
    `sidebarOf` / `SIDEBAR_ANY` / `SIDEBAR_SKELETON`（`anchors.ts:85-89`）与 23 个
    skip 态 e2e 的逐文件撤 skip——本 spec 不动这些锚与 skip 行（AC 已载）。
  - `FORGE_HEALTH_SLOT_KEYS`（`apps/web/src/client-plugin/plugin.ts:624`）保留
    `sidebar.workspaces` 键（官方直渲仍占洞），本 spec 只改 `:904-905` 注记与看门基线。

## 6. 装配点 file:line 汇总

| 装配/摘除点 | 锚 |
|---|---|
| sidebar-face 摘除 | `plugins/project/ui/index.ts:188`（import）、`:370-378`（try 块） |
| directoryFlow 缝注册 | `plugins/project/ui/index.ts` apply（:373-378 退役原位）；声明缝 = 官方 children（`ui-workspace/src/client/index.ts:380-395`） |
| 语言包注册 | `plugins/project/ui/index.ts` apply 新 try 块；inject 边已在 `:248` |
| 事件订阅 | `plugins/project/host/index.ts` 插件体 apply（`ctx.on`）；inject 门 `:516` |
| core 就绪门 | `packages/core/src/index.ts:153`（快照改可空）、`:223`（inject 不动）；`project-service.ts:70`（deps 签名）、`:859+`（reconcileAtStartup 门）、`:930-975`（拆径） |
| 插件 standalone 对账 | `plugins/project/host/assembly/projects-port.ts:105-111`（补 emitDiag）；`projects/reconcile.ts:82-85`（删行语义） |
| 出口表 | `plugins/project/package.json:39-42`（删旧）/新增 workspaces-snapshot 项 |
| 壳消费改接 | `apps/web/src/workbench/anchored-projects.tsx:10-15`、`ShellHost.tsx:384`、`anchored-projects.test.tsx:17`、`views/sidebar/`（品牌 css 迁入） |
