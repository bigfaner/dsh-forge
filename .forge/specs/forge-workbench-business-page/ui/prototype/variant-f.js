"use strict";
/* 方案 F · 融合版：上=研发活动顺次线（六列流程道）；下左=五层树脊（Roadmap▸迭代▸提案▸文档/任务）；
   下右=详读（文档阅读态）+ 执行（列表/DAG/泳道/看板）。
   联动：state.prop 变化 → 树展开定位 + 顺次线卡描边 + 详读/执行刷新；window.onProjectChange = 全区重渲。 */

/* ── 工具 ── */
const escF = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const VF_TST = { in_progress: ["进行", "acc"], blocked: ["阻塞", "err"], completed: ["完成", "ok"], pending: ["待办", ""] };
const vfStDot = (st) => ({ in_progress: "acc", blocked: "err", completed: "ok" })[st] || "idle";
const vfAcFrac = (ac) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(ac || ""); return m ? +m[1] / +m[2] : 0; };
const AC_MARK_F = { ok: '<span class="ac-m ok">✓</span>', no: '<span class="ac-m no">✗</span>', na: '<span class="ac-m na">·</span>' };
const gateRowF = (label, v) => `<span class="gate-pill ${v ? "ok" : "err"}">${label} ${v ? "✓" : "✗"}</span>`;

