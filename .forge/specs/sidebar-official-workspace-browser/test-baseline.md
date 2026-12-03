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
