# 架构总览

> 位置：docs/architecture/overview.md。以退役完成后的受控树为据，只写当前事实；规则本体见各约束正本，本文不复述。

## 定位

- dsh-forge 是官方 dsh 宿主上的插件集合，不是独立应用。
- `lib/` 是公共基座：契约与基元归 lib（`@dsh-forge/lib-*`），供各插件复用。
- `plugins/` 是产品插件：面向一切满足 dsh 规范的应用，不只服务 dsh-forge。
- 零自建宿主：自建 Electron 宿主、web 壳与 `packages/*` 已退役，产品插件一律装进官方 dsh。

## 运行形态

```mermaid
flowchart LR
  DSH["官方 dsh 宿主"] --> PM["plugin-manager 安装通道"]
  PM --> F["plugins/forge 聚合包<br/>cordis.patch.yml 正本"]
  F --> M["成员插件：project / task-loop / spec /<br/>knowledge / expert-squad"]
  M --> L["lib/* 基座"]
```

- 交付物是插件集合：`plugins/forge` 聚合包（六插行 patch）+ 成员插件。
- 插件经 dsh plugin-manager 安装进官方宿主，宿主统一承载会话、工作区与发送链。
- 插件间协作走 ctx 服务键，不互相 import 实现。
- 真机验证经 `scripts/test-host.mjs` 起的隔离 dsh web（安装源 = 打包产物目录，tgz 仅归档）。

## 仓库拓扑

- `lib/` — 公共基座九包：api、db、diag、util、path、git、ui、status-machine、session-log。
- `plugins/` — 插件群：forge（聚合包）、project、task-loop、spec、knowledge、expert-squad、markdown-kit、input-history、quote-reference、super-composer。
- `lints/` — 工作纪律的载体：自写 lint 与 `lint-all.mjs` 编排链。
- `scripts/` — 辅助操作的载体：打包、升版、出包、起测试宿主等。
- `docs/` — 正本文档与历史类文档（decisions / lessons / proposals）。
- `tests/`、`e2e/` — 结构、契约与端到端测试。
- 依赖铁律：plugins 只依赖 lib，不碰 packages 实现与官方包内部；机械面在 `lints/lint-imports.mjs`。结构细节见 `docs/conventions/monorepo-structure.md`。

## 构建发布链

```mermaid
flowchart LR
  B["tsc -b 拓扑序编译"] --> PB["scripts/plugin-bundle.mjs<br/>单插件构建 + self-check 离手门"]
  PB --> PR["scripts/package-release.mjs<br/>聚合发布流水线"]
  PR --> R["release/forge-bundle/&lt;版本&gt;/<br/>bundle 交付目录 + tgz 归档"]
```

- 构建：根 `pnpm build` = manifest 校验 → `tsc -b` → 各插件 bundle（单源 `scripts/plugin-bundle.mjs` + 每插件 `scripts/bundle.config.mjs`）。
- 发布：`scripts/package-release.mjs` 出 forge bundle 交付目录（自包含 npm 布局）+ tgz 归档。
- 插件 client bundle 为自含 CJS bundle，零运行时共享；self-check 承担自含性审计。
- 全景见 `docs/architecture/packaging-pipeline.md`，约定级正本见 `docs/conventions/packaging.md`。

## 质量门

| 门 | 命令 | 说明 |
|---|---|---|
| compile | `node node_modules/typescript/bin/tsc -b` | 全量类型编译 |
| fmt | `node node_modules/prettier/bin/prettier.cjs --check` | 单引号、无分号，覆盖 ts/tsx/mjs/css |
| lint | `node lints/lint-all.mjs` | 全量门（单进程链，固定序列）= git-head → ox → fmt → imports → shell-spawn → weak-assertions → tool-schema → package-json → comment-density → type-escape → long-function → selftest → platform → baseline（受保护文件哈希基线）→ types（`tsc -b`）→ test-types（14 个测试类型工程逐个 `tsc -p`）。计数基线四份只减不增：comment-density / type-escape / long-function / weak-assertions；其余步骤全仓硬禁、无基线 |
| test | `node node_modules/vitest/vitest.mjs run <受影响测试>` | 针对性执行受影响测试 |

