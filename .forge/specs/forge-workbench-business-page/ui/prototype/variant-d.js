"use strict";
/* 方案 D · 看板聚合：看板主体 + 顶部阶段进度条 + 底部缺陷/测试双栏 + 右侧详情抽屉
   细化版：卡片依赖徽标 / hover 快捷动作 / WIP 提示 / 抽屉深化 / 阶段条 tooltip / 列头加任务 / 旅程抽屉 */

const vd = { filter: "all", hlPhase: null, addCol: null };

const COLS = [
  { key: "pending", label: "待办" },
  { key: "in_progress", label: "进行" },
  { key: "blocked", label: "阻塞" },
  { key: "completed", label: "完成" },
];
const ST_LABEL = { pending: "待办", in_progress: "进行", blocked: "阻塞", completed: "完成" };
const WIP_LIMIT = 3;

/* ── 本地硬编码映射（原型演示数据，非 core 数据） ── */
const DEPS = { "T-09": ["T-07"], "T-08": ["T-07"], "T-13": ["T-07"], "T-14": ["T-13"], "T-15": ["T-09"] };
const BLOCK_REASON = {
  "T-11": "等 NTFS 可继承 ACE 授权时序判例（f9a23367）修复回归证据；阻塞于探针脚本复跑。",
};
const AC_DETAIL = {
  "T-07": ["core 服务端入口可装配（ctx 注入）", "Schemastery Config 声明完整", "插件目录装载路径打通", "面板注册回调可触发", "契约测试覆盖入口"],
  "T-08": ["worktree ↔ 工作区映射表落地", "归属查询 O(1)", "删除树清理映射", "WYSIWYG 判例回归"],
  "T-09": ["面板注册 API 签名", "layout 装配", "插槽渲染", "空态占位", "卸载清理", "契约测试"],
  "T-11": ["取消不残留目录", "取消不落空项目", "回归脚本入链"],
  "T-13": ["五通道路由", "本机鉴权", "错误码契约", "契约测试"],
  "T-14": ["范围声明准确", "安装可解析", "文档同步", "四门通过"],
  "T-15": ["参数清单裁定", "layout 裁定纪要"],
  "T-05": ["pack 产物校验", "清单比对", "安装冒烟", "脚本入仓"],
  "T-01": ["探针脚本运行", "结论落档"],
};
const GATE_DETAIL = {
  "T-07": { compile: true, fmt: true, lint: true, test: false },
  "T-13": { compile: true, fmt: true, lint: true, test: true },
  "T-14": { compile: true, fmt: true, lint: true, test: true },
  "T-05": { compile: true, fmt: true, lint: true, test: true },
  "T-01": { compile: true, fmt: true, lint: true, test: true },
};
const PROP_DETAIL = {
  prd: { label: "PRD 要点", body: "插件化退役独立产品：官方机械只插孔不改制；装配缝归属插件域；对齐判据 = 官方实机形态逐位对照。含 3 个用户故事与 UI 功能清单。" },
  tech: { label: "设计模块清单", body: "模块：plugin-forge（宿主 wiring）/ plugin-manager 安装通道 / ctx 服务键 / workbench 面板注册。ER：无持久化新增。schema：Config 声明。" },
  ac: { label: "验收证据", body: "旅程「安装→启用→面板加载」✓ 12/12；「worktree 归属 WYSIWYG」✓ 8/8；证据债务：e2e 真机 ×2 未清。" },
};
const BUG_DETAIL = {
  "open-1": { trigger: "pnpm i 官方 peer @alpha 范围时触发 ERESOLVE", expect: "peer 范围声明后可直接安装", actual: "ERESOLVE 报错，需复现取证", loc: "packages/plugins/*/package.json", et: "装配" },
  "open-2": { trigger: "窄容器（<900px）conversation 浮层展开时遮挡格头", expect: "浮层悬浮不遮挡操作面", actual: "格头被覆盖不可点", loc: "styles.css @container 段", et: "布局" },
  "open-3": { trigger: "暗色主题下查看 warn 状态 sdot", expect: "对比度 ≥ 3:1", actual: "对比度约 1.8:1", loc: "styles.css .sdot.warn", et: "可访问性" },
  "f9a23367": { trigger: "对满树目录执行 icacls /grant (OI)(CI)", expect: "毫秒级返回", actual: "分钟级独占 1 核，阻塞发送链", loc: "ACL 授权预铸时序", et: "时序" },
  "a50db966": { trigger: "换线过程中点击 roadmap 链接", expect: "平滑切换到新线", actual: "闪屏：中间态落入空态分支", loc: "状态机分支", et: "状态机" },
};
const JOURNEY_DETAIL = {
  "安装→启用→面板加载": { risk: "高", steps: "本地 .tgz 安装 → host 重启 → 插件装载 → 面板注册 → 渲染断言", last: "✓ 12/12 · 今天 · 42s" },
  "worktree 归属 WYSIWYG": { risk: "高", steps: "选中 worktree → 新建会话 → 校验会话归属 = 所选树（显式传参）", last: "✓ 8/8 · 昨天 · 31s" },
  "本地 .tgz 安装重启": { risk: "中", steps: "pack → 安装 → 重启 → 插件列表可见", last: "✓ 4/4 · 3 天前 · 18s" },
  "模式切换会话筛选": { risk: "中", steps: "切换视图模式 → 会话列表按模式过滤 → 记忆不劫持创建路由", last: "✓ 5/5 · 今天 · 12s" },
};

