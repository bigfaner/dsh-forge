# Forge 工作台 M5：project 总览页签退役

## 用例

```mermaid
flowchart LR
  U[开发者] --> A["只在工作台里看项目全景"]
  U --> B["继续在侧栏用项目列表"]
  P["单独安装某插件的用户"] --> C["照常使用该插件自带的界面"]
```

## 用户旅程

**一句话**：「Forge」工作台上线后，撤掉 project 的总览页签，项目全景只在工作台里看；项目列表和各插件单独安装时的界面原样保留。

**怎样算做完**：右栏停靠区不再出现 project 的总览页签与它的入口菜单项；装了全家桶且处于工作台时右栏也不出现 task-loop 的兜底概览；左栏项目列表照常可用；只装 task-loop、knowledge 等单个插件时它们的界面照常；退役后不留下悬空的注册、通道、跨插件状态或测试锚。

**意图推断**：cleanup。旧入口在新入口验收后退役。

**所处位置**：Roadmap `forge-workbench` 的 M5，M1–M4 全部验收后启动。

## 能力现状

2026-12-13/14 核对 `plugins/project/ui` 与跨插件引用。总览页签不是一块孤立界面，它同时是另外三样东西的宿主，退役会触发一条连锁。

```mermaid
flowchart TB
  A["删 project 总览页签"] --> B["桥的登记点消失<br/>（登记点在该文件里）"]
  A --> C["project 不再占页签键"]
  B --> D["task-loop 兜底读不到项目上下文"]
  C --> E["task-loop 兜底注册生效"]
  D --> F["全家桶用户右栏出现<br/>无项目上下文的任务概览"]
  E --> F
```

### 要退役的部分

| 内容 | 位置 | 规模 |
|---|---|---|
| 页签注册面：页型类型、keyed body、子槽声明、桥登记 | `plugins/project/ui/overview-dock-face.ts` | 456 行 |
| 项目行右键菜单「打开项目概览」（该文件无其他职责，随步 1 整体退役） | `plugins/project/ui/workspace-menu-face.ts` | 352 行 |
| 概览主体及全部子页、抽屉、弹窗 | `plugins/project/ui/dock-tabs/overview/**` | 约 9,500 行 |
| 通道式 RPC 客户端、Typert 兼容传输、worker 会话与桶出口（已核实消费方全在被删范围内，全部删除） | `plugins/project/ui/dock-tabs/{rpc-channels.ts,typert-transport.ts,worker-session.ts,index.ts}` | 约 780 行 |
| 概览装配体、子槽宿主、弹窗挂载面 | `plugins/project/ui/dock-tabs/dock-tabs.tsx` | 678 行 |
| 自解析锚定与桥镜像 | `plugins/project/ui/dock-tabs/{anchor-resolver.ts,self-anchor.ts,bridge-mirror.ts}` | 267 行 |
| 跨插件共享状态「桥」 | `lib/ui/src/workbench-service.ts` | 359 行 |
| knowledge 的「知识库目录」只读节 | `plugins/knowledge/ui/knowledge-dir-section.tsx` 及其在 `faces.ts` 的注册 | 约 110 行 |
| 对应测试 | `dock-tabs/**` 45 个、`overview-dock-face.test.ts`、`task-dialog-overlays.test.tsx`、`workspace-menu-face.test.ts`、`lib/ui/src/workbench-service*.test.ts`、`tests/cross-plugin/workbench-bridge.test.ts` | — |

### 不能跟着删的部分

