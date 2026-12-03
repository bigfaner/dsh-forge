// e2e 锚常量面（fix-37 ②）——data-* 散字面量（55+ 处 ×12 文件）单源化：
// 官方锚（dsh-client-ui 上游 DOM 契约）与产品锚（apps/web data-dswf-* 台账）分区，
// 下次锚迁移改一处。值拼装厂（workbenchOfView 等）承载带值锚；CSS 类名锚
// （.dswf-kn-card/.dswf-fb-item/.dswf-heat-badge 等组件内样式钩）不在 data-* 台账内，
// 留守字面量。选择器值与既有 specs 逐字等价（机械替换，零语义变化）。
// 左栏影子锚已退役（spec e2e-sidebar-anchor-migration）：产品左栏分区锚整体删除，
// 左栏定位一律走下方「官方 WorkspaceBrowser 锚清单」。

// ─── 官方锚（上游 dsh-client-ui DOM 契约——升级窗口时对照面） ───

/** 官方会话转录滚动面（含流式正文） */
export const CONVERSATION_CONTENT = '[data-conversation-content]'
/** 官方会话滚动容器（ConversationContent scrollBody——fix-38 书海背景 CSS 锚宿主） */
export const CONVERSATION_SCROLL = '[data-conversation-scroll]'
/** 官方 composer 座（滚动容器内 sticky 座——fix-38 覆层 z 序对照面） */
export const COMPOSER_SEAT = '[data-composer-seat]'
/** 官方会话页签行（ConversationSessionHeader——会话作用域，blank 会话不渲染） */
export const TABS_ROW = '[data-conversation-tabs]'
/** 官方会话页签项（role=tab——对话/轨迹/知识召回三签 roster） */
export const TAB_ITEM = '[data-conversation-tabs] [role="tab"]'
/** 官方 composer 输入面（contenteditable） */
export const COMPOSER_INPUT = '[data-composer-input]'
/** 官方会话面板槽（main.conversation——fix-25 官方基座） */
export const MAIN_CONVERSATION = '[data-slot="main.conversation"]'
/** 官方会话头部链渲染点 */
export const CONVERSATION_HEADER = '[data-slot="conversation.header"]'
/** 官方轨迹视图滚动面（ui-trajectory——fix-29 直用） */
export const TRAJECTORY_SCROLL = '[data-trajectory-scroll]'
/** 官方轨迹表行（data-kind = system|user|context|compacted|message|tool|subtool） */
export const trajectoryRow = (kind: string): string =>
  `[data-trajectory-scroll] tr[data-kind="${kind}"]`
/** 官方右栏 frame 收起标记（收起/休眠在场、展开退场——fix-23） */
export const RIGHTBAR_COLLAPSED = '[data-rightbar-collapsed]'
/** 官方右栏列 */
export const RIGHTBAR_COL = '[data-rightbar-col]'
/** 官方右栏展开钮（corner ExpandButton——动作 = sidebarRight.toggleExpanded） */
export const SIDEBAR_RIGHT_EXPAND = '[data-sidebar-right-expand]'
/** 官方右栏 dockkit 页签条页签 */
export const DOCKKIT_STRIP_TAB = '[data-rightbar-col] [data-dockkit-strip] [role="tab"]'
/** 官方右栏 dockkit surface（横条形 dropZones 形态断言锚） */
export const DOCKKIT_SURFACE = '[data-rightbar-col] [data-dockkit-surface]'
/** 官方右栏 dockkit 内容挂载面 */
export const DOCKKIT_CONTENT = '[data-rightbar-col] [data-dockkit-content]'
/** 官方 strip chrome 收展钮 */
export const COLLAPSE_RIGHTBAR_BUTTON = '[data-rightbar-col] button[aria-label="收起右侧边栏"]'
/** 官方折叠控件（dsh-client-ui-sidebar toggle.collapse 词条——两态 aria） */
export const SIDEBAR_COLLAPSE_BUTTON =
  'button[aria-label="收起侧边栏"], button[title="收起侧边栏"]'
/** 官方折叠控件展开态（rail 期） */
export const SIDEBAR_EXPAND_BUTTON =
  'button[aria-label="打开侧边栏"], button[title="打开侧边栏"]'
/** 官方导航壳（#root nav——折叠/导航/快捷键白拿面） */
export const NAV_SHELL = '#root nav[aria-label]'
/** 知识库入口（官方 panellist 行 aria——fix-25 产品 nav 行迁官方 PanelRow） */
export const KNOWLEDGE_ENTRY = 'button[aria-label="知识库"]'
/** 官方 WorkspaceBrowser 槽锚（sidebar.workspaces single 槽渲染点——官方直渲左栏） */
export const SIDEBAR_WORKSPACES_SLOT = '[data-slot="sidebar.workspaces"]'

