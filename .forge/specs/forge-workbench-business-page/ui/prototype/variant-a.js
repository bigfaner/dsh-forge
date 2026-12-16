"use strict";
/* 方案 A · 指挥舱：主区 = 归属条+KPI 行 / Roadmap 泳道 + 右常驻板 / 底部任务执行带（列表·DAG·泳道三视图）/ 居中详情 dialog（链节点可展开） */

/* ── 工具 ── */
const esc = (s) => String(s);
const T_ST = { in_progress: ["进行", "acc"], blocked: ["阻塞", "err"], completed: ["完成", "ok"], pending: ["待办", ""] };
const acFrac = (ac) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(ac || ""); return m ? +m[1] / +m[2] : 0; };
const acParts = (ac) => { const m = /(\d+)\s*\/\s*(\d+)/.exec(ac || ""); return m ? [+m[1], +m[2]] : [0, 0]; };

function projectTasks(p) {
  return p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm: r })))));
}
function projectBugsAll(p) {
  const fromProps = p.roadmaps.flatMap((r) => r.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.bugs.map((b) => ({ b, pr, ph, rm: r })))));
  const fromProj = (p.projectBugs || []).map((b) => ({ b, pr: null, ph: null, rm: null }));
  return [...fromProps, ...fromProj];
}
const ownText = (hit) => hit.rm ? `${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.ph.no} ${hit.ph.name}` : `${curProject().name} · 项目级`;
const chainText = (x) => `${curProject().name} ▸ ${x.rm.name} ▸ ${x.ph.no} ${x.ph.name} ▸ ${x.pr.ti} ▸ ${x.t.id} ${x.t.ti}`;

