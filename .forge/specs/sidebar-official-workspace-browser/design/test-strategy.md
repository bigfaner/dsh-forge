# 测试策略：左栏官方 WorkspaceBrowser 直渲（sidebar-official-workspace-browser）

> 测试方案层产物（test-master）：分层选型 / 夹具方案 / 结构与契约 pin / e2e / 执行顺序与预算。不撰写任何具体测试产物。
> 输入：spec.md §3.1 行为契约表 + Goal 1–5 AC；`docs/conventions/testing/core.md`；AGENTS §1.8 / §4。

## 0. 替身位置声明（铁律）

- **全部替身只落测试目录**：缝组件夹具、observable fake、RPC 工厂 fake、语言包 fake ClientContext、registry 桩（`packages/core/src/testutil/registry-stub` 既有）、事件载荷夹具——一律在 `plugins/project/ui/**/*.test.tsx`、`packages/core/src/**/*.test.ts`、`plugins/project/host/**/*.test.ts`、`tests/{structure,contract}/` 内。
- **正式装配组合根零测试痕迹**：`plugins/project/ui/index.ts`、`plugins/project/host/index.ts`、`packages/core/src/index.ts`、壳 `plugin.ts` 不接受任何测试配置开关；注册时序、inject 声明按生产形态装配。
- **e2e 进程外只经公开接口驱动**：真机用 plugin-manager 正式安装包（AGENTS §1.8），无进程内替身；`SIDEBAR_SHADOW_RETIRED` 是 e2e 执行树内的迁移期 skip 开关，非产品替身，随退役提交翻 true 后由迁移 spec 删除。
- 替身清单与 code-master 接口清单一一对应：缝组件的 `makeClient`/workspaces observable 注入缝、core `ProjectServiceDeps.registry` 可空化、host 半场 `ctx.on` 事件缝——后文夹具形态即按这些缝落位。

## 1. 分层选型（AC → 层，与 Goal 5 映射表对照）

判别锚 = 装配位置。产品侧行为全部可在测试进程内组装验证 → 单元/集成为主体；「真实装配链 + 官方件实机形态」才升 e2e；结构纪律归结构 pin；跨包契约归契约测试。