/* ── 本地硬编码数据（借鉴 variant-b 数据面，逐字复用） ── */
const VF_DOC_TI = { proposal: "提案文档", "prd-spec": "PRD 规格", "user-stories": "用户故事", "ui-functions": "UI 功能清单", "tech-design": "技术设计" };
const VF_FE_DOCS = [
  { id: "prd-spec", ti: "PRD 规格", on: (pr) => pr.chain.prd === "done" },
  { id: "user-stories", ti: "用户故事", on: (pr) => pr.chain.prd === "done" },
  { id: "ui-functions", ti: "UI 功能清单", on: (pr) => pr.chain.prd === "done" },
  { id: "tech-design", ti: "技术设计", on: (pr) => pr.chain.tech === "done" },
];
const VF_REJECT = {
  "mobile-pluginize": "否决说明：mobile 端随核迁移依赖 host 内核稳定性窗口，待 v1 插件化线收口后再评估；当前双线并行会扩大回归面，且 mobile 侧 forge-stream 镜像尚无稳定契约。",
};
const VF_DOC_TEXT = {
  "forge-pluginization:proposal": {
    fm: [["created", "2026-09-12"], ["author", "交付负责人"], ["status", "已接受"], ["intent", "new-feature"]],
    sections: [
      { h: "需求", p: [
        "dsh-forge 当前以独立产品形态存在，装配缝散落在宿主代码里，任何一次上游 @deepseek-ai/* 升级都会引发大范围回归；插件化后各能力域独立发版，回归面收敛到单个插件包。",
        "证据：近两个迭代内 3 次 host 侧连锁回归（其中 bug f9a23367 的 ACL 授权传播问题直接阻塞发送链路）均源于装配代码与宿主代码同仓耦合；官方 dsh 已提供 loader / plugin-manager / 服务键等完整插件机械。",
        "紧迫性：市场上架窗口定在 v2 生态线 Q1，插件化是上架前置条件——不迁移则无法以插件形态分发，也无法兑现「面向一切 dsh 规范应用」的可移植性承诺。",
      ] },
      { h: "方案", ul: [
        "宿主只做 wiring：通道注册 / service provide / Face 注入，零业务面板代码",
        "装配缝全部归插件包（packages/plugins/*），插件面向一切满足 dsh 规范的应用",
        "服务面经 Schemastery Config 声明，运行期存在性检查承担 fail-soft",
        "forge 状态库四域（提案/特性/任务/缺陷）经管线工具挂接，不发明平行注入机制",
      ], p: ["装配流程：插件安装 → loader 装载 → ctx 服务键注册 → workbench 面板注册骨架发现并渲染。全程只走官方留出的合法缝。"] },
      { h: "改动影响范围", inout: [
        ["packages/plugins/* 装配缝迁移", "宿主侧面板业务代码", "forge-api 服务面声明", "worktree ↔ 工作区映射服务", "安装通道全周期取证探针"],
        ["官方会话/工作区/发送链机械（只插孔不改制）", "mobile 端随核迁移（待 v1 收口后评估）", "conversation 聊天界面（宿主节点渲染，零复制）"],
      ] },
      { h: "风险", ol: [
        { t: "官方插件机械语义误读（声明方式/生命周期/并发语义）", m: "候选机制先读源码穷尽弄懂再裁定。" },
        { t: "外部依赖装配面 fake 测试全绿但真机失败", m: "结算门 = 真机端到端取证。" },
        { t: "插件间装配缝漂移（各自为政）", m: "插件可移植性判据入评审门。" },
      ] },
      { h: "验收", ol: [
        "插件包在干净 dsh 应用中安装 → 启用 → 面板加载一次跑通",
        "宿主仓库内零面板业务代码残留（grep 断言）",
        "错误路径全部经 emitDiag 可观测，无静默失败",
        "四质量门（compile/fmt/lint/test）全绿后原子提交",
      ] },
    ],
  },
  "plugin-installer-probe:proposal": {
    fm: [["created", "2026-09-20"], ["author", "交付负责人"], ["status", "已接受"], ["intent", "spike"]],
    sections: [
      { h: "需求", p: ["插件安装通道缺乏端到端取证：pack 产物是否完整、install 是否可重入、enable/reload 后面板是否恢复，均无自动化证据。"] },
      { h: "方案", ul: ["pnpm pack 产物文件清单快照比对", "本地 .tgz 安装探针：install → enable → reload", "失败路径 emitDiag 埋点并归档 walkthrough"] },
      { h: "验收", ol: ["探针一次跑通装配链", "失败路径日志可观测且归档", "产物清单快照入仓"] },
    ],
  },
  "forge-workbench-ui:proposal": {
    fm: [["created", "2026-10-08"], ["author", "交付负责人"], ["status", "评审中"], ["intent", "new-feature"]],
    sections: [
      { h: "需求", p: ["forge 业务面板目前与宿主 shell 耦合展示，需要在插件化后作为面板注册进 workbench，并保证 conversation 由宿主节点渲染、业务页零复制聊天界面。"] },
      { h: "方案", ul: ["面板注册参数（title/icon/slot）与 layout 裁定对齐官方", "conversation 浮层适配：宿主注入、业务页透传", "完全对齐官方 dsh 逻辑，复用官方组件不自造"] },
    ],
  },
  "market-acceptance:proposal": {
    fm: [["created", "2026-10-15"], ["author", "交付负责人"], ["status", "草稿"], ["intent", "new-feature"]],
    sections: [
      { h: "需求", p: ["市场上架前需要一份可执行的验收矩阵：质量门序列 + 真机取证清单。"] },
      { h: "验收", ol: ["验收矩阵生成并可勾选追踪", "可移植性判据逐条核销留证"] },
    ],
  },
  "spike-feasibility:proposal": {
    fm: [["created", "2026-09-05"], ["author", "交付负责人"], ["status", "已接受"], ["intent", "spike"]],
    sections: [
      { h: "需求", p: ["插件化动工前先验证装配链可行性：探针脚本一次跑通官方 loader + 服务键注册 + 面板渲染。"] },
      { h: "方案", ul: ["最小探针脚本走官方缝装配", "失败即停并输出诊断日志"] },
    ],
  },
  "mobile-pluginize:proposal": {
    fm: [["created", "2026-10-01"], ["author", "交付负责人"], ["status", "已否决"], ["intent", "new-feature"]],
    sections: [{ h: "否决说明", p: [VF_REJECT["mobile-pluginize"]] }],
  },
  "forge-pluginization:prd-spec": {
    fm: [["created", "2026-09-14"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "prd-spec"]],
    sections: [
      { h: "目标（量化）", ul: ["宿主仓面板业务代码 → 0 处（grep 断言）", "插件包独立发版回归面 → 单包（≤ 3 文件）", "面板加载 P95 → ≤ 1.5s（真机取证）", "错误路径可观测率 → 100%"] },
      { h: "范围", inout: [["面板注册骨架与 layout 参数", "forge-api 服务面与五通道", "worktree ↔ 工作区映射", "安装探针与取证归档"], ["官方会话/发送链改制", "mobile 端迁移", "自造 UI 组件库"]] },
      { h: "功能规格", table: { cols: ["功能", "输入", "输出", "风险"], rows: [
        ["面板注册", "title/icon/slot 参数", "workbench 内渲染面板", "高"],
        ["服务面声明", "Schemastery Config", "ctx 具名服务 + fail-soft", "中"],
        ["工作区映射", "worktree 路径", "工作区 id 双向映射", "高"],
        ["安装取证", "pack 产物", "快照比对 + 诊断日志", "中"],
      ] } },
    ],
  },
  "forge-pluginization:ui-functions": {
    fm: [["created", "2026-09-18"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "ui-functions"]],
    sections: [
      { h: "导航架构要点", ul: ["左：自持侧栏（项目手风琴 + 会话按项目组织），无视图 tab", "中：单项目主区，布局由面板注册参数决定", "右：conversation 由宿主节点渲染，业务页零复制"] },
      { h: "线框（融合版 · 树脊 + 链画布 + 详读执行区）", pre:
"┌ 侧栏 ┐ ┌────────────── 主区 ──────────────┐ ┌ conv ┐\n│▶项目 │ │ 顶栏：项目·线chips·KPI·新建会话  │ │对话  │\n│ ·会话│ │ ┌ 顺次线：想法→评审→PRD→设计→实施→验收┐ │ │轨迹  │\n│ +新  │ │ └──────── 横向六列流程道 ────────┘ │ │上下文│\n│      │ │ ┌树脊┐┌──详读──┐┌──执行──┐       │ │      │\n│      │ │ │Rm▸ ││文档阅读 ││列表/DAG │       │ │ │发送  │\n│      │ │ │Ph▸ ││分节正文 ││泳道/看板│       │ │ │      │\n│      │ │ │提案▸││AC/门   ││任务流转 │       │ │ │      │\n│      │ │ └───┘└────────┘└────────┘       │ │      │\n└──────┘ └──────────────────────────────────┘ └──────┘" },
    ],
  },
  "forge-pluginization:tech-design": {
    fm: [["created", "2026-09-22"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "tech-design"]],
    sections: [
      { h: "模块清单", ul: [
        "panel-registry：面板注册骨架（title/icon/slot 参数 + 生命周期）",
        "forge-api：服务面声明 + /api/forge/* 本机五通道",
        "worktree-mapper：worktree 路径 ↔ 工作区 id 双向映射",
        "installer-probe：pack → install → enable → reload 取证",
      ] },
      { h: "关键决策", table: { cols: ["决策", "取舍", "代价"], rows: [
        ["只插孔不改制", "拦截只走官方合法缝（slot/inject/adopt）", "承重假设须源码核销"],
        ["具名服务优先", "type-only import 官方包保留类型安全", "运行期存在性检查承担 fail-soft"],
        ["插件域装配缝", "编排逻辑归插件包，宿主只 wiring", "插件须自带装配测试"],
      ] } },
    ],
  },
  "forge-pluginization:user-stories": {
    fm: [["created", "2026-09-16"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "user-stories"]],
    sections: [
      { h: "故事", ul: [
        "作为插件作者，我可以把 forge 面板装进任意 dsh 规范应用，而不改宿主代码",
        "作为宿主维护者，我只做 wiring（通道/服务/Face 注入），不复制业务面板",
        "作为交付负责人，我可以在树脊逐层下钻 Roadmap→提案→文档→任务并详读任一节点",
      ] },
    ],
  },
};
const VF_TASK_DESC = {
  "T-07": "目标：打通 core 服务端入口，服务面经 ctx 注入且可被宿主发现。范围限于 Schemastery Config 声明与注入装配；边界：不动面板渲染与通道路由（T-09/T-13 各自负责）。",
  "T-08": "目标：建立 worktree 路径与工作区 id 的双向映射服务。范围含 WYSIWYG 选中即归属与 host 重启重建；边界：不处理创建竞速之外的会话路由。",
  "T-09": "目标：落地 workbench 面板注册骨架。范围含注册参数 schema、layout 槽位与生命周期；边界：多面板仲裁策略本期裁定为不做（na）。",
  "T-11": "目标：修复目录选择器取消后残留的可继承 ACE 授权回归。范围含复现与预铸时序修复；边界：不涉及授权模型本身。",
  "T-13": "目标：实现 /api/forge/* 本机接口五通道路由与 allowlist。范围含错误路径 emitDiag 埋点；边界：不做远程通道。",
  "T-14": "目标：声明 peerDependencies 精确 pin 范围并经安装探针校验。范围含发布清单与 bump 纪律文档。",
  "T-15": "目标：裁定面板注册参数（title/icon/slot）与 layout 冲突仲裁策略。范围限参数裁定；仲裁落地延后。",
  "T-05": "目标：pnpm pack 产物文件清单快照比对与一致性校验。范围含缺文件 fail-fast 与探针输出归档。",
  "T-01": "目标：最小探针脚本一次跑通装配链。范围限可行性验证，失败即停输出诊断日志。",
};
const VF_DEPS = { "T-08": ["T-07"], "T-09": ["T-07"], "T-13": ["T-07"], "T-14": ["T-13"], "T-15": ["T-09"] };
const VF_TASK_AC = {
  "T-07": [
    { t: "服务入口经 ctx 注入且可被宿主发现", s: "ok" },
    { t: "Schemastery Config 声明字段全覆盖", s: "ok" },
    { t: "配置缺省时 fail-soft 不抛错", s: "ok" },
    { t: "契约测试：注入即注册面板", s: "no" },
    { t: "契约测试：卸载即反注册", s: "na" },
  ],
  "T-08": [
    { t: "worktree 路径 ↔ 工作区 id 双向映射", s: "no" },
    { t: "WYSIWYG：选中即归属，无中间态", s: "no" },
    { t: "host 重启后映射重建", s: "no" },
    { t: "并发创建竞速单写者保证", s: "no" },
  ],
  "T-09": [
    { t: "面板注册参数 schema 定义", s: "no" },
    { t: "layout 槽位裁定与官方对齐", s: "no" },
    { t: "注册/反注册生命周期", s: "no" },
    { t: "多面板并存布局回归", s: "no" },
    { t: "窄容器响应式", s: "no" },
    { t: "暗色主题令牌全覆盖", s: "no" },
  ],
  "T-11": [
    { t: "复现：满树目录授权触发传播", s: "ok" },
    { t: "预铸时序 + 幂等短路修复", s: "no" },
    { t: "超时上界回归测试", s: "no" },
  ],
  "T-13": [
    { t: "五通道路由与 allowlist", s: "ok" },
    { t: "错误路径 emitDiag 埋点", s: "ok" },
    { t: "通道契约测试", s: "no" },
  ],
  "T-14": [
    { t: "peerDependencies 精确 pin 范围声明", s: "ok" },
    { t: "安装探针校验 ERESOLVE 场景", s: "ok" },
    { t: "发布清单与 bump 纪律文档", s: "ok" },
  ],
  "T-05": [
    { t: "pack 产物文件清单快照比对", s: "ok" },
    { t: "入口/导出与 package.json 一致性", s: "ok" },
    { t: "缺文件 fail-fast", s: "ok" },
    { t: "探针输出归档 walkthrough", s: "ok" },
  ],
  "T-15": [
    { t: "注册参数（title/icon/slot）裁定", s: "no" },
    { t: "layout 冲突仲裁策略", s: "na" },
  ],
  "T-01": [
    { t: "探针脚本一次跑通装配链", s: "ok" },
    { t: "失败路径日志可观测", s: "ok" },
  ],
};
const VF_TASK_GATES = {
  "T-07": { c: true, f: true, l: true, t: false },
  "T-11": { c: true, f: true, l: true, t: false, block: "阻塞原因：可继承 ACE 授权 NTFS 全子树传播（bug f9a23367 判例），等预铸时序修复落地后复跑。" },
  "T-13": { c: true, f: true, l: true, t: true },
  "T-14": { c: true, f: true, l: true, t: true },
  "T-15": { c: true, f: true, l: true, t: true },
};
const VF_BUG_TEXT = {
  f9a23367: { bug: "对目录做可继承 ACE 授权（icacls /grant (OI)(CI)）时，NTFS 触发全子树物化传播，满树目录分钟级独占 1 核，阻塞会话发送链路。", trigger: "在已有大量子文件的目录上执行可继承 ACE 授权，随后立即发送消息。", expected: "授权传播不阻塞发送链路，或传播被预铸时序规避。", actual: "发送链路被独占核拖挂，直至传播完成才恢复。" },
  "open-1": { bug: "官方 peer 包预发布范围声明与本地安装并存时触发 ERESOLVE。", trigger: "pnpm 安装同时声明 @deepseek-ai/* 预发布范围与本地 .tgz。", expected: "依赖解析按 peer 范围精确 pin 通过。", actual: "pnpm 报 ERESOLVE，安装中止（待复现）。" },
  "open-2": { bug: "窄容器（<900px）下 conversation 浮层遮挡主区格头。", trigger: "容器缩至 900px 以下并展开 conversation 浮层。", expected: "浮层悬浮于内容之上，不遮挡格头操作。", actual: "格头被浮层覆盖，无法点击。" },
  a50db966: { bug: "换线链接点击后经过空态分支导致闪屏一次。", trigger: "在换线链接上快速连续点击两次。", expected: "直接切换到目标线，无中间空态渲染。", actual: "先渲染空态再切目标线，肉眼可见闪屏。" },
  "open-3": { bug: "暗色主题下 sdot warn 状态点与背景对比度不足（< 3:1）。", trigger: "切换暗色主题查看含 warn 状态点的行。", expected: "对比度 ≥ 3:1（WCAG AA 图形要求）。", actual: "实测约 2.1:1，状态点难以辨认。" },
};
const VF_JOURNEY_STEPS = {
  "安装→启用→面板加载": [
    { g: "干净 dsh 应用 + 插件 .tgz 产物就绪", w: "安装插件并启用", t: "面板出现在 workbench 且可交互" },
    { g: "插件已启用", w: "重启宿主", t: "面板自动恢复注册，无需手动启用" },
    { g: "插件已启用", w: "禁用并卸载插件", t: "面板反注册且无残留节点" },
  ],
  "worktree 归属 WYSIWYG": [
    { g: "多 worktree 项目已注册", w: "选中 feat 分支 worktree 并新建会话", t: "会话出生即归属所选树，无中间态" },
    { g: "会话已归属 feat 树", w: "host 重启后查看归属", t: "映射重建，归属不变" },
    { g: "两个 worktree 并发创建会话", w: "同时提交创建请求", t: "单写者保证下各自归属正确" },
  ],
  "本地 .tgz 安装重启": [
    { g: "插件已 pnpm pack 产出 .tgz", w: "本地安装 .tgz 并重启", t: "插件装载成功且面板可用" },
    { g: ".tgz 缺入口文件", w: "执行安装探针", t: "fail-fast 报缺文件并输出诊断日志" },
  ],
  "模式切换会话筛选": [
    { g: "当前项目含多 worktree 会话", w: "切换 worktree 筛选模式", t: "会话列表只显示所选树会话" },
    { g: "筛选生效中", w: "新建会话", t: "新会话进入当前筛选视图" },
  ],
};

