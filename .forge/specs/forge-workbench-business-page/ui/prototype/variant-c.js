"use strict";
/* 方案 C · 研发活动顺次线：六列流程道（想法→提案评审→PRD→技术设计→任务实施→验收交付）
   提案按 chain 状态映射到对应活动列；详情 = 居中 dialog 三页签（提案文档/feature 文档/任务）。 */

/* ── 工具 ── */
const escC = (s) => String(s);
const T_ST_C = { in_progress: ["进行", "acc"], blocked: ["阻塞", "err"], completed: ["完成", "ok"], pending: ["待办", ""] };
const stDotC = (st) => ({ in_progress: "acc", blocked: "err", completed: "ok" })[st] || "idle";
const acMarkC = (m) => `<b class="${m === "✓" ? "ok" : m === "✗" ? "err" : ""}">${m}</b>`;
const acFracC = (ac) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(ac || ""); return m ? +m[1] / +m[2] : 0; };

/* ── 本地硬编码详情映射（key = slug / 任务 id）── */
const DETAIL_C = {
  props: {
    "forge-pluginization": {
      prd: ["独立产品形态退役，能力以插件包承载", "装配缝只走官方机制：loader / plugin-manager / 服务键", "对官方机械零拦截，非介入面零行为差异", "外部依赖装配面结算门 = 真机端到端取证", "插件可移植：装配缝归属插件域，宿主只做 wiring"],
      modules: ["plugin-forge（编排内核）", "plugin-workbench（面板装配）", "plugins/git-worktree（样例插件）", "worktree ↔ 工作区映射服务", "/api/forge/* 本机五通道"],
    },
    "plugin-installer-probe": { prd: ["验证 .tgz 产物完整性", "验证本地安装→重启→装载链路"], modules: ["pack 校验脚本", "双真源校验器"] },
    "forge-workbench-ui": { prd: ["单项目主区无 tab 导航", "conversation 由宿主节点渲染", "业务页零复制聊天界面"], modules: ["侧栏（项目手风琴）", "顺次线 / 泳道 / 看板变体", "居中详情 dialog"] },
    "market-acceptance": { prd: ["市场上架合规清单梳理"], modules: [] },
    "mobile-pluginize": { rejected: "mobile 端随核迁移与官方 mono-repo 路线冲突：官方已规划同语义能力，自建迁移徒增维护面；裁决记录于 2 周前评审。" },
    "spike-feasibility": { prd: ["验证插件装载可行性"], modules: ["探针脚本"] },
  },
  tasks: {
    "T-07": { acs: ["✓", "✓", "✓", "✗", "·"], gates: ["✓", "✓", "✓", "✗"] },
    "T-08": { acs: ["·", "·", "·", "·"], gates: ["—", "—", "—", "—"] },
    "T-09": { acs: ["·", "·", "·", "·", "·", "·"], gates: ["—", "—", "—", "—"] },
    "T-11": { acs: ["✓", "✗", "·"], gates: ["—", "—", "—", "—"], blocked: "NTFS 可继承 ACE 授权满树传播独占 1 核，阻塞发送链路；等待预铸时序 + 上界方案落地后复跑。" },
    "T-13": { acs: ["✓", "✓", "·"], gates: ["✓", "✓", "✓", "—"] },
    "T-14": { acs: ["✓", "✓", "✓"], gates: ["✓", "✓", "✓", "✓"] },
    "T-15": { acs: ["·", "·"], gates: ["—", "—", "—", "—"] },
    "T-05": { acs: ["✓", "✓", "✓", "✓"], gates: ["✓", "✓", "✓", "✓"] },
    "T-01": { acs: ["✓", "✓"], gates: ["✓", "✓", "✓", "✓"] },
  },
};
const DEPS_C = { "T-08": ["T-07"], "T-09": ["T-07"], "T-13": ["T-07"], "T-14": ["T-13"], "T-15": ["T-09"] };
const taskDetailC = (t) => {
  const d = DETAIL_C.tasks[t.id];
  if (d) return d;
  const m = /(\d+)\s*\/\s*(\d+)/.exec(t.ac || "");
  const [n, tot] = m ? [+m[1], +m[2]] : [0, 0];
  return { acs: Array.from({ length: tot }, (_, i) => (i < n ? "✓" : "·")), gates: t.st === "completed" ? ["✓", "✓", "✓", "✓"] : ["—", "—", "—", "—"] };
};
const propDetailC = (pr) => DETAIL_C.props[pr.slug] ?? { prd: [], modules: [] };

