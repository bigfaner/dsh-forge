# M2 全景与下钻 · 设计

规格：[../spec.md](../spec.md)（11 Goal · 61 AC）。本篇汇总三份专家产出，按 Goal 对齐 AC；细节以引用的子文档为准，此处不复述。

- 结构与边界：[architecture.md](architecture.md)
- 界面组合、状态、文案与令牌：[ui-usage.md](ui-usage.md)
- 测试分层与取证：[test-strategy.md](test-strategy.md)

## 1. 结构

```mermaid
flowchart LR
  SK[skeleton/] --> PG[page/]
  PG --> BL[blocks/]
  PG --> DT[detail/]
  BL --> AT[atomic/]
  DT --> AT
  BL --> DT
  AT --> LIB[lib/*]
  PG --> PD[page/data/<br/>唯一 Typert remote 触点]
  PD --> LIB
```

| 目录 | 职责 | 禁引 |
|---|---|---|
| `blocks/{roadmap,specs,attention,bugs,spec-detail,shared}` | 四块、需关注三域子区块、Spec 详情业务组件 | `rpc*`、`page/`、`layout/`、`skeleton/`、跨块子目录互引（泄压口 `blocks/shared/`） |
| `detail/{modal-shell,roadmap,milestone,bug,task-detail}` | 四类详情浮层与弹窗壳，只收属性与回调 | `blocks/`（`blocks → detail` 单向允许，反向禁）、`rpc*` |
| `page/` | 页面装配、读面句柄注入、`data/presence.ts` 在场性现查 | — |
| `atomic/` | 仅补官方缺件 | 业务目录、`page/`、数据通道 |

`layoutDag` 与常量整体、`swimColumnsOf`（参数化传 `TASK_STATUSES`）上提至 `lib/ui` 子路径 `/task-layout`；`plugins/project` 侧改 re-export 保持原 import 路径，既有测试原样跑通即行为零变化证据（Goal 9，D14）。

M2 落 `lints/lint-imports.mjs`：`blocks/`、`detail/` 自身禁令与跨块互引判定，配负样例；受保护文件，改前经用户批准。

## 2. 读面装配

- 新增 DTO 全落 `lib/api/dto/`；算法本体（判据对齐、复盘指标）留 host，lib 只放出参形状。
- remote 透传走 `rpc-core` 调用方供型 face；句柄按块切接口经 props 注入：`BugsBlockFace`、`SpecDetailFace`、`DocOpen`、`SessionSummary`、`DirProbe`。
- 在场性现查唯一位置 `page/data/presence.ts`，每个调用点求值、禁 memoize；工作台服务等可选服务按 `ctx.inject` 子 fiber 具名直读。
- `forgeSpecs.follow` / `forgeTasks.follow` 订阅按 `projectId` 重建，切换项目即在途事件作废，与快照重取共用请求序号守卫（Goal 1、Goal 11）。

## 3. 四态与降级分层

| 层 | 承载 | 呈现 |
|---|---|---|
| 页级（M1 覆盖层） | 整页中间态：项目切换、重连冻结 | 冻结既有展示面 + 覆盖层提示 |
| 块级（M2 新增） | 单块取数：加载 / 空 / 错误（含服务缺席）/ 有数据 | 缺席与失败 → 「<块名>暂不可用」+ 重试；空 → EmptyState；需关注块按域下探 |

页级非 ready 时装配层 gate 块级取数。`forge-workbench.service-unavailable` 发射点在 `presence.ts` 现查缺席处，`forge-workbench.read-failed` 在 remote 包装 catch；诊断发射面经 props 注入（Goal 11）。

## 4. 界面要点（按 Goal）

| Goal | 组合与状态 | 来源 |
|---|---|---|
| 1 顶栏面包屑与项目跟随 | 面包屑末级无「Spec」前缀；项目跟随 + 按项目保存筛选 + 竞态序号作废 | ui-usage §1 |
| 2 项目概览布局 | 388/388/444px 三列、900 断点、单滚动条 | ui-usage §2、test-strategy §4 几何口径 |
| 3 Roadmap 全景块 | 里程碑卡 + 完成度；三边界判定（未承载 / 未覆盖 / 暂无 Goal AC） | ui-usage §3、test-strategy §2 判定矩阵 |
| 4 Spec 列表与任务弹窗 | 卡头 + 内滚列表 + 官方 Modal 任务弹窗；按钮不触发行点击 | ui-usage §4 |
| 5 需关注块 | 三域轻组合，单域缺席只降级该域 | architecture §4、ui-usage §5 |
| 6 卡头与筛选 | M1 卡头原子；状态枚举 = spec 七态 / 缺陷四态；**统计栏点选附加筛选同步勾选卡头、条数切「命中 / 总数 条」** | ui-usage §6（用户裁决 B2） |
| 7 缺陷块 | 复发链折叠一行、链根分页整链返回 | ui-usage §7、architecture 读面 |
| 8 Spec 基本信息 | 左字段区 54% 双网格（主网格 6 格两列 + 次网格 AC｜创建/更新）、248px 固定高、间隙透底分隔线；右关联文档树（缩进 14+16×层、N 篇、悬空同样打开页签） | ui-usage §8 |
| 9 目标与任务三视图 | 连线 / DAG / 泳道；几何 190×72、14/40；节点卡 10px、列头 9px dsw-raw 豁免 | ui-usage §9（用户裁决 B3） |
| 10 复盘卡 | 左时间线（↑/↓/Esc）、右四项硬指标 + 流程计数，卡体上限 560px | ui-usage §10 |
| 11 浮层/叠层/降级 | 三层叠开；弹窗内非 dialog 层经 `Modal.onKeyDownCapture` 先吃 Esc；最上层关 backdrop blur；非激活断订阅 | ui-usage §11、architecture §6 |

文案全部过禁用词清单；单位 N 条 / N 篇 / 命中 / 总数 条 / 展开更多（还有 N 条）。

## 5. 给 M3 的接口位

浮层栈 kind 枚举预留 `transition`；Esc 键序捕获与焦点恢复收进 `detail/modal-shell.tsx`；`StatusChip` 预留 `onOpenTransition?` 回调位（M2 不接线）；诊断事件名登记位。不做弹窗内容设计。

## 6. 测试策略（摘要）

61 条 AC 逐条落层见 [test-strategy.md §1](test-strategy.md)：几何 / 浮层 / 叠层主层归独立壳 Playwright（Fixture 模式），纯逻辑穷举归 function（含 D14 上提的 lib 矩阵单测 + task-tab 现值快照对照 + 结构 pin 断无第二份实现），端点契约与降级 / 订阅 / 竞态归 internal-api，dsh web 自动守缺席两条，Desktop 人工恰 2 项欠账（真实文档页签打开、真机真实数据与主题抽验）。18 条反例注入清单与夹具治理（夹具只落 `tests/workbench-harness/` 与集成测内联，M1 `containerWidth` 随本期复核移除）见该文 §5–§7。旅程 / 契约任务应 P0 先建。

## 7. 未决事项

- `lints/lint-imports.mjs` 改动须在拆解派发前取得用户 lint 批准。
- 旅程 / 契约先行任务的归属容器与顺序，拆解时定。
