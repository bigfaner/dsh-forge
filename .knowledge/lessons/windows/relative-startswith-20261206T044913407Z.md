---
title: 路径包含判定跨盘符陷阱：relative().startsWith('..') 失效，须规范化前缀
summary: >-
  path.relative(root, x) 跨盘符时原样返回绝对路径，startsWith('..') 包含判定失效；正解 = 规范化绝对路径前缀 +
  显式分隔符。同盘夹具拦不住，单测夹具须与真机失败形态同构。判例 bug c1d7c8c4、修复 aeb83887。
keywords:
  - path.relative
  - 跨盘符
  - startsWith
  - 路径包含
  - junction
  - windows
id: relative-startswith
status: unconfirmed
version_ts: '2026-12-06T04:49:13.407Z'
updated: '2026-12-06T04:49:13.407Z'
type: lessons
procedure: true
candidate_of: doc-surface-conventions
slug_hint: cross-drive-path-contains-prefix-check
---
# 路径包含判定的跨盘符陷阱：relative().startsWith('..') 失效

- **现象**：`path.relative(root, x).startsWith('..')` 判 x 是否在 root 内，当 root 与 x 分属不同盘符（如 `C:\` vs `Z:\`）时失效——relative 返回 x 的原样绝对路径（不以 `..` 开头），判成「在内」。
- **正解**：两侧先规范化（resolve/normalize，含大小写与尾分隔符），再判 `normalizedX.startsWith(normalizedRoot + sep)`；分隔符必须显式补，否则 `C:\a\b` 误吞 `C:\a-b`。
- **适用条件**：Windows / 任意允许盘符差异的路径输入（用户配置、环境变量、junction 目标）。
- **反例边界**：同盘符且同根的输入下 startsWith('..') 判法恰好正确——纯同盘单测拦不住此缺陷；夹具与真机失败形态必须同构（跨盘缺陷须建跨盘夹具）。POSIX 无此形态。
- **来源锚点**：bug c1d7c8c4（junction 外指判定联接漏检，先被错归因「Dirent 归目录」，判别实验证伪）；修复提交 aeb83887（scripts/test-host.mjs 的 isInsideDir 改规范化前缀判定），前次修复 98de6b98 因夹具同盘而假绿。
