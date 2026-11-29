---
title: 文件迁移批收口门——被删名全量 grep 零命中才算迁完
summary: >-
  文件迁移/删除批的收口门 = 被删文件名全量清单的 grep 零命中：断言须覆盖每一个被删名（不得只钉代表性一个），范围含
  plugins/scripts/tests/apps/e2e/docs 全引用面；区分应改死锚、历史叙述、批外豁免三类命中。判例 m2c：AC 只钉
  bundle-host.mjs，bundle-client.mjs 在 scripts/apps/e2e 留 5 处死锚（bug b49e9bcb）。
keywords:
  - migration
  - stale-anchor
  - grep-gate
  - dead-reference
  - acceptance-criteria
id: migration-batch-old-path-grep-gate
status: unconfirmed
version_ts: '2026-11-28T18:18:22.376Z'
updated: '2026-11-28T18:18:22.376Z'
type: lessons
procedure: true
supersedes: '2026-11-15T14:30:00.000Z'
slug_hint: migration-batch-old-path-grep-gate
---
## 规则

含文件迁移/删除的批次，收口门必含「被删文件名全量清单的全仓 grep 零命中」：

- **断言覆盖全部被删名**：每个被删文件名各一条 grep，不得只钉代表性的一个。
- **范围含全部引用面**：`plugins scripts tests apps e2e docs`，不只改动手碰过的目录。
- **区分三类命中**：应改未改的死锚（必改）/ 历史叙述（「原 … 收敛」可留）/ 不在批内的包（如 `packages/` 铁律不碰，明示豁免）。

## m2c 判例（bug b49e9bcb）

收敛七份 `bundle-host.mjs`、九份 `bundle-client.mjs`、七份 `self-containment.mjs`、七份 `clean-dist.mjs`，收口 AC 只写了 `git grep -l -F "scripts/bundle-host.mjs" -- plugins scripts tests` 为 0——真实为 0，但 `bundle-client.mjs` 在 `scripts/dev.mjs`、`tests/forge/*`、`apps/web/src/main.ts`、`e2e/support/forge-combo.ts` 留 5 处死锚，`docs/architecture/quote-plugins-architecture.md` 与 `scripts/dev-ensure-packages.mjs` 另有行号锚与旧链描述残留（修正波次后仍在）。

## 根因

「我的门禁绿」≠「仓库绿」：AC 的 grep 断言是下游唯一机械闸，断言只钉一个名，其余被删名的引用对闸不可见。

- 来源容器：plugins-remediation-m2c-isomorphic-convergence
- 来源任务：t7 / fix-1；bug b49e9bcb-748a-4381-b8e7-e9563e63ed1d
- 交叉核验：code-reviewer 发现，主会话 git grep 实证
