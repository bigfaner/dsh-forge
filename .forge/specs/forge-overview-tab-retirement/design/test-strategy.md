# M5 forge-overview-tab-retirement 测试策略

> 职责面：分层选型、覆盖声明、预算配比、替身位置、核心守卫断言与反例注入清单。本文只做方案，不写脚本、不写旅程/契约正文。
>
> 输入：`spec.md`（6 Goal，tiers = ui / function / chore，四步执行 L116–147、e2e 口径 L160–173）、`docs/conventions/testing/core.md`（测试策略正本）、M1 `plugins/forge/ui/workbench/skeleton/register.test.ts`（真 cordis 同批启动 / 重载重入判例）、M2–M4 test-strategy 口径、`tests/structure/**` 与 `lints/lint-*.baseline.json`（dock-tabs 冻结面）现状。

## 0. 总则（沿用 M2–M4 口径，按 cleanup 属性收窄）

- **判别锚恒为装配位置**：兜底判定逻辑与登记时序 → internal-api（真 cordis `app.plugin` 组装，测试进程内，无进程外依赖）；删除闭包、基线缩表、退役 pin → 结构 pin（`tests/structure/`）；右栏显隐与入口菜单项的真实装配链 → dsh web 自动 e2e（新退役回归旅程）+ Desktop 人工走查 1 项欠账（三种单装形态）。
- **本期是 cleanup，测的是「退役彻底 + 幸存面行为零变化」**，不测新功能：低层穷举集中在兜底判定的形态矩阵与登记重入时序；结构 pin 承担删除闭包与缩表的机械守卫；e2e 只收一条退役回归旅程（负面断言为主——页签/菜单项不在场），不为安全感补旅程。
- **替身位置铁律**：兜底判定测试用真 cordis `Context` + 测试内 spy（register 收集器、diag 收集器），全部测试进程内；e2e 不设替身——dsh web 起真实装配链黑盒取证；Desktop 人工走查即宿主真值。正式装配零测试痕迹（structure pin 沿用 M2 反例 17 口径）。
- **预算配比**：internal-api 与 structure pin 进 PR 门禁快层（vitest，秒级）；dsh web 自动 e2e 属 bundle 慢层，挂 `FORGE_COMBO_E2E=1`，只进收口/发布轮，执行口径 = 套件级整跑 + 可 `--grep` 单例；Desktop 人工走查只进收口轮。`chore` 档（版本递增）不设测试层，以 compile/fmt/lint 质量门覆盖——四包版本随步 3 同提交，打包装载校验由 bundle harness manifest 双校验既有机械承接，不为版本号写行为测试。
- **每步零中间态**：四步各自合入后全量门（lint-all + vitest 受影响项目 + structure + contract）为绿，见 §4 质量门清单；步 0 先于步 1 的先后约束以结构 pin 机械封死（§4.2）。
- **契约先行**：本 Spec 的 e2e 旅程面为 UI 装配面减量（退役），锚全部复用既有稳定 `data-*` / 官方锚，无新增待实现锚，旅程叙事任务可并入单卡；契约面为减量（pin-14 / wiring-anchor 条目随步清理），不建新契约。

## 1. AC → 层映射表

记号：**I** = internal-api 集成测（真 cordis）；**S** = 结构 pin；**W** = dsh web 自动 e2e（bundle 套件扩展）；**H** = Desktop 人工。AC 取自 spec「怎样算做完」逐句 + 可测性口径节逐条。

