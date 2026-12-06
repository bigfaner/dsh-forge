// spec 机械段一接线 pin（bug ec682458——approved → in_progress 无生产调用点）：
// 经 spec 插件 + task-loop 插件真实组合装配（两插件装同一测试 ctx，forgeSpecs 经
// reflect.provide 官方面在插件间流转），对一个 approved 的 spec 调 add_tasks——
// 断言 spec 自动进入 in_progress 且台账多一行。拆掉接线（tool-family 不把 forgeSpecs
// 现查缝注入 add_tasks）该用例即红。幂等（已 in_progress 零写）/ 非 approved 现值
// 不误写 / spec 服务缺席 fail-soft 不阻建卡同文件钉。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import specPlugin from '../../../../plugins/spec/host/index.js'
import { type ForgeSpecsService } from '../../../../plugins/spec/host/domain/specs/service.js'
import { FORGE_SPECS_SERVICE_KEY } from '../../../../plugins/spec/shared/contract-constants.js'
import taskLoopPlugin from '../../host/index.js'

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

function initGitRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'task-loop-spec-start-'))
  tempRoots.push(root)
  const git = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  return root
}

type ToolDef = {
  readonly name: string
  execute: (a: unknown, e: unknown) => Promise<unknown>
}

/** 组合装配：spec 插件 + task-loop 插件装同一 ctx（reflect Map 共享——forgeSpecs 官方面流转） */
function mountBoth(): {
  root: string
  specs: ForgeSpecsService
  byName: Map<string, ToolDef>
} {
  const root = initGitRoot()
  const specHome = mkdtempSync(join(tmpdir(), 'task-loop-spec-home-'))
  const loopHome = mkdtempSync(join(tmpdir(), 'task-loop-loop-home-'))
  tempRoots.push(specHome, loopHome)
  const services = new Map<string, unknown>()
  const registered: ToolDef[] = []
  const ctx = {
    reflect: {
      provide: (name: string, value?: unknown) => {
        services.set(name, value)
      },
      get: (name: string) => services.get(name),
    },
    emit: () => {},
    tools: {
      register: (definition: ToolDef) => {
        registered.push(definition)
        return () => {}
      },
    },
  }
  const disposeSpec = specPlugin(ctx, {
    home: join(specHome, 'home'),
    dbFile: ':memory:',
    resolveWsPath: (projectKey: string) => join(specHome, 'ws', projectKey),
  })
  const disposeLoop = taskLoopPlugin(ctx, {
    home: loopHome,
    dbFile: ':memory:',
  })
  tempRoots.push({
    dispose() {
      disposeSpec()
      disposeLoop()
    },
  } as unknown as string)
  return {
    root,
    specs: services.get(FORGE_SPECS_SERVICE_KEY) as ForgeSpecsService,
    byName: new Map(registered.map((t) => [t.name, t])),
  }
}

function execOf(cwd: string): unknown {
  return { agent: { session: { id: 's1', header: { cwd } } } }
}

/** 建 approved spec（draft → awaiting_approval → approved 全合法边） */
function seedApprovedSpec(
  specs: ForgeSpecsService,
  cwd: string,
  slug: string,
): void {
  const service = specs
  service.createSpec({
    cwd,
    slug,
    title: '接线 pin',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: `.forge/specs/${slug}/spec.md`,
  })
  service.transitionSpec({
    cwd,
    slug,
    to: 'awaiting_approval',
    actor: 'plugin-tool',
  })
  service.transitionSpec({ cwd, slug, to: 'approved', actor: 'plugin-tool' })
}

function specTransitionRows(
  specs: ForgeSpecsService,
  cwd: string,
  slug: string,
): Array<[string, string]> {
  const chain = specs.getSpec({ cwd, slug })
  if (chain === undefined) return []
  return chain.transitions.map((t) => [t.fromStatus, t.toStatus])
}

const BATCH = {
  slug: 'wiring-pin',
  tasks: [
    {
      local_id: '1',
      title: 'wiring pin',
      expert: 'feature-builder',
      tiers: ['function'],
      acceptance_criteria: ['验收判据'],
    },
  ],
}