/* ── 列定义与提案→列映射 ── */
const COLS = [
  { key: "idea", nm: "想法/草稿" },
  { key: "review", nm: "提案评审" },
  { key: "prd", nm: "PRD" },
  { key: "tech", nm: "技术设计" },
  { key: "tasks", nm: "任务实施" },
  { key: "ac", nm: "验收交付" },
];
function propCol(pr) {
  if (pr.st === "已否决") return "review";
  if (pr.st === "草稿") return "idea";
  if (pr.st === "评审中") return "review";
  /* 已接受：沿链找当前活动 */
  if (pr.chain.ac === "已验收") return "ac";
  if (pr.chain.tasks !== "—" && !tasksDoneC(pr)) return "tasks";
  if (pr.chain.prd !== "done") return "prd";
  if (pr.chain.tech !== "done") return "tech";
  return "tasks";
}
const tasksDoneC = (pr) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(pr.chain.tasks); return !!m && +m[1] >= +m[2]; };
/* 各列「该活动已完成」判据（驱动列头完成度小条；否决不计） */
const COL_DONE = {
  idea: () => false,
  review: (pr) => pr.st === "已接受" || pr.st === "评审中",
  prd: (pr) => pr.chain.prd === "done",
  tech: (pr) => pr.chain.tech === "done",
  tasks: (pr) => tasksDoneC(pr),
  ac: (pr) => pr.chain.ac === "已验收",
};
/* 卡片「阶段内进度」文案 */
function colProgText(pr, col) {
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

/* ── 数据聚合 ── */
function projTasksC(p) { return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm: r }))))); }
function projBugsC(p) {
  const fromProps = p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.bugs.map((b) => ({ b, pr, ph, rm: r })))));
  return [...fromProps, ...(p.projectBugs || []).map((b) => ({ b, pr: null, ph: null, rm: null }))];
}
function projTestsC(p) { return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tests.journeys.map((j) => ({ j, pr, ph, rm: r }))))); }

/* ── 顶栏 ── */
function renderTopC(root) {
  const p = curProject(), rm = curRoadmap();
  const props = allProps(p);
  const tasks = projTasksC(p);
  const bugs = projBugsC(p);
  const openBugs = bugs.filter((x) => x.b.stc === "err").length;
  const fixedBugs = bugs.length - openBugs;
  const active = props.filter((pr) => pr.st !== "草稿" && pr.st !== "已否决" && pr.chain.ac !== "已验收").length;
  const accepted = props.filter((pr) => pr.chain.ac === "已验收").length;
  const unfinished = tasks.filter((x) => x.t.st !== "completed").length;
  root.innerHTML = `
    <div class="vc-top">
      <span class="proj">${escC(p.name)}</span>
      <span class="rm-row">${p.roadmaps.map((r) => `<button class="rm-chip${r.id === rm.id ? " active" : ""}" data-rm="${r.id}">${escC(r.name)}</button>`).join("")}</span>
      <span class="kpis">
        <span class="vc-kpi">活跃提案 <b>${active}</b></span>
        <span class="vc-kpi">未完成任务 <b>${unfinished}</b></span>
        <span class="vc-kpi${openBugs ? " err" : ""}">开放缺陷 <b>${openBugs}</b></span>
        <span class="vc-kpi">已验收 <b>${accepted}</b></span>
      </span>
      <button class="btn info sm new-session-cta">在此工作区新建会话</button>
    </div>`;
}

