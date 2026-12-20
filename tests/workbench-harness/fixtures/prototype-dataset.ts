// 原型数据集单源（test-strategy §8.2 / 契约 §2.2）：把
// .forge/specs/forge-workbench-business-page/design/prototype/index.html <script> 内嵌样例数据
// 原样抽出（PROJECTS / TASKS / GOALS / SESSIONS / STATUS_ENUM / SPEC_META / SPEC_DOCS）。
// 派生字段（里程碑 acEntries、AC 聚合、atts）随导出附带派生函数，不复制派生结果字面量。
// Fixture 场景 prototype-baseline / prototype-detail 与比对基线共用本数据集——数据漂移即比对红。

export interface ProtoStatusEntry {
  readonly label: string
  readonly tone: string
}

export const STATUS_ENUM = {
  roadmap: {
    pending: { label: '待开始', tone: 'mut' },
    in_progress: { label: '进行中', tone: 'run' },
    awaiting_acceptance: { label: '待验收', tone: 'warn' },
    completed: { label: '已完成', tone: 'ok' },
  },
  spec: {
    draft: { label: '草稿', tone: 'mut' },
    awaiting_approval: { label: '待评审', tone: 'warn' },
    approved: { label: '已批准', tone: 'mut' },
    in_progress: { label: '实现中', tone: 'run' },
    awaiting_acceptance: { label: '待验收', tone: 'warn' },
    completed: { label: '已完成', tone: 'ok' },
    discarded: { label: '已废弃', tone: 'mut' },
  },
  task: {
    pending: { label: '待处理', tone: 'mut' },
    in_progress: { label: '进行中', tone: 'run' },
    completed: { label: '已完成', tone: 'ok' },
    skipped: { label: '已跳过', tone: 'mut' },
    rejected: { label: '已拒绝', tone: 'mut' },
    blocked: { label: '已阻塞', tone: 'err' },
    suspended: { label: '已挂起', tone: 'warn' },
    interrupted: { label: '已中断', tone: 'warn' },
  },
  bug: {
    open: { label: '待修复', tone: 'err' },
    fixed: { label: '已修复', tone: 'ok' },
    unresolved: { label: '无法复现', tone: 'warn' },
    closed: { label: '已关闭', tone: 'mut' },
  },
} as const

export interface ProtoSession {
  readonly name: string
  readonly state: 'active' | 'ended' | 'gone'
  readonly proj: string
}

export const SESSIONS: Readonly<Record<string, ProtoSession>> = {
  'sess-joint': { name: 'Forge 工作台联调', state: 'active', proj: 'forge' },
  'sess-m1': { name: 'M1 骨架执行', state: 'active', proj: 'forge' },
  'sess-ledger': { name: '缺陷台账服务化', state: 'active', proj: 'forge' },
  'sess-tool': { name: 'tool 契约迁移 wave-2', state: 'active', proj: 'forge' },
  'sess-lint': { name: 'lint 边界清零排期', state: 'ended', proj: 'forge' },
  'sess-gone': { name: '可携性验收走查', state: 'gone', proj: 'forge' },
  'sess-cli-1': { name: 'cli 脚手架联调', state: 'active', proj: 'cli' },
}

export interface ProtoAc {
  readonly id: string
  readonly text: string
  readonly met: boolean
}

export interface ProtoMilestoneSpec {
  readonly slug: string
  readonly name: string
  readonly st: string
}

export interface ProtoMilestone {
  readonly no: string
  readonly title: string
  readonly st: string
  readonly refs: readonly number[]
  readonly specs: readonly ProtoMilestoneSpec[]
}

export interface ProtoRoadmap {
  readonly slug: string
  readonly title: string
  readonly st: string
  readonly brief: string
  readonly acs: readonly ProtoAc[]
  readonly milestones: readonly ProtoMilestone[]
}

export interface ProtoBug {
  readonly id: string
  readonly slug: string
  readonly container?: string
  readonly task?: string
  readonly summary: string
  readonly st: 'open' | 'fixed' | 'unresolved' | 'closed'
  readonly et: string
  readonly sus?: string
  readonly at: string
  readonly rec: string | null
  readonly desc: string
  readonly trig: string
  readonly exp: string
  readonly act: string
  readonly unresolvedReason?: string
  readonly fixApproach?: string
  readonly commitHash?: string
  readonly worktree?: string
  readonly fixer?: string
  readonly closeKind?: string
  readonly closeReason?: string
}

export interface ProtoProjectInfoRow {
  readonly label: string
  readonly value: string
  readonly bad: boolean
}

export interface ProtoSpecRow {
  readonly slug: string
  readonly no: string
  readonly name: string
  readonly st: string
  readonly done: number
  readonly total: number
}

export interface ProtoProject {
  readonly key: string
  readonly name: string
  readonly info: readonly ProtoProjectInfoRow[]
  readonly roadmaps: readonly ProtoRoadmap[]
  readonly bugs: readonly ProtoBug[]
  readonly atts: null
  readonly specs: readonly ProtoSpecRow[]
}

