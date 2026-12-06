---
title: 契约锚台账登记纪律
summary: |-
  >-
    官方包机械面结构镜像消费登记表：判据源/消费点/退化行为/锚定测试登记义务（未登记 = 静默退化违规）；含 INV-U 统一选主谓词书面化（主树判≻createdAt≻快照序）与成立域限定、两个分叉域边界注；升版漂移面十四行（offi-*——左栏 WorkspaceBrowser 直渲、directoryFlow 缝、locale 链、domain/changed 载荷、workspace 三段写等）由 pin-official-face-drift-anchors 契约测试锚定；消费点路径居 plugins/project。
keywords:
  - 契约锚
  - 结构镜像
  - 判据源
  - 选主谓词
  - 退化径
id: official-face-contract-anchors-conventions
status: unconfirmed
version_ts: '2026-12-06T09:45:22.933Z'
updated: '2026-12-06T09:45:22.933Z'
type: conventions
supersedes: '2026-11-05T14:53:14.225Z'
---
# 契约锚台账（official-face contract anchors）

对官方 dsh 包机械面的结构镜像消费登记表：凡本仓以「结构同型窄接口」消费官方包字段/方法（无类型化 import、镜像判据）者，在此登记判据源、消费点、退化行为与锚定测试——官方包升级漂移时按本台账可检（判据源消失 = 消费点退化径触发，必须有诊断留痕，AGENTS §7 零静默）。正本 = docs/conventions/official-face-contract-anchors.md。

## 登记行（节选——全集以正本登记表为准）

| 锚 id | 判据源（官方面） | 消费点 | 退化行为 | 锚定测试 |
|---|---|---|---|---|
| INV-B-session-cwd | `sessions.list.getSnapshot().byId[*].cwd`（主视图会话行 cwd 字段） | start-session-wrap 面 `officialAnchor`（cwd 绑定——会话归属判据） | cwd 缺席 → 退成员位投影缓存径（sessionIds 包含 + INV-U 选主仲裁） | start-session-wrap 测试退化径诊断留痕用例 |
| INV-U-master-predicate | 官方 `workspaces.list` items 行集 + projects 表 ws_path 唯一性 | wrap 面 `selectMasterRow` ↔ host 面 `worktree-identity.ts` resolveProject 主树锚判 | —（漂移面 = items 行形状，INV-L 活性过滤兜底） | `master-arbitration.test.ts` |
| wrap-startSession-face | `uiWorkspace.startSession(workspaceId?)` 方法存在性 | 同文件 `installStartSessionWrap`（属性替换） | 面缺席 = 零安装零抛（no-op dispose） | `start-session-wrap.test.ts` |
| locale-translate-wrap / locale-detectBrowserLocale / locale-coverage-table | `dsh-client-locale` 0.2.2-rc.5（translate 为 TS private 原型方法实例赋值遮蔽、bind 闭包调用期动态派发、interpolation `{word}`、register 二元组唯一、detectBrowserLocale 匹配序；workspace NS zh 字典键集合 + common `workspace.defaultName`） | `plugins/project/ui/locale/face.ts` registerLocaleFace（wrap-only，零类型化 import）+ `zh-cn.ts` 覆盖表 | locale 缺席/劣形 → 零 wrap 诚实降级 warn | `zh-cn.test.ts` / `zh-cn-behavior.test.ts` / pin-16 契约测试 |

## 升版漂移面（sidebar-official-workspace-browser）

左栏官方 WorkspaceBrowser 直渲（影子退役）与普后跟随链对官方包内部形态的消费登记。锚定测试 = `tests/contract/pin-official-face-drift-anchors.test.ts`（pin `@deepseek-ai/*` 0.2.2-rc.5，行号以官方源码仓 HEAD 为参照——升版时按行重核销）。登记行包括：

- offi-browser-jsx（WorkspaceBrowser 根容器/列表区锚）；
- offi-directoryflow-owner（DirectoryFlowOwnerProps 五字段 + `sidebar.workspaces.directoryFlow` 洞声明）→ `plugins/project/ui` directoryFlow 缝组件；
- offi-locale-chain / offi-locale-bind-dispatch / offi-renderer-t-cache / offi-resolvetext-bypass（locale 链语义 / bind 动态派发 / renderer t 缓存键 / resolveText 绕过面——本仓零消费仅登记）；
- offi-domain-changed-payload（`dsh-storage-domain` DomainChangedBase 载荷判别）→ `plugins/project/host/projects/workspace-follow.ts`；
- offi-create-canonical / offi-delete-order-first / offi-createcanonical-three-phase（`dsh-workspace` create 幂等 / delete 写序 / 三段写与 pending 恢复）→ 注册确认、Goal 删除级联与启动对账就绪门；
- offi-picker-snapback-retry（WorkspacePicker snap-back 与重触发）；
- offi-workspace-menu-action / offi-sidebar-right-nav（context-menu MenuContribution 与 ISidebarRight openTab/isExpanded/toggleExpanded/mounted）→ `plugins/project/ui/workspace-menu-face.ts` / `overview-dock-face.ts`。

## INV-U 统一选主谓词（判据书面化）

1. **主树行必胜**：候选集中唯一「归一 path 是其它候选行归一 path 的祖先前缀」的行胜出（host 正本 = 锚 realpath(git-common-dir) 恒在主树内；wrap 镜像 = 祖先前缀判，零 git 探针）。
2. **主树判缺席退 createdAt 最新**（解析失败视为最早）。
3. **平手保快照序首行**。

仲裁优先级两侧一致（主树判 ≻ createdAt ≻ 快照序）。

**成立域限定（M1）**：镜像同构前提 =「worktree 全在主树子树内」——`worktree_dir` 逐项目可配（host `worktree-identity.ts` getWorktreeDir），外置布局下两半边可分叉；默认布局（`<主树>/.forge/worktrees`）下前提恒成立。

**分叉域二：祖先非 git 注册根行劫持**——host 侧有守卫：`worktree-identity.ts` `isGenuineGitRoot` 域归属核验（bug bc81f4b8 收口）；wrap 前缀判无同锚过滤——此分叉域为 host 守卫单侧兜底面。

**口径差边界注（host 精确命中短路 vs wrap 无 cwd 恒主树胜）**：host `resolveProject` 遍历中「cwd 精确命中注册根」即短路返回，先于主树锚判与同锚多行仲裁；wrap 面无 cwd 输入一律经 INV-U 主树判仲裁——输入集合不同所致，非谓词分叉，不违镜像同构契约。

> 注：旧文消费点路径 `apps/web/src/client-plugin/start-session-wrap.ts`、`apps/host/src/ipc/worktree-identity.ts` 等已随 apps/ 退役改指插件包现址（host 判据现居 plugins/project/host）；升版漂移面十四行为 sidebar-official-workspace-browser 后新增登记。
