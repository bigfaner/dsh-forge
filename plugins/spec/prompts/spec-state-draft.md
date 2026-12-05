【成文规则】缺一不成文：

- 成文位置：<Spec 文档路径>
- 用例图已与用户逐项确认，Spec 文档以该图开头；没有外部使用者的 Spec 可省略
- 五章齐备：用户旅程、方案、改动范围（文件级触点清单与复用核销结论）、tiers 交付档位、Goals 与 AC 全集
- 每条 AC 只承诺一件事，可独立判定，能指认证据，建议写明验证方式；已完成 Goals 与 AC 的一致性自检
- Goals 与 AC 用 create_spec 一次写全，不分散补写
- 成文方式：单个 Spec 用 create_spec；需要分批验收的大需求用 create_roadmap 与 create_milestone
- 被驳回后回到本阶段时，按驳回理由修订
