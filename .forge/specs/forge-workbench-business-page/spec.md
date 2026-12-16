# Forge 工作台 M1：整页承载（骨架与布局）

## 用例

```mermaid
flowchart LR
  U[开发者] --> A["打开工作台 Forge<br/>（无会话、无工作区）"]
  U --> B["缩放窗口、收展侧栏"]
  U --> C["主动打开 AI 对话"]
  U --> D["遇到加载、空、错误、有数据四态"]
```

## 用户旅程

**一句话**：在 DSH Desktop 里给 Forge 一个名为「Forge」的业务整页，无会话、无工作区时即可打开使用；结构上分骨架层与布局两层；界面组件分原子、业务、布局三类，由页面装配组装。后续换布局只换布局这一侧。

**怎样算做完**：打包产物满足官方工作台开发规范的必须项；Desktop 工作台切换器里出现「Forge」，打开即是占满主内容区的整页；没有工作台服务的宿主上 Forge 其余界面照常。

**意图推断**：new-feature。原 Spec 的主区信息层级归 M2，新建会话归属归 M4，本期只搭壳并定下布局与样式。

**所处位置**：Roadmap `forge-workbench` 的 M1。M2–M4 都建在这两层的上面。

## 方案

### 硬前提

- 工作台机制只存在于 DSH Desktop（私有插件 `dsh-desktop-workbenches`，由安装目录 `resources\dsh-desktop.patch.yml` 无条件插入）。
- dsh web 上没有该服务，也没有承载整页的 `desktop.workbench.frame` 槽：整页不生效，Forge 其余 UI 须零行为差异。
- **包级降级**：`plugins/forge` 是全家桶聚合包，五个成员插件不全时整包拒载，工作台随之缺席。这是既有的聚合守卫行为，本期不改；本期只处理「forge 已装载、工作台服务缺席」这一种降级。

### 规范依据

- 官方工作台开发规范：<https://dshdesktop.com/workbench/docs/development/>，版本 2026-10-27（2026-12-06 在线获取）。
- 设计与拆解时须重新获取该规范全文；在线获取失败才用内置离线副本，并报告失败原因与副本版本。

### 第一层：骨架层（面向 Desktop）

只做下面几件事，不含任何视觉决定：

- **注册**：客户端入口经工作台服务的 `register(descriptor, Component)` 注册业务面板——描述符不带组件，组件是第二实参；名称「Forge」，业务整页模式（`customFrame: true`），注册返回的注销函数交给 `ctx.effect`。每次装配恰好注册一次——宿主的注册表以包名为键，重复注册直接抛错。
- **守卫式访问**：工作台服务可选，不进插件的静态 `inject`（强注入缺席时整个插件静默挂起）；注册放进 `ctx.inject(['desktopWorkbenches'], scoped => …)` 子 fiber，注入边由此声明，回调内按具名服务 `scoped.desktopWorkbenches` 直读——同批启动时提供方 fiber 尚未 active，`ctx.get` 严格模式取不到，子 fiber 会在服务 active 时被重新评估。服务缺席的宿主上子 fiber 保持待定、不注册、不抛错。Forge 五个成员视图的装配不进这个回调：成员视图装配不得排在注入之后，也不得写在它的回调里。
- **宿主属性接入**：组件接收宿主传入的服务、条目、是否激活、原生会话节点，原样向下提供，不做加工。服务经页面装配分发给业务组件，布局层不消费服务；非激活暂停由骨架层执行。
- **会话节点的取值**：只有三种——整页非激活时为空；激活且当前会话归属本工作台时为可见节点；激活但当前会话不归属时为隐藏节点。节点是否可见由宿主决定，骨架层与布局都不自行切换其显示。
- **生命周期**：注册与注销随插件装卸。骨架层的根组件是骨架层中唯一引用页面装配的文件，整页经它挂载：根组件引用页面装配的单一入口，各分段由入口聚合。（宿主事实：所有整页同时挂载、靠隐藏切换，不卸载。）
- **非激活暂停**：整页非激活期间不发起数据拉取、不启动定时器。
- **无会话入口**：首次进入显示业务页本身，不调用任何会话创建接口；依赖会话的操作就地引导创建（M4 的业务组件，经页面装配放入会话位）。

骨架层对上暴露五个插槽：顶栏、主区块位、页内视图位、会话位、覆盖层。

### 第二层：布局与样式

