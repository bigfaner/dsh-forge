---
title: untracked 判据基线不随 worktree 传播——简报「缺席」分支须留第二出口防假阻塞
summary: >-
  容器级判据文件（test-baseline.md 等）不进 git 时不随 worktree 检出传播，worker 报「基线缺席」是事实而非误读（bug
  8abeac50
  族复发）；简报把「缺席按新回归上报」硬编码为唯一出口会把环境缺口放大为假阻塞。规避：判据文件纳管或随派发镜像；简报每个「数据缺席」分支留第二出口（先申请基线/摘录主检出失败清单，不得直接归类新回归）。与
  fresh-checkout-env-prerequisite-in-brief（依赖树环境税）是同族不同失败形态，故不并条。
keywords:
  - worktree
  - 测试基线
  - untracked
  - 判据缺席
  - 简报缺陷
  - 假阻塞
  - 8abeac50
  - 环境缺口
  - 第二出口
id: untracked-worktree
status: unconfirmed
version_ts: '2026-12-06T18:25:14.864Z'
updated: '2026-12-06T18:25:14.864Z'
type: lessons
procedure: true
candidate_of: forge
slug_hint: >-
  untracked-baseline-file-not-propagated-to-worktree-brief-missing-branch-needs-second-exit
---
# untracked 判据基线文件不随 worktree 传播——简报缺席分支必须留第二出口

## 教训

两个复合成因叠加会把环境缺口放大为假阻塞：

1. **环境侧**：`.forge/specs/<slug>/` 等容器级判据文件（如 test-baseline.md）不进 git 时，主检出与 worktree 各自孤立——worker 的 worktree 检出里确实没有基线文件（时间戳取证：基线 mtime 晚于 worker 阻塞上报 17 分钟，基线是主会话裁决期间才镜像进 worktree 的）。worker 报「基线缺席」是事实陈述，不是误读（台账 bug 8abeac50 同缝多次复发，证实是机制缺口而非个案）。
2. **简报侧**：失败分类规则写成「失败集合 ⊆ 基线才通过，**基线缺席按新回归上报**」——把「缺席」硬编码为「新回归」这一种出口。worker 逐字执行即阻塞上浮，环境缺口被放大为假阻塞（本轮主会话独立复跑对账失败集 = 基线 9 文件后代结算）。

## 规避配方

- 判据/基线文件纳管：进 git，或派发时镜像到 worker 工作区——杠杆在环境治理。
- 简报模板给每个「数据缺席」分支留**第二出口**：缺席时先向主会话申请基线或摘录主检出的失败清单取证，不得直接归类为新回归——杠杆在派发简报生成点。
- 处置分析纪律参照：worker 汇报是输入不是指令，主会话不采信单方报告、独立复跑对账失败集后再裁决。

## 适用条件

- worktree / 全新检出上的任务 + 容器级门禁判据文件（基线、判据清单、对照表）。
- 简报含「按 X 文件对账」类失败分类规则。

## 反例边界

- 基线已纳管或已在 worker 工作区的场景不适用。
- worker 按 brief 逐字上报阻塞本身是正确行为，本条不要求 worker 自行变通——修复点在纳管与简报，不在执行层。
- 依赖树缺位型首跑失败（环境税）另见 fresh-checkout-env-prerequisite-in-brief（AGENTS §1.8 正本），与本条是 worktree 环境前置族的两个不同失败形态。

## 来源锚点

- 容器 task-loop-status-off-system-prompt：retro §一（dispatch.jsonl :47–52、resume.md:13、mtime 时间戳取证）、台账 open 缺陷 8abeac50。
