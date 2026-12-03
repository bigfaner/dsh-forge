# UI 使用面设计：sidebar-official-workspace-browser

> 面向 spec `sidebar-official-workspace-browser` 的 Goal 2（缝组件承载 AddProjectFlow）/ Goal 1（官方直渲使用面变化）/ Goal 3（zh-CN 语言包设置页呈现）。
> 事实源：spec.md、探针 `probes/sidebar-official-ui-feasibility/README.md`、官方源码 HEAD `7d8503904c`（WorkspacePicker.tsx / WorkspaceBrowser.tsx / Modal.tsx / locales.ts）、`plugins/project/ui/add-project/AddProjectFlow.tsx`、`apps/web/src/views/sidebar/ForgeBrand.tsx`、根 `DESIGN.md`。
> 设计约束：最小必要、完全对齐官方 dsh 形态、零自绘组件——只组合官方件。

---

## Goal 2 缝组件承载 AddProjectFlow（headless + Modal）

### 2.1 Modal 承载形态（逐项对照官方先例与 DESIGN.md）

| 项 | 设计裁决 | 对照判据 |
|---|---|---|
| Modal 组件 | `@deepseek-ai/dsh-client-ui-primitives/client` 的 `Modal`（props `open / onClose / title / closeLabel`），非 headless 形态（保留默认 header/关闭钮 chrome） | 官方 `Modal.tsx:9-27`；`headless` 仅官方 browse picker 的自绘头部场景用（DirectoryBrowser 自带 crumb 头部），本缝无自绘头部诉求，走默认 chrome |
| title | 复用语言包覆盖键 `workspace.add`（覆盖值「添加项目」）作 Modal 标题——不新增键、不硬编码中文 | 官方 Modal title 必填 `string`（`Modal.tsx:12`）；WorkspacePicker 错误 Modal 同以 `t(...)` 供 title（`WorkspacePicker.tsx:248`） |
| closeLabel | locale seat 的 `t('close')`（common NS 官方内建键，随 fallback 链解析）——不新造关闭文案 | WorkspacePicker 错误 Modal `closeLabel={t('close')}`（`WorkspacePicker.tsx:247`） |
| portal 不侵入 sidebar | `Modal` 自身 `createPortal(... , document.body)`（`Modal.tsx:59`）——缝组件本体 `return null`（照抄官方 native occupant `flow.ts:46-63` 形态），向导 UI 天然不落在 `.regionArea` 树内；产品侧零额外 portal 代码 | 探针 §8 条 2；spec B4 |
| open 上升沿 | 缝组件按 `open` 上升沿 armed-ref 触发一次、open 下降沿复位——与官方 native flow 同形；Modal `open` 仅在上升沿后的会话内为 true | spec Goal 2「缝组件形态」；官方 `flow.ts:46-63` |
| 令牌 | Modal 遮罩/卡片/头部刻度全部官方件自带（lv3 elevation、0.5px elevation-stroke、官方 header 14px 内距）——产品侧零样式新增 | DESIGN.md「Depth & Elevation」lv3 行、「Dialog chrome」；官方 Modal.module.css |

### 2.2 busy 与提交禁用

- owner `busy=true`（官方 `pickingFolder`——onPicked 已回呼、createWorkspace 在途）→ 缝组件把 busy 透传进向导：提交钮 `disabled`、浏览器/表单内全部提交路径禁点（spec B7）。
- 呈现遵循 DESIGN.md「状态切换稳定性」：**不卸载、不重排既有表单内容**——等待期由覆盖层/禁用面承载，表单保持挂载；等待指示文案见 2.4 文案表（等待键）。
- busy 期间关闭守卫：`Modal.onClose`（Esc / 遮罩 / ✕）走三分守卫——busy=true 时 **ignore 不关闭**（官方 browse picker 同款 pin 语义：`DirectoryBrowser.tsx:770` `if (folderDraft === null && !busy) onClose()`——注释明示「an in-flight adoption pins the flow」，避免看似取消而 createWorkspace 落地）。

### 2.3 取消 / 关闭语义对齐

