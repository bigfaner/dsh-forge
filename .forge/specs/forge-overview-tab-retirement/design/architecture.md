# 架构设计：project 总览页签退役（forge-workbench M5）

依据 `spec.md`（6 Goal，四步执行）。只回答装配与删除闭包，不重述 spec 已裁决事实；每条决策给理由。代码实查基线 = 工作树 `plugins`（2026-12-14 状态）。

```mermaid
flowchart LR
  subgraph 步0["步 0：task-loop 兜底改判定"]
    A0["ui/index.ts apply<br/>注册调用点"] --> A1["ctx.inject(['desktopWorkbenches'])<br/>子 fiber：服务在场现查一次"]
    A2["apply 直落：缺席形态注册<br/>（撤回句柄 generation）"]
  end
  subgraph 步1["步 1：摘注册"]
    B1["overview-dock-face.ts 整删<br/>（桥唯一登记点）"]
    B2["workspace-menu-face.ts 整删<br/>（桥唯一写面）"]
    B3["knowledge faces.ts 摘 knowledge-dir 节"]
  end
  subgraph 步2["步 2：桥退役"]
    C1["lib/ui workbench-service.ts 删<br/>index/ui-seams 去导出"]
    C2["dock-tabs-face 去桥订阅<br/>只走 self-anchor"]
  end
  subgraph 步3["步 3：删冻结面 + 缩表"]
    D1["dock-tabs/** 全删 + 结构/契约 pin 缩"]
    D2["lint 基线缩表 + 退役 pin + 版本递增"]
  end
  步0 --> 步1 --> 步2 --> 步3
```

## 1. 步 0：兜底概览的装配形态

### 1.1 代码落点

| 落点 | 动作 |
|---|---|
| `plugins/task-loop/ui/index.ts` 的 apply（现有 `registerDockTabsFace` 调用点旁） | apply 内直落「缺席形态注册」+ 挂 `ctx.inject(['desktopWorkbenches'], scoped => …)` 子 fiber |
| `plugins/task-loop/ui/dock-tabs-face.tsx` | `registerDockTabsFace` 重构为两段：① apply 期无条件走 `registerStandalone()`（注册条件内含 `¬projectPresent()` 现查）；② 新增 `withdrawOverviewFallback(scoped)` 导出——子 fiber 回调具名直读 `scoped.desktopWorkbenches`，读到服务即调用撤回句柄注销兜底三段（页型/body/title）并清 `slots.subscribe` 订阅 |

决策理由：

- **注册放 apply 直落而非子 fiber 内**：子 fiber 只在服务 active 后运行；若注册放子 fiber 内，服务缺席宿主上兜底永不注册，违背「缺席形态注册」语义。apply 直落保证任何宿主都有兜底，服务在场的宿主由子 fiber 随后注销——这正是 spec L109 的「按缺席形态注册并保留撤回句柄」。
- **步 0 期间不删 `rebind`/`slots.subscribe`**：`¬projectPresent()` 第二子句（spec L109 保留到步 3）意味着 project 在场时兜底不注册；`slots.subscribe` 重绑在该窗口仍承担「project 后到注册 → 兜底让位」的让位路径，删除它会让步 0 与步 1 之间出现撞 id 风险。步 3 才随死子句一起删（对应现有 `dock-tabs-face.tsx` L374–391 的 subscribe 段与 L352–367 的 `rebind`）。

### 1.2 撤回句柄保存与 `_reload` 可重入

沿用 M1 先例 `plugins/forge/ui/workbench/skeleton/register.ts`（L34 `disposerOfPreviousApply` 模块级句柄 + L56 重跑先撤销）：