function rmShort(rm) { return rm.id.replace(/^rm-/, ""); }

/* 当前 Roadmap 的全部 {pr, phase, rm} 命中 */
function rmHits() {
  const rm = curRoadmap();
  return rm.phases.flatMap((phase) => phase.proposals.map((pr) => ({ pr, phase, rm })));
}

function successors(id) {
  return Object.entries(DEPS).filter(([, pre]) => pre.includes(id)).map(([k]) => k);
}

function acItems(t) {
  const list = AC_DETAIL[t.id];
  if (list) {
    const m = +String(t.ac).split("/")[0] || 0;
    return list.map((txt, i) => ({ txt, st: i < m ? "✓" : "✗" }));
  }
  return [{ txt: "（AC 明细待补）", st: "·" }];
}

function gateTag(gate) {
  if (!gate) return "";
  const cls = gate.includes("✗") ? "err" : gate.includes("✓") ? "ok" : "warn";
  return `<span class="tag ${cls}">${gate}</span>`;
}

function bugChainChip(hit) {
  return `<span class="tag acc">${rmShort(hit.rm)}·${hit.phase.no}·${hit.pr.slug}</span>`;
}

function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }

/* ── 顶栏：项目名 + 阶段进度条 + 线切换 + KPI + 新建会话 ── */
function renderTop() {
  const p = curProject();
  const rm = curRoadmap();
  $("#vdProjName").textContent = p.name;
  const curNo = (() => { const ph = rm.phases.find((x) => x.pct > 0 && x.pct < 100); return ph ? ph.no : null; })();
  $("#vdPhases").innerHTML = rm.phases.map((ph) => `
    <button class="vd-phase${vd.hlPhase === ph.no ? " hl" : ""}${ph.no === curNo ? " cur" : ""}" data-ph="${ph.no}"
      data-tip="${ph.no} ${ph.name}|时间框 ${ph.eta}|提案 ${ph.proposals.length} 个|完成度 ${ph.pct}%">
      <span class="nm">${ph.no} ${ph.name}</span>
      <span class="bar"><i style="width:${ph.pct}%"></i></span>
      <span class="pct">${ph.pct}%</span>
    </button>`).join("");
  $$("#vdPhases .vd-phase").forEach((b) => {
    b.addEventListener("click", () => {
      const no = b.dataset.ph;
      vd.hlPhase = vd.hlPhase === no ? null : no;
      renderTop();
      renderKanban();
    });
    b.addEventListener("mouseenter", () => showTip(b, (b.dataset.tip || "").split("|").join("\n")));
    b.addEventListener("mouseleave", hideTip);
  });
  $("#vdRmChips").innerHTML = p.roadmaps.map((r) =>
    `<button class="rm-chip${r.id === rm.id ? " active" : ""}" data-rm="${r.id}">${r.name}</button>`).join("");
  $$("#vdRmChips .rm-chip").forEach((c) => c.addEventListener("click", () => {
    if (state.roadmap === c.dataset.rm) return;
    state.roadmap = c.dataset.rm;
    vd.filter = "all"; vd.hlPhase = null; vd.addCol = null;
    renderAll();
  }));
  const hits = rmHits();
  const tasks = hits.flatMap((h) => h.pr.tasks);
  const bugs = allBugs();
  $("#vdKpi").innerHTML = `
    <span class="tag">提案 ${hits.length}</span>
    <span class="tag">任务 ${tasks.length}</span>
    <span class="tag">缺陷 ${bugs.filter((b) => b.b.st === "开放").length} 开放</span>
    <span class="tag ${p.projectTests.runs.fail ? "err" : "ok"}">测试 ${p.projectTests.runs.pass}/${p.projectTests.runs.pass + p.projectTests.runs.fail}</span>`;
}

