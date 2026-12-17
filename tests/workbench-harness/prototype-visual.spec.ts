// 视觉原型比对（test-strategy §8 / 契约 §2）：独立壳以原型同一数据集（prototype-dataset）
// 在对照页段清单内逐页段、同视口截图，与 design/prototype/index.html 对应页段逐像素比对。
// 基线 = 原型页段截图（首次运行从原型录得，落 __screenshots__/prototype/ 入 git）；
// 容差按 §8.3：概览整段 maxDiffPixelRatio 0.01、块级段 0.005、threshold 0.2。
// 官方件映射豁免（SegmentedControl ↔ .tt-seg）按契约 §2.4：段 8/9 的页签部分不对原型逐像素比对，
// 比对取壳的 goal-pane 内容区与原型对应 pane。
// 字族豁免（契约 §2.4，用户裁决 2026-12-17）：原型 body 自带系统字族栈，与壳 var(--dsw-font-family)
// 不同产生全字形光栅底噪——对照时给原型页运行时注入字族覆盖（正文与等宽均取壳侧令牌解析值，
// 不动原型源文件、不改容差），截图前经 computedStyle 探针断言两侧一致并留证。
// AC 达成符豁免（契约 §2.4「不呈现的内容」）：壳侧不呈现逐条 AC 的达成标记与计数——对照时给原型页
// 运行时隐藏 .mk 达成符列（占位回收，AC 文本列回到无达成符位置）、卡头「N/N 达成 · N 被承载」计数、
// 锚点达成/未达成/未覆盖三态色（归一中性色，锚点本体与连线几何保留），不动原型源文件、不改容差，
// 截图前经 computedStyle 探针断言隐藏生效并留证。仅段 8（AC 连线视图）适用。
// 结构替代段（契约 §2.4「退到结构/几何断言的页段」，fix-13 登记）：段 5（需关注块）跳过逐像素比对——
// 壳侧按 spec D2 / ui-usage §5 分三域子区块、原型平铺，条目数与 AC 派生行的有无不计入差异（用户裁决
// 2026-12-17），maxDiffPixelRatio 无法表达该规格驱动差异——改以几何/行形态断言组为验收口径
// （块尺寸 530×388、列表区内滚、三类行行高/字号/状态点与标签位置与原型一致），探针数据取自原型页
// 同视口，test.info().annotations 带因跳过留痕，取证落 .forge/tmp/m2-evidence/fix-13/。
// 反例注入：?visual-delta=padding|tint|font 三档——逐像素段任一档开启对应页段比对即红（§8.4）；
// 结构替代段由段内几何/行形态断言承担同款可红性（padding 改行内偏移、tint 改块底色、font 改卡头字号）。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WORKTREE_ROOT = path.resolve(HERE, '../..')

const PROTO_HREF = '/prototype/index.html'

function mainRepoRoot(): string {
  const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
    cwd: WORKTREE_ROOT,
  })
    .toString()
    .trim()
  return path.resolve(WORKTREE_ROOT, commonDir, '..')
}

function prototypeSource(): string {
  const local = path.join(
    WORKTREE_ROOT,
    '.forge/specs/forge-workbench-business-page/design/prototype/index.html',
  )
  if (fs.existsSync(local)) return fs.readFileSync(local, 'utf8')
  // 原型正本落主检出 .forge（worktree 不复制）——经 git common dir 解析主仓根。
  const mainPath = path.join(
    mainRepoRoot(),
    '.forge/specs/forge-workbench-business-page/design/prototype/index.html',
  )
  if (!fs.existsSync(mainPath)) {
    throw new Error(`原型 index.html 不存在：${mainPath}`)
  }
  return fs.readFileSync(mainPath, 'utf8')
}

const PROTO_HTML = prototypeSource()

/** 字族取证落 .forge/tmp/m2-evidence/fix-3/（主检出侧，不入 git），NDJSON 逐行追加。 */
function fontEvidenceFile(): string {
  const dir = path.join(mainRepoRoot(), '.forge/tmp/m2-evidence/fix-3')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'font-parity.ndjson')
}

/** AC 达成符隐藏取证落 .forge/tmp/m2-evidence/fix-10/（主检出侧，不入 git），NDJSON 逐行追加。 */
function acMarkHideEvidenceFile(): string {
  const dir = path.join(mainRepoRoot(), '.forge/tmp/m2-evidence/fix-10')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'ac-mark-hide.ndjson')
}

/** 需关注三类口径对齐取证落 .forge/tmp/m2-evidence/fix-12/（主检出侧，不入 git），NDJSON 逐行追加。 */
function attentionAlignEvidenceFile(): string {
  const dir = path.join(mainRepoRoot(), '.forge/tmp/m2-evidence/fix-12')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'attention-rows-align.ndjson')
}

/** 段 5 结构替代段几何探针取证落 .forge/tmp/m2-evidence/fix-13/（主检出侧，不入 git），NDJSON 逐行追加。 */
function attentionGeometryEvidenceFile(): string {
  const dir = path.join(mainRepoRoot(), '.forge/tmp/m2-evidence/fix-13')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'attention-geometry.ndjson')
}

/** 概览复合段需关注块屏蔽取证落 .forge/tmp/m2-evidence/fix-14/（主检出侧，不入 git），NDJSON 逐行追加。 */
function attentionMaskEvidenceFile(): string {
  const dir = path.join(mainRepoRoot(), '.forge/tmp/m2-evidence/fix-14')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, 'attention-mask.ndjson')
}

interface FontFamilyProbe {
  /** 正文计算字族（body computedStyle.fontFamily） */
  readonly body: string
  /** 等宽计算字族（经 var(--ds-font-family-code, monospace) 探针求同款解析值） */
  readonly mono: string
}

