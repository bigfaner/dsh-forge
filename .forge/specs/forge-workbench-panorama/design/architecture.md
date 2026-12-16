# Forge 工作台 M2 · 结构与边界设计（architecture）

> 读者：M2 实现者。设计正本 `specs/forge-workbench-business-page/design/*.md` 定视觉与交互；本文定模块划分、依赖方向、读面装配与分层边界，两者冲突时以 spec.md 方案节与本文共同裁决、视觉细节归设计正本。
> 基准：AGENTS.md §1（插件只依赖 lib、复用官方机械、显式类型化、可选服务取法）、M1 已交付的 `plugins/forge/ui/workbench/{skeleton,layout,page,atomic}`、`lints/lint-imports.mjs` 现有四条 workbench 规则。

## 1. 目录与模块清单

```
plugins/forge/ui/workbench/
  skeleton/                    M1 不动（插槽类型单源 slots.ts；仅 entry.tsx 可引 page/）
  layout/                      M1 不动（WorkbenchFrame / 页级覆盖层 WorkbenchOverlay / styles / topbar）
  atomic/                      M1 已补齐 spec 所列四件（block-header / select-dropdown+multi-select-state /
                               scrollable-list / search-input）及 status-chip / status-dot / icons；
                               本期仅按实现需要补官方缺件，登记 ownership.md，禁令不变
  page/                        页面装配与读面装配（本期主改造面，见 §3）
    index.tsx                  装配入口：把 data 层产出的句柄作为 props 注入各插槽分段（现状聚合结构不变）
    header.tsx                 面包屑改造：三级胶囊 + Tooltip + 仅可达目录复制（D13 句柄经 props）
    main.tsx                   主区三行块位：装四块（<900px 堆叠由 layout/arrange 承载，不变）
    page-views.tsx             概览 / Spec 详情两页装配（替换 M1 占位）
    overlay.tsx                浮层栈：任务弹窗 + 四个详情浮层 + M3 预留位（见 §7）
    session.tsx                不动
    data/                      读面装配层（新增，唯一可触 Typert remote 的 workbench 目录）
      faces.ts                 各块读面句柄接口（blocks 只认接口不认实现）
      remote.ts                Typert typed face 透传（调用方供型）+ 新读端点方法签名
      presence.ts              服务在场性现查（不缓存）+ forge-workbench.service-unavailable 发射点
      follow.ts                forgeSpecs.follow / forgeTasks.follow 按项目重建订阅
      guard.ts                 请求序号守卫（快照重取与流事件共用）
      diag.ts                  诊断发射面装配（UI 侧经 props 注入，禁 console）
  blocks/                      业务组件（按数据来源域分目录；只由 atomic + 官方件拼装，读面走 props）
    roadmap/                   Roadmap 全景块（含里程碑卡横排；详情/里程碑打开动作回调上抛）
    specs/                     Spec 列表块（行尾「任务」按钮回调上抛）
    attention/                 需关注块 + 三域子区块 tasks/ bugs/ flows/（单域独立降级）
    bugs/                      缺陷块（左列表 + 右统计栏 + 筛选）
    spec-detail/               Spec 详情三卡：basic/（基本信息+文档树） goals-tasks/（三视图，被任务弹窗复用） review/（复盘）
    shared/                    跨块纯投影（筛选条数格式、排序终态垫底等纯函数；块间禁互引的泄压口）
  detail/                      浮层组件（只收属性与回调，不引 blocks/）
    modal-shell.tsx            统一 Modal 外壳：1120px 上限、顶层豁免 backdrop blur、
                               Modal.onKeyDownCapture Esc 键序捕获缝、焦点恢复（M3 复用）
    roadmap-detail/            Roadmap 详情浮层（承载连线）
    milestone-detail/          里程碑详情浮层（判据对齐连线）
    bug-detail/                缺陷详情浮层
    task-detail/               任务详情浮层正文 + Modal（AC 连线行内展开与 DAG/泳道点击共用同一正文）
```

各目录职责一句话：

