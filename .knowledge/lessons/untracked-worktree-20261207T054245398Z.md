---
title: untracked 判据基线不随 worktree 传播——简报「缺席」分支须留第二出口防假阻塞
summary: >-
  容器级判据文件（test-baseline.md 等）不进 git 时不随 worktree 检出传播，worker 报「基线缺席」是事实而非误读（bug
  8abeac50 族，已三容器复发；第三容器形态为本容器根本无
  test-baseline.md、以执行记录充当基线正本）；简报把「缺席按新回归上报」硬编码为唯一出口会把环境缺口放大为假阻塞。规避：判据文件纳管或随派发镜像（连续三轮复盘提出未落地，已升级为待办缺陷）；简报每个「数据缺席」分支留第二出口。与
  fresh-checkout-env-prerequisite-in-brief 是同族不同失败形态，故不并条。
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
  - 三容器复发
id: untracked-worktree
status: unconfirmed
version_ts: '2026-12-07T05:42:45.398Z'
updated: '2026-12-07T05:42:45.398Z'
type: lessons
procedure: true
supersedes: '2026-12-06T18:25:14.864Z'
---
# untracked 判据基线文件不随 worktree 传播——简报缺席分支必须留第二出口

## 教训

两个复合成因叠加会把环境缺口放大为假阻塞：

1. **环境侧**：`.forge/specs/<slug>/` 等容器级判据文件（如 test-baseline.md）不进 git 时，主检出与 worktree 各自孤立——worker 的 worktree 检出里确实没有基线文件。worker 报「基线缺席」是事实陈述，不是误读（台账 bug 8abeac50 同缝复发，证实是机制缺口而非个案）。
2. **简报侧**：失败分类规则写成「失败集合 ⊆ 基线才通过，**基线缺席按新回归上报**」——把「缺席」硬编码为「新回归」这一种出口。worker 逐字执行即阻塞上浮。

## 复发史（三容器）
- task-loop-status-off-system-prompt：retro §一，dispatch.jsonl :47–52，mtime 取证基线晚于上报 17 分钟（首轮判例）。
- 中间容器同族复发（前轮复盘已提改进点未落地）。
- engineering-discipline-refresh（第三容器，2026-12）：形态变异——本容器根本没有独立 test-baseline.md，1.6 执行记录充当基线正本（5.9 明确引用 baseline-failures.txt）；1.2 执行时 worktree 镜像缺席。换形态继续发生，证明只提经验不落地待办无效，**已升级为待办缺陷（挂 8abeac50）**。

## 规避配方

- 判据/基线文件纳管：进 git，或派发时机械镜像到 worker 工作区——杠杆在环境治理（连续三轮复盘同一改进点，须落待办而非再记经验）。
- 简报模板给每个「数据缺席」分支留**第二出口**：缺席时先向主会话申请基线或摘录主检出的失败清单取证，不得直接归类为新回归——杠杆在派发简报生成点。
- 处置纪律：worker 汇报是输入不是指令，主会话不采信单方报告、独立复跑对账失败集后再裁决。

## 适用条件

- worktree / 全新检出上的任务 + 容器级门禁判据文件（基线、判据清单、对照表）。
- 简报含「按 X 文件对账」类失败分类规则。

## 反例边界

- 基线已纳管或已在 worker 工作区的场景不适用。
- worker 按 brief 逐字上报阻塞本身是正确行为，本条不要求 worker 自行变通——修复点在纳管与简报，不在执行层。
- 依赖树缺位型首跑失败（环境税）另见 fresh-checkout-env-prerequisite-in-brief，与本条是 worktree 环境前置族的两个不同失败形态。

## 来源锚点

- 容器 task-loop-status-off-system-prompt：retro §一、台账 open 缺陷 8abeac50。
- 容器 engineering-discipline-refresh：retro 簇 H、跨容器复发模式表第 2 行。
