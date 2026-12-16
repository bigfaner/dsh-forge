"use strict";
/* 方案 E · Bento 网格：每格一个领域，格内自治滚动，统一归属头，点击放大深读。 */

const beState = { expRm: null, zoom: null, density: "cozy", expChain: null, draftN: 0 };

function ownText() { const rm = curRoadmap(); return `${curProject().name} ▸ ${rm.name}`; }

/* ── 本地明细映射（放大层深读用，原型侧数据，不进 core） ── */
const DETAIL = {
  "forge-pluginization": {
    prd: ["插件域与宿主域解耦，宿主只做 wiring", "官方机械缝（slot/inject/loader）承重假设逐条核销", "peer 预发布范围 pin 策略", "非介入面零行为差异、零固定税"],
    design: ["core 服务端入口 + Schemastery Config", "worktree ↔ 工作区映射服务", "workbench 面板注册骨架", "/api/forge/* 本机接口五通道"],
    gates: { "T-07": [1, 1, 1, 0], "T-13": [1, 1, 1, 1], "T-11": [1, 0, 1, 0], "T-08": [0, 0, 0, 0], "T-09": [0, 0, 0, 0], "T-14": [1, 1, 1, 1] },
    ac: {
      "T-07": ["core 入口注册 ✓", "Config Schemastery 装配 ✓", "服务键 fail-soft 取法 ✓", "契约测试 ✗", "设计手册回写 ·"],
      "T-13": ["五通道路由表 ✓", "allowlist 校验 ✓", "本机回环绑定测试 ·"],
      "T-11": ["取消残留复现脚本 ✓", "时序短路修复 ✗", "回归守护 ·"],
      "T-08": ["映射表结构 ✓"],
      "T-09": ["面板注册参数 ✓"],
      "T-14": ["范围声明 ✓", "pack 产物校验 ✓", "安装冒烟 ✓"],
    },
    evidence: ["旅程「安装→启用→面板加载」✓ 12/12", "旅程「worktree 归属 WYSIWYG」✓ 8/8", "e2e 真机证据 ×2 未清（证据债务）"],
  },
  "plugin-installer-probe": {
    prd: ["探明官方 plugin-manager 安装通道语义", "本地 .tgz 全周期（pack→install→enable→unload）"],
    design: ["pnpm pack 产物校验脚本", "安装通道时序探针"],
    gates: { "T-05": [1, 1, 1, 1] },
    ac: { "T-05": ["产物清单校验 ✓", "生命周期事件断言 ✓", "卸载清理断言 ✓", "报告落盘 ✓"] },
    evidence: ["旅程「本地 .tgz 安装重启」✓ 4/4", "探针报告已归档 probes/"],
  },
  "forge-workbench-ui": {
    prd: ["单项目主区 + conversation 宿主节点", "四方案原型对照评审（Bento 为 E）"],
    design: ["面板注册 layout 裁定（待）"],
    gates: { "T-15": [0, 0, 0, 0] },
    ac: { "T-15": ["layout 参数表 ·", "注册 API 草案 ·"] },
    evidence: [],
  },
};
function detailOf(pr) { return DETAIL[pr.slug]; }
function acItems(t) {
  const d = detailOf({ slug: t.__ownSlug }) || {};
  return (d.ac && d.ac[t.id]) || [];
}
function gatesOf(t, slug) {
  const d = DETAIL[slug];
  if (d && d.gates && d.gates[t.id]) return d.gates[t.id];
  if (t.gate === "四门 ✓") return [1, 1, 1, 1];
  if (t.gate && t.gate.includes("✗")) return [1, 1, 1, 0];
  return [0, 0, 0, 0];
}
const GATE_NAMES = ["编译", "格式", "Lint", "测试"];
function gateStrip(g4) {
  return `<div class="be-gate-row">${GATE_NAMES.map((n, i) =>
    `<span class="be-gate ${g4[i] ? "ok" : g4[0] + g4[1] + g4[2] + g4[3] === 0 ? "na" : "bad"}">${n} ${g4[i] ? "✓" : g4[0] + g4[1] + g4[2] + g4[3] === 0 ? "·" : "✗"}</span>`).join("")}</div>`;
}