| 操作 | 语义 | 落点 |
|---|---|---|
| 用户在向导内取消（返回/放弃） | 缝组件自关 Modal（本地 open=false）+ 回调 `onCancel()`——官方 owner `setFlowOpen(false)`（`WorkspacePicker.tsx:204`） | B6a：零 onPicked、零写库 |
| 用户按 Esc / 点遮罩 / 点 ✕（非 busy） | `Modal.onClose` ≡ 同一取消语义：关 Modal + `onCancel()`——**关闭与取消是同一个词汇**，不引入「关闭≠取消」的第三语义 | 官方 Modal onClose 文档「application close command, Escape, or mask click」 |
| 官方入口侧取消（菜单再点/快捷键重触发） | 官方 owner 重开 flow（open 二次上升沿）→ 缝组件 armed ref 已复位，重新触发一轮新会话 | B7b 官方自处理 |
| occupant 中途卸载 | 官方 snap-back 关 flow（`WorkspacePicker.tsx:103-110`）；缝组件随卸载消失，无残留 | B7a 官方自处理 |

### 2.4 状态表（Goal 2 缝组件 + Modal）

| 状态 | 用户所见 | 可操作 | 恢复 |
|---|---|---|---|
| 关闭（open=false） | 无任何 UI（组件 return null） | 官方「+」/ Cmd+O / 菜单 Add 项重新发起 | — |
| 选取中（browser / 表单相位） | Modal「添加项目」承载 AddProjectFlow：目录选取或五字段表单（既有向导 UI 零重画） | 浏览/选目录/填表/提交/返回上一步/取消 | 取消即关、零写入（B6a） |
| 提交等待（owner busy=true） | 表单原位保留 + 提交钮禁用 + 等待指示「正在创建项目…」；Esc/遮罩/✕ 无效（pin） | 无（官方入口同被 flowBusy 禁用） | createWorkspace 返回：成功→落地态；失败→官方错误 Modal |
| 落地确认（phase=ready + canonical path 在场） | 等待面收束，Modal 自动关闭，官方列表出现该工作区（项目）；projects.register 随后归并挂接 | 官方列表正常交互 | — |
| 采纳失败（createWorkspace throw） | **我们的 Modal 已关**（官方 owner `setFlowOpen(false)` → 本地 open 下降沿），官方自弹「无法打开文件夹」错误 Modal（title `folderError.title`、Cancel + 「重新选择」重试钮） | 官方 Modal 内 Cancel 关闭 / Choose again 重开 flow | 重新发起；projects 零写入（B6b） |
| 选取交互失败（chooser 缺失/列举被拒） | 缝组件调 `onError(message)` 恰一次后自关 Modal；官方以同一错误 Modal 呈现 message | 同上 | 重新发起（B6c） |
| 幂等再添加（路径已注册） | 表单校验通过即 onPicked → 官方 registry 幂等命中（实体在场上）→ 等待面即刻收束关闭；projects 行按 ws_path 归并 | 同正常路径 | — |

### 2.5 复用的官方件清单（Goal 2）

| 包 | 组件 / 导出 | 用途 |
|---|---|---|
| `@deepseek-ai/dsh-client-ui-primitives/client` | `Modal`（open/onClose/title/closeLabel） | 向导承载壳（portal、Esc/遮罩、aria） |
| `@deepseek-ai/dsh-client-ui-primitives/client` | `Button`（variant primary/outline） | 提交钮（disabled 面）——沿 AddProjectFlow 既有用法 |
| `@dsh-forge/project` ui 内既有 | `AddProjectFlowView` / `RegisterForm` / `DirectoryBrowser` | 五字段采集与目录浏览（零改动组件，仅挂接点改接 onPicked 链） |
| 官方 locale 服务（inject `'locale'`） | locale seat `t`（slot 标准 kit props 下发） | Modal title / closeLabel / 等待文案取词 |

### 2.6 文案表（Goal 2 新取词）

