# M2 e2e 测试契约（forge-workbench-panorama）

> 上游：`specs/forge-workbench-panorama/spec.md`（11 Goal / 61 AC）、`design/test-strategy.md`（§4.2 意向锚母体、§4.3 几何断言口径、§8 视觉原型比对）、本容器 `journey.md`（J1–J7）。
>
> 下游：任务 28（脚本，按本契约落 Playwright 断言并回填锚值）、任务 29（收口核实）。
>
> **锁定口径**：本契约在拆解期锁定为行为基准版本；实现期语义修订只经 fix/disc 链承载并留痕，任何 worker 不得在 coding 任务内顺手改本文档；锚值回填（`last_anchor_sync`）不属语义修订，由脚本任务核实后承担。

---

## 0. 本期显式登记

1. **三层叠开的第三层 = 独立壳夹具弹窗替代**：「状态切换弹窗」按 spec 归属 M3，本期不实现真实状态切换弹窗。契约 CT-J6-01 的第三层以**独立壳 Fixture 夹具弹窗**（`data-dswf-modal-state-toggle`，Fixture service 注入的等形替身弹窗，role/aria 形态与官方 Modal 一致）替代。**任务 28 断言不得绑定真实状态切换弹窗**——只可断言夹具弹窗参与的叠层/Esc 行为；M3 落地真实弹窗时经 fix/disc 链换锚重锁。
2. **实连模式本期不落地**：spec 标注实连模式为「可选增强、不阻塞 Fixture 主线」，本期契约全部基于 Fixture 模式（`tests/workbench-harness/`，`e2e/playwright.workbench-harness.config.ts`，workers=1，不挂 `FORGE_COMBO_E2E=1`）。实连模式的同源代理适配与其 AGENTS §1.8 例外登记留待后续任务，契约不为其设条目。

## 1. 双态锚总表

锚纪律（全程恒成立）：断言锚只用稳定 data 属性与角色锚；**禁 text / 正则 / 视觉坐标 / DOM 层级锚**；每条断言带状态后效；每个选择锚在其页面上语义唯一，锚不唯一即停笔上报、不润默认第一个。

### 1.1 既有机械锚（写实，脚本可直接核实）

| 锚 | 形态 | 出处 |
|---|---|---|
| `role="dialog"[aria-modal]` | 官方 `Modal` 浮层宿主结构 | `@deepseek-ai/dsh-client-ui-primitives`（官方 Esc 保护集合判定依据） |
| `role="menu"` | 官方 `MenuSurface` 展开态 | 同上 |
| `role="tablist"` / `role="tab"` | 官方 `SegmentedControl`（三视图切换，三段受控） | 同上（spec 明文复用官方件） |
| `role="tooltip"` | 官方 `Tooltip` 悬停提示 | 同上 |
| `role="status"` | 官方 `Toast` 提示区 | 同上 |

脚本期以实机 DOM 核实各官方锚的具体属性值后照实引用；与官方包版本升级相关时按 test-strategy §8.5 全量重录。

### 1.2 意向锚（待实现锚，对 coding 的实现义务）

`anchors_source: design/test-strategy.md §4.2`；`last_anchor_sync: 空`（全部待回填）。**实现义务**：coding 任务须在对应宿主元素上提供下表 `data-dswf-*` 属性；义务核销与锚值回填由任务 28 承担。属性值（枚举值/归属绑定）按下表「约定形态」实现，不得改名。