- run-once 一律，禁 `--watch` 形态；命令直调 node 入口，不经 pnpm/npx。
- 自写 lint 受哈希基线保护（`lints/lint-baseline.json`），改动须经用户显式批准。
- 约定正本见 `docs/conventions/quality-gates.md`，测试策略正本见 `docs/conventions/testing/core.md`。

## 约束索引

### 工作区约定与设计系统

- [AGENTS.md](../../AGENTS.md) — 工作区约定总纲（集成纪律、工程环境、提交纪律等）
- [DESIGN.md](../../DESIGN.md) — 设计系统规范（令牌表与 Do's/Don'ts）

### docs/conventions/

- [README.md](../conventions/README.md) — 目录索引
- [db-migrations.md](../conventions/db-migrations.md) · [doc-surface.md](../conventions/doc-surface.md) · [error-handling.md](../conventions/error-handling.md) · [event-logging.md](../conventions/event-logging.md)
- [monorepo-structure.md](../conventions/monorepo-structure.md) · [official-face-contract-anchors.md](../conventions/official-face-contract-anchors.md) · [packaging.md](../conventions/packaging.md) · [preset-assembly.md](../conventions/preset-assembly.md)
- [quality-gates.md](../conventions/quality-gates.md) · [rpc-and-contracts.md](../conventions/rpc-and-contracts.md) · [styling.md](../conventions/styling.md) · [task-domain.md](../conventions/task-domain.md)
- [testing/core.md](../conventions/testing/core.md) · [plugin-portability.md](../conventions/plugin-portability.md) · [diagnostic-emit-discipline.md](../conventions/diagnostic-emit-discipline.md)
- [official-mechanics-interception.md](../conventions/official-mechanics-interception.md) · [reuse-official-mechanisms.md](../conventions/reuse-official-mechanisms.md) · [plugin-service-presence-detection.md](../conventions/plugin-service-presence-detection.md)
- [external-dependency-verification.md](../conventions/external-dependency-verification.md) · [equivalent-evidence-over-visual-artifact.md](../conventions/equivalent-evidence-over-visual-artifact.md) · [review-note-deferred-fact-backfill-gate.md](../conventions/review-note-deferred-fact-backfill-gate.md)
- [wakeup-notification-minimal-info-set.md](../conventions/wakeup-notification-minimal-info-set.md) · [session-permission-presets.md](../conventions/session-permission-presets.md) · [prompt-layer-division.md](../conventions/prompt-layer-division.md)
- [windows-commit-exhaustion.md](../conventions/windows-commit-exhaustion.md) · [ntfs-acl-grant-timing.md](../conventions/ntfs-acl-grant-timing.md)

### docs/business-rules/

- [product-discipline.md](../business-rules/product-discipline.md) · [workspace-consistency.md](../business-rules/workspace-consistency.md)
- [mode-containers.md](../business-rules/mode-containers.md) · [knowledge-flywheel.md](../business-rules/knowledge-flywheel.md) · [task-pipeline.md](../business-rules/task-pipeline.md)

### docs/decisions/

- [architecture.md](../decisions/architecture.md) · [error-handling.md](../decisions/error-handling.md) · [interface.md](../decisions/interface.md) · [manifest.md](../decisions/manifest.md) · [project-storage-and-knowledge.md](../decisions/project-storage-and-knowledge.md)

### docs/architecture/（本目录）

- [packaging-pipeline.md](packaging-pipeline.md) — 打包与安装通道全景
- [quote-plugins-architecture.md](quote-plugins-architecture.md) · [quote-plugins-flows.md](quote-plugins-flows.md) — 划选引用插件链
- [web-ui-composition.md](web-ui-composition.md) — web UI 组合