/* 浮动 tooltip */
function showTip(el, text) {
  if (!text) return;
  const tip = $("#vdTip");
  tip.textContent = text;
  tip.classList.add("show");
  const r = el.getBoundingClientRect();
  tip.style.left = Math.min(r.left, window.innerWidth - 260) + "px";
  tip.style.top = (r.bottom + 6) + "px";
}
function hideTip() { $("#vdTip")?.classList.remove("show"); }

/* ── 提案过滤 chips ── */
function renderFilters() {
  const hits = rmHits();
  $("#vdFilters").innerHTML = `<button class="f-chip${vd.filter === "all" ? " active" : ""}" data-f="all">全部</button>` +
    hits.map((h) => `<button class="f-chip${vd.filter === h.pr.slug ? " active" : ""}" data-f="${h.pr.slug}">${h.pr.slug}</button>`).join("");
  $$("#vdFilters .f-chip").forEach((c) => c.addEventListener("click", () => {
    vd.filter = c.dataset.f; vd.addCol = null;
    renderFilters();
    renderKanban();
  }));
}

/* ── 看板 ── */
function renderKanban() {
  const hits = rmHits().filter((h) => vd.filter === "all" || h.pr.slug === vd.filter);
  const cards = hits.flatMap((h) =>
    h.pr.tasks.map((t) => ({ t, h, hl: vd.hlPhase === h.phase.no })));
  const anyCard = cards.length > 0;
  const nextId = "T-" + String(Math.max(0, ...rmHits().flatMap((h) => h.pr.tasks.map((t) => +String(t.id).split("-")[1] || 0))) + 1).padStart(2, "0");
  $("#vdKanban").innerHTML = COLS.map((col) => {
    const list = cards.filter((c) => c.t.st === col.key);
    const wip = col.key === "in_progress" && list.length > WIP_LIMIT;
    return `<div class="kb-col" data-col="${col.key}">
      <div class="kb-h${wip ? " wip" : ""}">${col.label}<span class="n${wip ? " warn" : ""}"${wip ? ' data-wip="1"' : ""}>${list.length}</span>
        <button class="vd-col-add" data-col="${col.key}" title="追加任务">＋</button></div>
      ${list.map((c) => {
        const deps = (DEPS[c.t.id] || []).map((d) => `<span class="tag vd-dep" title="依赖前驱 ${d}">←${d}</span>`).join("");
        const quick = c.t.st === "in_progress"
          ? `<button class="vd-quick" data-act="completed">→ 完成</button>`
          : c.t.st === "pending" ? `<button class="vd-quick" data-act="in_progress">→ 进行</button>` : "";
        return `
        <div class="kb-card${c.hl ? " hl" : ""}" data-slug="${c.h.pr.slug}" data-id="${c.t.id}">
          <span class="id">${c.t.id}</span>
          <span class="ti">${c.t.ti}</span>
          <div class="meta">
            <span class="tag acc">${rmShort(c.h.rm)}·${c.h.phase.no}·${c.h.pr.slug}</span>
            <span class="tag">AC ${c.t.ac}</span>
            ${deps}${gateTag(c.t.gate)}
          </div>
          <div class="vd-quick-row">${quick}</div>
        </div>`;
      }).join("") || (anyCard ? `<div class="vd-kb-ph">虚线占位 · 无${col.label}任务</div>` : `<div class="vd-kb-empty">—</div>`)}
      ${vd.addCol === col.key ? `
        <div class="vd-add-form">
          <input class="input vd-add-ti" id="vdAddTi" placeholder="任务标题（UI 态演示）"/>
          <select class="input vd-add-prop" id="vdAddProp">${rmHits().map((h) => `<option value="${h.pr.slug}"${vd.filter === h.pr.slug ? " selected" : ""}>${h.pr.slug}</option>`).join("")}</select>
          <div class="vd-add-btns"><button class="btn sm primary" id="vdAddOk">加入</button><button class="btn sm ghost" id="vdAddNo">取消</button></div>
        </div>` : ""}
    </div>`;
  }).join("");
  $$("#vdKanban .kb-card").forEach((card) => card.addEventListener("click", (e) => {
    if (e.target.closest(".vd-quick")) return;
    const hit = rmHits().find((h) => h.pr.slug === card.dataset.slug);
    const t = hit.pr.tasks.find((x) => x.id === card.dataset.id);
    openTaskDrawer(t, hit);
  }));
  $$("#vdKanban .vd-quick").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const card = b.closest(".kb-card");
    const hit = rmHits().find((h) => h.pr.slug === card.dataset.slug);
    const t = hit.pr.tasks.find((x) => x.id === card.dataset.id);
    t.st = b.dataset.act; // 内存态移列
    renderTop(); renderKanban(); renderBottom();
  }));
  $$("#vdKanban .vd-col-add").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    vd.addCol = vd.addCol === b.dataset.col ? null : b.dataset.col;
    renderKanban();
    $("#vdAddTi")?.focus();
  }));
  $("#vdAddOk")?.addEventListener("click", () => {
    const ti = $("#vdAddTi").value.trim();
    if (!ti) { $("#vdAddTi").focus(); return; }
    const hit = rmHits().find((h) => h.pr.slug === $("#vdAddProp").value) ?? rmHits()[0];
    hit.pr.tasks.push({ id: nextId, ti, st: vd.addCol, ac: "0/0", gate: "" }); // UI 态
    vd.addCol = null;
    renderTop(); renderKanban(); renderBottom();
  });
  $("#vdAddNo")?.addEventListener("click", () => { vd.addCol = null; renderKanban(); });
  $$("#vdKanban .kb-h .n[data-wip]").forEach((n) => {
    const h = n.closest(".kb-h");
    h.addEventListener("mouseenter", () => showTip(h, "进行列在制品 " + n.textContent + " > " + WIP_LIMIT + "：建议收敛在制品"));
    h.addEventListener("mouseleave", hideTip);
  });
}

