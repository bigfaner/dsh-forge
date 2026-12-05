---
title: mermaid 判别图需节点引用完整性测试：validate_mermaid 拦不住悬空边
summary: >-
  validate_mermaid 只查语法、逐字 pin 只查字面，均拦不住 mermaid 判别图的悬空边（边端点 id 未声明时 mermaid
  会隐式建出孤立节点，渲染不报错）。凡进协作总纲的 mermaid 图需配节点引用完整性测试：边两端 id 必须在声明集内。落点
  plugins/spec/tests/collab/collab-mermaid-node-refs.test.ts。
keywords:
  - mermaid
  - diagram
  - validate
  - dangling-edge
  - node-reference
  - test
  - collab
id: mermaid-validate-mermaid
status: unconfirmed
version_ts: '2026-12-05T10:23:42.118Z'
updated: '2026-12-05T10:23:42.118Z'
type: pitfalls
procedure: true
candidate_of: committed-json-artifacts-byte-verified-no-bom
---
## 现象

协作总纲里的 mermaid 判别图出现过悬空边：边的端点 id 未在任何节点声明。`validate_mermaid` 只查语法，逐字 pin 只查字面，都拦不住——mermaid 对未声明的端点会**隐式建出孤立节点**，渲染不报错，图语义已错。

## 规则

凡产出含 mermaid 图的交付（协作总纲等），配节点引用完整性测试：**每条边的两端 id 必须出现在图的声明集内**。

落点判例：`plugins/spec/tests/collab/collab-mermaid-node-refs.test.ts`。

## 适用条件 / 边界

- 成立：mermaid 语法（隐式建节点是 mermaid 行为，非校验器 bug）。
- 不成立：不含边引用的图（纯 flowchart 无向引用）无需此测试；改用图片而非 mermaid 源时本条不适用。