| 锚 | 约定形态与挂载位置 |
|---|---|
| `data-dswf-workbench-main` | 工作台主区根元素 |
| `data-dswf-block` | 四块卡根；值 `roadmap` / `specs` / `attention` / `bugs` |
| `data-dswf-arrange` | 主区排布态标记；值 `side-by-side` / `stacked` |
| `data-dswf-breadcrumb` / `data-dswf-breadcrumb-item` | 顶栏面包屑根 / 各级胶囊（item 附 `level` 值 `root` / `project` / `spec`） |
| `data-dswf-tooltip` | 官方 Tooltip 触发内容包装（项目名目录列表 / Spec slug 三行提示） |
| `data-dswf-copy-path` | 目录行复制图标按钮（附 `dir-path`，仅可达目录挂载） |
| `data-dswf-row` | 列表行；附 `kind` 值 `roadmap` / `milestone` / `spec` / `attention` / `bug` |
| `data-dswf-load-more` | 各列表「展开更多」按钮（附 `remaining` 值 = N） |
| `data-dswf-empty-state` | EmptyState 空态容器 |
| `data-dswf-filter-bar` / `-status-select` / `-keyword-input` / `-source-select` / `-reset` | 卡头筛选条根 / 状态多选触发 / 关键词输入 / 来源单选触发 / 重置图标钮 |
| `data-dswf-stat-panel` | 缺陷统计面板；值 `1` / `2` / `3` |
| `data-dswf-bug-chain-row` / `-bug-child-row` | 复发链根行（附 `recurrence-count` = 链长−1）/ 链内子行 |
| `data-dswf-modal-roadmap` / `-modal-milestone` / `-modal-bug` / `-modal-task` / `-modal-tasks` / `-modal-state-toggle` | 六个浮层宿主（state-toggle 为本期夹具弹窗，见 §0.1） |
| `data-dswf-link` | AC 承载 / 判据对齐连线元素（附 `state` 值 `carried` / `uncovered` / `none`——未承载 / 未覆盖 / 暂无 Goal AC 三态标注同锚承载） |
| `data-dswf-highlight` | 悬停高亮态标记（连线与对端元素上，值 `on` / `off`） |
| `data-dswf-view-tabs` | 三视图分段切换包装 |
| `data-dswf-goal-card` / `-task-row` / `-task-session` | 目标卡 / 任务行 / 执行会话行（task-session 附 `state` 值 `available` / `ended`） |
| `data-dswf-dag-node` / `-dag-edge` / `-dag-legend` / `-dag-canvas` | DAG 节点（附 `dimmed` 布尔完成淡化）/ 边（附 `kind` 值 `done` / `pending`，回边照挂）/ 图例 / 画布滚动容器 |
| `data-dswf-swim-col` / `-swim-head` / `-swim-card` | 泳道列 / sticky 列头胶囊 / 列卡 |
| `data-dswf-detail-info` / `-doc-tree` / `-doc-row` | 基本信息卡 / 关联文档树 / 文档行（doc-row 附 `presence` 值 `ok` / `dangling`） |
| `data-dswf-retro-timeline` / `-retro-item` / `-retro-metrics` | 复盘时间线 / 条目 / 硬指标区 |
| `data-dswf-overlay-freeze` | 项目切换冻结覆盖层 |
| `data-dswf-block-error` | 块级服务缺席错误态（附 `retry` 重试入口标记） |

## 2. 原型对照比对三要素（登记正本）

对应 spec Goal 11 末条 AC 的机械口径，载体 = 独立壳 Playwright `toHaveScreenshot`（元素级截图 `locator.screenshot({ scale: 'css' })`，不整页 fullPage）。

### 2.1 页段清单

| # | 页段 | 原型容器选择器 | 独立壳锚 | Fixture 状态 | 视口 |
|---|---|---|---|---|---|
| 1 | 概览四块整段·并排 | `#page-overview`（含 `#ovGrid`、`#crumbRoot` 段随整段入图） | `[data-dswf-workbench-main]`，`-arrange='side-by-side'` | `prototype-baseline`（Roadmap 首条展开态） | 1440×1000 |
| 2 | 概览四块整段·堆叠 | 同上（`.stacked` 分支） | `-arrange='stacked'` | 同上 | 788×1200 |
| 3 | Roadmap 全景块（展开态） | `#ga-rm` | `-block='roadmap'` | 同上 | 1440 |
| 4 | Spec 列表块 | `#ga-specs` | `-block='specs'` | 同上 | 1440 |
| 5 | 需关注块 | `#ga-att` | `-block='attention'`（原型由数据现场派生，同一 dataset 喂入即同派生输出） | 同上 | 1440 |
| 6 | 缺陷块 + 统计三面板 | `#ga-bugs` + `#bugStats` | `-block='bugs'` + `-stat-panel` ×3 | 同上（多链数据含跨页链、孤条、多 error_type） | 1440 |
| 7 | 详情基本信息卡 + 关联文档 | `#card-bi`（`#biGrid`/`#biGrid3`/`#docList`） | `-detail-info` + `-doc-tree` | `prototype-detail`（2 悬空文档） | 1440 |
| 8 | 目标与任务·AC 连线视图 | `#mapWrap`（`#colAc`/`#colTasks`/`#wires`） | `-view-tabs` + `-link` | `prototype-detail` | 1440 |
| 9 | DAG 视图 / 泳道视图 | `#detailDagPane` / `#detailSwimPane` | `-dag-*` / `-swim-*` | 同上，切对应页签后截图 | 1440 |
| 10 | 复盘卡 | `#secRetroBody` | `-retro-*` | 同上 | 1440 |

**不可比对页段（明列，替代断言）**：

| 页段 | 原型容器 | 原因 | 替代断言 |
|---|---|---|---|
| 会话侧栏 / 会话区 | `#sbPanel` / `#chatPanel` | 原型静态假会话，实现走真实会话服务与官方件承载 | 既有 B 层结构/几何断言 + Desktop 人工抽验 |
| 文档页签 | `#docDock` | 原型静态 markdown 渲染，实现走真实文档页签通道（Desktop 人工 H1） | 开启行为 B 断言 + 人工走查 |
| Toast / 瞬态动效 | `#fp-toast` 等 | 瞬态 + 动画不确定 | 结构存在性断言（文案归单元渲染测试） |

### 2.2 数据集

