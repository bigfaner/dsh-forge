# smoke-ui 断言迁移台账（2.14 起步）

> 断言资产源：`docs/proposals/dsh-forge-redesign/prototype/smoke-ui.cjs`（重构原型 UI 冒烟）。
> 迁移载体：Playwright `_electron` e2e（`e2e/specs/smoke-skeleton.spec.ts`，G2 门 = `pnpm test:e2e`）。
> 权威行：tech-design Testing Strategy（apps/web e2e 行：smoke-ui 196 骨架组迁移 · 骨架组 100%）；
> PRD Goals（断言资产迁移：骨架组 100% 迁为 e2e 底稿，骨架组清单设计期清点）。

## 0. 口径与纪律

- **断言零删改**（任务 Hard Rule）：原断言文本/意图不变，仅载体与选择器适配；确需适配处在下表显式记录理由。e2e 用例以 `expect(…, '原断言（smoke 行号）')` 描述逐条可溯。
- **清点对账**：smoke-ui.cjs 实体 `T(` 断言调用 197 处 = **196 条 UI 断言 + 1 条运行时元断言**（L824「无页面 JS 错误」——harness 级，非 UI 面）。本台账以**行号**为主键（序号随段落编辑漂移，行号稳定）。
- **M0 语义内迁移**（任务 AC2）：知识视图 = 空态占位断言；同理，原型原型专属载体（`window.FORGE.db` 直查 / sessionStorage / toast / 原型本地目录）按 M0 产品语义适配，适配理由逐行记录。
- **条件留痕纪律**（沿 2.12 hero 组先例）：断言语义不弱化；M0 期实机数据面前置缺口（host `forge:projects/*` 通道未装配）以条件执行 + skip 留痕承载，转正条件见 §5。

## 1. 清点总览

| 类别 | 行数 | 处置 |
|---|---|---|
| 骨架组（M0，本任务迁移） | 37 | `smoke-skeleton.spec.ts` 三组用例承载（§2）；其中 3 行条件留痕（§5） |
| hero 底稿（原型行缺席） | — | 原型无零项目走查行；底稿 = UF-2 AC（§2 组三），条件留痕同上 |
| 运行时元断言 | 1 | L824 → 各用例 pageerror 面常驻（载体适配见 §2 末行） |
| 非骨架组（归类记账） | 159 | §3 按里程碑归属记账，待各组落地里程碑迁入 |

## 2. 骨架组逐条映射表（37 行 + hero 底稿 + 元断言）

### 组一：三区（smoke「三区布局(SC1)」段）

| 原断言（行号） | 原文 | e2e 载体（组一） | 适配记录 |
|---|---|---|---|
| L41 | 左栏渲染(纯菜单与导航) | `#root nav[aria-label]` 可见 + `[data-slot="sidebar.workspaces"]` 可见（官方 WorkspaceBrowser 直渲槽锚） | 载体适配：M0 左栏 = 官方 sidebar 壳（路线 A）+ 产品工作区面板，非原型自绘纯菜单 |
| L42 | 左栏 = 品牌/新会话/知识库入口/项目树/设置 | `button[aria-label="知识库"]` 可见 + `[data-sidebar-workspace-header]` 可见（官方 WorkspaceBrowser 段头锚） | 载体适配：品牌/新会话/设置 = 官方壳承继域；知识库入口 = 官方 panellist 行（fix-25：产品 nav 行迁官方 PanelRow）；项目树 = 产品面板 |
| L44 | 默认中区 = 会话视图(conv 可见 / knview 隐藏) | `[data-dswf-workbench][data-dswf-view="session"]` + `[data-dswf-knowledge-view]` 隐藏；相位门 ∈ {hero, session} | M0 语义：hero = 首用替换呈现（UF-2），session = 会话视图；知识视图恒隐藏语义不变；中区 = 官方 ConversationRoot（fix-25 影子退役），视图镜像锚 = 壳宿主。fix-7 定性收口：view 镜像 = 官方面板态投影（centerViewOf——hero 相位产品面板替换呈现 → 镜像恒 `hero`），无条件 session 断言命中的只是 boot 驱动落位前的首帧瞬态 → 按稳定相位断镜像终态（session 相位断言原样；hero 相位断 hero 镜像在场——瞬态命中改终态命中，断言强度只增） |
| L45 | tabs = 对话/轨迹/知识召回 | `[data-conversation-tabs] [role="tab"]` 计 3 + 三 label 可见（真实会话载体归 session-workbench Step3/krf；无会话面 = 官方语义无页签行） | fix-25：官方 roster 形态——对话 = 官方 chat 直用，轨迹/知识召回 = 产品登记项（官方头部链点亮已白拿）；页签行会话作用域——无会话/空白会话不渲染（官方语义） |
| L46 | 右栏默认收起(轨道归零) | `[data-rightbar-collapsed]` 在场 | fix-23 锚迁移：右栏 = 官方 AppFrame 第三列（ui-sidebar-right）——frame 收起标记承载「轨道归零」语义（自研 data-dswf-dock 退役） |

### 组一：视图互换（smoke SC5 段骨架行）