| 键 | zh-CN 值 | 来源 |
|---|---|---|
| `workspace.add`（Modal title 复用） | 添加项目 | 语言包覆盖表既有键 |
| `close`（closeLabel） | 关闭 | 官方 common NS 内建，零覆盖 |
| 新增键（建议）：`workspace.adding`（workspace NS，无「工作区」字样语义=添加中） | 正在创建项目… | 本缝等待指示；**超出 spec 17 键覆盖表，须与 Goal 3 一并注册并纳入契约测试键集合**（开放问题 OQ-1） |

### 2.7 开放问题（Goal 2）

- **OQ-1**：等待指示文案键——`workspace.adding` 不在 spec 17 键覆盖表内；选项 A 新增该键（语言包表扩 1 键、契约测试键集合同步）；选项 B 不出文案、仅禁用面（最简但等待期无语义反馈）。建议 A。
- **OQ-2**：等待期上限——canonical path 落地确认走 subscribe 等待不轮询，若官方快照长期 pending（远端失联）Modal 将无限 pin 在 busy。是否需要超时回落（超时→自关 Modal、零写入、复用 onError 通道）？spec 未裁决，建议本 spec 明确「无超时、随官方快照」或补一条契约。

---

## Goal 1 官方直渲后的使用面变化

### 3.1 五功能的承载归属

搜索 / 置顶 / 归档 / 改名 / 分组全部由官方 WorkspaceBrowser 原生承载（`WorkspaceBrowser.tsx`），forge 原自绘交互语言整体退役，零产品交互代码保留。

### 3.2 官方状态词汇 × forge 既有文案差异点

| 功能 | 官方状态词汇（workspace NS zh） | forge 既有语境 | 差异处置 |
|---|---|---|---|
| 分组 | `groupBy.workspace` 按工作区 / `groupBy.workspaceTree` 按工作区树 / `groupBy.flat` 单列表 | forge 语境 = 项目/目录树 | 前两键覆盖（按 Worktree / 按目录树）；`groupBy.flat` **不覆盖**（无「工作区」字样，官方原文保留） |
| 搜索 | `search.placeholder` 搜索会话名称、`search.noMatches` 无匹配会话、`picker.search` 搜索工作区、`picker.noResults` 未找到匹配的工作区 | forge 自绘搜索无独立词汇 | 会话级搜索文案官方原文保留；`picker.*` 两键经 fallback 回落官方 zh（含「工作区」但语义为 picker 列表，spec 未列入覆盖表——见 OQ-3） |
| 置顶 | `menu.pinSession` 置顶会话 / `menu.unpinSession` 取消置顶 / `row.pinned` 已置顶 | forge「置顶」同词 | 官方原有且保留（会话级语义不变） |
| 归档 | `menu.archiveSession` 归档会话 / `actions.archive` / `row.archived` 已归档 / `archive.confirm.*` 族 / `viewOptions.*` 归档筛选 | forge「归档」同词 | 官方原有且保留 |
| 改名 | `rename.workspace.title` 重命名工作区 / `field.workspaceName` 工作区名称 / `rename.session.title` 重命名会话 | forge = 重命名项目 | workspace 两键覆盖（重命名 Worktree / Worktree 名称）；会话级改名官方原文保留 |
| 删除 | `delete.workspace` / `delete.desc` / `delete.pending` / `conflict.named` | forge 无删除（降级态 M2） | 四键覆盖（Worktree 语境）；官方删除保目录保会话语义随官方 |
| 入口/面板 | `section.workspaces`、`workspace.add`、`menu.addWorkspace`、`shortcut.directoryBusy`、`defaultWorkspace.failed`、`draft.workspaceRequired`、common `workspace.defaultName` | forge = 项目 | 全部覆盖（面板/入口语境=项目） |
| 会话行操作/状态（新会话、分叉、已读、状态徽章、时间） | `session.*` / `menu.fork` / `status.*` / `toast.*` / `time.*` 等 | forge 自绘面未触及 | 官方原有且保留，零覆盖 |

### 3.3 rail 折叠态品牌件样式归属

