"use strict";
/* 共享核心：数据 + 侧栏（项目手风琴·会话按项目组织）+ 通用件接线。
   主区布局由各变体页（variant-a/b/d/e.html）内联脚本渲染。 */

const ICONS = {
  branch: '<svg class="ico" viewBox="0 0 16 16"><circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="3.5" r="1.6"/><path d="M4 5.1v5.8M5.6 3.5H12M12 5.1c0 3-3 3.4-5.4 4.2"/></svg>',
  check: '<svg class="ico" viewBox="0 0 16 16" style="width:12px;height:12px"><path d="m3.5 8.5 3 3 6-7"/></svg>',
  close: '<svg class="ico" viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
};

const MOCK = {
  projects: [
    {
      name: "dsh-forge", state: "acc", open: true,
      worktrees: [
        { name: "main", kind: "main", status: "idle" },
        { name: "feat/pluginize", kind: "feature", status: "ok" },
        { name: "fix/acl-grant", kind: "fix", status: "idle" },
      ],
      sessions: [
        { id: 127, title: "重构任务循环", wt: "feat/pluginize" },
        { id: 124, title: "提案评审", wt: "feat/pluginize" },
      ],
      roadmaps: [
        {
          id: "rm-v1", name: "v1 插件化线", phases: [
            {
              no: "P1", name: "服务面插件化", eta: "10 月", pct: 80,
              proposals: [
                {
                  slug: "forge-pluginization", ti: "dsh-forge 插件化：退役独立产品", st: "已接受", stc: "ok",
                  intent: "new-feature", updated: "今天", chain: { prd: "done", tech: "done", tasks: "3/7", ac: "进行中" },
                  tasks: [
                    { id: "T-07", ti: "core 服务端入口 + Schemastery Config", st: "in_progress", ac: "3/5", gate: "test ✗" },
                    { id: "T-08", ti: "worktree ↔ 工作区映射服务", st: "pending", ac: "0/4", gate: "" },
                    { id: "T-09", ti: "workbench 面板注册骨架", st: "pending", ac: "0/6", gate: "" },
                    { id: "T-11", ti: "目录选择器取消残留回归", st: "blocked", ac: "1/3", gate: "ACL 时序" },
                    { id: "T-13", ti: "/api/forge/* 本机接口五通道", st: "in_progress", ac: "2/3", gate: "fmt ✓" },
                    { id: "T-14", ti: "peerDependencies 预发布范围声明", st: "completed", ac: "3/3", gate: "四门 ✓" },
                  ],
                  bugs: [{ id: "f9a23367", s: "可继承 ACE 授权满树传播阻塞发送", et: "时序", st: "已修复", stc: "ok", recur: 0 }],
                  tests: { journeys: [{ nm: "安装→启用→面板加载", risk: "高", runs: "✓ 12/12" }, { nm: "worktree 归属 WYSIWYG", risk: "高", runs: "✓ 8/8" }] },
                },
                {
                  slug: "plugin-installer-probe", ti: "安装通道全周期探针", st: "已接受", stc: "ok",
                  intent: "spike", updated: "3 天前", chain: { prd: "done", tech: "done", tasks: "4/4", ac: "已验收" },
                  tasks: [{ id: "T-05", ti: "pnpm pack 产物校验脚本", st: "completed", ac: "4/4", gate: "四门 ✓" }],
                  bugs: [], tests: { journeys: [{ nm: "本地 .tgz 安装重启", risk: "中", runs: "✓ 4/4" }] },
                },
              ],
            },
            {
              no: "P2", name: "工作台 UI 迁移", eta: "11 月", pct: 35,
              proposals: [{
                slug: "forge-workbench-ui", ti: "forge-workbench 工作台 UI", st: "评审中", stc: "warn",
                intent: "new-feature", updated: "今天", chain: { prd: "done", tech: "cur", tasks: "—", ac: "—" },
                tasks: [{ id: "T-15", ti: "面板注册参数与 layout 裁定", st: "pending", ac: "0/2", gate: "" }],
                bugs: [
                  { id: "open-1", s: "官方 peer 预发布范围 ERESOLVE（待复现）", et: "装配", st: "开放", stc: "err", recur: 0 },
                  { id: "open-2", s: "窄容器下 conversation 浮层遮挡格头", et: "布局", st: "开放", stc: "err", recur: 0 },
                ],
                tests: { journeys: [{ nm: "模式切换会话筛选", risk: "中", runs: "✓ 5/5" }] },
              }],
            },
            { no: "P3", name: "独立产品退役", eta: "12 月", pct: 0, proposals: [] },
          ],
        },
        {
          id: "rm-v2", name: "v2 生态线", phases: [{
            no: "P1", name: "市场上架准备", eta: "Q1", pct: 10,
            proposals: [
              {
                slug: "market-acceptance", ti: "工作台市场上架准备", st: "草稿", stc: "idle",
                intent: "new-feature", updated: "1 周前", chain: { prd: "cur", tech: "—", tasks: "—", ac: "—" },
                tasks: [], bugs: [], tests: { journeys: [] },
              },
              {
                slug: "mobile-pluginize", ti: "mobile 端随核迁移", st: "已否决", stc: "err",
                intent: "new-feature", updated: "2 周前", chain: { prd: "—", tech: "—", tasks: "—", ac: "—" },
                tasks: [], bugs: [], tests: { journeys: [] },
              },
            ],
          }],
        },
      ],
      projectBugs: [
        { id: "a50db966", s: "换线链接闪屏（中间态落空态分支）", et: "状态机", st: "已修复", stc: "ok", recur: 1 },
        { id: "open-3", s: "暗色主题下 sdot warn 对比度不足", et: "可访问性", st: "开放", stc: "err", recur: 0 },
      ],
      projectTests: { contracts: 14, runs: { pass: 26, fail: 1, debt: "e2e 真机证据 ×2 未清" } },
    },
    {
      name: "proj-beta", state: "warn", open: false,
      worktrees: [{ name: "main", kind: "main", status: "warn" }],
      sessions: [{ id: 129, title: "spike 会话", wt: "main" }],
      roadmaps: [{
        id: "rm-b1", name: "探索线", phases: [{
          no: "P1", name: "可行性验证", eta: "11 月", pct: 40,
          proposals: [{
            slug: "spike-feasibility", ti: "可行性验证", st: "已接受", stc: "ok",
            intent: "spike", updated: "5 天前", chain: { prd: "done", tech: "done", tasks: "2/2", ac: "已验收" },
            tasks: [{ id: "T-01", ti: "探针脚本", st: "completed", ac: "2/2", gate: "四门 ✓" }],
            bugs: [], tests: { journeys: [] },
          }],
        }],
      }],
      projectBugs: [], projectTests: { contracts: 2, runs: { pass: 4, fail: 0, debt: "—" } },
    },
  ],
};