| AC（Goal） | 验证点 | 层 | 与 Goal 5 表一致? |
|---|---|---|---|
| G1 零 registerSidebarFace（B1 结构半） | `plugins/project/ui/index.ts` 源码零引用 | 结构 pin（web-shell 改锚） | ✅ |
| G1 sidebar/ 目录退役 | 目录不存在 | 结构 pin（新文件，见 §3） | ✅（spec 归结构测试） |
| G1 `./client-ui/sidebar` 出口退役 | package.json exports 无该键 | 结构 pin | ✅ |
| G1 渲染树零残留 `.dswf-sidebar-` | 真实装配 DOM 无该前缀 class（品牌件白名单） | e2e（web-shell） | ✅（进程内组装无官方装配链，不落单测） |
| G1 迁出件在场 + 深路径改址 | 新出口可 import、消费方单测绿、路径 pin 改锚 | 单元（anchored-projects.test.tsx / hero-picker-face / self-anchor）+ 结构 pin（default-client-pin 改锚） | ✅ |
| G1 滚动/几何对齐（B2） | 长列表滚动 / rail 折叠 / 树缩进 | e2e（p1mvp/sidebar-view-align 重建） | ✅（逐位对照判据降级问题见开放问题 5） |
| G1 官方能力走查 | groupBy 菜单 / 行菜单 / Cmd+O / 拖拽 | e2e（web-shell） | ✅ |
| G1 SIDEBAR_SHADOW_RETIRED 翻 true | e2e 全量零 fail（skip 23 除外） | e2e 合入门 | ✅ |
| G1 升版漂移面 7 项 | 官方契约锚定 | 契约 pin（pin-03 改锚 + 新锚定测试） | ✅ |
| G1 pin-15 处置 | 规则删或留 + 条目同步 | 契约 pin | ✅ |
| G2 priority===-100 + entries>0（B3） | 注册参数 + 账本语义 | 单元（缝组件单测 + keyed-section 既有语义） | ⚠️ 半一致：B3 的「入口激活」半边（「+」/Cmd+O 可点）只在真实装配可观察 → 应由 web-shell e2e 承载，Goal 5 表只列了单测半边 |
| G2 open 上升沿 / Modal（B4） | 缝组件行为 | 单元（createRoot 夹具） | ✅ |
| G2 busy 禁提交（B7） | busy 透传 → disabled 面 | 单元 | ✅ |
| G2 注册时序（B5 单测半） | onPicked 时 register 未调 → 快照 ready 后调 | 单元（createRoot + observable fake） | ✅ |
| G2 幂等归并（B5 集成半） | 已注册路径 → 行归并、零重复 | 集成（测试进程内组装缝组件 + 真实 keyed-section + fake 官方面） | ✅ |
| G2 B6a/B6b/B6c | 三条失败路径 | 单元 | ✅ |
| G2 hero 缝零改动 | 既有 hero 单测绿 | 单元（存量，不改） | ✅ |
| G3 17 键覆盖 + 2 键 fallback 回落 | 注册值逐键断言 | 单元（语言包 fake ClientContext） | ✅ |
| G3 覆盖表 == 官方 zh「工作区」键集合 | 官方字典对照 | 契约 pin（读官方包，见 §3） | ✅ |
| G3 零 setLocale | 注册流程 spy + 源码零引用 | 单元 + 结构 pin | ✅ |
| G3 自动生效 / 已存偏好 / 卸载安全 | detectBrowserLocale 链 + disposer | 单元（node 环境 stubGlobal） | ✅ |
| G4 事件过滤（table≠''）+ 载荷形状 | 官方 DomainChanged 载荷喂入 | 契约（载荷形状 pin）+ 单元（handler 过滤） | ✅ |
| G4 删行 + emitDiag（B8） | handler 行为 | 单元（事件 handler） | ✅ |
| G4 就绪门 B9a / 对账反转 B9 / 拆径 / relink B14 | core 语义 | 单元（reconcile-queries.test.ts，setup() 可选参数） | ✅ |
| G4 standalone 兜底同步 | 插件侧语义 | 单元（host reconcile.test.ts 改锚） | ✅ |
| G4 改名双向同步 B10/B11 | 快照基线 / 回声抑制 / 真实改名 | 集成（三条，见 §2e） | ✅ |
| G4 B12 / B13 | fail-soft / 交错收敛 | 单元 | ✅ |
| G1 B1 呈现半（官方直渲在场） | 官方 WorkspaceBrowser 锚在场 | e2e（web-shell） | ✅ |

**不一致处汇总**（两处，均为补缺口非改锚）：
1. **B3 拆半落层**：Goal 5 表把 B3 整条归「缝组件单测」，但「入口激活」（官方「+」/Cmd+O/菜单 Add 可点）由官方 `directoryFlowAvailable = entries>0` 在真实装配中驱动，单测只能断言「我们的注册使 entries 含产品条目」；激活半边由 web-shell e2e 能力走查条目承载——建议 Goal 5 表 B3 行改为「缝组件单测 + web-shell e2e」。
2. **B2 逐位对照判据与 e2e 断言锚纪律冲突**：`docs/conventions/testing/core.md` 禁视觉坐标断言；spec 自己也定「截图归档 walkthrough/ 为人工旁证、不作判据」。建议 e2e 只断结构锚（官方滚动容器在场、滚动到底可达、缩进层级存在），「逐位零偏差」降为人工对照旁证——开放问题 5 提请 spec 侧裁决。

## 2. 夹具方案（逐个形态，不落代码）

### (a) 缝组件 createRoot 夹具（Goal 2 主体）

模板 = `plugins/project/ui/sidebar/use-forge-projects-mount-race.test.tsx`（`@vitest-environment happy-dom` + `createRoot` + `act` + flush 微任务排空）+ `sidebar-slot-flow-host.test.tsx` 的 SnapshotSource fake 先例。形态：

