// spec 机械段一拆线 pin（plugin-interaction-contract M1——spec 与 task-loop 之间只走事件）：
// add_tasks 建卡不再触发 spec 开工（forgeSpecs.startSpec 服务键调用已拆）——对一个 approved
// 的 spec 调 add_tasks，断言 spec 保持 approved、零台账写、Goal 保持 pending（开工改由循环
// 首次认领的 forge/loop-started 触发，spec 侧监听 2.2 接线）。真实组合装配（两插件装同一
// 测试 ctx，forgeSpecs 经 reflect.provide 官方面在插件间流转）保持原夹具，本卡只随迁拆线
// 断言；夹具升级为真实 cordis Context 公共装配归 2.4。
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

describe('add_tasks 建卡不开工（plugin-interaction-contract M1 拆线——真实组合装配）', () => {
  it('approved spec 建卡后保持 approved：零状态写、零台账行、Goal 保持 pending', async () => {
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
    // 只建卡不发事件、不触 spec——spec 留在 approved（AC：没人开工，spec 就不开工）；
    // 台账只有 seed 时的 draft→awaiting_approval→approved 两行，零新增
    expect(chain.spec.specStatus).toBe('approved')
    const seedRows = specTransitionRows(specs, root, 'wiring-pin')
    expect(seedRows).toHaveLength(2) // 台账只有 seed 两行（读序倒序），零新增
    expect(
      seedRows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
    ).toBe(false)
    expect(chain.goals.map((g) => g.goal.goalStatus)).toEqual(['pending'])
  })

  it('重复建卡同样零 spec 写（幂等零交互——服务键调用已拆，无开工径可重入）', async () => {
    const { root, specs, byName } = mountBoth()
    seedApprovedSpec(specs, root, 'wiring-pin')
    await byName.get('add_tasks')!.execute(BATCH, execOf(root))
    await byName.get('add_tasks')!.execute(
      {
        ...BATCH,
        tasks: [{ ...BATCH.tasks[0]!, local_id: '2', title: 'second' }],
      },
      execOf(root),
    )
    expect(
      specs.getSpec({ cwd: root, slug: 'wiring-pin' })!.spec.specStatus,
    ).toBe('approved')
    const seedRows = specTransitionRows(specs, root, 'wiring-pin')
    expect(seedRows).toHaveLength(2) // 台账只有 seed 两行（读序倒序），零新增
    expect(
      seedRows.some(([f, t]) => f === 'approved' && t === 'in_progress'),
    ).toBe(false)
  })

  it('draft spec 建卡后仍 draft、零台账行、Goal 保持 pending（非 approved 现值不误写——新语义下零写径）', async () => {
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
    expect(
      specs
        .getSpec({ cwd: root, slug: 'draft-pin' })!
        .goals.map((g) => g.goal.goalStatus),
    ).toEqual(['pending'])
  })

  it('spec 服务缺席：add_tasks 照常成功（拆线后建卡零 spec 依赖——不抛不阻建卡）', async () => {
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
      // 建卡零告知事件（forge/loop-started 与 forge/task-settled 均非建卡径发射）
      expect(emitted.some((e) => e.event.startsWith('forge/loop'))).toBe(false)
      expect(emitted.some((e) => e.event.startsWith('forge/task'))).toBe(false)
    } finally {
      dispose()
    }
  })
})
