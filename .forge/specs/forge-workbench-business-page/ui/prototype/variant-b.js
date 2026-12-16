"use strict";
/* 方案 B · 大纲树（Master-Detail）：左树 = 项目大纲（Roadmap▸阶段▸提案▸任务 + 实体库），右详情随选中切换。
   细化版：详情四段锚点（概要/任务/缺陷/测试）+ 任务行内展开 AC/质量门 + 复发链时间线 + 搜索命中数 + 空态引导。 */

/* 展开态（key 集合 = 收起的节点；默认层级展开、实体库收起） */
const collapsed = new Set(["ent-bugs", "ent-tests"]);
const chev = (open) => `<span class="chev">${open ? "▾" : "▸"}</span>`;

/* 选中态：{kind:'prop'|'task'|'bug'|'journey', slug?, tid?, bug?, jn?} */
let sel = null;
/* 详情内展开的任务行（`${slug}:${tid}`） */
const expandedTk = new Set();
/* 行内追加的草稿提案序号 */
let draftSeq = 0;

const TASK_ST = {
  in_progress: { t: "进行", c: "acc" },
  pending: { t: "待办", c: "" },
  completed: { t: "完成", c: "ok" },
  blocked: { t: "阻塞", c: "err" },
};

/* ── 本地硬编码扩展数据（key=slug）：PRD 要点 / 设计模块清单 / 否决说明 ── */
const DETAIL = {
  "forge-pluginization": {
    prd: ["插件域与宿主域分层：装配缝归插件包，宿主只做 wiring", "服务面经 Schemastery Config 声明，运行期存在性检查承担 fail-soft", "forge 状态库四域（提案/特性/任务/缺陷）挂接管线工具"],
    mods: ["panel-registry 面板注册骨架", "forge-api 服务面 + /api/forge/* 五通道", "worktree ↔ 工作区映射服务"],
  },
  "plugin-installer-probe": {
    prd: ["安装通道全生命周期取证：pack → install → enable → reload", "失败路径必须可观测（emitDiag 埋点面）"],
    mods: ["pnpm pack 产物校验脚本", "本地 .tgz 安装探针"],
  },
  "forge-workbench-ui": {
    prd: ["完全对齐官方 dsh 逻辑，复用官方组件不自造", "conversation 面板由宿主节点渲染，业务页零复制聊天界面"],
    mods: ["面板注册参数与 layout", "conversation 浮层适配"],
  },
  "market-acceptance": {
    prd: ["市场上架前验收矩阵（质量门 + 真机取证）", "插件可移植性判据核销"],
    mods: ["（设计中）验收清单生成"],
  },
  "spike-feasibility": {
    prd: ["可行性验证：探针脚本一次跑通装配链"],
    mods: ["探针脚本"],
  },
};
const REJECT_NOTE = {
  "mobile-pluginize": "否决说明：mobile 端随核迁移依赖 host 内核稳定性窗口，待 v1 插件化线收口后再评估；当前双线并行会扩大回归面，且 mobile 侧 forge-stream 镜像尚无稳定契约。",
};

/* ── feature 容器文档清单：on 判定亮/灰（prd 驱动前三份、tech 驱动设计） ── */
const FE_DOCS = [
  { id: "prd-spec", ti: "PRD 规格", on: (pr) => pr.chain.prd === "done" },
  { id: "user-stories", ti: "用户故事", on: (pr) => pr.chain.prd === "done" },
  { id: "ui-functions", ti: "UI 功能清单", on: (pr) => pr.chain.prd === "done" },
  { id: "tech-design", ti: "技术设计", on: (pr) => pr.chain.tech === "done" },
];
const DOC_TITLES = { proposal: "提案文档", "prd-spec": "PRD 规格", "user-stories": "用户故事", "ui-functions": "UI 功能清单", "tech-design": "技术设计" };

/* ── 文档详情卡要点（key = `${slug}:${doc}`，缺省按提案级 DETAIL 推导） ── */
const DOC_BULLETS = {
  "forge-pluginization:proposal": ["目标：dsh-forge 以插件域形态并回官方 dsh 生态，退役独立产品线", "边界：宿主只做 wiring，装配缝全部归插件包", "裁决记录：插件可移植性判据（面向一切 dsh 规范应用）"],
  "forge-pluginization:prd-spec": ["插件域与宿主域分层：装配缝归插件包，宿主只做 wiring", "服务面经 Schemastery Config 声明，运行期存在性检查承担 fail-soft", "forge 状态库四域（提案/特性/任务/缺陷）挂接管线工具"],
  "forge-pluginization:user-stories": ["作为插件作者，我可以把 forge 面板装进任意 dsh 应用", "作为宿主维护者，我可以只做 wiring 不复制业务面板", "作为交付负责人，我可以在大纲树逐层下钻 Roadmap→提案→文档→任务"],
  "forge-pluginization:ui-functions": ["大纲树：提案展开三类子节点（提案文档 / feature 文档 / 任务）", "文档节点点击 = 右侧文档详情卡（归属链 + 状态 + 要点）", "搜索命中保留整条路径，全展开/收起持久开合态"],
  "forge-pluginization:tech-design": ["panel-registry 面板注册骨架（title/icon/slot 参数）", "forge-api 服务面 + /api/forge/* 五通道", "worktree ↔ 工作区映射服务（WYSIWYG 选中即归属）"],
  "plugin-installer-probe:proposal": ["安装通道全生命周期取证：pack → install → enable → reload", "失败路径必须可观测（emitDiag 埋点面）"],
  "plugin-installer-probe:prd-spec": ["安装通道全生命周期取证：pack → install → enable → reload", "失败路径必须可观测（emitDiag 埋点面）"],
  "plugin-installer-probe:tech-design": ["pnpm pack 产物校验脚本", "本地 .tgz 安装探针"],
  "forge-workbench-ui:prd-spec": ["完全对齐官方 dsh 逻辑，复用官方组件不自造", "conversation 面板由宿主节点渲染，业务页零复制聊天界面"],
  "forge-workbench-ui:tech-design": ["面板注册参数与 layout", "conversation 浮层适配"],
  "market-acceptance:proposal": ["市场上架前验收矩阵（质量门 + 真机取证）", "插件可移植性判据核销"],
  "spike-feasibility:proposal": ["可行性验证：探针脚本一次跑通装配链"],
};

