---
title: 修复无效先逐语句复现原诊断：错误归因四级传导判例与两道防线
summary: >-
  只验相邻调用（lstat）未验出错点（readdir）就下归因，经台账→修复卡→无效修复→同盘夹具假绿四级传导；修复无效时先逐语句复现原诊断，单测夹具须与真机失败形态同构。判例
  bug c1d7c8c4、修复 aeb83887。
keywords:
  - 错误归因
  - 判别实验
  - 夹具同构
  - 同缝复发
  - readdir
  - lstat
id: invalid-fix-replay-original-diagnosis
status: unconfirmed
version_ts: '2026-12-06T04:49:50.145Z'
updated: '2026-12-06T04:49:50.145Z'
type: lessons
procedure: true
slug_hint: invalid-fix-replay-original-diagnosis
---
# 修复无效时先逐语句复现原诊断，不在错误归因上叠加修补

- **事故链**（test-host-toolchain 任务 9 → fix-9 → aeb83887）：主会话只验证了 lstat 未验证 readdir 目录项，就把联接漏检错归因「Dirent 把 junction 归目录」→ 归因进 bug 台账（c1d7c8c4）→ fix-9 按错误归因修改，部分无效 → 补的单测夹具建在与真机同盘的目录，恰好绕过跨盘符真缺陷，单测假绿 → 同缝二次复发才由主会话判别实验证伪原归因，真因是 path.relative 跨盘符返回绝对路径（修复 aeb83887）。
- **防线一（归因）**：record_bug 的复现链必须含「使缺陷成立的判别实验」细节——逐语句验到出错的那个调用（本案 readdir），不是只验相邻调用（lstat）就下结论。
- **防线二（夹具同构）**：修复卡单测夹具须与真机失败形态同构——跨盘符缺陷必须建跨盘夹具；同盘夹具通过不证明修复有效。
- **适用条件**：修复后症状未消或同缝复发时；首修前同理。
- **反例边界**：归因确实经过完整判别实验、仅实现笔误时，直接修笔误即可，不必推翻归因重查。
- **来源锚点**：bug c1d7c8c4；提交 98de6b98（无效修复 + 假绿单测）、aeb83887（真修复）；复盘 三.3。