/* 任务四门与 AC（缺省按状态推导） */
function gatesOfF(t) {
  if (VF_TASK_GATES[t.id]) return VF_TASK_GATES[t.id];
  if (t.st === "completed") return { c: true, f: true, l: true, t: true };
  return { c: false, f: false, l: false, t: false };
}
function acListF(t) {
  if (VF_TASK_AC[t.id]) return VF_TASK_AC[t.id];
  const m = /(\d+)\s*\/\s*(\d+)/.exec(t.ac || "");
  const [n, tot] = m ? [+m[1], +m[2]] : [0, 0];
  return Array.from({ length: tot }, (_, i) => ({ t: `验收标准 ${i + 1}`, s: i < n ? "ok" : "no" }));
}

/* ── 聚合器 ── */
function vfProjTasks(p) { return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm: r }))))); }
function vfProjBugs(p) {
  const fromProps = p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.bugs.map((b) => ({ b, pr, ph, rm: r })))));
  return [...fromProps, ...(p.projectBugs || []).map((b) => ({ b, pr: null, ph: null, rm: null }))];
}
function vfProjJourneys(p) { return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tests.journeys.map((j) => ({ j, pr, ph, rm: r }))))); }

/* ── 状态（会话内存态） ── */
const vf = { sel: null, execView: "list", execScope: "prop", treeHidden: false, dlgTab: "doc" };
const vfCollapsed = new Set(); /* 收起的树节点 key（稳定 key 模式） */

/* ── 顺次线：列定义与提案→列映射（照 variant-c 规则） ── */
const VF_COLS = [
  { key: "idea", nm: "想法/草稿" },
  { key: "review", nm: "提案评审" },
  { key: "prd", nm: "PRD" },
  { key: "tech", nm: "技术设计" },
  { key: "tasks", nm: "任务实施" },
  { key: "ac", nm: "验收交付" },
];
const vfTasksDone = (pr) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(pr.chain.tasks); return !!m && +m[1] >= +m[2]; };
function vfPropCol(pr) {
  if (pr.st === "已否决") return "review";
  if (pr.st === "草稿") return "idea";
  if (pr.st === "评审中") return "review";
  if (pr.chain.ac === "已验收") return "ac";
  if (pr.chain.tasks !== "—" && !vfTasksDone(pr)) return "tasks";
  if (pr.chain.prd !== "done") return "prd";
  if (pr.chain.tech !== "done") return "tech";
  return "tasks";
}
const VF_COL_DONE = {
  idea: () => false,
  review: (pr) => pr.st === "已接受" || pr.st === "评审中",
  prd: (pr) => pr.chain.prd === "done",
  tech: (pr) => pr.chain.tech === "done",
  tasks: (pr) => vfTasksDone(pr),
  ac: (pr) => pr.chain.ac === "已验收",
};
function vfColProg(pr, col) {
  switch (col) {
    case "idea": return "待提交评审";
    case "review": return pr.st === "已否决" ? "链路停在提案节点" : "评审中";
    case "prd": return pr.chain.prd === "cur" ? "PRD 撰写中" : "PRD 未完";
    case "tech": return pr.chain.tech === "cur" ? "技术设计中" : "设计未开";
    case "tasks": return `任务 ${pr.chain.tasks}`;
    case "ac": return "已验收 ✓";
  }
  return "";
}

