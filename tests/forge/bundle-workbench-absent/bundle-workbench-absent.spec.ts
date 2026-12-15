// e2e 旅程 spec：工作台服务缺席零行为差异（bundle-workbench-absent——
// forge-workbench-business-page ui 收口任务 8）。
//
// 被测物 = plugin-manager 正式安装的 bundle 变体发布树（forge 六包），宿主 = dsh web
//（`dsh --profile web`——官方 web 宿主无 dsh-desktop-workbenches 服务，是「工作台服务
// 缺席」的真实形态；desktop 专属服务在 web 背板物理缺席，非模拟）。
//
// 任务 2 落地内容级校验（版本号区分不了「含任务 2 改动」与「不含」——版本双校验照做
// 之上叠加）：安装副本 forge client face 产物须含任务 2 骨架代码标识（desktopWorkbenches
// 字面量 + forge-workbench.service-absent 诊断事件 + ui/workbench/skeleton 模块路径）。
// 注：esbuild 打包把非 ASCII 字面转 \uXXXX 转义——中文消息字面不作标识（ASCII 标识集）。
//
// 断言要求：forge 客户端模块装载不挂起（零 `pending (waiting for service …)` 形态行 +
// 零装载报错——装载报错面含官方 client-modules 「did not activate … failed」宿主
// 警告与 console error/pageerror）且五个成员的客户端视图逐件照常装配。
// 装配判定面（真机实锚校准，探针 probe-wba 2026-12-16 定谳）：web 宿主冷装着陆页
// 成员视图渲染需会话上下文（chips/hero 锚冷态不在场）——装配证据 =
// ①各成员 client bundle 实际取件（plugins/?? 组合 URL 行为锚）+ ②各成员 apply 期
// 注册诊断（真机 runtime 事实）+ ③已渲染 DOM 锚（expert-squad 面板样式锚
// data-dswf-expert-squad + data-dswf* 全量快照非空）。纯 DOM 逐成员锚需会话流程，
// 冷态不可达——局限如实记录于结算报告。
//
// 真机纪律（AGENTS §1.8 / bundle 四套件同口径）：隔离 home（FORGE_COMBO_DSH_HOME）、
// 版本双校验前置（cheapGenerationGate 失败即停）、自拉实例按 PID 定点回收、
// FORGE_COMBO_E2E=1 缺省整组 skip（SMOKE-LEDGER 留痕——须回报实际执行数）。
// Workers=1 串行（e2e/playwright.bundle-serial.config.ts）+ 套件互斥锁跨文件串行化。
// 顺带记录（不作通过条件）：打包版加载器对缺失依赖名的跳过行为与上游
// packages/client/modules/src/client/system.ts arriveGraphRow 源码级结论的一致性
// ——test-host 的 dsh web 是上游加载器，与 Desktop 打包版不是同一份代码。
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import {
  BARE_BUNDLES,
  acquireSuiteLock,
  cheapGenerationGate,
  clientFaceFile,
  comboEnv,
  comboGateOn,
  launchWebHost,
  nodeModulesOf,
  pluginAdd,
  pluginRemove,
  preflightCommitCharge,
  purgeBaseline,
  releaseSuiteLock,
  requireBundleSource,
  stopHostShared,
  SUITE_HOOK_TIMEOUT_MS,
  type WebHost,
} from '../bundle/support.js'
import { forgeBundleAbsenceClues } from '../../../e2e/support/bundle-absence.js'

test.skip(
  !comboGateOn(),
  'FORGE_COMBO_E2E=1 真机收口轮专用套件（e2e/SMOKE-LEDGER.md 留痕）——常规跑批跳过',
)

const PROFILE = 'web'
const env = comboEnv()
let host: WebHost | undefined

// ── 任务 2 骨架代码内容级标识（register.ts / 入口路径落地字面——ASCII 标识集，
// esbuild \uXXXX 转义不影响） ────────────────────────────────────────────────────
const SKELETON_MARKERS = [
  'desktopWorkbenches',
  'forge-workbench.service-absent',
  'ui/workbench/skeleton',
] as const

