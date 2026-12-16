# Forge 工作台 M2：概览与 Spec 详情

## 用例

```mermaid
flowchart LR
  U[开发者] --> A["在项目概览看尽 Roadmap、Spec、需关注与缺陷"]
  U --> B["进入某个 Spec 看基本信息、目标与任务、复盘"]
  U --> C["检索缺陷台账并看未关闭问题的分布"]
```

## 用户旅程

**一句话**：在「Forge」整页上看尽项目现状，能深入查看某一个 Spec；看任何实体的详情都不离开这一页。

**怎样算做完**：项目概览四块、Spec 详情三张卡、任务三视图（AC 连线 / DAG / 泳道）、任务弹窗与四个详情浮层按设计文档呈现；列表可按状态多选、关键词、来源筛选；界面上的字段和状态都有台账出处。本期只读，不含任何写径。

**意图推断**：new-feature。建在 M1 的骨架层与布局之上。

**所处位置**：Roadmap `forge-workbench` 的 M2，承接 M1，是 M3 与 M5 的前置。

**设计正本**：`specs/forge-workbench-business-page/design/` 下的 `design.md`、`components.md`、`interactions.md`、`ui-usage.md`，以及可交互原型 `design/prototype/index.html`。

## 能力现状

本节回答「哪些已经具备、哪些需要开发」。判断依据是各域现有的数据模型、host 内部函数，以及界面侧能调到的读接口（Typert Remote）。三者不是一回事：模型里有、host 能算，不等于界面取得到。

### 已具备（界面现在就能调到）

| 能力 | 出处 |
|---|---|
| Roadmap、里程碑、Spec、Goal、AC 的字段、枚举与状态 | spec 服务的数据模型与状态机 |
| Roadmap 详情含里程碑序列与里程碑 AC 条目；Spec 详情含 Goal 与 AC | spec 服务的界面读径 |
| 里程碑挂链 Spec；里程碑 AC 条目指向 Roadmap AC；实体级达成派生 | spec 服务的里程碑与派生读面 |
| 任务的字段、状态机、验收判据与 AC 的文字对齐规则 | task-loop 的任务域与 `ac-match` |
| 任务清单与任务图（依赖边集 `TaskGraphEdge`）的界面读径 | `forgeTasks.list`、`forgeTasks.graph` |
| DAG 布局算法与泳道列投影的纯函数 | `plugins/project/ui/dock-tabs/overview/task-tab/` 的 `layoutDag`、`swimColumnsOf`（现位于 project 的 UI 层，工作台引不到，需上提） |
| 缺陷的基础字段、状态、前驱指针与基础检索 | project 的缺陷台账服务（`forgeBugs.list`） |
| 项目目录信息的查询 | project 的目录查询 |
| 官方组件库（`Modal`、`MenuSurface`/`Menu`、`Tag`、`StateDot`、`Tooltip`、`Toast`、`Input`、图标库） | `@deepseek-ai/dsh-client-ui-primitives@0.2.2-rc.5` |

### 需要开发