/* ── 文档阅读视图正文（key = `${slug}:${doc}`）：分节模型 {h, p/ul/ol/inout/table/pre} ── */
const DOC_TEXT = {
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
      ], p: ["装配流程：插件安装 → loader 装载 → ctx 服务键注册 → workbench 面板注册骨架发现并渲染。全程只走官方留出的合法缝，承重假设依赖前必须到官方包源码核销。"] },
      { h: "改动影响范围", inout: [
        ["packages/plugins/* 装配缝迁移", "宿主侧面板业务代码", "forge-api 服务面声明", "worktree ↔ 工作区映射服务", "安装通道全周期取证探针"],
        ["官方会话/工作区/发送链机械（只插孔不改制）", "mobile 端随核迁移（待 v1 收口后评估）", "conversation 聊天界面（宿主节点渲染，零复制）"],
      ] },
      { h: "风险", ol: [
        { t: "官方插件机械语义误读（声明方式/生命周期/并发语义）", m: "候选机制先读源码穷尽弄懂再裁定，判定「官方没有」须以穷尽读懂为前提。" },
        { t: "外部依赖装配面 fake 测试全绿但真机失败", m: "结算门 = 真机端到端取证，子进程/网络/闭源机械不走 fake 契约捷径。" },
        { t: "插件间装配缝漂移（各自为政）", m: "插件可移植性判据入评审门，装配缝归属插件域写入工作区约定。" },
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
      { h: "需求", p: ["插件安装通道缺乏端到端取证：pack 产物是否完整、install 是否可重入、enable/reload 后面板是否恢复，均无自动化证据。本提案以探针脚本补齐全生命周期取证。"] },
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
      { h: "需求", p: ["市场上架前需要一份可执行的验收矩阵：质量门序列 + 真机取证清单，覆盖插件可移植性判据与外部依赖装配面取证门。"] },
      { h: "验收", ol: ["验收矩阵生成并可勾选追踪", "可移植性判据逐条核销留证"] },
    ],
  },
  "spike-feasibility:proposal": {
    fm: [["created", "2026-09-05"], ["author", "交付负责人"], ["status", "已接受"], ["intent", "spike"]],
    sections: [
      { h: "需求", p: ["插件化动工前先验证装配链可行性：探针脚本一次跑通官方 loader + 服务键注册 + 面板渲染，确认承重假设成立。"] },
      { h: "方案", ul: ["最小探针脚本走官方缝装配", "失败即停并输出诊断日志"] },
    ],
  },
  "mobile-pluginize:proposal": {
    fm: [["created", "2026-10-01"], ["author", "交付负责人"], ["status", "已否决"], ["intent", "new-feature"]],
    sections: [{ h: "否决说明", p: [REJECT_NOTE["mobile-pluginize"]] }],
  },
  "forge-pluginization:prd-spec": {
    fm: [["created", "2026-09-14"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "prd-spec"]],
    sections: [
      { h: "目标（量化）", ul: [
        "宿主仓面板业务代码 → 0 处（grep 断言）",
        "插件包独立发版回归面 → 单包（≤ 3 文件）",
        "面板加载 P95 → ≤ 1.5s（真机取证）",
        "错误路径可观测率 → 100%（emitDiag 覆盖）",
      ] },
      { h: "范围", inout: [
        ["面板注册骨架与 layout 参数", "forge-api 服务面与五通道", "worktree ↔ 工作区映射", "安装探针与取证归档"],
        ["官方会话/发送链改制", "mobile 端迁移", "自造 UI 组件库"],
      ] },
      { h: "功能规格", table: { cols: ["功能", "输入", "输出", "风险"], rows: [
        ["面板注册", "title/icon/slot 参数", "workbench 内渲染面板", "高"],
        ["服务面声明", "Schemastery Config", "ctx 具名服务 + fail-soft", "中"],
        ["工作区映射", "worktree 路径", "工作区 id 双向映射", "高"],
        ["安装取证", "pack 产物", "快照比对 + 诊断日志", "中"],
      ] } },
      { h: "非功能注记", ul: ["暗色主题令牌全覆盖", "窄容器（<900px）响应式不遮挡", "插件可移植：不依赖 dsh-forge 私有 API"] },
    ],
  },
  "forge-pluginization:ui-functions": {
    fm: [["created", "2026-09-18"], ["author", "交付负责人"], ["status", "已定稿"], ["kind", "ui-functions"]],
    sections: [
      { h: "导航架构要点", ul: [
        "左：自持侧栏（项目手风琴 + 会话按项目组织），无视图 tab",
        "中：单项目主区，布局由面板注册参数决定",
        "右：conversation 由宿主节点渲染，业务页零复制",
      ] },
      { h: "线框（大纲树 · Master-Detail）", pre:
"┌ 侧栏 ┐ ┌──────── 主区 ────────┐ ┌ conv ┐\n│▶项目 │ │ 面包屑 ▸ 搜索 ▸ 新建  │ │对话  │\n│ ·会话│ │ ┌大纲树─┐ ┌详情─────┐ │ │轨迹  │\n│ +新  │ │ │Rm▸Ph▸ │ │选中即详读│ │ │上下文│\n│      │ │ │提案▸  │ │分节正文  │ │ │      │\n│      │ │ │·文档  │ │要点/表格 │ │ │发送  │\n│      │ │ │·任务  │ │         │ │ │      │\n│      │ │ └───────┘ └─────────┘ │ │      │\n└──────┘ └───────────────────────┘ └──────┘" },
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
        "作为交付负责人，我可以在大纲树逐层下钻 Roadmap→提案→文档→任务并详读任一节点",
      ] },
    ],
  },
};