- `page/`：唯一装配面——取数、在场性、订阅、竞态守卫、浮层栈、句柄注入都在这里；不做视觉。
- `blocks/`：纯展示 + 交互上抛；每个块组件的 props = 读面句柄接口 + 回调 + 本块筛选状态由 page 托管下传。
- `detail/`：可独立装配的浮层；被 `page/overlay` 装配，正文组件可被 `blocks/` 复用（方向见 §2）。
- `atomic/`：官方缺件补位，禁一切业务与数据。

## 2. 依赖方向

```mermaid
flowchart TB
  SK[skeleton/ slots.ts] -->|entry.tsx 仅此一条| PG[page/]
  PG --> BL[blocks/]
  PG --> DT[detail/]
  BL --> DT
  BL --> AT[atomic/]
  DT --> AT
  BL --> SH[blocks/shared/]
  PG --> LY[layout/]
  AT --> LIBUI["@dsh-forge/lib-ui（components 等）"]
  BL --> LIBAPI["@dsh-forge/lib-api（labels / dto 类型）"]
  DT --> LIBAPI
  PG --> LIBUI
  PG --> RPC["lib-ui/rpc-core + forge-remote-namespaces（typed remote face）"]
  BL -.禁.-> RPC
  BL -.禁.-> PG
  DT -.禁.-> BL
  BLA[blocks/A] -.禁.-> BLB[blocks/B]
  LYT[lib/ui /task-layout<br/>layoutDag · swimColumnsOf] --> BL
  LYT --> PRJ[plugins/project task-tab]
```

- **page → blocks/detail**：装配单向；blocks/detail 对 page 零感知。
- **blocks → detail**：任务详情正文放 `detail/task-detail/`，AC 连线行内展开（`blocks/spec-detail/goals-tasks`）与浮层复用同一正文，故 blocks 可引 detail；反向 detail→blocks 禁（spec 明文）。
- **blocks 禁互引**：块间耦合只能经 page 装配或下沉 `blocks/shared/` 纯函数；防止「任务弹窗复用 goals-tasks」这类需求演化成块间随意引用。
- **数据通道只进 page**：`rpc*` 模块（Typert face 构造）只有 `page/data/` 可引；blocks/detail 一律经 props 句柄取数，保证注入缝零替身泄漏进正式装配（spec 可测性节）。

## 3. 读面装配（D3/D4/D5/D8–D11/D13）

### 3.1 DTO 归属：lib/api/dto 单源

新增 host 出参全部落 `lib/api/src/dto/`，host 与 UI 两半共用，插件只依赖 lib 铁律不受影响：

| DTO | 落点 | 承载 |
|---|---|---|
| 缺陷筛选入参、`BugChainPage`（按链根分页整链随根）、三面板统计出参、`source` 字段 | `dto/bugs.ts` | D3/D9 |
| `MilestoneSpecLink`（里程碑所挂 Spec 直接关联） | `dto/forge.ts` | D10 |
| `SpecDocEntry`（关联文档清单 + 磁盘存在性） | `dto/forge.ts` | D11 |
| 判据对齐出参（对齐对/未承载/未覆盖判定结果） | `dto/forge.ts` | D4 |
| 复盘时间线归并条目、检查点 marks + 四项硬指标出参 | `dto/forge.ts` | D5/D8 |
| `DirReachability`（可达 / 悬空 / 不可达异常） | `dto/project.ts` | D13 |

理由：DTO 与既有 TaskCard/TaskGraphEdge 同源同库；判据对齐与硬指标的**算法本体**留在各插件 host（task-loop 的 `ac-match.ts` / `metrics.ts`），lib 只放出参形状——口径单源在算法方，DTO 只描述传输面，避免把规则复制进 lib。

### 3.2 Typert remote 透传：调用方供型