- `tests/workbench-harness/fixtures/prototype-dataset.ts`：把原型 `<script>` 内嵌样例数据（`PROJECTS` / `TASKS` / `GOALS` / `SESSIONS` / `STATUS_ENUM`）原样抽出；派生字段（里程碑 `acEntries` 等）随导出附带派生函数，不复制派生结果字面量。
- **单源双向**：Fixture 场景 `prototype-baseline` / `prototype-detail` 与比对基线共用同一 dataset——壳渲染它、基线也从它录得；数据漂移即比对红。

### 2.3 逐像素容差

- 概览整段（段 1/2）：`maxDiffPixelRatio: 0.01`；块级段（段 3–10）：`maxDiffPixelRatio: 0.005`；每像素颜色距离 `threshold: 0.2`（YIQ）。超阈值即红，无人工裁量。
- 确定性前提（截图前逐项满足）：`animations: 'disabled'`、`caret: 'hide'`、`deviceScaleFactor: 1`、`scale: 'css'`、`await document.fonts.ready` 且壳与原型同字体栈、禁平滑滚动、滚动容器归零位、fixture 时间戳全固定。
- 可红性：fixture-service `visual-delta` 注入开关三档（padding +2px / border-radius −1px / font-size +1px），任一档开启对应页段比对即红；run-once 跑一次留痕。
- 基线存档 `tests/workbench-harness/__screenshots__/prototype/` 入 git；diff/actual 落 `e2e/test-results-workbench-harness/` 不入 git；重录只随原型改动或官方件视觉变更并附 diff 审查说明，禁单独重录凑绿。

### 2.4 官方件映射豁免清单

| 豁免项 | 登记理由 | 口径 |
|---|---|---|
| **SegmentedControl ↔ 原型 `.tt-seg`** | spec 明文：三视图切换复用官方 `SegmentedControl`，原型自绘 `.tt-seg` 让位（对齐 dsh 优先于对齐原型自绘件） | 三视图相关页段（段 8/9 的页签部分）不对 `.tt-seg` 逐像素比对；官方件的视觉正确性以官方件本身为准，功能面由 CT-J5 各条目的 role=tablist 交互断言承担 |
| **字族（全部含文本页段）** | 用户裁决 2026-12-17：产品字族以官方令牌 `--dsw-font-family` 为准（DESIGN.md 首要原则「样式跟 dsh 对齐」，同 SegmentedControl 先例）；原型 `body` 自带 `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC"…` 栈 | 不以字族差异判实现偏差：对照时给原型页套用与壳相同的字族（正文与等宽两套令牌），使 §2.3「壳与原型同字体栈」前提成立，并以 computedStyle 探针逐段断言；基线在该环境录制。产品不为对齐原型改字族；容差不变。实测备注：本 Windows 环境两字族栈解析到同一物理字体，字族对齐未改变各段像素比——段红是几何/排版实现偏差，不得再以「字体底噪」解释 |
| **AC 逐条达成符与计数（段 8）** | spec「不呈现的内容」明文排除：逐条 AC 的达成标记与逐条计数（台账只有实体级达成）；原型 `.mk` 达成符列、「N/N 达成 · N 被承载」卡头计数、锚点达成/未达成/未覆盖三态色均无数据依据，产品不得伪造（所见即所得） | 对照时在原型页注入样式隐藏 `.mk` 列与达成计数并回收其占位（同字族注入机制），再做逐像素比对；产品不扩 DTO、不呈现逐条达成 |
| **堆叠态折叠（段 2）** | 用户裁决 2026-12-17：主区 <900px 堆叠时四块均不折叠，按 M2 原型。M1 骨架给次要块打 `data-collapsed` 并收窄块体的规则退役（当时块内为占位内容；M2 块内是真实列表，折叠会藏内容，与「默认完整显示」相悖） | 堆叠态不得出现 `data-collapsed`；各块保持最小高度、列表区内滚；M1 折叠用例改写为不折叠断言 |
| **需关注块行构成（段 5）** | 用户裁决 2026-12-17：需关注以 spec「关键术语」与 AC 五-1 的三类为准——阻塞与中断任务、未关闭缺陷、待人工裁决流转；原型多画的「不可对齐 AC / 未覆盖 AC」四条不属需求，不为像素对齐扩读面 | 段 5 的几何（块高、内滚、行高）与三类行的形态照常逐像素比对；条目数与 AC 派生行的有无不计入差异，比对时按三类口径对齐数据集 |
| **添加项目表单模态宽度 840 / 1020（directoryFlow 入口）** | 用户裁决 2026-12-20：添加项目表单模态基宽 840（浏览器/重选相位加宽 1020）= 原型刻度 560/680 的 1.5 倍，为用户裁决的刻意偏离（原型 560/680 不采纳）；实现经官方 Modal className 挂点 + 插件自有类双类自引用提升特异性（官方 `.dialog{width:min(380px,100%)}` 后注入、同特异性压过插件规则）。锚定提交 07ecbbec（宽度口径落地）、39d6ce57（真机特异性修法，红 380→绿 840 对照，取证 `tmp/m2-evidence/disc-71/width-before-after.md`） | 该模态不在 §2.1 十页段逐像素比对清单内，宽度以 840/1020 为登记后的验收口径；探针 `cdp/w71-width-probe.mjs` 断言卡片宽 840；官方 primitives 升版改 Modal `.dialog` 宽度机制或 className 卡片透传时先复跑探针（官方 Modal 样式表序位判例，见知识条目） |
| **整页注册 → 官方标准分栏（全局布局口径）** | 用户裁决 2026-12-20：M1「业务整页模式（customFrame: true）」口径退役——注册改官方标准分栏（`layout.businessSide 'left'`、`businessWidth 0.62`），会话区（无会话原生 hero / 有会话原生对话视图）全由宿主承担；产品删除自绘会话槽（frame.tsx aside）与自绘 hero（page/session.tsx、ports/session-hero.ts 整链退役，disc-73，锚定提交 7d9b53d9） | 受影响的 spec 表述（供主会话修订）：Goal 1 AC「customFrame: true 注册为业务整页」；契约 §1.2 意向锚表与 M1 装配 AC 中 `conversation` 属性 / `data-dswf-workbench-session` 会话位三态表述（锚退役，会话区归宿主）；§2.1 段 1/2「整段」截取容器改为 62% 业务面板（重排判定容器 = `.dswf-wb` 实际宽，块宽与比对视口随之按面板宽收窄；独立壳夹具以同款 62/38 分栏模拟） |
| 退到结构/几何断言的页段（限两处，登记后方可豁免） | ①文本密集滚动区（`#docList`、复盘时间线展开态）像素红且经几何复核确认差异源为字体栈渲染而非布局 → 登记「结构替代段」，以几何断言为验收口径并留豁免理由；②实现态含原型无样本的动态态（筛选后空态、降级错误态）→ 不入比对清单，归既有 B/F 断言 | 除此之外不允许无声豁免 |