| 内容 | 谁还在用 | 处置 |
|---|---|---|
| `keyed-section.ts`、`DSWF_OVERVIEW_TAB_KEY`、`PRIORITY_PROJECT_OVERVIEW_OWNER` | task-loop 兜底（步 0 过渡期间与单装形态） | 保留（步 3 清理死子句后如不再需要 `PRIORITY_PROJECT_OVERVIEW_OWNER` 再另行收口） |
| `official-seams.ts` 的 Bug 台账页签两段注册 | 独立的 Bug 页签，不依赖总览 | 保留，已核对无引用 |
| `session-actions.ts`、`bug-refs/` | 会话动作与缺陷引用 | 保留，已核对无引用 |
| task-loop 的兜底概览与 `self-anchor.ts` | 只装 task-loop 或原生会话模式时的唯一任务界面 | 保留，改判定条件 |
| host 侧数据与 RPC 面 | 工作台读径 | 保留 |
| `lib/ui/src/forge-remote-namespaces.ts` 的 `ForgeRemoteNamespaceFace` / `ForgeRemoteFace` / `namespaceFaceOf` | 全仓实查仍有 `plugins/project/ui/rpc.ts`、`plugins/knowledge/ui/rpc.ts`、`lib/ui` 泛型路径 `createForgeRpcCore` 及十余存活测试引用 | **本 Spec 不删**；维持 `AGENTS.md` §1.12 原文并在步 3 退役 pin 中显式登记残余欠账（四包类型重构另立后续项） |

### 关于「知识库目录」只读节

它挂在总览页签下，随页签消失，**不承接**。理由：

- 它与工作台无关，只是碰巧挂在要删的页签上。
- 它只做一件事：显示知识库路径。工作台顶栏的项目名称悬停提示里已有同一信息。
- 它按固定规则推导路径，不读用户配置；用户在设置里改过知识库位置时它显示的是错的。工作台顶栏调目录查询工具，显示的是实际生效的路径。迁移等于把缺陷带过去。

失去的只是「不用悬停即可见」。本 Spec 接受这一点。

## 方案

### 移除什么

- project 在右栏停靠区的总览页签注册。
- 项目行右键菜单的「打开项目概览」（`workspace-menu-face.ts` 整体退役）。
- 概览主体及其全部子页、抽屉、弹窗。
- 仅供上述界面使用的通道式 RPC 客户端、Typert 兼容传输、worker 会话、桶出口、自解析锚定与桥镜像（`dock-tabs/` 下整批删除）。
- 跨插件共享状态「桥」整体。
- knowledge 的「知识库目录」只读节。

### 保留什么

- 左栏项目列表。
- 各插件单独安装时自带的界面，包括 task-loop 的兜底概览。
- host 侧的数据与 RPC 面。

### 桥为何整体退役

桥承载四样状态，退役后的去向：

| 状态 | 去向 |
|---|---|
| 任务弹窗、转移对话框 | 只有总览页签消费，随页签退役 |
| 任务聚焦 | 全仓生产代码无写入方，移除 |
| 项目上下文 | 唯一登记点在被删文件里；唯一剩余消费方是 task-loop 兜底，改为自解析 |

桥的唯一登记点是 `overview-dock-face.ts` 的 `provideWorkbenchBridge` 调用，另一个写面在随步 1 整体退役的 `workspace-menu-face.ts`。两处都在删除清单里。硬留就得给桥另找登记处，而它剩下的唯一用途是给兜底供项目上下文——这个用途有现成替代（`plugins/task-loop/ui/self-anchor.ts`）。

### task-loop 兜底改判定（步 0）

兜底现在靠「project 是否以优先级 0 占了同一个页签键」决定显不显示。为避免步 0 合入后、步 1 执行前在 `dsh web` 全家桶上与 project 撞同 id 页型注册，步 0 采用**合取判定**：

- 注册兜底的条件：**未处于工作台激活态** 且 **project 未占概览键**（保留现有 `projectPresent()` 作为第二子句）。
- 步 0 期间 project 仍在场 → 第二子句恒为假 → **行为零变化，不撞同 id 页型**。
- 步 1 摘除 project 页签注册后，第二子句自然为真，判定完全由工作台状态决定：
  - 工作台在场且处于激活态 → 不注册兜底；
  - 装全家桶但处于原生会话模式（工作台服务在场但 `state.active === null`），或服务不在场（`dsh web`、只装 task-loop） → 注册兜底，项目上下文走自解析（`plugins/task-loop/ui/self-anchor.ts`）。