/* ── 缺陷台账 + 测试 ── */
function allBugs() {
  const rows = [];
  for (const hit of rmHits()) for (const b of hit.pr.bugs) rows.push({ b, hit });
  for (const b of curProject().projectBugs) rows.push({ b, hit: null });
  return rows;
}

function renderBottom() {
  const p = curProject();
  const bugs = allBugs();
  const open = bugs.filter((r) => r.b.st === "开放").length;
  const fixed = bugs.filter((r) => r.b.st === "已修复").length;
  const recur = bugs.filter((r) => r.b.recur > 0).length;
  $("#vdBugStats").innerHTML = open === 0
    ? `<span class="tag ok">✓ 缺陷全清</span><span class="tag ok">已修复 ${fixed}</span>`
    : `<span class="tag err">开放 ${open}</span><span class="tag ok">已修复 ${fixed}</span><span class="tag warn">复发链 ${recur}</span>`;
  $("#vdBugs").innerHTML = bugs.map((r, i) => `
    <div class="bug-row" data-i="${i}">
      <span class="id">${r.b.id}</span><span class="s">${r.b.s}</span>
      ${r.hit ? bugChainChip(r.hit) : `<span class="tag">项目级</span>`}
      ${r.b.recur > 0 ? `<span class="recur" title="复发链">↻${r.b.recur}</span>` : ""}
      <span class="tag ${r.b.stc}">${r.b.st}</span>
    </div>`).join("") || `<div class="vd-kb-empty">—</div>`;
  $$("#vdBugs .bug-row").forEach((row) => row.addEventListener("click", () => openBugDrawer(bugs[+row.dataset.i])));

  const journeys = rmHits().flatMap((h) => h.pr.tests.journeys.map((j) => ({ j, h })));
  $("#vdJourneys").innerHTML = journeys.map(({ j, h }) => `
    <div class="vd-journey" data-nm="${esc(j.nm)}">
      <span class="s">${j.nm}</span>${bugChainChip(h)}
      <span class="tag ${j.risk === "高" ? "err" : j.risk === "中" ? "warn" : ""}">${j.risk}风险</span>
      <span class="tag ${j.runs.includes("✗") ? "err" : "ok"}">${j.runs}</span>
    </div>`).join("") || `<div class="vd-kb-empty">当前线无旅程</div>`;
  $$("#vdJourneys .vd-journey").forEach((r) => r.addEventListener("click", () => {
    const j = journeys.find((x) => x.j.nm === r.dataset.nm);
    openJourneyDrawer(j.j, j.h);
  }));
  const t = p.projectTests;
  $("#vdTestCards").innerHTML = `
    <div class="test-card"><span class="nm">契约</span><span class="meta"><span class="tag acc">${t.contracts} 份</span></span></div>
    <div class="test-card"><span class="nm">运行</span><span class="meta"><span class="tag ok">✓ ${t.runs.pass}</span><span class="tag ${t.runs.fail ? "err" : ""}">✗ ${t.runs.fail}</span></span></div>
    <div class="test-card"><span class="nm">证据债务</span><span class="meta"><span class="tag ${t.runs.debt === "—" ? "" : "warn"}">${t.runs.debt}</span></span></div>`;
}

