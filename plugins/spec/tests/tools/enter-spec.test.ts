// enter_spec tool 单测（spec-review-and-design 工具表）——入参面（只有可选 slug）、
// 无 slug = 零校验直接进入无锚协作态（成文前无 slug 是正常路径，不是错误）、
// 带 slug 且查不到 = ERR_SPEC_NOT_FOUND 拒绝（校验只在调用时点）、
// 写入路径不复检 slug 的负向断言（调用后 spec 失效，写入仍成功）、
// 「不重复写」= changed:false + applies:"now" 零事件、回合开启 = 挂起意图入槽。
// 替身仅在测试进程内组合根替换（AGENTS 测试边界）。
import { describe, expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session'
import {
  createEnterSpecTool,
  type EnterSpecDeps,
} from '../../host/tools/enter-spec.js'
import type { ForgeSpecState } from '../../host/collab/projection.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import {
  SPEC_SECTION_NAME,
  SPEC_STATE_SECTION_NAME,
} from '../../host/collab/sections.js'
import type { SpecAnchorSnapshot } from '../../host/domain/specs/service.js'
import type { SpecStatus } from '../../host/db/row-types.js'
import {
  sessionOf,
  toolExecFace,
  toolParametersNode,
  turnBoundaryFace,
} from '../support/index.js'

const ACTIVE_ANCHORED: ForgeSpecState = { active: true, slug: 'demo-spec' }
const IDLE: ForgeSpecState = { active: false, slug: null }

interface EnterSpecOutcome {
  readonly ok: boolean
  readonly active: boolean
  readonly slug: string | null
  readonly changed: boolean
  readonly applies: string
  readonly sections: readonly string[]
  readonly code?: string
}

/** 夹具（各用例共用单源）：替身 sink/agents/pending/loggedOf/querySpec/queryAnchor 全在测试进程内组装 */
function makeEnterSpecFixture(
  opts: {
    logged?: ForgeSpecState
    openTurn?: boolean
    /** querySpec 替身；缺省 = demo-spec → "draft"（存在）。 */
    querySpec?: (slug: string) => SpecStatus | undefined
    /** queryAnchor 替身；缺省 = 调用时点校验查得到的 slug 即查得到（状态取 querySpec 同值）。 */
    queryAnchor?: (
      slug: string,
      cwd: string | undefined,
    ) => SpecAnchorSnapshot | undefined
    /** stageOf 替身；缺省 = 恒 null（查不到）。 */
    stageOf?: (slug: string) => string | null
  } = {},
) {
  const session = sessionOf()
  const appended: { type: string; data: ForgeSpecState }[] = []
  const pending = new PendingSpecIntents()
  const querySpec =
    opts.querySpec ??
    ((slug: string) => (slug === 'demo-spec' ? 'draft' : undefined))
  const deps: EnterSpecDeps = {
    loggedOf: () => opts.logged ?? IDLE,
    intent: {
      sink: { append: (_session, type, data) => appended.push({ type, data }) },
      agentsOf: () => turnBoundaryFace(opts.openTurn === true ? 1 : null),
      pending,
      stageOf: opts.stageOf ?? (() => null),
    },
    querySpec,
    queryAnchor:
      opts.queryAnchor ??
      ((slug, _cwd) => {
        const status = querySpec(slug)
        return status === undefined
          ? undefined
          : {
              specStatus: status,
              milestone: null,
              enteredAt: '2026-11-20T09:30:00.000Z',
            }
      }),
  }
  const tool = createEnterSpecTool(deps)
  const exec = toolExecFace({
    agent: { id: SessionId('enter-probe-agent'), session },
  })
  return {
    session,
    tool,
    exec,
    pending,
    appended,
    run: (args: { slug?: string }) =>
      tool.execute(args, exec) as Promise<EnterSpecOutcome>,
  }
}

describe('enter_spec 入参面', () => {
  it('只有可选入参 slug（无 required）', () => {
    const f = makeEnterSpecFixture()
    expect(Object.keys(toolParametersNode(f.tool).properties ?? {})).toEqual([
      'slug',
    ])
    expect(f.tool.parameters.required).toBeUndefined()
    expect(f.tool.name).toBe('enter_spec')
  })
})

