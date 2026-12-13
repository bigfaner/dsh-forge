// 无 expert-squad 单装行为零变化验证（builtin-redistribution t-ac12）：
//   ① M4 门挂缝退化形态 = 规则核销单源（specMachine 边表 + note 必填守卫）+ diag warn
//      （experts 服务缺席留痕）——transitionSpec 本体零影响（transitionGuards 缺省 = 零追加）；
//   ② 装配面 expert-squad 缺席：插件照常装配（目录键声明 + 工具族注册），
//      仅一条 experts 缺席 warn 留痕；
//   ③ inject 名单不含 'experts'（spec 不消费 experts 服务——M4 门 guard 预留位，单装零依赖）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import specPlugin from '../host/index.js'
import { openSpecDb, type SpecDomainDb } from '../host/db/connection.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
} from '../host/domain/specs/service.js'
import type { SpecHostContext } from '../host/faces.js'
import type { DiagLevel } from '@dsh-forge/lib-diag'
import {
  createServiceLifecycleContext,
  turnBoundaryFace,
} from './support/index.js'

const CWD = 'Z:\\project\\demo'

function serviceOf(
  domain: SpecDomainDb,
  transitionGuards?: ForgeGuard[],
): ForgeSpecsService {
  return createForgeSpecsService({
    db: domain.db,
    repos: domain.repos,
    writeSpecDoc: () => {},
    ...(transitionGuards !== undefined ? { transitionGuards } : {}),
  })
}

type ForgeGuard = NonNullable<
  Parameters<typeof createForgeSpecsService>[0]['transitionGuards']
>[number]

function codeOf(fn: () => void): string {
  try {
    fn()
  } catch (e) {
    return (e as { code?: string }).code ?? `unexpected:${String(e)}`
  }
  throw new Error('expected SpecError')
}

function seed(service: ForgeSpecsService): void {
  service.createSpec({
    cwd: CWD,
    slug: 'demo-spec',
    title: '演示规格',
    goals: [{ title: '目标一', acs: ['判据 A'] }],
    docRelPath: '.forge/specs/demo-spec/spec.md',
  })
}

describe('M4 门挂缝退化形态（无 expert-squad = transitionGuards 零注入）', () => {
  it('缺省注入与显式空清单逐位一致：合法边照走 + 台账照记（规则核销单源——本体零影响）', () => {
    const bare = openSpecDb('.', { file: ':memory:' })
    const explicit = openSpecDb('.', { file: ':memory:' })
    try {
      const svcBare = serviceOf(bare)
      const svcExplicit = serviceOf(explicit, [])
      seed(svcBare)
      seed(svcExplicit)
      for (const svc of [svcBare, svcExplicit]) {
        // 合法边照走（draft → awaiting_approval）+ 现值两写同事务
        const row = svc.transitionSpec({
          cwd: CWD,
          slug: 'demo-spec',
          to: 'awaiting_approval',
          actor: 'plugin-tool',
        })
        expect(row.specStatus).toBe('awaiting_approval')
      }
      const ledger = (domain: SpecDomainDb) =>
        domain.db
          .prepare(`SELECT from_status, to_status FROM spec_transitions`)
          .all() as Array<{
          from_status: string
          to_status: string
        }>
      expect(ledger(bare)).toEqual(ledger(explicit))
      expect(ledger(bare)).toEqual([
        { from_status: 'draft', to_status: 'awaiting_approval' },
      ])
    } finally {
      bare.db.close()
      explicit.db.close()
    }
  })

  it('规则核销守卫族零退化：非法边照拒 + note 必填边照拒（错误码保留）', () => {
    const domain = openSpecDb('.', { file: ':memory:' })
    try {
      const svc = serviceOf(domain)
      seed(svc)
      // 非法边（draft → approved 非边表成员）照拒
      expect(
        codeOf(() =>
          svc.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'approved',
            actor: 'plugin-tool',
          }),
        ),
      ).toBe('ERR_SPEC_ILLEGAL_TRANSITION')
      // 退回边 note 必填照拒（awaiting_approval → draft 无理由）
      svc.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'plugin-tool',
      })
      expect(
        codeOf(() =>
          svc.transitionSpec({
            cwd: CWD,
            slug: 'demo-spec',
            to: 'draft',
            actor: 'plugin-tool',
          }),
        ),
      ).toBe('ERR_SPEC_REJECT_NOTE_REQUIRED')
      // 拒绝路径零台账残留（本体零影响——两写同事务回滚语义不变）
      const rows = domain.db
        .prepare(`SELECT COUNT(*) AS n FROM spec_transitions`)
        .get() as { n: number }
      expect(rows.n).toBe(1)
    } finally {
      domain.db.close()
    }
  })

  it('对照：guard 注入即被调（缝生效位）——缺席径零 guard 调用纯属退化形态而非缝失效', () => {
    const domain = openSpecDb('.', { file: ':memory:' })
    try {
      const calls: string[] = []
      const svc = serviceOf(domain, [
        ({ fromStatus, toStatus }) => {
          calls.push(`${fromStatus}->${toStatus}`)
        },
      ])
      seed(svc)
      svc.transitionSpec({
        cwd: CWD,
        slug: 'demo-spec',
        to: 'awaiting_approval',
        actor: 'ui',
      })
      expect(calls).toEqual(['draft->awaiting_approval'])
    } finally {
      domain.db.close()
    }
  })
})