---

## 3. 契约条目

通用 Preconditions（除条目另有声明外全程适用）：

- 独立壳 Fixture 模式运行，vite 壳由 harness 自启，workers=1，被测页面零真实宿主服务依赖；
- 每 test 串行启停被测壳，前例状态不跨用例泄漏（冒烟无残留进程）；
- 视口按条目声明（并排 1440×1000 / 堆叠 788×1200），DPI 无关（CSS 像素，无 devicePixelRatio 换算）。

---

### CT-J1-01 概览四块并排布局几何

- **Preconditions**：Fixture `概览-基线`（2 Roadmap、5+ Spec、三域需关注混合终态、缺陷多链）；视口 1440×1000。
- **Input**：打开项目概览，无输入动作。
- **Output**：主区三行渲染——Roadmap 全景通栏；Spec 列表（左）与需关注（右）并排；缺陷通栏。
- **State**：`[data-dswf-workbench-main]` 在场且 `-arrange='side-by-side'`；`-block='roadmap'/'specs'/'attention'/'bugs'` 四锚齐备。
- **Side-effect**：无外部副作用（纯渲染面）。
- **Invariants**：三行最小高度分别 ≥388 / ≥388 / ≥444px；页面级 `scrollWidth <= clientWidth`（无整页横向溢出）；各列表内容容器内滚（`scrollHeight > clientHeight` 允许、页面级无双滚动条）；列表默认完整显示 5 条。
- **Outcomes**：
  - **O1 通过**：三行结构与全部几何约束满足。
  - **O2 Roadmap 展开态**：点 Roadmap 首行展开 → 里程碑卡片两行结构，标题单行省略（`scrollWidth > clientWidth` 且无换行、无横向滚动条）；再点收起复原。
  - **O3 超长标题边界**：夹具含长标题里程碑 → 单行省略不换行、不破顶栏布局。
  - **O4 失败**：任一几何约束不满足（行高不足 / 整页横向溢出 / 页面级双滚动条 / 完整显示条数 ≠5）→ 条目红。

### CT-J1-02 900px 断点堆叠

- **Preconditions**：Fixture `概览-窄屏`（容器宽 <900px）。
- **Input**：以窄视口打开概览。
- **Output**：四块纵向堆叠；缺陷块统计面板在上、列表在下。
- **State**：`-arrange='stacked'`。
- **Side-effect**：无。
- **Invariants**：堆叠次序恒为 roadmap → specs → attention → bugs；堆叠态无整页横向溢出。
- **Outcomes**：
  - **O1 通过**：堆叠结构与次序正确。
  - **O2 断点回归**：容器回到 ≥900px（夹具容器尺寸驱动）→ 恢复并排（O1 的 State 翻转验证，断点行为可红）。
  - **O3 失败**：窄屏未堆叠或次序错 / 宽屏仍堆叠 → 红。

### CT-J1-03 列表边界：展开更多 / 空态 / 服务缺席降级

