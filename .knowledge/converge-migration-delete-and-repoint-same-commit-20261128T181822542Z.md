---
title: 收敛迁移：删旧脚本与改入口指向须同提交——错置删除造成提交间构建断链
summary: >-
  逐插件收敛迁移时，旧脚本的删除与 package.json 改指必须在同一提交、同一插件：m2c 的 spec 件提交顺手删了 super-composer
  的旧脚本，而 super-composer 的 build 链到下一件才改指，中间一个提交构建必红。提交前核对暂存面不出现非当前插件路径。
keywords:
  - commit-atomicity
  - staged-area-check
  - per-item-commit
  - build-chain
id: converge-migration-delete-and-repoint-same-commit
status: unconfirmed
version_ts: '2026-11-28T18:18:22.542Z'
updated: '2026-11-28T18:18:22.542Z'
type: pitfalls
slug_hint: converge-migration-delete-and-repoint-same-commit
---
## 现象

把一批逐插件脚本收敛为共享脚本、要求「逐件提交便于二分」时，某一件的提交顺手删了**下一件**的旧脚本，而下一件的 `package.json` 到它自己的提交才改指——两个提交之间构建链指向已删文件，该区间内 `pnpm build` 必红。

判例：m2c `e0e0ea73`（spec 件）的 stat 含 `plugins/super-composer/scripts/bundle-client.mjs | 173 ---`，提交说明零字提及；`git show e0e0ea73:plugins/super-composer/package.json` 的 build 仍为 `node scripts/bundle-client.mjs`。

## 规避

- **删除与改指同提交、同插件**：`git rm <旧脚本>` 与 `package.json` scripts 改指必须在同一个提交里，且只属于当前插件。
- 逐件提交前 `git status` 核对暂存面：出现非当前插件路径即停下查明来源。
- 分支仍可改写时（未评审未合并）考虑 rebase 修正；已进入评审则如实记入复盘，不改历史。

## 检出方式

对逐件提交链逐个 `git show --stat --format='%h %s'`，对照提交标题里的插件名与 stat 里的插件目录；或对区间内每个提交跑 `node -e "require('./plugins/<pkg>/package.json').scripts.build"` 并检查引用的脚本文件在该提交是否存在。

- 来源容器：plugins-remediation-m2c-isomorphic-convergence
- 来源任务：t5
- 交叉核验：code-reviewer 发现（P1），主会话 git show 实证；当前 HEAD 无残留
