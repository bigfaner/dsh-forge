// @ts-check
// wire-captures 采集脚本（disc-31）：经测试宿主端点直调，逐面采集真实响应 JSON
// 落 tests/workbench-harness/wire-captures/<face>.json + meta.json（版本/时间注记）。
// 前置：node scripts/test-host.mjs up（隔离宿主 + 真实登记册只读副本），宿主版本双校验
// 由 up 的代际双校验承担（packed == loaded）。run-once，直调 node 入口。
// 用法：node scripts/capture-wire-faces.mjs "http://127.0.0.1:PORT/?token=TOKEN"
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

mkdirSync(OUT, { recursive: true })
for (const [face, run] of Object.entries(faces)) {
  const value = await run()
  writeFileSync(
    join(OUT, `${face}.json`),
    `${JSON.stringify(value, null, 2)}\n`,
  )
  console.log(`captured ${face}`)
}

const forgePkg = JSON.parse(
  readFileSync(join(process.cwd(), 'plugins/forge/package.json'), 'utf8'),
)
writeFileSync(
  join(OUT, 'meta.json'),
  `${JSON.stringify(
    {
      capturedAt,
      hostUrlOrigin: base.origin,
      dshForgeVersion: forgePkg.version,
      projectId: pid,
      anchors: {
        firstSpecSlug: firstSpec.slug,
        firstRoadmapSlug: firstRoadmap.slug,
        firstMilestoneId: firstMilestone.id,
        firstTaskId: firstTask.taskId,
        bugRowCount: bugRows.length,
      },
      notes:
        '隔离测试宿主（scripts/test-host.mjs up，真实登记册只读副本）端点直调采集；采集键集对账用，不锁值。follow 流（streamRemote）为帧流协议面，不在此逐帧采集。',
    },
    null,
    2,
  )}\n`,
)
console.log(`done: ${Object.keys(faces).length} faces → ${OUT}`)