const state = { project: "dsh-forge", roadmap: "rm-v1", worktree: null, prop: "forge-pluginization" };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function curProject() { return MOCK.projects.find((p) => p.name === state.project); }
function curRoadmap() { return curProject().roadmaps.find((r) => r.id === state.roadmap) ?? curProject().roadmaps[0]; }
function findProp(slug) {
  for (const r of curProject().roadmaps) for (const ph of r.phases) for (const pr of ph.proposals)
    if (pr.slug === slug) return { pr, phase: ph, rm: r };
  return null;
}
function allProps(p) { return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals)); }

/* 侧栏（项目 + 会话，无视图导航） */
function renderSidebar() {
  $("#projAcc").innerHTML = MOCK.projects.map((p) => `
    <div class="fw-proj${p.open ? " open" : ""}" data-p="${p.name}">
      <div class="fw-proj-h${p.name === state.project ? " active" : ""}" role="button" tabindex="0">
        <span class="chev">▶</span><span class="sdot ${p.state}"></span><span class="name">${p.name}</span>
        <span class="cnt">${p.sessions.length} 会话</span>
      </div>
      <div class="fw-sessions">
        ${p.sessions.map((s, i) => `<div class="fw-sess${i === p.sessions.length - 1 && p.name === state.project ? " active" : ""}">
          <span class="t">#${s.id} ${s.title}</span><span class="wt">${s.wt}</span></div>`).join("")}
        <button class="fw-new-sess" data-p="${p.name}">＋ 新会话</button>
      </div>
    </div>`).join("");
  $$("#projAcc .fw-proj-h").forEach((h) => h.addEventListener("click", () => {
    const p = MOCK.projects.find((x) => x.name === h.closest(".fw-proj").dataset.p);
    p.open = !p.open;
    if (p.name !== state.project) { state.project = p.name; state.roadmap = p.roadmaps[0].id; state.prop = allProps(p)[0]?.slug ?? null; state.worktree = null; if (window.onProjectChange) window.onProjectChange(); }
    renderSidebar();
  }));
  $$("#projAcc .fw-sess").forEach((s) => s.addEventListener("click", () => {
    const pname = s.closest(".fw-proj").dataset.p;
    if (pname !== state.project) {   // 点他项目会话 = 主区切到对应项目
      const p = MOCK.projects.find((x) => x.name === pname);
      state.project = pname; state.roadmap = p.roadmaps[0].id;
      state.prop = allProps(p)[0]?.slug ?? null; state.worktree = null;
      MOCK.projects.forEach((x) => (x.open = x === p));
      renderSidebar();
      if (window.onProjectChange) window.onProjectChange();
    }
    $$("#projAcc .fw-sess").forEach((x) => x.classList.remove("active"));
    s.classList.add("active"); $("#conv").classList.remove("collapsed");
  }));
  $$("#projAcc .fw-new-sess").forEach((b) => b.addEventListener("click", () => $("#dirModal").classList.add("show")));
}

/* 提案链 HTML（各变体详情共用） */
function chainHTML(hit) {
  const pr = hit.pr;
  const cN = (label, st) => `<span class="chain-node ${st === "done" ? "done" : st === "cur" ? "cur" : ""}">${st === "done" ? ICONS.check : ""}${label}${st === "cur" ? " ·进行中" : ""}</span>`;
  return `
    <h3>${pr.ti}<span class="tag ${pr.stc}">${pr.st}</span><span class="tag acc">${pr.intent}</span></h3>
    <div class="chain-note">归属：${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} · 更新 ${pr.updated}</div>
    <div class="chain">
      ${cN("提案", "done")}<span class="chain-arrow">→</span>
      ${cN("PRD", pr.chain.prd)}<span class="chain-arrow">→</span>
      ${cN("技术设计", pr.chain.tech)}<span class="chain-arrow">→</span>
      ${cN("任务 " + pr.chain.tasks, pr.chain.tasks === "—" ? "" : "cur")}<span class="chain-arrow">→</span>
      ${cN("验收 " + pr.chain.ac, pr.chain.ac === "已验收" ? "done" : "")}
    </div>
    ${pr.tasks.map((t) => `<div class="att-row"><span class="kind">${t.id}</span><span class="txt">${t.ti}</span>
      <span class="tag">${t.st === "in_progress" ? "进行" : t.st === "blocked" ? "阻塞" : t.st === "completed" ? "完成" : "待办"}</span>
      <span class="tag">AC ${t.ac}</span>${t.gate ? `<span class="tag ${t.gate.includes("✗") ? "err" : "ok"}">${t.gate}</span>` : ""}</div>`).join("")}`;
}

document.addEventListener("DOMContentLoaded", () => {
  renderSidebar();
  $("#themeToggle")?.addEventListener("click", () => document.body.toggleAttribute("data-ds-dark-theme"));
  $("#registerBtn")?.addEventListener("click", () => $("#dirModal").classList.add("show"));
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".new-session-cta")) return;
    const p = curProject();
    if (!p.worktrees.includes(state.worktree)) state.worktree = p.worktrees[1] ?? p.worktrees[0];
    const wt = state.worktree.name;
    p.sessions.push({ id: 128, title: `新会话 @${wt}`, wt });
    MOCK.projects.forEach((x) => (x.open = x === p));
    renderSidebar();
    $("#conv").classList.remove("collapsed");
    $("#draft").value = `在 ${wt} 上开始……`;
    $("#draft").focus();
  });
  const modal = $("#dirModal");
  $$("#dirList .dir-row").forEach((r) => r.addEventListener("click", () => { $$("#dirList .dir-row").forEach((x) => x.classList.remove("selected")); r.classList.add("selected"); }));
  $("#dirCancel").addEventListener("click", () => modal.classList.remove("show"));
  $("#dirConfirm").addEventListener("click", () => modal.classList.remove("show"));
  $("#dirClose").addEventListener("click", () => modal.classList.remove("show"));
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.remove("show"); });
  $("#convToggle").addEventListener("click", () => $("#conv").classList.toggle("collapsed"));
  $$(".conv-tab").forEach((t) => t.addEventListener("click", () => { $$(".conv-tab").forEach((x) => x.classList.remove("active")); t.classList.add("active"); }));
});