// ── 渲染控制台面采集（pageerror + console 全类型——装载报错零容忍面） ─────────────
interface ConsoleFace {
  readonly type: string
  readonly text: string
}
function attachCollectors(page: WebHost['page']): {
  fetched: string[]
  consoleFace: ConsoleFace[]
} {
  const fetched: string[] = []
  page.on('response', (res) => {
    if (/dsh-forge|plugins\?\?/i.test(res.url())) fetched.push(res.url())
  })
  const consoleFace: ConsoleFace[] = []
  page.on('console', (msg) => {
    consoleFace.push({ type: msg.type(), text: msg.text() })
  })
  page.on('pageerror', (err) => {
    consoleFace.push({ type: 'pageerror', text: err.message })
  })
  return { fetched, consoleFace }
}

/** 装载挂起形态行（官方 client-modules 对缺席依赖名的挂起诊断——零容忍） */
const PENDING_LINE_RE = /@dsh-forge\/[\w.-]+\): pending \(waiting for service/i

/** 装载失败行（官方宿主 did not activate 激活失败警告——forge shell 激活失败实锚形态） */
const ACTIVATE_FAILED_RE =
  /did not activate[\s\S]*@dsh-forge\/[\w.-]+[\s\S]*failed[:\s]/i

/** 装载报错判定（pageerror / console error / 宿主激活失败警告——零容忍） */
function isLoadError(row: ConsoleFace): boolean {
  return (
    row.type === 'pageerror' ||
    (row.type === 'error' &&
      /@dsh-forge|Cannot find module|ERR_MODULE|failed to import/i.test(
        row.text,
      )) ||
    (row.type === 'warning' && ACTIVATE_FAILED_RE.test(row.text))
  )
}

/** 重载复放装载序列并等待上线锚（launchWebHost 内首载的采集面已错过——
 * 自带采集面 + reload 复放，cold-load 行为等价取证） */
async function reloadAndReady(page: WebHost['page']): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('[data-slot]').first()).toBeVisible({
    timeout: 60_000,
  })
}

/** 五成员 client bundle 取件锚（plugins/?? 组合 URL 全集——fix-34 组合路由实锚） */
async function expectClientUrlsFetched(
  page: WebHost['page'],
  fetched: string[],
): Promise<void> {
  await expect
    .poll(() => fetched.join('\n'), { timeout: 45_000 })
    .toContain('plugins/??')
  const all = fetched.join('\n')
  for (const bare of BARE_BUNDLES) {
    expect(all, `client 注入通道实际取件 ${bare}`).toContain(bare)
  }
}

/** 五成员 apply 期装配诊断锚（真机 runtime 事实——探针 probe-wba 实锚行集；
 * expert-squad 以已渲染 DOM 锚承载） */
const MEMBER_REGISTRATION_CLUES: Readonly<Record<string, RegExp>> = {
  project: /hero picker face registered=\[conversation\.hero\.workspace\]/,
  spec: /forgeSpecs remote contribution mounted/,
  'task-loop': /schedule chip registered into conversation\.input\.left/,
  knowledge:
    /knowledge faces registered=\[dswf-knowledge, panellist:dswf-knowledge, dswf-recall\]/,
  'expert-squad': /data-dswf-expert-squad/,
}

test.beforeAll(async () => {
  test.setTimeout(SUITE_HOOK_TIMEOUT_MS)
  preflightCommitCharge()
  await acquireSuiteLock(env, 'bundle-workbench-absent')
  // 正装（bundle 四套件共享隔离 home 的正装自建口径——本套件幂等重建）
  await purgeBaseline(env, PROFILE)
  const add = await pluginAdd(env, requireBundleSource(env), PROFILE)
  expect(
    add.code,
    `bundle 正装（exit=${String(add.code)}）stderr=${add.stderr.slice(-400)}`,
  ).toBe(0)
  // AGENTS §1.8 取证顺序纪律：廉价校验（manifest 版本双校验 + 五件代际戳）先于大取证
  const nm = nodeModulesOf(env, PROFILE)
  cheapGenerationGate(nm)
  // 内容级校验（任务 2 落地骨架代码标识——同版本号旧内容包防装）
  const clientFace = clientFaceFile(nm, '@dsh-forge/forge')
  const clientText = readFileSync(clientFace, 'utf8')
  for (const marker of SKELETON_MARKERS) {
    expect(
      clientText.includes(marker),
      `forge client face 含任务 2 骨架标识「${marker}」${clientFace}`,
    ).toBe(true)
  }
})