// ─── 官方 WorkspaceBrowser 锚清单（spec e2e-sidebar-anchor-migration G1-1）───
// 每项取证 = 官方源码核销（Z:\project\github\deepseek-harness HEAD 7d8503904ca6cd39506a21c41bd68523b67e0cc0）
// + dev 宿主实机 DOM 采样（探针 .forge/probes/sidebar-anchor-dom/，运行数据不入 git）。
// · 项目行：[data-row-key^="workspace:"][role="treeitem"]（Rows.tsx:215/216）——data-* 属性，
//   脆弱级低；注意 data-row-key="workspace:" 字面键 = 未分组桶行（tree.ts:20 UNGROUPED_KEY=''），
//   按前缀计数/择行处必须排除（WORKSPACE_UNGROUPED_BUCKET_ROW_KEY）。
// · 会话行：[data-row-key^="session:"]（Rows.tsx:580）——data-* 属性，脆弱级低；行键 id 与
//   官方 session list 的 s.id 同源（tree.ts:420），与 forge sessions list id 等价。
// · 行内新建会话钮：button[aria-label="在“{name}”中新建会话"]（Rows.tsx:257 + ui-workspace
//   locales.ts:113 actions.newSession.aria）——官方行无 data-* 动作锚，locale 文案耦合，脆弱级中。
// · 选中态：会话行 aria-selected="true"（Rows.tsx:587）——WAI-ARIA 标准态，脆弱级低；
//   工作区行无 aria-selected（展开态语义 aria-expanded，Rows.tsx:217）。
// · 分组视图：树容器 role="tree"（WorkspaceBrowser.tsx:663 AnimatedRows）→ 组合锚
//   [data-sidebar-list-area] [role="tree"]，脆弱级低；分组方式缺省 workspace（stores.ts:92）；
//   视图选项菜单触发钮 aria「视图选项」（ViewOptionsMenu anchor + locales.ts:27）——locale
//   文案耦合，脆弱级中。
// · wide-rail 边界：data-sidebar-list-area 恒挂载但树本体仅 wide 态渲染（WorkspaceBrowser.tsx
//   :1364-1365 `{wide && …}`；rail 态只有图标）；groupBy=flat 态无工作区行（:1383-1385）；
//   默认工作区行文本经 workspaceDisplayTitle 替换为「默认工作区」（WorkspaceBrowser.tsx:950-957）——
//   行文本 ≠ ProjectSummary.name 形态，helper 注释与单测记此。
/** 官方 workspace 段头（WorkspaceBrowser 恒挂载——B1 直渲区锚） */
export const SIDEBAR_WORKSPACE_HEADER = '[data-sidebar-workspace-header]'
/** 官方列表 seat（恒挂载；宽态兼滚动容器 = bindScrollerRef 同节点——B1 直渲区锚） */
export const SIDEBAR_LIST_AREA = '[data-sidebar-list-area]'
/** 官方 workspace 树行（role=treeitem——宽态树内容，rail 态整域卸载） */
export const WORKSPACE_TREE_ITEM = '[data-row-key^="workspace:"][role="treeitem"]'
/** 官方会话树行（workspace 组内嵌套会话行） */
export const SESSION_TREE_ROW = '[data-row-key^="session:"]'
/** 官方会话树行选中态（aria-selected=true——官方选中语义；工作区行无此态） */
export const SESSION_TREE_ROW_SELECTED = '[data-row-key^="session:"][role="treeitem"][aria-selected="true"]'
/** 官方 workspace 树域组合锚（role=tree 容器——wide 态树本体；rail 态整域缺席） */
export const WORKSPACE_TREE = '[data-sidebar-list-area] [role="tree"]'
/** 官方未分组桶行行键字面（data-row-key="workspace:"——key ''；前缀选择器会误命中，计数/择行排除） */
export const WORKSPACE_UNGROUPED_BUCKET_ROW_KEY = 'workspace:'
/** 官方视图选项菜单触发钮（ViewOptionsMenu——视图态复位锚；locale 文案耦合，脆弱级中） */
export const SIDEBAR_VIEW_OPTIONS_BUTTON = 'button[aria-label="视图选项"]'
/** 官方列表空态行（零会话全集时渲染——empty.none 语境） */
export const SIDEBAR_EMPTY_ROW = '[data-row-key="empty"]'
/** 官方右栏 guide 入口卡（值 = tab kind——'files' = 官方工作区文件入口卡） */
export const guideEntryOf = (kind: string): string => `[data-sidebar-right-guide-entry="${kind}"]`
/** 官方文件树 tab body 根（值锚 data-files-root = 会话工作区根绝对路径） */
export const FILES_BODY = '[data-files-root]'
/** 官方文件树文件行（li；行钮 = 后代 button——点名经 hasText 文件名过滤，路径值含宿主分隔符不入选） */
export const FILES_FILE_ROW = 'li[data-files-entry="file"]'
/** 官方文档预览容器（值 = 选中渲染器 id；地址断言面 data-textpreview-url 同宿主） */
export const documentPreviewOf = (rendererId: string): string => `[data-document-preview="${rendererId}"]`
/** 官方文档预览容器（任意渲染器——文档 tab 开出收敛门） */
export const DOC_PREVIEW_ANY = '[data-document-preview]'
/** 官方渲染器下拉触发钮（aria=打开方式；候选 >1 才渲染——官方 TextPreview chrome） */
export const DOC_VIEWER_MENU = '[data-document-viewer-menu]'
/** 官方渲染器菜单行（官方 Menu portal 于 document.body） */
export const DOC_VIEWER_MENU_ITEM = '[role="menu"] button[role="menuitem"]'
/** 官方换行切换钮（选中渲染器声明 wrap=true 才渲染；aria-pressed = 偏好态） */
export const DOC_WRAP_TOOL = '[data-textpreview-tool="wrap"]'
/** 官方内建 Markdown 正文锚（内建渲染器选中期） */
export const DOC_BUILTIN_MARKDOWN = '[data-document-markdown]'
/** 官方内建 Markdown 渲染器 id（MARKDOWN_BODY_ID 镜像——下拉切换断言值） */
export const DOC_BUILTIN_MARKDOWN_ID = '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/markdown'