/* ── 阅读态分节渲染 ── */
function vfSection(s) {
  let body = "";
  if (s.p) body += s.p.map((x) => `<p class="rd-p">${x}</p>`).join("");
  if (s.ul) body += `<ul class="rd-ul">${s.ul.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  if (s.ol) body += `<ol class="rd-ol">${s.ol.map((x) => (typeof x === "string" ? `<li>${x}</li>` : `<li>${x.t}${x.m ? `<span class="rd-m">——${x.m}</span>` : ""}</li>`)).join("")}</ol>`;
  if (s.inout) body += `<div class="rd-inout"><div class="rd-io-col"><div class="rd-io-t ok">纳入</div>${s.inout[0].map((x) => `<div class="rd-li">· ${x}</div>`).join("")}</div><div class="rd-io-col"><div class="rd-io-t err">排除</div>${s.inout[1].map((x) => `<div class="rd-li">· ${x}</div>`).join("")}</div></div>`;
  if (s.table) body += `<table class="rd-table"><thead><tr>${s.table.cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if (s.pre) body += `<pre class="rd-pre">${escF(s.pre)}</pre>`;
  return `<div class="rd-sec"><div class="rd-h">${s.h}</div>${body}</div>`;
}
const vfFm = (fm) => `<div class="rd-fm">${fm.map(([k, v]) => `<span class="k">${k}</span><span class="v">${v}</span>`).join("")}</div>`;

/* ── 顶栏 ── */
function renderTopF() {
  const p = curProject(), rm = curRoadmap();
  const props = allProps(p);
  const tasks = vfProjTasks(p);
  const bugs = vfProjBugs(p);
  const openBugs = bugs.filter((x) => x.b.stc === "err").length;
  const active = props.filter((pr) => pr.st !== "草稿" && pr.st !== "已否决" && pr.chain.ac !== "已验收").length;
  const accepted = props.filter((pr) => pr.chain.ac === "已验收").length;
  const unfinished = tasks.filter((x) => x.t.st !== "completed").length;
  $("#vfTop").innerHTML = `
    <span class="proj">${escF(p.name)}</span>
    <span class="rm-row">${p.roadmaps.map((r) => `<button class="rm-chip${r.id === rm.id ? " active" : ""}" data-rm="${r.id}">${escF(r.name)}</button>`).join("")}</span>
    <span class="kpis">
      <span class="vf-kpi">活跃提案 <b>${active}</b></span>
      <span class="vf-kpi">未完成任务 <b>${unfinished}</b></span>
      <span class="vf-kpi${openBugs ? " err" : ""}">开放缺陷 <b>${openBugs}</b></span>
      <span class="vf-kpi">已验收 <b>${accepted}</b></span>
    </span>
    <span class="grow"></span>
    <button class="btn ghost sm" id="vfTreeToggle" title="折叠/展开树脊">${vf.treeHidden ? "◨ 树脊" : "◧ 树脊"}</button>
    <button class="btn info sm new-session-cta">在此工作区新建会话</button>`;
  $$("#vfTop .rm-chip").forEach((c) => c.addEventListener("click", () => {
    state.roadmap = c.dataset.rm;
    renderTopF(); renderFlowF(); renderTreeF(); renderExecF();
  }));
  $("#vfTreeToggle").addEventListener("click", () => {
    vf.treeHidden = !vf.treeHidden;
    $("#vfTree").classList.toggle("hidden", vf.treeHidden);
    renderTopF();
  });
}

/* ── 上区：顺次线 ── */
function renderFlowF() {
  const rm = curRoadmap();
  const live = rm.phases.flatMap((ph) => ph.proposals.filter((pr) => pr.st !== "已否决").map((pr) => ({ pr, ph })));
  const rejected = rm.phases.flatMap((ph) => ph.proposals.filter((pr) => pr.st === "已否决").map((pr) => ({ pr, ph })));
  $("#vfFlow").innerHTML = `<div class="vf-cols">
    ${VF_COLS.map((c, ci) => {
      const items = ci === 1 ? [...live.filter((x) => vfPropCol(x.pr) === c.key), ...rejected] : live.filter((x) => vfPropCol(x.pr) === c.key);
      const doneN = live.filter((x) => VF_COL_DONE[c.key](x.pr)).length;
      const pct = live.length ? Math.round((doneN / live.length) * 100) : 0;
      const emptyTxt = { idea: "＋ 新想法", review: "无待评审提案", prd: "PRD 队列空闲", tech: "设计队列空闲", tasks: "无实施中任务", ac: "尚无验收交付" }[c.key];
      return `
      <div class="vf-colwrap">
        ${ci > 0 ? `<div class="vf-arrow">→</div>` : ""}
        <div class="vf-col">
          <div class="vf-col-h">
            <span class="t">${c.nm}<span class="n">${items.length}</span></span>
            <div class="bar"><i style="width:${pct}%"></i></div>
          </div>
          <div class="vf-col-body">
            ${items.length ? items.map(({ pr, ph }) => `
              <div class="vf-card${pr.slug === state.prop ? " sel" : ""}${pr.st === "已否决" ? " rejected" : ""}" data-prop="${pr.slug}" title="${pr.st === "已否决" ? "已否决提案（沉评审列尾）" : escF(pr.ti)}">
                <button class="vx" data-dlg="${pr.slug}" title="dialog 详读">⤢</button>
                <div class="h"><span class="sdot ${pr.stc}"></span><span class="ti">${escF(pr.ti)}</span></div>
                <span class="slug">${pr.slug}</span>
                <div class="own"><span class="tag acc">${escF(rm.name)} · ${escF(ph.no)} ${escF(ph.name)}</span></div>
                <span class="prog">${escF(vfColProg(pr, c.key))}</span>
              </div>`).join("") : `<div class="vf-empty">${emptyTxt}</div>`}
          </div>
        </div>
      </div>`;
    }).join("")}
  </div>`;
  $$("#vfFlow .vf-card").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest(".vx")) return;
    selectPropF(el.dataset.prop);
  }));
  $$("#vfFlow .vx").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const hit = findProp(b.dataset.dlg);
    if (hit) openPropDlgF(hit);
  }));
}