/* ── 活动顺次线 ── */
function renderFlowC(root) {
  const p = curProject(), rm = curRoadmap();
  const live = rm.phases.flatMap((ph) => ph.proposals.filter((pr) => pr.st !== "已否决").map((pr) => ({ pr, ph })));
  const rejected = rm.phases.flatMap((ph) => ph.proposals.filter((pr) => pr.st === "已否决").map((pr) => ({ pr, ph })));
  root.innerHTML = `
    <div class="vc-flow"><div class="vc-cols">
      ${COLS.map((c, ci) => {
        const items = ci === 1 ? [...live.filter((x) => propCol(x.pr) === c.key), ...rejected] : live.filter((x) => propCol(x.pr) === c.key);
        const doneN = live.filter((x) => COL_DONE[c.key](x.pr)).length;
        const pct = live.length ? Math.round((doneN / live.length) * 100) : 0;
        const emptyTxt = { idea: "＋ 新想法", review: "无待评审提案", prd: "PRD 队列空闲", tech: "设计队列空闲", tasks: "无实施中任务", ac: "尚无验收交付" }[c.key];
        return `
        <div class="vc-colwrap">
          ${ci > 0 ? `<div class="vc-arrow"><span>→</span></div>` : ""}
          <div class="vc-col" data-col="${c.key}">
            <div class="vc-col-h">
              <span class="t">${c.nm}<span class="n">${items.length}</span></span>
              <div class="bar"><i style="width:${pct}%"></i></div>
            </div>
            <div class="vc-col-body">
              ${items.length ? items.map(({ pr, ph }) => `
                <div class="vc-card${pr.st === "已否决" ? " rejected" : ""}" data-prop="${pr.slug}" title="${pr.st === "已否决" ? "已否决提案（降权展示）" : escC(pr.ti)}">
                  <div class="h"><span class="sdot ${pr.stc}"></span><span class="ti">${escC(pr.ti)}</span></div>
                  <span class="slug">${pr.slug}</span>
                  <div class="own"><span class="tag acc">${escC(rm.name)} · ${escC(ph.no)} ${escC(ph.name)}</span></div>
                  <span class="prog">${escC(colProgText(pr, c.key))}</span>
                </div>`).join("") : `<div class="vc-empty" data-emptycol="${c.key}">${emptyTxt}</div>`}
            </div>
          </div>
        </div>`;
      }).join("")}
    </div></div>`;
}

/* ── 底部摘要条 ── */
function renderSumC(root) {
  const p = curProject();
  const tasks = projTasksC(p);
  const bugs = projBugsC(p);
  const tests = projTestsC(p);
  const openBugs = bugs.filter((x) => x.b.stc === "err").length;
  const fixedBugs = bugs.length - openBugs;
  const n = (st) => tasks.filter((x) => x.t.st === st).length;
  root.innerHTML = `
    <div class="vc-sum">
      <span class="seg">任务（进行 <b>${n("in_progress")}</b> · 阻塞 <b class="${n("blocked") ? "err" : ""}">${n("blocked")}</b>）</span>
      <span class="sep">｜</span>
      <span class="seg click" id="vcSumBugs" title="点击查看缺陷列表">缺陷（开放 <b>${openBugs}</b> / 已修复 <b>${fixedBugs}</b>）</span>
      <span class="sep">｜</span>
      <span class="seg click" id="vcSumTests" title="点击查看测试详情">测试（旅程 <b>${tests.length}</b> · 运行 <b class="${p.projectTests.runs.fail ? "err" : "ok"}">pass ${p.projectTests.runs.pass}/fail ${p.projectTests.runs.fail}</b> · 证据债务 <span class="tag warn">${escC(p.projectTests.runs.debt)}</span>）</span>
    </div>`;
}