- `page/data/remote.ts` 用 `@dsh-forge/lib-ui/rpc-core` 的 `createForgeRpcCore<Face>` / `typedNamespaceFaceOf` 调用方供型声明新端点方法签名（对齐 §1.12 在册例外收窄后的现役模式），不出新传输层、不动 `forge-remote-namespaces` 冻结面。
- 每个新读端点 = `remote.ts` 里的一个 typed 方法包装：入参出参直指 §3.1 的 DTO；`forgeSpecs` / `forgeTasks` / `forgeBugs` / `forgeDirs` 各族缺席（face 为 undefined）时包装函数不发起调用、返回降级信号（见 §6）。
- 缺陷聚合、判据对齐、时间线归并、统计面板全在 host 端点内完成（服务端承载 Hard Rule），`page/data` 只透传，前端禁全量拉取本地过滤。

### 3.3 句柄形状：props 注入业务组件

`faces.ts` 按块定义只读句柄接口，blocks 组件签名只收接口：

```ts
export interface BugsBlockFace {
  readonly page: (q: BugQuery) => Promise<BugChainPage>   // 筛选/链根分页/统计一次端点承载或拆两个方法，按 host 实现定
  readonly ready: boolean                                  // 该次调用点现查结果，缺席 false
}
export interface SpecDetailFace {
  readonly spec: (slug: string) => Promise<SpecDetailDto>
  readonly docs: (slug: string) => Promise<readonly SpecDocEntry[]>
  readonly milestoneLinks: (milestoneId: string) => Promise<readonly MilestoneSpecLink[]>
  readonly acAlign: (input: AcAlignQuery) => Promise<AcAlignResult>
  readonly review: (execUnit: string) => Promise<ReviewTimelineDto>
}
export interface WorkbenchDiagFace { emit(event: string, level: DiagLevel, note?: string): void }
export interface DocOpenFace { open(path: string): void }          // D6 注入缝
export interface SessionSummaryFace { summary(id: string): Promise<SessionSummary | undefined> } // D12
export interface DirProbeFace { probe(projectId: string): Promise<readonly DirReachability[]> }   // D13
```

- 理由：spec 可测性节要求「各域业务组件通过 props 接收读面句柄接口；服务在场性现查与诊断发射收敛在页面装配层」。句柄按块切分（不做一个大 face），单块降级粒度才成立。
- D6/D12/D13 同样先以接口位入 `faces.ts`，实现前核销官方机械（文档页签通道、官方会话封装、目录探测读面）。

### 3.4 在场性现查：位置与纪律

- **唯一位置 = `page/data/presence.ts`**：每次句柄方法调用点现查（`typedNamespaceFaceOf` 返回 undefined 即缺席），**禁止 memoize**（AGENTS §1.6；dsh 一切皆插件可中途装卸）。
- `ready` 不是缓存的状态位：每次调用重新求值后随结果返回；blocks 渲染的降级态由 page 经 props 下发的当次结果 + 失败回调决定。
- 工作台自身服务取法不受影响：`desktopWorkbenches` 注册链沿用 M1 裁决——`ctx.inject(['desktopWorkbenches'], scoped => scoped.desktopWorkbenches)` 子 fiber 具名直读（M1 判例 bug 29a7ab8e），本节现查针对的是跨插件**读端点**（Typert remote 面）。

### 3.5 订阅按项目重建

- `page/data/follow.ts`：`forgeSpecs.follow` / `forgeTasks.follow` 订阅以当前 `projectId` 为键——切换项目即 `unsubscribe()` 旧流、重建新订阅；订阅生命周期挂 `active`（非激活断开、重连后拉最新快照 + 冻结覆盖层，spec 刷新模式节）。
- 流事件与快照重取共用 `guard.ts` 请求序号守卫：事件入队前比对当前项目代次与序号，过时作废，杜绝串台。
- 缺陷 / 复盘 / 详情浮层不订阅，走快照读 + 筛选后重取，同样过守卫。

## 4. `layoutDag` / `swimColumnsOf` 上提（D14）

- **落点：`lib/ui` 新子路径 `/task-layout`**（`lib/ui/src/task-layout.ts`，package.json exports 增 `./task-layout`）：
  - `layoutDag` + 全部 `DAG_*` 常量 + `DagLayout*` 类型整体平移，源文件头注释随迁；
  - `swimColumnsOf` + `SwimColumn` 上提时把列序参数化：`swimColumnsOf(cards, statuses: readonly TaskStatus[])`。