| 编号 | 能力 | 说明 |
|---|---|---|
| D1 | 工作台的全部界面组件与页面装配 | `plugins/forge/ui/workbench/` 下尚无界面代码；本期新增 `blocks/`、`detail/` 与所需原子补件，改造 `page/` |
| D2 | 需关注三域读面轻组合 | task-loop（阻塞/中断任务）、project（未关闭缺陷）、spec（待人工裁决流转）各自提供纯读面，由工作台装配层在前端轻组合；不放进 M5 待删目录，不新增 forge host 跨三插件聚合服务 |
| D3 | 缺陷服务端筛选、按链根分页与统计聚合读面 | 遵循 `plugins/project/ui/dock-tabs/overview/overview-data.ts` 的「搜索过滤服务端承载」Hard Rule：host 承载状态/关键词/来源/类型筛选、按链根分页且整链随根返回、统计栏三个面板（未根治的复发链、待处理、未关闭问题集中的类型）聚合出参 |
| D4 | 里程碑 AC 与 Spec Goal AC 的判据对齐读面 | 对应关系不落字段，按 `ac-match.ts` 完整规则推导 |
| D5 | 复盘时间线归并读面 | 检查点、任务事件、缺陷登记按时间归并；同一时刻批量创建合并为一条；阻塞处置仅输出台账已有的原因与根因归类；首版不含「动态追加」 |
| D6 | 在 DSH 文档页签中打开文件 | 拆解前核销官方页签通道并定义打开动作接口边界 |
| D7 | 判据对齐的完整口径复核 | 对齐 `ac-match.ts` 四条规则（trim+全半角折叠、精确相等优先于前缀、≥60% 前缀、任务内存在互为真前缀判据时禁用前缀对齐、空串不对齐） |
| D8 | 检查点的界面读端点 | 标记与四项硬指标算法现成（`computeCheckpointMetrics` / `computeMetrics`），需在 task-loop Remote 暴露界面读端点 |
| D9 | 缺陷读面补「来源」字段与按来源筛选 | 台账已有来源执行单元列，并入 D3 的 host 读面与筛选入参 |
| D10 | 里程碑与其所挂 Spec 的直接关联 | 现有读径只给所挂 Spec 的数量，需补带里程碑唯一标识的直接关联，避免反查错配 |
| D11 | Spec 关联文档的清单读面 | 详情读径只返回一篇登记文档，需补多文档清单及磁盘存在性现查 |
| D12 | 任务执行会话的标题与结束态 | 先定义 `会话概要(sessionId) → { 标题, 已结束 }` 接口边界；拆解前核销官方会话接口封装 |
| D13 | 项目目录的可达性探测 | 定义目录可达性探测接口，在既有目录解析之外区分可达、悬空与不可达异常 |
| D14 | DAG 布局与泳道列投影上提 `lib/` | `layoutDag`、`swimColumnsOf` 及其常量现位于 `plugins/project/ui/`，工作台不可跨插件引 UI；上提为 `lib/` 纯函数后工作台与退役前的总览共用。不另写一份，避免两处布局漂移 |

### 缺陷遵循服务端承载纪律

仓内既立 Hard Rule「搜索过滤服务端承载，前端禁全量拉取本地过滤」（`plugins/project/ui/dock-tabs/overview/overview-data.ts`）。若前端只拉单页再本地拼链或计数，分页会截断复发链并使统计失真。因此缺陷筛选、按链根分页（整链随根返回）与统计面板全部由 `plugins/project/host/bugs/` 聚合承载（D3/D9），复用既有 `buildBugChainContext` 同源前驱指针算法，不将 agent 工具读径 `getBug` 搬到界面，也不再需要把 `project/ui` 里的 `bugChainGroups` 上提到 `lib/`。

### 已裁决事项（无未决项）

1. **动态追加**：首版裁剪，不呈现「动态追加」标签与计数（台账无首批标记，不造概念、不扩表）。
2. **阻塞处置**：时间线与详情仅呈现台账已有字段（阻塞原因 + 根因归类），不呈现无存储依据的处理方式与处理结果。
3. **界面措辞**：按原型与 `ui-usage.md` §3 定稿。
4. **缺陷统计与复发链**：走 host 服务端聚合与按链根分页（D3）。

## 方案

细节全部在设计文档里，本节只列结论与工程约束。

### 页内两个页面与导航

- **项目概览**：默认页。主区三行：Roadmap 全景通栏；Spec 列表与需关注并排（Spec 列表在左）；缺陷通栏。主区宽度 < 900px 纵向堆叠（缺陷块统计在上、列表在下）。
- **Spec 详情**：按 slug 进入。自上而下三张卡：基本信息、目标与任务、复盘；各段间无独立小节标题。
- **项目跟随与竞态守卫**：当前 `projectId` 跟随宿主左栏项目列表或当前活跃会话所属项目；按项目分别保存筛选状态；快速连续切换项目时按请求序号递增作废过时响应，中间态冻结既有展示面经覆盖层提示，禁止闪空（对齐 `DESIGN.md` 状态切换稳定性）。
- 页内切换不动侧栏与顶栏结构，进入详情保存概览滚动位置，返回时恢复。

### 顶栏

面包屑 `Forge › 项目名称 › Spec slug`，后两级是胶囊；悬停出官方 `Tooltip` 提示，不用原生 `title`。项目名称提示列出四个目录，**仅可达目录**带复制图标，不可达目录标异常且无复制图标；复制成功经官方 `Toast` 在屏幕中央上方提示。

### Roadmap 全景与 Spec 列表