/** 字族探针：等宽取产品同款来源 var(--ds-font-family-code, monospace) 的解析值。 */
async function fontFamilyOf(page: Page): Promise<FontFamilyProbe> {
  return page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.position = 'absolute'
    probe.style.visibility = 'hidden'
    probe.style.fontFamily = 'var(--ds-font-family-code, monospace)'
    document.body.appendChild(probe)
    const mono = getComputedStyle(probe).fontFamily
    probe.remove()
    return { body: getComputedStyle(document.body).fontFamily, mono }
  })
}

/**
 * 原型页字族覆盖注入（契约 §2.4：正文与等宽取壳侧令牌解析值；注入晚于原型 <style> 故同特异性胜出）。
 * 等宽同时覆盖 --mono（原型自绘令牌）与 --ds-font-family-code（产品令牌来源）两处消费点。
 */
async function injectPrototypeFontOverride(
  protoPage: Page,
  shellPage: Page,
): Promise<void> {
  const shell = await fontFamilyOf(shellPage)
  await protoPage.addStyleTag({
    content: `:root { --mono: ${shell.mono}; --ds-font-family-code: ${shell.mono}; }\nbody { font-family: ${shell.body}; }`,
  })
}

/** computedStyle 探针：两侧 body 与等宽计算字族逐字一致即过；结果 NDJSON 留证。 */
async function fontParityProbe(
  protoPage: Page,
  shellPage: Page,
  segment: string,
): Promise<void> {
  const shell = await fontFamilyOf(shellPage)
  const proto = await fontFamilyOf(protoPage)
  expect(proto.body, `段 ${segment} 两侧 body 字族应一致`).toBe(shell.body)
  expect(proto.mono, `段 ${segment} 两侧等宽字族应一致`).toBe(shell.mono)
  fs.appendFileSync(
    fontEvidenceFile(),
    `${JSON.stringify({
      ts: new Date().toISOString(),
      segment,
      shell,
      proto,
      parity: true,
    })}\n`,
  )
}

/**
 * 原型页 AC 达成符隐藏注入（契约 §2.4「不呈现的内容」；注入晚于原型 <style> 故同特异性胜出）：
 * .mk 达成符列 display:none（占位回收，AC 文本列回到无达成符位置）、
 * 卡头「N/N 达成 · N 被承载」计数 .cnt display:none（其 margin-left:auto 转移到 .tri，
 * 保持卡头右缘箭头位置不变——壳侧卡头同样右缘收口）、
 * 锚点三态色归一为中性色（达成/未达成/未覆盖三态着色与未覆盖菱形旋转不呈现，
 * 锚点本体保留——壳侧每行渲染中性锚点，连线几何亦依赖锚点 rect）。
 */
async function hidePrototypeAcMarks(protoPage: Page): Promise<void> {
  await protoPage.addStyleTag({
    content: [
      '#mapWrap .ac-row .mk { display: none; }',
      '#mapWrap .goal-title .cnt { display: none; }',
      '#mapWrap .goal-title .tri { margin-left: auto; }',
      '#mapWrap .ac-row .ac-anchor { background: var(--bd4); }',
      '#mapWrap .ac-row.uncov .ac-anchor { border-radius: 999px; transform: translate(0, -50%); }',
    ].join('\n'),
  })
}

interface AcMarkHideProbe {
  /** .mk 达成符列元素数 / display:none 数 */
  readonly mkCount: number
  readonly mkHidden: number
  /** 卡头计数 .cnt 元素数 / display:none 数 */
  readonly cntCount: number
  readonly cntHidden: number
  /** 锚点 .ac-anchor 元素数 / 三态色归一后中性色锚点数 */
  readonly anchorCount: number
  readonly anchorNeutral: number
  /** 未覆盖锚点数 / 菱形旋转已复位数 */
  readonly uncovCount: number
  readonly uncovRounded: number
  /** 卡头箭头右缘几何（计数隐藏后 margin-left:auto 转移到 .tri 的占位证据，px） */
  readonly triRightGap: number
  /** AC 文本列与 id 列几何（占位回收断言：tx 左缘 = aid 左缘 + aid 宽 + gap 8） */
  readonly txLeft: number
  readonly aidLeft: number
  readonly aidWidth: number
}

async function acMarkHideStateOf(page: Page): Promise<AcMarkHideProbe> {
  return page.evaluate(() => {
    const wrap = document.querySelector('#mapWrap')
    if (wrap === null) throw new Error('#mapWrap 不存在')
    // 中性色解析：探针元素吃 var(--bd4) 后读 computed backgroundColor（与锚点同口径的 rgb 形态）
    const probe = document.createElement('span')
    probe.style.display = 'none'
    probe.style.background = 'var(--bd4)'
    wrap.appendChild(probe)
    const neutralColor = getComputedStyle(probe).backgroundColor
    probe.remove()
    const mks = [...wrap.querySelectorAll('.ac-row .mk')]
    const cnts = [...wrap.querySelectorAll('.goal-title .cnt')]
    const anchors = [...wrap.querySelectorAll('.ac-row .ac-anchor')]
    const uncovAnchors = [...wrap.querySelectorAll('.ac-row.uncov .ac-anchor')]
    const tris = [...wrap.querySelectorAll('.goal-title .tri')]
    const row = wrap.querySelector('.ac-row')
    if (row === null) throw new Error('#mapWrap 内无 .ac-row')
    const aid = row.querySelector('.aid')
    const tx = row.querySelector('.tx')
    if (aid === null || tx === null) throw new Error('.ac-row 缺 aid/tx 列')
    const firstTri = tris[0]
    if (firstTri === undefined || firstTri.parentElement === null) {
      throw new Error('#mapWrap 内无 .tri 卡头箭头')
    }
    const titleBox = firstTri.parentElement.getBoundingClientRect()
    return {
      mkCount: mks.length,
      mkHidden: mks.filter((el) => getComputedStyle(el).display === 'none')
        .length,
      cntCount: cnts.length,
      cntHidden: cnts.filter((el) => getComputedStyle(el).display === 'none')
        .length,
      anchorCount: anchors.length,
      anchorNeutral: anchors.filter(
        (el) => getComputedStyle(el).backgroundColor === neutralColor,
      ).length,
      uncovCount: uncovAnchors.length,
      uncovRounded: uncovAnchors.filter(
        (el) => getComputedStyle(el).borderRadius === '999px',
      ).length,
      triRightGap: titleBox.right - firstTri.getBoundingClientRect().right,
      txLeft: tx.getBoundingClientRect().left,
      aidLeft: aid.getBoundingClientRect().left,
      aidWidth: aid.getBoundingClientRect().width,
    }
  })
}

