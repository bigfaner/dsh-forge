// assembly · forge:commander 段装配注册（prompt-consolidation design 4.2——段归属自
// task-loop 迁入 expert-squad 本体装配）：经 expertSquadPlugin 装配期注册到官方
// systemPrompt.section；experts 在场性每次 text 求值现查（惰性 reflect.get + try/catch，
// 永不 memoize）——同一会话 experts 先在场后缺席：第一次求值全文、第二次求值空串。
import { describe, expect, it } from 'vitest'
import expertSquadPlugin from '../../host/index.js'
import {
  FORGE_COMMANDER_SECTION_NAME,
  renderCommanderSection,
  type ForgeAssembleContext,
  type ForgePromptSection,
} from '../../host/prompt/commander.js'
import type { Dispose, EffectCallback } from '../support/index.js'
import { stubCtx } from '../support/index.js'

type ExpertsPresence = {
  get(key: string): { title: string; description: string }
}

interface Harness {
  /** 依 cordis effect 契约逐个消费注销器（cb() 返回值才是 disposer） */
  readonly dispose: () => void
  readonly sections: readonly ForgePromptSection[]
}

/** 经 expertSquadPlugin 本体装配（systemPrompt 缝桩捕获注册面；reflect.get("experts") = experts 替身） */
async function apply(
  expertsOf: () => ExpertsPresence | undefined = () => undefined,
  diagLines: string[] = [],
): Promise<Harness> {
  const sections: ForgePromptSection[] = []
  const effects: EffectCallback[] = []
  await expertSquadPlugin(
    stubCtx({
      connection: {
        fetch: {
          register: (): void => undefined,
        },
      },
      reflect: {
        provide: (): Dispose => () => undefined,
        get: (name: string) => (name === 'experts' ? expertsOf() : undefined),
      },
      get: (name: string) => (name === 'experts' ? expertsOf() : undefined),
      emit: (
        _event: string,
        payload: { level?: string; message?: string } | undefined,
      ) => {
        if (payload?.message !== undefined) diagLines.push(payload.message)
        return undefined
      },
      systemPrompt: {
        section: (s: ForgePromptSection) => {
          sections.push(s)
          return () => {}
        },
      },
      effect: (dispose: Dispose): void => {
        effects.push(dispose)
        return undefined
      },
    }),
  )
  return {
    dispose: () => {
      for (const effect of effects) {
        const d = effect()
        if (typeof d === 'function') d()
      }
    },
    sections,
  }
}

function commanderSectionOf(h: Harness): ForgePromptSection {
  const section = h.sections.find(
    (s) => s.name === FORGE_COMMANDER_SECTION_NAME,
  )
  expect(section).toBeInstanceOf(Object)
  return section!
}

/** 主会话装配上下文（与宿主 ForgeAssembleContext 形状一致——header.origin 非 subagent） */
const mainContext: ForgeAssembleContext = {
  agent: { session: { header: { origin: 'main' } } },
}

describe('forge:commander 段装配注册（prompt-consolidation 4.2）', () => {
  it('经本体装配：forge:commander 段注册到 systemPrompt.section（name/order = 段序表 540）', async () => {
    const h = await apply()
    try {
      const section = commanderSectionOf(h)
      expect(section.order).toBe(540)
      expect(typeof section.text).toBe('function')
    } finally {
      h.dispose()
    }
  })

  it('experts 服务缺席：段 text 求值 = 空串', async () => {
    const h = await apply()
    try {
      const section = commanderSectionOf(h)
      const text = (section.text as (context: ForgeAssembleContext) => string)(
        mainContext,
      )
      expect(text).toBe('')
    } finally {
      h.dispose()
    }
  })

  it('experts 替身在场 + 主会话装配：text 求值 = 段全文', async () => {
    const expertsStub = {
      get: (_key: string) => ({ title: 't', description: 'd' }),
    }
    const h = await apply(() => expertsStub)
    try {
      const section = commanderSectionOf(h)
      const evaluate = (context: ForgeAssembleContext) =>
        (section.text as (c: ForgeAssembleContext) => string)(context)
      expect(evaluate(mainContext)).toBe(renderCommanderSection())
    } finally {
      h.dispose()
    }
  })

  it('experts 替身在场 + 子会话装配：text 求值 = 空串', async () => {
    const expertsStub = {
      get: (_key: string) => ({ title: 't', description: 'd' }),
    }
    const h = await apply(() => expertsStub)
    try {
      const section = commanderSectionOf(h)
      const evaluate = (context: ForgeAssembleContext) =>
        (section.text as (c: ForgeAssembleContext) => string)(context)
      const subContext: ForgeAssembleContext = {
        agent: { session: { header: { origin: 'subagent' } } },
      }
      expect(evaluate(subContext)).toBe('')
    } finally {
      h.dispose()
    }
  })

  it('experts 替身先在场后缺席：第一次求值全文、第二次求值空串（检测结果不缓存）', async () => {
    let present = true
    const expertsStub = {
      get: (_key: string) => ({ title: 't', description: 'd' }),
    }
    const h = await apply(() => (present ? expertsStub : undefined))
    try {
      const section = commanderSectionOf(h)
      const evaluate = (context: ForgeAssembleContext) =>
        (section.text as (c: ForgeAssembleContext) => string)(context)
      expect(evaluate(mainContext)).toBe(renderCommanderSection())
      present = false
      expect(evaluate(mainContext)).toBe('')
    } finally {
      h.dispose()
    }
  })

  it('在场转缺席经装配期诊断面留痕一次：跨两次段求值共用同一观察器，缺席续查不重复告警', async () => {
    let present = true
    const expertsStub = {
      get: (_key: string) => ({ title: 't', description: 'd' }),
    }
    const lines: string[] = []
    const h = await apply(() => (present ? expertsStub : undefined), lines)
    try {
      const section = commanderSectionOf(h)
      const evaluate = (context: ForgeAssembleContext) =>
        (section.text as (c: ForgeAssembleContext) => string)(context)
      const drops = () => lines.filter((line) => line.includes('在场转缺席'))
      expect(evaluate(mainContext)).toBe(renderCommanderSection())
      expect(evaluate(mainContext)).toBe(renderCommanderSection())
      present = false
      expect(evaluate(mainContext)).toBe('')
      expect(drops()).toHaveLength(1)
      expect(evaluate(mainContext)).toBe('')
      expect(drops()).toHaveLength(1)
    } finally {
      h.dispose()
    }
  })

  it('注销器撤回注册（disposer 调用后段桩收到 dispose）', async () => {
    let disposed = false
    const sections: ForgePromptSection[] = []
    const effects: EffectCallback[] = []
    await expertSquadPlugin(
      stubCtx({
        connection: {
          fetch: {
            register: (): void => undefined,
          },
        },
        reflect: {
          provide: (): Dispose => () => undefined,
          get: () => undefined,
        },
        emit: () => undefined,
        systemPrompt: {
          section: (s: ForgePromptSection) => {
            sections.push(s)
            return () => {
              disposed = true
            }
          },
        },
        effect: (dispose: Dispose): void => {
          effects.push(dispose)
          return undefined
        },
      }),
    )
    expect(sections.some((s) => s.name === FORGE_COMMANDER_SECTION_NAME)).toBe(
      true,
    )
    for (const effect of effects) {
      const d = effect()
      if (typeof d === 'function') d()
    }
    expect(disposed).toBe(true)
  })
})