- **owner props 手传**：直接以 props 形态传 `{open, busy, onPicked, onCancel, onError}` 给缝组件——不经官方 slots 装配，owner 契约形状由官方 `DirectoryFlowOwnerProps` 类型钉住。
- **observable fake（`ctx.workspaces.list` 替身）**：测试树内新写最小 observable——`{ subscribe(cb): () => void }`，夹具持有 `emit(snapshot)` 控制器，按 `WorkspaceSnapshot` 形状（`{items, state, phase}`，行含 `path/title`）发快照。注入缝 = spec 既裁的 factory/闭包缝（`makeClient` 同型先例，`use-forge-projects-mount-race.test.tsx:48-55`）；**缝组件须把该 observable 经 prop 或工厂参数暴露**——此缝是 code-master 接口清单义务（开放问题 4）。
- **RPC 工厂 fake**：`makeClient: RpcClientFactory` 返回 `{ projects: { register: spy } }`（同型于 mount-race 先例的 `projects.list` fake）——register spy 记录调用时序与入参 `wsPath`。
- **register spy**：`vi.fn()` 形态，断言三段时序——
  1. `onPicked(canonicalPath)` 被夹具（模拟 AddProjectFlow 校验通过）调用时 `register` **未**调用；
  2. fake observable 尚未 `emit({phase:'ready', items:[含 canonical]})` 前 `register` 仍未调用；
  3. emit 快照后（或幂等命中：初始快照即含该 path）`register` 恰调一次且 `wsPath === canonical`。
- **上升沿**：`act` 内两度置 `open=true`（中间复位 false）断言 Modal 承载只触发一次；`open=false` 复位 armed。
- **B6a/B6b/B6c**：校验失败/取消 → onPicked 未调 + register 未调；官方失败 → fake observable 恒不 emit ready + register 未调 + onError 调用数 0；选取失败 → onError 恰一次（owner props 的 onError 由夹具传 spy）。B6b 的「官方 createWorkspace 失败」在单测里 = observable 永不 ready + 官方自弹对话框不在产品面（无断言对象），只需断言 forge 零写入与 onError 静默。

### (b) 语言包 fake ClientContext（Goal 3）

node 环境（不引入 jsdom，spec 测试构造约束），最小面：

- **`configForms`**：可读写偏好 store 的 fake form——`get()`/`set()` 直落夹具内 Map，承载「已存偏好 zh 不命中」「卸载不清偏好」断言。
- **`slots`**：`installLocale`（记录注册的 LocaleDefinition）、`inject('locale')`（触发插件 apply）、`register`（记录 locale 槽登记）。断言经 locale 服务**公开面**读——active 语言、解析值。
- **`remote` 桩**：no-op（插件 inject 'locale' 后官方链所需的最小在场即可）。
- **`ctx.effect`**：照官方 cordis 语义同步执行回调（fake 即直调）。
- **`ctx.emit` spy**：`vi.fn()`——承载 `locale/change` 事件发布断言（自动生效链）。
- **全局 stub 放置**：`vi.stubGlobal('window', {})` 与 `vi.stubGlobal('navigator', { languages: ['zh-CN'] })` 在**用例内**按场景设置（三条用例各异的 languages 表/偏好态），**`afterEach` 里 `vi.unstubAllGlobals()` 还原**——不放 beforeEach 预置，避免跨用例串态；整文件不进 happy-dom 项目。
- 用例面：①17 键逐键注册值 + 抽 2 未覆盖键回落官方 zh；②浏览器 zh-CN 无偏好 → active==='zh-CN'；已存 zh → 仍 'zh'；③disposer 后 active==='zh' 且偏好字段未写 + setLocale spy 零调用（①②文件级共享，③同文件独立 describe）。

### (c) core `setup()` 可选参数 + requireRegistry 收窄