- 兜底三段注册的 disposer 已收进现有 `DockTabsGeneration`（`disposerType/disposerBody/disposerTitle`），`disposeOwn()` 即撤回句柄——**不新增模块级句柄**，改为把 `disposeOwn` 经 `registerDockTabsFace` 返回的 diagnostics 面暴露给 `ui/index.ts`（或直接在 `registerDockTabsFace` 内挂 `ctx.inject` 子 fiber，二选一，推荐后者：句柄与注册同生命周期，不跨模块泄漏）。
- cordis `_reload` 重跑 apply（M1 判例 bug 29a7ab8e）：`ctx.effect` 级联已随旧 ctx 撤销上一代注册（`dock-tabs-face.tsx` L385–391 已 wire），即「重注册前先撤销上次登记」由 ctx 生命周期天然保证；子 fiber 回调内注销前须判 `generation.mode === 'standalone'` 且句柄非空，幂等（`disposeOwn` 已幂等），二次回调零动作。
- 子 fiber 回调不持有 `scoped` 之外的引用；注销动作只调撤回句柄，不反查 slots。

### 1.3 `projectPresent()` 判定来源

不动：`dock-tabs-face.tsx` L153–172 现有实现——`slots.entries(SIDEBAR_RIGHT_PANE_TAB_SLOT)` 槽 ledger 现查，按 `options.key === DSWF_OVERVIEW_TAB_KEY ∧ priority === PRIORITY_PROJECT_OVERVIEW_OWNER`（0）归属，异常 fail-soft 按缺席。步 0 只把它从「形态切换的唯一切换条件」降为「注册条件的第二子句」。

### 1.4 四路径显隐表

| 路径 | project 在场（步 0/步 1 前后差异） | 工作台 | 兜底 |
|---|---|---|---|
| 工作台在场激活 | 在场 | 服务在场，子 fiber 现查 = 承载 | 步 0：`¬projectPresent()` = 假 → 不注册（行为零变化）；步 1 后：apply 注册 → 子 fiber 注销（装载期一帧闪现） |
| 工作台在场非激活（原生会话模式） | 在场/不在场 | 服务在场，`state.active === null` 仍算承载——子 fiber 具名直读只判「服务在场」，不读 active | 同上：步 0 由 project 子句压住；步 1 后注销。理由：spec L108 明确「服务在场但 active===null」归入注册兜底态，但那是**服务缺席**分支的反面描述；L109 裁决口径是子 fiber 运行即注销、不做运行期重绑，非激活期兜底不回补（写进步 0 单测断言） |
| 缺席 + project 在场 | 在场 | 服务缺席，子 fiber 永不运行 | `¬projectPresent()` = 假 → 不注册（四步全程行为零变化） |
| 缺席 + project 不在场（`dsh web`、只装 task-loop） | 不在场 | 服务缺席，子 fiber 永不运行 | 注册并保留——自解析供项目上下文（`self-anchor.ts` 不动） |

## 2. 步 1：桥四状态去向与删除闭包

### 2.1 桥四状态落点（spec L90–96 落实）

| 状态 | 去向 | 装配动作 |
|---|---|---|
| 任务弹窗、转移对话框 | 只被被删界面消费 → 随页签退役 | 步 1 摘注册后不可达；步 3 随 `dock-tabs/**`（`task-dialog-overlays`、`drawer/transition-dialog`）整删，不留承接 |
| 任务聚焦 | 全仓生产代码无写入方（唯一写面 `workspace-menu-face.ts` 随步 1 整删）→ 移除 | 无承接代码；步 2 删接口字段 |
| 项目上下文 | 唯一剩余消费方 task-loop 兜底 → self-anchor 自替代 | `dock-tabs-face.tsx` 的 `OverviewSeat` 已有双源归一（L117 `bridgeProjectId ?? useSelfAnchorProjectId`）；步 0 起兜底注册路径即传 `selfAnchor` 缝（`createOverviewInjectFactory` 已备），步 2 只删桥半边 |
| self-anchor 自替代的装配 | `installSelfAnchorFiber`（`self-anchor.ts` L28）需在 apply 期 `ctx.inject(['sessions','workspaces'])` 子 fiber 内调用 | 实查 `task-loop/ui/index.ts` L126 已有 `installForgeRemoteFace` 子 fiber 装配；同型补一段 inject 子 fiber 安装 `installSelfAnchorFiber`——若现有装配已覆盖则步 0 零动作，步 0 任务卡先核对这一条 |

### 2.2 步 1 删除/摘除闭包（必须同步动，否则出现红中间态）