/* ── 本地硬编码详情映射（key = slug / 任务 id）── */
const DETAIL = {
  props: {
    "forge-pluginization": {
      prd: [
        "独立产品形态退役，能力以插件包承载",
        "装配缝只走官方机制：loader / plugin-manager / 服务键",
        "对官方机械零拦截，非介入面零行为差异",
        "外部依赖装配面结算门 = 真机端到端取证",
        "插件可移植：装配缝归属插件域，宿主只做 wiring",
      ],
      modules: ["plugin-forge（编排内核）", "plugin-workbench（面板装配）", "plugins/git-worktree（样例插件）", "worktree ↔ 工作区映射服务", "/api/forge/* 本机五通道"],
      evidence: [
        { nm: "安装→启用→面板加载", r: "✓ 12/12" },
        { nm: "worktree 归属 WYSIWYG", r: "✓ 8/8" },
        { nm: "契约测试 pnpm test:contract", r: "✓ 14 specs" },
        { nm: "e2e 真机证据", r: "✗ 欠 ×2" },
      ],
    },
    "plugin-installer-probe": {
      prd: ["验证 .tgz 产物完整性", "验证本地安装→重启→装载链路"],
      modules: ["pack 校验脚本", "双真源校验器"],
      evidence: [{ nm: "本地 .tgz 安装重启", r: "✓ 4/4" }],
    },
    "forge-workbench-ui": {
      prd: ["单项目主区无 tab 导航", "conversation 由宿主节点渲染", "业务页零复制聊天界面"],
      modules: ["侧栏（项目手风琴）", "指挥舱 / 泳道 / 看板变体", "右滑详情抽屉"],
      evidence: [{ nm: "模式切换会话筛选", r: "✓ 5/5" }],
    },
    "market-acceptance": { prd: ["市场上架合规清单梳理"], modules: [], evidence: [] },
    "mobile-pluginize": { rejected: "mobile 端随核迁移与官方 mono-repo 路线冲突：官方已规划同语义能力，自建迁移徒增维护面；裁决记录于 2 周前评审。" },
    "spike-feasibility": { prd: ["验证插件装载可行性"], modules: ["探针脚本"], evidence: [{ nm: "探针回归", r: "✓ 2/2" }] },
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
const taskDetailOf = (t) => {
  const d = DETAIL.tasks[t.id];
  if (d) return d;
  const [n, tot] = acParts(t.ac);
  const acs = Array.from({ length: tot }, (_, i) => (i < n ? "✓" : "·"));
  return { acs, gates: t.st === "completed" ? ["✓", "✓", "✓", "✓"] : ["—", "—", "—", "—"] };
};
const propDetailOf = (pr) => DETAIL.props[pr.slug] ?? { prd: [], modules: [], evidence: [] };

/* ── 顶部：归属条 + KPI ── */
function renderTop(el) {
  const p = curProject(), rm = curRoadmap();
  const props = allProps(p);
  const tasks = projectTasks(p);
  const bugs = projectBugsAll(p);
  const openBugs = bugs.filter((x) => x.b.stc === "err" || x.b.st === "开放");
  const active = props.filter((pr) => pr.chain.ac !== "已验收" && pr.st !== "草稿");
  const unfinished = tasks.filter((x) => x.t.st !== "completed").length;
  el.innerHTML = `
    <div class="va-top">
      <span class="va-crumb">${esc(p.name)} <span class="sub">▸ ${esc(rm.name)} ▸ ${rm.phases.length} 阶段 · ${curProject().roadmaps.length} 线</span></span>
      <span class="va-kpis">
        <span class="va-kpi">线 <b>${p.roadmaps.length}</b></span>
        <span class="va-kpi">活跃提案 <b>${active.length}</b></span>
        <span class="va-kpi">未完成任务 <b>${unfinished}</b></span>
        <span class="va-kpi ${openBugs.length ? "err" : ""}">开放缺陷 <b>${openBugs.length}</b></span>
        <button class="btn info sm new-session-cta">在此工作区新建会话</button>
        <button class="btn ghost sm" id="vaNewPropBtn">＋ 新建提案</button>
      </span>
    </div>`;
}

/* ── 左：Roadmap 泳道 ── */
function propChipHTML(pr) {
  const done = pr.chain.ac === "已验收";
  const rejected = pr.st === "已否决";
  const prClass = done ? "ok" : rejected || pr.chain.tasks === "—" ? "warn" : "";
  const label = done ? "✓ 验收" : rejected ? "已否决" : pr.chain.tasks !== "—" ? `任务 ${pr.chain.tasks}` : esc(pr.st);
  return `
    <div class="va-prop${rejected ? " rejected" : ""}" data-prop="${pr.slug}" title="${rejected ? "已否决提案" : ""}">
      <span class="sdot ${pr.stc}"></span>
      <span class="t">${esc(pr.ti)}</span>
      <span class="pr ${prClass}">${label}</span>
    </div>`;
}
function renderLane(el) {
  const p = curProject(), rm = curRoadmap();
  el.innerHTML = `
    <div class="va-rm-row">
      ${p.roadmaps.map((r) => `<button class="rm-chip${r.id === rm.id ? " active" : ""}" data-rm="${r.id}">${esc(r.name)}</button>`).join("")}
    </div>
    <div class="va-lane">
      ${rm.phases.map((ph) => `
        <div class="phase">
          <div class="phase-h"><span class="no">${esc(ph.no)}</span><span class="nm">${esc(ph.name)}</span><span class="eta">${esc(ph.eta)}</span></div>
          <div class="bar"><i style="width:${ph.pct}%"></i></div>
          <span class="pct">${ph.pct}% · 提案 ${ph.proposals.length}</span>
          ${ph.proposals.map(propChipHTML).join("")}
          <div class="phase-add" data-phase="${esc(ph.no)}">＋ 挂提案</div>
        </div>`).join("")}
    </div>`;
}

/* ── 右：常驻板（需关注 + 缺陷 Top） ── */
function renderBoard(el) {
  const p = curProject();
  const tasks = projectTasks(p);
  const bugs = projectBugsAll(p);
  const openBugs = bugs.filter((x) => x.b.stc === "err" || x.b.st === "开放");
  const att = [];
  tasks.filter((x) => x.t.st === "blocked").forEach((x) => att.push({ dot: "err", ti: `${x.t.id} ${x.t.ti} ⛔ ${x.t.gate || ""}`, own: `${x.rm.name} ▸ ${x.ph.no} · ${x.pr.ti}`, kind: "task", hit: x }));
  tasks.filter((x) => x.t.gate && x.t.gate.includes("✗")).forEach((x) => att.push({ dot: "warn", ti: `${x.t.id} 质量门 ${x.t.gate}`, own: `${x.rm.name} ▸ ${x.ph.no} · ${x.pr.ti}`, kind: "task", hit: x }));
  openBugs.forEach((x) => att.push({ dot: "err", ti: `缺陷 ${x.b.id} ${x.b.s}`, own: ownText(x), kind: "bug", hit: x }));
  const bugTop = bugs.slice(0, 5);
  el.innerHTML = `
    <div class="va-panel">
      <div class="va-panel-h">需关注<span class="n">跨实体 ${att.length}</span></div>
      ${att.length ? att.map((a, i) => `
        <div class="va-att" data-att="${i}">
          <span class="sdot ${a.dot}"></span>
          <span class="x"><span class="ti">${esc(a.ti)}</span><span class="own">${esc(a.own)}</span></span>
        </div>`).join("") : `<div class="va-empty">暂无阻塞 / 开放缺陷 / 失败门</div>`}
    </div>
    <div class="va-panel">
      <div class="va-panel-h">缺陷 Top<span class="n">${bugs.length} 条</span></div>
      ${bugTop.length ? bugTop.map((x, i) => `
        <div class="va-bug" data-bug="${i}">
          <span class="id">${esc(x.b.id)}</span>
          <span class="s" title="${esc(x.b.s)}">${esc(x.b.s)}</span>
          <span class="tag ${x.b.stc}">${esc(x.b.st)}</span>
          <span class="chip-own">${x.pr ? esc(x.ph.no + " · " + x.pr.ti) : "项目级"}</span>
          <span class="va-view">查看</span>
        </div>`).join("") : `<div class="va-empty">无缺陷记录</div>`}
      ${openBugs.length === 0 && bugs.length ? `<div class="va-allclear">✓ 开放缺陷全清（历史 ${bugs.length} 条均已修复）</div>` : ""}
      ${!bugs.length ? `<div class="va-allclear">✓ 缺陷全清</div>` : ""}
    </div>`;
  el._att = att; el._bugTop = bugTop;
}

/* ── 底部：任务执行带（列表 / DAG / 泳道 三视图，内存态切换） ── */
const BELT_DEPS = { "T-08": ["T-07"], "T-09": ["T-07"], "T-13": ["T-07"], "T-14": ["T-13"], "T-15": ["T-09"] };
let beltView = "list";
const stDot = (st) => ({ in_progress: "acc", blocked: "err", completed: "ok" })[st] || "idle";

function beltListHTML(rm, idx) {
  const order = { in_progress: 0, blocked: 1, pending: 2 };
  const groups = rm.phases.map((ph) => ({
    ph,
    rows: ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm })))
      .filter((x) => x.t.st !== "completed")
      .sort((a, b) => (order[a.t.st] ?? 9) - (order[b.t.st] ?? 9)),
  })).filter((g) => g.rows.length);
  return groups.length ? groups.map((g) => `
    <div class="va-belt-gh"><span class="no">${esc(g.ph.no)}</span><span class="nm">${esc(g.ph.name)}</span><span class="n">${g.rows.length} 项未完成</span></div>
    ${g.rows.map((x) => `
      <div class="va-task${x.t.st === "blocked" ? " blocked" : ""}" data-task="${idx.get(x.t.id)}">
        <span class="id">${esc(x.t.id)}</span>
        <span class="ti">${esc(x.t.ti)}</span>
        <span class="bar"><i style="width:${Math.round(acFrac(x.t.ac) * 100)}%"></i></span>
        <span class="ac">AC ${esc(x.t.ac)}</span>
        <span class="tag">${esc(x.pr.slug)}</span>
        <span class="tag ${T_ST[x.t.st][1]}">${T_ST[x.t.st][0]}${x.t.st === "blocked" && x.t.gate ? " ⛔ " + esc(x.t.gate) : ""}</span>
      </div>`).join("")}`).join("") : `<div class="va-empty big">当前线任务全部完成 ✓ —— 可切换上方线路查看其余任务，或在空阶段挂新提案推进。</div>`;
}