- `reconcile-queries.test.ts:42-50` 的 `setup()` 加 `opts?: { registry?: false }`：缺省注入 `StubRegistry`（现状不变，存量用例零改）；传 `{registry:false}` 时 `ProjectServiceDeps.registry` 传 `undefined`——承载 B9a「缺席 → 不执行/零删行/emitDiag warn/空报告」。
- **「缺席即抛」用例**：取决于 `requireRegistry(deps)` 的实现形态——若收窄函数运行期 `undefined` 即 throw，则**应补一条**注册径用例（如 `isRefHealthy` 路径）断言缺席时抛错/不静默续行，钉住收窄语义防回归；若收窄纯靠 TS 类型断言（运行期无守卫），类型门已兜住、无需运行期用例。**倾向补一条**（运行期守卫更稳，代价一条用例）——开放问题 6 待 code-master 定实现形态后裁决。
- 改锚用例清单（spec Goal 5 已列）：`:124-125`（AC2 重建）与 `:263`（AC5）改「找不回 → 删行 + emitDiag 留痕整行」；新增「mergeSameAnchorProject / attachExistingRow 路径仍归并」（`:576`/`:632` 拆径）+ relink 后 rename 端被调（B14）。

### (d) 事件 handler 载荷夹具（Goal 4）

- 载荷 = 官方 `DomainChanged` 形状：`{ domain: 'workspace', table: 'workspaces', key: <id>, operation: 'put'|'deleted', value?: {...} }`（无旧值；**全局写 table 为 ''**）——按 spec 升版漂移面要求，该形状先落契约 pin（§3），handler 单测消费同一形状常量（形状常量定义在测试树内，与契约测试同源字面量，一处改两处红）。
- handler 单测夹具：fake `ctx.on`（记录订阅 + 允许夹具投递事件）+ fake projects 仓储（mem 库先例，host reconcile.test.ts 的 `mem()` 同型）+ emitDiag 收集器。用例：table='' 过滤 / deleted → 删行 + 留痕 / put 回声双门 / getRow undefined 已收敛 / 善后抛错 fail-soft / 「失败 → 下次启动对账收敛同一终态」（复用 reconcile-queries 夹具链）。

### (e) 改名双向同步三条集成测试

集成层（`*.integration.test.ts` 落 `plugins/project/host/projects/` 源码树内，组合根在测试侧组装真实同步模块 + fake 官方面）：

1. **首启快照为空不误写**：构造 = 订阅建立时 `registry.list()` 全量作基线（fake registry 返回 title A）；随后 put 事件 title=A（=快照）→ 断言零 SQL 回写、零 emitDiag 回写留痕。
2. **alignWorkspaceTitle 回声不回写**：构造 = forge 侧经门 2 改 title B（快照与 projects.name 同步为 B）；put 事件 title=B（=projects.name）→ 双门第二门拦住，断言零回写。此用例同时钉「forge 侧三写者经门 2 拦回声」既有链不回归。
3. **真实官方改名回写一次**：构造 = 基线 title=A、projects.name=A；fake registry `setTitle` 模拟官方改名 → put 事件 title=C（≠快照 ≠name）→ 断言直写 SQL 回写恰一次、projects.name===C、自持快照同步为 C。
- 快照基线与回声门全部经 fake registry 的 `list()/setTitle` 面（测试进程内，接口级 fake 合法——core.md 集成层允许）；真实 mem 库承载 projects 行读写。

## 3. 结构测试与契约 pin

### 结构测试落点（`tests/structure/`，structure 项目）

- **新文件 `tests/structure/d44-sidebar-official-retirement.test.ts`**（承接 spec 内分散的四条退役断言，一文件一主题）：
  1. `plugins/project/ui/sidebar/` 目录不存在；
  2. `plugins/project/package.json` exports 不含 `./client-ui/sidebar`，含 `./client-ui/workspaces-snapshot`；
  3. `plugins/project/ui/index.ts` 源码零 `registerSidebarFace` 引用（壳 `apps/web/src/client-plugin/plugin.ts` 同断言面）；
  4. `plugins/project/` 源码零 `setLocale` 引用（Goal 3 结构半）；
  5. 深路径 pin：`default-client-pin.test.ts` 迁来本文件或原文件改锚——`workspaces-snapshot/use-forge-projects.ts` 路径逐字 pin。
- **存量改/删**（spec §3 测试联动清单，随退役同批）：`d30-native-title-retirement.test.ts:123,165` 扫描条目删、`d42-session-row-actions.test.ts:28` 改、`web-shell.test.ts:587` 与壳 `plugin.test.ts:446` 负断言改/删、`no-bare-truthy-assertions.test.ts:84` 基线摘条目。