- **判定时机（已裁决）**：注册形态在 `ctx.inject(['desktopWorkbenches'], scoped => …)` 子 fiber 内按具名服务现查一次后定格，不做运行期动态重绑（不订阅 `desktopWorkbenches.subscribe`）。该查询属一次性决策，消费点不再读取工作台状态，不存在 §1.6 意义上的缓存；每次插件重载重新现查。不用装载期 `ctx.get` 现查：同批启动时提供方 fiber 尚未 active，`ctx.get` 严格模式取不到（M1 判例 bug 29a7ab8e）。兜底概览在插件 apply 内按缺席形态注册并保留撤回句柄——「缺席形态」只相对工作台服务而言（不依赖该服务在场），注册条件仍含「project 未占概览键」（`¬projectPresent()`），该子句保留到步 3 清理；`ctx.inject` 子 fiber 运行即服务在场，其回调现查一次，判定为工作台承载时注销该兜底。这次注销是装载期窗口内随服务首次 active 触发的**一次性动作**，此后不再变化——它不是 subscribe 驱动的持续重绑，与「不做运行期动态重绑」裁决不冲突。服务缺席的宿主上子 fiber 永不运行，兜底保留。装载期窗口内允许兜底有一帧闪现，e2e 在稳定后取证。
- 步 3 清理已成死子句的 `projectPresent()` 与 `slots.subscribe` 重绑逻辑。

### 顺序

四步，每步合入后全量质量门为绿，不留中间态。

| 步 | 做什么 | 完成后的状态 |
|---|---|---|
| 0 | task-loop 兜底改为合取判定（装载期现查工作台激活态 ∧ project 未占概览键） | 行为零变化：无论 Desktop 还是 `dsh web`，project 仍在场，兜底不撞车 |
| 1 | 摘 project 的页签注册与右键菜单（`workspace-menu-face.ts` 整体退役）；knowledge 摘除只读节注册 | 页签消失；兜底按装载期工作台状态决定显隐；其余代码不可达但仍在 |
| 2 | 桥退役：删 `workbench-service.ts`，task-loop 兜底去掉桥订阅、只走自解析，同步跨插件契约测试 | 桥消失；兜底功能不变 |
| 3 | 删不可达代码与测试（含 `dock-tabs/` 全量冻结文件及步 0 死子句）、缩减 lint 基线、新增退役 pin（并登记 §1.12 `lib/ui` 残余欠账）、四包版本递增 | 全仓无指向被删路径的引用 |

步 0 与步 1 的先后不能换。

### 每步预期变红的测试与配置

**步 0**：无。`tests/cross-plugin/workbench-bridge.test.ts` 与既有 `dock-tabs-face` 双形态测试仍绿（project 登记点未动）。

**步 1**：
- `plugins/project/ui/overview-dock-face.test.ts` → 删除（被测对象已删）。
- `plugins/project/ui/workspace-menu-face.test.ts` → 整体删除（被测文件整体退役）。
- knowledge 装配测试中断言 `knowledge-dir` 子槽注册的用例 → 删除该断言。
- `tests/cross-plugin/workbench-bridge.test.ts` → 此时仍引用 `registerOverviewDockFace`，**会红**。步 1 内改为直接构造桥登记或标记过渡，不得留红过夜。
- `tests/structure/` 下扫描 `dock-tabs/` 的 pin → 不红（文件未删）。

**步 2**：
- `lib/ui/src/workbench-service*.test.ts`、`lib/ui/src/ui-seams.test.ts` 中涉及桥的用例 → 删除。
- `tests/contract/cross-plugin-wiring-anchor.test.ts` 及基线中把登记调用钉在 `overview-dock-face.ts` 的条目 → 删除。
- `plugins/task-loop/tests/ui/overview-bridge-converge.test.tsx` → 改写为自解析收敛测试或删除。
- `plugins/knowledge/ui/faces-gate.test.ts` 若断言 `__DSH_FORGE_VIEWS__` 与桥的集成态判别 → 核对后改写。