| AC（spec 文本） | 主层 | 辅助 | 说明 |
|---|---|---|---|
| 右栏停靠区不再出现 project 总览页签与入口菜单项 | W | H | dsh web 上黑盒断言页签锚与「打开项目概览」菜单项不在场、官方项仍在；Desktop 人工走查随单装形态复核 |
| 装全家桶且处于工作台时右栏不出现 task-loop 兜底概览 | I | W | 合取判定第一子句的服务侧证据归 I（工作台激活 → 兜底不注册）；W 黑盒复验右栏无兜底 |
| 左栏项目列表照常可用 | W | — | 退役回归旅程：列表可浏览、可新建（状态后效断言） |
| 只装 task-loop / knowledge 等单个插件时界面照常 | H | I | 三种单装形态人工走查（§3.2）；task-loop 单装的兜底注册形态归 I 穷举 |
| 退役后不留悬空注册、通道、跨插件状态或测试锚 | S | I | 退役 pin（被删路径不存在 + 全仓无指向 import + 扫描根清单同步 + 契约锚清理）——步 3 红绿门 |
| 步 0 兜底改判定：行为零变化，不撞同 id 页型 | I | S | 判定四条路径矩阵归 I（§2.1）；「同批启动不撞 Duplicate」时序归 I（§2.3） |
| 步 1 后兜底按装载期工作台状态决定显隐 | I | W | 服务 active → 注销、非激活态/缺席 → 注册，四条路径矩阵（§2.1） |
| 步 2 桥退役后兜底功能不变、只走自解析 | I | S | 自解析收敛集成测；桥导出归零归退役 pin |
| 步 3 全仓无指向被删路径的引用、基线缩表 | S | — | 退役 pin + lint 基线缩表断言（§3.1） |
| `lib/ui` §1.12 残余欠账登记（兼容导出不删） | S | — | 退役 pin 显式登记 + 三份基线保留条目断言（§3.3） |
| 装载期一帧闪现可接受（e2e 稳定后取证） | W | — | 取证口径见 §3.4，不做帧级断言 |
| 工作台承接回归（Goal #4） | — | — | 不改动工作台代码：以 M1–M4 既有独立壳与 host 集成套件回归，零新增用例 |
| UI 口径禁用词清单沿用 M1 | F（沿用） | — | 既有文案渲染测试随幸存面保留，无新增 |

**配比小结**：I 主 6 条、S 主 5 条、W 主 3 条、H 1 项（含三个形态子项）。cleanup 期 B（独立壳）层零新增是本期属性——被删界面不值得建新独立壳场景；慢层只收真实装配链的负面断言。

## 2. internal-api 层（真 cordis 组装）

落 `plugins/task-loop/ui/**` 与 `tests/cross-plugin/**`，`*.integration.test.ts` 或既有 cross-plugin 项目内。装配方式 = M1 `register.test.ts` 判例同型：真实 `Context` / `app.plugin`，提供方插件 + 消费方插件按形态组批；替身只有测试内 spy（register 收集器带 Duplicate 抛错 + live 集合、diag 收集器、`desktopWorkbenches` 服务替身可编程 active/non-active/缺席）。

### 2.1 兜底判定四条路径矩阵（步 0 / 步 1 通用）

注册决策点 = `ctx.inject(['desktopWorkbenches'], …)` 子 fiber 内具名服务现查一次 + `¬projectPresent()` 第二子句。四条路径各一组夹具：

| # | 宿主形态 | 夹具 | 断言 |
|---|---|---|---|
| 1 | 工作台在场且激活 | `desktopWorkbenches` 替身，`state.active` 非空；project 页签注册面在场（步 0）/缺席（步 1） | 兜底**不注册**：子 fiber 运行后注销句柄被调用，右栏登记面恰一份 workbench、零兜底 |
| 2 | 工作台在场但非激活（原生会话模式） | 替身 `state.active === null` | 兜底**注册**，项目上下文走自解析（`self-anchor.ts`），无桥订阅依赖（步 2 后） |
| 3 | 服务缺席（dsh web / 只装 task-loop） | 不提供 `desktopWorkbenches` | 兜底**注册**；子 fiber 永不运行、零 diag、apply 不抛错 |
| 4 | project 占概览键（步 0 窗口） | project 页签注册面在场 + `projectPresent()` 为真 | 第二子句为假，兜底**不注册**——步 0 合入后行为零变化的直接证据；步 1 后该夹具翻转为注册（路径 1 的 project 缺席形态），两态断言随步 1 同步更新 |

每次插件重载重新现查的裁决（不做运行期动态重绑）：路径 2/3 下重复 apply → 每次新登记恰一份（§2.2）；不存在 subscribe 监听面由结构 pin 断言（§3.2 第 4 条）。步 0 期间路径 1×4 叠加必须零 Duplicate（§2.3）——这是「行为零变化」与「步 0/1 不可换序」的共同机械证据。

### 2.2 重载可重入：cordis reload 重跑 apply 下恰一份登记

