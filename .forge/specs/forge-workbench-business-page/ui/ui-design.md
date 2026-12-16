# UI 设计：forge-workbench 业务整页（UF-1 原型）

```yaml
feature: forge-pluginization
scope: ui-functions UF-1（forge-workbench 整页原型；UF-2/UF-3 后续）
style-source: DESIGN.md（官方 --dsw-* 令牌体系，非独立设计语言）
created: 2026-10-24
status: Draft
```

## 设计系统（内联自 DESIGN.md）

- 双主题锚：`body[data-ds-dark-theme]`；浅色纸白 #ffffff / 暗色 #151517，侧栏底 #f9fafb / #1b1b1c。
- 强调色唯一：DeepSeek 品牌蓝 #4176e6（暗 #7aaaff）；远征=蓝 / 突击=琥珀 #f59e0b 语义点色。
- 描边 0.5px + 低强度阴影（#0000000a 级）；圆角 4/8/12/16/20/28，胶囊 999。
- 字阶：24/20/16/14/13/12/11；正文官方系统字体栈。
- 行刻度：会话行 h32、项目行 h34、段头 36；行内 fading 动作组（hover 显现）。
- 状态语义：success #22c55e / warning #f59e0b / error #ec1313（暗 #f25a5a）。
- 图标：官方 16px viewBox、1px 描边、currentColor、fill none 同刻度自绘（原型内联，正式件查官方清单 import）。

## 组件层级树（UF-1，new-panel 从页面根起）

```
宿主壳（模拟，非本插件域）
├─ HostSidebar
│  ├─ 模式切换器 [原生会话|forge] + 工作台管理（宿主保留入口）
│  ├─ SessionList（owner 会话行 h32，标题前 forge 图标=归属）
│  └─ 新建会话 / 切换工作区▾
└─ ConversationPane（宿主 conversation 节点座位）
   ├─ 会话页签（对话/轨迹/上下文——官方自持）
   └─ 转录 + composer + 草稿（零业务复制）
forge-workbench 业务整页（customFrame 根，本插件域）
├─ WorkbenchHeader（语义 <header>；前导避让 --dsh-frame-leading-clearance）
│  ├─ 标识 ⬡ + 标题「forge 项目台」+ 统计行（3 项目 · 7 worktrees）
│  ├─ 搜索 Input（嵌入段头形态，过滤项目树）
│  └─ 注册项目 Button（primary）
├─ ViewTabs（概览/看板/任务/时间线——页签可交互）
├─ BodySplit
│  ├─ ProjectTree（左栏；窄容器折叠为下拉）
│  │  ├─ 段头「全部项目」36px
│  │  ├─ ProjectRow ×N（h34，DisclosureRow 语义 + StateDot）
│  │  └─ 智能视图「需关注」（warning 点色）
│  └─ ContentColumn
│     ├─ KpiRow（项目 N / 活跃任务 N / 本周到期 N；窄容器折行）
│     ├─ WorktreeBlock（行：名 + StateDot + 分支图标；选中态=创建归属，WYSIWYG）
│     ├─ PipelineBlock（阶段 prd✓→tech✓→任务 3/7；质量门徽章 ✓✓✗）
│     └─ NewSessionCta（在此工作区新建 forge 会话——info Button）
├─ DirectoryPickerModal（宿主目录选择器模拟：目录列表 + 取消/确认）
└─ 状态覆盖层（加载骨架/空态/错误条——覆盖承载，不卸载既有内容）
```

## 状态（四态 × 主区）

| 状态 | 呈现 | 触发 |
|---|---|---|
| 加载 | SkeletonRows 骨架行覆盖（底层内容恒挂载，位置尺寸恒定） | 初始/切项目 |
| 空 | EmptyState：标题+描述+「注册第一个项目」CTA | 零项目 |
| 错误 | ErrorBar（role=alert）+ 重试钮 | 服务失败 |
| 有数据 | KPI/worktree/pipeline 全量 | 正常 |

## 交互

- 主题切换 light/dark（原型评审控件，正式件随官方 ui-theme）。
- 视图页签切换（概览全量；看板/任务/时间线为占位面，标注待 ui-design 后续细化）。
- 项目树选中 → worktree 区块与 KPI 联动刷新（经加载覆盖层，禁落空态）。
- worktree 行选中（单选）：选中态即创建归属；「新建 forge 会话」→ UF-1.1 流转：目标工作区存在 → 直接创建；不存在 → 宿主目录选择器 → 取消=零残留原状，确认=创建工作区+显式传参归属 → 侧栏新增会话行（forge 图标）+ 右侧 conversation 呈现开场草稿（用户发送）。
- conversation 收展钮；窄容器自动收起。
- 搜索过滤项目树（含无结果提示）。

## 数据绑定（元素 → 字段）

| 元素 | 字段（`/api/forge/…` 面） |
|---|---|
| ProjectRow | project.name / project.worktreeCount / project.state |
| WorktreeBlock 行 | worktree.name / worktree.status(main/feature/fix) / worktree.selected |
| KpiRow | kpi.projects / kpi.activeTasks / kpi.dueThisWeek |
| PipelineBlock | pipeline.stages[] / pipeline.tasksDone / pipeline.tasksTotal / gate.{compile,fmt,lint,test} |
| SessionList 行 | session.title / session.owner |

## 响应式（按业务容器实际宽度，非整窗媒体查询）

- 容器查询锚 = 业务整页根：中窄 → 项目树折叠为下拉选择；KPI 折为两列。
- 窄 → worktree/pipeline 区块纵向堆叠，次要信息折叠。
- conversation：容器窄时自动收起（手动可再开，覆盖层式滑出）。

## 原型位置

`ui/prototype/index.html`（共享 styles.css / app.js；四态切换与主题切换为评审控件，置于右上角「原型控件」浮条）。
