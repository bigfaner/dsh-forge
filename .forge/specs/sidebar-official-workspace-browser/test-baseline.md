# 测试基线：sidebar-official-workspace-browser

## 时点

- commit：`57aa6523`（分支 `plugins`，任务 18 质量门收口提交后——含 forge 0.19.0 版本提交）
- 日期：2026-12-03 18:13（Asia/Shanghai）
- 命令：`node node_modules/vitest/vitest.mjs run`（全量单元/集成，不含 e2e 执行）

## 结果

| 指标 | 数 |
|---|---|
| 测试文件 | 826（811 通过 / 12 失败 / 3 跳过） |
| 用例 | 10460（10415 通过 / 23 失败 / 22 跳过） |
| 耗时 | 160.1s |

## 红灯清单（基线既有——均不在本循环改动面，worker 遇下述文件失败不计为新回归）

- `plugins/markdown-kit/tests/client-bundle-dom.test.ts` — dist 版本常量未回填（占位字面量残留；构建期 sync-version 未执行——构建产物面，非源码缺陷）
- `e2e/support/audit/anchors.test.ts` — `plugins/knowledge/experts/knowledge-curator.md:13` 引用 `learn` 技能不在挂载目录（技能悬空引用）
- `plugins/project/host/index.fix16b-assembly.test.ts` / `index.fix8-assembly.test.ts` — core 委托装配钉（`de45c247` 前后形态漂移，装配面既有红）
- `tests/forge/forge-desktop-install-minchain/cli-channel.test.ts`（2 例）
- `tests/contract/pin-06-system-prompt-section.test.ts` / `pin-17-cursor-visibility.test.ts`
- `plugins/knowledge/ui/mirrors-pin.test.ts`
- `tests/knowledge/domain-index-injection/domain-index-injection.test.ts` / `knowledge-isolated-profile-assembly/knowledge-isolated-profile-assembly.test.ts`
- `tests/structure/dual-track-precedent-crossread-pin.test.ts` / `scaffold.test.ts`（2 例）

其余失败用例归属上列文件；本基线时点已红的用例不计为新回归，基线时点绿而后续红的按新回归上报。

## 刷新约定

下一容器循环开跑时由主会话先跑一次全量基线并刷新本文件（AGENTS §4）。

## E2E 段（合入门，SIDEBAR_SHADOW_RETIRED=true）

- 时点：commit `3b35f56e`（分支 `plugins`，fix-3 提交后）；日期：2026-12-03 21:05（Asia/Shanghai）
- 命令：`node node_modules/@playwright/test/cli.js test -c e2e/playwright.config.ts --project=desktop`（三点名 spec 定向，E2E_MAX_CONCURRENCY=1 串行；run-once）
- 前置：plugins/project bundle 重建（clean + typert + tsc + host + client 全链 exit 0），`dist/client.js` 断言 `registerSidebarFace`=0 命中、`ForgeSidebarSlot`=0 命中

### M1 面三点名 spec（本门）

| spec | 结果 |
|---|---|
| `e2e/specs/web-shell.spec.ts` | 2/2 绿（AC1–AC3 壳载入+官方 ui-* 渲染+RPC 往返；AC4 能力走查 groupBy「按目录树」/行菜单/Cmd+O/拖拽） |
| `e2e/specs/sidebar-loop-tri-state-1-6.spec.ts` | 2/2 绿（态①②空态→有行；态③官方删除→行消失+forge 行同步删行 B8 端际） |
| `e2e/specs/p1mvp/sidebar-view-align.spec.ts` | 3/3 绿（长列表滚动到底；rail 折叠两态容器锚；树层级嵌套与缩进深度） |

合计：7 passed / 0 failed / 0 skipped（2.1m）——boot 稳定断言：产品侧栏影子锚（`SIDEBAR_ANY`/`data-dswf-sidebar*`）零消费，`[data-sidebar-workspace-header]` 官方区锚在场（web-shell AC1–AC3 承载）。

### 全量其余失败逐族归因（与 M1 无关的既有红灯，不计本门，已记 bug 另修）

| 族 | bug_id | 归因 | 失败面 |
|---|---|---|---|
| B | `7933c83b-6f1b-48eb-9d24-1a99e9c79215` | e2e 夹具 addTask 建卡缺 acceptanceCriteria 被宿主校验拒（test-fixture-contract-drift） | m2/m3 派发链族、desktop-journeys task-loop 旅程 spec（beforeAll 建卡步即红） |
| C | `71f8c2ef-cec2-4d2b-a06d-74e6a41cfdd7` | worktree-lifecycle CT-J2-G1 picker 行集与 git 事实不符（journey-assertion-drift） | journeys worktree-lifecycle spec CT-J2-G1 用例 |
| D | `aa151c59-4955-47f6-87b9-918b0a8f5ff4` | mobile 探针入口引用 apps/mobile 已移除导出，esbuild 构建失败（stale-probe-import） | 依赖 drawer-probe-entry / hero-probe-entry 的 4 个 mobile spec |

skip 态 23 个为影子锚迁移期 `test.skip(SIDEBAR_SHADOW_RETIRED, …)` 转换，计数守卫归迁移 spec 承载，不计失败。