M1 `register.test.ts` L165「插件重载重跑 apply」判例同型直迁到兜底面：同一 `ctx` 上连续两次执行兜底 apply（模拟 cordis `_reload` 重跑、旧 effect 未先撤销）→ 断言 register spy 被调 2 次、live 集合恰含一份兜底标题、第一次登记的撤销句柄被调用——旧行为若缺撤回句柄即撞 Duplicate 红。扩展一条：撤销句柄调用后再次 apply 仍可注册（撤回可重用，防「一次性 latch」实现漂移）。

### 2.3 同批启动时序（M1 L182 判例同型）

提供方 fiber 尚未 active 时消费方 apply：`Promise.all([provider, consumer])` 后 `await Promise.resolve()` → 断言兜底判定恰执行一次、登记或注销各恰一份、无 Duplicate、无悬挂未决 promise。步 0 关键反例：**禁用装载期 `ctx.get` 现查**（M1 判例 bug 29a7ab8e：严格模式取不到）——夹具用 `ctx.get` 形态时本断言组必红（判定落入「服务缺席」误注册）。步 1 关键反例：工作台激活形态下兜底晚于 workbench 注册抵达 → 不产生同 id 页型双注册（Duplicate spy 抛错即红）。

### 2.4 自解析收敛（步 2）

非激活/缺席形态注册的兜底：注入 `self-anchor` 读面替身（测试进程内）→ 断言项目上下文取自自解析、零桥键调用（`forgeWorkbench` 键调用计数 = 0，桥已删则该断言退化为「无该 import」由退役 pin 承接）。

## 3. structure / 契约 / lint / ui 层

### 3.1 结构 pin：删除闭包与基线缩表（步 3 红绿门）

新增退役 pin 文件（`tests/structure/`），条目：

1. **被删路径全部不存在**：`plugins/project/ui/overview-dock-face.ts`、`workspace-menu-face.ts`、`plugins/project/ui/dock-tabs/**` 整目录、`lib/ui/src/workbench-service.ts`、`plugins/knowledge/ui/knowledge-dir-section.tsx`——逐路径存在性断言。
2. **全仓无指向被删路径的 import**：扫描 `plugins/**`、`lib/**`、`tests/**` 源码文本，禁出现被删模块路径字面量（含 `tsconfig.client.tests.json`、契约 pin `pin-14-rpc-new-channels`、`cross-plugin-wiring-anchor` 基线条目）。
3. **扫描根清单同步**：`d30-native-title-retirement`、`knowledge-plugin-migration`、`plugins/project/ui/knowledge-retirement.pin.test.ts` 中指向被删路径的扫描条目移除后，pin 断言这三个扫描清单内无 dock-tabs 路径残留。
4. **lint 基线缩表（只减不增）**：三份基线（comment-density / type-escape / long-function，外加既有 weak-assertions 若涉被删测试）中 `plugins/project/ui/dock-tabs/**`、`overview-dock-face.*`、`workspace-menu-face.*` 条目清零；`lib/ui/src/forge-remote-namespaces.ts` 条目原值保留（§3.3）。
5. **退役登记**：pin 文件内逐条登记「已删、无消费方」审计结论（纯函数迁出者如 `overview-model.ts` 记迁移去向；M2 已上提的 `dag-layout.ts` 空壳记为转引删除）。

### 3.2 结构 pin：步 0/1 先后约束与装配纪律

- **步 0 先于步 1（机械封死）**：pin 断言——当 `plugins/project/ui/overview-dock-face.ts` 已不存在时（步 1 已合入），`plugins/task-loop/ui/dock-tabs-face.tsx` 必须仍含合取第二子句锚（`DSWF_OVERVIEW_TAB_KEY` / `projectPresent` 引用）。若步 1 先于步 0 合入，兜底以 project 缺席形态无条件注册、与 project 撞同 id 页型——该 pin 联合 §2.1 路径 4 夹具双重红。步 3 清死子句时，本 pin 条目随死子句删除同步退役（缩表与退役 pin 同一提交）。
- **禁 subscribe 驱动装配**：扫描 `dock-tabs-face.tsx` 禁 `desktopWorkbenches.subscribe` 引用（spec 裁决：装载期一次性判定）。
- **禁装载期 `ctx.get` 现查**：扫描禁 `ctx.get(['desktopWorkbenches'])` 直查形态（bug 29a7ab8e 复发面），只允许 `ctx.inject` 子 fiber 形态。
- **正式装配零替身痕迹**：沿用 M2 反例 17 口径，扫描改动面无测试配置。

### 3.3 `lib/ui` 兼容导出欠账登记断言（不删、保留基线）