/** computedStyle 探针：达成符/计数全隐藏、锚点三态色归一、AC 文本列回到无达成符位置即过；NDJSON 留证。 */
async function acMarkHideProbe(
  protoPage: Page,
  segment: string,
): Promise<void> {
  const state = await acMarkHideStateOf(protoPage)
  expect(
    state.mkCount,
    `段 ${segment} 原型页应存在 .mk 达成符（注入前提在场）`,
  ).toBeGreaterThan(0)
  expect(state.mkHidden, `段 ${segment} .mk 达成符应全部 display:none`).toBe(
    state.mkCount,
  )
  expect(
    state.cntCount,
    `段 ${segment} 原型页应存在卡头计数 .cnt`,
  ).toBeGreaterThan(0)
  expect(state.cntHidden, `段 ${segment} 卡头计数应全部 display:none`).toBe(
    state.cntCount,
  )
  expect(
    state.anchorCount,
    `段 ${segment} 原型页应存在 .ac-anchor 锚点`,
  ).toBeGreaterThan(0)
  expect(
    state.anchorNeutral,
    `段 ${segment} 锚点应全部归一中性色（达成/未达成/未覆盖三态色不呈现）`,
  ).toBe(state.anchorCount)
  if (state.uncovCount > 0) {
    expect(
      state.uncovRounded,
      `段 ${segment} 未覆盖锚点菱形旋转应复位为中性圆点`,
    ).toBe(state.uncovCount)
  }
  // 卡头箭头仍收在卡头右缘（卡头 padding 12px；计数 display:none 后 margin-left:auto 转移到 .tri）
  expect(
    state.triRightGap,
    `段 ${segment} 卡头箭头应保持在卡头右缘（12px 卡头内距）`,
  ).toBeLessThanOrEqual(13)
  // 占位回收：.mk（宽 14 + flex gap 8 = 22px）隐藏后，AC 文本列回到紧贴 aid 列的位置
  expect(
    Math.abs(state.txLeft - (state.aidLeft + state.aidWidth + 8)),
    `段 ${segment} AC 文本列应回到无达成符位置（22px 达成符列已回收）`,
  ).toBeLessThanOrEqual(0.5)
  fs.appendFileSync(
    acMarkHideEvidenceFile(),
    `${JSON.stringify({ ts: new Date().toISOString(), segment, ...state, hidden: true })}\n`,
  )
}

/**
 * 原型页需关注块三类口径对齐（契约 §2.4「需关注块行构成（段 5）」）：原型 atts 多画的
 * AC 派生行（「AC x 未覆盖 / 任务 x 有不可对齐结算」）不属三类需求，产品不为像素对齐扩读面——
 * 对照时按三类口径过滤原型数据集并重渲染（同 fix-10 注入机制：不动原型源文件、不改容差、
 * 占位随重渲染自然回收，「展开更多」分页与计数徽标随三类口径重算）。
 * 经 evaluate 字符串调页面全局（P / renderAttention 为原型经典 script 顶层绑定）。
 */
async function alignPrototypeAttentionRows(protoPage: Page): Promise<number> {
  return protoPage.evaluate<number>(
    `(() => {
      const before = P().atts.length;
      P().atts = P().atts.filter(
        (a) => !(a.ti.includes('未覆盖') || a.ti.includes('不可对齐结算')),
      );
      renderAttention();
      return before - P().atts.length;
    })()`,
  )
}

interface AttentionAlignProbe {
  /** 三类口径过滤后的行数 */
  readonly rowCount: number
  /** 残留 AC 派生行数（应恒 0） */
  readonly acRowCount: number
  /** 「展开更多」分页 chip 数（三类行 ≤ 分页片长时应恒 0） */
  readonly moreChipCount: number
  /** 计数徽标文本（随三类口径重算） */
  readonly badgeText: string
}

async function attentionAlignStateOf(page: Page): Promise<AttentionAlignProbe> {
  return page.evaluate(() => {
    const att = document.querySelector('#ga-att')
    if (att === null) throw new Error('#ga-att 不存在')
    const rows = [...att.querySelectorAll('.att-row')]
    return {
      rowCount: rows.length,
      acRowCount: rows.filter((row) => {
        const title = row.querySelector('.ti')?.textContent ?? ''
        return title.includes('未覆盖') || title.includes('不可对齐结算')
      }).length,
      moreChipCount: att.querySelectorAll("[data-more='att']").length,
      badgeText: document.querySelector('#attCount')?.textContent ?? '',
    }
  })
}

/** computedStyle 探针：AC 派生行零残留、分页 chip 不呈现、徽标 = 三类行数即过；NDJSON 留证。 */
async function attentionAlignProbe(
  protoPage: Page,
  segment: string,
): Promise<void> {
  const state = await attentionAlignStateOf(protoPage)
  expect(
    state.acRowCount,
    `段 ${segment} 原型页三类口径过滤后不应残留 AC 派生行`,
  ).toBe(0)
  expect(
    state.moreChipCount,
    `段 ${segment} 三类行不超分页片长，「展开更多」chip 不应呈现`,
  ).toBe(0)
  expect(state.badgeText, `段 ${segment} 计数徽标应随三类口径重算`).toBe(
    `${state.rowCount} 条`,
  )
  fs.appendFileSync(
    attentionAlignEvidenceFile(),
    `${JSON.stringify({ ts: new Date().toISOString(), segment, ...state, aligned: true })}\n`,
  )
}