### pin-03 改锚形态

`tests/contract/pin-03-sidebar-slots.test.ts`：删产品常量 import（`:18`）与常量值断言（`:119`）；`:55-60` 洞声明断言改锚为官方 `dsh-client-ui-sidebar` 契约——**形态 = import 官方包**（apps/web 已 pin 0.2.2-rc.5，contract 项目可解析同版本），import 槽声明对象断言 `'sidebar.workspaces'` `{kind:'single', scope:'root', inject}` 与 `'sidebar.workspaces.directoryFlow'` `{kind:'single', owner}` 形状。若官方槽声明常量未被包导出（只在 client bundle 内），降级为**读文件 pin**（`require.resolve` 定位 + 文本断言），并在台账注记降级原因（开放问题 2）。

### 覆盖表契约测试（官方 zh 字典键集合 == 覆盖表 16 键）

- 新文件建议 `tests/contract/pin-16-workspace-locale-coverage.test.ts`。
- 读官方字典优先级：**import 官方包**（`@deepseek-ai/dsh-client-locale` 若导出 zh catalog/字典面）> **读文件**（`require.resolve('@deepseek-ai/dsh-client-locale')` 定位 zh 字典文件 + 解析键集合）。判据：凡包存在可 import 的稳定导出即用 import（版本解析随 lockfile，升版即自然重核）；仅当字典内嵌 bundle 未导出才读文件，读文件形态须同时 pin 文件相对路径（升版漂移即红，符合台账语义）。键集合断言 = 「官方 zh 中含『工作区』字样的 workspace NS 键集合 === 覆盖表 16 键集合」+ `common.workspace.defaultName` 在场。
- pin-15：`pin-15-wco-shell-compensation.test.ts:186` 条目随重核裁决同步——删规则则删条目；保留则条目原地保留并在台账归档两态偏差截图路径（截图落 `walkthrough/`，人工旁证）。

## 4. e2e

### 三个重建 spec 锚与断言草案

| spec | 锚 | 断言草案（全部稳定 data 属性/角色锚 + 状态后效） |
|---|---|---|
| `web-shell.spec.ts:69` | 官方 WorkspaceBrowser 区锚在场（官方 `.regionArea`/官方 data 锚） | ①区锚在场；②DOM 无 `.dswf-sidebar-` 前缀 class（白名单 `brand-mark`/`brand-name`）；③能力走查：groupBy 菜单开且含「按目录树」（经语言包覆盖后文案）、行菜单含重命名/置顶/归档、Cmd/Ctrl+O 开搜索（对话框锚出现为后效）、拖拽触发排序（列表序变化为后效）；④添加入口：「+」可点（B3 激活半边）→ Modal 承载 AddProjectFlow（`[data-dswf-ap]` 锚）→ 完成后官方列表新增行 + projects 侧注册（hero picker 锚可见新行为后效） |
| `sidebar-loop-tri-state-1-6` | 官方列表三态 | 空态（官方空态锚）→ 有行（官方行锚 + forge 行归并后 hero 锚一致）→ 删除（官方删除 → 行消失 + forge 行同步消失——B8 真机端际半边） |
| `p1mvp/sidebar-view-align` | 官方滚动容器/缩进结构锚 | 长列表滚动到底可达（滚动位置后效）、rail 折叠两态切换（宽度/折叠锚后效）、树视图缩进层级存在；截图归档 `walkthrough/` 人工对照 |

### `SIDEBAR_SHADOW_RETIRED=true` 合入门执行方式

- 退役提交**同批**翻 `e2e/support/anchors.ts` 常量为 true；23 个影子锚 spec 经既有 `test.skip(SIDEBAR_SHADOW_RETIRED, …)` 转 skip 态（原因注记指向迁移 spec）。
- 执行 = 本地一次全量 `pnpm test:e2e`（readinessGate 承载单实例锁与就绪），口径「全量零 fail、skip 23 个除外」，skip 计数与清单落 `e2e/SMOKE-LEDGER.md`；该门属收口面，不进 PR 门禁。全量 e2e 每轮只跑这一次，开发期定位单 spec + --grep。