只消费骨架层的插槽：

- 顶栏：横跨整页宽度的唯一工具栏，紧凑顶栏布局。顶栏标记在同一文档内必须恰好一个；缺失或重复时宿主静默回退默认顶栏布局，页面不得因此破损。顶栏不得挂到框架文档之外。
- 主区（主区块位）：整页的主内容容器，其中装什么由页面装配决定——M2 起默认装项目概览的四块（Roadmap 全景、需关注、Spec 列表、缺陷列表），也可装 Spec 详情页。区块位有最小高度，内容超出时主区纵向滚动；不再以「某两块同屏」为目标。本期为带四态的占位，内容由 M2 填。
- 页内视图位：承载页内页面与视图的切换——M2 起有项目概览、Spec 详情两个页内页面。本期为空位。页内视图位的切换组件是布局层的无状态容器；当前页面、当前 Spec、返回位置等导航状态由页面装配持有；按 slug 取 Spec 属取数，随业务组件走。不另建路由模块。
- 会话位：可开合，按骨架层给的节点取值渲染。并排时为右侧定宽板，打开时占一列宽度，不遮挡主区。
- 覆盖层：加载、空、错误三态叠在内容之上。宿主容器带裁剪，详情类浮层与对话框须挂到容器之外才不被裁切。详情类浮层是业务组件，由页面装配放进覆盖层宿主（M2 起）；本期无浮层，仅立此约束。
- 响应式：以业务容器的实际宽度为唯一判定依据，由 lint 禁令保证实现不读窗口宽度。判定逻辑是纯函数：输入容器宽度，输出排布模式——容器宽度不小于 900 为并排，小于 900 为纵向堆叠且次要内容折叠。折叠以 DOM 标记表达，不依赖几何。窗口 1440 宽、侧栏展开只是人工取证的触发条件。
- 样式：只取 `DESIGN.md` 的令牌，主题随官方切换。

### 组件分层：原子、业务、布局

结构上的两层之外，工作台自带的界面组件分三类，这样才能快速组合出不同界面：

```mermaid
flowchart TB
  O["官方组件"] --> A
  O --> B
  O --> L
  A["原子组件<br/>只管呈现的小件"] --> B
  A --> L
  B["业务组件<br/>按业务域分组，取数 + 业务语义"]
  L["布局组件<br/>分区、排布、响应式，不取数"]
  B --> P["页面装配<br/>唯一同时引用业务与布局的目录"]
  L --> P
  P --> K["骨架层插槽"]
  K --> D["Desktop 工作台框架"]
```

- **原子组件**：只管呈现，不含业务语义。输入全部来自属性，输出全部是回调；不读数据、不调通道、不认识任何业务对象。官方已有同语义组件（按钮、对话框、标签、列表）一律直接取官方件，原子组件只补官方没有的小件。
- **业务组件**：按业务域分组（spec 域、task-loop 域、project 域），负责取数与业务语义，渲染只用原子组件与官方组件，不再手写基础控件。
- **布局组件**（layout）：负责整页的布局——页面框架、分区、并排与堆叠的切换、覆盖层宿主、页内视图切换。它们只管「东西放在哪、变窄时怎么排」，不取数、不含业务语义，内容一律作为属性传入；由原子组件与官方组件搭成，不引用任何业务组件。
- **页面装配**：唯一同时引用业务组件与布局组件的地方，是一个目录而不是单个文件，按插槽分段（主区、会话位、覆盖层等各一段），页内视图位那一段内再按页面分子段，避免持续加块后膨胀。它把业务组件放进布局组件，再把结果交给骨架层插槽。换布局（A–F 之间切换）只改布局组件与页面装配，业务与原子组件不动。
- **边界由机械保证**：原子组件目录不得引用数据通道、业务模块与其他插件；布局组件目录不得引用业务组件；同时引用业务与布局的模块只有页面装配。三条加上补漏规则都用目录级 import 禁令固定：扩在既有的 `lints/lint-imports.mjs`，每条规则配一个自测负样例。规则（未列为禁项即允许；另有全域规则：`ui/workbench/` 下所有目录禁引窗口宽度与窗口尺寸监听）：
  - `atomic/`：禁引业务目录、`page/`、`layout/`、`skeleton/`、数据通道模块（`ui/workbench/rpc*.ts`，含后续同模式新增文件）、其他插件。
  - `layout/`：禁引业务目录、`page/`、数据通道模块；仅允许 `import type` 引用 `skeleton/slots.ts` 的插槽类型。
  - `page/`：唯一可同时引用业务与布局；禁引其他插件；不得被 `atomic/`、`layout/`、业务目录引用。
  - `skeleton/`：禁引 `layout/`、`atomic/`、业务目录、`detail/`、数据通道模块；仅根组件可引 `page/`。
  - 业务目录（`blocks/`、`views/`、`session/`）与 `detail/`（M2 起新增）：本期只把它们的目录名写进上述规则的**被禁目标**（目录一出现即受既有规则约束）；它们自身能引什么、以及对应的自测负样例，随 M2 拆解落地——本期这些目录尚不存在，负样例无处落。
  lint 管不了、留单测与评审的：不发起数据读取、不启动定时器、非激活零拉取、官方件优先、不含业务语义。后续原子组件如有跨插件复用需求，整体上提 `lib/`，其余两层零改动。