describe('add_tasks 触发 spec 机械段一（bug ec682458——真实组合装配）', () => {
  it('approved spec 建卡即 in_progress（spec 现值两写 + 台账 approved→in_progress 一行）', async () => {
    const { root, specs, byName } = mountBoth()
    seedApprovedSpec(specs, root, 'wiring-pin')
    expect(
      specs.getSpec({ cwd: root, slug: 'wiring-pin' })!.spec.specStatus,
    ).toBe('approved')

    const out = (await byName
      .get('add_tasks')!
      .execute(BATCH, execOf(root))) as { ok: boolean }
    expect(out.ok).toBe(true)

    const chain = specs.getSpec({ cwd: root, slug: 'wiring-pin' })!
    expect(chain.spec.specStatus).toBe('in_progress')
    expect(specTransitionRows(specs, root, 'wiring-pin')).toContainEqual([
      'approved',
      'in_progress',
    ])
    // 写侧触发 Goal 推进（bug 41632974）：建卡后 AC 首次有任务承载，spec 已 in_progress
    // → pending Goal 即开工（query_spec 零写点，建卡径为触发点）。
    expect(chain.goals.map((g) => g.goal.goalStatus)).toEqual(['in_progress'])
  })

  it('幂等：已 in_progress 的 spec 再建卡零新写（approved→in_progress 台账恰一行）', async () => {
    const { root, specs, byName } = mountBoth()
    seedApprovedSpec(specs, root, 'wiring-pin')
    await byName.get('add_tasks')!.execute(BATCH, execOf(root))
    // 第二批不同任务（同容器）——spec 已 in_progress，机械段一零重复写
    await byName.get('add_tasks')!.execute(
      {
        ...BATCH,
        tasks: [{ ...BATCH.tasks[0]!, local_id: '2', title: 'second' }],
      },
      execOf(root),
    )
    expect(
      specTransitionRows(specs, root, 'wiring-pin').filter(
        ([f, t]) => f === 'approved' && t === 'in_progress',
      ),
    ).toHaveLength(1)
    expect(
      specs.getSpec({ cwd: root, slug: 'wiring-pin' })!.spec.specStatus,
    ).toBe('in_progress')
  })

  it('非 approved 现值不误写：draft spec 建卡后仍 draft、零 approved→in_progress 行', async () => {
    const { root, specs, byName } = mountBoth()
    specs.createSpec({
      cwd: root,
      slug: 'draft-pin',
      title: '草稿',
      goals: [{ title: '目标一', acs: ['判据 A'] }],
      docRelPath: '.forge/specs/draft-pin/spec.md',
    })
    const out = (await byName
      .get('add_tasks')!
      .execute({ ...BATCH, slug: 'draft-pin' }, execOf(root))) as {
      ok: boolean
    }
    expect(out.ok).toBe(true)
    expect(
      specs.getSpec({ cwd: root, slug: 'draft-pin' })!.spec.specStatus,
    ).toBe('draft')
    expect(specTransitionRows(specs, root, 'draft-pin')).toEqual([])
    // spec 状态门（bug 41632974）：draft 下建卡不误启 Goal（推进经 spec 状态门 hold）
    expect(
      specs
        .getSpec({ cwd: root, slug: 'draft-pin' })!
        .goals.map((g) => g.goal.goalStatus),
    ).toEqual(['pending'])
  })

  it('spec 服务缺席：add_tasks 照常成功（fail-soft 不抛不阻建卡）+ 诊断留痕', async () => {
    const root = initGitRoot()
    const loopHome = mkdtempSync(join(tmpdir(), 'task-loop-nospec-home-'))
    tempRoots.push(loopHome)
    const registered: ToolDef[] = []
    const emitted: Array<{ event: string; message: string }> = []
    const ctx = {
      reflect: { provide: () => {}, get: () => undefined }, // spec 插件缺席
      emit: (event: string, payload: Record<string, unknown>) =>
        emitted.push({
          event: String(payload.event ?? event),
          message: String(payload.message ?? ''),
        }),
      tools: { register: (d: ToolDef) => registered.push(d) },
    }
    const dispose = taskLoopPlugin(ctx, { home: loopHome, dbFile: ':memory:' })
    try {
      const byName = new Map(registered.map((t) => [t.name, t]))
      const out = (await byName
        .get('add_tasks')!
        .execute(BATCH, execOf(root))) as { ok: boolean }
      expect(out.ok).toBe(true)
      expect(
        emitted.some(
          (e) => e.event.includes('spec') && e.message.includes('缺席'),
        ),
      ).toBe(true)
    } finally {
      dispose()
    }
  })
})
