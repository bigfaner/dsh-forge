---
title: 契约测试宽泛词锚：要点被删不会红
summary: >-
  契约测试以宽泛词（「含阻断级/建议级」）或相邻句共享的锚词钉文档要点时，要点被删测试仍红不了。判据列了 N
  项就逐项断言且每项用独有锚；每条新增断言做「删文字看红」的反例验证。
keywords:
  - 契约测试
  - 断言过弱
  - 独有锚
  - 反例验证
  - stale-assertion
  - skill-doc
id: stale-assertion-skill-doc
status: unconfirmed
version_ts: '2026-11-29T04:25:04.006Z'
updated: '2026-11-29T04:25:04.006Z'
type: pitfalls
---
## 错误路径

契约测试用宽泛词作锚：断言技能文档「含『阻断级』『建议级』两个词」，判据却列了七个必须穷举的阻断级条目。把其中任意一项从文档删掉，测试仍绿。

同形变体：两条相邻句子共享同一个锚词——删掉「问题出在 spec 自身时不改 spec」，测试仍被旁边的「停下呈给用户」命中。

## 规避

- 判据列了 N 个要点的，测试逐项断言，每项一个**独有锚**（该项特有的词，不出现在相邻句）。
- 每条新增断言做反例验证：临时删掉被钉的文字，确认变红，再还原；验证结果写进结算说明。
- 评审时对契约测试做「删一段看红不红」的推演，只看「测试是绿的」不算证据。

## 溯源

- bug：00a3c8ca（修复提交 92285f33）
- 来源容器：task-loop-decomposition-review
- 被测物：`plugins/task-loop/tests/contract/to-tasks-skill-doc.test.ts` 对 `skills/to-tasks/SKILL.md` 的断言