/* 全项目跨提案任务（带归属） */
function allTasks(p) {
  return allProps(p).flatMap((pr) => pr.tasks.map((t) => ({ t, pr })));
}
/* 全项目缺陷（提案缺陷 + 项目级缺陷） */
function allBugs(p) {
  const inProp = allProps(p).flatMap((pr) => pr.bugs.map((b) => ({ b, own: pr.slug, lvl: "提案级" })));
  const proj = p.projectBugs.map((b) => ({ b, own: p.name, lvl: "项目级" }));
  return [...inProp, ...proj];
}

/* ── 格体渲染（full=true 为放大层扩展版） ── */

function rmCellBody(full) {
  const p = curProject();
  const openAll = full;
  return p.roadmaps.map((rm) => {
    const open = openAll || beState.expRm === rm.id;
    return `
      <div class="be-rm-row${rm.id === state.roadmap ? " active" : ""}${open ? " open" : ""}" data-rm="${rm.id}">
        <div class="be-rm-line">
          <span class="nm">${rm.name}</span>
          <span class="be-rm-segs">${rm.phases.map((ph) => `
            <span class="be-seg" title="${ph.no} ${ph.name} · ${ph.eta} · ${ph.pct}%">
              <span class="lbl">${ph.no}</span>
              <span class="bar"><i style="width:${ph.pct}%"></i></span>
              <span class="pct">${ph.pct}</span>
            </span>`).join("")}</span>
        </div>
        <div class="be-rm-expand">
          ${rm.phases.map((ph) => `
            <div class="be-ph-group">
              <span class="be-ph-lbl">${ph.no} ${ph.name} · ${ph.eta} · ${ph.pct}%</span>
              <div class="be-ph-chips">${ph.proposals.length
                ? ph.proposals.map((pr) => `<button class="be-prop-chip${pr.st === "已否决" ? " rejected" : ""}" data-prop="${pr.slug}"><span class="sdot ${pr.stc}"></span><span class="slug">${pr.slug}</span><span class="st">${pr.st === "已否决" ? "已否决" : pr.chain.tasks}</span></button>`).join("")
                : `<button class="be-prop-add" data-rm="${rm.id}" data-ph="${ph.no}">＋ 挂提案</button>`}</div>
            </div>`).join("")}
        </div>
      </div>`;
  }).join("");
}

function kpiCellBody() {
  const p = curProject();
  const props = allProps(p);
  const activeProps = props.filter((pr) => pr.stc !== "idle" && pr.st !== "已否决").length;
  const undone = allTasks(p).filter((x) => x.t.st !== "completed").length;
  const openBugs = allBugs(p).filter((x) => x.b.stc === "err").length;
  const line = (v, k) => `<div class="be-kpi-line"><span class="v">${v}</span><span class="k">${k}</span></div>`;
  return `<div class="be-kpi-row">${line(p.roadmaps.length, "Roadmap")}${line(activeProps, "活跃提案")}${line(undone, "未完成任务")}${line(openBugs, "开放缺陷")}</div>`;
}

/* 提案链放大层：chainHTML + 链节点可展开明细 */
function chainDetailHTML(hit) {
  const pr = hit.pr;
  const d = detailOf(pr) || {};
  const sec = beState.expChain;
  if (!sec) return "";
  let body = "";
  if (sec === "prd") body = (d.prd || ["（原型侧未录要点）"]).map((x) => `<li>${x}</li>`).join("");
  if (sec === "design") body = (d.design || ["（原型侧未录模块清单）"]).map((x) => `<li>${x}</li>`).join("");
  if (sec === "tasks") {
    body = pr.tasks.map((t) => {
      const g4 = gatesOf(t, pr.slug);
      const items = acItems({ ...t, __ownSlug: pr.slug });
      return `<div class="be-ztask" data-task="${t.id}">
        <div class="be-ztask-h"><span class="id">${t.id}</span><span class="nm">${t.ti}</span>
          <span class="tag ${t.st === "blocked" ? "err" : t.st === "completed" ? "ok" : t.st === "in_progress" ? "acc" : ""}">${t.st === "in_progress" ? "进行" : t.st === "blocked" ? "阻塞" : t.st === "completed" ? "完成" : "待办"}</span>
          <span class="tag">AC ${t.ac}</span></div>
        ${gateStrip(g4)}
        ${t.st === "blocked" ? `<div class="be-ztask-blk">阻塞原因：${t.gate || "未注明"}</div>` : ""}
        ${items.length ? `<ul class="be-ac-list">${items.map((x) => `<li class="${x.includes("✓") ? "ok" : x.includes("✗") ? "bad" : "na"}">${x}</li>`).join("")}</ul>` : ""}</div>`;
    }).join("") || `<div class="chain-note">无任务</div>`;
  }
  if (sec === "ac") {
    body = ((d.evidence && d.evidence.length) ? d.evidence : ["（验收未开始 / 无证据行）"]).map((x) => `<li>${x}</li>`).join("");
  }
  return `<div class="be-chain-detail"><div class="be-chain-detail-h">▸ ${sec === "prd" ? "PRD 要点" : sec === "design" ? "设计模块清单" : sec === "tasks" ? "任务完整表（AC 逐条 + 四质量门）" : "验收证据"}</div><${sec === "tasks" ? "div" : "ul"} class="be-chain-detail-b">${body}</${sec === "tasks" ? "div" : "ul"}></div>`;
}