| 动作 | 同步项 |
|---|---|
| 删 `overview-dock-face.ts` | ① `plugins/project/ui/index.ts` 去掉 import 与注册调用（L197 区块）；② `overview-dock-face.test.ts` 整删；③ `tests/cross-plugin/workbench-bridge.test.ts` 改为直构桥登记（spec L133：不得留红过夜） |
| 删 `workspace-menu-face.ts` | ① `ui/index.ts` 去 `registerWorkspaceMenuFace`（L209）；② `workspace-menu-face.test.ts` 整删 |
| knowledge 摘 knowledge-dir 节 | `plugins/knowledge/ui/faces.ts` 去 `registerKnowledgeDirSection` 调用（L296–305）+ 删 `faces-gate.test.ts` 中 `knowledge-dir` 子槽断言（`KNOWLEDGE_DIR_SECTION_KEY` 相关用例）；`knowledge-dir-section.tsx` 与 `knowledge-dir-face.test.tsx` 步 3 才删（spec L207 允许「改或删」，设计取「步 1 摘注册、步 3 删文件」——注册面摘除即不可达，步 1 改动面最小） |

**步 0/1 先后约束的机制保证**：步 1 摘掉 project 的 `priority 0` 概览键注册后，`¬projectPresent()` 第二子句自然为真——若步 1 先于步 0，`dsh web` 全家桶上 project 页签消失瞬间 task-loop 仍按旧判定订阅重绑，出现同 id 页型注册竞速与「无项目上下文的任务概览」。顺序由 PR 的合入次序承担，步 0 卡的 AC 里加一条「步 1 前置」依赖锁。

### 2.3 每步零中间态

每步合入后全量质量门绿。步内改动按「源码 + 它的测试 + 引用它的 pin/基线」三件套同批提交，不允许只删源码留 pin。步 1 特例：`tests/structure/` 扫 `dock-tabs/` 的 pin 不动（文件未删，spec L134），步 3 才缩。

## 3. 步 2：桥退役落点

- 删 `lib/ui/src/workbench-service.ts` + `workbench-service*.test.ts`；`lib/ui/src/index.ts`、`ui-seams.ts` 去导出；`ui-seams.test.ts` 涉桥用例删。
- `plugins/task-loop/ui/dock-tabs-face.tsx`：删 `createWorkbenchBridgeStore`/`bridgeProjectIdOf`/`workbenchCtxFaceOf`/`bridgeStore` 注入面，`OverviewSeat` 收敛为纯 self-anchor 单源；`overview-bridge-converge.test.tsx` 改写为自解析收敛测试。
- `tests/cross-plugin/workbench-bridge.test.ts`：步 2 改写为「兜底判定」用例（四路径表 §1.4 直接落为用例矩阵）。
- 契约面：`tests/contract/cross-plugin-wiring-anchor.test.ts` 中把 `provideWorkbenchBridge` 登记钉在 `overview-dock-face.ts` 的条目（实查 L1564–1593、L2482–2494 键名单源 pin）随步 2 删；`cross-plugin-wiring.baseline.json` 的 forgeWorkbench 条目（producer/consumer/lib-call 判定段）同步退役——**注意**：`createWorkbenchBridgeStore` 消费方在步 2 拆线，所以基线条目整条退役在步 2，不在步 3。

## 4. 步 3：删除闭包全清单（依赖闭包实查）

### 4.1 源码删除

`plugins/project/ui/dock-tabs/**` 全量（103 个文件，含 spec 未逐名列出的 `overview/overview.css` 族、`task-tab/*.css`、`drawer/drawer.css`、`bug-dialog.css`）；外加 `overview-dock-face.ts`、`workspace-menu-face.ts`、`knowledge/ui/knowledge-dir-section.tsx`（步 1 已摘注册）。

### 4.2 必须同步动的引用面（实查）

