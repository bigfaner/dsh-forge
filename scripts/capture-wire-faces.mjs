// @ts-check
// wire-captures 采集脚本：经测试宿主端点直调，逐面采集真实响应 JSON，
// 写盘前做键集投影（对象留键、数组跨元素键并集、标量记类型名）——capture 只承担
// 键集对账事实源职责，值零贡献；投影后不含真实登记册文本、uuid、会话标识与机器路径。
// 落 tests/workbench-harness/wire-captures/<face>.json + meta.json（版本/时间注记）。
// 每次运行另写一份采集回执（git 外）：.forge/tmp/m2-evidence/disc-39/capture-receipt.json——
// 逐面记 raw 字节数、raw sha256、投影 sha256、宿主版本、capturedAt，手写假 capture 与
// 真机采集凭回执区分（capture 投影 sha256 可被同参数投影复算对账）。回执不进 git，
// 提交说明引用其盘上路径。
// 前置：node scripts/test-host.mjs up（隔离宿主 + 真实登记册只读副本），宿主版本双校验
// 由 up 的代际双校验承担（packed == loaded）。run-once，直调 node 入口。
// 用法：node scripts/capture-wire-faces.mjs "http://127.0.0.1:PORT/?token=TOKEN"
import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = new URL(process.argv[2] ?? '')
const token = base.searchParams.get('token') ?? ''
if (token === '')
  throw new Error(
    '用法：node scripts/capture-wire-faces.mjs "<host-url-with-token>"',
  )

const OUT = join(process.cwd(), 'tests/workbench-harness/wire-captures')
const RECEIPT_DIR = join(process.cwd(), '.forge/tmp/m2-evidence/disc-39')
const RECEIPT = join(RECEIPT_DIR, 'capture-receipt.json')

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** 键集投影（数组跨元素键并集）：剥值留结构——对象留键、标量记类型名、null 记 'null'。
 * 数组不再留首元素形态，而是跨全元素做键并集投影（每个键只出现一次）：单元素投影使
 * 首元素携带的可选键呈「恒出」假象（Rule B 假阳性）、使集合内恒出但首元素不带的键
 * 进入监测盲区——并集投影同时消除两者。嵌套数组递归展开并入同一对象并集。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 对象键并集合并：新键直接并入；同名键两侧同为对象/数组时递归并集；
 * 标量类型名冲突（如 'string' vs 'null'）保留先见者——键集投影不锁标量种别。 */
function mergeProjectedObject(target, source) {
  for (const [key, sub] of Object.entries(source)) {
    if (!(key in target)) {
      target[key] = sub
      continue
    }
    if (isPlainObject(target[key]) && isPlainObject(sub))
      mergeProjectedObject(target[key], sub)
    else if (Array.isArray(target[key]) && Array.isArray(sub))
      target[key] = projectArrayElements([...target[key], ...sub])
  }
  return target
}

function flattenProjectedArrays(elements) {
  const out = []
  for (const element of elements) {
    if (Array.isArray(element)) out.push(...flattenProjectedArrays(element))
    else out.push(element)
  }
  return out
}

/** 投影后数组元素的键并集：对象元素并成一个对象（每键一次）；纯标量数组收敛为
 * 单标量（全部同型取该型名，混型取 'string'——不锁标量种别）；空数组记 []。 */
function projectArrayElements(projectedElements) {
  const elements = flattenProjectedArrays(projectedElements)
  const merged = {}
  for (const element of elements) {
    if (isPlainObject(element)) mergeProjectedObject(merged, element)
  }
  if (Object.keys(merged).length > 0) return [merged]
  const scalars = elements.filter((element) => !isPlainObject(element))
  if (scalars.length > 0)
    return [scalars.every((s) => s === scalars[0]) ? scalars[0] : 'string']
  return []
}

function projectValue(value) {
  if (Array.isArray(value)) return projectArrayElements(value.map(projectValue))
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, sub] of Object.entries(value)) out[key] = projectValue(sub)
    return out
  }
  return value === null ? 'null' : typeof value
}

const TYPE_NAME_SCALARS = new Set(['null', 'string', 'number', 'boolean'])

function collectScalars(value, sink) {
  if (Array.isArray(value)) {
    for (const element of value) collectScalars(element, sink)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const sub of Object.values(value)) collectScalars(sub, sink)
    return
  }
  sink.push(value)
}

