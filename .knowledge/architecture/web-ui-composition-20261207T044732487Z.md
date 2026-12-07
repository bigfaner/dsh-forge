---
title: 网页界面组件级架构：官方宿主占用与官方缝名册
summary: >-
  四层分层（官方宿主→官方壳内核→产品插件 client bundle→plugins/*/ui 产品视图）；产品官方缝名册（左栏官方
  WorkspaceBrowser 直渲 + hero/knowledge keyed 面板 + 召回页签 + directoryFlow 缝 +
  shell.overlay 舞台入口）；中区 = 官方 ConversationRoot 白拿；SC2 直读零
  store、令牌唯一（零裸值纪律，当前无机械拦截）；知识面门控与工作台桥；RPC = typert-transport 单通路（无 preload
  面）；退役结构注记（自建 Electron 宿主/apps/web 壳随 apps/ 退役）。
keywords:
  - web-ui
  - client-plugin
  - slots
  - 官方件
  - 令牌
id: web-ui-composition
status: unconfirmed
version_ts: '2026-12-07T04:47:32.487Z'
updated: '2026-12-07T04:47:32.487Z'
type: conventions
procedure: true
supersedes: '2026-12-06T09:41:24.273Z'
---
# dsh-forge Web UI 组建逻辑（组件级架构）

> 位置：docs/architecture/web-ui-composition.md · 基准：apps/ 退役后 HEAD（host-and-packages-retirement）
> 代码路径基准：产品界面代码居根级 `plugins/*/ui`；本项目不自建宿主与壳。
> 维护约定：**改装配结构/槽位/官方件选型时同步本文档**。

## 0. 一句话心智模型

dsh-forge 不是「仿 dsh 的自研界面」，而是**官方壳的另一个占用者**：与官方桌面共用同一壳内核、同一组件库、同一套 `--dsw-*` 令牌。占用方式收束为**官方缝登记**——产品的每一块界面都登记在官方槽位/名册上，由官方基座渲染；仅官方无对应件处自绘领域组件（行语言对齐官方）。sidebar-official-workspace-browser 后左栏浏览区归官方 WorkspaceBrowser 直渲（§6），影子里程只剩品牌行两内容洞 + hero 工作区控件等少量 single 槽内容替换。

两条硬纪律贯穿：**令牌唯一**（视觉全走官方令牌，零裸值纪律，当前无机械拦截）+ **SC2 直读**（状态全部 RPC/官方快照源直读，零 watch、零快照回流、零全局 store）。

## 1. 分层图（官方宿主到产品插件 UI）

- **L1 官方宿主层**：官方 dsh 应用本体——本项目零自建宿主，自建 Electron 宿主已退役（官方进程编排 / preload 面 / profile 装载全官方）。
- **L2 官方壳内核层**：官方 dsh-client-web + ui-* 组合树（AppFrame 官方槽位树：sidebar / main roster / 官方右栏 / shell.overlay）。
- **L3 产品插件层**：根级 `plugins/*/client bundle`（dist/client.js 自含 classic script）——各插件 client 入口经 ctx.slots 注册官方缝（project ui/official-seams、knowledge ui/faces、task-loop、markdown-kit、input-history、quote-reference、super-composer 等）+ typert.remote-client.js 数据通道。
- **L4 产品视图层**：`plugins/*/ui/`——project/ui（hero 面板/工作区拾取/目录流/概览 dock tabs/添加项目流程）、knowledge/ui（知识浏览/卡片/抽屉/召回页签）、task-loop/ui、spec/ui、expert-squad/ui、markdown-kit/ui、input-history、quote-reference、super-composer。

## 2. 产品官方缝名册（登记面 = 各插件 ui faces/official-seams）

| # | 官方槽位 | 槽型与登记参数 | 占用组件 | 注入面 |
|---|---|---|---|---|
| 1 | `sidebar.workspaces` | single · **官方直渲**（影子登记退役） | 官方 WorkspaceBrowser（ui-workspace） | `sidebar.workspaces.directoryFlow` 子洞由项目插件 -100 缝占用（§6） |
| 2/3 | `sidebar.brand.mark/name` | ——（随壳退役：官方品牌行直渲，零产品影子） | 官方 | —— |
| 4 | `main` | keyed · key `'dswf-hero'` | ForgeHeroPanel（plugins/project/ui/hero/） | ——（UF-2 零项目引导面板） |
| 5 | `main` | keyed · key `'dswf-knowledge'` | ForgeKnowledgePanel（plugins/knowledge/ui/） | `bridge`（抽屉目标缝） |
| 6 | `sidebar.panellist` | list · id `'dswf-knowledge'` · order 20 · label 知识库 | ForgeKnowledgeGlyph | 点击 = 官方 `layout.selectPanel` |
| 7 | `conversation.view` | list · id `'dswf-recall'` · order 20 · label 知识召回 | ForgeRecallView（plugins/knowledge/ui/RecallTab.tsx） | `openKnowledgeEntry`（→ 桥跳转） |
| 8 | `conversation.hero.workspace` | single · -100 影子（plugins/project/ui/hero-picker-face.ts） | ForgeHeroWorkspacePicker | `workspaces.list` 快照源 + `openWorkspace`；不声明 children（供养 directoryFlow 子洞） |
| 9 | `shell.overlay` | list（各插件按需登记） | super-composer factory-bridge 等项目/流程舞台入口 | 官方树内槽位入口 portal 渲染 |

配套机制：`inject = ['slots','sessions','uiWorkspace','workspaces','sidebarRight','layout']`；影子纪律 = single 槽 lowest renders（#8 不声明 children）；**知识面门控**（bug 2ffb0a82）——#5/#6/#7 三登记受 `__DSH_FORGE_HOST_PLUGINS__.knowledge` 宿主插件位门控，缺席整组跳过；工作台桥 `__DSH_FORGE_WORKBENCH__`（showKnowledge / showSession + 抽屉目标 store），缺席期导航 fail-soft no-op；升版漂移面登记于 `docs/conventions/official-face-contract-anchors.md`「升版漂移面」节，锚定测试 `tests/contract/pin-official-face-drift-anchors.test.ts`。

## 3. 中区 = 官方 ConversationRoot（白拿口径）

中区会话面全部官方直渲，产品零登记零自绘：官方头部链（lineage 标题/actions/utilities/corner ExpandButton）+ 官方页签行（chat + trajectory order 10 + dswf-recall order 20）+ 官方内容面（chat 转录/composer/草稿 + trajectory 官方轨迹表）。机制铁律（fix-23 探针实证）：renderSlot 授权按占用者注册行**自声明 children** 发放——产品影子恒拿不到官方子座渲染权，此即 `main.conversation` 影子退役根因。

## 4. 产品全局面板族（main keyed roster + 常驻舞台入口）

main keyed roster：`'dswf-hero'` → HeroPanel（HeroEmpty 纯渲染件）；`'dswf-knowledge'` → KnowledgePanel（项目锚推导 + 抽屉目标 + KnowledgeView）；null 缺省 = 官方会话面板。shell.overlay → 舞台入口（各插件按需登记）：相位推导（settling/hero/session）、data-dswf-workbench 锚、hero 面板驱动（heroPanelDrive 纯函数 + 一次性守卫）、UF-3 流程宿主（AddProjectFlow）、WorkspacesAnchor、知识模式右栏联动。面板互换全走官方径 `layout.selectPanel(id|null)`；产品视图态机已退役。

## 5. 会话页签族（conversation.view roster）

chat（官方直用）+ trajectory（官方直用）+ `dswf-recall`（产品唯一登记）：ForgeRecallView → 官方 session 作用域标准 props → 项目锚推导 → RecallTab（recall-model 纯投影 + sessionRecall 单通道，only:id 激活即挂载每次选中重拉）→ 命中行 openKnowledgeEntry → 桥跳转进知识面板开抽屉。hero 工作区控件 = `conversation.hero.workspace` 影子（#8）。

## 6. 左栏（官方 sidebar 壳 + 项目插件缝）

官方 WorkspaceBrowser 直渲左栏项目列表（分组/拖拽/归档/置顶/重命名/Ctrl+O 全官方面自持）；`sidebar.workspaces.directoryFlow` 子洞 → @dsh-forge/project directory-flow 缝（single · -100 影子、headless、open 上升沿触发一次选取，onPicked → 官方 adoptDirectory → createWorkspace 幂等收尾）；zh-CN 语言包正门（project ui/locale/face：addLanguage + NS register 覆盖）；host 半场普后跟随（project host/projects/workspace-follow：官方 'domain/changed' 订阅——删除级联善后、重命名回写，fail-soft + emitDiag 留痕）；品牌行官方直渲零产品影子；panellist 'dswf-knowledge' 行官方 PanelRow。

## 7. 知识视图（plugins/knowledge/ui/）

KnowledgeBrowse（官方 Pill 范围 + 官方 Input 关键词 + 自绘 DomainTree/KnowledgeCardGrid + browseFaceState 四态）→ use-knowledge-browse（browse-model 过滤态机 reducer + 装载纯函数）→ EntryDrawer（useEntryDetail 按需拉取 + 官方 MarkdownText）。抽屉打开态归工作台桥持有，跨视图唯一通道 = 工作台桥。

## 8. 模态层（plugins/project/ui/add-project/，官方 Modal 壳）

AddProjectFlow（宿主 = shell.overlay 舞台入口；打开缝 = 页内全局 `__DSH_FORGE_ADD_PROJECT_FLOW__`，缺席 fail-soft warn）：flow-model 相位机 browser → form ⇄ repick → executing → success/failure；DirectoryBrowser + RegisterForm 五字段受控行 + 执行反馈（TextShimmer / registerFailureCopy 补偿口径）。

## 9. 横切面

- **状态**：SC2 直读三源——官方快照源 + 插件数据通道直读 + 纯函数投影面；零全局 store。
- **RPC**：插件 client 经 typert-transport 单通路访问插件 host 服务（官方宿主形态无 preload 面——`window.dshForge` 缺席环境 fail-soft 解析）。`forge:*` 通道常量唯一源 = `@dsh-forge/lib-api/channels`；信封 RpcOk/RpcErr → RpcClientError（typed error）。`__DSH_TRANSPORT__` carrier ≠ 产品数据通道（carrier 归官方连接层）。
- **样式**：每模块同名 css；全部 `--dsw-*` 官方令牌；中区容器零产品样式。

## 10. 退役结构（历史注记，勿据此理解现码）

`main.conversation` 产品影子、WorkbenchPanel 装配核心、`zones/` 三区容器、右栏 dockkit 自持装配、视图态机、SessionPanel/SessionToolbar 复刻、`dswf-trajectory` 复刻登记——均退役（fix-25/fix-29，详见正本 §11）；自建 Electron 宿主、apps/web 壳、preload RPC 桥、品牌行产品影子、对话区统一背景层、AppWebEntry / applyIndexInjections 消费——随 apps/ 退役（host-and-packages-retirement）。