- **Preconditions**：Fixture `概览-筛选边界`（各列表 15+ 条、可造筛选后 0 命中）与 `概览-服务缺席`（单域缺席开关，三域各一档）。
- **Input**：①点 `-load-more`；②造筛选后 0 命中；③逐域开启服务缺席开关。
- **Output**：①每次步进 +10 条，按钮示「还有 N 条」（N 随步进递减）；②渲染 EmptyState（`-empty-state`）带「清除过滤」按钮；③缺席域子区块渲染错误态「<块名>暂不可用」+ 重试（`-block-error`），其余块照常。
- **State**：列表长度 / 空态 / 错误态与夹具一致；条数口径与筛选联动（引用 CT-J4-01 Invariant）。
- **Side-effect**：缺席态发射 `forge-workbench.service-unavailable` 诊断（B 面只验错误态渲染，诊断穷举归 internal-api）。
- **Invariants**：单域缺席只降级该域子区块，三域互不连带（不变式 4）；步进恒 10。
- **Outcomes**：
  - **O1 展开更多通过**；**O2 空态通过**（点「清除过滤」→ 筛选复位、列表恢复非空——状态后效）；**O3 单域降级通过**（缺席域错误态、其余域照常）。
  - **O4 失败**：步进 ≠10 / 空态无清除入口 / 缺席域连带降级其余域 / 无重试入口 → 红。

### CT-J2-01 面包屑悬停提示与复制路径

- **Preconditions**：Fixture `概览-基线`（夹具造「可达 + 悬空 + 不可达」三态目录）；Playwright 授予剪贴板权限。
- **Input**：①悬停项目名称胶囊；②点可达目录的 `data-dswf-copy-path`；③悬停 Spec slug 胶囊；④点「Forge」或项目名称胶囊。
- **Output**：①官方 Tooltip（`role="tooltip"`，`-tooltip` 锚）列四目录，仅可达目录带复制图标，悬空/不可达标异常且无复制图标，提示不换行；②剪贴板获得对应路径，屏幕中央上方出现 Toast（`role="status"`）；③slug 三行提示、不换行，胶囊元素无 `title` 属性；④回到概览并恢复进入前滚动位置。
- **State**：Toast 为瞬态出现后消失；焦点与滚动恢复（不变式 1）。
- **Side-effect**：剪贴板写入路径。
- **Invariants**：提示结构非原生 `title`；悬停提示内容与当前悬停项一致（快速连悬无残留前项）。
- **Outcomes**：
  - **O1 可达目录复制通过**；**O2 悬空目录分支**（标悬空异常态、无复制图标、不报错）；**O3 不可达目录分支**（同 O2 形态，异常标注区分悬空）；**O4 返回恢复通过**；**O5 结构断言通过**（无 `title` 属性、提示不换行）。
  - **O6 失败**：不可达目录出现复制图标 / 复制后无 Toast 或 Toast 非居中上方 / 返回滚动跳顶 → 红。

### CT-J3-01 Roadmap 详情浮层与承载连线

- **Preconditions**：Fixture `概览-基线`（含未承载 AC ≥1 条）。
- **Input**：①点 Roadmap 首行；②悬停浮层内一条 AC 行；③Esc 关闭。
- **Output**：①Roadmap 详情浮层（`-modal-roadmap`，`role="dialog"[aria-modal]`）宽 ≤1120px、挂裁剪容器外（浮层 bbox 不被父容器 clip）；左右两列加承载连线，无里程碑指向的 AC 标「未承载」（`-link state='uncovered'` 承载标注同锚）；②该行连线与对端里程碑高亮、其余变淡（`-highlight='on'`）；③Esc 只关浮层、焦点归还触发行、Roadmap 展开态保持。
- **State**：浮层关闭后概览零残留浮层节点。
- **Side-effect**：无。
- **Invariants**：浮层宽上限 1120px；Esc 恰关一层。
- **Outcomes**：
  - **O1 通过**（承载连线正确、未承载标注在场）；**O2 悬停高亮通过**；**O3 Esc 关闭通过**。
  - **O4 失败**：浮层被裁剪 / 超宽 / 未承载标注缺失 / Esc 连带关闭其它层 → 红。

### CT-J3-02 里程碑详情连线三态

- **Preconditions**：Fixture `概览-基线`（含未覆盖 AC 与全无 Goal AC 的里程碑夹具）。
- **Input**：点一个里程碑卡片打开里程碑详情浮层（`-modal-milestone`）。
- **Output**：所挂 Spec 按直接关联列出（D10 出参渲染，无反查错配）；连线按 ac-match 推导——对不上标「未覆盖」（`state='uncovered'`）、所挂 Spec 全无 Goal AC 标「暂无 Goal AC」（`state='none'`）。
- **State**：三态标注互斥且与夹具数据一一对应。
- **Side-effect**：无。
- **Invariants**：三态判定只依赖夹具判据数据，不依赖文案匹配（锚承载 state 值）。
- **Outcomes**：
  - **O1 未覆盖态通过**；**O2 暂无 Goal AC 态通过**；**O3 正常对齐态通过**（连线绘出、无异常标注）。
  - **O4 失败**：任一态标注错乱 / 出现禁用的前缀连线（夹具含互为真前缀判据对，见 CT-J5-01 O4）→ 红。

### CT-J4-01 缺陷筛选「显示即生效」与统计联动