### 真机取证顺序（AGENTS §1.8）

1. 打包（离手门通过）→ plugin-manager 正式安装进 `dsh --profile web` 宿主；
2. **先廉价校验**：manifest 版本双校验（详情页 + bundle 特有标记）+ 装配日志确认插件 apply——版本不符立即停；
3. 再做大取证：e2e 三 spec 整跑 + 人工走查（能力清单、B2 逐位对照截图归档 walkthrough/）；
4. 侵入操作（CDP 重启/重装）前 `Get-Process` 核对进程清单，完成后恢复原状。

## 5. 执行顺序与预算

```mermaid
flowchart LR
    A["①结构 pin + 契约 pin 改锚<br/>（退役面语义先钉，秒级）"] --> B["②单元：缝组件 / 语言包 / 事件 handler / reconcile-queries / host reconcile<br/>（主体，毫秒-秒级）"]
    B --> C["③集成：幂等归并 + 改名双向三条<br/>（进程内组装，秒级）"]
    C --> D["④e2e 三 spec 定向整跑<br/>（分钟级）"]
    D --> E["⑤退役提交翻开关 → 全量 vitest 基线 + e2e 合入门"]
```

- **先廉价后昂贵**：每个 Goal 内先落单元/契约/结构（①②可与 coding 交错，改动面=执行面定向跑），集成③在缝组件稳定后落，e2e④只在单 spec 收敛后整跑。
- **全量单测基线一次的时点**：两处——(a) 容器循环开跑时主会话先跑一次全量单元/集成基线记入 test-baseline.md（AGENTS §4 既有义务，先于本 spec 第一个 coding 任务）；(b) 退役提交（翻 SIDEBAR_SHADOW_RETIRED）后跑一次受影响清单全量（spec Goal 5 清单）+ e2e 合入门——此为收口面第二次也是最后一次全量。
- **预算配比**（用例数估算）：单元 ~60%（缝组件 8–10 条、语言包 4–5 条、事件 handler 6–7 条、reconcile-queries 改锚+新增 5–6 条、host reconcile 1–2 条）、结构/契约 ~15%（d44 新文件 + pin-03/pin-15/pin-16 改锚）、集成 ~15%（4 条）、e2e ~10%（三重建 spec 内 8–12 用例）。高频回归面全部落在快层；慢层只收真实装配链（官方直渲形态、真机安装、端际删除联动）。

## 开放问题

1. **官方 zh 字典读取形态**：`@deepseek-ai/dsh-client-locale` 是否导出可 import 的 zh 字典面？未导出则 pin-16 降级为读文件 + 路径 pin——需一次 probe 确认（顺带核销 addLanguage 链重核销点）。
2. **pin-03 官方锚 import 可行性**：官方槽声明常量是否在 `dsh-client-ui-sidebar` 包导出面（import 是否触发 client 侧副作用依赖）？不可 import 同样降级读文件。
3. **B3 入口激活半边的落层**（§1 不一致 1）：建议 Goal 5 表 B3 行改「缝组件单测 + web-shell e2e」，待 spec 侧确认。
4. **workspaces observable 注入缝的接口归属**：spec 裁「经闭包消费」（slot register 选项内），但单测需 factory/prop 缝（`makeClient` 同型）——需 code-master 在接口清单中显式声明该缝形态（prop 注入不进正式装配路径即可满足替身铁律）。
5. **B2「逐位零偏差」判据**与 e2e 禁视觉坐标断言冲突（§1 不一致 2）：建议判据降为结构锚断言 + 人工截图旁证，提请 spec 侧裁决改写。
6. **requireRegistry 缺席即抛**：实现形态（运行期 throw vs TS 类型收窄）由 code-master 定；若运行期守卫，按 §2c 补一条「注册径缺席即抛」用例。
7. **官方 ui-workspace/ui-slots/ui-renderer 三包版本差异**（spec 已列为升版重核销点）：三包在 apps/web pin 下的实际形态影响 pin-03 import 的解析版本——probe 1 一并核实。
