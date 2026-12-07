// forge/spec-transitioned 贯通（plugin-interaction-contract M1 批 2——test-strategy §1 AC14）：
// 真实 cordis Context 上装 spec 真实插件 + forge apply 装配面（同 ctx 三方贯通的 forge 侧——
// 配方 = 本目录 spec-transition-diag.test.ts 的 mini-plugin 捕获 + spec-tiers-query.test.ts
// 真实插件装配），发射方做真实动作（spec 真实状态流转 transition_spec），断言：
// ① forge 监听方收到 forge/spec-transitioned 载荷（projectKey/specSlug/from/to）；
// ② 诊断面收到 spec-transition info 日志（message 含 slug/from/to——emitDiag 同径零注入缝）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-diag'
import {
  FORGE_SPEC_TRANSITIONED,
  type SpecTransitionedPayload,
} from '@dsh-forge/lib-api/plugin-events'
import specPlugin from '../../../spec/host/index.js'
import { registerSpecTransitionDiag } from '../../host/index.js'

const tempRoots: string[] = []
afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    try {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // tmp 目录清理 best-effort（Windows 句柄延迟释放 EPERM 不炸测试）
    }
  }
})

const tick = () => new Promise((r) => setTimeout(r, 0))

interface DiagRecord {
  event: string
  level: string
  message: string
}

type ToolDef = {
  readonly name: string
  execute: (a: unknown, e: unknown) => Promise<unknown>
}

/** 真实 cordis Context：spec 真实插件 + forge apply 装配面装同一 root；
 *  根面订阅 forge/spec-transitioned 与 diag/log（诊断面零注入缝——emitDiag 消费 ctx.emit）。 */
async function mountSpecAndForge(): Promise<{
  root: Context
  rootPath: string
  byName: Map<string, ToolDef>
  transitions: SpecTransitionedPayload[]
  diags: DiagRecord[]
  dispose: () => Promise<void>
}> {
  const rootPath = mkdtempSync(join(tmpdir(), 'spec-tx-forge-'))
  tempRoots.push(rootPath)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], rootPath)
  git(['config', 'user.email', 't@t'], rootPath)
  git(['config', 'user.name', 't'], rootPath)
  git(['commit', '--allow-empty', '-m', 'init'], rootPath)
  const specHome = mkdtempSync(join(tmpdir(), 'spec-tx-forge-home-'))
  tempRoots.push(specHome)
  const specConfig = {
    home: join(specHome, 'home'),
    dbFile: join(specHome, 'spec.db'),
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  }
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const { Context: RealContext } = (await import(cordisUrl.href)) as {
    Context: new () => Record<string, any>
  }
  const rootCtx = new RealContext()
  const transitions: SpecTransitionedPayload[] = []
  const diags: DiagRecord[] = []
  const on = rootCtx.on as unknown as (
    event: string,
    listener: (...args: unknown[]) => unknown,
  ) => unknown
  on(FORGE_SPEC_TRANSITIONED, (payload: unknown) => {
    transitions.push(payload as SpecTransitionedPayload)
  })
  on(DIAG_EVENT, (payload: unknown) => {
    const p = payload as DiagEventPayload
    diags.push({ event: p.event, level: p.level, message: p.message })
  })
  const registered: ToolDef[] = []
  rootCtx.reflect.provide('tools', {
    register: (definition: ToolDef) => {
      registered.push(definition)
      return () => {}
    },
  })
  rootCtx.reflect.provide('systemPrompt', { section: () => [] })
  rootCtx.reflect.provide('workspaceRegistry', {})

  rootCtx.reflect.provide('sessionProjections', {
    register: async () => ({
      stateOf: () => ({ chainId: null, slugs: [], done: [], open: false }),
    }),
  })
  rootCtx.reflect.provide('agents', {})
  // forge 侧：INV-3 安装互斥（聚合 apply 与 solo 成员互斥双向 loud-fail）——本贯通挂
  // apply 内的 M1 监听缝本体 registerSpecTransitionDiag（导出面，on + emitDiag 零注入缝），
  // 与真实 spec 插件共 ctx；聚合 apply 的互斥编排归 bundle 装载域，不在本测试面。
  let forgeCtx: unknown
  await rootCtx.plugin({
    name: 'forge-capture',
    async apply(ctx: unknown) {
      forgeCtx = ctx
    },
  })
  registerSpecTransitionDiag(
    forgeCtx as Parameters<typeof registerSpecTransitionDiag>[0],
  )
  rootCtx.reflect.provide('forge.projects', {})
  await rootCtx.plugin(specPlugin as never, specConfig)
  await tick()
  return {
    root: rootCtx as unknown as Context,
    rootPath,
    byName: new Map(registered.map((t) => [t.name, t])),
    transitions,
    diags,
    dispose: async () => {
      await rootCtx.dispose?.()
    },
  }
}

function execOf(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

describe('forge/spec-transitioned 贯通（真实 cordis Context——spec 真实流转 → forge 诊断）', () => {
  it('transition_spec 真实流转：forge 收到流转载荷 + 诊断面 spec-transition info（slug/from/to 入 message）', async () => {
    const m = await mountSpecAndForge()
    try {
      // eslint-disable-next-line no-console
      // 发射方真实动作：spec 真实状态流转 draft → awaiting_approval → approved → in_progress
      const created = (await m.byName.get('create_spec')!.execute(
        {
          cwd: m.rootPath,
          slug: 'demo-spec',
          title: '贯通',
          goals: [{ title: '目标一', acs: ['判据 A'] }],
          docRelPath: '.forge/specs/demo-spec/spec.md',
        },
        execOf(m.rootPath),
      )) as { ok?: boolean }
      expect(created.ok === undefined || created.ok).toBe(true)
      for (const to of ['awaiting_approval', 'approved', 'in_progress']) {
        await m.byName
          .get('transition_spec')!
          .execute(
            { cwd: m.rootPath, slug: 'demo-spec', to, actor: 'plugin-tool' },
            execOf(m.rootPath),
          )
      }
      await tick()
      // 监听方（forge）收到的载荷：每次真实流转一条，载荷四字段齐、projectKey 稳定
      expect(m.transitions.length).toBeGreaterThanOrEqual(3)
      const last = m.transitions[m.transitions.length - 1]!
      expect(last.specSlug).toBe('demo-spec')
      expect(last.from).toBe('approved')
      expect(last.to).toBe('in_progress')
      const key = m.transitions[0]!.projectKey
      expect(key).toBeTruthy()
      expect(m.transitions.every((p) => p.projectKey === key)).toBe(true)
      // 诊断面（emitDiag 同径零注入缝）：每条流转一条 spec-transition info，message 含 slug/from/to
      const hits = m.diags.filter((d) => d.event === 'spec-transition')
      expect(hits.length).toBeGreaterThanOrEqual(3)
      expect(hits.every((d) => d.level === 'info')).toBe(true)
      expect(hits[hits.length - 1]!.message).toContain('demo-spec')
      expect(hits[hits.length - 1]!.message).toContain('approved')
      expect(hits[hits.length - 1]!.message).toContain('in_progress')
    } finally {
      await m.dispose()
    }
  })
})