/* ── dialog ── */
let dlgTab = "doc";
function openDlgC(title, tabs, bodies) {
  dlgTab = Object.keys(bodies)[0];
  const mask = $("#vcDlg");
  $("#vcDlgTitle").textContent = title;
  $("#vcDlgTabs").innerHTML = tabs.map((t) => `<button class="vc-tab" data-tab="${t.key}">${t.nm}</button>`).join("");
  $("#vcDlgTabs")._bodies = bodies;
  setDlgTab(dlgTab);
  mask.classList.add("show");
  $("#vcDlgTabs").onclick = (e) => { const b = e.target.closest(".vc-tab"); if (b) setDlgTab(b.dataset.tab); };
  $("#vcDlgX").onclick = closeDlgC;
}
function setDlgTab(key) {
  dlgTab = key;
  $$("#vcDlgTabs .vc-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === key));
  $("#vcDlgBody").innerHTML = $("#vcDlgTabs")._bodies[key] || "";
  $("#vcDlgBody").onclick = (e) => {   /* 任务行内展开（事件委托） */
    const h = e.target.closest(".vc-task-h");
    if (h) h.closest(".vc-task").classList.toggle("open");
  };
}
function closeDlgC() { $("#vcDlg").classList.remove("show"); }

/* 页签 1：提案文档 */
function tabDocHTML(hit) {
  const pr = hit.pr, d = propDetailC(pr);
  if (pr.st === "已否决") {
    return `<div class="vc-reject-note"><b>否决说明</b> — ${escC(d.rejected || "该提案经评审裁决否决，不再推进；链路停在提案节点。")}</div>${chainHTML(hit)}`;
  }
  return `
    ${chainHTML(hit)}
    <div class="detail">
      <div class="vc-sec-h">PRD · 要点</div>
      ${d.prd.length ? `<ul class="vc-list">${d.prd.map((s) => `<li>${escC(s)}</li>`).join("")}</ul>` : `<div class="vc-doc-group-note">尚无 PRD 要点</div>`}
      <div class="vc-sec-h">技术设计 · 模块清单</div>
      ${d.modules.length ? `<ul class="vc-list">${d.modules.map((s) => `<li>${escC(s)}</li>`).join("")}</ul>` : `<div class="vc-doc-group-note">尚无模块清单</div>`}
    </div>`;
}

/* 页签 2：feature 文档 */
function tabDocsHTML(hit) {
  const pr = hit.pr;
  if (pr.st === "已否决") {
    return `<div class="vc-reject-note">提案已否决，feature 文档链未创建：${escC(propDetailC(pr).rejected || "评审裁决否决，不再推进。")}</div>`;
  }
  if (pr.st !== "已接受") {
    return `
      <div class="vc-doc-group-note">未建链 —— accept 时自动创建以下文档结构（当前状态：${escC(pr.st)}）</div>
      <div class="vc-list-rows">${featureDocsC(pr).map((f) => `<div class="vc-doc-row dim"><span class="sdot idle"></span><span class="nm">${f.nm}</span><span class="st">未创建</span></div>`).join("")}</div>`;
  }
  return `<div class="vc-list-rows">${featureDocsC(pr).map((f) => `
    <div class="vc-doc-row${f.on ? "" : " dim"}"><span class="sdot ${f.on ? "ok" : "idle"}"></span><span class="nm">${f.nm}</span><span class="st">${f.st}</span></div>`).join("")}</div>`;
}
function featureDocsC(pr) {
  const c = pr.chain;
  const acc = pr.st === "已接受";
  const stOf = (on, label) => acc ? (on ? "已产出" : "未产出") : label;
  return [
    { nm: "proposal.md", on: true, st: stOf(true, "—") },
    { nm: "prd/prd-spec.md", on: c.prd === "done", st: c.prd === "cur" ? "撰写中" : stOf(c.prd === "done", "—") },
    { nm: "prd/user-stories.md", on: c.prd === "done", st: stOf(c.prd === "done", "—") },
    { nm: "prd/ui-functions.md", on: c.prd === "done", st: stOf(c.prd === "done", "—") },
    { nm: "design/tech-design.md", on: c.tech === "done", st: c.tech === "cur" ? "设计中" : stOf(c.tech === "done", "—") },
    { nm: "design/er-diagram.md", on: c.tech === "done", st: stOf(c.tech === "done", "—") },
    { nm: "tasks/task-breakdown.md", on: tasksDoneC(pr) || c.tasks !== "—", st: c.tasks !== "—" ? `任务 ${c.tasks}` : stOf(false, "—") },
    { nm: "testing/journeys.md", on: c.ac === "已验收", st: stOf(c.ac === "已验收", "—") },
    { nm: "testing/contracts.md", on: c.ac === "已验收", st: stOf(c.ac === "已验收", "—") },
  ];
}

/* 页签 3：任务 */
function tabTasksHTML(hit) {
  const pr = hit.pr;
  if (!pr.tasks.length) return `<div class="vc-doc-group-note">该提案尚未拆解任务${pr.st === "已接受" ? "（等待 breakdown）" : "（accept 后进入流程）"}</div>`;
  const gateNm = ["compile", "fmt", "lint", "test"];
  return `<div class="vc-list-rows">${pr.tasks.map((t) => {
    const d = taskDetailC(t);
    const [lbl, cls] = T_ST_C[t.st] ?? [t.st, ""];
    const deps = DEPS_C[t.id] || [];
    return `
      <div class="vc-task">
        <div class="vc-task-h">
          <span class="chev">▶</span>
          <span class="sdot ${stDotC(t.st)}"></span>
          <span class="id">${t.id}</span><span class="ti">${escC(t.ti)}</span>
          ${deps.length ? `<span class="dep">← ${deps.join(" ← ")}</span>` : ""}
          <span class="tag ${cls}">${lbl}</span><span class="tag">AC ${t.ac}</span>
          ${t.gate ? `<span class="tag ${t.gate.includes("✗") ? "err" : "ok"}">${escC(t.gate)}</span>` : ""}
        </div>
        <div class="vc-task-x">
          <div class="vc-acrow">${d.acs.map((m, i) => `<span class="vc-ac ${m === "✓" ? "ok" : m === "✗" ? "err" : ""}">AC-${i + 1} ${acMarkC(m)}</span>`).join("")}</div>
          <div class="vc-gates">${gateNm.map((g, i) => `<span>${g} ${acMarkC(d.gates[i])}</span>`).join("")}</div>
          ${t.st === "blocked" ? `<div class="vc-blocked">阻塞：${escC(d.blocked || t.gate || "待补充")}</div>` : ""}
        </div>
      </div>`;
  }).join("")}</div>`;
}

function openPropDlg(hit) {
  const pr = hit.pr;
  const title = pr.st === "已否决" ? "提案详情（已否决）" : "提案详情";
  openDlgC(title, [
    { key: "doc", nm: "提案文档" },
    { key: "docs", nm: "feature 文档" },
    { key: "tasks", nm: `任务 · ${pr.tasks.length}` },
  ], {
    doc: tabDocHTML(hit),
    docs: tabDocsHTML(hit),
    tasks: tabTasksHTML(hit),
  });
}

/* 摘要条 dialog：缺陷 / 测试 */
function openBugsDlg() {
  const p = curProject();
  const bugs = projBugsC(p);
  $("#vcDlgTitle").textContent = "缺陷台账";
  $("#vcDlgTabs").innerHTML = "";
  $("#vcDlgTabs")._bodies = null;
  $("#vcDlgTabs").onclick = null;
  $("#vcDlgBody").innerHTML = bugs.length ? `<div class="vc-list-rows">${bugs.map(({ b, pr, ph }) => `
    <div class="bug-row">
      <span class="id">${escC(b.id)}</span><span class="s" title="${escC(b.s)}">${escC(b.s)}</span>
      ${b.recur ? `<span class="recur">复发 ↻ ${b.recur}</span>` : ""}
      <span class="tag">${pr ? escC(ph.no + " · " + pr.ti) : "项目级"}</span>
      <span class="tag ${b.stc}">${escC(b.st)}</span><span class="tag">${escC(b.et)}</span>
    </div>`).join("")}</div>` : `<div class="vc-doc-group-note">无缺陷记录</div>`;
  $("#vcDlgBody").onclick = null;
  $("#vcDlg").classList.add("show");
  $("#vcDlgX").onclick = closeDlgC;
}
function openTestsDlg() {
  const p = curProject();
  const js = projTestsC(p);
  $("#vcDlgTitle").textContent = "测试概览";
  $("#vcDlgTabs").innerHTML = "";
  $("#vcDlgTabs")._bodies = null;
  $("#vcDlgTabs").onclick = null;
  $("#vcDlgBody").innerHTML = `
    <div class="detail">
      <h3>契约测试<span class="tag ok">${p.projectTests.contracts} specs</span></h3>
      <div class="chain-note">运行 pass ${p.projectTests.runs.pass} / fail ${p.projectTests.runs.fail} · 证据债务：${escC(p.projectTests.runs.debt)}</div>
    </div>
    <div class="vc-list-rows">${js.length ? js.map(({ j, pr }) => `
      <div class="test-card"><span class="nm">${escC(j.nm)}</span>
        <div class="meta"><span class="tag ${j.risk === "高" ? "err" : j.risk === "中" ? "warn" : ""}">风险 ${escC(j.risk)}</span>
        <span class="tag ${j.runs.includes("✗") ? "err" : "ok"}">${escC(j.runs)}</span><span class="tag">${escC(pr.slug)}</span></div>
      </div>`).join("") : `<div class="vc-doc-group-note">当前项目无旅程测试</div>`}</div>`;
  $("#vcDlgBody").onclick = null;
  $("#vcDlg").classList.add("show");
  $("#vcDlgX").onclick = closeDlgC;
}

/* ── 主区装配 ── */
function renderMainC() {
  const root = $("#cMain");
  root.innerHTML = `
    <div id="vcTop"></div>
    <div id="vcFlow"></div>
    <div id="vcSum"></div>
    <div class="vc-dlg" id="vcDlg">
      <div class="vc-dialog" role="dialog" aria-modal="true">
        <div class="vc-dialog-h"><span id="vcDlgTitle"></span><button class="btn ghost sm x" id="vcDlgX">×</button></div>
        <div class="vc-tabs" id="vcDlgTabs"></div>
        <div class="vc-dialog-b" id="vcDlgBody"></div>
      </div>
    </div>`;
  renderTopC($("#vcTop"));
  renderFlowC($("#vcFlow"));
  renderSumC($("#vcSum"));
  wireC();
}
function wireC() {
  $$("#vcTop .rm-chip").forEach((c) => c.addEventListener("click", () => {
    state.roadmap = c.dataset.rm;
    renderTopC($("#vcTop"));
    renderFlowC($("#vcFlow"));
    wireC();
  }));
  $$("#vcFlow .vc-card").forEach((el) => el.addEventListener("click", () => {
    const hit = findProp(el.dataset.prop);
    if (hit) openPropDlg(hit);
  }));
  $$("#vcFlow .vc-empty").forEach((el) => el.addEventListener("click", () => {
    /* 想法列引导 → 弹提案文档空 dialog（演示引导占位） */
    if (el.dataset.emptycol === "idea") openDlgC("新想法", [{ key: "doc", nm: "提案文档" }], { doc: `<div class="vc-doc-group-note">从一句话想法开始——创建后落为草稿提案，进入评审活动。</div>` });
  }));
  $("#vcSumBugs")?.addEventListener("click", openBugsDlg);
  $("#vcSumTests")?.addEventListener("click", openTestsDlg);
  $("#vcDlg").addEventListener("click", (e) => { if (e.target === $("#vcDlg")) closeDlgC(); });
}

/* 项目切换（core.js 侧栏回调）→ 整个主区重渲 */
window.onProjectChange = renderMainC;

document.addEventListener("DOMContentLoaded", () => {
  renderMainC();
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDlgC(); });
});