// 投影后机器敏感值（uuid/路径/登记册文本）全部剥为类型名——机械自证：任何残留
// uuid 形态、盘符路径形态或非类型名标量即 fail-loud（meta 的 capturedAt/版本除外）。
function assertProjectedShape(value, face) {
  const text = JSON.stringify(value)
  if (
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu.test(text)
  )
    throw new Error(`${face} 投影后残留 uuid 形态——投影面缺口`)
  if (text.includes('\\\\') || /[A-Za-z]:\\/.test(text))
    throw new Error(`${face} 投影后残留机器路径形态——投影面缺口`)
  const scalars = []
  collectScalars(value, scalars)
  for (const scalar of scalars) {
    if (typeof scalar === 'string' && !TYPE_NAME_SCALARS.has(scalar))
      throw new Error(`${face} 投影后残留非类型名标量：${scalar.slice(0, 40)}`)
  }
}

function req(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = request(
      { host: base.hostname, port: base.port, method, path, headers },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8'),
          }),
        )
      },
    )
    r.on('error', reject)
    if (body !== undefined) r.write(body)
    r.end()
  })
}

// token 鉴权经 303 跳转下发会话 cookie（200/3xx 均视为探活通过，≥400 fail-loud）
const auth = await req('GET', `/?token=${encodeURIComponent(token)}`)
if (auth.status >= 400) throw new Error(`宿主探活失败：${String(auth.status)}`)
const cookie = (auth.headers['set-cookie'] ?? [])
  .map((x) => x.split(';')[0])
  .join('; ')

let rpcId = 0
/**
 * 端点直调：POST /api/<ns>/<method>，返回解包后的 value；ok:false / 结构不符 fail-loud。
 * typert 网关入参描述符按端点命名（部分为 q，部分为 query 等专名）——先按 q 发，
 * 网关报 missing "<名>" 时按报告的描述符名重发一次。
 */
async function callOnce(ns, method, argsObj) {
  const id = `cap-${++rpcId}`
  const res = await req('POST', `/api/${ns}/${method}`, {
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: id,
      method: `${ns}/${method}`,
      payload: { args: argsObj },
    }),
  })
  if (res.status !== 200) {
    throw new Error(
      `${ns}/${method} HTTP ${String(res.status)}: ${res.text.slice(0, 400)}`,
    )
  }
  const j = JSON.parse(res.text)
  const result = j.result
  if (result === undefined || result === null) {
    throw new Error(`${ns}/${method} 无 result：${res.text.slice(0, 400)}`)
  }
  return { result, res }
}

async function call(ns, method, args) {
  const first = await callOnce(
    ns,
    method,
    args === undefined ? {} : { q: args },
  )
  if (first.result.ok !== false) {
    return first.result.value !== undefined ? first.result.value : first.result
  }
  const msg = JSON.stringify(first.result.error ?? {})
  // JSON.stringify 后引号带反斜杠转义——容忍 \" 形态
  const missing = /missing\s+\\?"([^"\\]+)\\?"/u.exec(msg)
  if (missing === null) {
    throw new Error(`${ns}/${method} ok:false：${msg.slice(0, 400)}`)
  }
  const renamed = { [missing[1]]: args ?? {} }
  const second = await callOnce(ns, method, renamed)
  if (second.result.ok === false) {
    throw new Error(
      `${ns}/${method} ok:false：${JSON.stringify(second.result.error ?? {}).slice(0, 400)}`,
    )
  }
  return second.result.value !== undefined ? second.result.value : second.result
}

const projects = await call('forgeProjects', 'list')
const project = projects[0]
if (project === undefined) throw new Error('登记册副本无项目——采集前提不成立')
const pid = project.id

const specCards = await call('forgeSpecs', 'list', { projectId: pid })
const firstSpec = specCards[0]
if (firstSpec === undefined)
  throw new Error('登记册副本无 spec——采集前提不成立')

const roadmaps = await call('forgeSpecs', 'roadmaps', { projectId: pid })
const firstRoadmap = roadmaps[0]
if (firstRoadmap === undefined)
  throw new Error('登记册副本无 roadmap——采集前提不成立')
const roadmapDetail = await call('forgeSpecs', 'roadmapDetail', {
  projectId: pid,
  slug: firstRoadmap.slug,
})
const firstMilestone = (roadmapDetail.milestones ?? [])[0]
if (firstMilestone === undefined) {
  throw new Error('登记册副本 roadmap 无里程碑——milestoneDetail 采集前提不成立')
}

const taskCards = await call('forgeTasks', 'list', { projectId: pid })
const firstTask = taskCards[0]
if (firstTask === undefined)
  throw new Error('登记册副本无任务——tasks 采集前提不成立')