function beltDAGHTML(rows, idx) {
  const byId = new Map(rows.map((x) => [x.t.id, x]));
  const layerOf = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const deps = (BELT_DEPS[id] || []).filter((d) => byId.has(d));
    return deps.length ? 1 + Math.max(...deps.map((d) => layerOf(d, seen))) : 0;
  };
  const layers = [];
  rows.forEach((x) => { const l = layerOf(x.t.id); (layers[l] = layers[l] || []).push(x); });
  const NW = 176, NH = 42, GX = 18, GY = 54, PAD = 8;
  const pos = new Map();
  layers.forEach((lay, l) => lay.forEach((x, i) => pos.set(x.t.id, { x: PAD + i * (NW + GX), y: PAD + l * (NH + GY) })));
  const width = PAD * 2 + Math.max(...layers.map((l) => l.length)) * (NW + GX) - GX;
  const height = PAD * 2 + layers.length * (NH + GY) - GY;
  let edges = "";
  rows.forEach((x) => (BELT_DEPS[x.t.id] || []).forEach((d) => {
    const a = pos.get(d), b = pos.get(x.t.id);
    if (!a || !b) return;
    const x1 = a.x + NW / 2, y1 = a.y + NH, x2 = b.x + NW / 2, y2 = b.y, my = (y1 + y2) / 2;
    edges += `<path class="va-edge" d="M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}"/>`;
  }));
  const nodes = rows.map((x) => {
    const p = pos.get(x.t.id);
    return `<div class="va-dagnode" data-task="${idx.get(x.t.id)}" style="left:${p.x}px;top:${p.y}px" title="${esc(x.t.ti)}">
      <span class="sdot ${stDot(x.t.st)}"></span><span class="id">${esc(x.t.id)}</span><span class="ti">${esc(x.t.ti)}</span>
    </div>`;
  }).join("");
  return `<div class="va-dag" style="width:${width}px;height:${height}px">
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">${edges}</svg>${nodes}
  </div>`;
}