| 原断言（行号） | 原文 | e2e 载体（组一） | 适配记录 |
|---|---|---|---|
| L50 | 点「知识库」→ 中区切换为知识视图 | 点 `button[aria-label="知识库"]`（官方 panellist 行）→ `[data-dswf-knowledge-view]` 可见 + `[data-dswf-workbench][data-dswf-view="knowledge"]` | 载体适配（3.8）：M0 占位锚 `data-dswf-knowledge-m0` → M1 浏览面装配壳锚 `data-dswf-knowledge-view`（UF-6 主体 + 抽屉挂载，无项目锚 = 壳内引导空态）——「知识视图在场」断言语义不变 |
| L51 | 打开不占用右栏(dock 仍收起) | 知识模式下 `[data-rightbar-collapsed]` 在场 + 切回后恢复收起 | 载体适配：M0 将原型 `is-collapsed` 单类位细分为两相位；fix-23 锚迁移：知识模式隐藏 = 产品经官方 sidebarRight 窄面联动收起官方右栏（rightbarViewPlan）——「右栏不被占用」语义（不可见）不变 |
| L52 | 右上角两个图标按钮已移除(知识模式无右栏入口) | `#root` 内可见「展开/打开右侧」入口计数 = 0（负向；扫描域随中区官方化扩域） | 载体适配：原型钉两个具体图标钮；M0 钉可达面全集；fix-23：官方 corner ExpandButton 在隐藏的会话区头部内（可见性过滤命中负向断言）——「知识模式无右栏入口」语义不变 |
| L59 | 会话视图可展开右栏 | session 相位点官方 corner ExpandButton `[data-sidebar-right-expand]` → `[data-rightbar-collapsed]` 退场 + 官方 guide 页签可见；hero/无会话相位 = 官方原生休眠（frame 收起标记，负向断言） | 载体适配：原型 `#rb-corner-expand` → fix-25：官方头部链点亮后官方 corner ExpandButton 直用（产品自管面板钮 `.dswf-workbench-docktoggle` 随 main.conversation 影子退役）；展开官方右栏活体（guide 种子页「开始」） |
| L62 | 整体切换:进入知识模式 → 已开右栏也隐藏(内容让位) | `[data-rightbar-collapsed]` 在场（官方窄面联动收起） | 载体适配（fix-23）：官方右栏收起 = 官方 per-session store 自持（页签/内容保留归官方 store——恢复展开即回原页签态），「内容让位」语义不变；展开期内容挂载断言归 session-workbench Step 5（官方右栏列锚） |
| L66 | 切回会话视图 → 右栏恢复展开(状态保留) | 桥派发 `show-session` → `data-dswf-view="session"` + dock expanded | 载体适配：原型点会话行；M0 无产品会话行期 = 工作台桥同径转移（转移表面同源 view-state 状态机） |
| L474 | 点会话行 → 中区切回会话视图 | 同 L66 载体（`show-session` 同径转移） | 载体适配：产品会话行实机驱动随项目/会话链路（host 通道装配后）转正；机制面（`sessionAnchorEvent` 官方锚跟随）单测 pin（2.12） |

### 组一：页签跟随（M0 最简集）

| 原断言（行号） | 原文 | e2e 载体（组一） | 适配记录 |
|---|---|---|---|
| L689 | 收起(轨道归零,同图标) | 官方 strip chrome 收展钮（aria「收起右侧边栏」）→ `[data-rightbar-collapsed]` 在场 + 官方右栏列 computed width 0px | fix-23 锚迁移：收展控件 = 官方 data-sidebar-right-toggle（官方置位）；按项目页签集切换（L719–L726）转官方 sidebarRightTabs 注册缝归后续里程碑（§3） |
| —（原型行缺席） | 官方右栏基座回归（fix-10 建立 / fix-23 转官方右栏活体） | 官方 surface 在场（`[data-rightbar-col] [data-dockkit-surface]` drop-zones=horizontal）+ 官方 strip chrome 收展钮在场；guide 种子页不可关闭/添加钮 = 官方注册表口径（产品政策面退役） | fix-23 重写：右栏 = 官方 ui-sidebar-right（官方 sidebar-right 内部即 dockkit 同基座真身——fix-10 直用装配让位）；控件政策（canAddTab/canCloseTab/labels）归官方自持，断言面 = 官方件在场 + 官方 DOM 契约（data-dockkit-*/data-sidebar-right-* 稳定锚） |

### 组二：向导两段走查（smoke「添加项目」段 ①–④ + ⑤ 条件）