describe('enter_spec 无 slug（无锚进入是正常路径）', () => {
  it('零校验直接成功：active:true / slug:null / changed:true / applies:now，事件落日志', async () => {
    const f = makeEnterSpecFixture()
    const out = (await f.run({})) as {
      ok: boolean
      active: boolean
      slug: string | null
      changed: boolean
      applies: string
      sections: readonly string[]
    }
    expect(out).toEqual({
      ok: true,
      active: true,
      slug: null,
      changed: true,
      applies: 'now',
      sections: [SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME],
    })
    expect(f.appended).toEqual([
      { type: 'forge/spec', data: { active: true, slug: null, stage: null } },
    ])
    expect(f.pending.get(f.session)).toBeUndefined()
  })

  it('回合开启 = 挂起意图入槽（不落事件），applies: next-step', async () => {
    const f = makeEnterSpecFixture({ openTurn: true })
    const out = (await f.run({})) as { applies: string }
    expect(out.applies).toBe('next-step')
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toEqual({ active: true, slug: null })
  })
})

describe('enter_spec 带 slug', () => {
  it('slug 存在：成功且输出回显 slug，事件载荷带完整状态', async () => {
    const f = makeEnterSpecFixture()
    const out = (await f.run({ slug: 'demo-spec' })) as {
      ok: boolean
      active: boolean
      slug: string | null
    }
    expect(out.ok).toBe(true)
    expect(out.active).toBe(true)
    expect(out.slug).toBe('demo-spec')
    expect(f.appended).toEqual([
      {
        type: 'forge/spec',
        data: { active: true, slug: 'demo-spec', stage: null },
      },
    ])
  })

  it('sections 为当前非空的段名清单：锚处于 draft 时状态段仍有段头，两段都列（spec-stage-handoff 12）', async () => {
    const f = makeEnterSpecFixture()
    const out = (await f.run({ slug: 'demo-spec' })) as {
      sections: readonly string[]
    }
    expect(out.sections).toEqual([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME])
  })

  it('锚处于 awaiting_approval：sections 含协作段与评审规则阶段段', async () => {
    const f = makeEnterSpecFixture({ querySpec: () => 'awaiting_approval' })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      sections: readonly string[]
    }
    expect(out.sections).toEqual([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME])
  })

  it('锚查不到状态头（已失效）：状态段出「已失效」一行，仍列为非空段', async () => {
    const f = makeEnterSpecFixture({ queryAnchor: () => undefined })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      sections: readonly string[]
    }
    expect(out.sections).toEqual([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME])
  })

  it('slug 查不到 → 拒绝且码为 ERR_SPEC_NOT_FOUND，零写入零挂起', async () => {
    const f = makeEnterSpecFixture()
    // callToolFace 把 typed SpecError 收敛为失败 DTO（ok:false + code）
    const out = (await f.run({ slug: 'nope' })) as { ok: boolean; code: string }
    expect(out.ok).toBe(false)
    expect(out.code).toBe('ERR_SPEC_NOT_FOUND')
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toBeUndefined()
  })

  it('负向断言：写入路径不复检 slug——调用时点校验通过后 spec 失效，写入仍成功', async () => {
    // querySpec 只在第一次（调用时点校验）返回存在，其后全部查不到（spec 失效）
    let calls = 0
    const f = makeEnterSpecFixture({
      querySpec: () => (++calls === 1 ? 'draft' : undefined),
    })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      ok: boolean
      slug: string | null
      sections: readonly string[]
    }
    expect(out.ok).toBe(true)
    expect(out.slug).toBe('demo-spec')
    // 写入已发生（不复检）；失效锚由映射表「查不到」行兜底——状态段出「已失效」一行，仍为非空段
    expect(out.sections).toEqual([SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME])
    expect(f.appended).toEqual([
      {
        type: 'forge/spec',
        data: { active: true, slug: 'demo-spec', stage: null },
      },
    ])
  })
})

describe('enter_spec 对任何状态的 spec 都成功', () => {
  // 进入不校验 spec 状态：任何状态的 spec 都可以成为锚（映射表「每步现查」口径）
  const statuses = [
    'draft',
    'awaiting_approval',
    'approved',
    'in_progress',
    'awaiting_acceptance',
    'completed',
    'discarded',
  ] as const
  it.each(statuses)('锚 spec 状态为 %s：进入成功且零拒绝', async (status) => {
    const f = makeEnterSpecFixture({ querySpec: () => status })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      ok: boolean
      active: boolean
      slug: string | null
    }
    expect(out.ok).toBe(true)
    expect(out.active).toBe(true)
    expect(out.slug).toBe('demo-spec')
    expect(f.appended).toEqual([
      {
        type: 'forge/spec',
        data: { active: true, slug: 'demo-spec', stage: null },
      },
    ])
  })
})