/* ── 抽屉 ── */
function openDrawer(html) {
  $("#vdDrawer").innerHTML = `<button class="btn ghost x vd-drawer-close" id="vdClose">×</button>${html}`;
  $("#vdDrawer").classList.add("open");
  $("#vdDrawer").setAttribute("aria-hidden", "false");
  $("#vdDrawerMask").classList.add("show");
  $("#vdClose").addEventListener("click", closeDrawer);
}

function closeDrawer() {
  $("#vdDrawer").classList.remove("open");
  $("#vdDrawer").setAttribute("aria-hidden", "true");
  $("#vdDrawerMask").classList.remove("show");
}

function drawerSec(title) { return `<div class="vd-drawer-sec">${title}</div>`; }

/* 任务抽屉：归属链全文 + AC 逐条 + 四质量门 + 依赖链 + 阻塞原因 + 可展开提案链摘要 */
function openTaskDrawer(t, hit) {
  const full = `归属链：${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${hit.pr.slug} ▸ ${t.id}`;
  const g = GATE_DETAIL[t.id] ?? { compile: t.st === "completed", fmt: t.st === "completed", lint: t.st === "completed", test: t.gate?.includes("✗") === false && t.st === "completed" };
  const gateRow = (k, v) => `<div class="vd-gate-row"><span class="k">${k}</span><span class="tag ${v === true ? "ok" : v === false ? "err" : ""}">${v === true ? "✓ 通过" : v === false ? "✗ 未过" : "· 待跑"}</span></div>`;
  const pre = (DEPS[t.id] || []).map((d) => `<span class="chain-node">${d}</span>`).join(`<span class="chain-arrow">←</span>`) || `<span class="chain-note">无前驱</span>`;
  const suc = successors(t.id).map((d) => `<span class="chain-node">${d}</span>`).join(`<span class="chain-arrow">→</span>`) || `<span class="chain-note">无后继</span>`;
  const chainNode = (key, label, state) => `
    <button class="vd-xnode" data-x="${key}">
      <span class="chain-node ${state === "done" ? "done" : state === "cur" ? "cur" : ""}">${state === "done" ? ICONS.check : ""}${label}<span class="vd-caret">▾</span></span>
    </button>`;
  openDrawer(`
    <h3>${t.ti}<span class="tag ${t.st === "blocked" ? "err" : t.st === "in_progress" ? "warn" : t.st === "completed" ? "ok" : ""}">${ST_LABEL[t.st]}</span></h3>
    <div class="chain-note">${full}</div>
    <div class="chain"><span class="chain-node">${t.id}</span><span class="chain-arrow">→</span>
      <span class="chain-node cur">AC ${t.ac}</span>${t.gate ? `<span class="chain-arrow">→</span><span class="chain-node ${t.gate.includes("✗") ? "" : "done"}">${t.gate}</span>` : ""}</div>
    ${drawerSec("验收标准（逐条）")}
    <div class="vd-ac-list">${acItems(t).map((a) => `
      <div class="vd-ac-item"><span class="st ${a.st === "✓" ? "ok" : a.st === "✗" ? "err" : ""}">${a.st}</span><span>${a.txt}</span></div>`).join("")}</div>
    ${drawerSec("质量门")}
    ${gateRow("compile", g.compile)}${gateRow("fmt", g.fmt)}${gateRow("lint", g.lint)}${gateRow("test", g.test)}
    ${drawerSec("依赖链（前驱 / 后继）")}
    <div class="vd-dep-row"><span class="k">前驱</span><span class="chain">${pre}</span></div>
    <div class="vd-dep-row"><span class="k">后继</span><span class="chain">${suc}</span></div>
    ${t.st === "blocked" ? drawerSec("阻塞原因") + `<div class="vd-block">${BLOCK_REASON[t.id] ?? "（待补）"}</div>` : ""}
    ${drawerSec("所属提案链摘要（节点可展开）")}
    <div class="chain">${chainNode("prop", "提案", "done")}<span class="chain-arrow">→</span>${chainNode("prd", "PRD", hit.pr.chain.prd)}<span class="chain-arrow">→</span>${chainNode("tech", "技术设计", hit.pr.chain.tech)}<span class="chain-arrow">→</span>${chainNode("ac", "验收", hit.pr.chain.ac === "已验收" ? "done" : "")}</div>
    <div class="vd-xbody" id="vdXbody"></div>
    ${drawerSec("提案任务")}
    ${hit.pr.tasks.map((x) => `<div class="att-row"><span class="kind">${x.id}</span><span class="txt">${x.ti}</span>
      <span class="tag">${ST_LABEL[x.st]}</span><span class="tag">AC ${x.ac}</span>${gateTag(x.gate)}</div>`).join("")}`);
  $$("#vdDrawer .vd-xnode").forEach((n) => n.addEventListener("click", () => {
    const key = n.dataset.x;
    const body = $("#vdXbody");
    if (body.dataset.open === key) { body.classList.remove("show"); body.dataset.open = ""; return; }
    const d = key === "prop"
      ? { label: "提案要点", body: `${hit.pr.ti}（${hit.pr.st}）· 意图 ${hit.pr.intent} · 更新 ${hit.pr.updated}。任务 ${hit.pr.chain.tasks}，验收 ${hit.pr.chain.ac}。` }
      : PROP_DETAIL[key] ?? { label: key, body: "（明细待补）" };
    body.innerHTML = `<div class="vd-xbody-in"><b>${d.label}</b><div>${d.body}</div></div>`;
    body.dataset.open = key;
    body.classList.add("show");
  }));
}