- `ForgeBrand.tsx`（`apps/web/src/views/sidebar/`）在役，占 `sidebar.brand.mark` / `sidebar.brand.name` 两洞——**仅注记非退役**（spec §3）。
- 样式 `.dswf-sidebar-brand-mark` / `.dswf-sidebar-brand-name`（现 `plugins/project/ui/sidebar/sidebar.css:626-642`，全部令牌消费：`--dsw-radius-sm` / `--dsw-alias-label-primary-bluish` / `--dsw-font-s-14` / `--dsw-alias-label-primary`）**迁壳侧** `apps/web/src/views/sidebar/`（壳自有 css 载体，品牌行是壳座位内容、样式随消费方走）。
- class 名 `dswf-sidebar-brand-*` **保留不改名**：spec Goal 1 的 DOM 白名单已把这两类列为 `.dswf-sidebar-` 前缀豁免项，改名会牵动 e2e 断言；样式归属壳侧、命名沿用现状即最小差异迁移。
- 迁移后 ForgeBrand.tsx 头部「样式随 sidebar 族迁插件、壳侧零 css import」的 1.6 注记同步改写为壳侧归属。

### 3.4 状态表（Goal 1 左栏使用面）

| 状态 | 用户所见 | 可操作 | 恢复 |
|---|---|---|---|
| 列表就绪 | 官方 WorkspaceBrowser：段头「项目」（覆盖后）、树视图/拖拽/行菜单全官方 | 搜索、分组切换、排序、归档筛选、行菜单（改名/置顶/归档/删除/新会话）、Cmd/Ctrl+O | — |
| 快照加载（phase=pending） | 官方列表自带加载占位（官方 picker.loading 语境同源） | — | 快照 ready 即换列表 |
| 空列表 | 官方空态文案（`empty.*`，会话语境官方原文） | 「+」发起添加项目 | 添加成功即出列表 |
| 搜索展开 | 官方搜索框（`search.placeholder`）+ 树内结果（role=tree） | 输入过滤、清除 | 收起复归 |
| rail 折叠 | 官方 rail 图标钮 + 壳品牌行（ForgeBrand mark） | 官方 rail 交互 | 展开复归 |

### 3.5 复用的官方件清单（Goal 1）

| 包 | 组件 / 机械 | 说明 |
|---|---|---|
| `@deepseek-ai/dsh-client-ui-sidebar` | `sidebar.workspaces` single 槽 + SidebarRoot 布局（.regionArea flex column） | 官方直渲容器，产品零覆盖样式（pin-15 补偿按 §3 判据删或留） |
| `@deepseek-ai/dsh-client-ui-workspace` | `WorkspaceBrowser`（树视图/搜索/分组/行菜单/快捷键） | 五功能全官方承载 |
| `@deepseek-ai/dsh-client-locale` | `addLanguage` 覆盖链 | Goal 3 正门 |

### 3.6 文案表（Goal 1）

见 §3.2 差异处置列；覆盖值全表 = spec §5 Goal 3 覆盖表（16 + 1 键），本节不重复。

### 3.7 开放问题（Goal 1）

- **OQ-3**：`picker.search`（搜索工作区）/ `picker.noResults`（未找到匹配的工作区）——spec 覆盖表未列入，但直渲后该 picker 语境仅出现在 hero/会话选择面而非左栏；「工作区」字样与「项目」术语在新语境下并存。是否补盖为「搜索项目/未找到匹配的项目」？补盖 = 覆盖表 17→19 键 + 契约测试键集合同步。
- **OQ-4**：pin-15 `display:flex` 补偿规则删留——按 spec §3 重核判据（删除后与无插件官方宿主折叠/展开两态逐位对照），设计侧预判为**删**（探针 §2：官方 `.regionArea` 已是 flex column，规则冗余）；实测两态对照是唯一裁决面。

---

## Goal 3 zh-CN 语言包在设置页的呈现

### 4.1 语言菜单行的构成

- 设置页语言菜单由 locale catalog 同步（`locale/src/client/index.ts:622-629`），每行 = `id` + 自述 `label`。
- 注册后菜单出现两行中文系：「中文」（官方内建 zh）+ 本包 `zh-CN` 行——两行并存，辨识度全靠 label。

### 4.2 label 文案建议

**建议：`中文（中国）`。**

理由：