- Roadmap 两行，展开为里程碑卡片（标题单行省略）。Roadmap 详情与里程碑详情用官方 `Modal` 浮层（宽上限 1120px），左右两列加连线：Roadmap 详情连线为承载指向（零承载标「未承载」）；里程碑详情连线按判据文字对齐推导（对不上标「未覆盖」，所挂 Spec 全无 Goal AC 时标「暂无 Goal AC」）。
- Spec 列表两行（首行名称、状态胶囊、AC 条数、行尾「任务」按钮；次行所属 Roadmap 与里程碑），无编号、无进度条、无执行态文字。
- 行尾「任务」按钮：点击不进入 Spec 详情、停留在项目概览，打开任务弹窗。

### 需关注

- 三域读面在工作台装配层轻组合：task-loop 的阻塞与中断任务、project 的未关闭缺陷、spec 的待人工裁决流转（Roadmap / 里程碑处于「待验收」，或 Spec 处于「待评审」「待验收」）。
- 已了结条目（已进入终态或不再处于待处理状态）渲染灰点并排在未了结条目之后。

### 缺陷

- 左右两栏各占一半：左列表（状态点 + 摘要 + `error_type` 标签，复发链折叠为一行）、右统计栏三面板：「未根治的复发链」「待处理」（大数「N 条未关闭」+ 堆叠比例条 + 图例「待修复 N / 无法复现 N / 其中复发 N」）「未关闭问题集中的类型」。
- 服务端承载状态、关键词、来源、类型筛选，按链根分页、整链随根返回；统计栏数据由 host 聚合端点提供。

### 筛选组件

- 卡头右侧：状态多选下拉、关键词搜索框（带重置图标），缺陷多一个「来源：」单选下拉。
- 三个列表的空态均复用 `@dsh-forge/lib-ui/components` 的 `EmptyState` 且带「清除过滤」按钮；排序：Spec / 任务活跃优先、终态垫底；缺陷为状态序（待修复→无法复现→已修复→已关闭）、链内复发次数多者优先、登记时间倒序，host 聚合出参同口径；默认 10 条，展开更多每次 10 条。块卡阴影 `elev2`、卡底与页面底同为白，分层靠边框与阴影；`elev3` / `elevation-prominent` 只用于浮层与下拉。

### Spec 详情

- **基本信息**：左字段区占 54%，固定高度 248px，为两个网格——主网格 6 格两列（标题｜标识（slug）、Roadmap｜里程碑、状态｜档位）+ 次网格 1 行 2 格（AC｜创建 / 更新，无底边分隔线）；横竖分隔线由格边框在网格间隙透出底色形成；字段名 11px、值 13px（slug 等宽 12px）、档位为 mut 胶囊；标题与其他字段同样式、不独占一行。右侧关联文档目录树（缩进 `14+16×层`），点文件在 DSH 文档页签打开；悬空文件同样打开页签、页签内显「悬空引用：该文档路径当前不存在（可能尚未产出或已被移动）。」与完整路径，行内为琥珀描边胶囊 + 红字文件名，不报错。
- **三视图切换**：复用官方 `SegmentedControl`（三段、受控、tablist；primitives 实有此件），外观以官方件为准；原型自绘 `.tt-seg` 让位（对齐 dsh 优先于对齐原型自绘件），视觉比对该子件登记豁免。
- **目标与任务**（三视图卡）：卡头带分段切换，默认 AC 连线，可切 DAG / 泳道。
  - AC 连线：左列按 Goal 分组，右列为任务行（两行，首行编号/标题/状态胶囊/AC 条数，次行执行会话），中间 1px 灰色连线按 `ac-match.ts` 推导；目标卡收起时连线从卡头出发；主区 < 900px 隐藏连线。
  - DAG：只展示任务，不展示 AC 连线。节点 190×72、横距 14、纵距 40，前置在上，前置已完成的边为绿色，完成节点淡化，底部图例；画布上限 62vh，超出内部滚动。
  - 泳道：只展示任务。按 `TASK_STATUSES` 八态分列，非空列定宽 178px、空列收窄；列头 26px 胶囊粘在顶部并带不透明底色，纵向滚动时卡片不与列头重叠。
  - DAG 节点与泳道卡片点击打开任务详情浮层（官方 `Modal`），内容与行内展开的任务详情一致。