export const ROADMAPS_FORGE: readonly ProtoRoadmap[] = [
  {
    slug: 'tool-contract-define-tool',
    title: '工具契约收敛',
    st: 'in_progress',
    brief:
      '各插件 agent tool 定义收敛到 defineTool 单一口径：入参方言推导、注册名 snake_case、typed 错误直抛。',
    acs: [
      {
        id: 'ac-1',
        text: '全部 tool 经 defineTool 定义，入参由方言推导',
        met: true,
      },
      { id: 'ac-2', text: '注册名统一 snake_case（官方宿主惯例）', met: true },
      {
        id: 'ac-3',
        text: '成功支 output.schema 顶层 additionalProperties:false',
        met: true,
      },
      {
        id: 'ac-4',
        text: 'typed 服务错误原样抛出（ToolArgsError 拒入参）',
        met: true,
      },
      {
        id: 'ac-5',
        text: '失败 DTO 转写面（callToolFace 旧形态）下线',
        met: false,
      },
      { id: 'ac-6', text: 'worker allowlist 与注册面逐名一致', met: false },
    ],
    milestones: [
      {
        no: 'M1',
        title: '契约面盘点',
        st: 'completed',
        refs: [0, 1, 2],
        specs: [
          { slug: 'tool-inventory', name: '存量工具盘点', st: 'completed' },
        ],
      },
      {
        no: 'M2',
        title: '宿主迁移',
        st: 'in_progress',
        refs: [3, 4, 5],
        specs: [
          {
            slug: 'tool-host-migration',
            name: 'tool 定义宿主迁移',
            st: 'in_progress',
          },
        ],
      },
    ],
  },
  {
    slug: 'project-management-officialization',
    title: '项目管理正式化',
    st: 'in_progress',
    brief: '缺陷台账、worktree 分支管理等工作流从补位脚本升为正式服务面。',
    acs: [
      {
        id: 'ac-1',
        text: 'bug 五 tool 挂官方宿主（record/resolve/update/get/list）',
        met: true,
      },
      { id: 'ac-2', text: '缺陷卡片 25 键 schema 单源', met: true },
      { id: 'ac-3', text: 'worktree 分支命名与裁决回写', met: false },
      { id: 'ac-4', text: '封存警示经官方 Warning 图标', met: false },
      { id: 'ac-5', text: '项目归属 resolver 装配注入', met: false },
      { id: 'ac-6', text: '统计面 errorType 词表收敛', met: false },
      { id: 'ac-7', text: '旧 packages/plugin-forge 工具面退役', met: false },
    ],
    milestones: [
      {
        no: 'M1',
        title: '缺陷台账服务化',
        st: 'completed',
        refs: [0, 1],
        specs: [
          {
            slug: 'bug-ledger-service',
            name: '缺陷台账服务缝',
            st: 'completed',
          },
        ],
      },
      {
        no: 'M2',
        title: 'worktree 分支管理',
        st: 'awaiting_acceptance',
        refs: [2, 3],
        specs: [
          {
            slug: 'worktree-branch-mgmt',
            name: '分支管理与封存',
            st: 'awaiting_acceptance',
          },
        ],
      },
      {
        no: 'M3',
        title: '旧面退役',
        st: 'pending',
        refs: [4, 5, 6],
        specs: [
          { slug: 'legacy-tool-retire', name: '旧工具面退役', st: 'approved' },
        ],
      },
    ],
  },
  {
    slug: 'plugin-portability-completion',
    title: '插件可携性收尾',
    st: 'in_progress',
    brief:
      '插件跨宿主可携：依赖缝全部走 ctx 服务键，零相对路径、零宿主私有引用。',
    acs: [
      { id: 'ac-1', text: '插件间只经 lib/ 与 ctx 服务键协作', met: true },
      { id: 'ac-2', text: 'lint-imports 目录级禁令覆盖全部插件', met: true },
      { id: 'ac-3', text: '宿主挂载缝统一官方 harness 形态', met: true },
      { id: 'ac-4', text: 'components-mirror 自含副本同步机制', met: true },
      { id: 'ac-5', text: '跨包图标出口单源', met: true },
      {
        id: 'ac-6',
        text: 'expert-squad 自绘面迁移官方件（待外置表扩容）',
        met: false,
      },
      { id: 'ac-7', text: '残余 3 插件边界清零', met: false },
      { id: 'ac-8', text: '打包清单契约测试覆盖', met: false },
      { id: 'ac-9', text: '可携性验收走查', met: false },
    ],
    milestones: [
      {
        no: 'M1',
        title: '边界禁令落地',
        st: 'completed',
        refs: [0, 1],
        specs: [
          { slug: 'import-boundary', name: 'import 边界禁令', st: 'completed' },
        ],
      },
      {
        no: 'M2',
        title: '挂载缝迁移',
        st: 'awaiting_acceptance',
        refs: [2, 3, 4],
        specs: [
          {
            slug: 'host-seam-migration',
            name: '宿主挂载缝迁移',
            st: 'awaiting_acceptance',
          },
        ],
      },
      {
        no: 'M3',
        title: '清零与验收',
        st: 'pending',
        refs: [5, 6, 7],
        specs: [
          { slug: 'portability-acceptance', name: '可携性验收', st: 'draft' },
        ],
      },
    ],
  },
  {
    slug: 'plugin-interaction-contract',
    title: '插件交互契约',
    st: 'pending',
    brief: '各插件 UI 交互词汇统一：状态词表、浮层壳、空态与错误态一处定义。',
    acs: [
      { id: 'ac-1', text: '状态词表单源（STATUS_ENUM 映射）', met: false },
      { id: 'ac-2', text: '详情浮层壳跨插件共用', met: false },
      { id: 'ac-3', text: '空态统一 EmptyState', met: false },
      { id: 'ac-4', text: '错误态统一 ErrorBar', met: false },
      { id: 'ac-5', text: '交互词汇走查入册', met: false },
    ],
    milestones: [
      {
        no: 'M1',
        title: '词汇盘点',
        st: 'pending',
        refs: [0, 4],
        specs: [
          { slug: 'interaction-inventory', name: '交互词汇盘点', st: 'draft' },
        ],
      },
      {
        no: 'M2',
        title: '契约组件落地',
        st: 'pending',
        refs: [1, 2, 3],
        specs: [
          { slug: 'contract-components', name: '契约组件落地', st: 'approved' },
        ],
      },
    ],
  },
  {
    slug: 'forge-workbench',
    title: 'Forge 工作台',
    st: 'in_progress',
    brief:
      'Desktop 内的 Forge 业务整页：骨架布局（M1）→ 全景内容（M2）→ 里程碑运营（M3）→ 会话归属（M4）→ 总览退役（M5）。',
    acs: [
      {
        id: 'ac-1',
        text: 'Desktop 工作台切换器出现「Forge」业务整页',
        met: true,
      },
      { id: 'ac-2', text: '项目概览主区四块同屏，会话位可开合', met: false },
      {
        id: 'ac-3',
        text: 'Spec 详情三分页（概况/任务/Spec 级复盘）',
        met: false,
      },
      { id: 'ac-4', text: '里程碑与 Roadmap 页面流转', met: false },
      { id: 'ac-5', text: '新建会话归属绑定', met: false },
    ],
    milestones: [
      {
        no: 'M1',
        title: '整页承载',
        st: 'in_progress',
        refs: [0],
        specs: [
          {
            slug: 'forge-workbench-business-page',
            name: '骨架与布局样式（本原型）',
            st: 'in_progress',
          },
        ],
      },
      {
        no: 'M2',
        title: '全景内容',
        st: 'awaiting_acceptance',
        refs: [1, 2],
        specs: [
          {
            slug: 'forge-workbench-panorama',
            name: '概览四块与详情内容',
            st: 'awaiting_acceptance',
          },
        ],
      },
      {
        no: 'M3',
        title: '里程碑运营',
        st: 'pending',
        refs: [3],
        specs: [
          {
            slug: 'forge-workbench-milestone-ops',
            name: '里程碑与 Roadmap 流转',
            st: 'awaiting_approval',
          },
        ],
      },
      {
        no: 'M4',
        title: '会话归属',
        st: 'pending',
        refs: [4],
        specs: [
          {
            slug: 'forge-workbench-session-binding',
            name: '新建会话绑定',
            st: 'draft',
          },
        ],
      },
      {
        no: 'M5',
        title: '总览退役',
        st: 'pending',
        refs: [],
        specs: [
          {
            slug: 'forge-overview-tab-retirement',
            name: 'project 总览页签退役',
            st: 'draft',
          },
        ],
      },
    ],
  },
]