/**
 * 段 5 结构替代段几何/行形态探针（契约 §2.4 结构替代段登记）：同一形态面在壳与原型两侧各测一份，
 * 断言逐项对照。取首个行代表行形态（两侧行结构同构：状态点 + 标题 + 次行）。
 */
interface AttentionGeomState {
  /** 块容器宽高（clientWidth/clientHeight，px） */
  readonly blockW: number
  readonly blockH: number
  /** 块底色（computed backgroundColor——tint 档的可红面） */
  readonly blockBg: string
  /** 卡头标题字号（computed fontSize——font 档的可红面） */
  readonly headerFontSize: string
  /** 列表区内滚（scrollHeight > clientHeight） */
  readonly listScrolls: boolean
  /** 行数与首行形态 */
  readonly rowCount: number
  readonly rowHeight: number
  readonly rowFontSize: string
  /** 状态点相对行左/上偏移与满径（px） */
  readonly dotLeft: number
  readonly dotTop: number
  readonly dotSize: number
  /** 标签（标题块）相对行左偏移与次行字号 */
  readonly titleLeft: number
  readonly trailFontSize: string
}

/** 壳侧需关注块形态探针（[data-dswf-block-kind="attention"]）。 */
async function attentionShellGeomStateOf(
  page: Page,
): Promise<AttentionGeomState> {
  return page.evaluate<AttentionGeomState>(() => {
    const block = document.querySelector('[data-dswf-block-kind="attention"]')
    if (block === null) throw new Error('壳侧需关注块不存在')
    const head = block.querySelector('.dswf-block-head-title')
    if (head === null) throw new Error('壳侧需关注卡头标题不存在')
    const row = block.querySelector('[data-dswf-att-row]')
    if (row === null) throw new Error('壳侧需关注块无行')
    const dot = row.querySelector('.dswf-att-dot')
    const title = row.querySelector('.dswf-att-title')
    const trail = row.querySelector('.dswf-att-trail')
    if (dot === null || title === null || trail === null) {
      throw new Error('壳侧需关注行缺状态点/标题/次行')
    }
    const rowRect = row.getBoundingClientRect()
    const dotRect = dot.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    const lists = [...block.querySelectorAll('[data-dswf-scroll-list]')]
    return {
      blockW: block.getBoundingClientRect().width,
      blockH: block.getBoundingClientRect().height,
      blockBg: getComputedStyle(block).backgroundColor,
      headerFontSize: getComputedStyle(head).fontSize,
      listScrolls: lists.some((l) => l.scrollHeight > l.clientHeight),
      rowCount: block.querySelectorAll('[data-dswf-att-row]').length,
      rowHeight: rowRect.height,
      rowFontSize: getComputedStyle(row).fontSize,
      dotLeft: dotRect.left - rowRect.left,
      dotTop: dotRect.top - rowRect.top,
      dotSize: dotRect.width,
      titleLeft: titleRect.left - rowRect.left,
      trailFontSize: getComputedStyle(trail).fontSize,
    }
  })
}

/** 原型侧需关注块形态探针（#ga-att：.blk-h 卡头 / .att-row 行 / .sdot 状态点 / .ti+.own 标签）。 */
async function attentionProtoGeomStateOf(
  page: Page,
): Promise<AttentionGeomState> {
  return page.evaluate<AttentionGeomState>(() => {
    const block = document.querySelector('#ga-att')
    if (block === null) throw new Error('#ga-att 不存在')
    const head = block.querySelector('.blk-h')
    if (head === null) throw new Error('原型需关注卡头不存在')
    const row = block.querySelector('.att-row')
    if (row === null) throw new Error('原型需关注块无行')
    const dot = row.querySelector('.sdot')
    const title = row.querySelector('.ti')
    const trail = row.querySelector('.own')
    if (dot === null || title === null || trail === null) {
      throw new Error('原型需关注行缺状态点/标题/次行')
    }
    const list = block.querySelector('#attList')
    if (list === null) throw new Error('#attList 不存在')
    const rowRect = row.getBoundingClientRect()
    const dotRect = dot.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    return {
      blockW: block.getBoundingClientRect().width,
      blockH: block.getBoundingClientRect().height,
      blockBg: getComputedStyle(block).backgroundColor,
      headerFontSize: getComputedStyle(head).fontSize,
      listScrolls: list.scrollHeight > list.clientHeight,
      rowCount: block.querySelectorAll('.att-row').length,
      rowHeight: rowRect.height,
      rowFontSize: getComputedStyle(row).fontSize,
      dotLeft: dotRect.left - rowRect.left,
      dotTop: dotRect.top - rowRect.top,
      dotSize: dotRect.width,
      titleLeft: titleRect.left - rowRect.left,
      trailFontSize: getComputedStyle(trail).fontSize,
    }
  })
}

/**
 * 段 5 结构替代段断言组（契约 §2.4 结构替代段登记，探针数据驱动）：
 * ①块尺寸 530×388（壳侧精确值，原型侧一致 ±1px）；②壳侧列表区内滚、块体不被行数撑高；
 * ③首行行高（±1px）/行字号/状态点满径与左右上偏移（±1px）/标签左偏移/次行字号与原型一致；
 * ④卡头字号与块底色两侧一致。padding 档改壳侧行内偏移、tint 档改壳侧块底色、font 档改壳侧卡头
 * 字号——三档均可弄坏本组断言（可红性守卫）。NDJSON 留证。
 */
