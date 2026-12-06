---
title: '循环内质量门下限不随 AC 裁剪：最低门集合 = tsc -b + lint:test-types + 触点包门'
summary: >-
  循环内质量门下限不随 AC 裁剪：最低集合 = tsc -b（不含测试文件）+ lint:test-types + 触点包全量
  vitest。简报必须写入「结算门最小集 = lint-all + 受影响包全量 vitest」条款：只要求窄范围验证的简报会让 worker
  用窄绿在结算面升格为全绿声明。同族两代判例（3dbb7fde、loop-mechanics-followups B1）。
keywords:
  - 质量门
  - tsc
  - 'lint:test-types'
  - 测试类型
  - 最低门集合
  - 结算门最小集
  - 窄绿升格
id: ac-tsc-b-lint-test-types
status: unconfirmed
version_ts: '2026-12-06T06:16:53.147Z'
updated: '2026-12-06T06:16:53.147Z'
type: conventions
supersedes: '2026-12-05T15:23:19.884Z'
---
## 约定（v2 前进）

循环内质量门**下限集合不随 AC 裁剪**，每张卡/每个容器的最低门集合：

1. `tsc -b`（构建类型检查——**机械上不含测试文件**）；
2. `lint:test-types` 步（`node scripts/lint-all.mjs` 中的测试文件类型检查，tsc -b 照不到的面唯此步能查）；
3. 受触点包全量 vitest 门。

允许按 AC 加严，不允许减掉最低集合。**结算门最小集 = lint-all（含 lint:test-types）+ 受影响包全量 vitest，缺一不许在结算面声明全绿**；简报模板须写入此条款——只要求窄范围验证（只跑自身新增测试文件）的简报，worker 会以窄绿在结算面升格为 gate 全绿声明（本容器 7 张实现卡全部如此，HEAD 实际留 7 条红灯 + 4 处测试代码类型错误）。

## 适用条件

- 容器循环内质量门配置、实现卡简报的「结算门最小集」条款、拆解复核质量门覆盖面核对。

## 反例边界

- 纯文档/纯配置改动无测试触点时 `lint:test-types` 可显式豁免并记录，不默认缺席。
- 只约束循环内与简报条款；结算面 gate 布尔与门结果的绑定见 gate-evidence-binding 约定。

## 同族判例（已两代）

- 第一代：bug 3dbb7fde-04ba-4a9b-a7fb-c48d4923e7ae——上一容器测试类型错误，本容器 lint-all 全量红被迫代偿；教训当时未沉淀为简报条款。
- 第二代：容器 loop-mechanics-followups，bug B1（fix-1，提交 345369f9）——卡 1.5（3aea222d）引入 readonly 赋值类型错误、卡 1.8（abb6151f）driver.test.ts 少传 threshold，均因简报只要求单文件窄验证而漏网；两位评审独立发现同一红灯集。

## 来源锚点

- 容器 project-officialization-closing 复盘 C 节第 3 条（v1）。
- 容器 loop-mechanics-followups 复盘第二节（v2：简报缺口与窄绿升格机制）。