function beltSwimHTML(rm, idx) {
  return rm.phases.map((ph) => {
    const tasks = ph.proposals.flatMap((pr) => pr.tasks);
    return `<div class="va-swim">
      <div class="va-swim-h"><span class="no">${esc(ph.no)}</span><span class="nm">${esc(ph.name)}</span><span class="n">${tasks.length} 任务</span></div>
      <div class="va-swim-row">${tasks.length ? tasks.map((t) => `
        <div class="va-swimcard${t.st === "blocked" ? " blocked" : ""}" data-task="${idx.get(t.id)}">
          <span class="sdot ${stDot(t.st)}"></span><span class="id">${esc(t.id)}</span><span class="ac">AC ${esc(t.ac)}</span>
        </div>`).join("") : `<span class="va-empty">无任务</span>`}</div>
    </div>`;
  }).join("");
}

function renderBelt(el) {
  const rm = curRoadmap();
  const rows = rm.phases.flatMap((ph) => ph.proposals.flatMap((pr) => pr.tasks.map((t) => ({ t, pr, ph, rm }))));
  const idx = new Map(rows.map((x, i) => [x.t.id, i]));
  const n = (st) => rows.filter((x) => x.t.st === st).length;
  const views = [["list", "列表"], ["dag", "DAG"], ["swim", "泳道"]];
  el.innerHTML = `
    <div class="va-belt-h">
      <span>任务执行带 · 进行中 ${n("in_progress")} · 阻塞 ${n("blocked")} · 待办 ${n("pending")}</span>
      <span class="va-belt-views">${views.map(([k, lb]) => `<button class="va-vchip${beltView === k ? " active" : ""}" data-view="${k}">${lb}</button>`).join("")}</span>
    </div>
    <div class="va-belt-body">${beltView === "dag" ? beltDAGHTML(rows, idx) : beltView === "swim" ? beltSwimHTML(rm, idx) : beltListHTML(rm, idx)}</div>`;
  el._rows = rows;
  /* 视图切换 + 节点/卡片点击（事件委托，重渲后仍生效） */
  el.onclick = (e) => {
    const vc = e.target.closest(".va-vchip");
    if (vc) { beltView = vc.dataset.view; renderBelt(el); return; }
    const nd = e.target.closest("[data-task]");
    if (nd) { const x = el._rows[+nd.dataset.task]; if (x) openDialog("任务详情", taskDetailHTML(x)); }
  };
}

