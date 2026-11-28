---
title: 共享工作树上切旧提交做 A/B 的污染与恢复——checkout HEAD 不清 index-only 文件
summary: >-
  不要在循环 worker / 评审运行期间于共享工作树 checkout 旧提交做 A/B：并行读者结论作废；恢复时 git checkout HEAD
  -- 路径 不删旧提交独有文件，须再 reset + clean，锁文件被 pnpm install 改写须还原并 frozen 重装；PowerShell
  的 ErrorActionPreference=Stop 会被 pnpm 的 stderr 中断。
keywords:
  - worktree
  - git-checkout
  - ab-test
  - index-residue
  - shared-tree
id: a-b-checkout-head-index-only
status: unconfirmed
version_ts: '2026-11-28T18:18:22.583Z'
updated: '2026-11-28T18:18:22.583Z'
type: pitfalls
procedure: true
candidate_of: forge
slug_hint: shared-worktree-checkout-ab-pollution-and-restore
---
## 翻车形态

主会话在任务循环或评审子代理运行期间，为做 A/B 直接在**共享工作树**上 `git checkout <旧提交> -- <路径>`：

1. 并行执行的 worker / 评审读到旧文件，其结论作废需重跑。
2. 中途出错进入恢复时，`git checkout HEAD -- <路径>` **不会删除**旧提交独有的文件（如已删的源文件、旧脚本）——它们留在暂存区与工作树，`git status` 显示为一批 `A` / `??`。
3. 旧状态下的构建会跑 `pnpm install`，改写 `pnpm-lock.yaml` 并摘掉当前才有的依赖链接。

## 正确做法

- A/B 优先用独立 worktree；必须在共享树做时，等循环与评审全部空闲。
- 恢复三步缺一不可：`git checkout HEAD -- <路径>` → `git reset -q HEAD -- <路径>` → `git clean -fd -- <路径>`；锁文件被动过则 `git checkout HEAD -- pnpm-lock.yaml` 后 `pnpm install --offline --frozen-lockfile`。
- 恢复后以 `git status --short` 只剩已知无关未跟踪文件、`git diff HEAD --stat` 为空为准。
- PowerShell 脚本里 `$ErrorActionPreference='Stop'` 会把 native 命令的 stderr 当异常，`pnpm build` 首个告警即中止——构建类命令用 `2>&1 | Out-String` 收集并判 `$LASTEXITCODE`，不要开 Stop。

## 判例

m2c 复盘阶段主会话做 typert 产物 A/B 时踩中 1–3 全部，26 个旧文件残留、锁文件少 6 行、两个插件的 lib-util 链接被摘；评审子代理已先行暂停才未产出错误报告。

- 来源容器：plugins-remediation-m2c-isomorphic-convergence
- 来源任务：主会话（复盘独立复核）
