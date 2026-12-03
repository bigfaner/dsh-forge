---
title: 升版漂移面台账（official-face contract anchors·左栏官方面）
summary: '左栏官方 WorkspaceBrowser 直渲与普后跟随链对官方包内部形态（JSX/owner props/locale 链/事件载荷/registry 写序/Picker 语义）的结构镜像消费，须登记 official-face-contract-anchors 台账并各配锚定测试；官方包升版漂移即红，按台账重核销。'
keywords:
  - 升版漂移面
  - 契约锚
  - WorkspaceBrowser
  - directoryFlow
  - locale
  - domain/changed
domainPath: .knowledge/conventions/
来源容器: sidebar-official-workspace-browser
来源任务: 17
bug id: 无
id: official-face-contract-anchors
status: unconfirmed
type: conventions
version_ts: '2026-12-03T00:00:00.000Z'
related_doc: docs/conventions/official-face-contract-anchors.md
---

# 升版漂移面台账（official-face contract anchors·左栏官方面）

## 规则

凡以「结构同型窄接口/文本片段镜像」消费官方包内部形态（无类型化 import 消费面或升版易碎
假设）者，登记 `docs/conventions/official-face-contract-anchors.md`「升版漂移面」节：判据源
（官方面 + 精确 pin 版本文件:行）、消费点、退化行为、锚定测试五元组齐全；每行配一条
`tests/contract/` 锚定测试（pin 版本 + 分发面语义文本片段，升版漂移即红）。

## 登记（sidebar-official-workspace-browser，pin @deepseek-ai/* 0.2.2-rc.5）

| 锚 id | 判据源 | 消费点 |
|---|---|---|
| offi-browser-jsx | ui-workspace WorkspaceBrowser.tsx：css.root/rail 根容器、data-sidebar-list-area、useSectionScroller 宽态绑定 | e2e 官方结构锚 + wco.css 补偿保留判据 |
| offi-directoryflow-owner | contract/slots.ts DirectoryFlowOwnerProps 五成员（open/busy/onPicked/onCancel/onError）+ 洞 single/owner 声明 | project 插件 directoryFlow 缝组件（headless） |
| offi-locale-chain | dsh-client-locale addLanguage（BCP 47 pattern、fallback 须已注册、链终止于 en、环/断链 fail-loud）+ register (ns,locale) 唯一 + detectBrowserLocale 精确/主语言两级 | zh-CN 语言包正门（id zh-CN、fallback zh） |
| offi-domain-changed-payload | dsh-storage-domain events.d.ts DomainChanged 判别族 + table:'' 全局单例写口径 | project host workspace-follow 窄类型 + 过滤谓词 |
| offi-create-canonical | dsh-workspace create()：realpath canonical 化 + 同 canonical 幂等复用 | projects 注册链落地确认 |
| offi-delete-order-first | dsh-workspace delete()：durable order 先于 table 删除写、失败回滚保发布、未知 id 幂等 | 删除级联与对账终态 |
| offi-createcanonical-three-phase | spec.d.ts pendingMutation 判别联合 + 私有 createCanonical/recoverPendingMutation：pending 标记 → table put → 终态 order 三段写回滚 | 启动对账就绪门（inject 门 = init 串行完成恢复） |
| offi-picker-snapback-retry | WorkspacePicker.tsx:103-110 snap-back effect + :173-178 openDirectoryFlow（错误 Modal 上清错误态再抬 flow，重试钮 disabled=!flowAvailable） | 缝组件交互形态照抄 + e2e 走查 |

锚定测试 = `tests/contract/pin-official-face-drift-anchors.test.ts`（domain/changed 另见
pin-domain-changed-payload.test.ts、zh-CN 键覆盖另见 pin-16-zh-cn-locale-coverage.test.ts）。

## 依据

- 升版漂移即静默退化（判据源消失 = 消费点退化径触发）违反 AGENTS §7 零静默——登记义务。
- 语义以 pin 版本分发面为验收口径；行号以源码仓 HEAD 为参照，升版时按台账逐行重核销。

## 先例

- sidebar-official-workspace-browser Goal 1/3/4（卸影子直渲 + 语言包 + 普后跟随）。