- 退役 pin 显式登记段：`lib/ui/src/forge-remote-namespaces.ts` 三导出（`ForgeRemoteNamespaceFace` / `ForgeRemoteFace` / `namespaceFaceOf`）按 §1.12 保留，残余欠账（四包类型重构、type-escape 基线归零）记为后续项引用；`AGENTS.md` §1.12 原文不改——pin 断言该文件对应段落仍在场（防误删）。
- 基线保留断言：`lint-type-escape.baseline.json` 的 `"lib/ui/src/forge-remote-namespaces.ts": 1` 与 `lint-comment-density.baseline.json` 的同名键原值不减——「只减不增」缩表扫描须把该文件排除在可减面外，误删即 pin 红。

### 3.4 装载期一帧闪现的取证口径

spec 允许装载期窗口内兜底有一帧闪现。**取证口径 = 稳定后断言，不做帧级断言**：dsh web 自动 e2e 在页面 `networkidle` / 稳定锚（右栏容器锚出现且兜底判定窗口结束——以工作台激活态右栏稳定形态为锚）就绪后，断言右栏终态显隐正确；不以首帧截图、requestAnimationFrame 序列、`DOMContentLoaded` 前快照做断言。帧级时序归 §2.3 集成测的登记时序断言（判定恰一次、注销恰一次），e2e 只验终态。Desktop 人工走查同样只核稳定终态，闪现帧不入验收判据。

### 3.5 dsh web 自动 e2e：退役回归旅程（一条）

按 spec L168 落 `tests/project/overview-tab-retirement/` 并同步扩展 Playwright `testDir`；挂 `FORGE_COMBO_E2E=1`，收口轮套件级整跑。单旅程、负面断言为主，锚用稳定 `data-*` 属性（禁 text/正则/坐标）：

- 右栏无总览页签锚与兜底锚（工作台激活终态）；官方件锚仍在场。
- 项目行右键菜单无「打开项目概览」、官方项仍在（菜单展开 → 菜单锚集合断言）。
- 左栏项目列表可浏览、可新建（新建 → 列表锚后效 +1）。
- 每条断言带操作落点 + 状态后效；文案/静态存在性断言不入本旅程（core.md 准则）。

### 3.6 Desktop 人工走查清单（1 项欠账，收口轮）

| # | 走查项 | 判据 | 留痕 |
|---|---|---|---|
| H-1a | 只装 task-loop | 兜底概览照常注册，项目上下文来自自解析；无桥相关报错 | 截图 + 说明落本容器 `testing/` |
| H-1b | 只装 knowledge | knowledge 自带界面照常；无「知识库目录」节、无悬空注册诊断 | 走查记录 |
| H-1c | 只装 project | 左栏项目列表与 project 其余自带界面照常；右栏无总览页签残影 | 走查记录 |

前置：真实安装矩阵，依赖步 3 打包产物；三项可合并一次走查会话执行。

## 4. 每步质量门与零中间态机械证明

### 4.1 每步全量门清单

每步合入 commit 上依次执行并全绿（无跳过项充当通过）：

| 门 | 命令口径 | 各步增量焦点 |
|---|---|---|
| lint-all | AGENTS §4 命令表 | 步 3：基线缩表后 `lint-baseline` / `lint-count-baseline` 结构 pin 须同批更新（基线计数与盘面一致） |
| vitest 受影响 | `npx vitest run <受影响项目/文件>`；步 2/3 因删桥/dock-tabs 属跨包面，升全量 | 步 0：task-loop 项目；步 1：project/knowledge 项目 + cross-plugin；步 2：lib-ui + cross-plugin + contract |
| structure | `--project structure` | 每步核对 §3.1/§3.2 pin 的红绿方向（步 0/1/2 不得误触退役 pin；步 3 退役 pin 必绿） |
| contract | `pnpm test:contract` | 步 2：删桥相关条目；步 3：pin-14 对账段退役 |

spec「每步预期变红的测试」（L127–147）即本清单的定向回归母体：每步先定向复跑该清单确认红→绿收敛，再过全量门；不得留红过夜（spec L133 已裁决）。

### 4.2 「每步零中间态」的机械证明结构

零中间态由三层证据共同承载，缺一即策略不成立：