export const BUGS_FORGE: readonly ProtoBug[] = [
  {
    id: 'BUG-0112',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.2',
    summary: '热身清单展开后滚动位置跳顶',
    st: 'open',
    et: 'ui-interaction',
    sus: 'plugins/forge/ui/workbench/page/assemble.ts:88',
    at: '2026-12-10 14:22',
    rec: 'BUG-0098',
    desc: '在需关注块展开「阻塞任务」后页面滚动位置被重置到顶部。',
    trig: '需关注块任一行展开操作。',
    exp: '展开不改变滚动位置。',
    act: '视口跳回页首。',
  },
  {
    id: 'BUG-0114',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.2',
    summary: '热身清单在窄屏下重复渲染两次',
    st: 'open',
    et: 'ui-state',
    sus: 'plugins/forge/ui/workbench/blocks/heat-list.tsx:52',
    at: '2026-12-11 15:37',
    rec: 'BUG-0112',
    desc: '同一根因在窄屏分支再次触发。',
    trig: '主内容区 <900 时展开热身清单。',
    exp: '单次渲染。',
    act: '出现双份节点。',
  },
  {
    id: 'BUG-0115',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.3',
    summary: '热身清单计数与节点数不一致',
    st: 'unresolved',
    et: 'a11y',
    sus: 'plugins/forge/ui/workbench/blocks/heat-list.tsx:70',
    at: '2026-12-11 16:02',
    rec: 'BUG-0112',
    desc: '复发后计数徽标未同步。',
    trig: '展开热身清单后读屏计数。',
    exp: '计数一致。',
    act: '差 1。',
    unresolvedReason: '待 BUG-0112 修复后回归验证；先挂起。',
  },
  {
    id: 'BUG-0110',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.3',
    summary: '缺陷列表筛选后计数徽标未刷新',
    st: 'open',
    et: 'ui-state',
    sus: 'plugins/forge/ui/workbench/blocks/project/bug-list.tsx:64',
    at: '2026-12-10 09:41',
    rec: null,
    desc: '状态筛选切换后块头计数仍显示全量条数。',
    trig: '点任一状态筛选胶囊。',
    exp: '计数随筛选更新。',
    act: '计数不变，需切走再切回才刷新。',
  },
  {
    id: 'BUG-0109',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.4',
    summary: '浮层关闭后焦点未归还触发行',
    st: 'open',
    et: 'a11y',
    sus: 'plugins/forge/ui/workbench/detail/overlay-shell.tsx:41',
    at: '2026-12-09 17:03',
    rec: null,
    desc: '详情浮层关闭后键盘焦点落在 body，未归还触发元素。',
    trig: '键盘操作打开并关闭任一浮层。',
    exp: '焦点归还触发行。',
    act: '焦点丢失，需重新 Tab 定位。',
  },
  {
    id: 'BUG-0116',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.4',
    summary: '换触发源后浮层关闭焦点再次丢失',
    st: 'open',
    et: 'a11y',
    sus: 'plugins/forge/ui/workbench/detail/overlay-shell.tsx:41',
    at: '2026-12-12 09:40',
    rec: 'BUG-0109',
    desc: '上一轮修复只覆盖鼠标触发，键盘触发路径仍丢焦点。',
    trig: '键盘 Enter 打开并 Esc 关闭详情浮层。',
    exp: '焦点归还触发行。',
    act: '焦点落到 body。',
  },
  {
    id: 'BUG-0111',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.4',
    summary: '键盘 Tab 顺序在四块网格中跳乱',
    st: 'open',
    et: 'a11y',
    sus: 'plugins/forge/ui/workbench/blocks/grid.tsx:57',
    at: '2026-12-11 09:12',
    rec: null,
    desc: '网格排序后 Tab 次序未跟随视觉次序。',
    trig: '键盘 Tab 遍历概览四块。',
    exp: 'Tab 序与视觉一致。',
    act: '跳跃无规律。',
  },
  {
    id: 'BUG-0107',
    slug: 'task-loop-checkpoint-metrics',
    summary: '检查点时间线缺帧项显示 0 而非 —',
    st: 'fixed',
    et: 'ui-render',
    sus: 'plugins/task-loop/host/tools/impl-checkpoint.ts:210',
    at: '2026-12-09 10:15',
    rec: null,
    desc: '修复密度缺帧时被渲染为 0。',
    trig: '容器无首过完成帧时打开 Spec 级复盘。',
    exp: '按 spec 口径显示 —。',
    act: '显示 0.00。',
    fixApproach: '缺帧或分母为零的项统一走 na 分支。',
    commitHash: 'a50db96',
    worktree: 'plugins',
    fixer: 'lei',
  },
  {
    id: 'BUG-0106',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.4',
    summary: 'Roadmap 展开态在页内切换后丢失',
    st: 'fixed',
    et: 'ui-state',
    sus: 'plugins/forge/ui/workbench/blocks/spec/roadmap-block.tsx:112',
    at: '2026-12-08 16:40',
    rec: null,
    desc: '展开的 Roadmap 在切走再切回后收起。',
    trig: '展开任一 Roadmap 后切换页签。',
    exp: '展开态保留。',
    act: '全部收起。',
    fixApproach: '展开态提升到页面装配持有。',
    commitHash: '7c1e4f2',
    worktree: 'plugins',
    fixer: 'lei',
  },
  {
    id: 'BUG-0105',
    slug: 'forge-workbench-business-page',
    container: 'forge · M1 执行容器',
    task: '3.4',
    summary: '复制按钮在无剪贴板环境静默失败',
    st: 'fixed',
    et: 'ui-state',
    sus: 'plugins/forge/ui/workbench/blocks/project/pi-bar.tsx:31',
    at: '2026-12-08 10:05',
    rec: null,
    desc: 'clipboard 缺席时复制无任何反馈。',
    trig: 'file:// 环境点复制。',
    exp: '回退 execCommand 或提示。',
    act: '静默无反馈。',
    fixApproach: '补 execCommand 兜底 + toast 反馈。',
    commitHash: '9f2c7a1',
    worktree: 'plugins',
    fixer: 'lei',
  },
  {
    id: 'BUG-0102',
    slug: 'forge-workbench-milestone-ops',
    summary: '里程碑浮层长判据文字溢出裁切',
    st: 'fixed',
    et: 'ui-render',
    sus: 'plugins/forge/ui/workbench/detail/ovl.tsx:88',
    at: '2026-12-07 14:30',
    rec: null,
    desc: '长判据文字超出浮层列宽被裁切。',
    trig: '打开含长判据条目的里程碑浮层。',
    exp: '自动换行或省略。',
    act: '右缘裁切。',
    fixApproach: 'overflow-wrap:anywhere。',
    commitHash: '2d81e44',
    worktree: 'plugins',
    fixer: 'qiao',
  },
  {
    id: 'BUG-0104',
    slug: 'lint-tokens',
    summary: 'lint-tokens 对注释内裸值误报',
    st: 'unresolved',
    et: 'tooling',
    sus: 'lints/lint-tokens.mjs:77',
    at: '2026-12-08 11:02',
    rec: null,
    desc: '注释里举例的 hex 值被计为裸值违例。',
    trig: '样式文件注释中出现 #hex 字面量。',
    exp: '注释不计违例。',
    act: '误报阻断 lint。',
    unresolvedReason:
      '根因在逐行正则不识别注释上下文，修复需升级为带状态扫描；HARD-GATE 暂挂待排期。',
  },
  {
    id: 'BUG-0101',
    slug: 'workbench-dirs',
    summary: '目录查询返回路径盘符大小写不一致',
    st: 'closed',
    et: 'data',
    sus: 'plugins/forge/host/workbench/dirs.ts:33',
    at: '2026-12-07 15:26',
    rec: null,
    desc: '同一路径两次查询盘符大小写不同。',
    trig: 'cwd 与配置根大小写不一致时调 forge_dirs。',
    exp: '路径归一化输出。',
    act: 'Z: 与 z: 混出。',
    closeKind: 'not-a-bug',
    closeReason:
      'Windows 盘符大小写差异属宿主行为，消费端已统一归一，不修服务侧。',
  },
  {
    id: 'BUG-0098',
    slug: 'forge-workbench-business-page',
    summary: 'worktree 切换时链接面板闪屏',
    st: 'fixed',
    et: 'ui-render',
    sus: 'ui/workbench/session/panel.tsx',
    at: '2026-12-05 09:12',
    rec: null,
    desc: 'worktree 切换链接中间态落入空态分支导致闪屏。',
    trig: '会话worktree 切换瞬间。',
    exp: '中间态冻结既有展示面。',
    act: '面板清空闪现。',
    fixApproach: 'worktree 切换先到/新面未到时冻结展示面（先例 a50db966）。',
    commitHash: 'a50db966',
    worktree: 'plugins',
    fixer: 'qiao',
  },
  {
    id: 'BUG-0100',
    slug: 'forge-overview-tab-retirement',
    summary: '过时的 project 总览页签入口仍可点',
    st: 'closed',
    et: 'ui-state',
    sus: 'plugins/project/ui/dock-tabs/overview',
    at: '2026-12-06 11:18',
    rec: null,
    desc: '总览页签待退役但仍响应点击。',
    trig: '点旧总览页签。',
    exp: '退役后不可点。',
    act: '打开过时页面。',
    closeKind: 'duplicate',
    closeReason: '与 M5 总览退役任务重复登记，随 M5 一并处理。',
  },
  {
    id: 'BUG-0093',
    slug: 'e2e-shots',
    summary: 'e2e 截图在系统缩放 150% 下偏移',
    st: 'closed',
    et: 'tooling',
    sus: 'e2e/shot.cjs',
    at: '2026-12-02 13:44',
    rec: null,
    desc: '截图断言坐标在高缩放下偏移。',
    trig: '系统缩放 150% 跑 e2e。',
    exp: '坐标按 CSS 像素稳定。',
    act: '坐标偏移断言失败。',
    closeKind: 'wont-fix',
    closeReason:
      '缩放场景超出支持矩阵，e2e 以 100% 缩放为前提并在 README 声明。',
  },
]

