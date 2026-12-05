---
title: 升版漂移面台账（official-face contract anchors·左栏官方面）
summary: >-
  左栏与项目行菜单对官方包内部形态的结构镜像消费，须登记 official-face-contract-anchors
  台账并各配锚定测试，官方包升版漂移即红。现有十行（左栏八行 + 官方项目行菜单两行）；不在 inject 名单的官方服务经 ctx.get
  现查，不属性直取。
keywords:
  - 升版漂移面
  - 契约锚
  - WorkspaceBrowser
  - contextMenus
  - sidebarRight
  - workspace-menu
  - ctx.get
id: official-face-contract-anchors
status: unconfirmed
version_ts: '2026-12-05T15:05:56.648Z'
updated: '2026-12-05T15:05:56.648Z'
type: conventions
candidate_of: forge-pluginization-three-domain-map
slug_hint: official-face-contract-anchors
---
# 升版漂移面台账（official-face contract anchors·左栏官方面）

正本：`docs/conventions/official-face-contract-anchors.md`。本条目是其自含全文，正本改版时同步（AGENTS §1.9：同一提交内同步条目，无法同步时在提交说明里声明欠账与补齐时点）。

## 规则

凡以「结构同型窄接口 / 文本片段镜像」消费官方包内部形态（无类型化 import 消费面，或升版易碎假设）者，登记 `docs/conventions/official-face-contract-anchors.md`「升版漂移面」节：判据源（官方面 + 精确 pin 版本文件:行）、消费点、退化行为、锚定测试五元组齐全；每行配一条 `tests/contract/` 锚定测试（pin 版本 + 分发面语义文本片段，升版漂移即红）。

## 登记（pin @deepseek-ai/* 0.2.2-rc.5）

来源容器：sidebar-official-workspace-browser。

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

来源容器：project-officialization-closing（2026-12-05）。

| 锚 id | 判据源 | 消费点 | 退化行为 |
|---|---|---|---|
| offi-workspace-menu-action | dsh-client-ui-context-menu `MenuContribution<'workspace'>`：`resolve(target, signal)` 允许返回 Promise（`src/client/types.ts:101`）；target 行自带 `workspaceId/path/displayTitle`（workspace `src/client/contract/slots.ts:60-65`）；官方 workspace 行菜单占重命名 order 100 / 删除 order 300（workspace `src/client/index.ts:325-335`） | `plugins/project/ui/workspace-menu-face.ts`：「打开项目概览」target workspace / order 200 / resolve 只在主项目行返回一项；resolve 直判，不用 `observe` | 形状漂移 → 菜单注册面失锚（resolve 缝抛错 = 空数组降级 + 诊断留痕） |
| offi-sidebar-right-nav | dsh-client-ui-sidebar-right `lib/types/client/service.d.ts` `ISidebarRight`：`openTab<K>(kind, options?)`（`:168`）、`isExpanded(): boolean`（`:183`）、`toggleExpanded(): void`（`:185`，无在场面抛错）、`mounted: ObservableSnapshot<SessionId \| undefined>`（`:148`） | `workspace-menu-face.ts` 点击动作（openTab 概览 tab / isExpanded 休眠补判 toggleExpanded / mounted 订阅做锚定交还）；`overview-dock-face.ts` 的 sidebarRight 消费切片 | 缺席或劣形 → 点击动作逐段 fail-soft（打开 / 展开 / 锚定三段独立降级，诊断经 emitDiag 留痕） |

锚定测试 = `tests/contract/pin-official-face-drift-anchors.test.ts`（domain/changed 另见 `pin-domain-changed-payload.test.ts`、zh-CN 键覆盖另见 `pin-16-zh-cn-locale-coverage.test.ts`；上述两行对应 ⑨ 组）。

## 取官方可选服务的纪律

`contextMenus` 这类不在客户端插件 inject 名单里的官方服务是**可选依赖**：必须经 `ctx.get(name)` 每次消费点现查，不能属性直取——cordis 严格注入下未声明服务的属性读取得 `undefined`，恒走降级分支，功能静默缺席（bug `ef93a72c`，2026-12-05 真机实证）。也不要把它加进 inject：那是硬依赖，插件在无该服务的宿主上会永不激活。写这类消费面的单测时，假 ctx 若直接把服务挂成属性，会遮住注入语义而全绿；装配锚测试要用真实 cordis `Context` 提供服务。

## 真机菜单的实际项

2026-12-05 隔离 dsh web 宿主上，workspace 目标行右键菜单为「重命名 / 打开项目概览 / 在文件夹显示 / 删除 Worktree」四项——官方项比按 `0.2.2-rc.5` 源码核销的多「在文件夹显示」，说明被测宿主装载的官方包与仓库 pin 不同代。升版后以真机为准重核销。

## 依据

- 升版漂移即静默退化（判据源消失 = 消费点退化径触发）违反 AGENTS §7 零静默——登记义务。
- 语义以 pin 版本分发面为验收口径；行号以源码仓 HEAD 为参照，升版时按台账逐行重核销。
