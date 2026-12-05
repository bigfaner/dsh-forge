---
title: '循环内质量门下限不随 AC 裁剪：最低门集合 = tsc -b + lint:test-types + 触点包门'
summary: >-
  循环内质量门下限不随 AC 裁剪：最低集合 = tsc -b（不含测试文件）+ lint:test-types（测试文件类型检查）+ 触点包
  lint/test 门。每容器按 AC 各自裁剪时最弱者把债推给下游容器（判例 3dbb7fde：上一容器测试类型错误 → 本容器 lint-all 红）。
keywords:
  - 质量门
  - tsc
  - 'lint:test-types'
  - 测试类型
  - ac裁剪
  - 最低门集合
  - 下游容器
id: ac-tsc-b-lint-test-types
status: unconfirmed
version_ts: '2026-12-05T15:23:19.884Z'
updated: '2026-12-05T15:23:19.884Z'
type: conventions
candidate_of: task-pipeline-business-rules
---
## 约定

循环内质量门的**下限集合不随 AC 裁剪**，每个容器/每张卡的最低门集合：

1. `tsc -b`（构建类型检查——注意它**不含测试文件**）；
2. `lint:test-types` 步（测试文件类型检查，tsc -b 照不到的面由此步覆盖）；
3. 受触点包自身的 lint / test 门（按改动包落进某张卡的判据或收口校验）。

允许按 AC 增加（更严的）门，不允许减掉上述最低集合——每个容器各自按 AC 裁剪质量门时，最弱者把类型债推给下游容器。

## 适用条件

- 容器循环内质量门配置与收口校验；拆解复核第⑤查（质量门覆盖面，见 decomposition-ac-consumption-point-and-acceptance-card-prerequisite）可用本条作为最低集合核对基准。

## 反例边界

- 纯文档/纯配置改动无测试触点时，`lint:test-types` 可由复核判定豁免，但豁免须显式记录，不默认缺席。
- 本条只约束循环内门；结算门的范围以结算配置为准。

## 来源锚点

- 容器 project-officialization-closing 复盘 C 节第 3 条。
- 判例：bug 3dbb7fde-04ba-4a9b-a7fb-c48d4923e7ae——上一容器测试类型错误（其质量门未含测试类型检查），本容器 lint-all 全量红被迫代偿。