export const PROJECTS: Readonly<Record<string, ProtoProject>> = {
  forge: {
    key: 'forge',
    name: 'dsh-forge',
    info: [
      {
        label: '文档位置',
        value: 'Z:\\project\\dsh\\dsh-forge\\.forge',
        bad: false,
      },
      {
        label: 'Worktree根目录',
        value: 'Z:\\project\\dsh\\dsh-forge\\.forge\\worktrees',
        bad: false,
      },
      {
        label: 'forge 根',
        value:
          'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge',
        bad: false,
      },
      {
        label: '知识库根',
        value: '不可达 · knowledge 域索引缺失（服务降级）',
        bad: true,
      },
    ],
    roadmaps: ROADMAPS_FORGE,
    bugs: BUGS_FORGE,
    atts: null,
    specs: [
      {
        slug: 'forge-workbench-business-page',
        no: 'M1',
        name: '整页承载（骨架与布局样式）',
        st: 'in_progress',
        done: 0,
        total: 0,
      },
      {
        slug: 'forge-workbench-panorama',
        no: 'M2',
        name: '全景：概览与详情内容',
        st: 'awaiting_acceptance',
        done: 21,
        total: 46,
      },
      {
        slug: 'forge-workbench-milestone-ops',
        no: 'M3',
        name: '里程碑与 Roadmap 流转',
        st: 'awaiting_approval',
        done: 0,
        total: 31,
      },
      {
        slug: 'forge-workbench-session-binding',
        no: 'M4',
        name: '新建会话归属绑定',
        st: 'draft',
        done: 0,
        total: 24,
      },
      {
        slug: 'worktree-branch-mgmt',
        no: 'R2',
        name: '分支管理与封存',
        st: 'awaiting_acceptance',
        done: 3,
        total: 8,
      },
      {
        slug: 'host-seam-migration',
        no: 'R2',
        name: '宿主挂载缝迁移',
        st: 'awaiting_acceptance',
        done: 2,
        total: 7,
      },
      {
        slug: 'legacy-tool-retire',
        no: 'R3',
        name: '旧工具面退役',
        st: 'approved',
        done: 0,
        total: 6,
      },
      {
        slug: 'portability-acceptance',
        no: 'R3',
        name: '可携性验收',
        st: 'draft',
        done: 0,
        total: 9,
      },
      {
        slug: 'interaction-inventory',
        no: 'R1',
        name: '交互词汇盘点',
        st: 'draft',
        done: 0,
        total: 5,
      },
      {
        slug: 'contract-components',
        no: 'R2',
        name: '契约组件落地',
        st: 'approved',
        done: 0,
        total: 7,
      },
      {
        slug: 'tool-inventory',
        no: 'R1',
        name: '存量工具盘点',
        st: 'completed',
        done: 9,
        total: 9,
      },
      {
        slug: 'bug-ledger-service',
        no: 'R1',
        name: '缺陷台账服务缝',
        st: 'completed',
        done: 6,
        total: 6,
      },
      {
        slug: 'import-boundary',
        no: 'R1',
        name: 'import 边界禁令',
        st: 'completed',
        done: 5,
        total: 5,
      },
    ],
  },
  cli: {
    key: 'cli',
    name: 'dsh-cli 脚手架',
    info: [
      {
        label: '文档位置',
        value: 'Z:\\project\\dsh\\dsh-cli\\.forge',
        bad: false,
      },
      {
        label: 'Worktree根目录',
        value: 'Z:\\project\\dsh\\dsh-cli\\.forge\\worktrees',
        bad: false,
      },
      {
        label: 'forge 根',
        value:
          'C:\\Users\\panda\\AppData\\Roaming\\dsh-desktop\\harness\\forge',
        bad: false,
      },
      {
        label: '知识库根',
        value: 'Z:\\project\\dsh\\dsh-cli\\.forge\\knowledge',
        bad: false,
      },
    ],
    roadmaps: [
      {
        slug: 'cli-bootstrap',
        title: 'CLI 脚手架启动',
        st: 'in_progress',
        brief: 'dsh-cli 包初始化：模板生成、清单契约与发布流水线。',
        acs: [
          { id: 'ac-1', text: 'create-dsh 模板可生成可运行骨架', met: true },
          { id: 'ac-2', text: '发布流水线接 CI 凭证', met: false },
          { id: 'ac-3', text: '清单契约与官方对齐', met: false },
        ],
        milestones: [
          {
            no: 'M1',
            title: '脚手架可跑通',
            st: 'in_progress',
            refs: [0, 1, 2],
            specs: [
              { slug: 'cli-init', name: '脚手架初始化', st: 'in_progress' },
            ],
          },
        ],
      },
    ],
    bugs: [
      {
        id: 'BUG-C01',
        slug: 'cli-init',
        summary: '模板生成的包名未做 kebab-case 校验',
        st: 'open',
        et: 'tooling',
        sus: 'packages/cli/template/gen.ts:41',
        at: '2026-12-11 10:20',
        rec: null,
        desc: '含大写或空格的包名可生成成功。',
        trig: 'create-dsh 传入 My Pack。',
        exp: '入参校验拒绝。',
        act: '生成成功但安装失败。',
      },
      {
        id: 'BUG-C02',
        slug: 'cli-init',
        summary: '清单契约快照在 Windows 下换行符不一致',
        st: 'fixed',
        et: 'data',
        sus: 'packages/cli/manifest/snapshot.ts:18',
        at: '2026-12-10 16:05',
        rec: null,
        desc: '快照文件 LF/CRLF 混用导致契约测试抖动。',
        trig: 'Windows 工作树跑契约测试。',
        exp: '统一 LF 输出。',
        act: '间歇性失败。',
        fixApproach: '写入统一 LF 并加 .gitattributes。',
        commitHash: '3b9d110',
        worktree: 'plugins',
        fixer: 'qiao',
      },
      {
        id: 'BUG-C03',
        slug: 'cli-init',
        summary: '--help 输出宽度按 TTY 假设',
        st: 'closed',
        et: 'tooling',
        sus: 'packages/cli/bin/cli.js:9',
        at: '2026-12-09 09:30',
        rec: null,
        desc: '非 TTY 下输出换行错位。',
        trig: '管道调用 --help。',
        exp: '按需换行。',
        act: '错位。',
        closeKind: 'not-a-bug',
        closeReason: '非 TTY 场景不在支持矩阵，README 已声明。',
      },
    ],
    atts: null,
    specs: [
      {
        slug: 'cli-init',
        no: 'M1',
        name: '脚手架初始化',
        st: 'in_progress',
        done: 1,
        total: 3,
      },
    ],
  },
}