/* ── 中区：五层树脊 ── */
function vfRow({ depth, key, open, icon, id, lbl, meta, tag, active, children, dim = false }) {
  const html = `<div class="vf-row lv${depth}${active ? " active" : ""}${dim ? " dim" : ""}" data-key="${key}" style="padding-left:${4 + depth * 13}px">
    <span class="chev">${children ? (open ? "▾" : "▸") : ""}</span>
    ${icon ?? ""}${id ? `<span class="id">${id}</span>` : ""}
    <span class="lbl">${lbl}</span>
    ${meta ? `<span class="meta">${meta}</span>` : ""}${tag ?? ""}
  </div>`;
  const kids = children && children.length ? `<div class="vf-kids${open ? "" : " closed"}" data-for="${key}">${children.join("")}</div>` : "";
  return html + kids;
}
function renderTreeF() {
  const p = curProject();
  const rmHTML = p.roadmaps.map((rm) => {
    const phHTML = rm.phases.map((ph) => {
      const prHTML = ph.proposals.map((pr) => {
        const accepted = pr.st === "已接受";
        const rejected = pr.st === "已否决";
        const propSel = state.prop === pr.slug;
        const propDoc = vfRow({ depth: 3, key: `doc:${pr.slug}:proposal`,
          icon: `<span class="dico">▤</span><span class="sdot ${pr.stc}"></span>`,
          lbl: "proposal.md", meta: "提案文档",
          active: vf.sel?.kind === "doc" && vf.sel.slug === pr.slug && vf.sel.doc === "proposal" });
        const fdChildren = accepted
          ? VF_FE_DOCS.map((d) => {
              const lit = d.on(pr);
              return vfRow({ depth: 4, key: `doc:${pr.slug}:${d.id}`, dim: !lit,
                icon: `<span class="dico">▤</span><span class="sdot ${lit ? "ok" : "idle"}"></span>`,
                lbl: `${d.id}.md`, meta: lit ? "已产出" : "未产出",
                active: vf.sel?.kind === "doc" && vf.sel.slug === pr.slug && vf.sel.doc === d.id });
            })
          : [vfRow({ depth: 4, key: `phn:${pr.slug}`, dim: true, icon: '<span class="dico">▤</span>', lbl: "未建链，accept 时自动创建" })];
        const fdGroup = vfRow({ depth: 3, key: `fd:${pr.slug}`, open: !vfCollapsed.has(`fd:${pr.slug}`),
          icon: '<span class="dico">▤</span>', lbl: "feature 文档",
          meta: accepted ? `${VF_FE_DOCS.filter((d) => d.on(pr)).length}/${VF_FE_DOCS.length}` : "未建链",
          children: fdChildren });
        const tChildren = pr.tasks.map((t) => vfRow({ depth: 4, key: `t:${pr.slug}:${t.id}`,
          id: t.id, lbl: t.ti, meta: `AC ${t.ac}`,
          tag: `<span class="tag ${VF_TST[t.st][1]}">${VF_TST[t.st][0]}</span>`,
          active: vf.sel?.kind === "task" && vf.sel.slug === pr.slug && vf.sel.tid === t.id }));
        const tkGroup = vfRow({ depth: 3, key: `tk:${pr.slug}`, open: !vfCollapsed.has(`tk:${pr.slug}`),
          lbl: "任务", meta: `${pr.tasks.length} 项`, children: tChildren });
        return vfRow({ depth: 2, key: `p:${pr.slug}`, open: !vfCollapsed.has(`p:${pr.slug}`),
          icon: `<span class="sdot ${pr.stc}"></span>`, lbl: rejected ? `${pr.ti}（已否决）` : pr.ti,
          meta: pr.chain.ac === "已验收" ? "✓验收" : `任务 ${pr.chain.tasks}`,
          active: propSel && (vf.sel?.slug === pr.slug), children: [propDoc, fdGroup, tkGroup] });
      });
      return vfRow({ depth: 1, key: `ph:${rm.id}:${ph.no}`, open: !vfCollapsed.has(`ph:${rm.id}:${ph.no}`),
        lbl: `${ph.no} ${ph.name}`, meta: ph.eta, children: prHTML });
    });
    return vfRow({ depth: 0, key: `rm:${rm.id}`, open: !vfCollapsed.has(`rm:${rm.id}`),
      lbl: rm.name, meta: `${rm.phases.reduce((n, ph) => n + ph.proposals.length, 0)} 提案`, children: phHTML });
  });
  $("#vfTree").innerHTML = `
    <div class="vf-tools"><button class="btn sm ghost" id="vfExpAll">全部展开</button><button class="btn sm ghost" id="vfColAll">全部收起</button></div>
    ${rmHTML.join("")}`;
  $("#vfExpAll").addEventListener("click", () => {
    for (const k of [...vfCollapsed]) vfCollapsed.delete(k);
    renderTreeF();
  });
  $("#vfColAll").addEventListener("click", () => {
    const p2 = curProject();
    for (const rm of p2.roadmaps) {
      vfCollapsed.add(`rm:${rm.id}`);
      for (const ph of rm.phases) {
        vfCollapsed.add(`ph:${rm.id}:${ph.no}`);
        for (const pr of ph.proposals) { vfCollapsed.add(`p:${pr.slug}`); vfCollapsed.add(`fd:${pr.slug}`); vfCollapsed.add(`tk:${pr.slug}`); }
      }
    }
    renderTreeF();
  });
}

/* 树点击：分组行 = 开合；提案行 = 选中提案 + 开合；叶子 = 选中 → 详读 */
function onTreeClickF(el) {
  const key = el.dataset.key;
  if (!key) return;
  if (key.startsWith("rm:") || key.startsWith("ph:") || key.startsWith("fd:") || key.startsWith("tk:")) {
    vfCollapsed.has(key) ? vfCollapsed.delete(key) : vfCollapsed.add(key);
    renderTreeF();
    return;
  }
  if (key.startsWith("p:")) {
    selectPropF(key.slice(2));
    return;
  }
  if (key.startsWith("phn:")) return;
  if (key.startsWith("doc:")) {
    const [, slug, doc] = key.split(":");
    vf.sel = { kind: "doc", slug, doc };
    state.prop = slug; /* 联动：顺次线高亮跟随（不重定位树，避免打断当前开合） */
    renderFlowF(); renderTreeF(); renderReaderF();
    return;
  }
  if (key.startsWith("t:")) {
    const [, slug, ...tid] = key.split(":");
    vf.sel = { kind: "task", slug, tid: tid.join(":") };
    state.prop = slug;
    renderFlowF(); renderTreeF(); renderReaderF();
    return;
  }
}
function expandTreeToProp(slug) {
  const hit = findProp(slug);
  if (!hit) return;
  vfCollapsed.delete(`rm:${hit.rm.id}`);
  vfCollapsed.delete(`ph:${hit.rm.id}:${hit.phase.no}`);
  vfCollapsed.delete(`p:${slug}`);
}

/* ── 提案选中（全局联动入口） ── */
function selectPropF(slug) {
  state.prop = slug;
  expandTreeToProp(slug);
  vf.sel = { kind: "doc", slug, doc: "proposal" };
  renderFlowF(); renderTreeF(); renderReaderF(); renderExecF();
}