本期建立三类组件的约定、布局组件的首批（页面框架、分区、覆盖层宿主）与占位所需的原子组件；业务组件随 M2–M4 产生。「第二层：布局与样式」即布局层，由布局组件承载。

### 可测性

- 客户端入口的装配函数 `apply(ctx)` 是唯一宿主依赖入口：注册逻辑只从 `ctx` 取服务，替身经测试侧传入的 ctx 进入，正式装配不读任何测试开关。占位用到的界面小件的归属核对表是实现评审的交付件，随代码产出，一行一件。
- **独立预览与真浏览器测试壳底座（仅测试目录，Fixture 模式）**：本期在测试目录（`tests/workbench-harness/`）建立独立壳底座，直接挂载真实的 `plugins/forge/ui/workbench/page/`。它依赖 `vite`、`@deepseek-ai/dsh-client-ui-primitives` 与 `@deepseek-ai/dsh-client-ui-theme@0.2.2-rc.5`——2026-12-16 实测三者在根与各包的 `node_modules` 均不可解析（此前「仓内已有」的表述不实），本期按需新增为根 `devDependencies`（官方包精确 pin 与上游同代际；`vite` 取锁文件已有的 8.3.2），经 `pnpm install` 写入锁文件。已核销上游公开包导出 `./src/styles/{design-platform,base,scrollbar,focus,corner-shape}.css`；若线上源不可达则回退为测试目录内按 `DESIGN.md` 令牌表维护的最小主题样式。外围提供宽度预设（`2100` / `1440` / `788`）、浅/深主题切换、激活/非激活、会话位三态与四态覆盖层场景切换。独立壳**严禁打包进 `plugins/forge/dist`，正式代码零测试开关**；既供人工独立打开验 UI 效果，也供 Playwright 在真实 Chromium 自动跑布局几何与断点断言，使 Desktop 人工走查欠账收窄到仅剩真壳私有项。
- **执行树与门禁登记（M1 拆解 P0 配套项）**：按 `docs/conventions/testing/core.md` 独立子树升级纪律与 `AGENTS.md` §1.9，M1 落地 `tests/workbench-harness/` 时须同步在 `core.md`、`AGENTS.md` §4 及对应知识条目中登记该执行树与 Playwright 配置；其中 Fixture 模式为秒级快门，**不挂 `FORGE_COMBO_E2E=1` 环境门**。本项是独立的文档交付，与真浏览器测试脚本的交付分开判定。

### 关键术语

- **骨架层**：面向 Desktop 的那一层，负责注册、宿主属性接入、生命周期与插槽声明，不取数、不含界面。
- **布局层**：只依赖骨架层插槽、决定区块排布与外观的模块集合，即布局组件与页面装配。
- **原子组件**：只管呈现、不含业务语义、不取数的界面小件。
- **业务组件**：按业务域分组、负责取数与业务语义的界面组件，只由原子组件与官方组件拼装。
- **布局组件**（layout）：负责整页的布局，只管分区、排布与响应式，不取数、不引用业务组件。
- **页面装配**：把业务组件放进布局组件、再交给骨架层插槽的唯一目录，按插槽分段。
- **业务容器**：宿主分配给业务面板的主内容区，响应式以其宽度为准。
- **业务面板**：向 Desktop 注册的那个整体，只用于注册面；界面里按业务域分组的叫业务组件。
- **覆盖层插槽 / 覆盖层宿主**：前者是骨架层声明的插槽，后者是承载它的布局组件。
- **顶栏插槽标记**：顶栏组件带上的宿主识别标记，与「顶栏」插槽不是一回事。