- **任务弹窗**：Spec 列表「任务」按钮打开，官方 `Modal`，宽档上限 1120px；内容与详情页中段是同一个业务组件，默认落 AC 连线。0 任务的 Spec 在 DAG / 泳道下显示「该 Spec 暂无任务」。
- **叠层规则**：任务弹窗 → 任务详情 → 状态切换可三层同时存在；Esc 只关最顶层，关闭后焦点回到触发元素。弹窗内的非 dialog 层（下拉、行内展开详情、复盘时间线）不在官方 Modal 的 Esc 保护集合内（官方只认 `[role="dialog"][aria-modal]` 与 `[role="menu"]`），须经官方 `Modal.onKeyDownCapture` 键序捕获缝先吃 Esc，不同时关闭所在弹窗；三层叠开时最上层关闭 backdrop blur，避免多重模糊叠加。
- **筛选显示即生效**：点统计栏的状态图例或类型行产生的附加筛选，在卡头筛选条显示为已生效条件（状态多选勾选对应项），条数口径随之切为「命中 / 总数 条」；卡头与统计栏显示的筛选 = 实际生效的服务端筛选。
- **DAG / 泳道样式对齐**：几何、行高、16px 缩进、无分隔线按 `plugins/project/ui/dock-tabs/overview/task-tab/` 现值；节点卡与泳道卡圆角 10px、列头胶囊 9px 是现有视图的 dsw-raw 原型刻度，按 DESIGN.md 的 dsw-raw 豁免模式登记，不归到四档令牌（用户裁决 2026-12-16）。
- **承接**：M1 留下的 `WorkbenchFrame.containerWidth` 测试驱动 props（bug 7f1762c5）在本期复核——M2 接真实业务后若测试可经夹具容器尺寸实现，则移除该 props。
- **复盘**：左全流程时间线（原地展开详情，支持 ↑/↓/Esc，阻塞处置仅展示原因与根因归类两行，无动态追加），右四项硬指标（与 `metrics.ts` 同口径）与四项流程计数（任务、已结算、阻塞处置、缺陷）；卡体高度上限 560px。

### 数据刷新、降级与可观测性

- **刷新模式**：Spec/Roadmap 面订阅 `forgeSpecs.follow` 流；任务面订阅 `forgeTasks.follow` 流；缺陷列表与统计、复盘卡、详情浮层走快照读 + 筛选/操作后重取。非激活期间断开订阅、不发起拉取、不启动定时器；重新激活后重连并冻结覆盖层刷新。
- **降级**：依赖服务在场性由页面装配或统一取数包装层在调用点现查不缓存；需关注块三域各自独立降级——单域缺席只降级该域子区块，其余域照常；服务缺席的区块错误态文案「<块名>暂不可用」+ 重试，过禁用词清单。
- **宿主服务读取口径**：工作台服务（及宿主其它可选服务）按 2026-12-16 用户裁决优先 `ctx.inject(['desktopWorkbenches'], scoped => …)` 子 fiber 内具名直读 `scoped.desktopWorkbenches`，不用装载期 `ctx.get` 严格模式（同批启动时提供方 fiber 尚未 active 取不到，M1 判例 bug 29a7ab8e）。
- **订阅按项目隔离**：`forgeSpecs.follow` / `forgeTasks.follow` 的订阅以当前 `projectId` 重建或按项目过滤，切换项目即在途流事件作废，与快照重取共用请求序号守卫，杜绝串台。
- **可观测性**：所有诊断事件使用 `forge-workbench.*` 前缀（如 `forge-workbench.service-unavailable`、`forge-workbench.read-failed`），宿主侧走 `emitDiag`，UI 侧走注入的诊断发射面，禁止直落 `console`。

### 组件组织

沿用 M1 边界：业务组件按数据来源域分目录（`blocks/spec/`、`blocks/task-loop/`、`blocks/project/`），只由原子组件与官方组件（`Modal`/`MenuSurface`/`Tag`/`StateDot`/`Tooltip`/`Toast`/`Input`/官方图标库）拼装；`detail/` 本期新增，只收属性与回调、不引用 `blocks/`，由 `page/` 装配；`atomic/` 仅补官方缺件。

### 不呈现的内容