**步 3**：
- 被删的 45 个测试文件随源码删除。
- `tests/contract/pin-14-rpc-new-channels.test.ts`（锚 `dock-tabs/rpc-channels.ts` 通道名对账）→ 删除对应消费面对账段或整文件退役。
- `tests/structure/d30-native-title-retirement.test.ts`、`tests/structure/knowledge-plugin-migration.test.ts`、`plugins/project/ui/knowledge-retirement.pin.test.ts`（把被删文件/目录或 `rpc-channels-mirror-pin.test.ts` 列入扫描清单）→ 移除对应条目。
- `plugins/project/tsconfig.client.tests.json` → 移除列入的被删测试文件路径。
- `lints/lint-comment-density.baseline.json`、`lints/lint-type-escape.baseline.json`、`lints/lint-long-function.baseline.json` → 删除全部已删 `plugins/project/ui/dock-tabs/**` 冻结面条目（按只减不增规则缩表；其中 `lib/ui/src/forge-remote-namespaces.ts: 1` 保留，并在退役 pin 登记 §1.12 残余欠账，不改 `AGENTS.md` 原文）。

### 删除前的引用审计

步 3 删除测试前，对每个被删源码模块的导出做全仓引用检查：

- 被工作台或其他存活代码引用的纯函数 → 把函数与它的测试一起迁到新位置。
- 无引用的 → 删除，并在退役 pin 文件里逐条记录「已删、无消费方」。

已知需要审计的纯函数模块与锚点：`overview/overview-model.ts`（过滤、排序、折叠状态）、`overview/drawer/detail-model.ts`（任务详情投影）、`overview/task-tab/dag-layout.ts`（M2 已上提 `lib/`，此处只剩转引空壳），以及上述步 3 清单中的契约/结构 pin、`tsconfig.client.tests.json` 与三份 lint 基线。

### 关键术语

- **总览页签**：project 在右栏停靠区注册的那一个页签及其子页。
- **兜底概览**：task-loop 在工作台未激活且 project 未占概览键时注册的独立任务概览。
- **桥**：`forgeWorkbench` 服务键承载的跨插件共享状态。

## 可测性与取证口径

UI 口径与禁用词清单沿用 M1（容器/建卡/任务卡/就绪 等不出现在界面文案；单位 N 条 / N 篇 / 命中 / 总数 条）。

- **dsh web 自动 e2e**（新增一条退役回归旅程，按 `docs/conventions/testing/core.md` 约定树落 `tests/project/overview-tab-retirement/` 并同步扩展 Playwright `testDir`）：总览页签是 project 自己的界面，与工作台无关，在 `dsh web` 上照常渲染。旅程断言：右栏无「项目概览」页签与入口卡；项目行右键菜单无「打开项目概览」，官方项仍在；左栏项目列表可浏览、可新建。锚用稳定 `data-*` 属性。
- **结构 pin**：新增一个退役 pin 文件，断言被删路径全部不存在、全仓无指向它们的 import、扫描根清单已同步，并显式登记 `lib/ui/src/forge-remote-namespaces.ts` 三个兼容导出的 §1.12 残余欠账。这是步 3 的红绿门。
- **契约 pin**：`tests/contract/` 中与桥相关及 `pin-14` 中指向被删 `rpc-channels.ts` 的条目随步 2/步 3 同步清理。
- **跨插件**：`tests/cross-plugin/` 改写或新增用例，验证 task-loop 兜底在装载期工作台激活态（或步 0 期间 project 在场）时不注册、装载期工作台非激活态或服务缺席时注册。
- **工作台承接回归（Goal #4）**：以 M1–M4 既有独立壳 Playwright 与 host 集成测试套件回归验证（本 Spec 不改动工作台代码，不新增工作台用例）。
- **Desktop 人工走查欠账共一项**：只装 task-loop、只装 knowledge、只装 project 三种单装形态下各自界面照常。此项依赖真实安装矩阵，保留人工。

## tiers 交付档位

`ui`、`function`、`chore`。

- `ui`：一项 Desktop 人工走查欠账；dsh web 退役回归旅程。
- `function`：task-loop 兜底合取判定与装载期现查的单测/集成测试；跨插件用例；结构 pin 与契约 pin。
- `chore`：不可达代码与测试的删除、lint 基线冻结面缩表、退役 pin 登记、`project`、`knowledge`、`task-loop`、`lib/ui` 四个包的版本递增。单独成卡，依赖步 0–2 完成。

## 前置依赖