| 类别 | 文件 | 动作 |
|---|---|---|
| 转引空壳 | `overview/task-tab/dag-layout.ts`（M2 已上提 `lib/`） | 删空壳前全仓引用审计（spec L149–156）；无引用 → 删；有引用 → 迁至 `lib/` 已有正本即可 |
| 纯函数审计锚 | `overview/overview-model.ts`、`overview/drawer/detail-model.ts` | 逐导出全仓引用检查，结论逐条进退役 pin |
| 结构测试 | `tests/structure/d30-native-title-retirement.test.ts`（L122 目录根 + L150–230 文件清单）、`d36-overview-density`、`d38-chips-reset`、`d43-drawer-density`、`d44-chips-equal-width`、`overview-chips-subtab`、`task-tab-dag-node`、`knowledge-plugin-migration`（L247–254 dock-tabs mirror pin 锚）、`plugin-home-paths`（L33 `dock-tabs/docs/index.tsx`） | 移除被删条目；d36/d38/d44/overview-chips-subtab 四个测试以 `OV` 常量整根指向被删目录，整文件退役而非删条目 |
| project 内 pin | `knowledge-retirement.pin.test.ts`（L16/L141–143 对 `rpc-channels-mirror-pin.test.ts` 的自指豁免锚） | 移除对应段 |
| 契约测试 | `tests/contract/pin-14-rpc-new-channels.test.ts`（L32 锚 `dock-tabs/rpc-channels.ts`） | 整文件退役（消费面已无） |
| tsconfig | `plugins/project/tsconfig.client.tests.json` | 移除全部被删测试路径 |
| e2e | `tests/project/a-faces-direct-mount`（注释锚 dock-tabs 行）、`tests/web/overview-tab-dual-form` | dual-form 旅程随页签退役整删；a-faces-direct-mount 摘 dswf-overview 锚段 |
| 基线 | 见 §5 | 缩表 |

### 4.3 lint 基线缩表（只减不增）——实查超出 spec 清单的部分

spec L147 列了三份基线。实查 dock-tabs 冻结面条目还出现在：

- `lints/lint-long-function.baseline.json`（L4–13，10 条 dock-tabs 条目）
- `lints/lint-weak-assertions.baseline.json`（L4–5，2 条）

**决策：这两份一并缩表**。理由：只减不增规则的红绿门是「基线条目指向的文件必须存在」，dock-tabs 全删后这两份不缩同样红；spec 清单为笔误级遗漏，缩表动作同性质同步骤，不扩权。

保留项：`lib/ui/src/forge-remote-namespaces.ts: 1`（type-escape 基线 L4）与 `lib/ui/src/forge-remote-namespaces.test.ts: 3`、`workbench-service` 条目随步 2 删。

另：`lints/lint-type-escape.mjs` L263 `FROZEN_PREFIX = 'plugins/project/ui/dock-tabs/overview/'` 冻结目录白名单回调——目录删除后该前缀永不再命中，随步 3 一并移除（机制性死代码，与基线同批）。

## 5. lib-ui 三兼容导出：现存消费方实查与欠账登记

`forge-remote-namespaces.ts` 三个冻结导出的**实存消费方**（删 dock-tabs 后仍存活者）：

| 消费方 | 用法 | 性质 |
|---|---|---|
| `plugins/project/ui/rpc.ts`（L34/L69–72） | import 三个导出并 re-export（`namespaceFaceOf` 值导出） | 冻结面转售层——其唯一下游 `dock-tabs/rpc-channels.ts` 步 3 删除后，re-export 仅剩测试消费（`rpc.forge-face.test.ts` L74 族） |
| `plugins/knowledge/ui/rpc.ts`（L24） | `ForgeRemoteFace` type-only | 存活类型消费 |
| `lib/ui/src/rpc-core.ts`（L3/L10） | `ForgeNamespace`、`ForgeRemoteMethodFn` 等内部复用 | lib 泛型路径正本，**不属三冻结导出**，保留 |
| `plugins/task-loop/ui/rpc.ts`、`tasks-rpc.ts` | type-only（`ForgeNamespace` 族） | 保留 |