- **理由**：
  - lib-ui 现有纪律是零运行时依赖（lib-api 仅 devDependencies 类型面）；`swimColumnsOf` 原实现引用运行时常量 `TASK_STATUSES`（lib-api/labels），参数化后上提不引入 lib-ui → lib-api 运行时依赖，调用方一行 `TASK_STATUSES` 即还原语义。
  - 否决新建 `lib/task-layout` 包：两个纯函数不值一个包，能被现有边界承载的不新划模块；否则决把 `TASK_STATUSES` 复制进 lib/ui。
- **对 plugins/project 的影响面**：
  - `task-tab/dag-layout.ts` 改为从 `@dsh-forge/lib-ui/task-layout` re-export（保留原 import 路径，task-tab 内部与既有测试零改动）；`task-tab-model.ts` 的 `swimColumnsOf` 同法薄包装（传入 `TASK_STATUSES`）。
  - **行为零变化保证**：纯搬运 + re-export，不改任何算法与常量值；既有 `dag-layout.test.ts` / `task-tab-model.test.ts` 不改 import 路径直接跑通即证明——原路径测试经 re-export 命中同一实现，两处消费（project 总览退役前 + 工作台）共用一份防布局漂移（D14 本意）。
  - 工作台侧 `blocks/spec-detail/goals-tasks` 的 DAG / 泳道视图直接引 `@dsh-forge/lib-ui/task-layout`，几何刻度 190×72 / 14 / 40 按现值（dsw-raw 豁免随 M2 登记 DESIGN.md）。

## 5. lint 落点（`lints/lint-imports.mjs` 修改——受保护文件，改前经用户批准）

M1 已把 `blocks/`、`detail/` 作为被禁目标先行入规则（`WB_BUSINESS_DIRS`）；M2 落地它们自身禁令与负样例：

| 目录 | 禁止 import | 允许 import |
|---|---|---|
| `atomic/`（现状不变） | rpc*、business、page、layout、skeleton、其它插件 | lib-*、官方包 |
| `blocks/` | rpc*（数据通道模块）、page/、layout/、skeleton/、跨 blocks 子目录互引 | detail/、atomic/、blocks/shared/ 同子目录内部、lib-* |
| `detail/` | rpc*、blocks/、page/、layout/、skeleton/、其它插件 | atomic/、lib-* |
| `page/`（现状不变） | 其它插件（铁律已覆盖）；它是唯一可引 rpc* / blocks / detail / layout 的层 | 全部 workbench 目录 + lib-* |
| `skeleton/`（现状不变） | 除 entry.tsx→page 外全部 | slots 类型 type-only |
| 全域（现状不变） | window.innerWidth / matchMedia / resize 监听 | — |

- 跨 blocks 子目录互引：`wbClassifyTarget` 对相对路径已解析段序，加「当前文件属 `blocks/<a>/` 且目标含 `blocks/<b>/` 且 a≠b」判定即可，共享代码必须显式放 `blocks/shared/`。
- 负样例（`selftest` 接入）：blocks 引 rpc 模块、blocks 互引、detail 引 blocks、blocks 引 page 各一条；正样例：blocks→detail/task-detail 正文复用、blocks→shared。
- `blocks/shared/` 不入 `WB_BUSINESS_DIRS` 语义之外的特殊处理——它就是 business 目标，blocks 间唯一合法通道，规则表述为「跨子目录禁引，shared 例外」。

## 6. 四态与降级分层

```mermaid
flowchart TB
  subgraph 页级["M1 页级四态（layout/overlay.tsx WorkbenchOverlay）"]
    P1[loading / empty / error / ready<br/>覆盖整页，冻结既有展示面经覆盖层提示，禁闪空]
  end
  subgraph 块级["M2 块级四态（blocks 内每块）"]
    B1[loading 首取] --> B2[ready]
    B1 --> B3[error：「&lt;块名&gt;暂不可用」+ 重试]
    B1 --> B4[空态：EmptyState + 清除过滤]
  end
  PAGE[page/data 装配层] -->|页级 phase| 页级
  PAGE -->|每块 phase + face + onRetry| 块级
```