/* ── 任务简报（task_desc）与依赖链（key=task id） ── */
const TASK_DESC = {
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
const TASK_DEPS = {
  "T-08": ["T-07"], "T-09": ["T-07"], "T-13": ["T-07"], "T-15": ["T-09"],
};

/* ── 缺陷六字段全文（key=bug id）与测试旅程步骤（key=journey 名） ── */
const BUG_TEXT = {
  f9a23367: { bug: "对目录做可继承 ACE 授权（icacls /grant (OI)(CI)）时，NTFS 触发全子树物化传播，满树目录分钟级独占 1 核，阻塞会话发送链路。", trigger: "在已有大量子文件的目录上执行可继承 ACE 授权，随后立即发送消息。", expected: "授权传播不阻塞发送链路，或传播被预铸时序规避。", actual: "发送链路被独占核拖挂，直至传播完成才恢复。" },
  "open-1": { bug: "官方 peer 包预发布范围声明与本地安装并存时触发 ERESOLVE。", trigger: "pnpm 安装同时声明 @deepseek-ai/* 预发布范围与本地 .tgz。", expected: "依赖解析按 peer 范围精确 pin 通过。", actual: "pnpm 报 ERESOLVE，安装中止（待复现）。" },
  "open-2": { bug: "窄容器（<900px）下 conversation 浮层遮挡主区格头。", trigger: "容器缩至 900px 以下并展开 conversation 浮层。", expected: "浮层悬浮于内容之上，不遮挡格头操作。", actual: "格头被浮层覆盖，无法点击。" },
  a50db966: { bug: "换线链接点击后经过空态分支导致闪屏一次。", trigger: "在换线链接上快速连续点击两次。", expected: "直接切换到目标线，无中间空态渲染。", actual: "先渲染空态再切目标线，肉眼可见闪屏。" },
  "open-3": { bug: "暗色主题下 sdot warn 状态点与背景对比度不足（< 3:1）。", trigger: "切换暗色主题查看含 warn 状态点的行。", expected: "对比度 ≥ 3:1（WCAG AA 图形要求）。", actual: "实测约 2.1:1，状态点难以辨认。" },
};
const JOURNEY_STEPS = {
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

/* ── 阅读视图分节渲染 ── */
function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function rdSection(s) {
  let body = "";
  if (s.p) body += s.p.map((x) => `<p class="rd-p">${x}</p>`).join("");
  if (s.ul) body += `<ul class="rd-ul">${s.ul.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  if (s.ol) body += `<ol class="rd-ol">${s.ol.map((x) => typeof x === "string" ? `<li>${x}</li>` : `<li>${x.t}${x.m ? `<span class="rd-m">——${x.m}</span>` : ""}</li>`).join("")}</ol>`;
  if (s.inout) body += `<div class="rd-inout"><div class="rd-io-col"><div class="rd-io-t ok">纳入</div>${s.inout[0].map((x) => `<div class="rd-li">· ${x}</div>`).join("")}</div><div class="rd-io-col"><div class="rd-io-t err">排除</div>${s.inout[1].map((x) => `<div class="rd-li">· ${x}</div>`).join("")}</div></div>`;
  if (s.table) body += `<table class="rd-table"><thead><tr>${s.table.cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  if (s.pre) body += `<pre class="rd-pre">${esc(s.pre)}</pre>`;
  return `<div class="rd-sec"><div class="rd-h">${s.h}</div>${body}</div>`;
}
function rdFm(fm) {
  return `<div class="rd-fm">${fm.map(([k, v]) => `<div class="rd-kv"><span class="k">${k}</span><span class="v">${v}</span></div>`).join("")}</div>`;
}
function docReaderHTML(fileName, stTag, chainNote, text) {
  return `<div class="detail rd">
    <h3><span class="dico">▤</span>${fileName}${stTag}</h3>
    <div class="chain-note">${chainNote}</div>
    ${rdFm(text.fm)}
    ${text.sections.map(rdSection).join("")}
  </div>`;
}

/* ── 任务 AC 明细与四质量门（key=task id；缺省按状态推导） ── */
const TASK_AC = {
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
const TASK_GATES = {
  "T-07": { c: true, f: true, l: true, t: false },
  "T-08": { c: false, f: false, l: false, t: false },
  "T-09": { c: false, f: false, l: false, t: false },
  "T-11": { c: true, f: true, l: true, t: false, block: "阻塞原因：可继承 ACE 授权 NTFS 全子树传播（bug f9a23367 判例），等预铸时序修复落地后复跑。" },
  "T-13": { c: true, f: true, l: true, t: true },
  "T-14": { c: true, f: true, l: true, t: true },
  "T-15": { c: true, f: true, l: true, t: true },
};
function gatesOf(t) {
  if (TASK_GATES[t.id]) return TASK_GATES[t.id];
  if (t.st === "completed") return { c: true, f: true, l: true, t: true };
  return { c: false, f: false, l: false, t: false };
}
function acList(t) {
  if (TASK_AC[t.id]) return TASK_AC[t.id];
  const [done, total] = t.ac.split("/").map(Number);
  return Array.from({ length: total || 0 }, (_, i) => ({ t: `验收标准 ${i + 1}`, s: i < (done || 0) ? "ok" : "no" }));
}

function propHits(p) {
  const fromProps = allProps(p).flatMap((pr) => pr.bugs.map((b) => ({ b, slug: pr.slug })));
  return [].concat(fromProps, p.projectBugs.map((b) => ({ b, slug: null })));
}
function journeyList(p) {
  const out = [];
  for (const pr of allProps(p)) for (const j of pr.tests.journeys) out.push({ j, slug: pr.slug });
  return out;
}

/* ── 过滤：q 命中提案标题/slug/任务 id；命中即保留整条路径 ── */
function filterPass(pr, q) {
  if (!q) return true;
  if (pr.ti.toLowerCase().includes(q) || pr.slug.toLowerCase().includes(q)) return true;
  return pr.tasks.some((t) => t.id.toLowerCase().includes(q));
}
function taskPass(pr, t, q) {
  if (!q) return true;
  if (pr.ti.toLowerCase().includes(q) || pr.slug.toLowerCase().includes(q)) return true;
  return t.id.toLowerCase().includes(q);
}
/* 命中计数：提案命中 + 未随提案命中的任务命中 */
function hitCount(p, q) {
  if (!q) return 0;
  let n = 0;
  for (const pr of allProps(p)) {
    const propHit = pr.ti.toLowerCase().includes(q) || pr.slug.toLowerCase().includes(q);
    if (propHit) n += 1 + pr.tasks.length;
    else n += pr.tasks.filter((t) => t.id.toLowerCase().includes(q)).length;
  }
  return n;
}

function row({ depth, kind, key, open, icon, id, lbl, meta, bar, tag, active, children, hasChev = true, act, dim = false }) {
  const pad = `style="padding-left:${6 + depth * 14}px"`;
  const html = `<div class="ob-row ${kind}${active ? " active" : ""}${dim ? " dim" : ""}" data-key="${key}" ${pad}>
    ${hasChev ? chev(open) : '<span class="chev"></span>'}
    ${icon ?? ""}${id ? `<span class="id">${id}</span>` : ""}
    <span class="lbl">${lbl}</span>
    ${bar ?? ""}${meta ? `<span class="meta">${meta}</span>` : ""}${tag ?? ""}
    ${act ?? ""}
  </div>`;
  const kids = children && children.length
    ? `<div class="ob-children${open ? " open" : ""}" data-for="${key}">${children.join("")}</div>`
    : "";
  return html + kids;
}

function renderTree() {
  const p = curProject();
  const q = $("#obSearch").value.trim().toLowerCase();

  const rmHTML = p.roadmaps.map((rm) => {
    const propCount = rm.phases.reduce((n, ph) => n + ph.proposals.length, 0);
    const phHTML = rm.phases.map((ph) => {
      const prHTML = ph.proposals.filter((pr) => filterPass(pr, q)).map((pr) => {
        const rejected = pr.st === "已否决";
        const accepted = pr.st === "已接受";
        /* 子节点 1：提案文档（proposal.md，图标+状态点） */
        const propDoc = row({ depth: 3, kind: "doc", key: `doc:${pr.slug}:proposal`, hasChev: false,
          icon: `<span class="dico">▤</span><span class="sdot ${pr.stc}"></span>`,
          lbl: "proposal.md", meta: DOC_TITLES.proposal,
          active: sel?.kind === "doc" && sel.slug === pr.slug && sel.doc === "proposal" });
        /* 子节点 2：feature 文档组（未 accept 显示占位） */
        const fdKey = `fd:${pr.slug}`;
        const fdChildren = accepted
          ? FE_DOCS.map((d) => {
              const lit = d.on(pr);
              return row({ depth: 4, kind: "doc", key: `doc:${pr.slug}:${d.id}`, hasChev: false, dim: !lit,
                icon: `<span class="dico">▤</span><span class="sdot ${lit ? "ok" : "idle"}"></span>`,
                lbl: `${d.id}.md`, meta: d.ti,
                active: sel?.kind === "doc" && sel.slug === pr.slug && sel.doc === d.id });
            })
          : [row({ depth: 4, kind: "doc dim", key: `phn:${pr.slug}`, hasChev: false,
              icon: '<span class="dico">▤</span>', lbl: "未建链，accept 时自动创建" })];
        const fdGroup = row({ depth: 3, kind: "grp", key: fdKey, open: !collapsed.has(fdKey) || !!q,
          icon: '<span class="dico">▤</span>', lbl: "feature 文档",
          meta: accepted ? `${FE_DOCS.filter((d) => d.on(pr)).length}/${FE_DOCS.length}` : "未建链",
          children: fdChildren });
        /* 子节点 3：任务组 */
        const tkKey = `tk:${pr.slug}`;
        const tHTML = pr.tasks.filter((t) => taskPass(pr, t, q)).map((t) =>
          row({ depth: 4, kind: "task", key: `t:${pr.slug}:${t.id}`, hasChev: false,
            id: t.id, lbl: t.ti, meta: `AC ${t.ac}`,
            tag: `<span class="tag ${TASK_ST[t.st].c}">${TASK_ST[t.st].t}</span>`,
            active: sel?.kind === "task" && sel.slug === pr.slug && sel.tid === t.id }));
        const tkGroup = row({ depth: 3, kind: "grp", key: tkKey, open: !collapsed.has(tkKey) || !!q,
          lbl: "任务", meta: `${pr.tasks.length} 项`,
          children: tHTML.length ? tHTML : [] });
        return row({ depth: 2, kind: rejected ? "prop rejected" : "prop", key: `p:${pr.slug}`, open: !collapsed.has(`p:${pr.slug}`) || !!q,
          icon: `<span class="sdot ${pr.stc}"></span>`, lbl: pr.ti,
          meta: pr.chain.ac === "已验收" ? "✓验收" : `任务 ${pr.chain.tasks}`,
          active: (sel?.kind === "prop" && sel.slug === pr.slug) || ((sel?.kind === "task" || sel?.kind === "doc") && sel.slug === pr.slug),
          children: [propDoc, fdGroup, tkGroup] });
      });
      return row({ depth: 1, kind: "phase", key: `ph:${rm.id}:${ph.no}`, open: !collapsed.has(`ph:${rm.id}:${ph.no}`) || !!q,
        lbl: `${ph.no} ${ph.name}`, meta: ph.eta,
        bar: `<span class="ob-bar"><i style="width:${ph.pct}%"></i></span><span class="meta">${ph.pct}%</span>`,
        act: `<button class="ob-act" data-add="${rm.id}:${ph.no}" title="在此阶段追加草稿提案">＋提案</button>`,
        children: prHTML });
    });
    return row({ depth: 0, kind: "rm", key: `rm:${rm.id}`, open: !collapsed.has(`rm:${rm.id}`) || !!q,
      lbl: rm.name, meta: `${propCount} 提案`, children: phHTML });
  });

  const any = allProps(p).some((pr) => filterPass(pr, q));
  const entHTML = q ? "" : [
    `<div class="ob-sec"><div class="ob-sec-title">实体库</div>`,
    row({ depth: 0, kind: "ent", key: "ent-bugs", open: !collapsed.has("ent-bugs"),
      lbl: "缺陷", meta: `${propHits(p).filter((h) => h.b.st === "开放").length} 开放 / ${propHits(p).length} 总计`,
      children: propHits(p).map((h) =>
        row({ depth: 1, kind: "ent bug", key: `b:${h.b.id}`, hasChev: false, id: h.b.id, lbl: h.b.s,
          tag: `<span class="tag ${h.b.stc}">${h.b.st}</span>`, active: sel?.kind === "bug" && sel.bug === h.b.id })) }),
    row({ depth: 0, kind: "ent", key: "ent-tests", open: !collapsed.has("ent-tests"),
      lbl: "测试", meta: `契约 ${p.projectTests.contracts} · ${p.projectTests.runs.pass}✓/${p.projectTests.runs.fail}✗`,
      children: journeyList(p).map((e, i) =>
        row({ depth: 1, kind: "ent", key: `j:${i}`, hasChev: false, lbl: e.j.nm,
          meta: e.j.runs, active: sel?.kind === "journey" && sel.jn === e.j.nm })) }),
    `</div>`,
  ].join("");

  const tools = `<div class="ob-tools"><button class="btn sm ghost" id="obExpandAll">全部展开</button><button class="btn sm ghost" id="obCollapseAll">全部收起</button></div>`;
  $("#obTree").innerHTML = any || q === ""
    ? tools + rmHTML.join("") + entHTML
    : tools + `<div class="ob-nomatch">无匹配</div>`;
  $("#obCrumb").textContent = p.name;

  /* 搜索命中数 + 清除按钮 */
  const hits = hitCount(p, q);
  $("#obHits").hidden = !q;
  $("#obHits").textContent = q ? `命中 ${hits} 项` : "";
  $("#obClear").hidden = !q;

  $("#obExpandAll").addEventListener("click", () => {
    const p2 = curProject();
    for (const rm of p2.roadmaps) {
      collapsed.delete(`rm:${rm.id}`);
      for (const ph of rm.phases) {
        collapsed.delete(`ph:${rm.id}:${ph.no}`);
        for (const pr of ph.proposals) {
          collapsed.delete(`p:${pr.slug}`);
          collapsed.delete(`fd:${pr.slug}`);
          collapsed.delete(`tk:${pr.slug}`);
        }
      }
    }
    collapsed.delete("ent-bugs"); collapsed.delete("ent-tests");
    renderTree();
  });
  $("#obCollapseAll").addEventListener("click", () => {
    const p2 = curProject();
    for (const rm of p2.roadmaps) {
      collapsed.add(`rm:${rm.id}`);
      for (const ph of rm.phases) {
        collapsed.add(`ph:${rm.id}:${ph.no}`);
        for (const pr of ph.proposals) {
          collapsed.add(`p:${pr.slug}`);
          collapsed.add(`fd:${pr.slug}`);
          collapsed.add(`tk:${pr.slug}`);
        }
      }
    }
    renderTree();
  });
}

/* ── 详情面板 ── */
const AC_MARK = { ok: '<span class="ac-m ok">✓</span>', no: '<span class="ac-m no">✗</span>', na: '<span class="ac-m na">·</span>' };
function gateRow(label, pass) { return `<span class="gate-pill ${pass === null ? "na" : pass ? "ok" : "err"}">${label} ${pass === null ? "·" : pass ? "✓" : "✗"}</span>`; }

function taskTableHTML(pr) {
  if (!pr.tasks.length) return `<div class="ob-nomatch">暂无任务</div>`;
  return pr.tasks.map((t) => {
    const key = `${pr.slug}:${t.id}`;
    const open = expandedTk.has(key);
    const g = gatesOf(t);
    const body = open ? `
      <div class="ob-task-body">
        <div class="ob-ac-list">${acList(t).map((a) =>
          `<div class="ob-ac-item">${AC_MARK[a.s]}<span>${a.t}</span>${a.s === "na" ? '<span class="tag">不适用</span>' : ""}</div>`).join("")}</div>
        <div class="ob-gates">
          ${gateRow("compile", g.c)}${gateRow("fmt", g.f)}${gateRow("lint", g.l)}${gateRow("test", g.t)}
        </div>
        ${g.block ? `<div class="ob-block-reason"><span class="tag err">阻塞</span>${g.block}</div>` : ""}
      </div>` : "";
    return `<div class="ob-task-item${open ? " open" : ""}">
      <div class="ob-task-row" data-tk="${key}">
        ${chev(open)}<span class="id">${t.id}</span><span class="ti">${t.ti}</span>
        <span class="tag ${TASK_ST[t.st].c}">${TASK_ST[t.st].t}</span>
        <span class="meta">AC ${t.ac}</span>
      </div>${body}</div>`;
  }).join("");
}

function recurChainHTML(b) {
  const n = (b.recur || 0) + 1;
  const nodes = Array.from({ length: n }, (_, i) =>
    `<span class="rc-node${i === 0 ? " first" : ""}" title="${i === 0 ? "首发" : `复发 ×${i}`}">●</span>${i < n - 1 ? '<span class="rc-link">—</span>' : ""}`).join("");
  return `<div class="ob-recur"><span class="k">复发链</span><span class="rc-track">${nodes}</span><span class="meta">共 ${n} 次</span></div>`;
}

function propDetailHTML(hit) {
  const pr = hit.pr;
  const ext = DETAIL[pr.slug];
  const rejected = pr.st === "已否决";
  const anchors = `<div class="ob-secbar">
    <button class="f-chip" data-anchor="sec-ov">概要</button>
    <button class="f-chip" data-anchor="sec-tk">任务 · ${pr.tasks.length}</button>
    <button class="f-chip" data-anchor="sec-bg">缺陷 · ${pr.bugs.length}</button>
    <button class="f-chip" data-anchor="sec-ts">测试 · ${pr.tests.journeys.length}</button>
  </div>`;
  const ov = `<div class="detail" id="sec-ov">${chainHTML(hit)}
    ${rejected ? `<div class="ob-reject-note"><span class="tag err">已否决</span>${REJECT_NOTE[pr.slug] ?? "该提案经评审否决。"}</div>` : ""}
    ${ext ? `<div class="ob-ext"><div class="ob-ext-t">PRD 要点</div>
      ${ext.prd.map((x) => `<div class="ob-ext-li">· ${x}</div>`).join("")}
      <div class="ob-ext-t">设计模块</div>${ext.mods.map((m) => `<span class="tag">${m}</span>`).join(" ")}</div>`
      : `<div class="chain-note">（草稿提案：扩展数据待 PRD 产出后补充）</div>`}
    ${!rejected && DOC_TEXT[`${pr.slug}:proposal`] ? `<div class="rd-sec"><div class="rd-h">提案正文节选<span class="hint" style="font-weight:400;font-size:12px;color:var(--dsw-label-3)">（全文见左树 proposal.md 节点）</span></div>
      ${DOC_TEXT[`${pr.slug}:proposal`].sections.slice(0, 2).map(rdSection).join("")}</div>` : ""}
  </div>`;
  const tk = `<div class="detail" id="sec-tk"><h3>任务<span class="hint">${pr.tasks.filter((t) => t.st === "completed").length}/${pr.tasks.length} 完成</span></h3>
    ${taskTableHTML(pr)}</div>`;
  const bg = pr.bugs.length
    ? `<div class="detail" id="sec-bg"><h3>缺陷 · 本提案</h3>${pr.bugs.map((b) => `
      <div class="bug-row" data-bug="${b.id}"><span class="id">${b.id}</span><span class="s">${b.s}</span>
        <span class="tag">${b.et}</span><span class="tag ${b.stc}">${b.st}</span></div>
      ${b.recur ? recurChainHTML(b) : ""}`).join("")}</div>`
    : `<div class="detail" id="sec-bg"><h3>缺陷 · 本提案</h3><div class="ob-nomatch">本提案无缺陷记录</div></div>`;
  const jDone = pr.tests.journeys.filter((j) => j.runs.includes("✓")).length;
  const ts = `<div class="detail" id="sec-ts"><h3>测试<span class="hint">旅程 ${jDone}/${pr.tests.journeys.length} 通过</span></h3>
    ${pr.tests.journeys.length ? `<div class="test-grid">${pr.tests.journeys.map((j) => `
      <div class="test-card"><div class="nm">${j.nm}</div><div class="meta">
        <span class="tag ${j.risk === "高" ? "err" : j.risk === "中" ? "warn" : "ok"}">风险 ${j.risk}</span>
        <span class="tag ${j.runs.includes("✓") ? "ok" : "err"}">${j.runs}</span></div></div>`).join("")}</div>`
      : `<div class="ob-nomatch">暂无旅程</div>`}
    <div class="stat-strip"><span class="tag">契约 ${curProject().projectTests.contracts}</span>
      <span class="tag ok">通过 ${curProject().projectTests.runs.pass}</span>
      <span class="tag err">失败 ${curProject().projectTests.runs.fail}</span>
      <span class="tag warn">证据债务：${curProject().projectTests.runs.debt}</span></div></div>`;
  return anchors + ov + tk + bg + ts;
}

function emptyDetailHTML() {
  const p = curProject();
  const props = allProps(p);
  const done = props.filter((x) => x.chain.ac === "已验收").length;
  const openBugs = propHits(p).filter((h) => h.b.st === "开放").length;
  return `<div class="ob-empty"><div class="art">⬡</div><h2>${p.name} · 项目引导</h2>
    <p>统计摘要：提案 ${props.length}（已验收 ${done}）· 任务进行中 ${props.flatMap((x) => x.tasks).filter((t) => t.st === "in_progress").length} · 开放缺陷 ${openBugs} · 旅程 ${journeyList(p).length}</p>
    <p>从 Roadmap 选一个提案开始——左树单击提案、任务、缺陷或测试旅程，详情在此显示。</p></div>`;
}

function renderDetail() {
  const p = curProject();
  const d = $("#obDetail");
  if (!sel) { d.innerHTML = emptyDetailHTML(); return; }
  if (sel.kind === "doc") {
    const hit = findProp(sel.slug);
    if (!hit || !sel.doc) { sel = null; renderDetail(); return; }
    const pr = hit.pr;
    const isProposal = sel.doc === "proposal";
    const feDoc = FE_DOCS.find((x) => x.id === sel.doc);
    const stOk = isProposal ? true : !!feDoc?.on(pr);
    const chainNote = `归属：${p.name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${pr.ti}${isProposal ? "" : ` ▸ features/${pr.slug}`} · ${DOC_TITLES[sel.doc] ?? ""}`;
    const stTag = `<span class="tag ${stOk ? "ok" : "warn"}">${stOk ? "已定稿" : "未产出"}</span>`;
    const text = DOC_TEXT[`${pr.slug}:${sel.doc}`];
    if (text) {
      d.innerHTML = docReaderHTML(`${sel.doc}.md`, stTag, chainNote, text);
    } else if (!stOk) {
      /* 未产出文档：占位卡 */
      d.innerHTML = `<div class="detail rd">
        <h3><span class="dico">▤</span>${sel.doc}.md<span class="tag warn">未产出</span></h3>
        <div class="chain-note">${chainNote}</div>
        <div class="ob-nomatch">该文档尚未产出——随 ${feDoc?.on(pr) === false && pr.chain.prd !== "done" ? "PRD" : "技术设计"} 阶段推进自动创建，产出前节点保持灰色。</div>
      </div>`;
    } else {
      /* 有产出但正文未录入：回退要点卡 */
      const bullets = DOC_BULLETS[`${pr.slug}:${sel.doc}`] ?? ["（正文待录入）"];
      d.innerHTML = `<div class="detail">
        <h3><span class="dico">▤</span>${sel.doc}.md${stTag}</h3>
        <div class="chain-note">${chainNote}</div>
        <div class="ob-ext-t">要点</div>
        <div class="ob-ac-list">${bullets.map((x) => `<div class="ob-ext-li">· ${x}</div>`).join("")}</div>
      </div>`;
    }
  } else if (sel.kind === "prop") {
    const hit = findProp(sel.slug);
    if (!hit) { sel = null; renderDetail(); return; }
    d.innerHTML = propDetailHTML(hit);
  } else if (sel.kind === "task") {
    const hit = findProp(sel.slug);
    const t = hit?.pr.tasks.find((x) => x.id === sel.tid);
    if (!t) { sel = null; renderDetail(); return; }
    const g = gatesOf(t);
    const deps = TASK_DEPS[t.id] ?? [];
    d.innerHTML = `<div class="detail">
      <h3><span class="tag acc">${t.id}</span>${t.ti}<span class="tag ${TASK_ST[t.st].c}">${TASK_ST[t.st].t}</span></h3>
      <div class="chain-note">归属：${p.name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${hit.pr.ti}</div>
      ${TASK_DESC[t.id] ? `<div class="rd-sec"><div class="rd-h">任务简报</div><p class="rd-p">${TASK_DESC[t.id]}</p></div>` : ""}
      <div class="ob-kv"><span class="k">依赖链</span>${deps.length ? deps.map((x) => `<span class="tag acc">${x}</span>`).join('<span class="c-sep">▸</span>') : '<span class="tag">无前置</span>'}</div>
      <div class="ob-kv"><span class="k">验收标准</span><span class="tag">AC ${t.ac}</span></div>
      <div class="ob-kv"><span class="k">质量门</span>${t.gate ? `<span class="tag ${t.gate.includes("✗") || t.gate.includes("时序") ? "err" : "ok"}">${t.gate}</span>` : '<span class="tag">—</span>'}</div>
      <div class="ob-ac-list">${acList(t).map((a) => `<div class="ob-ac-item">${AC_MARK[a.s]}<span>${a.t}</span>${a.s === "na" ? '<span class="tag">不适用</span>' : ""}</div>`).join("")}</div>
      <div class="ob-gates">${gateRow("compile", g.c)}${gateRow("fmt", g.f)}${gateRow("lint", g.l)}${gateRow("test", g.t)}</div>
      ${g.block ? `<div class="ob-block-reason"><span class="tag err">阻塞</span>${g.block}</div>` : ""}
    </div>`;
  } else if (sel.kind === "bug") {
    const h = propHits(p).find((x) => x.b.id === sel.bug);
    if (!h) { sel = null; renderDetail(); return; }
    const b = h.b;
    const bt = BUG_TEXT[b.id] ?? {};
    d.innerHTML = `<div class="detail rd">
      <h3><span class="tag err">${b.id}</span>缺陷详情<span class="tag ${b.stc}">${b.st}</span></h3>
      <div class="chain-note">归属：${h.slug ? `${p.name} ▸ ${findProp(h.slug)?.pr.ti}` : `${p.name}（项目级）`}</div>
      <div class="rd-sec">
        <div class="ob-kv"><span class="k">摘要</span><span>${b.s}</span></div>
        <div class="ob-kv"><span class="k">缺陷描述</span><span class="rd-p">${bt.bug ?? "（待补充）"}</span></div>
        <div class="ob-kv"><span class="k">触发条件</span><span class="rd-p">${bt.trigger ?? "（待补充）"}</span></div>
        <div class="ob-kv"><span class="k">预期</span><span class="rd-p">${bt.expected ?? "（待补充）"}</span></div>
        <div class="ob-kv"><span class="k">实际</span><span class="rd-p">${bt.actual ?? "（待补充）"}</span></div>
        <div class="ob-kv"><span class="k">错误类型</span><span class="tag">${b.et}</span></div>
      </div>
      ${b.recur ? recurChainHTML(b) : ""}
    </div>`;
  } else if (sel.kind === "journey") {
    const e = journeyList(p).find((x) => x.j.nm === sel.jn);
    if (!e) { sel = null; renderDetail(); return; }
    const steps = JOURNEY_STEPS[e.j.nm] ?? [];
    d.innerHTML = `<div class="detail rd">
      <h3>测试旅程：${e.j.nm}<span class="tag ${e.j.risk === "高" ? "err" : e.j.risk === "中" ? "warn" : "ok"}">风险 ${e.j.risk}</span></h3>
      <div class="chain-note">归属：${p.name} ▸ ${findProp(e.slug)?.pr.ti}</div>
      ${steps.length ? `<div class="rd-sec"><div class="rd-h">步骤</div>
        ${steps.map((s, i) => `<div class="rd-step"><span class="tag acc">${i + 1}</span>
          <div class="rd-step-body">
            <div class="rd-gwt"><span class="k">Given</span><span>${s.g}</span></div>
            <div class="rd-gwt"><span class="k">When</span><span>${s.w}</span></div>
            <div class="rd-gwt"><span class="k">Then</span><span>${s.t}</span></div>
          </div></div>`).join("")}</div>` : `<div class="ob-nomatch">（步骤待补）</div>`}
      <div class="ob-kv"><span class="k">最近运行</span><span class="tag ${e.j.runs.includes("✓") ? "ok" : "err"}">${e.j.runs}</span></div>
      <div class="ob-kv"><span class="k">项目测试</span><span class="tag">契约 ${p.projectTests.contracts}</span><span class="tag ok">通过 ${p.projectTests.runs.pass}</span><span class="tag err">失败 ${p.projectTests.runs.fail}</span></div>
      <div class="chain-note">证据债务：${p.projectTests.runs.debt}</div>
    </div>`;
  }
}

function render() { renderTree(); renderDetail(); }

/* 树点击：分组行 = 展开/收起；叶子行 = 选中 → 详情；行内动作按钮单独分流 */
function onTreeClick(el, target) {
  const act = target.closest(".ob-act");
  if (act) {
    const [rmId, phNo] = act.dataset.add.split(":");
    const rm = curProject().roadmaps.find((r) => r.id === rmId);
    const ph = rm?.phases.find((x) => x.no === phNo);
    if (ph) {
      draftSeq += 1;
      const slug = `draft-${draftSeq}`;
      ph.proposals.push({
        slug, ti: `新提案草稿 ${draftSeq}`, st: "草稿", stc: "idle", intent: "new-feature", updated: "今天",
        chain: { prd: "—", tech: "—", tasks: "—", ac: "—" }, tasks: [], bugs: [], tests: { journeys: [] },
      });
      collapsed.delete(`ph:${rmId}:${phNo}`);
      collapsed.delete(`p:${slug}`);
      sel = { kind: "prop", slug };
    }
    render();
    return;
  }
  const key = el.dataset.key;
  if (!key) return;
  /* 分组行（含实体库两组）：开合切换，稳定 key 存 collapsed Set */
  if (key.startsWith("rm:") || key.startsWith("ph:") || key.startsWith("p:") || key.startsWith("fd:") || key.startsWith("tk:") || key.startsWith("ent-")) {
    collapsed.has(key) ? collapsed.delete(key) : collapsed.add(key);
    renderTree();
    return;
  }
  /* 占位行：不可选 */
  if (key.startsWith("phn:")) return;
  if (key.startsWith("doc:")) { const [, slug, doc] = key.split(":"); sel = { kind: "doc", slug, doc }; }
  else if (key.startsWith("t:")) { const [, slug, ...tid] = key.split(":"); sel = { kind: "task", slug, tid: tid.join(":") }; }
  else if (key.startsWith("b:")) sel = { kind: "bug", bug: key.slice(2) };
  else if (key.startsWith("j:")) sel = { kind: "journey", jn: el.querySelector(".lbl").textContent };
  render();
}

window.onProjectChange = () => {
  sel = { kind: "prop", slug: state.prop };
  $("#obSearch").value = "";
  render();
};

document.addEventListener("DOMContentLoaded", () => {
  sel = { kind: "prop", slug: state.prop };
  $("#obTree").addEventListener("click", (e) => {
    const el = e.target.closest(".ob-row");
    if (el) onTreeClick(el, e.target);
  });
  /* 详情面板：锚点平滑滚动 / 任务行展开 / 缺陷行跳选 */
  $("#obDetail").addEventListener("click", (e) => {
    const anchor = e.target.closest("[data-anchor]");
    if (anchor) {
      const sec = $("#" + anchor.dataset.anchor);
      if (sec && typeof sec.scrollIntoView === "function") sec.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const tk = e.target.closest("[data-tk]");
    if (tk) {
      expandedTk.has(tk.dataset.tk) ? expandedTk.delete(tk.dataset.tk) : expandedTk.add(tk.dataset.tk);
      renderDetail();
      return;
    }
    const bg = e.target.closest("[data-bug]");
    if (bg) { sel = { kind: "bug", bug: bg.dataset.bug }; render(); }
  });
  const searchInput = $("#obSearch");
  searchInput.addEventListener("input", renderTree);
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { searchInput.value = ""; renderTree(); }
  });
  $("#obClear").addEventListener("click", () => { searchInput.value = ""; renderTree(); searchInput.focus(); });
  render();
});
