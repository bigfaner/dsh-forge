---
title: 中途口径变更：正本改写延迟到复述确认或探针出数据之后
summary: >-
  用户中途变更口径时，spec/design/知识条目正本的改写延迟到口径复述确认或探针出数据之后再做；未定型口径不写正本。判例：容器
  delivery-tiers-unification 第一次变更即写穿正本，第二次变更后全部回滚。
keywords:
  - requirement-change
  - spec
  - source-of-truth
  - deferral
  - confirmation
  - rollback-cost
id: requirement-change-spec-source-of-truth-deferral-confirmation-rollback-cost
status: unconfirmed
version_ts: '2026-12-05T10:23:42.156Z'
updated: '2026-12-05T10:23:42.156Z'
type: lessons
procedure: true
---
## 现象

容器 delivery-tiers-unification 中用户两次中途变更口径。第一次变更时立即把 spec / design / 知识条目正本按新口径写穿，第二次变更后全部回滚——正本改写成本白付。

## 规则

用户中途变更口径时，正本（spec、design、知识条目）的改写**延迟**到二者之一发生之后：

1. 口径经复述并获用户确认；
2. 探针/验证产出数据支撑新口径。

在那之前只做记录与影响面标注，不动正本。

## 适用条件 / 边界

- 成立：口径尚未定型、可能再变的活跃会话。
- 不成立：口径已复述确认或一次性小改动（直接落正本，不为此流程空转）。