- **Preconditions**：Fixture `缺陷-链边界`（多链、多来源/类型）。
- **Input**：①状态多选勾选「待修复」；②点第二面板「无法复现」图例；③点重置图标；④来源单选下拉选择。
- **Output**：①列表与条数立即刷新为「命中 / 总数 条」；②该状态加入筛选且卡头 `-status-select` 勾选对应项（点图例产生的附加筛选在卡头显示为已生效条件）；③状态多选 + 关键词 + 来源全部清空、列表与条数恢复「N 条」口径；④来源下拉带「来源：」前缀、选项带计数。
- **State**：卡头与统计栏显示的筛选 = 实际生效的服务端筛选（显示即生效，不变式 2）。
- **Side-effect**：每次筛选动作触发一次服务端筛选请求（Fixture 请求计数可验，不重取的断言归 CT-J5-03）。
- **Invariants**：筛选是服务端承载，前端禁本地过滤（B 面经响应集与夹具一致性抽验，穷举归 internal-api）。
- **Outcomes**：
  - **O1 勾选筛选通过**；**O2 图例联动通过**；**O3 重置通过**；**O4 来源筛选通过**。
  - **O5 失败**：卡头显示条件与服务端生效集不一致 / 计数口径不切「命中 / 总数 条」→ 红。

### CT-J4-02 复发链整链随根与统计三面板

- **Preconditions**：Fixture `缺陷-链边界`（链根在第 1 页、子条在第 2 页的跨页复发链；孤条；多 error_type）。
- **Input**：①观察缺陷块；②点一个链根行；③点孤条 / 子行；④点链根行的统计联动。
- **Output**：①左列表复发链折叠为一行，行含状态点 + 摘要 + error_type 标签 + 「复发 N 次」徽标（N = 链长 − 1；孤条不显徽标）；右统计三面板（`-stat-panel` 1/2/3）在场，第三面板超长纵向滚动不破坏块体；②点链根展开子行，整链随根渲染、无分页截断；③打开缺陷详情浮层（`-modal-bug`），字段齐全，浮层内复发链由服务端沿前驱指针推导、整链不截断；④统计联动：清筛选、定位并展开该链。
- **State**：分页边界处的链仍完整（跨页链反例注入的红条件）。
- **Side-effect**：无。
- **Invariants**：复发计数恒 = 链长 − 1；整链随根返回。
- **Outcomes**：
  - **O1 链渲染与计数通过**；**O2 跨页链展开通过**（无截断）；**O3 详情浮层通过**；**O4 统计联动通过**。
  - **O5 失败**：链被分页截断 / 徽标计数错 / 孤条显徽标 → 红。

### CT-J5-01 AC 连线视图

- **Preconditions**：Fixture `详情-三视图`（12 任务带依赖链 + 互为真前缀禁用例 + 会话可用/结束两态）；进入某 Spec 详情的目标与任务卡。
- **Input**：①观察默认视图；②悬停一条任务行；③点任务行；④夹具注入含互为真前缀判据对的任务。
- **Output**：①默认 AC 连线视图：左列按 Goal 分组（`-goal-card`）、右列任务行两行结构（首行编号/标题/状态胶囊/AC 条数，次行执行会话 `-task-session`），中间连线按 ac-match 推导（`-link`）；②该行连线与对端 Goal AC 高亮、其余变淡；③行内原地展开任务详情（单条）；④互为真前缀对的任务侧不出现前缀连线（精确优先、前缀对齐禁用）。
- **State**：视图切换不重新取数（见 CT-J5-03 O2）。
- **Side-effect**：无。
- **Invariants**：主区 ≥900px 时连线在场；不显示 AC 编号、无重复阻塞徽标。
- **Outcomes**：
  - **O1 通过**；**O2 悬停高亮通过**；**O3 行内展开通过**；**O4 前缀禁用通过**（互为真前缀例无连线——反例注入红条件）。
  - **O5 失败**：连线端点与行锚偏差超容差 / 出现禁用前缀连线 → 红。

### CT-J5-02 DAG 视图几何

- **Preconditions**：Fixture `详情-三视图`；已切到 DAG 页签。
- **Input**：①观察 DAG；②夹具注入含回边的依赖图；③任务量大使画布 >62vh；④点一个 DAG 节点。
- **Output**：①节点 190×72、横距 14、纵距 40（容差断言）；前置在上；前置已完成的边绿色、完成节点淡化（`-dag-node dimmed`）；底部图例（`-dag-legend`）；②回边依赖下布局不失败、回边节点/边照常渲染；③画布（`-dag-canvas`）内部滚动，页面级无双滚动条、无横向溢出；④打开任务详情浮层（`-modal-task`），内容与行内展开一致。
- **State**：布局常量与 spec 现值一致（上提 lib 后行为零变化由 F 层快照承担，B 面只验几何）。
- **Side-effect**：无。
- **Invariants**：节点尺寸/间距容差内；回边不致布局失败。
- **Outcomes**：
  - **O1 几何通过**；**O2 回边通过**；**O3 内滚通过**；**O4 节点点击开浮层通过**（键盘回车/空格同等触发，归 CT-J5-03 O4 同口径）。
  - **O5 失败**：几何超容差 / 回边致布局抛错 / 页面级出现双滚动条 → 红。