function chainCellBody(full) {
  const p = curProject();
  const hit = findProp(state.prop) ?? { pr: allProps(p)[0], phase: curRoadmap().phases[0], rm: curRoadmap() };
  if (!hit || !hit.pr) return `<div class="chain-note">当前项目暂无提案</div>`;
  const pr = hit.pr;
  const rejected = pr.st === "已否决";
  const chips = `<div class="be-prop-switch">${allProps(p).map((x) =>
    `<button class="be-sel-chip${x.slug === pr.slug ? " active" : ""}${x.st === "已否决" ? " rejected" : ""}" data-prop="${x.slug}" title="${x.st === "已否决" ? "已否决" : x.ti}">${x.slug}</button>`).join("")}</div>`;
  if (full) {
    const base = chainHTML(hit);
    /* 链节点加展开钮（替换静态 chain 为可点节点 + 明细面板） */
    const node = (key, label, st) => `<button class="chain-node ${st === "done" ? "done" : st === "cur" ? "cur" : ""}${beState.expChain === key ? " exp" : ""}" data-exp="${key}">${st === "done" ? ICONS.check : ""}${label}${beState.expChain === key ? " ▾" : " ›"}</button>`;
    const chainZoom = `
      <div class="chain">
        ${node("prop", "提案", "done")}<span class="chain-arrow">→</span>
        ${node("prd", "PRD", pr.chain.prd)}<span class="chain-arrow">→</span>
        ${node("design", "技术设计", pr.chain.tech)}<span class="chain-arrow">→</span>
        ${node("tasks", "任务 " + pr.chain.tasks, pr.chain.tasks === "—" ? "" : "cur")}<span class="chain-arrow">→</span>
        ${node("ac", "验收 " + pr.chain.ac, pr.chain.ac === "已验收" ? "done" : "")}
      </div>`;
    /* chainHTML 里已含静态任务行——放大层用链节点 + 展开面板取代其任务行区 */
    const headPart = base.split('<div class="chain">')[0];
    return chips + (rejected ? `<div class="chain-note">该提案已被否决——链只读归档，不再推进。</div>` : "") + headPart + chainZoom + chainDetailHTML(hit);
  }
  const cN = (label, st) => `<span class="chain-node ${st === "done" ? "done" : st === "cur" ? "cur" : ""}">${st === "done" ? ICONS.check : ""}${label}</span>`;
  const chain = `
    <div class="chain">
      ${cN("提案", "done")}<span class="chain-arrow">→</span>
      ${cN("PRD", pr.chain.prd)}<span class="chain-arrow">→</span>
      ${cN("设计", pr.chain.tech)}<span class="chain-arrow">→</span>
      ${cN("任务 " + pr.chain.tasks, pr.chain.tasks === "—" ? "" : "cur")}<span class="chain-arrow">→</span>
      ${cN("验收 " + pr.chain.ac, pr.chain.ac === "已验收" ? "done" : "")}
    </div>
    <div class="chain-note">${hit.rm.name} ▸ ${hit.phase.no} · 更新 ${pr.updated}</div>`;
  return chips + `<div style="font-size:13px;font-weight:500;display:flex;gap:6px;align-items:center;flex-wrap:wrap${rejected ? ";opacity:.55" : ""}">${pr.ti}<span class="tag ${pr.stc}">${pr.st}</span></div>` + chain;
}

