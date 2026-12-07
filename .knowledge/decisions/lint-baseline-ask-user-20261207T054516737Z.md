---
title: 哈希基线逐文件批准流程：整批批准 + 复述逐文件，简报预结构化问题清单
summary: >-
  哈希基线类受保护文件（AGENTS §1.11）的批准流程决策：用户整批批准清单 +
  主会话复述每文件三字段（文件/理由/影响面）保证逐文件知情边界，人工往返 3→1；需 ask_user 的卡简报要求 worker 预产出
  {file,question} 草稿由主会话一次代问；基线每次改动各重新批准。worker 无 ask_user 是授权收窄的设计面而非缺陷。
keywords:
  - 哈希基线
  - lint-baseline
  - 逐文件批准
  - ask_user
  - 问题清单
  - 批准流程
  - 受保护文件
id: lint-baseline-ask-user
status: unconfirmed
version_ts: '2026-12-07T05:45:16.737Z'
updated: '2026-12-07T05:45:16.737Z'
type: decisions
---
# 哈希基线逐文件批准：整批批准 + 复述逐文件，简报预结构化问题清单

## 决策

哈希基线类受保护文件（AGENTS §1.11 管辖的 lint-baseline 等）的改动批准流程，采用：

1. **整批批准 + 复述逐文件**：用户批准的是「清单整批」，但主会话代问时必须复述每个文件的三字段（文件 / 变更理由 / 影响面）——保证边界不变（逐文件知情仍在），人工往返从 N 次降为 1 次。
2. **预结构化问题清单**：需要 ask_user 的卡，简报要求 worker 先产出 `{file, question}` 结构化草稿，主会话一次代问——避免 worker blocked 后才整理问题，多耗一个挂起回合。
3. **基线改动即重批**：基线文件每次改动（新建、更新）各重新走一次批准，不允许「首次批准覆盖后续改动」。

## 代价核算依据（engineering-discipline-refresh 簇 D）

- 2.23 哈希基线卡：worker 无 ask_user 工具面上浮（设计内，属流程设计而非异常），主会话代问 1 次；之后基线两次改动（36f11e0d 建、1652d4be 更）各重新批准一次——共 3 次人工往返。
- 判定：逐文件知情是边界保证（复述三字段强制），往返次数是流程代价——复述结构可在不弱化边界的前提下压缩往返。

## 影响与边界

- 简报模板：含 ask_user 动作的卡预结构化问题清单；AC 写「产出批准问题草稿」而非「完成批准」。
- lint-baseline 的 --update 等基线写工具语义（损坏拒写、指纹清单）另见 lint-baseline-fingerprint-drift-governance 与 open 缺陷 9d91a397/3fd6561d；本条只约束批准流转。
- worker 无法直接调 ask_user 不是缺陷（授权收窄的设计面），不要试图给 worker 扩问询工具面。

## 来源锚点

- AGENTS §1.11；retro 簇 D；dispatch.jsonl L68-70；提交 36f11e0d、1652d4be。