| 原断言（行号） | 原文 | e2e 载体（组二） | 适配记录 |
|---|---|---|---|
| L753 | ① 先弹文件浏览器(选择工作区目录) | 左栏「＋」→ `.dswf-ap[data-dswf-ap="browser"]` + listbox | 载体适配：M0 = 单模态「添加项目」内嵌浏览器面（原型 = 独立对话框标题「选择工作区目录」）；入口 = 项目树「＋」（原型 `data-act=add-project` 同位语义），hero CTA 路径归组三 |
| L754 | ① 未选中时「选择此文件夹」禁用 | `.dswf-fb-confirm` disabled | 按钮文案 M0 段一 =「下一步」（段一口径），禁用语义不变 |
| L760 | ① 单击选中 → 按钮解禁 | 点 `dsh-demo` 行 → enabled | 夹具目录替原型本地目录（dsh-demo 名称保持） |
| L769 | ② 工作区目录自动回填表单 | `[data-dswf-rf-ws]` 值 + readonly | 无适配 |
| L770 | ② 项目名自动取文件夹名 | `[data-dswf-rf-name]` = `dsh-demo` | 无适配 |
| L771 | ② 任务清单与记录自动派生且只读(分隔符扁平化为 -) | `[data-dswf-dsr="ready"]` 派生行 ready + `[data-dswf-dsr-dir]` 全路径逐字 = core `deriveTaskStoreDir` 单源同值 | 载体适配：M0 前缀 = 展示口径 `~/.dsh-forge`（真实 home 注入归配置面）；扁平化算法同口径（`Z:\a\b` → `Z-a-b`）整串断言。fix-7 就地迁移：4.3 派生行 RPC 化（整行替换——unit pin「非 input value」，旧 `data-dswf-rf-tasks` input 形态废除）→ 呈现面 = `{tasksHome}/{flatten}@{hash8}` 全路径逐字（SC2 锚），core 单源同值断言——只读语义升级 = 零输入位，断言强度只增 |
| L773 | ② 任务清单与记录位于表单最下方(目录字段之后) | 末 `.dswf-rf-row`（kn 行）与 `.dswf-dsr` 派生行序断言（`compareDocumentPosition`） | fix-7 载体适配：派生行 = 4.3 `DerivedTaskStoreRow`（非 rf-row 输入位）——序语义不变 |
| L777 | ② forge 目录(文档位置)按工作区构建预填 | `[data-dswf-rf-forge]` = `<ws>\.forge` | 无适配 |
| L778 | ② 知识库目录按工作区构建预填且可改 | `[data-dswf-rf-kn]` = `<ws>\.knowledge` + 非 readonly | 无适配 |
| L779 | ② forge 目录字段位于知识库目录之上 | `compareDocumentPosition` 序断言 | 无适配 |
| L783 | ② 目录字段均带「浏览…」(文件浏览器改选) | `浏览…` 按钮 × 2 | 无适配 |
| L784 | ② 文档位置 = forge 目录输入(仓内/仓外 radio 已并入) | radio 计 0 + 仓内 chip 可见 | 无适配 |
| L785 | ② 默认召回域字段已移除(默认加载改走 AGENTS.md · 提案记账) | 表单 input 全集 = 4（ws/name/forge/kn） | 载体适配：以字段全集盘点承载「无此字段」（M0 从未有该字段，负向盘点同语义）。fix-7 计数随 4.3 派生行零输入位化 5→4 |
| L786 | ② 底部按钮 =「确认」 | `.dswf-rf-confirm` 文本 = 确认 | 无适配 |
| L791 | ③ 浏览 = 叠加文件浏览器(表单保持,共两层) | `[data-dswf-rf="browsing"][target=knowledgeDir]` + 标题「选择知识库目录」 | 载体适配：M0 = 模态内同位浏览面板（「返回表单」保留已填——表单状态保持语义不变）；原型 = 叠层两对话框 |
| L798 | ③ 浏览确认 → 回填知识库目录(叠层关闭,表单仍在) | 确认选 `.knowledge` → 回 form 相位 + kn 值更新 | 同上载体适配 |
| L803 | ④ 重新选择 → 回到文件浏览器 | 表单「重新选择」→ 同位浏览面板 `[data-dswf-rf="browsing"][target=workspace]`（标题「选择工作区目录」与原型对话框同文） | 载体适配：M0 = 表单内同位浏览面板（表单状态保持）；流程级「返回上一步」repick 相位同径 relink——换选联动语义不变 |
| L807 | ④ 换选工作区:回填 + 未手改字段重构(forge/项目名) | 换选 `legacy-app` → ws/forge/name 重构 | 无适配 |
| L810 | ④ 任务清单随工作区重新派生(扁平化) | 派生行 ready 收敛 + `[data-dswf-dsr-dir]` = core 单源新目录同值 | fix-7 载体适配：同 L771（4.3 RPC 化呈现面——core 单源同值断言） |
| L811 | ④ 浏览选定的知识库目录保留(不随工作区重构) | kn 保持 `dsh-demo\.knowledge` | 无适配 |

### 组三（条件留痕）：⑤ 入库 + 已注册标记 + hero

| 原断言（行号） | 原文 | e2e 载体（组三） | 适配记录 |
|---|---|---|---|
| L814 | ⑤ 确认入库:forge / 知识目录按表单落位 | 确认 → executing → 成功反馈关闭 → 左栏项目树出现 `legacy-app` 行 | 载体适配：原型 `window.FORGE.db.projects` 直查 → M0 = RPC 注册链结果 + 左栏项目行（落位证据面）；前置 = host 通道（§5） |
| L820 | ⑤ toast:先 dsh create(幂等)后自家外键 + 任务清单落位 | `.dswf-ap[data-dswf-ap="success"]` 反馈面板 + 自动关闭 | 载体适配：原型 toast 文案 → M0 成功反馈面板（注册成功/挂接语义 + 自动关闭）；dsh create 幂等序 = core 四步链单测面（2.2）；前置 = host 通道（§5） |
| L766 | ① 已注册目录带标记(forge-plugin) | 注册后重开向导 → `legacy-app` 行 `data-registered` + 「已注册」chip | 载体适配：标记源 = `forge:projects/list` ws_path 全集（ownership 预检可视化语义不变）；组件级已绿（2.8 DirectoryBrowser 单测）；实机前置 = host 通道（§5） |
| —（原型行缺席） | hero 组 | UF-2 AC：首次启动(无项目) → 中区 hero；CTA → 打开 UF-3；注册成功即消退不残留 | 原型数据恒有项目、无零项目走查行（原型「hero」= 会话草稿相位，L377/L378 归 M7 联动组）；M0 hero 底稿以 UF-2 AC（prd-ui-functions Validation）为断言源——2.12 起步组吸收 |

### 运行时元断言