function taskCellBody(full) {
  const rows = allTasks(curProject()).filter((x) => full || x.t.st !== "completed");
  if (!rows.length) return `<div class="chain-note">暂无任务</div>`;
  const line = ({ t, pr }) => `
    <div class="be-task-line" data-task="${t.id}">
      ${t.st === "blocked" ? '<span class="blk-dot" title="阻塞"></span>' : '<span style="width:7px;flex:none"></span>'}
      <span class="id">${t.id}</span><span class="txt">${t.ti}</span>
      <span class="tags"><span class="tag acc">${pr.slug}</span><span class="tag">AC ${t.ac}</span>${t.gate ? `<span class="tag ${t.gate.includes("✗") || t.st === "blocked" ? "err" : "ok"}">${t.gate}</span>` : ""}</span>
      ${full ? "" : `<button class="be-view" data-task="${t.id}" title="查看任务明细">查看</button>`}
    </div>`;
  if (!full) return rows.map(line).join("");
  /* 放大层：按阶段分组 + 四质量门 + 阻塞原因 + AC 逐条 */
  const groups = [["in_progress", "进行中"], ["blocked", "阻塞"], ["pending", "待办"], ["completed", "已完成"]];
  return groups.map(([st, label]) => {
    const g = rows.filter((x) => x.t.st === st);
    if (!g.length) return "";
    return `<div class="be-tgroup"><div class="be-tgroup-h">${label}<span class="n">${g.length}</span></div>
      ${g.map(({ t, pr }) => {
        const g4 = gatesOf(t, pr.slug);
        const items = acItems({ ...t, __ownSlug: pr.slug });
        return `<div class="be-ztask" data-task="${t.id}">
          ${line({ t, pr })}
          ${gateStrip(g4)}
          ${t.st === "blocked" ? `<div class="be-ztask-blk">阻塞原因：${t.gate || "未注明"}</div>` : ""}
          ${items.length ? `<ul class="be-ac-list">${items.map((x) => `<li class="${x.includes("✓") ? "ok" : x.includes("✗") ? "bad" : "na"}">${x}</li>`).join("")}</ul>` : ""}</div>`;
      }).join("")}</div>`;
  }).join("");
}

function attnCellBody(full) {
  const p = curProject();
  const items = [];
  for (const { t, pr } of allTasks(p)) {
    if (t.st === "blocked") items.push({ c: "err", txt: `${t.id} ${t.ti}`, own: `${pr.slug} · ${t.gate || "阻塞"}` });
    else if (t.gate && t.gate.includes("✗")) items.push({ c: "warn", txt: `${t.id} 质量门失败（${t.gate}）`, own: pr.slug });
  }
  for (const { b, own } of allBugs(p)) if (b.stc === "err") items.push({ c: "err", txt: `${b.id} ${b.s}`, own });
  const pt = p.projectTests.runs;
  if (pt.fail > 0) items.push({ c: "warn", txt: `测试运行 ${pt.pass} 通过 / ${pt.fail} 失败`, own: p.name });
  const list = full ? items : items.slice(0, 4);
  if (!list.length) return `<div class="chain-note">无阻塞 / 开放缺陷 / 失败门</div>`;
  return list.map((x) => `<div class="be-attn-line"><span class="sdot ${x.c}"></span><span class="txt">${x.txt}</span><span class="own">${x.own}</span></div>`).join("");
}