async function attentionGeometryProbe(
  protoPage: Page,
  shellPage: Page,
  segment: string,
): Promise<void> {
  const shell = await attentionShellGeomStateOf(shellPage)
  const proto = await attentionProtoGeomStateOf(protoPage)
  expect(
    Math.abs(shell.blockW - 530),
    `段 ${segment} 壳侧需关注块宽应为 530px（0.5px 描边取整 ±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(
    shell.blockH,
    `段 ${segment} 壳侧需关注块高应为 388px（定高行轨道）`,
  ).toBe(388)
  expect(
    Math.abs(proto.blockW - shell.blockW),
    `段 ${segment} 原型块宽应与壳一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(
    Math.abs(proto.blockH - shell.blockH),
    `段 ${segment} 原型块高应与壳一致（±1px，块体不被行数撑高）`,
  ).toBeLessThanOrEqual(1)
  expect(
    shell.listScrolls,
    `段 ${segment} 壳侧需关注列表应区内滚（scrollHeight > clientHeight）`,
  ).toBe(true)
  expect(proto.headerFontSize, `段 ${segment} 卡头字号应与壳一致`).toBe(
    shell.headerFontSize,
  )
  expect(proto.blockBg, `段 ${segment} 块底色应与壳一致`).toBe(shell.blockBg)
  expect(
    proto.rowCount,
    `段 ${segment} 原型页三类口径行应在场（对照前提）`,
  ).toBeGreaterThan(0)
  expect(shell.rowCount, `段 ${segment} 壳侧需关注行应在场`).toBeGreaterThan(0)
  expect(
    Math.abs(proto.rowHeight - shell.rowHeight),
    `段 ${segment} 行高应与原型一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(proto.rowFontSize, `段 ${segment} 行字号应与原型一致`).toBe(
    shell.rowFontSize,
  )
  expect(
    Math.abs(proto.dotLeft - shell.dotLeft),
    `段 ${segment} 状态点左偏移应与原型一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(
    Math.abs(proto.dotTop - shell.dotTop),
    `段 ${segment} 状态点上偏移应与原型一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(
    Math.abs(proto.dotSize - shell.dotSize),
    `段 ${segment} 状态点满径应与原型一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(
    Math.abs(proto.titleLeft - shell.titleLeft),
    `段 ${segment} 标签左偏移应与原型一致（±1px）`,
  ).toBeLessThanOrEqual(1)
  expect(proto.trailFontSize, `段 ${segment} 次行字号应与原型一致`).toBe(
    shell.trailFontSize,
  )
  fs.appendFileSync(
    attentionGeometryEvidenceFile(),
    `${JSON.stringify({ ts: new Date().toISOString(), segment, shell, proto, structural: true })}\n`,
  )
}

/**
 * 段 5 登记差屏蔽探针（fix-14，概览复合段）：两侧需关注块均在场（屏蔽前提）即过；NDJSON 留证。
 * 屏蔽本体由 toHaveScreenshot / 基线录制的 mask 选项承担（两侧同屏蔽 → 同色块，比对零贡献）。
 */
async function attentionMaskProbe(
  protoPage: Page,
  shellPage: Page,
  segment: string,
): Promise<void> {
  const protoCount = await protoPage.locator('#ga-att').count()
  const shellCount = await shellPage
    .locator('[data-dswf-block-kind="attention"]')
    .count()
  expect(protoCount, `段 ${segment} 原型页需关注块应在场（屏蔽前提）`).toBe(1)
  expect(shellCount, `段 ${segment} 壳侧需关注块应在场（屏蔽前提）`).toBe(1)
  fs.appendFileSync(
    attentionMaskEvidenceFile(),
    `${JSON.stringify({ ts: new Date().toISOString(), segment, protoCount, shellCount, masked: true })}\n`,
  )
}

/** 原型页（进程外独立 context；file 内容经路由注入，不触网）。 */
async function openPrototypePage(
  browser: import('@playwright/test').Browser,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  })
  await context.route('**/prototype/index.html', (route) => {
    void route.fulfill({
      body: PROTO_HTML,
      contentType: 'text/html; charset=utf-8',
    })
  })
  const page = await context.newPage()
  await page.goto(`http://127.0.0.1:4199${PROTO_HREF}`)
  await page.waitForSelector('#page-overview')
  await page.waitForSelector('.spec-row')
  return page
}

/** 壳页（dataset=prototype 场景）。 */
async function openShellPage(page: Page): Promise<Page> {
  const visualDelta = process.env.PROTO_VISUAL_DELTA
  await page.goto(
    visualDelta === undefined
      ? '/?dataset=prototype'
      : `/?dataset=prototype&visual-delta=${visualDelta}`,
  )
  await page.waitForSelector('[data-dswf-workbench-main]')
  await page.waitForSelector('[data-dswf-spec-row]')
  await page.waitForSelector('[data-dswf-rm-row]')
  return page
}

/** 原型进 Spec 详情：点 Spec 列表首行（SPEC_ORD 活跃优先——business-page 恒为首个 in_progress）。 */
async function openPrototypeDetail(page: Page): Promise<void> {
  await page.locator('.spec-row .spec-h').first().click()
  await page.waitForSelector('#page-detail:not([hidden])')
}

async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready
  })
}

/**
 * 同视口求解：原型宿主框架自带会话侧栏/会话区固定 chrome，视口 → 页段容器尺寸线性相关。
 * 两次探测求 chrome 常数，再令原型视口 = 壳段容器宽高 + chrome，使两侧被比段容器同宽同高
 * （element 截图尺寸一致——逐像素比对的前提；结构替代段的几何对照同用此前提）。
 */
