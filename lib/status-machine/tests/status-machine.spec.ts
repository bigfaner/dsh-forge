import { describe, expect, expectTypeOf, it } from 'vitest'
import { defineStateMachine } from '../src/index.js'
import type {
  StateMachine,
  StateMachineConfig,
  TransitionCheck,
  TransitionMeta,
} from '../src/index.js'

// 测试机形态沿 status-machine.md §5 泛型机单测锚：直喂配置，零 db。
interface TestStates {
  draft: unknown
  reviewing: unknown
  done: unknown
}

const TEST_CONFIG: StateMachineConfig<keyof TestStates> = {
  initial: 'draft',
  states: {
    draft: {
      targets: ['reviewing', 'done'],
      edges: { done: { humanOnly: true }, reviewing: { noteRequired: true } },
    },
    reviewing: {
      targets: ['draft', 'done'],
      edges: { done: { humanOnly: true } },
    },
    done: { targets: [] },
  },
}

describe('defineStateMachine 三 API', () => {
  const machine = defineStateMachine(TEST_CONFIG)

  describe('availableTransitions', () => {
    it('合法出口清单直读边表', () => {
      expect(machine.availableTransitions('draft')).toEqual([
        'reviewing',
        'done',
      ])
      expect(machine.availableTransitions('done')).toEqual([])
    })
  })

  describe('canTransition 四分支', () => {
    it('合法边 ok:true + meta 透传', () => {
      expect(machine.canTransition('draft', 'done')).toEqual({
        ok: true,
        meta: { humanOnly: true },
      })
      expect(machine.canTransition('draft', 'reviewing')).toEqual({
        ok: true,
        meta: { noteRequired: true },
      })
      expect(machine.canTransition('reviewing', 'draft')).toEqual({ ok: true })
    })

    it('非法边 ILLEGAL_EDGE（非终态源、目标已定义但不在边表）', () => {
      expect(machine.canTransition('reviewing', 'reviewing')).toEqual({
        ok: false,
        reason: 'ILLEGAL_EDGE',
      })
    })

    it('未知目标 UNKNOWN_TARGET', () => {
      expect(
        machine.canTransition('draft', 'nonexistent' as keyof TestStates),
      ).toEqual({
        ok: false,
        reason: 'UNKNOWN_TARGET',
      })
    })

    it('终态源 TERMINAL_SOURCE（completed 出口空，优先于非法边判定）', () => {
      expect(machine.canTransition('done', 'draft')).toEqual({
        ok: false,
        reason: 'TERMINAL_SOURCE',
      })
      expect(machine.canTransition('done', 'done')).toEqual({
        ok: false,
        reason: 'TERMINAL_SOURCE',
      })
    })
  })

  describe('assertTransition', () => {
    it('合法边不抛', () => {
      expect(() => machine.assertTransition('draft', 'done')).not.toThrow()
    })

    it('非法边抛 typed Error 携 reason 与 from/to', () => {
      expect(() =>
        machine.assertTransition('reviewing', 'reviewing'),
      ).toThrowError(
        /illegal transition reviewing -> reviewing \(ILLEGAL_EDGE\)/,
      )
    })
  })

  describe('edgeMeta', () => {
    it('humanOnly 分支', () => {
      expect(machine.edgeMeta('reviewing', 'done')).toEqual({ humanOnly: true })
    })

    it('noteRequired 分支', () => {
      expect(machine.edgeMeta('draft', 'reviewing')).toEqual({
        noteRequired: true,
      })
    })

    it('无边元数据返回 undefined', () => {
      expect(machine.edgeMeta('reviewing', 'draft')).toBeUndefined()
    })
  })

  describe('status 状态对象方法集', () => {
    it('status(name) 返回具名状态对象', () => {
      const done = machine.status('done')
      expect(done.name).toBe('done')
      expect(done.targets).toEqual([])
    })

    it('canTransitionTo 真值表', () => {
      const draft = machine.status('draft')
      expect(draft.canTransitionTo('done')).toBe(true)
      expect(draft.canTransitionTo('nonexistent' as keyof TestStates)).toBe(
        false,
      )
    })

    it('isTerminal 真值表', () => {
      expect(machine.status('done').isTerminal()).toBe(true)
      expect(machine.status('draft').isTerminal()).toBe(false)
    })

    it('isHumanOnlyExit 真值表（全部出口边 humanOnly）', () => {
      expect(machine.status('done').isHumanOnlyExit()).toBe(false) // 终态无出口
      expect(machine.status('reviewing').isHumanOnlyExit()).toBe(false) // 仅部分出口 humanOnly
      const humanOnlyMachine = defineStateMachine({
        initial: 'awaiting',
        states: {
          awaiting: { targets: ['done'], edges: { done: { humanOnly: true } } },
          done: { targets: [] },
        },
      })
      expect(humanOnlyMachine.status('awaiting').isHumanOnlyExit()).toBe(true)
    })

    it('availableTransitions 与机函数同义', () => {
      expect(machine.status('draft').availableTransitions()).toEqual(
        machine.availableTransitions('draft'),
      )
    })
  })

  describe('使用方自定义边元数据（类型参数 M）', () => {
    interface FlowMeta extends TransitionMeta {
      actions?: readonly string[]
    }
    const flowMachine = defineStateMachine<'a' | 'b' | 'c', FlowMeta>({
      initial: 'a',
      states: {
        a: { targets: ['b'], edges: { b: { actions: ['go'] } } },
        b: {
          targets: ['c'],
          edges: { c: { humanOnly: true, actions: ['finish'] } },
        },
        c: { targets: [] },
      },
    })

    it('edgeMeta 返回使用方元数据 M', () => {
      expectTypeOf(flowMachine.edgeMeta('a', 'b')).toEqualTypeOf<
        FlowMeta | undefined
      >()
      expect(flowMachine.edgeMeta('a', 'b')).toEqual({ actions: ['go'] })
    })

    it('canTransition 成功支的 meta 同为 M（自定义字段不丢）', () => {
      const check = flowMachine.canTransition('a', 'b')
      expectTypeOf(check).toEqualTypeOf<TransitionCheck<FlowMeta>>()
      expect(check).toEqual({ ok: true, meta: { actions: ['go'] } })
    })

    it('基类字段语义不变：humanOnly 仍参与 isHumanOnlyExit', () => {
      expect(flowMachine.status('b').isHumanOnlyExit()).toBe(true)
      expect(flowMachine.status('a').isHumanOnlyExit()).toBe(false)
    })

    it('不传 M 的机器类型面不变（缺省 TransitionMeta）', () => {
      expectTypeOf(machine.edgeMeta('draft', 'done')).toEqualTypeOf<
        TransitionMeta | undefined
      >()
      expectTypeOf(machine).toEqualTypeOf<StateMachine<keyof TestStates>>()
    })

    it('M 不从配置推断：各边形状不同（humanOnly / noteRequired 并存）仍可缺省 M', () => {
      const mixed = defineStateMachine({
        initial: 'open',
        states: {
          open: {
            targets: ['closed', 'held'],
            edges: {
              closed: { humanOnly: true },
              held: { noteRequired: true },
            },
          },
          held: { targets: ['open'], edges: { open: { noteRequired: true } } },
          closed: { targets: [] },
        },
      })
      expect(mixed.edgeMeta('open', 'closed')).toEqual({ humanOnly: true })
      expect(mixed.edgeMeta('open', 'held')).toEqual({ noteRequired: true })
    })

    it('带自定义字段却不声明 M → 编译期拒绝（多余属性）', () => {
      // @ts-expect-error actions 不属于 TransitionMeta——须显式 defineStateMachine<S, M>
      defineStateMachine({
        initial: 'a',
        states: { a: { targets: [], edges: { a: { actions: ['x'] } } } },
      })
    })
  })

  describe('工厂悬空引用 fail-fast', () => {
    it('targets 指向未定义态 → 构建期抛错', () => {
      expect(() =>
        defineStateMachine({
          initial: 'a',
          states: { a: { targets: ['ghost' as 'a'] } },
        }),
      ).toThrowError(/ghost/)
    })

    it('initial 未在 states 中 → 构建期抛错', () => {
      expect(() =>
        defineStateMachine({
          initial: 'ghost' as 'a',
          states: { a: { targets: [] } },
        }),
      ).toThrowError(/initial/)
    })
  })
})