// ─── 产品锚（apps/web data-dswf-* 台账） ───

/** 工作台根锚（相位/视图值随行） */
export const WORKBENCH = '[data-dswf-workbench]'
/** 工作台 + 视图值（session|knowledge） */
export const workbenchOfView = (view: string): string =>
  `[data-dswf-workbench][data-dswf-view="${view}"]`
/** 工作台相位值读取厂（getAttribute 断言面用 toHaveAttribute('data-dswf-phase', …)） */
export const WORKBENCH_PHASE_ATTR = 'data-dswf-phase'
/**
 * 左栏影子退役跳过开关（spec: sidebar-official-workspace-browser）。
 * 依赖产品左栏影子锚的 spec 在影子退役后必红：退役提交把本常量翻 true 整批跳过；
 * 入口迁移由 spec e2e-sidebar-anchor-migration 完成，迁移后逐文件撤 skip 并删除本开关。
 * 现值 true = 影子已退役（官方 WorkspaceBrowser 直渲），相关 spec 整批 skip。
 */
export const SIDEBAR_SHADOW_RETIRED = true
export const SIDEBAR_SHADOW_SKIP_NOTE =
  '左栏影子已退役（官方 WorkspaceBrowser 直渲），本 spec 依赖的产品侧栏锚已消失；' +
  '入口迁移见 spec e2e-sidebar-anchor-migration，迁移完成后撤本 skip'
/** hero「＋添加项目」CTA */
export const CTA_ADD_PROJECT = '[data-dswf-cta="add-project"]'
/** 侧栏「＋」添加入口（项目态走查入口） */
export const NAV_ADD_PROJECT = '[data-dswf-nav="add-project"]'
/** hero 相位面板 */
export const HERO = '[data-dswf-hero]'
/** hero 工作区 chip 可访问名锚（role=button 的 aria-name，非 CSS 值锚——判读走
 *  getByRole name；「默认工作区|选择工作区」二态 + 项目绑定后 aria-label 可带后缀，
 *  故为包含匹配正则。单源：fixtures 复位判读与 rpc selectWorkspaceViaChip 同锚）。 */
export const HERO_WORKSPACE_CHIP_NAME = /默认工作区|选择工作区/
/** 知识浏览视图壳（含锚属性 data-dswf-kn-anchor 值断言） */
export const KNOWLEDGE_VIEW = '[data-dswf-knowledge-view]'