function bugCellBody(full) {
  const p = curProject();
  const bugs = allBugs(p);
  const open = bugs.filter((x) => x.b.stc === "err").length;
  const fixed = bugs.filter((x) => x.b.stc === "ok").length;
  const recur = bugs.filter((x) => x.b.recur > 0).length;
  const strip = `<div class="be-stat-strip">
    <span class="tag ${open ? "err" : "ok"}">开放 ${open}</span><span class="tag ok">已修复 ${fixed}</span><span class="tag ${recur ? "warn" : ""}">复发链 ${recur}</span></div>`;
  if (full) {
    const cards = bugs.map(({ b, own, lvl }) => {
      const chainTl = b.recur > 0
        ? `<div class="be-recu-tl" title="复发链">${Array.from({ length: b.recur + 1 }, (_, i) =>
            `<span class="be-recu-node${i === b.recur ? " last" : ""}" title="${i === 0 ? "首现" : "第 " + i + " 次复发"}">●</span>`).join('<span class="be-recu-link">—</span>')}<span class="be-recu-lbl">复发 ${b.recur} 次</span></div>`
        : "";
      return `<div class="be-bug-card">
        <div class="be-bug-h"><span class="sdot ${b.stc}"></span><span class="id">${b.id}</span><span class="s">${b.s}</span></div>
        <div class="be-bug-fields">
          <span class="f"><i>编号</i>${b.id}</span><span class="f"><i>摘要</i>${b.s}</span>
          <span class="f"><i>类型</i>${b.et}</span><span class="f"><i>状态</i>${b.st}</span>
          <span class="f"><i>归属</i>${lvl} · ${own}</span><span class="f"><i>复发</i>${b.recur > 0 ? `↻${b.recur}` : "—"}</span></div>
        ${chainTl}</div>`;
    }).join("");
    return strip + (cards || `<div class="chain-note">暂无缺陷记录</div>`);
  }
  if (open === 0) return strip + `<div class="be-allclear"><span class="big">✓</span><span>开放缺陷全清——台账仅存已修复记录。</span></div>`;
  const rows = bugs.slice(0, 3).map(({ b, own }) => `
    <div class="be-attn-line"><span class="sdot ${b.stc}"></span>
      <span class="txt">${b.id} ${b.s}</span>
      ${b.recur > 0 ? `<span class="tag warn">↻${b.recur}</span>` : ""}
      <span class="own">${own}</span></div>`).join("");
  return strip + rows;
}

function testCellBody(full) {
  const p = curProject();
  const pt = p.projectTests;
  const journeys = allProps(p).flatMap((pr) => (pr.tests.journeys || []).map((j) => ({ j, own: pr.slug })));
  const riskCls = (r) => (r === "高" ? "err" : r === "中" ? "warn" : "ok");
  const jrows = (full ? journeys : journeys.slice(0, 4)).map(({ j, own }) => `
    <div class="be-test-line"><span class="tag ${riskCls(j.risk)}">${j.risk}</span>
      <span class="nm">${j.nm}</span><span class="tag ${j.runs.includes("✗") ? "err" : "ok"}">${j.runs}</span>
      <span class="own" style="color:var(--dsw-label-3);font-size:11px">${own}</span></div>`).join("");
  const emptyJ = `<div class="be-test-empty">尚无测试旅程——从 PRD 用户故事出发，经 gen-journeys 提取第一条 Journey 叙事后，此处将展示风险分级与运行结果。</div>`;
  return `
    <div class="be-stat-strip"><span class="tag">契约 ${pt.contracts}</span>
      <span class="tag ok">运行 ✓${pt.runs.pass}</span><span class="tag ${pt.runs.fail ? "err" : ""}">✗${pt.runs.fail}</span></div>
    ${jrows || emptyJ}
    ${pt.runs.debt && pt.runs.debt !== "—" ? `<div class="be-test-line"><span class="tag warn">证据债务</span><span class="nm">${pt.runs.debt}</span></div>` : ""}`;
}

/* ── 格注册表与网格渲染 ── */

function chainOwn() {
  const hit = findProp(state.prop);
  if (!hit) return `${curProject().name} ▸ —`;
  return `${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ▸ ${hit.pr.slug}`;
}
function bugOwn() {
  const p = curProject();
  const inProp = allProps(p).filter((pr) => pr.bugs.length).length;
  const proj = p.projectBugs.length;
  return `${p.name} · 提案级 ${inProp} / 项目级 ${proj}`;
}

const BE_CELLS = [
  { key: "rm", name: "Roadmap 泳道", own: () => curProject().name, body: rmCellBody, cls: "rm" },
  { key: "kpi", name: "项目指标", own: () => curProject().name, body: kpiCellBody, cls: "kpi" },
  { key: "chain", name: "提案链", own: chainOwn, body: chainCellBody, cls: "chain" },
  { key: "attn", name: "需关注", own: () => curProject().name + " · 跨实体", body: attnCellBody, cls: "attn" },
  { key: "bug", name: "缺陷台账", own: bugOwn, body: bugCellBody, cls: "bug" },
  { key: "task", name: "活跃任务", own: () => `${curProject().name} ▸ 跨提案`, body: taskCellBody, cls: "task" },
  { key: "test", name: "测试与证据", own: () => curProject().name, body: testCellBody, cls: "test" },
];