const bugRows = await call('forgeBugs', 'list', { projectId: pid })

const capturedAt = new Date().toISOString()
const faces = {
  'specs.list': () => call('forgeSpecs', 'list', { projectId: pid }),
  'specs.roadmaps': () => call('forgeSpecs', 'roadmaps', { projectId: pid }),
  'specs.roadmapDetail': () => roadmapDetail,
  'specs.milestoneDetail': () =>
    call('forgeSpecs', 'milestoneDetail', {
      projectId: pid,
      roadmapSlug: firstRoadmap.slug,
      milestoneId: firstMilestone.id,
    }),
  'specs.pendingDecisions': () =>
    call('forgeSpecs', 'pendingDecisions', { projectId: pid }),
  'specs.docTree': () =>
    call('forgeSpecs', 'docTree', { projectId: pid, specSlug: firstSpec.slug }),
  'specs.detail': () =>
    call('forgeSpecs', 'detail', { projectId: pid, slug: firstSpec.slug }),
  'tasks.list': () => call('forgeTasks', 'list', { projectId: pid }),
  'tasks.graph': () =>
    call('forgeTasks', 'graph', {
      projectId: pid,
      source: { kind: 'feature', slug: firstTask.slug },
    }),
  'tasks.reviewTimeline': () =>
    call('forgeTasks', 'reviewTimeline', {
      projectId: pid,
      slug: firstTask.slug,
    }),
  'tasks.checkpointRead': () =>
    call('forgeTasks', 'checkpointRead', {
      projectId: pid,
      slug: firstTask.slug,
    }),
  'tasks.detail': () =>
    call('forgeTasks', 'detail', { projectId: pid, taskId: firstTask.taskId }),
  'bugs.workbenchPage': () =>
    call('forgeBugs', 'workbenchPage', { projectId: pid }),
  'bugs.list': () => call('forgeBugs', 'list', { projectId: pid }),
  'projects.list': () => projects,
  'dirs.facts': () => call('forgeDirs', 'facts', { projectId: pid }),
  'worktree.resolve': () =>
    call('forgeWorktree', 'resolve', { paths: [process.cwd()] }),
}

// meta 保留版本与时间真值作注记，其余键（projectId/anchors）键集投影——
// 注明「键集投影」，不携带真实 projectId/slug/taskId。
const forgePkg = JSON.parse(
  readFileSync(join(process.cwd(), 'plugins/forge/package.json'), 'utf8'),
)

const receipt = {
  capturedAt,
  hostVersion: forgePkg.version,
  faces: {},
}

mkdirSync(OUT, { recursive: true })
for (const [face, run] of Object.entries(faces)) {
  const value = await run()
  const rawText = JSON.stringify(value)
  const projected = projectValue(value)
  assertProjectedShape(projected, face)
  const projectedText = `${JSON.stringify(projected, null, 2)}\n`
  writeFileSync(join(OUT, `${face}.json`), projectedText)
  receipt.faces[face] = {
    rawBytes: Buffer.byteLength(rawText, 'utf8'),
    rawSha256: sha256(rawText),
    projectedSha256: sha256(projectedText),
  }
  console.log(`captured ${face}`)
}

mkdirSync(RECEIPT_DIR, { recursive: true })
writeFileSync(RECEIPT, `${JSON.stringify(receipt, null, 2)}\n`)

writeFileSync(
  join(OUT, 'meta.json'),
  `${JSON.stringify(
    {
      capturedAt,
      dshForgeVersion: forgePkg.version,
      projectId: projectValue(pid),
      anchors: projectValue({
        firstSpecSlug: firstSpec.slug,
        firstRoadmapSlug: firstRoadmap.slug,
        firstMilestoneId: firstMilestone.id,
        firstTaskId: firstTask.taskId,
        bugRowCount: bugRows.length,
      }),
      notes:
        '键集投影采集（对象留键、数组跨元素键并集、标量记类型名）；仅 capturedAt 与 dshForgeVersion 保留真值作版本/时间注记。隔离测试宿主（scripts/test-host.mjs up，真实登记册只读副本）端点直调采集；采集键集对账用，不锁值。follow 流（streamRemote）为帧流协议面，不在此逐帧采集。',
    },
    null,
    2,
  )}\n`,
)
console.log(`done: ${Object.keys(faces).length} faces → ${OUT}`)
console.log(`receipt → ${RECEIPT}`)
