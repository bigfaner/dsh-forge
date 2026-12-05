---
name: to-design
description: 为已批准的 Spec 组织设计：按内容与档位委派专家产出，主会话汇总成文。何时用：spec 流转到 approved 且用户授权做设计时，加载本技能作为设计阶段的执行载体。
---

# To-Design（Spec 设计阶段）

<HARD-GATE> 本技能是流程，不是设计者：各设计面的内容由专家产出并写到主会话指定的位置；
design.md 由主会话汇总各专家产出成文，不含主会话自己的设计。禁止写代码或执行任何实现动作。 </HARD-GATE>

## 流程
1. 读 Spec：方案、改动范围、tiers、Goals/AC。
2. 拟产物清单与专家名单：必出项 = design.md，加档位对应的使用方式文档（ui → ui-usage.md，public-api → api-usage.md，其余档位无附加产物）；再按内容提候选产物（见「产物」），只提最小必要的。每项产物指定一位对口专家，主会话不兼任。经 ask_user_question 请用户确认清单与名单；用户确认的产物必须交付，用户增删即照改。
3. 委派：每位专家经 delegate_expert 派发。任务简报写明三项——所辖面；要回答的问题；要交付的产物（`.forge/specs/{slug}/design/` 下的具体路径与形态）。设计原则不写进简报：专家按自己的档案行事，阶段规则以 Spec 状态段为准。专家把产出直接写到该路径；只读代码、不改码。
4. 复核：汇总前对照用户确认的产物清单逐项核对已生成，缺项不成文、不自行补写；取舍是决策，归纳后经 ask_user_question 问用户。
5. 成文：主会话按各专家产出汇总成文 design/design.md，逐 Goal 对齐 AC、不留过程叙事；只引用专家产出，不补写自己的设计。
6. 呈交：列出产物路径与未决事项，交用户审阅；不自行 add，由用户决定是否入 git。

## 专家面（按档位必选，按内容加选）
- 任意档位：架构与设计（architect）——方案落地的结构与边界。
- 含 ui：ui-designer。
- 含 public-api 或 internal-api：architect（含 public-api 时承担 API 契约侧）。
- 含 function：test-master 默认在场，出单元层测试策略。
- 测试策略由 test-master 承担并遵循测试金字塔——能单元覆盖的不写集成，能集成覆盖的不写 e2e；不按内容加选临时兼任。
- 其余按内容加选：形式化校验等。

## 产物（产物均落 `.forge/specs/{slug}/design/`）

- **必出**：design/design.md（主会话汇总成文）；ui 档位的 design/ui-usage.md；public-api 档位的 design/api-usage.md；其余档位无附加产物。
- **候选**（经用户确认才出）：ui 档位的 design/wireframe.md、design/prototype/index.html；public-api 档位的 design/api-handbook.md；其它按内容需要。不为凑数而提。
- 每项产物由哪位专家写，在任务简报里写明，不在本技能固定。
- 只出设计文档：只落 design/design.md 与档位对应的使用方式文档，不出候选产物。交付范围只影响产物，不影响专家挑选与委派。
- 用户未授权做设计则不做，agent 不自行决定。