### CT-J5-03 泳道视图与视图切换

- **Preconditions**：Fixture `详情-三视图`（长列内容夹具）。
- **Input**：①切到泳道页签；②纵向滚动长列；③夹具请求计数器清零后往返切换三视图；④键盘聚焦节点/卡片按回车或空格。
- **Output**：①按 `TASK_STATUSES` 八态分列；非空列宽 178px、空列收窄；列头 26px 胶囊粘在顶部带不透明底色；②滚动后列头 bbox 仍在视顶、卡片 bbox 与列头不相交、不露缝；③切换不发起新请求（计数器不增长）；④与点击同等打开浮层。
- **State**：视图状态机在 ac/dag/swim 间往返无状态残留。
- **Side-effect**：请求数为零增长（可红守卫）。
- **Invariants**：三视图共用同一取数结果。
- **Outcomes**：
  - **O1 列投影通过**；**O2 sticky 列头通过**；**O3 不重取通过**（计数器增长即红——反例注入）；**O4 键盘触发通过**。
  - **O5 失败**：卡片与列头相交 / 空列未收窄 / 切换重取 → 红。

### CT-J5-04 0 任务 Spec 与会话终态

- **Preconditions**：Fixture `详情-0 任务`（0 任务 Spec）+ `详情-三视图`（会话结束态任务行）。
- **Input**：①0 任务 Spec 切到 DAG / 泳道；②观察会话结束的任务行次行。
- **Output**：①DAG / 泳道下显示「该 Spec 暂无任务」空态，无布局破坏；②结束会话的行不渲染可点面（`-task-session state='ended'`，无可用态交互目标）；可用会话为可点面。
- **State**：空态与会话态与夹具一致。
- **Side-effect**：无。
- **Invariants**：会话可用性判定只由会话状态驱动（D12 注入替身语义）。
- **Outcomes**：
  - **O1 0 任务空态通过**；**O2 会话两态通过**。
  - **O3 失败**：空态渲染布局破败 / 结束会话仍可点 → 红。

### CT-J6-01 任务弹窗与三层叠开 Esc 逐层关闭

- **Preconditions**：Fixture `浮层-叠层`。**第三层 = 夹具弹窗**（`-modal-state-toggle`，§0.1 登记；任务 28 断言不得绑定真实状态切换弹窗）。
- **Input**：①在 Spec 列表点行尾「任务」按钮；②弹窗内点节点/卡片开任务详情浮层；③在第二层触发夹具状态切换弹窗；④依次按 Esc ×3。
- **Output**：①任务弹窗（`-modal-tasks`）打开，宽 ≤1120px，不进入 Spec 详情、停留概览（行点击不冒泡）；②弹窗内默认 AC 连线视图（与详情页同一业务组件、同锚复用）；③三层叠开，逐层遮盖正确，最上层关闭 backdrop blur；④每次 Esc 恰关闭最顶层（顺序：夹具弹窗 → 任务详情 → 任务弹窗），下两层保持，每层关闭后焦点归还该层触发元素，最终回到概览原滚动位置。
- **State**：三层叠开态互斥遮盖；关闭序列后零残留浮层。
- **Side-effect**：无。
- **Invariants**：Esc 恰关一层；焦点逐层归还；backdrop blur 只在最上层。
- **Outcomes**：
  - **O1 任务弹窗通过**；**O2 三层叠开通过**；**O3 Esc 逐层通过**；**O4 焦点与滚动恢复通过**。
  - **O5 失败**：一次 Esc 关多层 / 关错层 / 焦点丢失 / 滚动跳顶 → 红。

### CT-J6-02 非 dialog 层 Esc 隔离缝与浮层裁剪/焦点

- **Preconditions**：Fixture `浮层-叠层`（弹窗内可开 MenuSurface 下拉）与 `浮层-焦点`（各浮层开关序列、长页面）。
- **Input**：①任务弹窗内打开状态下拉（MenuSurface，`role="menu"`）后按 Esc；②在有 overflow hidden 裁剪祖先的容器中打开任务详情浮层；③长页面下开/关浮层序列。
- **Output**：①只收起下拉、弹窗保持——非 dialog 层经官方 `Modal.onKeyDownCapture` 键序捕获缝先吃 Esc，不同时关闭所在弹窗；②浮层挂裁剪容器外、完整可见不被 clip；③关闭后页面滚动位置与打开前一致、焦点归还触发元素。
- **State**：缝缺席即红（D1 缝实现的可红守卫）。
- **Side-effect**：无。
- **Invariants**：官方 Modal Esc 保护集合（`role="dialog"[aria-modal]` 与 `role="menu"`）之外的层不在保护集合内——缝是唯一隔离机制。
- **Outcomes**：
  - **O1 Esc 隔离通过**；**O2 裁剪外挂载通过**；**O3 焦点与滚动恢复通过**。
  - **O4 失败**：按 Esc 连弹窗同关（缝缺席）/ 浮层被 clip / 滚动位置漂移 → 红。