- 逐条 AC 的达成标记与逐条计数（台账只有实体级达成）。
- 里程碑的「达成就绪」（台账无此概念）。
- Roadmap 与里程碑的「预检报告结论」（台账无预检字段）。
- Spec 的文档路径、代码落位（前者并入关联文档树，后者台账无此字段）。
- 复盘时间线的「动态追加」标签与计数、阻塞处置的「处理方式」与「处理结果」（首版裁剪，台账无存储依据）。

## 关键术语

- **检查点**：实现检查点，按执行单元记录的时间线，由 `record_impl_checkpoint` 写入。
- **复盘**：查看某一个 Spec 所在执行单元的全流程时间线与硬指标。
- **四项硬指标**（与 `plugins/task-loop/host/domain/checkpoints/metrics.ts` 同口径）：首过完成率（首次结算即成功的任务数 ÷ 已结算任务数）、返工提交比（非 fix 链根任务的 `blocked` 结算行数 ÷ 结算总行数）、评审波数（`review-wave-N` 计数）、修复密度（按最新 `success` commit 去重后的修复链数 ÷ 已结算任务数）。
- **需关注**：阻塞与中断任务、未关闭缺陷、待人工裁决流转（Roadmap/里程碑待验收、Spec 待评审与待验收）的轻组合集合；已进入终态或已解决者为「已了结」并置底。
- **未承载**：Roadmap 的某条 AC 没有被任何里程碑指向。
- **未覆盖**：里程碑的某条 AC 与所挂任何 Spec 的 Goal AC 都对不上。
- **判据对齐**（与 `plugins/task-loop/host/domain/tasks/ac-match.ts` 同口径）：去首尾空白并折叠全半角（空串不可对齐）；精确相等优先于前缀；前缀要求短方 ≥ 长方 60%；任务判据集内存在互为真前缀的两条时，该任务禁用前缀对齐。

## 可测性与取证口径

- **注入缝与替身边界**：各域业务组件通过 props 接收读面句柄接口；服务在场性现查与诊断发射收敛在页面装配/取数包装层；D6（文档页签打开）、D12（官方会话概要）、D13（目录可达性探测）在实现前先定义可注入接口边界。所有替身仅在测试进程经注入缝进入，正式装配零替身痕迹。
- **契约先行与资产落位**：测试旅程与契约文档按 `docs/conventions/testing/core.md` 落本容器 `testing/` 目录；断言锚一律使用契约声明的稳定 `data-dswf-*` 属性，不照搬 `.forge/tmp/proto-smoke/proto-smoke.cjs` 的 class 与坐标锚。
- **布局不进 vitest 单测原则**：凡依赖真实布局引擎的几何结果一律不写成 vitest 单测，全部落到**独立壳（Fixture 模式）Playwright 真浏览器自动取证**。
- **独立壳双模式（沿用 M1 底座 `tests/workbench-harness/`）**：
  - **Fixture 模式（默认，本期必选）**：接入 M2 四块、Spec 详情、任务三视图、任务弹窗、四个详情浮层与各类边界夹具（空态、0 任务 Spec、悬空文档、不可达目录、复发链、服务缺席、快速切换竞态），供人工独立打开验 UI 效果，并由 Playwright 在真实 Chromium 自动验证全部几何与交互断言（三行最小高度 388/388/444px、默认完整显示 5 条、无整页横向溢出、单条滚动条、堆叠态统计在上列表在下、里程碑单行省略、浮层 1120px 上限与连线几何/悬停高亮、任务弹窗连线端点对齐、DAG 节点与边、泳道列宽与滚动列头遮挡、基本信息卡 248px / 复盘卡 560px / 文档树内滚、浮层挂裁剪容器外与焦点恢复、三层叠开与 Esc 逐层关闭、面包屑悬停提示不换行与复制 `Toast` 居中）。
  - **实连模式（可选增强，已通过 Spike `.forge/spikes/workbench-live-mode/README.md` 实证条件可行）**：前置条件为 `test-host` 在跑且隔离 home 已造数。在测试目录提供同源代理适配（启动时 token 换 cookie，转发时改写 `Host`/`Origin`/`Cookie`，支持一元 `POST /api/<ns>/<method>` 与流 `WS /api/remote.mux`），用于对着真实 `dsh web` host 核验端点契约与真实数据渲染。落地时须同步加入 `AGENTS.md` §1.8 的 `FORGE_COMBO_E2E=1` 例外枚举，遵守版本双校验、官方 dsh 代际核对与单 worktree 串行排队约束，不阻塞 Fixture 默认主线。