// ── 知识浏览（UF-6） ──
export const KN_TOOLBAR = '[data-dswf-kn-toolbar]'
export const KN_CARDS = '[data-dswf-kn-cards]'
export const KN_SKELETON = '[data-dswf-kn-skeleton]'
export const KN_DRAWER = '[data-dswf-kn-drawer]'
export const KN_SUMMARY = '[data-dswf-kn-summary]'
export const KN_META_ROW = '[data-dswf-kn-meta-row]'
export const KN_BODY = '[data-dswf-kn-body]'
export const KN_TREE = '[data-dswf-kn-tree]'
export const KN_BROWSE = '[data-dswf-kn-browse]'
/** 域树节点（值 = 域路径） */
export const domainNodeOf = (domain: string): string => `[data-dswf-domain="${domain}"]`
/** 知识卡片（值锚 data-dswf-entry；卡片本体类 .dswf-kn-card） */
export const ENTRY_CARD = '[data-dswf-entry]'
/** 无结果面清除过滤入口 */
export const CLEAR_FILTERS = '[data-dswf-clear-filters]'

// ── 会话召回（UF-4） ──
/** 召回面板壳（conversation.view 'dswf-recall' 占用者） */
export const RECALL_PANE = '[data-dswf-pane="recall"]'
/** 召回 tab 统计面（data-calls/data-covered 值锚随行） */
export const RECALL_STATS = '[data-dswf-recall-stats]'
/** 召回分组行 */
export const RECALL_ROW = '[data-dswf-recall-row]'
/** 召回 tab 本体（统计 + 分组行容器） */
export const RECALL_TAB = '[data-dswf-recall-tab]'
/** 召回空态面（idle/零事件——「本会话暂无召回」） */
export const RECALL_FACE_EMPTY = '[data-dswf-recall-face="empty"]'
/** 召回行动词明细（值 = verb 投影） */
export const RECALL_VERB = '[data-dswf-recall-verb]'
/** 侧栏空态 */
export const EMPTY_STATE = '[data-dswf-empty]'

// ── 添加项目两段模态（UF-1） ──
/** 模态相位面（值 = browser|repick|form|executing|success|failure） */
export const addProjectPhase = (phase: string): string =>
  `.dswf-ap[data-dswf-ap="${phase}"]`
/** 模态本体（任意相位） */
export const AP_ANY = '.dswf-ap'
/** 注册表单字段（值 = ws|name|forge|kn|tasks） */
export const rfField = (field: string): string => `[data-dswf-rf-${field}]`
/** 注册表单字段级校验提示（值 = 字段名） */
export const rfIssue = (field: string): string => `[data-dswf-rf-issue="${field}"]`
/** 注册表单浏览改选面（值 = browsing + target） */
export const rfBrowsing = (target: string): string =>
  `[data-dswf-rf="browsing"][data-dswf-rf-target="${target}"]`
/** 文件浏览器列举失败态 */
export const FB_ERROR = '[data-dswf-fb-error]'

// ── M2 forge 管线（UF-1 概览 / UF-2 文档 / UF-3 挂接 pill / UF-4 派生行——5.2 台账） ──

/** 概览 dock tab 面板（project 版 body 根——task-loop 单装版已前缀隔离 dswl-ov-*，见 OV_TASK_PANEL） */
export const OV_PANEL = '[data-dswf-ov-panel]'
/** task-loop 单装版概览面板（dswl-ov- 前缀隔离——2026-11-24 方案 A，禁与 project 的 dswf-ov-* 撞名） */
export const OV_TASK_PANEL = '[data-dswl-ov-panel]'
/** 概览子 tab（1.13 接管退役面——proposals|features|tasks 三签随接管版整面摘除，恒零命中；
 *  留守仅作负向断言锚） */
export const ovSubtabOf = (subtab: string): string => `[data-dswf-ov-subtab="${subtab}"]`
/** 接管版概览任务行（task-loop 单装版专属锚 dswl-ov-row——值 = taskStatus 八态；行文本 = slug/localId + title + 状态） */
export const ovRowOf = (status: string): string => `[data-dswl-ov-row="${status}"]`
/** 概览文档行（值 = rel_path——提案/feature 子 tab 共用行语言） */
export const ovDocRowOf = (docRel: string): string => `[data-dswf-ov-doc="${docRel}"]`
/** 概览父行（提案/feature 展开钮——值 = 行键） */
export const OV_PARENT_ANY = '[data-dswf-ov-parent]'
/** 任务子 tab 三视图切换（值 = list|swim|dag） */
export const ttViewOf = (view: string): string => `[data-dswf-tt-view="${view}"]`
/** 任务列表行（值 = taskId） */
export const ttItemOf = (taskId: string): string => `[data-dswf-tt-item="${taskId}"]`
/** 泳道列（值 = 七态之一） */
export const ttColOf = (status: string): string => `[data-dswf-tt-col="${status}"]`
/** 泳道卡片（值 = taskId） */
export const ttCardOf = (taskId: string): string => `[data-dswf-tt-card="${taskId}"]`
/** feature 绑定 pill（值 = featureSlug——任务子 tab taskbar）
 *  4.6 v22 退役：容器 pill 双轨化 → ttContpillOf（kind:slug 复合键）。 */