async function fitPrototypeViewport(
  protoPage: Page,
  protoSel: string,
  shellPage: Page,
  shellSel: string,
): Promise<void> {
  const shellBox = await shellPage.locator(shellSel).evaluate((el) => ({
    w: el.clientWidth,
    h: el.clientHeight,
  }))
  const probe = async (width: number, height: number) => {
    await protoPage.setViewportSize({ width, height })
    return protoPage.locator(protoSel).evaluate((el) => ({
      w: el.clientWidth,
      h: el.clientHeight,
    }))
  }
  const p1 = await probe(1440, 1000)
  const p2 = await probe(1200, 800)
  const kw = (1440 - p1.w + 1200 - p2.w) / 2
  const kh = (1000 - p1.h + 800 - p2.h) / 2
  let vw = Math.round(shellBox.w + kw)
  let vh = Math.round(shellBox.h + kh)
  let cur = await probe(vw, vh)
  if (Math.abs(cur.w - shellBox.w) > 1) {
    vw += shellBox.w - cur.w
  }
  if (Math.abs(cur.h - shellBox.h) > 1) {
    vh += shellBox.h - cur.h
  }
  await protoPage.setViewportSize({ width: vw, height: vh })
  await fontsReady(protoPage)
}

/** 截图前确定性：滚动归零位。 */
async function resetScroll(page: Page, sel: string): Promise<void> {
  await page.locator(sel).evaluate((el) => {
    el.scrollTop = 0
    el.scrollLeft = 0
  })
}

/** 首跑基线录制：基线缺失时从原型页段截得并写入快照路径（基线 = 原型同一数据集录得，屏蔽段同口径）。 */
async function capturePrototypeBaseline(
  testInfo: import('@playwright/test').TestInfo,
  name: string,
  protoPage: Page,
  protoSel: string,
  mask?: readonly import('@playwright/test').Locator[],
): Promise<void> {
  const snapshotPath = testInfo.snapshotPath(name)
  if (fs.existsSync(snapshotPath)) return
  fs.mkdirSync(path.dirname(snapshotPath), { recursive: true })
  const png = await protoPage
    .locator(protoSel)
    .screenshot({ scale: 'css', mask: mask?.filter((m) => m !== undefined) })
  fs.writeFileSync(snapshotPath, png)
}

interface SegmentDef {
  /** 快照名（__screenshots__/prototype/ 下） */
  readonly snapshot: string
  /** 原型容器选择器 */
  readonly protoSel: string
  /** 壳容器选择器 */
  readonly shellSel: string
  /** 容差（maxDiffPixelRatio） */
  readonly tolerance: number
  /** 同视口收敛用的容器（缺省 = 被比段自身；概览段按主容器收敛——块宽收敛会把原型主区压进 <900 堆叠分支） */
  readonly fit?: { readonly shell: string; readonly proto: string }
  /** 带因跳过探针（返回原因串 = 该段壳侧无法进入；null = 正常比对） */
  readonly skipIf?: (page: Page) => Promise<string | null>
  /** 进入页段状态：壳侧 */
  readonly shellPrepare?: (page: Page) => Promise<void>
  /** 进入页段状态：原型侧 */
  readonly protoPrepare?: (page: Page) => Promise<void>
  /** AC 达成符隐藏（契约 §2.4「不呈现的内容」）：仅段 8 适用 */
  readonly hideAcMarks?: boolean
  /** 需关注三类口径对齐（契约 §2.4「需关注块行构成（段 5）」）：段 5 与概览复合段（段 1/2）适用——
   *  复合段内的需关注块同样按三类口径过滤原型数据集（fix-14：已登记的规格驱动差不在复合段复记） */
  readonly alignAttentionRows?: boolean
  /** 段 5 登记差不计入（fix-14）：概览复合段（段 1/2）把需关注块区域从逐像素比对中屏蔽——
   *  壳三域子区块 vs 原型平铺（用户裁决 2026-12-17 登记的规格驱动差）是位置性差异，行过滤注入
   *  无法消去；按段 5「不计入差异」同一口径，两侧（壳块 + 原型块）同屏蔽，基线同口径录得 */
  readonly maskAttentionBlock?: boolean
  /** 结构替代段（契约 §2.4「退到结构/几何断言的页段」，fix-13）：跳过逐像素比对，以几何/行形态断言组为验收口径——仅段 5 适用 */
  readonly structuralOnly?: boolean
}

const OVERVIEW_VIEWPORT: { width: number; height: number } = {
  width: 1440,
  height: 1000,
}

/** 壳侧进入概览态（1440 并排 + Roadmap forge-workbench 展开态——原型默认展开项）。 */
async function shellOverviewReady(page: Page): Promise<Page> {
  const shell = await openShellPage(page)
  await shell.setViewportSize(OVERVIEW_VIEWPORT)
  const toggle = shell.locator('[data-dswf-rm-toggle="forge-workbench"]')
  if ((await toggle.count()) > 0) {
    await toggle.click()
    await shell.waitForSelector('[data-dswf-rm-expanded="forge-workbench"]')
  }
  return shell
}