### 状态与可观测

- 四态：加载（覆盖层，不卸载内容）、空、错误（带重试）、有数据。
- 诊断日志：注册成功与失败各一个 emit 点，`event` 以 `forge-workbench` 为前缀，失败时携带原因。

### 取证口径

- 规范必须项分两栏：产物形态（单文件客户端、入口导出、清单字段）由清单契约测试静态核验；真机行为才进人工清单。
- **独立壳 Playwright 真浏览器自动取证（Fixture 模式，不记欠账）**：以下几何与断点项在 `tests/workbench-harness/` 起的真实 Chromium 中自动断言（稳定 `data-dswf-*` 锚），同时支持人工独立打开肉眼验收：
  - 窗口 1440 宽、侧栏展开等效主区宽度下无需滚动即可看到主区首行且高度不小于最小高度（M1 验占位最小高度，M2 补验真实 Roadmap 全景）
  - ≥ 900 断点按 `design/design.md` 排布且无整页横向溢出
  - 侧栏展开与收起下无单字竖排与控件裁切；主区窄于 900 时纵向堆叠与折叠生效
  - 四态覆盖层（加载不卸载既有内容、空态、错误带重试、有数据）与浅/深主题样式
- **Desktop 人工走查欠账（收窄至 5 项纯 Desktop 真壳私有项）**：
  1. 切换器出现「Forge」，整页占满主内容区且不遮挡侧栏、工作台切换器、市场与管理入口（并入打包版加载器对缺失依赖名的跳过行为核验）
  2. 真实注册链下，无会话、无工作区时整页可打开并响应操作
  3. 原生会话节点真实挂载
  4. bundle 单文件装载形态下主题随真实 Desktop 切换一致
  5. bundle 单文件装载形态下官方 `Tooltip`、`Menu`、`Toast`、`Modal` 运行期可达
- 拆解前核销：`app.asar` 内的 `dsh-desktop-workbenches` 真实源码（含重复注册行为）与官方工作台开发规范全文，在拆解进入实现前须于可解包/联网环境复核一次。
- 打包版加载器对缺失依赖名的跳过行为并入第 1 项顺带核验：test-host 的 dsh web 只能证明上游加载器会跳过，与打包版不是同一份代码。
- 其余判据凡能用替身或受控容器宽度驱动验证的，都落到 function 档单测，不欠账。vitest 无布局引擎，凡属布局几何结果的判据一律不写成 vitest 单测，全部落独立壳 Playwright 真浏览器测试。
- 「工作台服务缺席」的两条在 test-host 起的 dsh web 上取证，要求有非空 DOM 断言，证明不是空跑；它们可自动执行，不记欠账。

## 改动范围

代码落位：`plugins/forge`（会话工作树 `.forge/worktrees/plugins`）。