- M1–M4 验收完成。
- M2 已把 `layoutDag` 与 `swimColumnsOf` 上提 `lib/`。
- 步 0 先于步 1 合入（见「顺序」）。
- 建议在 `code-clean` M12–M14 收口后的干净基线上执行，避免与 `task-loop/ui/dock-tabs-face.tsx` 及多份 lint 基线正面冲突。

## 改动范围

代码落位：`plugins/project`、`plugins/knowledge`、`plugins/task-loop`、`lib/ui`（会话工作树 `.forge/worktrees/plugins`）。

| 路径 | 动作 | 步 | 说明 |
|---|---|---|---|
| `plugins/task-loop/ui/dock-tabs-face.tsx` | 改 | 0、2、3 | 步 0 改合取判定（装载期现查工作台激活态 ∧ project 未占键）；步 2 去桥订阅；步 3 清死子句 |
| `plugins/task-loop/ui/self-anchor.ts` | 保留 | — | 兜底的项目上下文来源 |
| `plugins/task-loop/package.json` | 改 | 3 | 版本递增 |
| `plugins/project/ui/overview-dock-face.ts` 及测试 | 删 | 1、3 | 页签注册面与桥登记点 |
| `plugins/project/ui/workspace-menu-face.ts` 及测试 | 删 | 1、3 | 整体退役（无其他职责） |
| `plugins/project/ui/dock-tabs/overview/**` | 删 | 3 | 概览主体 |
| `plugins/project/ui/dock-tabs/{dock-tabs.tsx,rpc-channels.ts,typert-transport.ts,worker-session.ts,index.ts,anchor-resolver.ts,self-anchor.ts,bridge-mirror.ts}` 及测试 | 删 | 3 | 消费方全在被删范围内，整批删除 |
| `plugins/project/ui/index.ts` | 改 | 1、3 | 去掉对已删模块的 import 与注册调用 |
| `plugins/project/tsconfig.client.tests.json` | 改 | 3 | 移除已删测试条目 |
| `plugins/project/ui/knowledge-retirement.pin.test.ts` | 改 | 3 | 移除对已删 `rpc-channels-mirror-pin.test.ts` 的锚 |
| `plugins/project/package.json` | 改 | 3 | 版本递增 |
| `plugins/knowledge/ui/faces.ts`、`knowledge-dir-section.tsx` 及测试 | 改或删 | 1、3 | 摘除只读节注册 |
| `plugins/knowledge/package.json` | 改 | 3 | 版本递增 |
| `lib/ui/src/workbench-service.ts` 及测试 | 删 | 2 | 桥整体退役 |
| `lib/ui/src/index.ts`、`ui-seams.ts` | 改 | 2 | 去掉桥的导出 |
| `lib/ui/package.json` | 改 | 3 | 版本递增 |
| `tests/cross-plugin/workbench-bridge.test.ts` | 改或删 | 1、2 | 步 1 保绿过渡，步 2 改写为兜底判定用例 |
| `tests/contract/cross-plugin-wiring-anchor.test.ts` 及基线、`tests/contract/pin-14-rpc-new-channels.test.ts` | 改 | 2、3 | 移除桥与被删 `rpc-channels.ts` 契约锚 |
| `tests/structure/**`、`tests/project/**` | 改 | 3 | 同步扫描根；新增退役 pin（含 §1.12 `lib/ui` 残余欠账登记） |
| `lints/lint-{comment-density,type-escape,long-function}.baseline.json` | 缩表 | 3 | 删除 `plugins/project/ui/dock-tabs/**` 冻结面条目 |

**不引入**：不新增 subscribe 驱动的条件装配，不删 host 数据面，不把总览页签下的界面代码迁到工作台，不修改 `AGENTS.md` §1.12 原文。

## 不在本 Spec 范围

- `lib/ui/src/forge-remote-namespaces.ts` 三个兼容导出的四包去耦合重构与逃逸基线归零（在退役 pin 登记残余欠账，另立后续项）。
- 工作台模式与原生会话模式切换时的兜底运行期动态重绑（本 Spec 定为装载期一次性判定，后续可按需基于 `desktopWorkbenches.subscribe` 增强）。
- 其他插件自带 UI 的调整。
- 数据迁移。
- 「知识库目录」信息的常驻呈现。
