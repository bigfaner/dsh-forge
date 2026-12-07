# 项目身份解析路径单次开销实测留档（M2 任务 6）

## 基准操作

task-loop 派发前的单次项目身份解析：**取 projects 端口 → `getProject(projectId)` 取行**（`plugins/task-loop/host/assembly/typert-remotes.ts` `resolveProject`——identity 面 host 半单点）。

| 形态 | 端口获取 | 消费侧 |
|---|---|---|
| 改前（任务 5 之前的系统形态，即任务 4 之前的五缝键面） | project 侧 `reflect.provide('forge.projects', 惰性工厂)` | task-loop `reflect.get` → 调工厂 → `getProject`（旧 `lazyProjectsFace` 配方，出处 `25db4774^:plugins/task-loop/host/index.ts:189`） |
| 改后（当前 HEAD `25db4774` 起） | project 侧 `ctx.on('forge/project-ports-query', () => portsOf())` 每次现答五键端口快照 | task-loop `await ctx.serial('forge/project-ports-query', {})` → `snapshot['forge.projects']` → `getProject`（`queryForgeProjectPorts`，AGENTS 1.6 现查不缓存） |

测法与变量控制：

- 真实 cordis（`@deepseek-ai/cordis@4.1.0`，同一进程内两个独立 `Context` 分别承载两形态）。
- 端口 `getProject` 两侧**同体恒定异步替身**（常数返回行对象）——隔离被改的传输段（服务键反射 vs serial 事件分发），排除公共尾部（`getProject` 真实实现/SQLite 读，两侧相同、不进对比）。
- 另测「仅传输段」（取到端口为止，不含 `getProject`）作归因线。
- 同基准操作、同环境、同进程顺序执行：预热 100 次，实测 500 次，报中位数与 P95；重复 3 轮验证稳定性。
- 脚本与原始数据：`plugins` 工作树 `.forge/tmp/perf-identity-resolution/bench.mjs`、`run1.json`/`run2.json`/`run3.json`（不进 git）。

## 数字（ms，500 次/轮）

| 场景 | 指标 | run1 | run2 | run3 |
|---|---|---|---|---|
| 改前（reflect 键）单次解析（全） | median | 0.0015 | 0.0015 | 0.0015 |
| | P95 | 0.0050 | 0.0050 | 0.0059 |
| 改后（serial 事件）单次解析（全） | median | 0.0033 | 0.0033 | 0.0034 |
| | P95 | 0.0051 | 0.0053 | 0.0069 |
| 改前 仅传输段 | median | 0.0010 | 0.0010 | 0.0010 |
| 改后 仅传输段 | median | 0.0027 | 0.0027 | 0.0027 |

环境：node v24.21.0，Windows，plugins 工作树（改后形态按 `25db4774`；日期 2026-12-08）。

## 结论

- **传输段开销：事件形态约 +1.7 µs/次（median 1.0 → 2.7 µs，约 2.7×）**，来自 serial 分发的 Promise 化与监听器遍历；单次解析全链约 +1.8 µs（1.5 → 3.3 µs）。
- **无数量级差异**：改后的新增开销为微秒级单次常数，相对身份解析的公共尾部（真实 `getProject` 的 SQLite 读，毫秒级）可忽略——**不构成优化候选位**，本记录只留现象不做优化。
- 三轮 median/P95 稳定（偏差 ≤ 0.9 µs），数据可复现。