| 原断言（行号） | 原文 | e2e 载体 | 适配记录 |
|---|---|---|---|
| L824 | 无页面 JS 错误 | 各用例 `pageerror` 收集 = 空 | 载体适配：原型口径含 console error；M0 live console 含官方 `remote.mux` ws 重连失败噪音（官方层行为，2.14 探针实证 ×4）——断言面 = 未捕获异常 pageerror，console 全口径随 host ws 面治理后回归 |

### L3 布局对照断言起步池（样式纪律第 6 条；首批评左栏行/三区结构）

| 样本 | 断言 | 对照基准 |
|---|---|---|
| 三区结构 | 产品三区容器退役（fix-25：中区 = 官方 AppFrame/ConversationRoot）；官方右栏列 `[data-rightbar-col]` 收起 0px 样本保持 | 原型三区结构基准；fix-25：结构位断言让位官方面（rail/main 产品容器退役）；左栏行刻度对照改产品会话行 |
| 轨道归零 | 收起态官方右栏列 computed width=0px | 原型「轨道归零」同型（L46/L689 computed 载体）；fix-23：官方列收起 = 0 宽轨道（visibility 样本退役——官方「轨道非盒」形态，无可见性标记面） |
| 左栏行（官方比对） | 产品知识库入口行圆角 = 官方 nav 行圆角（实解析值比对，同 `--dsw-radius-md`） | **官方组件 computed style 抽样比对**（live 官方面） |
| 左栏行（刻度 pin） | 行高 34px（官方 ui-workspace projectRow 刻度）+ 字号 14px（官方刻度） | 官方行语言刻度（sidebar.css 形态纪律同源） |

扩池路径：知识卡片/详情抽屉样本随 M1 浏览面（3.6/3.7）入池。

## 3. 非骨架组归类记账（159 行）

> 按里程碑归属记账（PRD Out of Scope 口径）；各组落地时按本台账同形映射表迁入。

| 原型段落（行号区间） | 组名 | 归属 | 备注 |
|---|---|---|---|
| L43 | 知识库入口待审核徽标 | M4（审核工作台） | 入口徽标 = 审核队列计数面 |
| L52 区段内 L71 | 左栏知识库入口呈激活态 | M1（浏览面接线） | 激活态需视图态订阅面（M0 以中区 `data-dswf-view` 承载互换语义）；L475（取消激活）同记 |
| L72–L139 | 浏览面（范围选择器/搜索/域树/卡片/下钻/阈值） | M1（3.3/3.6） | 含 L99–L104 阈值行（置信度阈值过滤）→ M5 语义、随浏览面载体 M1 起步 M5 补全 |
| L145–L158 | 知识详情抽屉（打开/不占 dock/上下文保持/frontmatter/正文/Esc） | M1（3.7） | L153 四信号气泡 → M5（置信度四信号） |
| L160–L339 | 统计分析（时间过滤/下钻/自由分析/图表） | M7 | 整组 |
| L342–L356 | 详情摘要/两列布局/label 排版 | M1（3.7） | |
| L359–L363 | 元数据编辑对话框 + 保存回写 | M6 | |
| L366–L380 | @ 引用跳会话（当前/新会话 + 输入卡预填） | M7（知识 ↔ 会话联动） | 含 L377/L378「hero 草稿相位」（原型 hero = 会话草稿相位，非 UF-2 首用空态——见 §2 hero 组注记） |
| L383–L468 | 召回日志页签（轨迹行/动词过滤/详情/成因示例/迁移） | M7 | |
| L478–L490 | 会话知识召回 tab 内容（激活/统计头/列表/反馈/详情跳转） | M1（3.8 接线）/M7（反馈按钮完整形态） | 3.8 已接线（统计头/分组行/跳转/失效标注——组件面 + 结构/空态 e2e 组一承载，`knowledge-integration.spec.ts`）；数据行与反馈按钮 = 事件数据面（§5 dogfood 4.2）/ M7 |
| L497–L536 | 会话演示（输入卡/工具行命中卡/发送召回/热度联动/即时入日志） | M7 + dogfood（4.2） | 发送链路 = dogfood 冒烟面（tech-design 会话链路行） |
| L548–L554 | 审核工作台（队列/合并） | M4 | |
| L560–L570 | 抽取（入口 chip/对话框/落库） | M4 | |
| L573–L592 | 晋升与移动（全局库/换域/重定向） | M6 | |
| L598–L605 | 开始页入口卡（知识库卡 → 中区/右栏让位/恢复） | M2（概览 + 域页签装配） | 互换语义已由骨架组 L50–L66 承载；入口卡面 = 开始页域内容 |
| L610–L616 | 项目概览（概要 + 对账卡/失配/找回） | M2（概览/对账卡完整 UI） | 对账服务面已就位（2.3 reconcileAtStartup） |
| L619–L672 | 任务三视图（列表/DAG/泳道/feature 绑定）+ 文档 tab | M2（任务域整体） | 1.6 锚适配记录（2026-10-11，proposal md-preview-mermaid）：文档 tab 单行头收敛（对齐官方预览头——标题行/只读 chip/摘要卡退役 + 官方 PathLabel/图标件）——路径锚 `.dswf-doc-path` 退役 → 官方 PathLabel 自带 `[data-path-label]`（anchors 单源常量 `DOC_PATH_LABEL`），三 spec 载体适配（document-browsing ×2 / sc4-docs-mermaid ×1 / sc-branch-suspected-move ×1）断言语义零弱化（canonical 全路径 textContent 逐字断言原样；mermaid 主链四断言零触碰） |
| L676 | chips ≥ 2（概览/文档） | 后续里程碑（官方 sidebarRightTabs 注册缝） | fix-23：右栏页签 = 官方注册表口径（guide 种子页「开始」在场已断言）；「≥2」随产品自有页签经官方注册缝落位回归 |
| L679 | 关闭激活 tab | M2 | M0 页签集 = 全局常驻，无关闭面 |
| L682 | ＋ 重开开始页 | M2 | M0 页签常驻无需重开 |
| L685 | 全屏覆盖中区 | M2 | M0 = 轨道收展最简集 |
| L696–L716 | dock 知识文档页签（在 dock 打开/kndoc 面） | M1（浏览 + dock 登记） | |
| L719–L726 | 切项目 → 页签集切换/恢复/＋常驻 | 后续里程碑（官方 sidebarRightTabs 注册缝实机驱动） | fix-23：右栏 per-session 页签集 = 官方注册表/官方 store 口径（自研登记表 visibleDockTabs/resolveActiveDockTab 随自研轨道退役）；项目级差异驱动需产品自有页签经官方注册缝落位 |
| L733–L739 | 模拟 +90 天 → 置信衰减 | M5（单元级） | 载体 = 原型 sim 工具；产品语义归 M5 时间衰减 |
| L742–L745 | 外部改动 → 对账横幅/重建索引 | M6（对账 UI） | 载体 = 原型 demo 工具 |
| L748 | 暗色主题切换 | 官方域（不迁移） | 样式纪律第 5 条：主题随官方令牌自动联动，产品无自持开关（原型工具行记账） |