1. **每步红绿收敛清单**：spec L127–147 逐条对应到 §4.1 定向回归——步 0 零红（cross-plugin 与双形态测试仍绿即行为零变化）；步 1 四红（overview-dock-face 测试删、workspace-menu-face 测试删、knowledge 子槽断言删、workbench-bridge 过渡改）收敛后全量门绿；步 2/3 同型。
2. **步 0/1 先后约束结构 pin**（§3.2 第 1 条）：换序合入必红的机械守卫。
3. **退役 pin 的终态闭包**（§3.1）：步 3 后全仓无悬空引用——任何一步留下的中间态（可达性断裂、基线残条、测试锚悬空）在终态 pin 或全量门处必红，不可能静默存活到交付。

## 5. 替身位置清单（与实现方案接口清单对应）

| 依赖 | 替身 | 位置 | 形态 |
|---|---|---|---|
| `desktopWorkbenches` 服务 | 可编程服务替身（active / non-active / 缺席三档） | 测试进程内（cordis `app.provide`/`set`） | M1 register.test.ts 同型 spy |
| 兜底登记面 | register 收集器（Duplicate 抛错 + live 集合 + 撤销句柄记录） | 测试进程内 | §2.2 反例注入载体 |
| `self-anchor` 项目上下文读面 | 测试内闭包替身 | 测试进程内 | §2.4 |
| dsh web 装配链 | 无替身 | 进程外黑盒 | e2e 只断终态 |
| Desktop 宿主 | 无替身 | 人工 | 宿主真值 |

正式装配（`plugins/task-loop/ui`、`plugins/project/ui/index.ts` 等）零测试配置——结构 pin §3.2 封死。

## 6. 反例注入清单（断言可红性）

| # | 守卫断言 | 反例注入点 | 红的条件 |
|---|---|---|---|
| 1 | 工作台激活 → 兜底不注册 | 替身 `state.active` 非空 | 兜底登记 / 右栏双概览 → I/W 红 |
| 2 | 服务缺席/非激活 → 兜底注册且走自解析 | 不提供服务 / `active === null` | 兜底缺席或读桥崩溃 → I 红 |
| 3 | 步 0 行为零变化、不撞同 id 页型 | project 注册面在场 + 同批启动 | Duplicate workbench provider 抛错 → I 红 |
| 4 | 重载重跑 apply 恰一份登记 | 同 ctx 连续两次 apply、旧 effect 未撤销 | Duplicate / live 集合 ≠ 1 份 → I 红 |
| 5 | 禁装载期 `ctx.get` 现查（bug 29a7ab8e） | 提供 fiber 未 active 的同批夹具 + ctx.get 形态 | 误判服务缺席 → I 红 + 结构 pin 红 |
| 6 | 步 0 先于步 1 | overview-dock-face 删除但兜底第二子句已被清 | 同 id 页型撞车面 + 先后 pin 红 → S 红 |
| 7 | 退役彻底：无悬空引用/锚 | 任一存活文件保留被删路径 import 或测试锚 | 退役 pin 红 |
| 8 | 基线缩表只减不增且欠账条目保留 | 缩表 diff 扫描 | dock-tabs 条目残留 / `forge-remote-namespaces` 条目被删 → S 红 |
| 9 | 禁 subscribe 驱动装配 | 扫描 `dock-tabs-face.tsx` | 出现 `desktopWorkbenches.subscribe` → S 红 |
| 10 | 一帧闪现只验终态 | e2e 稳定锚后断言 | 终态显隐错 / 误做帧级断言 → W 红（评审拦截） |
| 11 | 入口菜单项退役且官方项不受损 | 菜单展开锚集合断言 | 「打开项目概览」在场或官方项缺失 → W 红 |
| 12 | 正式装配零替身痕迹 | structure pin 扫描改动面 | 测试配置在正式装配 → S 红 |

## 7. 核心守卫断言（评审抽样母体）

评审波对 e2e 交付物做可红性留痕抽样时按本清单核对代表性守卫在场：兜底判定四路径矩阵（§2.1）、同批启动不撞 Duplicate（§2.3）、重载重入恰一份（§2.2）、步 0/1 先后结构 pin（§3.2）、退役 pin 终态闭包与基线欠账保留（§3.1/§3.3）、dsh web 退役旅程负面断言 + 稳定后取证口径（§3.4/§3.5）、三项 Desktop 单装走查清单在场（§3.6）。清单外断言不作为抽样对象。