### CT-J7-01 基本信息卡与关联文档树

- **Preconditions**：Fixture `Spec 详情-基线`（8 字段齐全、多级文档树、2 悬空）；进入某 Spec 详情。
- **Input**：①观察详情页；②观察文档树；③点目录行；④点悬空文件行。
- **Output**：①自上而下三卡（基本信息、目标与任务、复盘），各段无独立小节标题；基本信息卡左字段区占 54%、固定高 248px，主网格 6 格两列 + 次网格 1 行 2 格；不显示文档路径与代码落位；②树层级缩进 16px 步进、同级文件先目录后、「N 篇在册 · M 篇悬空」计数、悬空文件行琥珀描边胶囊形态（`-doc-row presence='dangling'`）；③目录行展开/收起，树容器内滚不破坏卡片；④悬空文件行打开文档页签占位、页签内显「悬空引用」提示与完整路径、不报错（页签内文案为替代断言口径；真实页签通道归 Desktop 人工 H1）。
- **State**：树计数与夹具清单一致。
- **Side-effect**：无（B 面；存在性现查不缓存归 internal-api）。
- **Invariants**：卡体高度 248px 固定；树容器单滚动条。
- **Outcomes**：
  - **O1 布局通过**；**O2 树渲染与悬空标注通过**；**O3 目录交互通过**；**O4 悬空打开通过**（不报错）。
  - **O5 失败**：显示文档路径/代码落位 / 悬空文件误报错或漏标注 → 红。

### CT-J7-02 复盘卡：时间线与硬指标

- **Preconditions**：Fixture `详情-复盘`（检查点 + 任务事件 + 缺陷登记交错、同刻批量创建、阻塞处置）。
- **Input**：①进入复盘卡；②展开一条时间线条目；③按 ↑ / ↓ / Esc；④观察右栏。
- **Output**：①左时间线右指标布局，卡体高度上限 560px；时间线含检查点/任务事件/缺陷登记归并条目（`-retro-item`）；②原地展开详情（单条），竖线贯通不断开；③↑/↓ 移动选中态、Esc 原地收起且不弹层关闭；④右栏四项硬指标 + 四项流程计数在场（数值口径归集成测，B 验在场与布局）；⑤同刻批量创建合并为一条「创建 N 个任务」；阻塞处置条目红点 + 原因与根因归类两行，无「动态追加」标签与计数（字段裁剪渲染断言）。
- **State**：归并结果与夹具事件一致。
- **Side-effect**：无。
- **Invariants**：卡体 ≤560px；展开单条；无裁剪外字段渲染。
- **Outcomes**：
  - **O1 布局与归并通过**；**O2 原地展开与键序通过**；**O3 同刻合并通过**；**O4 字段裁剪通过**。
  - **O5 失败**：出现「动态追加」/ 阻塞处置渲染无存储依据字段 / 竖线断开 → 红。

### CT-VIS-01 原型对照逐像素比对

- **Preconditions**：§2 三要素登记在案；`prototype-baseline` / `prototype-detail` 场景与 §2.1 十页段映射；确定性前提逐项满足；基线已录。
- **Input**：对十个页段逐一元素级截图比对（`toHaveScreenshot`，容差按 §2.3）。
- **Output**：每段 diff 像素比在容差内。
- **State**：壳与基线共用同一 prototype-dataset（数据漂移即红）。
- **Side-effect**：diff/actual 产物落 `e2e/test-results-workbench-harness/`（不入 git）。
- **Invariants**：无人工裁量——超阈值即红；官方件映射豁免（SegmentedControl ↔ `.tt-seg`）与两条登记的结构替代段之外不允许无声豁免（§2.4）。
- **Outcomes**：
  - **O1 全段通过**。
  - **O2 反例注入可红**：`visual-delta` 任一档开启 → 对应页段红（证明阈值可被真实视觉差触发而非恒绿）。
  - **O3 失败**：任一段超容差 → 红（归因三路：fixture 数据 / 实现 / 基线，经 fix/disc 链处置）。

## 4. 断言-契约溯源与执行约束

- 任务 28 的每条 Playwright 断言标注来源条目 id（`CT-*`）；任务 29 收口核实。
- 意向锚回填：任务 28 以真实 DOM 核实 §1.2 锚后盖 `last_anchor_sync`（值 = 核实时点/提交标识）；与约定形态不符时归因上报，不就地改名。
- 执行树与门：`node node_modules/@playwright/test/cli.js test -c e2e/playwright.workbench-harness.config.ts`（run-once，不经 pnpm/npx）；单例 `--grep` 可独立通过；回归口径 = spec 级整跑。
- trace `retain-on-failure`；产物按任务目录约定落 `{task_loop.task_dir}/{issue-key}/` 与 `.forge/tmp/`，不入 git。