- **边界**：
  - 页级覆盖层只承载**整页中间态**——项目快速切换、非激活重连（冻结 + 提示，不闪空）；页级非 ready 时装配层不向块下发取数（gate），块级覆盖层不显示，两层不同时出现。
  - 块级四态承载**单块取数**：服务缺席与读失败 → error 态「<块名>暂不可用」+ 重试；数据为空 → EmptyState（不是覆盖层 error）。块级 error 不影响其余块。
  - 需关注三域独立降级：`blocks/attention/` 三个子区块各收各域 face 与 phase，单域缺席只降级该子区块。
- **发射点**：
  - `forge-workbench.service-unavailable`（warn）：`page/data/presence.ts` 现查缺席处——发现即发射，经 `diag.ts` 装配的诊断发射面（UI 侧经 props 注入 `WorkbenchDiagFace`，禁 console）。
  - `forge-workbench.read-failed`（error）：`page/data/remote.ts` 各方法包装的 catch 处；blocks 不直接发射诊断，失败经回调上抛由 page 统一记。
  - 事件前缀一律 `forge-workbench.*`（register / transition-failed / reorder-failed 随 M3）。

## 7. 给 M3 的接口位（只预留，不做 M3 设计）

1. **浮层栈统一**：`page/overlay.tsx` 以单一栈状态管理浮层（`{ id, kind, level }`），kind 枚举本期含 `task-modal | roadmap | milestone | bug | task-detail`，**预留 `transition` 枚举位**；Esc 逐层关闭、关闭后焦点回触发元素、最顶层豁免 backdrop blur——逻辑全部收在 `detail/modal-shell.tsx`，M3 状态切换弹窗直接以 `transition` kind 入栈复用。
2. **键序捕获缝**：非 dialog 层（下拉、行内展开详情、复盘时间线）的 Esc 先吃由 `modal-shell` 经官方 `Modal.onKeyDownCapture` 统一封装，M3 无需另接。
3. **状态胶囊回调位**：atomic `status-chip` 增可选 prop `onOpenTransition?`（实体标识入参）——M2 全部调用点不传不接线，块内无状态切换逻辑；M3 由 page 在装配处传入实现，块零改动。
4. **诊断事件名**：`forge-workbench.transition-failed` / `reorder-failed` 命名位在 `diag.ts` 注释登记，M3 取用。

明确不做：状态切换弹窗的流程、合法边矩阵、说明文字（M3 设计面）。

## 8. 决策理由汇总

| 决策 | 理由 |
|---|---|
| 读面装配收敛 `page/data/` 单目录 | spec 明文「页面装配或统一取数包装层」承载在场性现查；单目录让「数据通道只进 page」成为一条可 lint 的机械规则 |
| DTO 全落 lib/api/dto，算法留 host | DTO 单源是既有结构；判据对齐/硬指标口径单源在算法文件，复制进 lib 会漂移（D4/D7/D8 同理） |
| 句柄按块切分接口 | 需关注单域降级、单块错误重试的粒度要求；大 face 会让降级态变成整体属性 |
| 任务详情正文放 detail/ 并允许 blocks→detail | 正文三处复用（行内展开 / 浮层 / 任务弹窗内），放 blocks 会造成 detail→blocks 违禁或复制；单向 blocks→detail 是唯一自洽方向 |
| swimColumnsOf 参数化后上提 | 保住 lib-ui 零运行时依赖纪律，不复制 TASK_STATUSES、不新开包 |
| project 侧 re-export 而非改调用点 | 行为零变化的最小影响面；既有测试原路径跑通即搬运正确性的直接证据 |
| blocks 禁互引 + shared 泄压 | 四块数据来源互不相同，互引只会产生偶然耦合；共享纯函数显式集中 |
| 浮层栈与 modal-shell 先行 | 叠层规则（三层、Esc 逐层、blur 豁免、焦点恢复）是 M2 必须实现的交互，M3 只是多一种 kind——边界先立，M3 零重构 |