const SEGMENTS: readonly SegmentDef[] = [
  {
    snapshot: ['prototype', 'seg-01-overview.png'].join('/'),
    protoSel: '#page-overview',
    shellSel: '[data-dswf-workbench-main]',
    tolerance: 0.01,
    alignAttentionRows: true,
    maskAttentionBlock: true,
    shellPrepare: async (page) => {
      await shellOverviewReady(page)
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await page.locator('[data-rmtoggle]').last().click()
      await page.waitForSelector('.rm-item.open')
    },
  },
  {
    snapshot: ['prototype', 'seg-02-overview-stacked.png'].join('/'),
    protoSel: '#page-overview',
    shellSel: '[data-dswf-workbench-main]',
    tolerance: 0.01,
    alignAttentionRows: true,
    maskAttentionBlock: true,
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator(
          '[data-dswf-fixture-bar] [data-dswf-ctl="width"][data-dswf-ctl-value="788"]',
        )
        .click()
      await shell.setViewportSize({ width: 788, height: 1200 })
      await shell.waitForSelector('[data-dswf-arrange="stacked"]')
      return undefined
    },
    protoPrepare: async (page) => {
      // 视口经 fitPrototypeViewport 收敛——壳 788 时原型主区 <900 自动堆叠
      await page.locator('[data-rmtoggle]').last().click()
      await page.waitForSelector('#page-overview.stacked')
    },
  },
  {
    snapshot: ['prototype', 'seg-03-roadmap.png'].join('/'),
    protoSel: '#ga-rm',
    shellSel: '[data-dswf-roadmap]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-overview',
    },
    shellPrepare: async (page) => {
      await shellOverviewReady(page)
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await page.locator('[data-rmtoggle]').last().click()
      await page.waitForSelector('.rm-item.open')
    },
  },
  {
    snapshot: ['prototype', 'seg-04-specs.png'].join('/'),
    protoSel: '#ga-specs',
    shellSel: '[data-dswf-spec]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-overview',
    },
    shellPrepare: async (page) => {
      await shellOverviewReady(page)
    },
    protoPrepare: (page) => page.setViewportSize(OVERVIEW_VIEWPORT),
  },
  {
    // 结构替代段（契约 §2.4，fix-13）：不做逐像素判定，几何/行形态断言组为验收口径
    snapshot: ['prototype', 'seg-05-attention.png'].join('/'),
    protoSel: '#ga-att',
    shellSel: '[data-dswf-block-kind="attention"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-overview',
    },
    alignAttentionRows: true,
    structuralOnly: true,
    shellPrepare: async (page) => {
      await shellOverviewReady(page)
    },
    protoPrepare: (page) => page.setViewportSize(OVERVIEW_VIEWPORT),
  },
  {
    snapshot: ['prototype', 'seg-06-bugs.png'].join('/'),
    protoSel: '#ga-bugs',
    shellSel: '[data-dswf-block-kind="bugs"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-overview',
    },
    shellPrepare: async (page) => {
      await shellOverviewReady(page)
    },
    protoPrepare: (page) => page.setViewportSize(OVERVIEW_VIEWPORT),
  },
  {
    snapshot: ['prototype', 'seg-07-detail-info.png'].join('/'),
    protoSel: '#card-bi',
    shellSel: '[data-dswf-block-kind="spec-basic"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-detail',
    },
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator('[data-dswf-spec-row="forge-workbench-business-page"]')
        .click()
      await shell.waitForSelector('[data-dswf-page-view="spec-detail"]')
      await shell.waitForSelector('[data-dswf-block-kind="spec-basic"]')
      return undefined
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await openPrototypeDetail(page)
      await page.waitForSelector('#page-detail:not([hidden])')
    },
  },
  {
    snapshot: ['prototype', 'seg-08-ac-wires.png'].join('/'),
    protoSel: '#mapWrap',
    shellSel: '[data-dswf-goal-pane="wires"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-detail',
    },
    hideAcMarks: true,
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator('[data-dswf-spec-row="forge-workbench-business-page"]')
        .click()
      await shell.waitForSelector('[data-dswf-goal-pane="wires"]')
      // 导航点击的落点坐标在详情渲染后可能落在 AC 行下（浏览器对静止光标下的新内容派发
      // mouseover）——截图前的悬停残影不是加载态（bug 84dba8db「默认 pin」实为残影，
      // 状态机初始为空、移出即还原，探针 .forge/tmp/m2-evidence/fix-11/probe-hover.mjs 留证）；
      // 移到中性位后截图，加载态无 .is-active / .is-peer，与原型一致。
      await page.mouse.move(0, 0)
      return undefined
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await openPrototypeDetail(page)
      await page.waitForSelector('#page-detail:not([hidden])')
      // 原型侧同样中和导航点击落点的悬停残影：落点在详情渲染后落在任务卡上时
      // .task-card:hover 描边呈 accent 环（基线录制残影，seg-08 基线随本修复重录）。
      await page.mouse.move(0, 0)
    },
  },
  {
    snapshot: ['prototype', 'seg-09-dag.png'].join('/'),
    protoSel: '#detailDagPane',
    shellSel: '[data-dswf-goal-pane="dag"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-detail',
    },
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator('[data-dswf-spec-row="forge-workbench-business-page"]')
        .click()
      await shell
        .locator("[data-dswf-goal-task-card] [role='tab']")
        .filter({ hasText: 'DAG' })
        .click()
      await shell.waitForSelector('[data-dswf-goal-pane="dag"]:not([hidden])')
      return undefined
    },
    skipIf: async (page) => {
      const tabs = page.locator("[data-dswf-goal-task-card] [role='tab']")
      return (await tabs.count()) === 0
        ? '壳详情页未接三视图切换卡头（GoalTaskCard 仅任务弹窗接入）——实现偏，台账 673ce378'
        : null
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await openPrototypeDetail(page)
      await page.waitForSelector('#page-detail:not([hidden])')
      await page.locator('[data-tview="dag"]').first().click()
      await page.waitForSelector('#detailDagPane:not([hidden])')
    },
  },
  {
    snapshot: ['prototype', 'seg-09-swim.png'].join('/'),
    protoSel: '#detailSwimPane',
    shellSel: '[data-dswf-goal-pane="swimlane"]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-detail',
    },
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator('[data-dswf-spec-row="forge-workbench-business-page"]')
        .click()
      await shell
        .locator("[data-dswf-goal-task-card] [role='tab']")
        .filter({ hasText: '泳道' })
        .click()
      await shell.waitForSelector(
        '[data-dswf-goal-pane="swimlane"]:not([hidden])',
      )
      return undefined
    },
    skipIf: async (page) => {
      const tabs = page.locator("[data-dswf-goal-task-card] [role='tab']")
      return (await tabs.count()) === 0
        ? '壳详情页未接三视图切换卡头（GoalTaskCard 仅任务弹窗接入）——实现偏，台账 673ce378'
        : null
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await openPrototypeDetail(page)
      await page.waitForSelector('#page-detail:not([hidden])')
      await page.locator('[data-tview="swim"]').first().click()
      await page.waitForSelector('#detailSwimPane:not([hidden])')
    },
  },
  {
    snapshot: ['prototype', 'seg-10-retro.png'].join('/'),
    protoSel: '#card-retro',
    shellSel: '[data-dswf-retro]',
    tolerance: 0.005,
    fit: {
      shell: '[data-dswf-workbench-main]',
      proto: '#page-detail',
    },
    shellPrepare: async (page) => {
      const shell = await shellOverviewReady(page)
      await shell
        .locator('[data-dswf-spec-row="forge-workbench-business-page"]')
        .click()
      await shell.waitForSelector('[data-dswf-retro]')
      return undefined
    },
    protoPrepare: async (page) => {
      await page.setViewportSize(OVERVIEW_VIEWPORT)
      await openPrototypeDetail(page)
      await page.waitForSelector('#card-retro')
    },
  },
]

