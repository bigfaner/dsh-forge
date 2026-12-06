---
title: worktree worker 按相对路径找 spec 基线正本必落空
summary: >-
  多 worktree 并发施工时，vitest 基线正本在主检出的 spec.dir，worker 可读范围是其 worktree——worker 按
  worktree 相对路径读基线落空、误报「基线为空」而 blocked 上浮。判例 bug
  8abeac50（host-and-packages-retirement 1.2/1.3 连续两卡同因阻塞）。权宜=镜像到
  worktree+正本指针；治本=基线清单经 forge_dirs 解析后注入 worker 上下文；基线生成须先于首个 worker 且与施工隔离。
keywords:
  - worktree
  - 基线
  - spec
  - 相对路径
  - worker
  - vitest
  - forge_dirs
  - 镜像
id: worktree-worker-spec
status: unconfirmed
version_ts: '2026-12-06T14:49:24.584Z'
updated: '2026-12-06T14:49:24.584Z'
type: pitfalls
candidate_of: forge
---
## 结论

每张含 vitest 门的施工卡，worker 都会去读 spec 基线（存量红清单）来区分「我弄红的」与「存量红」。基线正本落在**主检出**的 spec.dir，worker 会话的可读范围是自己的 **worktree**——按 worktree 相对路径找基线必落空，worker 以「基线为空/缺席」blocked 上浮，同因在 1.2、1.3 连续重复阻塞。

配方：

- 权宜：把基线镜像进 worktree，文件内留正本指针（路径 + 生成时 HEAD）。
- 治本：基线清单经 forge_dirs 解析出真实绝对路径后**注入 worker 上下文**（简报或注入面），不依赖 worker 自寻。
- 时序约束：基线生成必须**先于首个 worker**，且与施工隔离——开跑后与 worker 并发全量测试会互踩，基线被迫改分片拼装。

## 适用条件

- 多 worktree 并发施工的容器内一切带测试门的任务卡。
- 一切「worker 需要读主检出正本」的场景（基线、契约锚、判例文档），同构适用。

## 反例边界

- 单检出（无 worktree 分工）的循环不存在此坑。
- worker 有显式跨容器读授权且简报给绝对路径时不触发；根因是路径假设而非读权限本身。

## 来源锚点

- bug `8abeac50`：容器 host-and-packages-retirement 1.2（triage L15/L18）与 1.3（triage L24/L27）两次同因阻塞。
- 复盘归因表第一、二节：治 8abeac50 即消掉这两次可避免阻塞。