即：三个冻结导出（`ForgeRemoteNamespaceFace`/`ForgeRemoteFace`/`namespaceFaceOf`）在步 3 后仍有生产代码引用（project rpc.ts 转售层 + knowledge 类型面）——**不能删**，与 spec L59「本 Spec 不删」一致。欠账登记位置 = 步 3 新增退役 pin 文件（`tests/project/overview-tab-retirement/` 树内或 `tests/structure/`，按 §可测性落退役 pin）中显式登记三条消费方路径与 `lib/ui` 逃逸基线 `forge-remote-namespaces.ts: 1` 条目；`AGENTS.md` §1.12 维持原文不动。

## 6. e2e 口径：装载期一帧闪现的稳定后取证

- 新增退役回归旅程落 `tests/project/overview-tab-retirement/`（Playwright `testDir` 同步扩展），断言全部在**稳定后**取证：`page.goto` 后先 `expect(dock 区)` 轮询至终态（工作台承载形态 = 右栏无概览页签），再断言；不用 `networkidle`/固定 sleep，用锚属性 `data-*` 的 expect 轮询（既有 M1–M4 旅程同口径）。
- 「一帧闪现」不断言、不截图留证：它是装载期窗口内的允许态（spec L109），对它断言会把实现时序钉进测试。取证口径 = 终态断言 + 单测侧覆盖「子 fiber 注销被调用」的集成用例（`tests/cross-plugin/` 兜底判定矩阵），两层合起来覆盖 spec Goal。
- `dsh web` 旅程（project 自有界面照常）在步 1 后即绿，步 3 后仍绿——它是步 1 与步 3 之间的回归锚。

## 7. 预期变红 → 步骤对应表

| 变红项 | 步 | 处置 |
|---|---|---|
| `overview-dock-face.test.ts`、`workspace-menu-face.test.ts` | 1 | 整删 |
| knowledge `faces-gate.test.ts` knowledge-dir 断言 | 1 | 删断言 |
| `workbench-bridge.test.ts`（引用 `registerOverviewDockFace`） | 1 | 步内改直构桥登记保绿 |
| `workbench-service*.test.ts`、`ui-seams.test.ts` 涉桥用例 | 2 | 删 |
| `cross-plugin-wiring-anchor.test.ts` + wiring baseline forgeWorkbench 条目 | 2 | 删条目/改写 |
| `overview-bridge-converge.test.tsx` | 2 | 改写自解析收敛 |
| 45 个 dock-tabs 测试 + §4.2 结构/契约 pin + tsconfig | 3 | 随源码删/缩 |
| 三份 + long-function/weak-assertions 两份基线 dock-tabs 条目、`lint-type-escape.mjs` FROZEN_PREFIX | 3 | 缩表/移除 |
| 退役 pin 新增（红绿门：被删路径不存在 + 全仓无 import + 扫描根同步 + §1.12 欠账登记） | 3 | 新增，先红后绿即步 3 完成判据 |

步 0 变红项：无（spec L127）。

## 8. 决策记录（ADR 摘）

1. **注册放 apply 直落、注销放子 fiber**——服务缺席宿主必须有兜底；子 fiber 只承担「服务在场 → 撤回」。与 spec L109 语义逐字对齐。
2. **撤回句柄不新增模块级变量，复用 `DockTabsGeneration` + `disposeOwn`**——句柄与注册代同生命周期，`ctx.effect` 级联天然覆盖 `_reload` 可重入（bug 29a7ab8e 判例语义）；模块级句柄仅在跨模块保存时必要，这里不需要。
3. **步 0 不删 `slots.subscribe`/`rebind`**——`¬projectPresent()` 死子句裁决保留到步 3，让位路径在该窗口仍被 project 后到注册触发，早删引入撞 id 竞速。
4. **基线缩表扩至 5 份 + lint-type-escape.mjs 冻结前缀**——只减不增红绿门的机械结论，非扩权。
5. **三冻结导出不删、欠账进退役 pin**——实查存在存活生产消费方（project rpc.ts 转售层、knowledge 类型面），删除会红；AGENTS §1.12 原文维持。
6. **knowledge-dir 节步 1 摘注册、步 3 删文件**——步 1 改动面最小化，注册摘除即不可达，文件删除归清理步。
