---
title: evidence_debt 派生卡须过廉价校验才生成：目标 spec 存在、非模块级 skip、断言主题相关、同容器同 suite 查重
summary: >-
  版本 2：在既有三道廉价校验（目标 spec 存在、非模块级 skip、断言主题相关）之上追加第四道——派生前做同容器同 suite
  查重，已有显式取证卡则不派生（判例：台账缺陷 531a316b，机械债卡与显式卡并存冗余）。
keywords:
  - evidence_debt
  - 债卡
  - 廉价校验
  - test.skip
  - 派生
  - task-loop
  - 收口
  - 同suite查重
id: evidence-debt-spec-skip
status: unconfirmed
version_ts: '2026-12-05T15:23:19.983Z'
updated: '2026-12-05T15:23:19.983Z'
type: conventions
procedure: true
supersedes: '2026-12-05T03:12:44.169Z'
---
## 约定

evidence_debt 派生卡在生成前必须通过四道廉价校验，任一不满足即不派生：

1. 目标 spec 文件存在；
2. 目标测试不是模块级 `test.skip(true)`（跳过的测试永远产生不了证据）；
3. 断言主题与来源卡相关（全文无来源卡主题的断言 = 派生也结不了账）；
4. **同容器同 suite 查重**：同容器内已有指向同一 suite 的显式取证卡时不派生——显式卡是按 AC 精心构造的，机械债卡与之并存只会重复取证、互抢证据或阻塞收口（台账缺陷 531a316b）。

## 适用条件

- 任务按 facets（ui/api）声明了 evidence_debt、循环自动派生 test-run 债卡的路径。
- 与既有条目 evidence-debt-spec-e2e-skip 同族：机械派生不看 spec 口径；本条把防线从「拆解期预期 + 人工 skip」前移到「派生期校验」，能省一张必然冗余或必然阻塞的卡。

## 反例边界

- 纯 host/core 任务按构造不可达派生，本约定不涉及。
- 校验是廉价的静态检查，不保证派生卡一定能跑绿——只过滤结构性必然阻塞或必然冗余的卡。
- 跨容器同 suite 不在查重范围（各容器结算独立）。

## 来源锚点

- 容器 forge-schedule-chain-edit-and-chip（编排链 e8947240）收口复盘（前三道校验）。
- 容器 project-officialization-closing 复盘 C 节第 4 条（第四道同 suite 查重）；台账缺陷 531a316b。