/** 里程碑 AC 条目派生（原型 L1110 同一规则：样例由所承载的 Roadmap AC 派生） */
export function milestoneAcEntriesOf(
  roadmap: ProtoRoadmap,
  milestone: ProtoMilestone,
): readonly { id: string; text: string; addr: number }[] {
  return milestone.refs.map((addr, k) => ({
    id: `${milestone.no}-${k + 1}`,
    text: roadmap.acs[addr]!.text,
    addr,
  }))
}

export interface ProtoGoal {
  readonly id: string
  readonly name: string
  readonly open: boolean
  readonly count?: number
  readonly done?: number
  readonly acs: readonly { readonly id: string; readonly text: string }[]
}

export const GOALS: readonly ProtoGoal[] = [
  {
    id: 'G1',
    name: '骨架：向 Desktop 注册',
    open: true,
    acs: [
      {
        id: '1.1',
        text: 'Desktop 工作台切换器出现「Forge」，打开即占满主内容区的业务整页',
      },
      {
        id: '1.2',
        text: '客户端入口经 ctx.desktopWorkbenches.register() 注册业务面板，名称「Forge」',
      },
      {
        id: '1.3',
        text: '注册为官方标准分栏（businessSide left + businessWidth，会话区归宿主）',
      },
      { id: '1.4', text: '注册返回的注销函数交给 ctx.effect，随插件装卸注销' },
      {
        id: '1.5',
        text: '每次装配恰好注册一次——宿主注册表以包名为键，重复注册直接抛错',
      },
      {
        id: '1.6',
        text: '服务缺席时不注册、不抛错（守卫式访问，typeof 现查）',
      },
      { id: '1.7', text: '成员视图装配不排在守卫注入之后、不写在守卫回调里' },
      {
        id: '1.8',
        text: '注册成功与失败各一个诊断 emit 点，event 带 forge-workbench 前缀',
      },
      { id: '1.9', text: '骨架层根组件是骨架层中唯一引用页面装配的文件' },
    ],
  },
  {
    id: 'G2',
    name: '宿主属性接入与会话节点',
    open: false,
    count: 7,
    done: 5,
    acs: [],
  },
  {
    id: 'G3',
    name: '布局与样式',
    open: true,
    acs: [
      { id: '3.1', text: '顶栏横跨整页宽度，是全页唯一工具栏（紧凑顶栏布局）' },
      {
        id: '3.2',
        text: '顶栏标记同一文档内恰好一个；缺失或重复时宿主静默回退默认顶栏布局',
      },
      { id: '3.3', text: '顶栏不挂到框架文档之外' },
      {
        id: '3.4',
        text: '主区为主内容容器，本期装带四态的占位（内容由 M2 填）',
      },
      { id: '3.5', text: '页内视图位承载页内页面与视图切换，本期为空位' },
      { id: '3.6', text: '会话位可开合，并排时为右侧定宽板，打开不遮挡主区' },
      {
        id: '3.7',
        text: '覆盖层承载加载、空、错误三态，叠在内容之上且不卸载既有内容',
      },
      { id: '3.8', text: '宿主容器带裁剪，详情类浮层与对话框挂到容器之外' },
      {
        id: '3.9',
        text: '响应式以业务容器的实际宽度为唯一判定依据，由 lint 禁令保证不读窗口宽度',
      },
      {
        id: '3.10',
        text: '容器宽度 ≥900 为并排，<900 为纵向堆叠且次要内容折叠',
      },
      {
        id: '3.11',
        text: '折叠以 DOM 标记表达（data-collapsed），不依赖几何测量',
      },
      { id: '3.12', text: '样式只取 DESIGN.md 的令牌，主题随官方切换' },
    ],
  },
  {
    id: 'G4',
    name: '组件分层与边界禁令',
    open: false,
    count: 7,
    done: 6,
    acs: [],
  },
  { id: 'G5', name: '打包与清单契约', open: false, count: 8, done: 7, acs: [] },
  {
    id: 'G6',
    name: '状态可观测与取证口径',
    open: false,
    acs: [
      {
        id: '6.1',
        text: '执行容器关键节点各有一个诊断 emit 点，event 带 forge-workbench 前缀',
      },
      {
        id: '6.2',
        text: '取证口径与四项硬指标的计算输入一致，缺帧不以 0 代替',
      },
    ],
  },
]

