---
name: to-design
description: 为已批准的 Spec 做设计：按 spec 内容与 tier 挑选专家并产出设计文档。何时用：spec 流转到 approved 且用户授权做设计时，加载本技能作为设计阶段的执行载体。
---

# To-Design（Spec 设计阶段）

<HARD-GATE> 设计先行，禁止写代码或执行任何实现动作——本技能只产出设计文档，落 `.forge/specs/{slug}/design/` 下。 </HARD-GATE>

## 专家挑选（动态，不固定）

专家不设固定名单：按 Spec 正文内容与 tier 动态挑选。挑选判据：

- **按内容**：Spec 方案触及什么领域，就挑对应领域的专家（如架构决策 → architect；测试策略 → test-master；UI 形态 → ui-designer；形式化校验 → formal-verifier）。
- **按 tier**：Spec 的 tiers 交付档位决定专家面——含 `ui` 档位须挑 ui-designer，含 `api` 档位须补 API 契约侧评审；纯 `pure-logic` / `docs` 不强配专家。
- 每位入选专家的职责与产出在派发时明确，不预设一律全派。

## 执行步骤

1. **读 Spec**：读 `.forge/specs/{slug}/spec.md` 全文，取方案、改动范围、tiers 与 Goals/AC。
2. **挑专家**：按上述判据从专家清单中挑选，不固定。
3. **分头设计**：各专家就所辖面给出设计要点与取舍；取舍是决策，仍问用户。
4. **成文**：设计正文落 `.forge/specs/{slug}/design/design.md`，逐 Goal 对齐 AC，不留过程叙事。

## 产物落点

四种产物均落 `.forge/specs/{slug}/design/` 子目录下（spec 目录根只放 spec.md），agent 默认不 add，由用户决定是否入 git：

| 产物 | 路径 | 条件 |
|---|---|---|
| 设计正文 | `.forge/specs/{slug}/design/design.md` | 必出 |
| 线框稿 | `.forge/specs/{slug}/design/wireframe.md` | ui 档位 |
| HTML 原型 | `.forge/specs/{slug}/design/prototype/index.html` | ui 档位，供人查看 |
| API 手册 | `.forge/specs/{slug}/design/api-handbook.md` | api 档位 |

## 只出设计文档

用户选「只出设计文档」（`transition_spec` 返回的 `next.design.scope` 为 `design-doc-only`）时，只产出 `design/design.md`——不挑专家、不出线框稿、原型与 API 手册，即使 spec 含 ui / api 档位。

用户未授权做设计（`proceed` 为 false 的拒绝裁决）则不做，agent 不自行决定。