test.describe('原型对照：独立壳同数据集逐页段逐像素比对', () => {
  test.use({
    viewport: OVERVIEW_VIEWPORT,
    deviceScaleFactor: 1,
  })

  for (const segment of SEGMENTS) {
    test(`${path.basename(segment.snapshot)}`, async ({
      browser,
      page,
    }, testInfo) => {
      const protoPage = await openPrototypePage(browser)
      const shellPage = await openShellPage(page)
      if (segment.shellPrepare !== undefined) {
        await segment.shellPrepare(shellPage)
      }
      if (segment.skipIf !== undefined) {
        const skip = await segment.skipIf(shellPage)
        if (skip !== null) test.skip(true, skip)
      }
      if (segment.protoPrepare !== undefined) {
        await segment.protoPrepare(protoPage)
      }
      // 字族前提（契约 §2.4）：原型页套用壳侧字族后，先探针证明一致再收敛视口——
      // 字族影响文本排版，注入必须先于 fit 与截图。
      await injectPrototypeFontOverride(protoPage, shellPage)
      await fontParityProbe(protoPage, shellPage, segment.snapshot)
      // AC 达成符前提（契约 §2.4「不呈现的内容」）：隐藏达成符列/卡头计数/锚点三态色并探针证明生效，
      // 达成符列影响 AC 文本列几何（22px 位移），注入必须先于 fit 与截图。
      if (segment.hideAcMarks === true) {
        await hidePrototypeAcMarks(protoPage)
        await acMarkHideProbe(protoPage, segment.snapshot)
      }
      // 三类口径前提（契约 §2.4「需关注块行构成（段 5）」）：AC 派生行过滤并重渲染，
      // 行数与分页影响排版，注入必须先于 fit 与截图。
      if (segment.alignAttentionRows === true) {
        const removed = await alignPrototypeAttentionRows(protoPage)
        expect(
          removed,
          `段 ${segment.snapshot} 原型页应移除 AC 派生行（注入前提在场）`,
        ).toBeGreaterThan(0)
        await attentionAlignProbe(protoPage, segment.snapshot)
      }
      // 段 5 登记差屏蔽前提（fix-14）：复合段两侧需关注块均在场并留证，屏蔽随截图选项生效
      if (segment.maskAttentionBlock === true) {
        await attentionMaskProbe(protoPage, shellPage, segment.snapshot)
      }
      // 同视口收敛（段级子图：壳段尺寸为准）＋ 确定性前提（字体就绪、滚动归零）
      const fit = segment.fit ?? {
        shell: segment.shellSel,
        proto: segment.protoSel,
      }
      await fitPrototypeViewport(protoPage, fit.proto, shellPage, fit.shell)
      await fontsReady(shellPage)
      await resetScroll(protoPage, segment.protoSel)
      await resetScroll(shellPage, segment.shellSel)
      // 结构替代段（契约 §2.4，fix-13）：带因跳过逐像素比对，几何/行形态断言组为验收口径
      if (segment.structuralOnly === true) {
        testInfo.annotations.push({
          type: 'notice',
          description:
            '结构替代段（契约 §2.4「退到结构/几何断言的页段」，fix-13 登记）：跳过 maxDiffPixelRatio 逐像素比对——壳侧三域子区块 vs 原型平铺、条目数与 AC 派生行有无不计入差异（用户裁决 2026-12-17），逐像素比对对该段不成立；改以几何/行形态断言组（块尺寸 530×388、列表区内滚、三类行行高/字号/状态点与标签位置）为验收口径，探针数据取自原型页同视口',
        })
        await attentionGeometryProbe(protoPage, shellPage, segment.snapshot)
        return
      }
      // 段 5 登记差不计入（fix-14）：概览复合段屏蔽两侧需关注块区域（基线与比对同口径）
      const screenshotMask =
        segment.maskAttentionBlock === true
          ? [
              shellPage.locator('[data-dswf-block-kind="attention"]'),
              protoPage.locator('#ga-att'),
            ]
          : undefined
      await capturePrototypeBaseline(
        testInfo,
        segment.snapshot,
        protoPage,
        segment.protoSel,
        screenshotMask,
      )
      await expect(shellPage.locator(segment.shellSel)).toHaveScreenshot(
        segment.snapshot,
        {
          maxDiffPixelRatio: segment.tolerance,
          threshold: 0.2,
          scale: 'css',
          animations: 'disabled',
          caret: 'hide',
          mask: screenshotMask,
        },
      )
    })
  }
})