- **四层验证分工**：
  - `function`（vitest 单测）：判据对齐四条规则、未承载/未覆盖判定、目录树相对路径聚合、时间线批量归并、排序/计数格式、需关注轻组合与已了结分类。
  - `internal-api`（vitest 集成测试）：三插件新增 host 读端点（D3/D4/D5/D8/D9/D10/D11/D13）与进程内组件逻辑流（服务缺席降级与诊断日志、非激活断开订阅、项目快速切换竞态作废）。
  - **独立壳 Playwright 真浏览器测试（Fixture 默认，实连可选）**：覆盖全部几何、连线、滚动条、省略、浮层裁剪与交互断言（含 DAG 节点与边几何、泳道列宽与滚动列头遮挡、三层叠开与 Esc 逐层关闭），不记欠账。
  - `ui` 真机取证：dsh web 上自动守「服务缺席零差异与非空 DOM」两条；**Desktop 人工走查欠账收窄至 2 项纯 Desktop 真壳项**：
    1. 点关联文档在真实 DSH 文档页签中打开（D6 真实装配链）
    2. Desktop 真机下真实数据承载与主题切换抽验（确认真实壳视觉与独立壳一致）

## tiers 交付档位

`ui`、`internal-api`、`function`。

- `ui`：独立壳 Playwright 真浏览器自动取证（Fixture 默认、实连可选）+ 两项 Desktop 真壳人工走查欠账 + dsh web 服务缺席自动取证。
- `internal-api`：三插件新增 host 读端点（D3/D4/D5/D8/D9/D10/D11/D13）与注入句柄的组件集成测试。
- `function`：判据对齐、未承载/未覆盖、目录树聚合、时间线归并、需关注分类、筛选计数等纯逻辑单测。

## 改动范围

| 路径 | 动作 | 说明 |
|---|---|---|
| `plugins/forge/ui/workbench/blocks/**` | 新增 | 四块、需关注三域轻组合与 Spec 详情业务组件 |
| `plugins/forge/ui/workbench/detail/**` | 新增 | Roadmap / 里程碑 / 缺陷三个详情浮层与任务详情浮层（只收属性回调，不引 `blocks/`） |
| `lib/**` | 新增 | `layoutDag` 与 `swimColumnsOf` 及布局常量，自 `plugins/project/ui/dock-tabs/overview/task-tab/` 上提（D14） |
| `plugins/project/ui/dock-tabs/overview/task-tab/dag-layout.ts`、`task-tab-model.ts` | 修改 | 上提后改为从 `lib/` 引，行为零变化 |
| `plugins/forge/ui/workbench/atomic/**` | 新增 | 仅补官方缺件：下拉触发钮与多选态、滚动列表、卡头 |
| `lints/lint-imports.mjs` | 修改 | 业务目录（`blocks/`、`views/`、`session/`）与 `detail/` 自身的引用禁令及其负样例（M1 只把它们列为被禁目标）；受保护文件，改前经用户批准 |
| `DESIGN.md` | 修改（如有新自绘形态） | 登记 DAG 节点卡 / 泳道卡 10px、列头胶囊 9px 的 dsw-raw 原型刻度豁免 |
| `plugins/forge/ui/workbench/page/**` | 修改 | 页面装配、读面句柄注入与服务在场性现查封装 |
| `plugins/project/host/bugs/**` | 修改 | 缺陷服务端筛选、来源字段与过滤、按链根分页整链返回、统计聚合端点 |
| `plugins/project/host/**` | 修改 | 目录可达性探测读面（D13） |
| `plugins/spec/host/**` | 修改 | 判据对齐读面（D4）、里程碑所挂 Spec 直接关联（D10）、关联文档清单读面（D11） |
| `plugins/task-loop/host/**` | 修改 | 复盘时间线归并读面（D5）、检查点界面读端点（D8） |
| `tests/workbench-harness/**` | 修改 | 接入 M2 Fixture 场景与 Playwright 真浏览器几何/交互断言；可选增实连模式同源代理传输适配（不进正式产物） |
| `specs/forge-workbench-business-page/design/*.md` | 修改 | 设计正本 |