## 4. 吸收记录（2.12 → 2.14）

`workbench-sc1.spec.ts`（2.12 SC1 起步组）全部行吸收进组一/组三：boot 就绪链与工作台桥发布（helpers + 组一）、三区/相位/tab/官方会话面锚（组一）、视图互换与 dock 相位组（组一）、hero 组（组三，条件留痕升级为独立用例）。文件已删除，行号映射以本表为准。

## 5. 前置缺口与转正条件（条件留痕行）

| 缺口 | 影响行 | 转正条件 |
|---|---|---|
| ~~host 侧 `forge:projects/*` 通道未装配~~ **已转正（2026-10-02，4.2/fix-1）**：profile 产品行启用 + boot overlay + main.ts 接线 + child 形态双服务桥接（commit 90d5eb6） | hero 组（UF-2 AC）、L814、L820、L766 实机面；L474 产品会话行载体；3.8 组二（注册 → 浏览真数据/抽屉/AC-5 真通道面——`e2e/specs/knowledge-integration.spec.ts`） | 原条件（core 插件入 profile + main.ts 接线）已达成——组三与 knowledge-integration 组二实跑转正（4.2 验证 10/10）。转正随附两处 e2e 载体适配：① fresh userData 首启官方模态遮罩（预览版说明 = 叠层预确认，隔离环境点「继续」写回不可依赖；API Key onboarding = 「稍后配置」本地收起 fallback）；② 组二通道探测门修正——在场判定只认 "No handler" 拒绝（域层 fail-loud 裸错曾被误读为缺口致恒 skip）。**①的载体已迭代（2026-10-03，fix-12）**：预览版说明预确认由 spec 叠层改产品 boot overlay 内置（`apps/host/src/boot/overlay.ts`——welcome 写路径在 dev 形态宿主被拒的定性收口，见 fix-12 记录）；全套件叠层已撤、smoke-skeleton 组零补裸启动真实路径用例（e2e 全预确认盲区消除） |
| ~~3.8 召回 tab 三方一致的事件数据面无注入通道~~ **已转正（2026-10-02，4.2）**：`e2e/specs/flywheel.spec.ts` dogfood 6 步链承载（agent 真实多步检索链落库 → sessionRecall/heat 实机断言） | L478–L490 数据行；L497–L536（发送召回/热度联动） | dogfood 走查已落地（4.2，zai-coding-cn/glm-5.3-flash，连续 4 绿）；事件↔tab↔热度三方一致断言 = flywheel 步 4–6（场景⑥端到端）；UI 侧三方投影一致性另由 `apps/web/src/views/session/recall-model.test.ts` 单测 pin（3.8） |
| 官方 `remote.mux` ws 重连 console 噪音 | L824 console 全口径 | host ws 面治理后恢复原型全口径（pageerror + console error） |

## 6. G2 门接入