| 文件 | 动作 | 说明 |
|---|---|---|
| `plugins/forge/package.json` | 改 | `dsh.client.inject` 增 `dsh-desktop-workbenches` |
| `plugins/forge/ui/index.ts` | 改 | 由零视图入口改为装配骨架层；成员视图装配保持在守卫之外 |
| `plugins/forge/ui/workbench/skeleton/register.ts` | 新增 | 守卫式访问、注册与注销 |
| `plugins/forge/ui/workbench/skeleton/entry.tsx` | 新增 | 根组件，接收宿主属性原样下传 |
| `plugins/forge/ui/workbench/skeleton/slots.ts` | 新增 | 五个插槽的声明 |
| `plugins/forge/ui/workbench/skeleton/*.test.ts(x)` | 新增 | 注册形状、恰好一次、注销、会话节点三态、非激活零拉取与零定时器 |
| `plugins/forge/ui/workbench/layout/` | 新增 | 布局组件：页面框架、分区、覆盖层宿主；受目录级 import 禁令约束 |
| `plugins/forge/ui/workbench/page/` | 新增 | 页面装配目录，按插槽分段；唯一可同时引用业务与布局组件 |
| `plugins/forge/ui/workbench/layout/styles.ts` | 新增 | 令牌样式 |
| `plugins/forge/ui/workbench/layout/*.test.ts(x)` | 新增 | 插槽渲染、顶栏唯一、四态覆盖层、排布模式纯函数、令牌结构 pin |
| `plugins/forge/ui/workbench/atomic/` | 新增 | 原子组件，占位所需；受目录级 import 禁令约束 |
| `lints/lint-imports.mjs` | 改 | 目录级 import 禁令：ui/workbench 下本期存在目录（skeleton、layout、atomic、page）的引用边界，含窗口宽度全域禁引与自测负样例；业务目录与 `detail/` 的目录名先行入规则的被禁目标，其自身规则与负样例随 M2 落地 |
| `plugins/forge/scripts/bundle.config.mjs` | 改 | 客户端单文件产物 |
| `plugins/forge/tests/patch-contract.test.ts`、`config-contract.test.ts` | 改 | 清单契约断言，含模块加载 id |
| `tests/workbench-harness/**` | 新增 | 独立预览与 Playwright 真浏览器测试壳底座（仅 Fixture 模式，不进 `plugins/forge/dist`，正式代码零测试开关） |
| `package.json`（devDependencies）、`pnpm-lock.yaml` | 改 | 新增独立壳所需依赖：`vite`（锁文件已有 8.3.2）、`@deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5`、`@deepseek-ai/dsh-client-ui-theme@0.2.2-rc.5`（三者 2026-12-16 实测在仓内均不可解析） |
| `docs/conventions/testing/core.md`、`AGENTS.md` §4、对应知识条目 | 改 | 登记 `tests/workbench-harness/` 执行树、Playwright 配置与快门归属（不挂 `FORGE_COMBO_E2E=1`） |
| `DESIGN.md` | 改（如有新自绘形态） | 回写令牌消费面 |

**复用核销**

- 注册机制：官方 `desktopWorkbenches` 服务，不自建。位置：`app.asar\node_modules\dsh-desktop-workbenches\client.js` 的 `register()`。
- 装载通道：标准 DSH bundle 通道，`dsh.bundle.patch` + 预构建单文件客户端，`plugins/forge` 已在用。
- `inject` 中不存在的依赖名在模块加载器里直接跳过：上游 `packages/client/modules/src/client/system.ts` 的 `arriveGraphRow`。这是上游源码级结论，打包版欠运行期确认，已列为 AC。
- 原生会话：宿主传入的会话节点，不复刻聊天界面。
- 安装入口：`install_local_workbench`（当前 Desktop 不可中断，本期不使用；人工取证时由人操作）。

**不引入**：不新建插件包，不新增平行注入机制，不复制宿主侧栏、切换器、市场入口，不引用其他插件的界面代码。

## tiers 交付档位

`ui`、`function`、`chore`、`docs`。

- ui：独立壳 Playwright 真浏览器自动取证（几何、断点、四态与主题）+ 五项 Desktop 真壳人工走查欠账 + 两条 dsh web 服务缺席自动取证。
- function：清单契约、注册逻辑、分层边界（含 `tests/structure/` 结构 pin）、原子组件边界、会话节点三态、容器断点、令牌约束，白盒单测。
- chore：`lints/lint-imports.mjs` 目录级 import 禁令扩展（配自测负样例接入 `lint:selftest`）、`plugins/forge/scripts/bundle.config.mjs` 客户端单文件构建配置、测试壳开发依赖配置与 `plugins/forge` 版本递增，质量门与逐条判据。
- docs：独立壳执行树在 `docs/conventions/testing/core.md`、`AGENTS.md` §4 与对应知识条目的登记，质量门与逐条判据。

## 设计正本与历史选型

设计正本已定稿于本目录 `design/` 下四份文档（`design.md`、`components.md`、`interactions.md`、`ui-usage.md`）与 `design/prototype/index.html`。早期 `ui/ui-design.md`、`ui/ui-design-variants.md`、`ui/prototype/`（A–F 原型）及 `design/layout-options.md` 均已废弃，仅供历史查阅，不再作为实现依据。

## 不在本 Spec 范围

- 主区四块的真实内容与下钻（M2 `forge-workbench-panorama`）。
- 里程碑与 Roadmap 页面流转（M3 `forge-workbench-milestone-ops`）。
- 新建会话归属（M4 `forge-workbench-session-binding`）。
- project 总览页签退役（M5 `forge-overview-tab-retirement`）。
- 成员插件不全时的包级降级。
- 上架工作台市场。