/* ── 下区左：详读 ── */
const VF_TABS = [
  { k: "doc", nm: "提案文档" },
  { k: "feat", nm: "feature 文档" },
  { k: "task", nm: "任务" },
  { k: "bug", nm: "缺陷" },
  { k: "test", nm: "测试" },
];
function vfActiveTab() {
  if (!vf.sel) return null;
  if (vf.sel.kind === "doc") return vf.sel.doc === "proposal" ? "doc" : "feat";
  if (vf.sel.kind === "task") return "task";
  if (vf.sel.kind === "bug") return "bug";
  if (vf.sel.kind === "journey") return "test";
  return null;
}
function readerHTML() {
  const p = curProject();
  if (!vf.sel || !findProp(vf.sel.slug || state.prop)) {
    return `<div class="vf-note">从顺次线或树脊选择一个提案 / 文档 / 任务开始详读。</div>`;
  }
  if (vf.sel.kind === "doc") {
    const hit = findProp(vf.sel.slug);
    const pr = hit.pr;
    const isProposal = vf.sel.doc === "proposal";
    const feDoc = VF_FE_DOCS.find((x) => x.id === vf.sel.doc);
    const stOk = isProposal || !!feDoc?.on(pr);
    const chainNote = `归属：${p.name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${pr.ti}${isProposal ? "" : ` ▸ features/${pr.slug}`} · ${VF_DOC_TI[vf.sel.doc] ?? ""}`;
    const text = VF_DOC_TEXT[`${pr.slug}:${vf.sel.doc}`];
    if (text) {
      return `<div class="detail rd">
        <h3><span class="dico">▤</span>${vf.sel.doc}.md<span class="tag ${stOk ? "ok" : "warn"}">${stOk ? "已定稿" : "未产出"}</span></h3>
        <div class="chain-note">${chainNote}</div>
        ${vfFm(text.fm)}${text.sections.map(vfSection).join("")}
      </div>`;
    }
    if (!stOk) {
      return `<div class="detail rd">
        <h3><span class="dico">▤</span>${vf.sel.doc}.md<span class="tag warn">未产出</span></h3>
        <div class="chain-note">${chainNote}</div>
        <div class="vf-note">该文档尚未产出——随 ${pr.chain.prd !== "done" ? "PRD" : "技术设计"} 阶段推进自动创建，产出前节点保持灰色。</div>
      </div>`;
    }
    return `<div class="detail rd">
      <h3><span class="dico">▤</span>${vf.sel.doc}.md<span class="tag ok">已产出</span></h3>
      <div class="chain-note">${chainNote}</div>
      <div class="vf-note">正文待录入（要点见 proposal.md 与 dialog 详读）。</div>
    </div>`;
  }
  if (vf.sel.kind === "task") {
    const hit = findProp(vf.sel.slug);
    const t = hit?.pr.tasks.find((x) => x.id === vf.sel.tid);
    if (!t) return `<div class="vf-note">任务不存在（可能已切换项目）。</div>`;
    const g = gatesOfF(t);
    const deps = VF_DEPS[t.id] ?? [];
    return `<div class="detail rd">
      <h3><span class="tag acc">${t.id}</span>${escF(t.ti)}<span class="tag ${VF_TST[t.st][1]}">${VF_TST[t.st][0]}</span></h3>
      <div class="chain-note">归属：${p.name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${hit.pr.ti}</div>
      ${VF_TASK_DESC[t.id] ? `<div class="rd-sec"><div class="rd-h">任务简报</div><p class="rd-p">${VF_TASK_DESC[t.id]}</p></div>` : ""}
      <div class="rd-sec"><div class="rd-h">验收标准<span class="tag">AC ${t.ac}</span></div>
        <div class="vf-ac-list">${acListF(t).map((a) => `<div class="vf-ac-item">${AC_MARK_F[a.s]}<span>${a.t}</span>${a.s === "na" ? '<span class="tag">不适用</span>' : ""}</div>`).join("")}</div></div>
      <div class="rd-sec"><div class="rd-h">质量门</div>
        <div class="vf-gates">${gateRowF("compile", g.c)}${gateRowF("fmt", g.f)}${gateRowF("lint", g.l)}${gateRowF("test", g.t)}</div></div>
      <div class="rd-sec"><div class="rd-h">依赖链</div>
        <div class="vf-kv"><span class="k">前驱</span>${deps.length ? deps.map((x) => `<span class="tag acc">${x}</span>`).join('<span class="c-sep">▸</span>') : '<span class="tag">无前置</span>'}</div></div>
      ${g.block ? `<div class="vf-block"><span class="tag err">阻塞</span>${g.block}</div>` : ""}
    </div>`;
  }
  if (vf.sel.kind === "bug") {
    const h = vfProjBugs(p).find((x) => x.b.id === vf.sel.bug);
    if (!h) return `<div class="vf-note">缺陷不存在（可能已切换项目）。</div>`;
    const b = h.b, bt = VF_BUG_TEXT[b.id] ?? {};
    const n = (b.recur || 0) + 1;
    const tl = Array.from({ length: n }, (_, i) => `<span class="rc-node${i === 0 ? " first" : ""}" title="${i === 0 ? "首发" : `复发 ×${i}`}"></span>${i < n - 1 ? '<span class="rc-link"></span>' : ""}`).join("");
    return `<div class="detail rd">
      <h3><span class="tag err">${b.id}</span>缺陷详情<span class="tag ${b.stc}">${b.st}</span></h3>
      <div class="chain-note">归属：${h.pr ? `${p.name} ▸ ${h.ph.no} ${h.ph.name} ▸ ${h.pr.ti}` : `${p.name}（项目级）`}</div>
      <div class="rd-sec"><div class="rd-h">缺陷六字段</div>
        <div class="vf-kv"><span class="k">摘要</span><span>${escF(b.s)}</span></div>
        <div class="vf-kv"><span class="k">描述</span><span class="rd-p">${bt.bug ?? "（待补充）"}</span></div>
        <div class="vf-kv"><span class="k">触发</span><span class="rd-p">${bt.trigger ?? "（待补充）"}</span></div>
        <div class="vf-kv"><span class="k">预期</span><span class="rd-p">${bt.expected ?? "（待补充）"}</span></div>
        <div class="vf-kv"><span class="k">实际</span><span class="rd-p">${bt.actual ?? "（待补充）"}</span></div>
        <div class="vf-kv"><span class="k">类型</span><span class="tag">${escF(b.et)}</span></div></div>
      <div class="vf-recur"><span>复发链时间线</span><span class="rc-track">${tl}</span><span>${n === 1 ? "单次记录，无复发" : `共 ${n} 次记录（复发 ×${b.recur}）`}</span></div>
    </div>`;
  }
  if (vf.sel.kind === "journey") {
    const e = vfProjJourneys(p).find((x) => x.j.nm === vf.sel.jn);
    if (!e) return `<div class="vf-note">旅程不存在（可能已切换项目）。</div>`;
    const steps = VF_JOURNEY_STEPS[e.j.nm] ?? [];
    return `<div class="detail rd">
      <h3>测试旅程：${escF(e.j.nm)}<span class="tag ${e.j.risk === "高" ? "err" : e.j.risk === "中" ? "warn" : "ok"}">风险 ${e.j.risk}</span></h3>
      <div class="chain-note">归属：${p.name} ▸ ${e.ph.no} ${e.ph.name} ▸ ${e.pr.ti}</div>
      <div class="rd-sec"><div class="rd-h">步骤（Given / When / Then）</div>
        ${steps.length ? steps.map((s, i) => `<div class="rd-step"><span class="tag acc">${i + 1}</span>
          <div class="rd-step-body">
            <div class="rd-gwt"><span class="k">Given</span><span>${s.g}</span></div>
            <div class="rd-gwt"><span class="k">When</span><span>${s.w}</span></div>
            <div class="rd-gwt"><span class="k">Then</span><span>${s.t}</span></div>
          </div></div>`).join("") : `<div class="vf-note">（步骤待补）</div>`}</div>
      <div class="vf-kv"><span class="k">最近运行</span><span class="tag ${e.j.runs.includes("✓") ? "ok" : "err"}">${e.j.runs}</span></div>
    </div>`;
  }
  return `<div class="vf-note">未知选中态。</div>`;
}
function renderReaderF() {
  const act = vfActiveTab();
  $("#vfReader").innerHTML = `
    <div class="vf-tabs">${VF_TABS.map((t) => `<button class="vf-tab${act === t.k ? " active" : ""}" data-tab="${t.k}">${t.nm}</button>`).join("")}</div>
    ${readerHTML()}`;
  $$("#vfReader .vf-tab").forEach((b) => b.addEventListener("click", () => pickTabF(b.dataset.tab)));
}
/* 页签 chips → 五种选中态取代表对象 */
function pickTabF(tab) {
  const p = curProject();
  const slug = state.prop;
  const hit = findProp(slug);
  if (tab === "doc") { vf.sel = hit ? { kind: "doc", slug, doc: "proposal" } : null; }
  else if (tab === "feat") {
    const on = hit ? VF_FE_DOCS.find((d) => d.on(hit.pr)) : null;
    vf.sel = hit ? { kind: "doc", slug, doc: on ? on.id : "prd-spec" } : null;
  } else if (tab === "task") {
    vf.sel = hit?.pr.tasks.length ? { kind: "task", slug, tid: hit.pr.tasks[0].id } : null;
  } else if (tab === "bug") {
    const b = (hit?.pr.bugs[0] ?? vfProjBugs(p).find((x) => x.b.stc === "err")?.b ?? vfProjBugs(p)[0]?.b);
    vf.sel = b ? { kind: "bug", bug: b.id } : null;
  } else if (tab === "test") {
    const j = (hit?.pr.tests.journeys[0] ?? vfProjJourneys(p)[0]?.j);
    vf.sel = j ? { kind: "journey", jn: j.nm } : null;
  }
  if (!vf.sel) return;
  renderReaderF();
}