- 入口 = `pnpm test:e2e`（`e2e/playwright.config.ts`，globalSetup 前置构建 apps/web dist——幂等重跑）。
- 骨架组套件 = `e2e/specs/smoke-skeleton.spec.ts`（三用例：组一/组二/组三实机全绿——组三随 host 通道转正实跑，4.2 验证）；重复跑验证记录见任务 2.14 执行记录。
- blitz 增量套件 = `e2e/specs/blitz/md-preview-mermaid.spec.ts`（md-preview-mermaid 1.2：官方文件入口全径四断言——erDiagram SVG / 非法源回退占位卡 / 纯文零退化+wrap 控件 / 渲染器下拉双项切回内建；2026-10-11 实跑 1 passed (41.3s)——fix-1 apply 期反射时序修复后全绿；夹具仓外 tmp 零 git 面；扩锚 e2e/support/anchors.ts 官方 files/documentpreview 面常量组。1.6 附记：dswf-doc dock tab 面单行头收敛 + 概览文档行 summary 悬浮——m2 文档面三 spec 路径锚适配记录见 §3 L619–L672 行，本套件零触碰）。
- 3.8 集成套件 = `e2e/specs/knowledge-integration.spec.ts`（两用例：组一知识视图/召回 tab 接线 + 组二真数据面——随 host 通道转正实跑，4.2 验证）。
- 4.2 dogfood 套件 = `e2e/specs/flywheel.spec.ts`（飞轮 6 步链单流走查，真实模型凭据缺席 = 留痕 skip——Open Question ② 口径）。
- 4.3 安装包冒烟套件 = `e2e/specs/p1mvp/installer-smoke.spec.ts`（MVP 门第二步 4 步旅程：NSIS 静默安装 → 安装后 exe 直启 → 三区最简 → 会话面板 + 新建会话入口；非 smoke 迁移组——断言面 = 安装形态可用性下限（Story 2），三区最简断言为骨架组 L41/L44/L46 同语义复刻非迁移载体）。**归并记录（2026-10-04，fix-37 ④）**：任务 4.3 产物 `e2e/specs/installer-smoke.spec.ts` 覆盖面并入本 p1mvp contract 溯源版（installer 链单跑——双 NSIS 分钟级安装终结）：①安装/--check 与 ②启动零错（manifest + profile 四文件 + patch 产品插件行内容 + state.db）归 beforeAll + 冒烟前半（patch 内容断言随迁保留）；③三区 = 冒烟前半 Step 3 超集；④会话面板 = 冒烟后半超集；fail-fast 差异面（Step2c 破坏启动路径）保留。NSIS 安装包未构建（`release/installer/`）= 留痕 skip；每跑静默安装至盘根短路径隔离目录（`<仓库盘>:\dsh-forge-smoke\`——MAX_PATH 与 TEMP 盘余量双约束，套件内重定向 TEMP/TMP）+ 静默卸载收尾（注册表/快捷方式卫生）。
## 7. 收口残留 fixme / skip 逐例背书（e2e-known-reds-triage 1.11，2026-11-03 全量迁移批收口 run）

- **expert-squad-summon 降级① workspace 锚缺席（test.fixme）**：e2e 前置不可构造——官方 dsh home bootstrap 恒物化默认工作区行（probe7a）且 workspaces store 经 WS 水化非 fetch（probe5），fetch 包装触不到；守卫覆盖由单测 `summon-session.test.ts` 持有。spec 头注正本（expert-squad-summon.spec.ts:19）。
- **expert-squad-summon 降级② preset 被拒（test.fixme）**：注入确证命中但拒绝发生于官方 openWorkspace 视图切换之后（面板已卸载，引导条现流程不可达——probe8）；编排面返回值由 `summon-session.test.ts` 持有。spec 头注正本（expert-squad-summon.spec.ts:24）。
- **flywheel dogfood（留痕 skip ×1）**：真实模型凭据缺席口径（§6 4.2 行），零凭据 Hard Rule。
- **installer-smoke NSIS（留痕 skip ×1）**：安装包未构建（`release/installer/`），§6 归并行口径。
- 背书对账：全量迁移批（53 spec / 159 用例，workers=2，E2E_TMP_ROOT 短路径态）skip 面 = 上列 2 skip，fixme 面 = 上列 2 fixme，零未背书残留。留痕 `proposals/e2e-known-reds-triage/walkthrough/013-final-batch/`。

## 8. forge-combo 真机收口套件（plugin-forge-combo 1.5——条件 skip 留痕）

- 套件：`tests/forge/forge-desktop-install-minchain/`（CT-DISK-*）、`tests/forge/forge-npm-profile-minchain/`（CT-NPM-*）——desktop-journeys Playwright project（testDir ../tests 既有注册）。
- **整组 skip 门**：`FORGE_COMBO_E2E=1` 未置位即整组 skip（真机收口轮 1.7 专用——隔离 `FORGE_COMBO_DSH_HOME` + 安装产物 exe `FORGE_COMBO_DESKTOP_EXE`；支撑层环境面正本 = `e2e/support/forge-combo.ts` 头注）。常规跑批恒 skip，非失败态。
- **段级 skip 门**：①最小链派发（CT-DISK-03 #step-6/#step-7）= 真实模型凭据门（flywheel §6 4.2 口径）；②CT-NPM-03 web 校准轮 = `FORGE_COMBO_WEB_LOOP=1`；③CT-NPM-04 = `FORGE_COMBO_NPM_PROJECT_KEY`（收口执行体完成真机 agent 交互后置位）。

## 9. host-integration-fixes 1.10 旅程套件（条件 skip 留痕）
- 套件：`tests/web/overview-tab-dual-form/`（CT-OVERVIEW-*）、`tests/project/add-project-wizard-derive-row/`（CT-DERIVE-*，launchHost dev 基座直驱，无总门）、`tests/knowledge/knowledge-backfill-fresh-registry/`（CT-KBACKFILL-*）。Playwright project = desktop-journeys（testDir ../tests 既有注册）。
- CT-OVERVIEW-1 / CT-DERIVE-1/2/4 / CT-KBACKFILL-5 = 实跑用例；舞台/环境缺席时留痕 skip（官方宿主舞台 = `E2E_OFFICIAL_WEB_URL`，实体包双校 = `E2E_OFFICIAL_DSH_HOME`）。
- 留痕 skip 清单（通道缺失记账，非退役候选）：
  - CT-OVERVIEW-2/3/6（后装切换/运行期卸载/重装回切）：官方宿主 plugin-manager 运行期卸载/重装驱动序列未移植（通道名不臆造）。
  - CT-OVERVIEW-4/5、CT-DERIVE-3（单装组合）：隔离 dsh-home + 单插件安装环境 = 真机收口轮构造。
  - CT-KBACKFILL-1/2/4（全新 registry 回填/幂等重启/face 缺席 fail-soft）：全新 registry 隔离环境 = 真机收口轮构造；共享舞台 registry 不可清空重置。
  - CT-KBACKFILL-3（会话中期新注册双态）：②次装载期归舞台管理（宿主 = harness 域外进程——a-faces CT-J2-E5 同判例）。
  - AN-7/AN-11 diag 日志面取证（CT-DERIVE-2-O1 / CT-KBACKFILL-1-O1 diag 半断言）：emitDiag → main appender 日志定位通道未核销——真机收口轮承载。
- 锚 divergence 上报（fix/disc 归 fix 链承载，spec 以实锚断言，详见各 spec 头锚核对节）：disc-HIF-A-1/A-2/A-3（AN-2/AN-3/AN-4）、disc-HIF-B-1/B-2（AN-5/AN-6/降级「—」字面）、disc-HIF-C-1/C-2/C-3（AN-9/AN-10/契约文档编码缺陷）。
## 10. sidebar-official-workspace-browser/19 退役合入门跑批记录（2026-12-03）

- 开关：`e2e/support/anchors.ts` 影子退役开关常量翻 true——23 个 spec 文件整批 skip 门生效（清单 = 该开关常量消费面 grep；2.2 撤跳过后常量与 skip 均已退役）。
- 前置：plugins/project bundle 全量重建（clean→typert→tsc -b→host→client 全过离手门）；dist/client.js 断言 registerSidebarFace=absent / ForgeSidebarSlot=absent / DirectoryFlowSeam=present；dev-profile junction 指向本 worktree（装载版本 0.54.5）；boot 稳定门探针 PASS（退役负向锚命中 0 + `[data-sidebar-workspace-header]` 在场；探针正本 `.forge/probes/sidebar-19-retire-gate/README.md`）。
- 三点名 spec（run-once，--retries=0）：web-shell 2/2 绿、sidebar-loop-tri-state-1-6 2/2 绿、p1mvp/sidebar-view-align 5/6——树层级锚用例红（父行 aria-expanded 期望 true 实测 false，15s 窗口 33 次采样稳定，非时序 flake）。
- 全量回归（三 project，44.4m）：137 passed / 144 skipped / **83 failed** + 8 个 test 外 error——合入门「全量零 fail」不达。失败族归因（runner 实测归类，修红归实现/测试侧）：
  - 族 A（本任务面）：p1mvp/sidebar-view-align 树层级锚 1 例——父项目行 aria-expanded=false（子目录工作区注册后父组未展开或官方展开链未触发）。
  - 族 B（task-loop 契约漂移）：m2/m3 派发链族 + desktop-journeys task-loop 旅程——e2e 夹具经 addTask 建卡被宿主拒绝：`acceptanceCriteria — expected a non-empty list`（宿主 AC 门与 e2e 夹具/支撑层失配）。
  - 族 C（journeys 断言面）：worktree-lifecycle CT-J2-G1——picker 非主树行集合空 vs git 事实 1 行（行集投影断言失配）。
  - 族 D（mobile 探针陈旧 import）：drawer-probe-entry / hero-probe-entry 引 apps/mobile 已移除导出（read-cursor.ts / HERO_SESSION_CREATE_CHANNEL）——esbuild 构建失败 4 spec。
- 证据落盘：任务目录 19/001-sidebar-view-align-fail/（error-context.md + trace.zip + full-run.log 全量输出）。

- 附记：8 个 test 外 error = 7 夹具建目录 EPERM（shared-launch-ws-* mkdtemp 被拒——harness 沙箱环境因素）+ 1 截图超时 + @napi-rs/canvas 缺包警告（截图通道降级）。

## 11. 门控 skip 台账（e2e-sidebar-anchor-migration 2.2 撤跳过批登记）

影子退役整批 skip 退役（23 spec 的 `test.skip(影子开关, …)` 全撤、开关常量删除、pin-18 过渡态守卫同批撤销）。保留的门控 skip 逐条登记如下；判定式 = reporter skipped 计数 − 本节登记数 == 0，且非门控 spec 的 skipped == 0。

| 门 | 前缀 | 载体（spec:位置） | 触发条件 | 2026-12-04 全量跑实测 |
|---|---|---|---|---|
| 官方栈收敛门 | `officialStackConverged:` | `e2e/support/official-stack-gate.ts` OFFICIAL_STACK_GATE_NOTE（消费面 = blitz 族 ×8 + loop 族 ×3 + m3/worktree 族 ×10 等，grep `officialStackConverged()`） | 安装世代 dsh-client-ui-primitives < 0.2.2 | 不触发（现世代 0.2.2-rc.5 ≥ 0.2.2） |
| 凭据门 | `credential:` | bug-hero-project-switch-send:144 / loop-event-delivery-walk-112:147 / flywheel:76 / session-workbench:88 / knowledge-recall-flywheel:141,382,438,554 | `~/.dsh/.credentials.yaml` 缺席 | 不触发（凭据在场） |
| 去模型化门（凭据族） | `credential:` | flywheel:82 / session-workbench:93 / knowledge-recall-flywheel:146,383,439,555 | 真实 LLM 冒烟须显式 `DSH_FORGE_DOGFOOD_RECORD=1` | 触发（6 test skip 留痕） |
| 结构性留痕门（既有，非本批新增） | — | knowledge-recall-flywheel:371,538,624,631 / project-registration-compensation:415,422,429 / session-workbench:584 / flywheel 通道缺位族 | 注入缝/能力面通道缺席（§7–§9 同口径） | 触发（10 test skip 留痕） |
| 远程暴露绑定门 | `officialStackConverged:` | `e2e/support/official-stack-gate.ts` REMOTE_EXPOSE_GATE_NOTE（消费面 = loop-msg-consol-walk14 ×3 beforeEach / loop-event-delivery-walk-112:147） | 安装世代官方 dsh-host-webserver 拒载 wildcard 且产品 dist overlay 仍写 0.0.0.0（fix-5 E2——宿主启动即退 firstWindow 早闭，bug 62c4be48） | 触发（4 test skip 留痕，fix-5/002-e2-gate-run）

- 2026-12-04 全量跑（23 spec desktop project，workers=2）：16 skipped = 去模型化 6 + 结构性 10，判定式闭合（16 − 16 = 0）；非门控 spec skipped == 0。
- 2026-12-04 fix-4 追加轮：上表新增「产品手机入口退役门」行（remote-approval-journey:104 整用例 `test.skip(REMOTE_ENTRY_RETIRED, …)`，门常量 spec 内自持——产品自绘手机入口 `.dswf-remote-entry` 已自 footer.action 槽退役（用户裁决 2026-11-22），官方宿主底行承载同形入口；用例跳过不删代码，用户裁决 2026-12-04，bug c895024f closed/not-a-bug）。判定式按新登记数重算——定向复跑 remote-approval-journey skipped 计 1（fix-4 run-output）。


- 2026-12-04 007 收口轮（fix-2..fix-8 修红全部在位，HEAD 723268b9）：全量 23 spec desktop run-once（workers=2）= 40 passed / 19 skipped / 7 failed。19 skipped 实测分解 = 去模型化 6（flywheel×1 / session-workbench:102 / knowledge-recall-flywheel×4）+ 结构性留痕 8（knowledge-recall-flywheel:414,603,695,702 / project-registration-compensation:474,481,488 / session-workbench:655）+ 远程暴露绑定门 4（loop-msg-consol-walk14×3 / loop-event-delivery-walk-112）+ 产品手机入口退役门 1（remote-approval-journey:104）——判定式闭合（19 − 19 = 0），非门控 spec skipped == 0。
## 12. 2.2 撤跳过批跑批记录（2026-12-04）

- 前置：plugins/project bundle 全量重建（clean→typert→tsc→host→client）+ dist/client.js 断言 registerSidebarFace=absent / ForgeSidebarSlot=absent / 影子开关常量标记=absent / DirectoryFlowSeam=present（任务目录 2.2/001-unskip/dist-assert.txt）。
- 静态门：tsc -b 零错；oxlint e2e+tests/contract 零告警；pin-18 静态半 5/5 绿（反例注入弄坏→红→复原→绿，2.2/001-unskip/counterexample-*.txt）。
- e2e/ 零退役锚字面量：退役锚字面量四族（三 data 锚 + SIDEBAR 常量）grep 计 0（web-shell 零残留负向守卫的选择器类名 dswf-sidebar-* 为守卫本体，非消费）。
- 全量三批 run-output（2.2/002-e2e-run、005-full-rerun、006-retry-fix3）：首轮 26 failed/16 skipped/24 passed → 修复轮 23 failed → 三轮累计绿面扩至 32 test；残余 12 failed 六族归因（官方行 hover card 消歧 hoverPath 读取恒空 / 会话行差集 waitForFunction 超时族 / compensation 断言面 / 零凭据遮罩拦截 / harness 沙箱 EPERM（§10 附记同族）/ 退役产品面断言：ov-bugrow、.dswf-remote-entry、hero 芯片菜单水化缺席）——修红超出本任务撤跳过边界，红灯清单与 commit 时点记容器 test-baseline.md。

- 2026-12-04 007 收口轮（fix-2..fix-8 修红后在位复跑，任务目录 2.2/007-full-rerun）：40 passed / 19 skipped / 7 failed（16.6m）。上轮 12 failed 中 11 例转绿（T1 hover 族 / T2 compensation 断言 / T3 hero 芯片弹层 / T4 会话行差集族 / T5 rail-collapse / E1 沙箱 EPERM 诸例全绿；bug-quick-add、remote-approval、dogfood-sc-m3 派发面、sc1、worktree-row-interlude、mandatory-bind 等产品面族全部转绿）。worktree-pure-selection-1-29 定向复跑转绿（firstWindow 早闭 = E2 环境族 flake，spec 达成跑绿一次）。残余 6 spec 稳定红（两轮同点位，非 flake）：input-history-plugin（ArrowUp#2 回翻历史序失配，T1 族延续）、super-composer-walkthrough（dscf-fullscreen 锚缺席——本轮新现红点）、loop-event-delivery-panel-walkthrough + sc6-session-links（addTask acceptanceCriteria 门 = bug 7933c83b 族，Goal 5 面）、dogfood-sc-m3-replay（logs worker-aborted 落盘锚 = fix-7 已登记台账新卡 dev overlay tasksHome 未注入）、worktree-hero-chip（会话 chip 分支名不随主树会话回切 feat-a→main，T4 族延续产品判别面）——修红均在本任务撤跳过边界外，红灯清单刷新记容器 test-baseline.md。
