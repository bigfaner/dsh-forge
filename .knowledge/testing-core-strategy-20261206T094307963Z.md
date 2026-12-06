---
title: 测试策略与约束
summary: |-
  >-
    测试策略正本：六层分层模型（单元/集成[*.integration.test.ts 同项目]/结构 pin/契约/Journey 回归池/Playwright e2e）；契约先行任务化流程（旅程/契约 P0 先建、脚本后置回填锚、test-run 收口 success 为交付准绳）；契约双态锚与豁免判据；e2e 纪律（readinessGate、并发≤2、断言锚禁 text/位置、全绿收口）与执行分层；测试布局 = 包内单测/集成 + tests/ + e2e/specs。
keywords:
  - testing
  - vitest
  - journey
  - contract
  - e2e
id: testing-core-strategy
status: unconfirmed
version_ts: '2026-12-06T09:43:07.963Z'
updated: '2026-12-06T09:43:07.963Z'
type: conventions
supersedes: '2026-11-14T05:25:57.083Z'
---
# 测试策略与约束（dsh-forge 自身）

> 本文档 = 应用向 forge 测试链（test-gen-journeys → test-gen-contracts → test-gen-scripts → test-run）声明的测试策略与约束正本，经 AGENTS.md §4 引用对全体 agent 生效。正本 = docs/conventions/testing/core.md。

## 分层模型

| 层 | 工具 | 位置 | 职责与边界 |
|---|---|---|---|
| 单元测试 | vitest（项目按包：lib-util/lib-diag/lib-path/lib-git/lib-ui/lib-status-machine/lib-api/lib-db/core/knowledge/markdown-kit/input-history/expert-squad/project/project-domain/task-loop/quote-reference/super-composer/forge-combo/spec 等） | 各包源码树内 `*.test.ts(x)` | 模块契约面。web 面 SSR 直渲——交互回调体与 useEffect 不强行单测，归 e2e |
| 集成测试 | vitest（与单元同项目，include 命名命中） | 各包源码树内 `*.integration.test.ts` | 跨模块/跨包组装与接口契约：测试进程内组装真实模块，进程外依赖可接口级 fake；正式装配组合根不触碰 |
| 结构 pin | vitest | `tests/structure/` | 机械守卫（行数上限/import 白名单/目录布局/装配纪律/打包闭包 pin）——只断言结构 |
| 契约测试 | vitest（`contract` 跨包 RPC 面；DTO 随 `lib-api` 单测池） | `tests/contract/` 及包内 | 跨包契约与工具 schema 面；`pnpm test:contract` 为跨包门 |
| Journey 回归池 | vitest（mobile-journeys / knowledge-journeys / forge-combo-journeys / e2e-support） | `tests/mobile|knowledge|forge/`、`e2e/support/` | 回放 fixtures 驱动的表面 Journey 回归 + e2e 基建单测——真机面归 Playwright |
| e2e | Playwright（`_electron` 基座） | `e2e/specs/`（唯一执行树） | 真机旅程取证：交互链路、官方件实机形态对照、外部依赖装配面（AGENTS §1.4 结算门） |

- Journey 叙事与 Contract 文档落所属容器目录的 `testing/`（突击 `.forge/specs/<slug>/testing/`，容器目录经 forge_resolve_path 按 spec.dir 解析）。
- 新增测试一律进既有项目（vitest 项目清单 = `vitest.config.ts` projects）。
- **本仓落位约定**：集成测试落模块源码树内命名 `*.integration.test.ts`（零新增项目）；独立子树升级三缺一不可（首用例 + 策略文档明示 + project 注册，同提交）；目录判读——包内 src 测试 = 单元或集成（按命名），根级执行树 = e2e。

## 契约先行任务化流程

涉运行期装配面的提案拆解期把测试资产建为独立任务，与 coding 同池串行领取：旅程叙事（P0 先建）→ 契约文档（P0）→ coding（P1 起）→ 脚本任务（后置，depends_on 全部 coding + 旅程/契约：核实契约锚值回填 `last_anchor_sync`、真实锚落 `tests/<moduleName>/<journey>/`、断言-契约溯源）→ test-run 收口（真机 e2e）。收口失败一律 blocked，归因三路（脚本/实现/契约）经 fix/disc 链修订留痕，**提案以最终一次收口 success 为交付准绳**。契约双态锚：既有机械锚写实；待实现锚（`anchors_source`）= 对 coding 任务的实现义务。契约语义修订只经 fix/disc 链。

## 旅程/契约价值标准与豁免判据

- 旅程针对明确行为，禁空洞叙事；契约条目可判定、Outcome 枚举穷举、禁恒真断言。
- 分层职责：文案/按钮文字与组件内部逻辑归单元测试；e2e 只覆盖单元覆盖不了的面；每条旅程须能回答「为何值得一条 E2E」。
- 演进友好：锚定稳定行为，不锁文案字面/DOM 层级/实现路径。套件宁少而精。
- 豁免正判据（AGENTS §1.4）：子进程 spawn / 网络通道 / 外部文件系统写径建链；UI 装配面默认建链；纯逻辑/纯文档豁免。

## e2e 生命周期、纪律与执行分层

- 生命周期由 Playwright 基座内联承载：dev = globalSetup 前置构建（逃生口 `DSH_FORGE_E2E_SKIP_WEB_BUILD=1`）；probe = readinessGate 就绪硬门（产物形态/进程存活/端口残留，fail-fast）；teardown = spec 内自持串行启停零残留。
- 纪律：跑批前单实例锁；并发 Electron 实例 ≤2；用例 60s / 断言 10s；trace retain-on-failure 出 `e2e/test-results/`；冒烟台账 `e2e/SMOKE-LEDGER.md`（条件跳过项唯一留痕处）；断言锚用稳定 data 属性（`data-dswf-*` / `data-dockkit-*`），禁 text/正则/位置，必须带状态后效断言；全量回归批非绿不收口（逐例裁定后复跑全量）。
- 用例价值：e2e 只留真机才有增量价值的断言（行为/语义/写径）；纯文案 label 静态渲染断言入单元测试；退役用例 unit 未覆盖面先补 unit 再退役。
- 执行分层：开发迭代期只跑指定用例（spec 文件 + `--grep`）；回归收口 = spec 级整跑；每保留用例可 `--grep` 单跑独立通过。

## 执行约束与布局

- 一律 run-once 禁 `--watch`（孤儿 watch 耗尽 commit 判例）；改动面 = 执行面，全量仅属回归面三处（test-run 收口、跨包重构收口、发布验收）；快照重录必须伴随行为断言更新；全量套件 `VITEST_MAX_WORKERS=4`；原生内存崩溃先查 commit charge。
- 旅程测试落项目根 `tests/<moduleName>/<journey>/`（moduleName = 模块唯一标识非路径）；存量 spec 集中 `e2e/specs/` 不迁移不接收新旅程；fix 链 spec 以缺陷主题命名不按 fix-N。
- 单元测试留模块源码树内；插件包单测落 `plugins/*/tests|host|ui/**`，lib 单测落 `lib/*/src|tests/**`（同树 `*.integration.test.ts` 为集成）。

> 注：旧文单元项目清单中的 core/knowledge/plugin-forge/plugin-forge-spec/contracts/path-key 与 host/web/mobile 等旧形态、`packages/<pkg>/` `apps/*/src/**` 目录判读路径——已按 lib/* + plugins/* 新拓扑收口（apps/ 与 packages/ 退役，host-and-packages-retirement）。