/* ── 下区右：任务执行区 ── */
function execRowsF() {
  const rm = curRoadmap();
  if (vf.execScope === "prop") {
    const hit = findProp(state.prop);
    return hit ? hit.pr.tasks.map((t) => ({ t, pr: hit.pr, ph: hit.phase, rm: hit.rm })) : [];
  }
  return rm.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm }))));
}
function execListHTML(rows) {
  const groups = new Map();
  rows.forEach((x) => { const k = x.pr.slug; (groups.get(k) ?? groups.set(k, []).get(k)).push(x); });
  return [...groups.entries()].map(([slug, xs]) => `
    <div class="vf-gh"><b>${escF(xs[0].ph.no)} ${escF(xs[0].ph.name)}</b> · ${slug} · ${xs.length} 任务</div>
    ${xs.map((x) => `
      <div class="vf-trow" data-tid="${x.t.id}" data-slug="${slug}">
        <span class="sdot ${vfStDot(x.t.st)}"></span><span class="id">${x.t.id}</span><span class="ti">${escF(x.t.ti)}</span>
        <span class="bar"><i style="width:${Math.round(vfAcFrac(x.t.ac) * 100)}%"></i></span>
        <span class="tag">AC ${x.t.ac}</span>
        <span class="tag ${VF_TST[x.t.st][1]}">${VF_TST[x.t.st][0]}</span>
      </div>`).join("")}`).join("") || `<div class="vf-note">当前范围无任务——切换「全部提案」或在顺次线选中其他提案。</div>`;
}
function execDAGHTML(rows) {
  const byId = new Map(rows.map((x) => [x.t.id, x]));
  const layerOf = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const deps = (VF_DEPS[id] || []).filter((d) => byId.has(d));
    return deps.length ? 1 + Math.max(...deps.map((d) => layerOf(d, seen))) : 0;
  };
  const layers = [];
  rows.forEach((x) => { const l = layerOf(x.t.id); (layers[l] = layers[l] || []).push(x); });
  if (!layers.length) return `<div class="vf-note">当前范围无任务。</div>`;
  const NW = 176, NH = 42, GX = 18, GY = 54, PAD = 8;
  const pos = new Map();
  layers.forEach((lay, l) => lay.forEach((x, i) => pos.set(x.t.id, { x: PAD + i * (NW + GX), y: PAD + l * (NH + GY) })));
  const width = PAD * 2 + Math.max(...layers.map((l) => l.length)) * (NW + GX) - GX;
  const height = PAD * 2 + layers.length * (NH + GY) - GY;
  let edges = "";
  rows.forEach((x) => (VF_DEPS[x.t.id] || []).forEach((d) => {
    const a = pos.get(d), b = pos.get(x.t.id);
    if (!a || !b) return;
    const x1 = a.x + NW / 2, y1 = a.y + NH, x2 = b.x + NW / 2, y2 = b.y, my = (y1 + y2) / 2;
    edges += `<path class="vf-edge" d="M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}"/>`;
  }));
  const nodes = rows.map((x) => {
    const q = pos.get(x.t.id);
    return `<div class="vf-dagnode" data-tid="${x.t.id}" data-slug="${x.pr.slug}" style="left:${q.x}px;top:${q.y}px" title="${escF(x.t.ti)}">
      <span class="sdot ${vfStDot(x.t.st)}"></span><span class="id">${x.t.id}</span><span class="ti">${escF(x.t.ti)}</span></div>`;
  }).join("");
  return `<div class="vf-dagwrap"><div class="vf-dag" style="width:${width}px;height:${height}px">
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">${edges}</svg>${nodes}
  </div></div>`;
}
function execSwimHTML(rows) {
  const rm = curRoadmap();
  return rm.phases.map((ph) => {
    const xs = rows.filter((x) => x.ph === ph);
    return `<div class="vf-swim">
      <div class="vf-swim-h"><span class="id">${escF(ph.no)}</span><span class="nm">${escF(ph.name)}</span><span>${xs.length} 任务</span></div>
      <div class="vf-swim-row">${xs.length ? xs.map((x) => `
        <div class="vf-swimcard" data-tid="${x.t.id}" data-slug="${x.pr.slug}">
          <span class="sdot ${vfStDot(x.t.st)}"></span><span class="id">${x.t.id}</span><span>AC ${x.t.ac}</span>
          <span class="tag ${VF_TST[x.t.st][1]}">${VF_TST[x.t.st][0]}</span></div>`).join("") : `<div class="vf-note">无任务</div>`}</div>
    </div>`;
  }).join("") || `<div class="vf-note">当前范围无任务。</div>`;
}
function execKanbanHTML(rows) {
  const cols = [["pending", "待办"], ["in_progress", "进行"], ["blocked", "阻塞"], ["completed", "完成"]];
  return `<div class="kanban">${cols.map(([k, label]) => {
    const xs = rows.filter((x) => x.t.st === k);
    return `<div class="kb-col"><div class="kb-h">${label}<span class="n">${xs.length}</span></div>
      ${xs.length ? xs.map((x) => {
        const quick = x.t.st === "in_progress" ? "completed" : x.t.st === "pending" ? "in_progress" : null;
        return `<div class="kb-card" data-tid="${x.t.id}" data-slug="${x.pr.slug}">
          <span class="id">${x.t.id}</span><span class="ti">${escF(x.t.ti)}</span>
          <div class="meta"><span class="tag acc">${x.pr.slug}</span><span class="tag">AC ${x.t.ac}</span></div>
          ${quick ? `<div class="vf-quick-row"><button class="vf-quick" data-act="${quick}" data-tid="${x.t.id}" data-slug="${x.pr.slug}">→ ${quick === "completed" ? "完成" : "进行"}</button></div>` : ""}
        </div>`;
      }).join("") : `<div class="vf-kb-ph">无${label}任务</div>`}
    </div>`;
  }).join("")}</div>`;
}
function renderExecF() {
  const rows = execRowsF();
  const hit = findProp(state.prop);
  const views = [["list", "列表"], ["dag", "DAG"], ["swim", "泳道"], ["kanban", "看板"]];
  $("#vfExec").innerHTML = `
    <div class="vf-exec-h">
      <span style="font-size:13px;font-weight:500">任务执行</span>
      <span class="f-chip${vf.execScope === "all" ? " active" : ""}" data-scope="all">全部提案</span>
      <span class="f-chip${vf.execScope === "prop" ? " active" : ""}" data-scope="prop">${hit ? escF(hit.pr.slug) : "单提案"}</span>
      <span class="grow" style="flex:1"></span>
      ${views.map(([k, lb]) => `<button class="vf-vchip${vf.execView === k ? " active" : ""}" data-view="${k}">${lb}</button>`).join("")}
    </div>
    <div class="vf-exec-body">
      ${vf.execView === "dag" ? execDAGHTML(rows) : vf.execView === "swim" ? execSwimHTML(rows) : vf.execView === "kanban" ? execKanbanHTML(rows) : execListHTML(rows)}
    </div>`;
  $$("#vfExec [data-scope]").forEach((c) => c.addEventListener("click", () => {
    vf.execScope = c.dataset.scope === "all" ? "all" : "prop";
    renderExecF();
  }));
  $$("#vfExec [data-view]").forEach((c) => c.addEventListener("click", () => {
    vf.execView = c.dataset.view;
    renderExecF();
  }));
  /* 任务点击 = dialog 任务详情（看板快捷流转钮除外） */
  $$("#vfExec [data-tid]").forEach((el) => el.addEventListener("click", (e) => {
    if (e.target.closest(".vf-quick")) return;
    openTaskDlgF(el.dataset.tid, el.dataset.slug);
  }));
  $$("#vfExec .vf-quick").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const hit2 = findProp(b.dataset.slug);
    const t = hit2?.pr.tasks.find((x) => x.id === b.dataset.tid);
    if (t) { t.st = b.dataset.act; renderTopF(); renderFlowF(); renderTreeF(); renderExecF(); }
  }));
}