export interface ProtoTaskCriterion {
  readonly ac: string
  readonly settle: null | {
    readonly met: boolean
    readonly text?: string
    readonly ev?: string
    readonly aligned?: boolean | null
  }
}

export interface ProtoTask {
  readonly id: string
  readonly title: string
  readonly status: string
  readonly dur?: string
  readonly dynamic?: boolean
  readonly fix?: boolean
  readonly container: string
  readonly sess: string
  readonly acs: readonly string[]
  readonly criteria: readonly ProtoTaskCriterion[]
  readonly blocked?: string
  readonly blockedInfo?: {
    readonly reason: string
    readonly kind: string
    readonly action: string
    readonly result: string
  }
  readonly tl: readonly (readonly [string, string])[]
}

export const TASKS: readonly ProtoTask[] = [
  {
    id: '1.1',
    title: '骨架：注册与守卫式访问',
    status: 'completed',
    dur: '9m',
    container: 'forge · M1 执行容器',
    sess: 'sess-m1',
    acs: ['1.1', '1.2', '1.3'],
    criteria: [
      {
        ac: '1.1',
        settle: {
          met: true,
          text: 'Desktop 工作台切换器出现「Forge」，打开即占满主内容区的业务整页',
          ev: 'e2e 人工取证 · 2026-12-08',
        },
      },
      {
        ac: '1.2',
        settle: {
          met: true,
          text: '客户端入口经 ctx.desktopWorkbenches.register() 注册业务面板，名称「Forge」',
          ev: '注册单测 · apply(ctx) 替身注入',
        },
      },
      {
        ac: '1.3',
        settle: {
          met: true,
          text: '注册为官方标准分栏（businessSide left + businessWidth，会话区归宿主）',
          ev: '清单契约测试',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务，判据照抄 Spec AC'],
      ['2026-12-07 10:01:17', '结算：3/3 判据通过，首过通过'],
    ],
  },
  {
    id: '1.2',
    title: '骨架：注册链真机复核',
    status: 'in_progress',
    dynamic: true,
    container: 'forge · M1 执行容器',
    sess: 'sess-m1',
    acs: ['1.1'],
    criteria: [{ ac: '1.1', settle: null }],
    tl: [
      ['2026-12-09 10:02:34', '创建任务（补真机复核路径）'],
      ['2026-12-10 10:03:51', '进入执行'],
    ],
  },
  {
    id: '1.3',
    title: '骨架：生命周期与守卫次序',
    status: 'in_progress',
    container: 'forge · M1 执行容器',
    sess: 'sess-m1',
    acs: ['1.4', '1.5', '1.6'],
    criteria: [
      { ac: '1.4', settle: null },
      { ac: '1.5', settle: null },
      { ac: '1.6', settle: null },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-10 10:04:08', '进行中 · 注销函数已接 ctx.effect'],
    ],
  },
  {
    id: '1.4',
    title: '骨架：根组件装配单一入口',
    status: 'completed',
    dur: '7m',
    container: 'forge · M1 执行容器',
    sess: 'sess-joint',
    acs: ['1.7', '1.9'],
    criteria: [
      {
        ac: '1.7',
        settle: {
          met: true,
          text: '成员视图装配不排在守卫注入之后、不写在守卫回调里',
          ev: '装配顺序单测',
        },
      },
      {
        ac: '1.9',
        settle: {
          met: true,
          text: '骨架层根组件是骨架层中唯一引用页面装配的文件',
          ev: 'import 边界 lint',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-07 10:05:25', '结算：2/2 判据通过'],
    ],
  },
  {
    id: '1.5',
    title: '骨架：诊断 emit 点',
    status: 'completed',
    dur: '5m',
    container: 'forge · M1 执行容器',
    sess: 'sess-joint',
    acs: ['1.8'],
    criteria: [
      {
        ac: '1.8',
        settle: {
          met: true,
          text: '注册成功与失败各一个诊断 emit 点，event 带 forge-workbench 前缀',
          ev: 'emit 断言单测',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-07 10:06:42', '结算：判据全部通过'],
    ],
  },
  {
    id: '3.1',
    title: '布局：顶栏唯一性与回退',
    status: 'blocked',
    container: 'forge · M1 执行容器',
    sess: 'sess-ledger',
    acs: ['3.1', '3.2', '3.3'],
    criteria: [
      {
        ac: '3.1',
        settle: {
          met: false,
          text: '顶栏横跨整页宽度，是全页唯一工具栏（紧凑顶栏布局）',
        },
      },
      {
        ac: '3.2',
        settle: {
          met: false,
          text: '顶栏标记同一文档内恰好一个；缺失或重复时宿主静默回退默认顶栏布局',
        },
      },
      { ac: '3.3', settle: { met: false, text: '顶栏不挂到框架文档之外' } },
    ],
    blocked:
      '重复标记的宿主回退形态需在真机 Desktop 复现，等待宿主侧测试位（blocked 于外部依赖）',
    blockedInfo: {
      reason:
        '顶栏重复标记的宿主回退形态只能在真机 Desktop 复现，当前 Desktop 不可中断，缺可用的测试位',
      kind: '新问题',
      action: '上浮主会话处置：申请 Desktop 测试位',
      result: '尚未解阻——等待宿主侧预放位测试位后继续',
    },
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-09 10:07:59', '首次结算 0/3 判据通过'],
      ['2026-12-10 10:08:16', '标记为已阻塞：等待宿主复现环境'],
    ],
  },
  {
    id: '3.2',
    title: '布局：主区占位与页内视图位',
    status: 'in_progress',
    container: 'forge · M1 执行容器',
    sess: 'sess-m1',
    acs: ['3.4', '3.5'],
    criteria: [
      { ac: '3.4', settle: null },
      { ac: '3.5', settle: null },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-10 10:09:33', '进行中 · 占位已具四态骨架'],
    ],
  },
  {
    id: '3.3',
    title: '布局：会话位定宽板',
    status: 'completed',
    dur: '6m',
    container: 'forge · M1 执行容器',
    sess: 'sess-m1',
    acs: ['3.6'],
    criteria: [
      {
        ac: '3.6',
        settle: {
          met: true,
          text: '会话位可开合，并排时为右侧定宽板，打开不遮挡主区',
          ev: '布局单测 + 人工走查',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-08 10:10:50', '结算：判据全部通过'],
    ],
  },
  {
    id: '3.4',
    title: '布局：容器宽度响应式判定',
    status: 'completed',
    dur: '11m',
    container: 'forge · M1 执行容器',
    sess: 'sess-tool',
    acs: ['3.9', '3.10', '3.11'],
    criteria: [
      {
        ac: '3.9',
        settle: {
          met: true,
          text: '容器宽度断言判定收敛为纯函数输入输出',
          aligned: null,
        },
      },
      {
        ac: '3.10',
        settle: {
          met: true,
          text: '容器宽度 ≥1440 为并排，<1440 为纵向堆叠且次要内容折叠',
          ev: '排布模式纯函数表驱动单测',
        },
      },
      {
        ac: '3.11',
        settle: {
          met: true,
          text: '折叠以 DOM 标记表达（data-collapsed），不依赖几何测量',
          ev: 'DOM 标记断言单测',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      [
        '2026-12-08 10:11:07',
        '结算：2/3 判据对齐并通过；第 1 条结算文本未对齐任何 AC → 计入不可对齐',
      ],
    ],
  },
  {
    id: '3.5',
    title: '布局：令牌约束落实',
    status: 'completed',
    dur: '8m',
    container: 'forge · M1 执行容器',
    sess: 'sess-lint',
    acs: ['3.12'],
    criteria: [
      {
        ac: '3.12',
        settle: {
          met: false,
          text: '样式只取 DESIGN.md 的令牌，主题随官方切换',
        },
      },
    ],
    tl: [
      ['2026-12-05 09:30:00', '创建任务'],
      ['2026-12-08 10:12:24', '首次结算未通过：发现 2 处样式裸值'],
      ['2026-12-09 10:13:41', '执行会话已结束（后续修复由 fix-1 承接）'],
    ],
  },
  {
    id: 'fix-1',
    title: '修复：清除样式裸值（对 3.5 的 fix）',
    status: 'completed',
    dur: '4m',
    fix: true,
    container: 'forge · M1 执行容器',
    sess: 'sess-tool',
    acs: ['3.12'],
    criteria: [
      {
        ac: '3.12',
        settle: {
          met: true,
          text: '样式只取 DESIGN.md 的令牌，主题随官方切换',
          ev: 'lint-tokens 通过',
        },
      },
    ],
    tl: [
      ['2026-12-09 10:14:58', '创建修复任务'],
      [
        '2026-12-09 10:15:15',
        '结算通过——AC 3.12 达成；3.5 的未通过按「或」聚合不翻回',
      ],
    ],
  },
]

/** M1 任务依赖边（TaskGraphEdge 同构：prerequisiteId 在上 → taskId 在下） */
export const TASK_EDGES: readonly {
  readonly prerequisiteId: string
  readonly taskId: string
}[] = [
  { prerequisiteId: '1.1', taskId: '1.2' },
  { prerequisiteId: '1.1', taskId: '1.3' },
  { prerequisiteId: '1.4', taskId: '1.3' },
  { prerequisiteId: '1.4', taskId: '1.5' },
  { prerequisiteId: '1.4', taskId: '3.3' },
  { prerequisiteId: '1.3', taskId: '3.1' },
  { prerequisiteId: '3.4', taskId: '3.1' },
  { prerequisiteId: '1.3', taskId: '3.2' },
  { prerequisiteId: '3.3', taskId: '3.2' },
  { prerequisiteId: '3.4', taskId: '3.5' },
  { prerequisiteId: '3.5', taskId: 'fix-1' },
]

export interface ProtoSpecExtra {
  readonly goals: readonly {
    readonly id: string
    readonly name: string
    readonly open: boolean
    readonly acs: readonly { readonly id: string; readonly text: string }[]
  }[]
  readonly tasks: readonly ProtoTask[]
  readonly edges: readonly {
    readonly prerequisiteId: string
    readonly taskId: string
  }[]
}

/** 其他 Spec 的样例任务（用于从 Spec 列表点「任务」按钮打开弹窗预览） */
export const SPEC_EXTRA_DATA: Readonly<Record<string, ProtoSpecExtra>> = {
  'forge-workbench-panorama': {
    goals: [
      {
        id: 'G1',
        name: '项目概览三行与筛选',
        open: true,
        acs: [
          {
            id: '2.1',
            text: '主区三行：Roadmap 全景、Spec 列表｜需关注、缺陷',
          },
          { id: '2.2', text: '三块卡头统一状态多选与关键词搜索' },
        ],
      },
      {
        id: 'G2',
        name: 'Spec 详情三段',
        open: true,
        acs: [
          { id: '2.3', text: '基本信息八字段 + 关联文档目录树' },
          { id: '2.4', text: '目标与任务支持 AC 连线 / DAG / 泳道三视图' },
        ],
      },
    ],
    tasks: [
      {
        id: 'm2-1',
        title: '概览：三行网格与卡头筛选件',
        status: 'completed',
        dur: '14m',
        container: 'forge-workbench-panorama',
        sess: 'sess-m1',
        acs: ['2.1', '2.2'],
        criteria: [
          {
            ac: '2.1',
            settle: {
              met: true,
              text: '主区三行：Roadmap 全景、Spec 列表｜需关注、缺陷',
              ev: '独立壳 Playwright 通过',
            },
          },
        ],
        tl: [
          ['2026-12-11 09:00:00', '创建任务'],
          ['2026-12-11 10:15:00', '结算通过'],
        ],
      },
      {
        id: 'm2-2',
        title: '详情：基本信息卡与关联文档树',
        status: 'completed',
        dur: '10m',
        container: 'forge-workbench-panorama',
        sess: 'sess-m1',
        acs: ['2.3'],
        criteria: [
          {
            ac: '2.3',
            settle: {
              met: true,
              text: '基本信息八字段 + 关联文档目录树',
              ev: '组件单测通过',
            },
          },
        ],
        tl: [
          ['2026-12-11 09:00:00', '创建任务'],
          ['2026-12-11 11:20:00', '结算通过'],
        ],
      },
      {
        id: 'm2-3',
        title: '详情：目标与任务三视图（AC 连线/DAG/泳道）',
        status: 'in_progress',
        container: 'forge-workbench-panorama',
        sess: 'sess-m1',
        acs: ['2.4'],
        criteria: [{ ac: '2.4', settle: null }],
        tl: [
          ['2026-12-11 09:00:00', '创建任务'],
          ['2026-12-12 14:30:00', '进行中 · 复用 dag-layout 与 swimColumnsOf'],
        ],
      },
      {
        id: 'm2-4',
        title: '缺陷：服务端按链根分页与统计聚合',
        status: 'pending',
        container: 'forge-workbench-panorama',
        sess: 'sess-tool',
        acs: ['2.2'],
        criteria: [{ ac: '2.2', settle: null }],
        tl: [['2026-12-11 09:00:00', '创建任务']],
      },
    ],
    edges: [
      { prerequisiteId: 'm2-1', taskId: 'm2-3' },
      { prerequisiteId: 'm2-2', taskId: 'm2-3' },
      { prerequisiteId: 'm2-1', taskId: 'm2-4' },
    ],
  },
}

export const SPEC_META = {
  slug: 'forge-workbench-business-page',
  title: 'Forge 工作台 M1：整页承载（骨架与布局样式）',
  st: 'in_progress',
  tiers: 'ui · function',
  roadmap: 'forge-workbench',
  milestone: 'M1 整页承载',
  docRel: 'spec.md',
  docFull: '.forge/specs/forge-workbench-business-page/spec.md',
  createdAt: '2026-12-01',
  updatedAt: '2026-12-10',
} as const

export interface ProtoDoc {
  readonly key: string
  readonly type: string
  readonly name: string
  readonly rel: string
  readonly full: string
  readonly missing: boolean
}

export const SPEC_DOCS: readonly ProtoDoc[] = [
  {
    key: 'spec',
    type: '正文',
    name: '正文 spec.md',
    rel: 'spec.md',
    full: '.forge/specs/forge-workbench-business-page/spec.md',
    missing: false,
  },
  {
    key: 'design',
    type: '设计',
    name: '设计 design.md',
    rel: 'design/design.md',
    full: '.forge/specs/forge-workbench-business-page/design/design.md',
    missing: false,
  },
  {
    key: 'layout',
    type: '设计',
    name: '布局取舍 layout-options.md',
    rel: 'design/layout-options.md',
    full: '.forge/specs/forge-workbench-business-page/design/layout-options.md',
    missing: false,
  },
  {
    key: 'wireframe',
    type: '设计',
    name: '线框 wireframe.md',
    rel: 'design/wireframe.md',
    full: '.forge/specs/forge-workbench-business-page/design/wireframe.md',
    missing: true,
  },
  {
    key: 'uiusage',
    type: '设计',
    name: 'UI 用法 ui-usage.md',
    rel: 'design/ui-usage.md',
    full: '.forge/specs/forge-workbench-business-page/design/ui-usage.md',
    missing: false,
  },
  {
    key: 'proto',
    type: '原型',
    name: '原型 prototype/index.html',
    rel: 'design/prototype/index.html',
    full: '.forge/specs/forge-workbench-business-page/design/prototype/index.html',
    missing: false,
  },
  {
    key: 'walkthrough',
    type: '走查',
    name: '走查记录 walkthrough/2026-12-12-impl-walkthrough.md',
    rel: 'walkthrough/2026-12-12-impl-walkthrough.md',
    full: '.forge/specs/forge-workbench-business-page/walkthrough/2026-12-12-impl-walkthrough.md',
    missing: false,
  },
]

/** 原型详情页 AC 列（原型 SHOW_GOALS = ["G1","G3"]——连线视图只画开放 Goal） */
export const SHOW_GOALS = ['G1', 'G3'] as const

/** 原型检查点（复盘卡段三——台账 marks） */
export const PROTO_CHECKPOINTS: readonly {
  readonly k: string
  readonly t: string
  readonly d: string
  readonly desc: string
  readonly ok: boolean
}[] = [
  {
    k: 'first-pass-complete',
    t: '首过完成',
    d: '2026-12-08 16:42:10',
    desc: '首轮结算完成',
    ok: true,
  },
  {
    k: 'retro-done',
    t: '复盘完成',
    d: '2026-12-10 11:20:05',
    desc: '复盘产出修复任务 fix-1',
    ok: true,
  },
  {
    k: 'review-wave-1',
    t: '评审波 1',
    d: '2026-12-12 15:03:48',
    desc: '边界禁令与契约测试过评',
    ok: true,
  },
  {
    k: 'review-wave-2',
    t: '评审波 2',
    d: '2026-12-14 10:26:31',
    desc: '顶栏唯一性问项复核通过',
    ok: true,
  },
  {
    k: 'stabilized',
    t: '稳定',
    d: '',
    desc: '待已阻塞任务 3.1 解阻后到达',
    ok: false,
  },
  { k: 'merged', t: '合并', d: '', desc: '未到达', ok: false },
  { k: 'derived-to-child', t: '派生子项', d: '', desc: '未到达', ok: false },
]

/** 复盘四项硬指标（原型手写值——与时间线数据同源口径的手工聚合结果） */
export const PROTO_METRICS = {
  firstPassRate: 0.71,
  reworkRatio: 0.4,
  reviewWaves: 2,
  fixDensity: 0.14,
} as const