/* ── 抽屉 ── */
const secHTML = (key, title, inner) => `
  <div class="va-sec" data-sec="${key}">
    <button class="va-sec-h"><span class="chev">▶</span>${esc(title)}</button>
    <div class="va-sec-b">${inner}</div>
  </div>`;
const acMark = (m) => `<span class="acm ${m === "✓" ? "ok" : m === "✗" ? "err" : ""}">${m}</span>`;

function taskTableHTML(pr) {
  return pr.tasks.map((t) => {
    const d = taskDetailOf(t);
    const [lbl, cls] = T_ST[t.st] ?? [t.st, ""];
    return `
      <div class="va-trow">
        <div class="va-trow-h">
          <span class="kind">${esc(t.id)}</span><span class="txt">${esc(t.ti)}</span>
          <span class="tag ${cls}">${lbl}</span><span class="tag">AC ${esc(t.ac)}</span>
          ${t.gate ? `<span class="tag ${t.gate.includes("✗") ? "err" : "ok"}">${esc(t.gate)}</span>` : ""}
        </div>
        <div class="va-aclist">${d.acs.map((m, i) => `<span class="acitem" title="AC-${i + 1}"><i>AC-${i + 1}</i>${acMark(m)}</span>`).join("")}</div>
      </div>`;
  }).join("");
}
function propDetailHTML(hit) {
  const pr = hit.pr;
  const d = propDetailOf(pr);
  if (pr.st === "已否决") {
    return `
      <h3>${esc(pr.ti)}<span class="tag err">${esc(pr.st)}</span></h3>
      <div class="chain-note">归属：${ownText(hit)} · 更新 ${pr.updated}</div>
      <div class="va-reject">${esc(d.rejected || "该提案经评审裁决否决，不再推进；链路停在提案节点。")}</div>`;
  }
  return `
    ${chainHTML(hit)}
    ${secHTML("prd", "PRD · 要点", d.prd.length ? `<ul class="va-list">${d.prd.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : `<div class="va-empty">尚无 PRD 要点</div>`)}
    ${secHTML("tech", "技术设计 · 模块清单", d.modules.length ? `<ul class="va-list">${d.modules.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : `<div class="va-empty">尚无模块清单</div>`)}
    ${secHTML("tasks", `任务 · ${pr.tasks.length} 项`, taskTableHTML(pr))}
    ${secHTML("ac", "验收 · 证据", d.evidence.length ? d.evidence.map((e) => `<div class="va-evid"><span class="nm">${esc(e.nm)}</span><span class="r ${e.r.includes("✗") ? "err" : "ok"}">${esc(e.r)}</span></div>`).join("") : `<div class="va-empty">尚无验收证据</div>`)}`;
}
function taskDetailHTML(x) {
  const d = taskDetailOf(x.t);
  const [lbl, cls] = T_ST[x.t.st] ?? [x.t.st, ""];
  const gateNm = ["compile", "fmt", "lint", "test"];
  return `
    <h3>${esc(x.t.ti)}<span class="tag ${cls}">${lbl}</span></h3>
    <div class="va-kv">
      <div class="row"><span class="k">归属链</span><span class="va-chainfull">${esc(chainText(x))}</span></div>
      <div class="row"><span class="k">任务</span><span class="tag">${esc(x.t.id)}</span><span class="tag">AC ${esc(x.t.ac)}</span></div>
    </div>
    <div class="va-sec open">
      <div class="va-sec-h static">AC 逐条</div>
      <div class="va-sec-b"><div class="va-aclist">${d.acs.map((m, i) => `<span class="acitem" title="AC-${i + 1}"><i>AC-${i + 1}</i>${acMark(m)}</span>`).join("")}</div></div>
    </div>
    <div class="va-sec open">
      <div class="va-sec-h static">质量门</div>
      <div class="va-sec-b">${d.gates.map((g, i) => `
        <div class="va-gate"><span class="nm">${gateNm[i]}</span>${acMark(g)}</div>`).join("")}</div>
    </div>
    ${x.t.st === "blocked" ? `<div class="va-blocked"><b>阻塞原因</b>${esc(d.blocked || x.t.gate || "待补充")}</div>` : ""}`;
}
function bugDetailHTML(x) {
  return `
    <h3>${esc(x.b.s)}<span class="tag ${x.b.stc}">${esc(x.b.st)}</span></h3>
    <div class="note">${ownText(x)}</div>
    <div class="va-kv">
      <div class="row"><span class="k">缺陷</span><span class="tag">${esc(x.b.id)}</span></div>
      <div class="row"><span class="k">类型</span><span class="tag">${esc(x.b.et)}</span></div>
      ${x.b.recur ? `<div class="row"><span class="k">复发</span><span class="tag warn">链 ↻ ${x.b.recur} 次</span></div>` : ""}
      ${x.pr ? `<div class="row"><span class="k">提案</span><span>${esc(x.pr.ti)}（${esc(x.pr.slug)}）</span></div>` : ""}
    </div>`;
}
function openDialog(title, bodyHTML) {
  const card = $("#vaDialog");
  card.innerHTML = `<div class="va-dialog-h">${esc(title)}<button class="btn ghost sm x" id="vaDialogX">×</button></div><div class="va-dialog-b">${bodyHTML}</div>`;
  const mask = $("#vaDlg");
  mask.classList.add("show");
  $("#vaDialogX").addEventListener("click", closeDialog);
  /* 可展开小节 + 链节点联动 */
  $$(".va-sec", card).forEach((sec) => {
    const h = $(".va-sec-h", sec);
    if (!h || h.classList.contains("static")) return;
    h.addEventListener("click", () => sec.classList.toggle("open"));
  });
  const secByKey = {};
  $$(".va-sec", card).forEach((s) => { secByKey[s.dataset.sec] = s; });
  $$(".chain-node", card).forEach((n) => {
    const key = /^PRD/.test(n.textContent) ? "prd" : /^技术设计/.test(n.textContent) ? "tech" : /^任务/.test(n.textContent) ? "tasks" : /^验收/.test(n.textContent) ? "ac" : null;
    if (key && secByKey[key]) n.addEventListener("click", () => {
      secByKey[key].classList.add("open");
      secByKey[key].scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}
function closeDialog() {
  $("#vaDlg").classList.remove("show");
}

/* ── 新建提案（行内模态，内存态） ── */
function openPropModal(phaseNo) {
  const rm = curRoadmap();
  const modal = $("#vaPropModal");
  $("#vaPropPhase").innerHTML = rm.phases.map((ph) => `<option value="${esc(ph.no)}"${ph.no === phaseNo ? " selected" : ""}>${esc(ph.no)} ${esc(ph.name)}</option>`).join("");
  $("#vaPropTitle").value = "";
  modal.classList.add("show");
  $("#vaPropTitle").focus();
}
function confirmPropModal() {
  const rm = curRoadmap();
  const ti = $("#vaPropTitle").value.trim();
  const no = $("#vaPropPhase").value;
  if (!ti) { $("#vaPropTitle").focus(); return; }
  const ph = rm.phases.find((x) => x.no === no);
  if (!ph) return;
  const slug = `draft-${Date.now().toString(36)}`;
  ph.proposals.push({
    slug, ti, st: "草稿", stc: "idle", intent: "new-feature", updated: "刚刚",
    chain: { prd: "—", tech: "—", tasks: "—", ac: "—" }, tasks: [], bugs: [], tests: { journeys: [] },
  });
  $("#vaPropModal").classList.remove("show");
  renderTop($("#vaTop"));
  renderLane($("#vaLane"));
  renderBoard($("#vaBoard"));
  wireMain();
}

/* ── 主区装配 ── */
function renderMain() {
  const root = $("#wbMain");
  root.innerHTML = `
    <div id="vaTop"></div>
    <div class="va-body">
      <div class="va-lane-col"><div id="vaLane"></div></div>
      <div class="va-board" id="vaBoard"></div>
    </div>
    <div class="va-belt" id="vaBelt"></div>
    <div class="va-dlg" id="vaDlg"><div class="va-dialog" role="dialog" aria-modal="true" id="vaDialog"></div></div>
    <div class="modal-mask" id="vaPropModal">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-h">新建提案（内存态演示）<button class="btn ghost x" id="vaPropClose">×</button></div>
        <div class="modal-b" style="padding-top:12px;gap:10px">
          <input class="input" id="vaPropTitle" placeholder="提案标题"/>
          <select class="input" id="vaPropPhase"></select>
        </div>
        <div class="modal-note">确认后在对应阶段追加一张草稿提案卡（仅内存，刷新即失）。</div>
        <div class="modal-f"><button class="btn ghost" id="vaPropCancel">取消</button><button class="btn primary" id="vaPropConfirm">确认</button></div>
      </div>
    </div>`;
  renderTop($("#vaTop"));
  renderLane($("#vaLane"));
  renderBoard($("#vaBoard"));
  renderBelt($("#vaBelt"));
  wireMain();
}

function wireMain() {
  $$("#vaLane .rm-chip").forEach((c) => c.addEventListener("click", () => {
    state.roadmap = c.dataset.rm;
    renderLane($("#vaLane"));
    renderBelt($("#vaBelt"));
    wireMain();
  }));
  $$("#vaLane .va-prop").forEach((el) => el.addEventListener("click", () => {
    const hit = findProp(el.dataset.prop);
    if (hit) openDialog("提案详情", propDetailHTML(hit));
  }));
  $$("#vaLane .phase-add").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); openPropModal(el.dataset.phase); }));
  $("#vaNewPropBtn")?.addEventListener("click", () => openPropModal(curRoadmap().phases[0]?.no));
  const board = $("#vaBoard");
  $$(".va-att", board).forEach((el) => el.addEventListener("click", () => {
    const a = board._att[+el.dataset.att];
    openDialog(a.kind === "task" ? "任务详情" : "缺陷详情", a.kind === "task" ? taskDetailHTML(a.hit) : bugDetailHTML(a.hit));
  }));
  $$(".va-bug", board).forEach((el) => el.addEventListener("click", () => {
    openDialog("缺陷详情", bugDetailHTML(board._bugTop[+el.dataset.bug]));
  }));
  /* 任务执行带：视图切换与任务点击由 renderBelt 内事件委托承担 */
  $("#vaDlg").addEventListener("click", (e) => { if (e.target === $("#vaDlg")) closeDialog(); });
  /* 新建提案模态 */
  $("#vaPropClose")?.addEventListener("click", () => $("#vaPropModal").classList.remove("show"));
  $("#vaPropCancel")?.addEventListener("click", () => $("#vaPropModal").classList.remove("show"));
  $("#vaPropConfirm")?.addEventListener("click", confirmPropModal);
  $("#vaPropModal")?.addEventListener("click", (e) => { if (e.target === $("#vaPropModal")) $("#vaPropModal").classList.remove("show"); });
  $("#vaPropTitle")?.addEventListener("keydown", (e) => { if (e.key === "Enter") confirmPropModal(); });
}

/* 项目切换（core.js 侧栏回调）→ 整个主区重渲 */
window.onProjectChange = renderMain;

document.addEventListener("DOMContentLoaded", () => {
  renderMain();
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const m = $("#vaPropModal");
    if (m?.classList.contains("show")) m.classList.remove("show"); else closeDialog();
  });
});
