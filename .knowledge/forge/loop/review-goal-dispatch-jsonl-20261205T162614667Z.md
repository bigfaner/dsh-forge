---
title: review_goal 被拒不落 dispatch.jsonl：收口异常取证不能只依赖事件流
summary: >-
  主会话侧 review_goal 被拒（如 ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING）不落
  dispatch.jsonl，事件流对这段完全失明。收口异常取证不能只依赖事件流，须并用 query_spec
  投影（acProjection/latestReviews）与主会话记录。
keywords:
  - dispatch.jsonl
  - review_goal
  - 取证
  - 事件流
  - 盲区
  - 收口
id: review-goal-dispatch-jsonl
status: unconfirmed
version_ts: '2026-12-05T16:26:14.667Z'
updated: '2026-12-05T16:26:14.667Z'
type: facts
candidate_of: event-logging-conventions
---
## 事实

主会话侧 review_goal 调用被拒（如 ERR_SPEC_REVIEW_GOAL_NOT_REVIEWING）不落 dispatch.jsonl——该账面只记 dispatch/结算事件流，review_goal 属 spec 插件，不写它是职责划分而非缺陷。

真正的缺口在拒收路径本身：`plugins/spec/host/domain/specs/goal-review.ts` 的 reviewGoal 在 goal 非 auto_reviewing 时只抛错，不落 reviews 行、不落 transitions 台账、不发诊断事件；成功路径是同事务三写，拒收路径零写。已登记 bug 3fe0b98d-6a4e-4f9b-b208-9732a698afe3（open）。因此仅靠事件流复盘时该段完全缺失。

## 取证配方

收口异常取证时，dispatch.jsonl 缺行 ≠ 没发生异常；须并用：

- query_spec 的 acProjection（投影逐条 met 状态）与 latestReviews；
- 主会话自身的调用与拒绝记录。

判例：容器 plugin-core-projects-delegation-retirement 收口①，dispatch.jsonl 全流干净（零 triage 事件），但 review_goal 已被拒且 14 条 AC 全 unmet——异常只存在于主会话记录与 query_spec 投影中。

## 适用

一切涉及收口段/主会话调用面的异常还原；不适用于 worker 侧异常（照常落账）。

## 来源

容器 plugin-core-projects-delegation-retirement 复盘（2026-12-05）第一节与第一节第 7 行事实。