describe('装配面 expert-squad 缺席（experts 服务缺席 = 单装常态）', () => {
  it('specPlugin 整体装配：声明广播制下零「experts 缺席」warn + 声明 info 留痕 + forgeSpecs 照常 provide + 工具族照常注册 + 卸载收口', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'spec-noexp-'))
    try {
      const provided: Array<{ name: string }> = []
      const registered: string[] = []
      const lines: Array<{ line: string; level?: string }> = []
      // reflect 真反射面 + provide 记录装饰（零 provide 断言可红）
      const reflect = createServiceLifecycleContext().reflect
      const realProvide = reflect.provide.bind(reflect)
      reflect.provide = (name: string) => {
        provided.push({ name })
        return realProvide(name)
      }
      const ctx: SpecHostContext = {
        reflect,
        emit: () => {},
        tools: {
          register: (definition: { name: string }) => {
            registered.push(definition.name)
            return () => {
              const at = registered.indexOf(definition.name)
              if (at >= 0) registered.splice(at, 1)
            }
          },
          get: () => undefined,
        },
        // 必要依赖替身面（tools/systemPrompt/sessionProjections 硬声明直取——装配期即消费）
        systemPrompt: { section: () => () => {} },
        workspaceRegistry: { list: () => [], get: () => undefined },
        sessionProjections: {
          register: async () => ({
            stateOf: () => ({ active: false, slug: null }),
          }),
        },
        agents: turnBoundaryFace(),
      }
      const dispose = specPlugin(ctx, {
        home: join(tempRoot, 'home'),
        dbFile: ':memory:',
        resolveWsPath: (projectKey: string) => join(tempRoot, 'ws', projectKey),
        diag: (line: string, level?: DiagLevel) =>
          lines.push({ line, level }),
      })
      try {
        // 声明广播制（M2 任务 9）：无「experts 服务缺席」径——声明事件无人接收即丢失
        const expertWarns = lines.filter((l) =>
          l.line.includes('experts 服务缺席'),
        )
        expect(expertWarns).toHaveLength(0)
        expect(
          lines.some(
            (l) => l.level === 'info' && l.line.includes('声明广播完成'),
          ),
        ).toBe(true)
        // 域服务 forgeSpecs provide 已退役（M2 任务 8）；目录键声明改广播制（M2 任务 13）
        // ——零 provide，声明经 emit 广播 + 请求监听补发
        expect(provided).toEqual([])
        expect(
          lines.some(
            (l) => l.level === 'info' && l.line.includes('目录键声明广播完成'),
          ),
        ).toBe(true)
        expect(registered.length).toBeGreaterThan(0)
      } finally {
        dispose()
      }
      expect(registered).toEqual([])
    } finally {
      rmSync(tempRoot, { recursive: true, force: true })
    }
  })

  it("inject 名单不含 'experts'（spec 只注册档案不消费 experts 服务——M4 门 guard 预留位单装零依赖）", () => {
    const inject = specPlugin.inject
    expect(inject).not.toContain('experts')
  })
})
