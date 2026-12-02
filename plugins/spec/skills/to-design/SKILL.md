---
name: to-design
description: 为已批准的 Spec 组织设计：按内容与 tier 委派专家产出，主会话汇总成文。何时用：spec 流转到 approved 且用户授权做设计时，加载本技能作为设计阶段的执行载体。
---

# To-Design（Spec 设计阶段）

<HARD-GATE> 本技能是流程，不是设计者：各设计面的内容由专家产出并写到主会话指定的位置；
design.md 由主会话汇总各专家产出成文，不含主会话自己的设计。禁止写代码或执行任何实现动作。 </HARD-GATE>

## 流程
1. 读 Spec：方案、改动范围、tiers、Goals/AC。
2. 拟专家名单与分工：按内容定领域，按 tier 定必选面；每个设计面都有一位专家负责，主会话不兼任。名单与分工告知用户（不必等确认）。
3. 委派：每位专家经 delegate_expert 派发。指令写明所辖面、要回答的问题、产出形态，以及产物的存储位置（`.forge/specs/{slug}/design/` 下的具体路径）。专家把产出直接写到该路径；只读代码、不改码。指令须带上 Spec 状态段「设计与拆解规则」全文（核心原则：最小必要）。
4. 复核：汇总前按档位逐项核对下表产物已生成，缺项不成文；取舍是决策，归纳后经 ask_user_question 问用户。
5. 成文：主会话按各专家产出汇总成文 design/design.md，逐 Goal 对齐 AC、不留过程叙事；只引用专家产出，不补写自己的设计。
6. 呈交：列出产物路径与未决事项，交用户审阅；不自行 add，由用户决定是否入 git。

## 专家面（按 tier 必选，按内容加选）
- 任意档位：架构与设计（architect）——方案落地的结构与边界。
- 含 ui：ui-designer。含 api：architect（API 契约侧）。
- 按内容加选：测试策略、形式化校验等。

## 交付范围（产物均落 `.forge/specs/{slug}/design/`）

| 产物 | 路径 | 条件 |
|---|---|---|
| 设计正文 | design/design.md | 必出，主会话汇总成文 |
| UI 使用方式 | design/ui-usage.md | ui 档位，ui-designer 产出 |
| API 使用方式 | design/api-usage.md | api 档位，architect 产出 |
| 线框稿 | design/wireframe.md | ui 档位，专家产出 |
| HTML 原型 | design/prototype/index.html | ui 档位，专家产出 |
| API 手册 | design/api-handbook.md | api 档位，专家产出 |

- 完整设计：按档位出上表产物。
- 只出设计文档：只落 design/design.md 与档位对应的使用方式文档（ui-usage.md / api-usage.md），不出线框稿、原型与 API 手册。交付范围只影响产物，不影响专家挑选与委派。
- 用户未授权做设计则不做，agent 不自行决定。