/* 缺陷抽屉：六字段 + 复发链时间线 */
function openBugDrawer(row) {
  const where = row.hit
    ? `归属链：${curProject().name} ▸ ${row.hit.rm.name} ▸ ${row.hit.phase.no} ${row.hit.phase.name} ▸ ${row.hit.pr.slug}`
    : `归属链：${curProject().name} ▸ 项目级`;
  const d = BUG_DETAIL[row.b.id] ?? { trigger: "（待补）", expect: "（待补）", actual: "（待补）", loc: "（待补）", et: row.b.et };
  const n = row.b.recur + 1; // 复发次数 + 初次登记
  const timeline = Array.from({ length: n }, (_, i) =>
    `<span class="vd-tl-dot${i === 0 ? " first" : ""}" title="第 ${i + 1} 次记录"></span>${i < n - 1 ? '<span class="vd-tl-line"></span>' : ""}`).join("");
  const field = (k, v) => `<div class="vd-field"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  openDrawer(`
    <h3>${row.b.s}<span class="tag ${row.b.stc}">${row.b.st}</span></h3>
    <div class="chain-note">${where}</div>
    ${drawerSec("缺陷六字段")}
    ${field("摘要", row.b.s)}${field("触发", d.trigger)}${field("预期", d.expect)}${field("实际", d.actual)}${field("位置", d.loc)}${field("类型", d.et)}
    ${drawerSec("复发链时间线")}
    <div class="vd-tl">${timeline}<span class="vd-tl-note">${n === 1 ? "单次记录，无复发" : `共 ${n} 次记录（复发 ×${row.b.recur}）`}</span></div>`);
}

/* 旅程抽屉 */
function openJourneyDrawer(j, hit) {
  const d = JOURNEY_DETAIL[j.nm] ?? { risk: j.risk, steps: "（步骤概要待补）", last: j.runs };
  openDrawer(`
    <h3>${j.nm}<span class="tag ${d.risk === "高" ? "err" : d.risk === "中" ? "warn" : ""}">${d.risk}风险</span></h3>
    <div class="chain-note">归属链：${curProject().name} ▸ ${hit.rm.name} ▸ ${hit.phase.no} ${hit.phase.name} ▸ ${hit.pr.slug}</div>
    ${drawerSec("步骤概要")}
    <div class="vd-steps">${d.steps}</div>
    ${drawerSec("最近运行")}
    <div class="chain"><span class="chain-node ${j.runs.includes("✗") ? "" : "done"}">${j.runs}</span></div>
    <div class="chain-note">${d.last}</div>`);
}

/* ── 汇总渲染 ── */
function renderAll() {
  renderTop();
  renderFilters();
  renderKanban();
  renderBottom();
}

window.onProjectChange = () => {
  vd.filter = "all"; vd.hlPhase = null; vd.addCol = null;
  renderAll();
};

document.addEventListener("DOMContentLoaded", () => {
  const tip = document.createElement("div");
  tip.id = "vdTip"; tip.className = "vd-tip";
  document.body.appendChild(tip);
  renderAll();
  $("#vdDrawerMask").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
});
