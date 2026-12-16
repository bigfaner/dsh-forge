# M5 project 总览页签退役 · 设计

规格：[../spec.md](../spec.md)（6 Goal）。汇总三份专家产出；细节以引用子文档为准。四步执行，每步零中间态：步 0 task-loop 兜底改按工作台在场判定并先行合入 → 步 1 桥退役 → 步 2 project 概览面整删 → 步 3 清理。

- 分步装配与删除闭包：[architecture.md](architecture.md)
- 三形态对照、文案审计、走查清单：[ui-usage.md](ui-usage.md)
- 测试分层与取证：[test-strategy.md](test-strategy.md)

## 1. 步 0：兜底注册与撤回

```mermaid
sequenceDiagram
  participant A as task-loop apply
  participant F as 兜底概览 face
  participant S as ctx.inject 子 fiber
  A->>F: 按 ¬projectPresent() 注册，保留撤回句柄
  alt 工作台服务在场
    S->>F: 注销（装载期一次性）
  else 服务缺席
    Note over S: 永不运行，兜底保留
  end
```

| 宿主形态 | 右栏 forge 页签 |
|---|---|
| 全家桶 + 工作台激活 | 无「项目概览」（退役）、无「任务概览」（兜底注销） |
| 全家桶 + 原生会话模式 | 仅「任务概览」兜底，自解析取 projectId |
| dsh web 单装 task-loop | 不变 |

撤回句柄复用现有 `DockTabsGeneration` / `disposeOwn`（`ctx.effect` 级联覆盖 `_reload` 可重入）；子 fiber 回调幂等。步 0 **不删** `slots.subscribe` / `rebind`——`¬projectPresent()` 子句保留到步 3，窗口期让位路径仍可触发（防同 id 撞车）。

## 2. 步 1–2：桥退役与概览面整删

桥四状态去向全部随删，唯一承接是项目上下文走 `self-anchor.ts`（`OverviewSeat` 已双源归一，步 2 只删桥半边）；步 0 卡先核对 `installSelfAnchorFiber` 的子 fiber 装配在场。步 1 闭包三件套（源码 + 测试 + pin/索引）同批提交；步 0→1 顺序由卡依赖锁。

## 3. 步 3：清理与欠账

- 基线缩表只减不增：spec 清单外还有 `lint-long-function`（10 条）、`lint-weak-assertions`（2 条）的 dock-tabs 条目与 `lint-type-escape.mjs` 的 `FROZEN_PREFIX` 冻结前缀回调一并处理。
- 预期变红含 spec 未列的 d36/d38/d44/overview-chips-subtab（整根指向被删目录，整文件退役）与 `plugin-home-paths`、`knowledge-retirement.pin` 自指锚；`cross-plugin-wiring.baseline.json` 的 forgeWorkbench 条目随步 2 整条退役。
- lib-ui 三个兼容导出**不删**：步 3 后仍有存活消费方（`plugins/project/ui/rpc.ts` 转售、`plugins/knowledge/ui/rpc.ts` type-only），欠账登记进退役 pin，AGENTS §1.12 维持原文。

## 4. 用户可见变化

四处去向均不需要过渡提示（承接面在工作台）。兜底文案过禁用词零命中，唯一改动是状态 chips 裸计数补单位「条」。「怎样算做完」两条肉眼判定：工作台态页签区 / guide 卡无「项目概览」「任务概览」；原生会话与单装形态「任务概览」**必须在场**。Desktop 走查 11 项见 [ui-usage.md](ui-usage.md)。

## 5. 测试策略（摘要）

步 0 四条路径 + 同批启动时序归 internal-api（配方直迁 M1 `register.test.ts`）；删除闭包、基线缩表、欠账登记归结构 pin；三形态右栏显隐归 dsh web 退役旅程 + Desktop 人工三子项。零中间态：每步全量门 + 红绿收敛清单 + 步 0/1 先后约束 pin。一帧闪现不做帧级断言，e2e 稳定后断终态；帧时序归集成测「判定 / 注销恰一次」。详见 [test-strategy.md](test-strategy.md)。