describe('enter_spec 切换锚（不同 slug）', () => {
  it('已处于协作状态时以不同 slug 再调：写入新事件，锚切换，changed:true / applies:now', async () => {
    const f = makeEnterSpecFixture({
      logged: ACTIVE_ANCHORED,
      querySpec: (s) =>
        s === 'demo-spec' || s === 'other-spec' ? 'draft' : undefined,
    })
    const out = (await f.run({ slug: 'other-spec' })) as {
      ok: boolean
      active: boolean
      slug: string | null
      changed: boolean
      applies: string
    }
    expect(out).toMatchObject({
      ok: true,
      active: true,
      slug: 'other-spec',
      changed: true,
      applies: 'now',
    })
    expect(f.appended).toEqual([
      {
        type: 'forge/spec',
        data: { active: true, slug: 'other-spec', stage: null },
      },
    ])
    expect(f.pending.get(f.session)).toBeUndefined()
  })

  it('回合开启时切换锚：挂起意图覆盖为最新锚（单槽），不落事件，applies:next-step', async () => {
    const f = makeEnterSpecFixture({
      logged: ACTIVE_ANCHORED,
      openTurn: true,
      querySpec: (s) =>
        s === 'demo-spec' || s === 'other-spec' ? 'draft' : undefined,
    })
    const out = (await f.run({ slug: 'other-spec' })) as {
      changed: boolean
      applies: string
    }
    expect(out.applies).toBe('next-step')
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toEqual({
      active: true,
      slug: 'other-spec',
    })
  })
})

describe('enter_spec 覆盖挂起的退出（最新为准，不拦截）', () => {
  it('回合开启且槽内是挂起的退出时调 enter_spec：覆盖为进入意图，不落事件', async () => {
    const f = makeEnterSpecFixture({ openTurn: true })
    f.pending.set(f.session, { active: false, slug: null })
    const out = (await f.run({})) as {
      ok: boolean
      changed: boolean
      applies: string
      slug: string | null
    }
    expect(out).toEqual({
      ok: true,
      active: true,
      slug: null,
      changed: true,
      applies: 'next-step',
      sections: [SPEC_SECTION_NAME, SPEC_STATE_SECTION_NAME],
    })
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toEqual({ active: true, slug: null })
  })

  it('无回合且槽内是挂起的退出时调 enter_spec：立即写入进入事件并清槽', async () => {
    const f = makeEnterSpecFixture()
    f.pending.set(f.session, { active: false, slug: null })
    const out = (await f.run({})) as { ok: boolean; applies: string }
    expect(out.applies).toBe('now')
    expect(f.appended).toEqual([
      { type: 'forge/spec', data: { active: true, slug: null, stage: null } },
    ])
    expect(f.pending.get(f.session)).toBeUndefined()
  })
})

describe('enter_spec 不重复写', () => {
  it('目标状态与生效状态相同 → changed:false、applies:now、零事件零挂起', async () => {
    const f = makeEnterSpecFixture({ logged: ACTIVE_ANCHORED })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      changed: boolean
      applies: string
    }
    expect(out.changed).toBe(false)
    expect(out.applies).toBe('now')
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toBeUndefined()
  })
})

describe('enter_spec 三项比对连带阶段（spec-stage-in-collab-event）', () => {
  it('已锚同 slug 而日志阶段快照与现查阶段不同 → changed:true，事件写入现查阶段', async () => {
    const f = makeEnterSpecFixture({
      logged: { active: true, slug: 'demo-spec', stage: '草稿' },
      stageOf: () => '待评审',
    })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      changed: boolean
      applies: string
    }
    expect(out.changed).toBe(true)
    expect(out.applies).toBe('now')
    expect(f.appended).toEqual([
      {
        type: 'forge/spec',
        data: { active: true, slug: 'demo-spec', stage: '待评审' },
      },
    ])
    expect(f.pending.get(f.session)).toBeUndefined()
  })

  it('已锚同 slug 且阶段相同（快照 = 现查）→ changed:false，零事件', async () => {
    const f = makeEnterSpecFixture({
      logged: { active: true, slug: 'demo-spec', stage: '草稿' },
      stageOf: () => '草稿',
    })
    const out = (await f.run({ slug: 'demo-spec' })) as { changed: boolean }
    expect(out.changed).toBe(false)
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toBeUndefined()
  })

  it('挂起意图同 slug 优先于日志态：阶段比对取落盘时点现查，同 slug 恒无变化（比对由 flush 承担）', async () => {
    const f = makeEnterSpecFixture({
      logged: { active: true, slug: 'demo-spec', stage: '草稿' },
      stageOf: () => '待评审',
      openTurn: true,
    })
    f.pending.set(f.session, { active: true, slug: 'demo-spec' })
    const out = (await f.run({ slug: 'demo-spec' })) as {
      changed: boolean
      applies: string
    }
    expect(out.changed).toBe(false)
    expect(out.applies).toBe('now')
    expect(f.appended).toEqual([])
    expect(f.pending.get(f.session)).toEqual({
      active: true,
      slug: 'demo-spec',
    })
  })
})