- 官方内建行已是「中文」——新行若叫「中文」会同名不可辨；区域后缀是 BCP 47 id（`zh-CN`）的自然呈现，用户无需理解内部差异即可按 id 对应选择。
- 与浏览器语言标签（`zh-CN`）的自动命中语义自洽：自动命中的用户看到的活动语言名与手动切换路径看到的同名。
- 不建议「简体中文」：与官方「中文」的语义差异（简繁）并非本包的真实差异点（本包是**术语覆盖包**——项目/Worktree 语境改写），区域名更贴近其 id 语义；但该取舍是文案裁决非技术约束（OQ-5）。
- 零实现代价：label 是 `addLanguage({ id, label, fallback })` 显式入参（`locale/src/client/index.ts:276-298`），一行常量。

### 4.3 状态表（Goal 3）

| 状态 | 用户所见 | 可操作 | 恢复 |
|---|---|---|---|
| 自动命中（浏览器报 zh-CN、无已存偏好） | 活动语言 = zh-CN：设置页高亮「中文（中国）」，左栏全项目术语 | 可手切回「中文」/English | 切回即回落官方文案 |
| 偏好已存 zh | 活动语言仍为「中文」（官方文案）——精确匹配不覆盖显式偏好 | 手切「中文（中国）」一次 | 手切后持续生效 |
| 浏览器报 zh-TW / zh-HK | 精确不中、主语言命中内建「中文」（官方文案，不误吞覆盖包） | 手切「中文（中国）」 | 同上 |
| 插件卸载（disposer） | 活动语言回落 fallback「中文」；菜单行消失；存储偏好未被清除 | — | 重装即回归自动命中 |

### 4.4 复用的官方件清单（Goal 3）

| 包 | 机械 | 说明 |
|---|---|---|
| `@deepseek-ai/dsh-client-locale` | `addLanguage({ id:'zh-CN', label:'中文（中国）', fallback:'zh' })` + catalog→菜单同步 + `detectBrowserLocale` 区域码检测 | 零 setLocale、零自建语言切换面 |

### 4.5 文案表（Goal 3）

| 键/位置 | zh-CN 值 | 说明 |
|---|---|---|
| addLanguage `label` | 中文（中国） | 设置页语言菜单行名（建议值，OQ-5） |
| 覆盖键集合 | spec §5 覆盖表 17 键原值 | 本席无新增改写；OQ-1/OQ-3 若采纳则各扩键 |

### 4.6 开放问题（Goal 3）

- **OQ-5**：label 终值「中文（中国）」vs「简体中文」vs「中文（项目术语版）」——三选一是产品文案裁决：第一种辨识度最稳（id 对应），第二种是通行命名但与真实差异点（术语覆盖）错位，第三种最达意但最长。建议「中文（中国）」，待用户裁决。
- **OQ-6**：OQ-1（`workspace.adding`）与 OQ-3（`picker.*` 两键）若采纳补盖，Goal 3 契约测试「官方 zh 字典含『工作区』键集合 == 覆盖表键集合」的断言集合须同步扩容——属 Goal 3 测试面联动，须在实现前定谳。

---

## 全局开放问题汇总

| # | 问题 | 影响面 | 建议 |
|---|---|---|---|
| OQ-1 | 等待指示键 `workspace.adding` 是否新增 | Goal 2 文案 + Goal 3 契约测试键集合 | 新增（等待期有语义反馈） |
| OQ-2 | 落地确认等待是否设超时 | Goal 2 缝组件契约 | 无超时、随官方快照（官方错误路径已自处理）；或补 B 条目 |
| OQ-3 | `picker.search` / `picker.noResults` 是否补盖 | Goal 1/3 覆盖表 17→19 键 | 补盖（直渲后语境一致化） |
| OQ-4 | pin-15 补偿 CSS 删留 | Goal 1 壳样式 | 预判删，以两态实机对照裁决 |
| OQ-5 | zh-CN 菜单 label 终值 | Goal 3 设置页呈现 | 中文（中国） |
| OQ-6 | 补盖键的契约测试键集合联动 | Goal 3 测试面 | 随 OQ-1/OQ-3 一并定谳 |