test.afterAll(async () => {
  await stopHostShared(env)
  await pluginRemove(env, '@dsh-forge/forge', PROFILE)
  releaseSuiteLock(env, 'bundle-workbench-absent')
})

test('CT-WBA-G1：forge 客户端模块装载不挂起（零 pending 挂起形态 + 零装载报错 + boot 零缺席线索）', async () => {
  host = await launchWebHost(env, 19_670)
  const page = host.page
  // 采集面先附着，reload 复放装载序列（cold-load 等价取证）
  const { fetched, consoleFace } = attachCollectors(page)
  await reloadAndReady(page)
  // 挂起面①：boot stdout 零 pending 挂起形态行、零真缺席线索（forgeBundleAbsenceClues）
  const stdout = host.stdout
  expect(stdout, 'boot stdout 零 @dsh-forge pending 挂起形态行').not.toMatch(
    PENDING_LINE_RE,
  )
  expect(
    forgeBundleAbsenceClues(stdout),
    'boot stdout 零真缺席线索（did not activate 非 pending 行 / 模块解析失败）',
  ).toEqual([])
  // 挂起面②：浏览器控制台零 pending 挂起、零装载报错（console 全类型 + pageerror——
  // 含官方宿主 did not activate 激活失败警告形态）
  await expect
    .poll(() => consoleFace.some((r) => PENDING_LINE_RE.test(r.text)), {
      timeout: 15_000,
      message: '浏览器控制台零 pending (waiting for service …) 挂起',
    })
    .toBe(false)
  await expect
    .poll(
      () =>
        consoleFace
          .filter((r) => isLoadError(r))
          .map((r) => ({
            type: r.type,
            text: r.text.slice(0, 600),
          })),
      {
        timeout: 15_000,
        message:
          '浏览器控制台零装载报错（console error/pageerror + 宿主激活失败警告）',
      },
    )
    .toEqual([])
  // 装载面③：五件 client bundle 实际取件（注入通道行为锚——组合 URL 含五件逐一）
  await expectClientUrlsFetched(page, fetched)
  // 进程面：宿主存活（零装载 throw）
  expect(host.child.exitCode, '宿主进程存活').toBeNull()
})

test('CT-WBA-G2：五成员客户端视图逐件照常装配（取件 + 装配诊断 + 已渲染 DOM 锚非空）', async () => {
  host ??= await launchWebHost(env, 19_670)
  const page = host.page
  // 采集面先附着，reload 复放装载序列（同 G1——cold-load 等价取证）
  const { fetched, consoleFace } = attachCollectors(page)
  await reloadAndReady(page)
  // ①五件 client bundle 实际取件
  await expectClientUrlsFetched(page, fetched)
  // ②各成员 apply 期装配诊断（runtime 注册事实——expert-squad 以 DOM 锚承载）
  const snapshot = await page.evaluate(() => {
    const names = new Set<string>()
    for (const el of Array.from(document.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.startsWith('data-dswf'))
          names.add(`${attr.name}=${attr.value}`)
      }
    }
    return Array.from(names).sort()
  })
  const joined = `${consoleFace.map((r) => r.text).join('\n')}\n${snapshot.join('\n')}`
  for (const [member, clue] of Object.entries(MEMBER_REGISTRATION_CLUES)) {
    expect(clue.test(joined), `成员客户端视图装配诊断锚在场 ${member}`).toBe(
      true,
    )
  }
  // ③已渲染 DOM 锚非空（非空跑证明——expert-squad 面板样式锚 + 全量 data-dswf 快照）
  expect(
    snapshot.length,
    `data-dswf 渲染锚快照非空（实际=${JSON.stringify(snapshot)}）`,
  ).toBeGreaterThan(0)
  await expect(
    page.locator('[data-dswf-expert-squad]').first(),
    'expert-squad 已渲染 DOM 锚（面板样式载体）在场',
  ).toHaveCount(1)
})