export const ttFeatpillOf = (slug: string): string => `[data-dswf-tt-featpill="${slug}"]`
/** 容器 pill（4.6 v22——值 = `<kind>:<slug>` 复合键：feature 远征点 ∪ 突击提案琥珀点） */
export const ttContpillOf = (kind: 'feature' | 'proposal', slug: string): string =>
  `[data-dswf-tt-contpill="${kind}:${slug}"]`
/** 容器菜单行（4.6 v22——data-dswf-tt-mcont 值同容器复合键） */
export const ttContmenuOf = (kind: 'feature' | 'proposal', slug: string): string =>
  `[data-dswf-tt-mcont="${kind}:${slug}"]`
/** 任务详情弹窗（m3.1 D21/D23：可拖动弹窗——ShellHost 常驻树挂载，独立于 dock 概览 tab；role=dialog） */
export const TD_DRAWER = '[data-dswf-td-drawer]'
/** 文档 tab 面板（任意） */
export const DOC_PANEL_ANY = '[data-dswf-doc-panel]'
/** 文档 tab 面板（值锚 data-dswf-doc-key = `<projectId>#<docRel>`——去重键同源） */
export const docPanelOf = (projectId: string, docRel: string): string =>
  `[data-dswf-doc-key="${projectId}#${docRel}"]`
/** 悬空文档占位面（SC-branch 容错锚） */
export const DOC_DANGLING = '[data-dswf-doc-dangling]'
/** 单行头路径标签（1.6 收敛——官方 PathLabel 自带 data-path-label 锚：目录段弱化/左缘渐隐裁剪/悬浮全值官方自带） */
export const DOC_PATH_LABEL = '[data-path-label]'
/** 官方代码块卡（PR 稳定全局类 .md-code-block——增强器扫描判据；渲染链退役后非法源兜底形态锚） */
export const DOC_CODE_BLOCK = '.md-code-block'
/** DOM 增强图容器（增强器旁插 figure——源 hash 值锚，md-mermaid-plugin blitz） */
export const MD_MERMAID_FIGURE = '[data-dswf-md-mermaid]'
/** DOM 增强已渲染原块标记（值 = 已渲染源 hash——增强后原块隐藏态断言面） */
export const MD_MERMAID_ENHANCED_BLOCK = '[data-dswf-md-mermaid-enhanced]'
/** 会话头挂接槽（官方动作带——m3.1 D5：产品 pill 卸载断言面；零产品占用者） */
export const SESSION_HEADER_ACTIONS = '[data-slot="conversation.session.header.actions"]'
/** 派发任务悬浮面板（m3.1 D6——ShellHost 常驻树挂载，对话列内浮层；role=complementary） */
export const DP_PANEL = '[data-dswf-dp]'
/** 悬浮面板行（值 = taskId；行集仅 link 源） */
export const dpRowOf = (taskId: string): string => `[data-dswf-dp-row="${taskId}"]`
/** 悬浮面板行（任意） */
export const DP_ROW_ANY = '[data-dswf-dp-row]'
/** 悬浮面板折叠钮（▁ → ⟡N 角标） */
export const DP_COLLAPSE = '[data-dswf-dp-collapse]'
/** 悬浮面板 ⟡N 折叠角标（点击展开） */
export const DP_BADGE = '[data-dswf-dp-badge]'
/** 悬浮面板行尾 ⟞（打开 worker 执行子会话；值 = taskId） */
export const dpSessionOf = (taskId: string): string => `[data-dswf-dp-session="${taskId}"]`
/** 悬浮面板行尾 ⟞（任意） */
export const DP_SESSION_ANY = '[data-dswf-dp-session]'
/** 悬浮面板头（拖移手柄——拖后停自动锚定） */
export const DP_HEAD = '[data-dswf-dp-head]'
/** 悬浮面板拖移标记（在场 = 已停自动锚定） */
export const DP_DRAGGED = '[data-dswf-dp][data-dswf-dp-dragged]'
/** 注册表单派生行（值 = loading|ready|suspected-move|error——4.3 四态） */
export const dsrOf = (state: string): string => `[data-dswf-dsr="${state}"]`
/** 派生行 ready 路径逐字呈现面（SC2 单源断言读取位） */
export const DSR_DIR = '[data-dswf-dsr-dir]'
/** 派生行错误条（疑似移动手工指引/通用兜底共载体） */
export const DSR_ERROR = '[data-dswf-dsr-error]'