/* ── dialog ── */
function openDlgF(title, tabs, bodies) {
  vf.dlgTab = Object.keys(bodies)[0];
  const mask = $("#vfDlg");
  $("#vfDlgTitle").textContent = title;
  $("#vfDlgTabs").innerHTML = tabs.map((t) => `<button class="vf-tab" data-tab="${t.key}">${t.nm}</button>`).join("");
  $("#vfDlgTabs")._bodies = bodies;
  setDlgTabF(vf.dlgTab);
  mask.classList.add("show");
  $("#vfDlgTabs").onclick = (e) => { const b = e.target.closest(".vf-tab"); if (b) setDlgTabF(b.dataset.tab); };
  $("#vfDlgX").onclick = closeDlgF;
}
function setDlgTabF(key) {
  vf.dlgTab = key;
  $$("#vfDlgTabs .vf-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === key));
  $("#vfDlgBody").innerHTML = $("#vfDlgTabs")._bodies[key] || "";
}
function closeDlgF() { $("#vfDlg").classList.remove("show"); }

/* 提案 dialog：chainHTML + 三页签（提案文档 / feature 文档 / 任务） */
function openPropDlgF(hit) {
  const pr = hit.pr;
  openDlgF(pr.st === "已否决" ? "提案详情（已否决）" : "提案详情", [
    { key: "doc", nm: "提案文档" },
    { key: "docs", nm: "feature 文档" },
    { key: "tasks", nm: `任务 · ${pr.tasks.length}` },
  ], {
    doc: `<div class="detail">${chainHTML(hit)}
      ${pr.st === "已否决" ? `<div class="vf-block"><span class="tag err">已否决</span>${VF_REJECT[pr.slug] ?? "该提案经评审裁决否决，不再推进。"}</div>` : ""}
      ${(VF_DOC_TEXT[`${pr.slug}:proposal`]?.sections ?? []).map(vfSection).join("") || `<div class="vf-note">尚无提案正文。</div>`}</div>`,
    docs: (() => {
      if (pr.st === "已否决") return `<div class="vf-note">提案已否决，feature 文档链未创建。</div>`;
      if (pr.st !== "已接受") return `<div class="vf-note">未建链——accept 时自动创建以下文档结构（当前状态：${escF(pr.st)}）</div>
        <div>${["proposal.md", "prd/prd-spec.md", "prd/user-stories.md", "prd/ui-functions.md", "design/tech-design.md", "tasks/task-breakdown.md", "testing/journeys.md"].map((n) => `<div class="vf-doc-row dim"><span class="sdot idle"></span><span class="nm">${n}</span><span class="st">未创建</span></div>`).join("")}</div>`;
      return `<div>${[["proposal.md", true, "已产出"], ["prd/prd-spec.md", pr.chain.prd === "done", pr.chain.prd === "cur" ? "撰写中" : pr.chain.prd === "done" ? "已产出" : "未产出"], ["prd/user-stories.md", pr.chain.prd === "done", pr.chain.prd === "done" ? "已产出" : "未产出"], ["prd/ui-functions.md", pr.chain.prd === "done", pr.chain.prd === "done" ? "已产出" : "未产出"], ["design/tech-design.md", pr.chain.tech === "done", pr.chain.tech === "cur" ? "设计中" : pr.chain.tech === "done" ? "已产出" : "未产出"], ["tasks/task-breakdown.md", pr.chain.tasks !== "—", pr.chain.tasks !== "—" ? `任务 ${pr.chain.tasks}` : "未产出"], ["testing/journeys.md", pr.chain.ac === "已验收", pr.chain.ac === "已验收" ? "已产出" : "未产出"]]
        .map(([nm, on, st]) => `<div class="vf-doc-row${on ? "" : " dim"}"><span class="sdot ${on ? "ok" : "idle"}"></span><span class="nm">${nm}</span><span class="st">${st}</span></div>`).join("")}</div>`;
    })(),
    tasks: pr.tasks.length ? pr.tasks.map((t) => {
      const g = gatesOfF(t);
      const deps = VF_DEPS[t.id] ?? [];
      return `<div class="att-row"><span class="kind">${t.id}</span><span class="txt">${escF(t.ti)}</span>
        <span class="tag ${VF_TST[t.st][1]}">${VF_TST[t.st][0]}</span><span class="tag">AC ${t.ac}</span>
        ${deps.length ? `<span class="tag acc">← ${deps.join(" ← ")}</span>` : ""}
        ${t.gate ? `<span class="tag ${t.gate.includes("✗") ? "err" : "ok"}">${escF(t.gate)}</span>` : ""}</div>
        <div class="vf-gates" style="padding:0 16px 4px">${gateRowF("compile", g.c)}${gateRowF("fmt", g.f)}${gateRowF("lint", g.l)}${gateRowF("test", g.t)}</div>`;
    }).join("") : `<div class="vf-note">该提案尚未拆解任务${pr.st === "已接受" ? "（等待 breakdown）" : "（accept 后进入流程）"}。</div>`,
  });
}
/* 任务 dialog：归属链 + AC + 四门 + 依赖 + 阻塞 */
function openTaskDlgF(tid, slug) {
  const hit = findProp(slug);
  const t = hit?.pr.tasks.find((x) => x.id === tid);
  if (!t) return;
  const g = gatesOfF(t);
  const deps = VF_DEPS[t.id] ?? [];
  openDlgF("任务详情", [{ key: "main", nm: `${t.id} ${t.ti}` }], {
    main: `<div class="detail">
      <h3><span class="tag acc">${t.id}</span>${escF(t.ti)}<span class="tag ${VF_TST[t.st][1]}">${VF_TST[t.st][0]}</span></h3>
      <div class="chain-note">归属：${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${hit.pr.ti}</div>
      ${VF_TASK_DESC[t.id] ? `<p class="rd-p">${VF_TASK_DESC[t.id]}</p>` : ""}
      <div class="vf-ac-list">${acListF(t).map((a) => `<div class="vf-ac-item">${AC_MARK_F[a.s]}<span>${a.t}</span>${a.s === "na" ? '<span class="tag">不适用</span>' : ""}</div>`).join("")}</div>
      <div class="vf-gates">${gateRowF("compile", g.c)}${gateRowF("fmt", g.f)}${gateRowF("lint", g.l)}${gateRowF("test", g.t)}</div>
      <div class="vf-kv"><span class="k">依赖链</span>${deps.length ? deps.map((x) => `<span class="tag acc">${x}</span>`).join('<span class="c-sep">▸</span>') : '<span class="tag">无前置</span>'}</div>
      ${g.block ? `<div class="vf-block"><span class="tag err">阻塞</span>${g.block}</div>` : ""}
    </div>`,
  });
}

/* ── 主区装配 ── */
function renderMainF() {
  $("#vfMain").innerHTML = `
    <div class="vf-top" id="vfTop"></div>
    <div class="vf-flow" id="vfFlow"></div>
    <div class="vf-body">
      <div class="vf-tree${vf.treeHidden ? " hidden" : ""}" id="vfTree"></div>
      <div class="vf-lower">
        <div class="vf-reader" id="vfReader"></div>
        <div class="vf-exec" id="vfExec"></div>
      </div>
    </div>
    <div class="vf-dlg" id="vfDlg">
      <div class="vf-dialog" role="dialog" aria-modal="true">
        <div class="vf-dialog-h"><span id="vfDlgTitle"></span><button class="btn ghost sm x" id="vfDlgX">×</button></div>
        <div class="vf-dlg-tabs" id="vfDlgTabs"></div>
        <div class="vf-dialog-b" id="vfDlgBody"></div>
      </div>
    </div>`;
  renderTopF(); renderFlowF(); renderTreeF(); renderReaderF(); renderExecF();
}

/* 项目切换（core.js 侧栏回调）→ 全区重渲，选中态回到当前提案的提案文档 */
window.onProjectChange = () => {
  vf.sel = state.prop ? { kind: "doc", slug: state.prop, doc: "proposal" } : null;
  vf.execScope = "prop";
  renderMainF();
};

document.addEventListener("DOMContentLoaded", () => {
  vf.sel = state.prop ? { kind: "doc", slug: state.prop, doc: "proposal" } : null;
  expandTreeToProp(state.prop);
  renderMainF();
  /* 树点击（事件委托，一次装配） */
  $("#vfTree").addEventListener("click", (e) => {
    const el = e.target.closest(".vf-row");
    if (el) onTreeClickF(el);
  });
  $("#vfDlg").addEventListener("click", (e) => { if (e.target === $("#vfDlg")) closeDlgF(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDlgF(); });
});