function renderGrid() {
  $("#beProjName").textContent = curProject().name;
  $("#beGrid").innerHTML = BE_CELLS.map((c) => `
    <section class="be-cell ${c.cls}" data-cell="${c.key}">
      <div class="be-cell-h"><span class="nm">${c.name}</span><span class="own">${c.own()}</span>
        <button class="zoom" title="放大深读">⤢</button></div>
      <div class="be-cell-b">${c.body(false)}</div>
    </section>`).join("");
}

/* ── 放大覆盖层 ── */

function openZoom(key, locateTask) {
  const c = BE_CELLS.find((x) => x.key === key);
  if (!c) return;
  beState.zoom = key;
  beState.expChain = null;
  $("#beZoomTitle").textContent = c.name;
  $("#beZoomBody").innerHTML = `<div class="be-cell ${c.cls}"><div class="be-cell-b">${c.body(true)}</div></div>`;
  $("#beZoom").classList.add("show");
  if (locateTask) {
    const el = $("#beZoomBody").querySelector(`[data-task="${locateTask}"]`);
    if (el) el.scrollIntoView({ block: "center" });
  }
}
function closeZoom() { beState.zoom = null; $("#beZoom").classList.remove("show"); }
function rerenderZoom() {
  const c = BE_CELLS.find((x) => x.key === beState.zoom);
  if (c) $("#beZoomBody").innerHTML = `<div class="be-cell ${c.cls}"><div class="be-cell-b">${c.body(true)}</div></div>`;
}

/* ── 事件（委托） ── */

document.addEventListener("DOMContentLoaded", () => {
  renderGrid();
  window.onProjectChange = () => { beState.expChain = null; renderGrid(); };

  /* 密度切换（内存态，只作用于网格） */
  $("#beGrid").classList.toggle("compact", beState.density === "compact");
  $$("#beDensity .chip").forEach((b) => {
    b.classList.toggle("active", b.dataset.d === beState.density);
    b.addEventListener("click", () => {
      beState.density = b.dataset.d;
      $("#beGrid").classList.toggle("compact", beState.density === "compact");
      $$("#beDensity .chip").forEach((x) => x.classList.toggle("active", x === b));
    });
  });

  $("#beGrid").addEventListener("click", (e) => {
    const view = e.target.closest(".be-view");
    if (view) { openZoom("task", view.dataset.task); return; }
    const add = e.target.closest(".be-prop-add");
    if (add) {
      const rm = curProject().roadmaps.find((r) => r.id === add.dataset.rm);
      const ph = rm && rm.phases.find((x) => x.no === add.dataset.ph);
      if (ph) {
        beState.draftN += 1;
        ph.proposals.push({
          slug: `draft-${beState.draftN}`, ti: "草稿提案（新挂）", st: "草稿", stc: "idle",
          intent: "new-feature", updated: "今天", chain: { prd: "—", tech: "—", tasks: "—", ac: "—" },
          tasks: [], bugs: [], tests: { journeys: [] },
        });
        beState.expRm = rm.id; state.roadmap = rm.id;
        renderGrid();
      }
      return;
    }
    const propChip = e.target.closest(".be-prop-chip, .be-sel-chip");
    if (propChip) { state.prop = propChip.dataset.prop; renderGrid(); return; }
    const rmRow = e.target.closest(".be-rm-row");
    if (rmRow) {
      if (!e.target.closest(".be-prop-chip")) {
        const id = rmRow.dataset.rm;
        beState.expRm = beState.expRm === id ? null : id;
        state.roadmap = id;
      }
      renderGrid();
      return;
    }
    const h = e.target.closest(".be-cell-h");
    if (h) openZoom(h.closest(".be-cell").dataset.cell);
  });

  $("#beZoomClose").addEventListener("click", closeZoom);
  $("#beZoom").addEventListener("click", (e) => {
    const expNode = e.target.closest(".chain-node[data-exp]");
    if (expNode) {
      const key = expNode.dataset.exp;
      beState.expChain = beState.expChain === key ? null : key;
      if (beState.zoom === "chain") rerenderZoom();
      return;
    }
    if (e.target.closest(".be-prop-chip, .be-sel-chip")) {
      state.prop = e.target.closest("[data-prop]").dataset.prop;
      beState.expChain = null;
      if (beState.zoom === "chain") rerenderZoom();
      else renderGrid();
      return;
    }
    if (e.target === $("#beZoom")) closeZoom();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && beState.zoom) closeZoom(); });
});
