import { describe, expect, it } from 'vitest'
import { callToolFace, errorCodeOf, type ForgeToolFailure } from './format.js'

type MalformedScalar = string | number | boolean | null
type MalformedEntry = MalformedScalar | Record<string, MalformedScalar>
type MalformedValue =
  | MalformedScalar
  | MalformedEntry
  | readonly MalformedEntry[]
  | Record<string, MalformedEntry | readonly MalformedEntry[]>

interface TypedErrorFace {
  code: string
  message: string
  data?: MalformedValue
}

function typedError(
  code: string,
  data?: MalformedValue,
): TypedErrorFace & Error {
  const e: TypedErrorFace & Error = Object.assign(new Error(`boom: ${code}`), {
    code,
    data,
  })
  return e
}

const failureOf = (e: TypedErrorFace & Error): Promise<ForgeToolFailure> =>
  callToolFace(() => Promise.reject(e))

describe('各错误码 data 形状 → 违规行内容映射', () => {
  it('ERR_DEPENDENCIES_UNMET：unmet 清单逐项投影自然键 + 状态', async () => {
    const f = await failureOf(
      typedError('ERR_DEPENDENCIES_UNMET', {
        unmet: [
          { slug: 'alpha', localId: 'T1', taskStatus: 'pending' },
          { slug: 'beta', localId: 'A2', taskStatus: 'in_progress' },
        ],
      }),
    )
    expect(f.violations).toEqual([
      'unmet prerequisite: alpha/T1 [pending]',
      'unmet prerequisite: beta/A2 [in_progress]',
    ])
  })

  it('ERR_CYCLE_DETECTED：环路径首尾相接一行投影', async () => {
    const f = await failureOf(
      typedError('ERR_CYCLE_DETECTED', {
        cycle: ['alpha/T1', 'beta/T2', 'alpha/T1'],
      }),
    )
    expect(f.violations).toEqual(['cycle: alpha/T1 → beta/T2 → alpha/T1'])
  })

  it('ERR_TEST_EVIDENCE_REQUIRED：AC 清单逐行投影', async () => {
    const f = await failureOf(
      typedError('ERR_TEST_EVIDENCE_REQUIRED', {
        acceptanceCriteria: ['AC-1 compiles', 'AC-2 tests green'],
      }),
    )
    expect(f.violations).toEqual([
      'missing evidence for AC: AC-1 compiles',
      'missing evidence for AC: AC-2 tests green',
    ])
  })

  it('ERR_SUSPECTED_MOVE：三段指引逐行投影', async () => {
    const f = await failureOf(
      typedError('ERR_SUSPECTED_MOVE', {
        existingDir: 'plugins/alpha-1a2b3c4d',
        derivedDir: 'plugins/alpha-e5f6a7b8',
        guidance: 'delete orphan dir or rename back',
      }),
    )
    expect(f.violations).toEqual([
      'existing orphan dir: plugins/alpha-1a2b3c4d',
      'derived dir: plugins/alpha-e5f6a7b8',
      'guidance: delete orphan dir or rename back',
    ])
  })

  it('ERR_SUSPECTED_MOVE：缺席段逐项省略（部分 data → 部分行）', async () => {
    const f = await failureOf(
      typedError('ERR_SUSPECTED_MOVE', { existingDir: 'orphan-dir' }),
    )
    expect(f.violations).toEqual(['existing orphan dir: orphan-dir'])
  })

  it('ERR_SPAWN_FAILED：guidance 行原样投影', async () => {
    const f = await failureOf(
      typedError('ERR_SPAWN_FAILED', {
        guidance: ['loop exclusive: retry later', 'close the open dispatch'],
      }),
    )
    expect(f.violations).toEqual([
      'loop exclusive: retry later',
      'close the open dispatch',
    ])
  })

  it('ERR_BUG_COVERAGE_DECLARATION_REQUIRED：缺席段逐行投影', async () => {
    const f = await failureOf(
      typedError('ERR_BUG_COVERAGE_DECLARATION_REQUIRED', {
        bugId: 'bug-0001',
        missing: ['declaration', 'anchor'],
      }),
    )
    expect(f.violations).toEqual([
      'missing coverage section: declaration',
      'missing coverage section: anchor',
    ])
  })

  it('ERR_BUG_COVERAGE_ANCHOR_INVALID：锚字符串 + 解析路径逐行投影', async () => {
    const f = await failureOf(
      typedError('ERR_BUG_COVERAGE_ANCHOR_INVALID', {
        bugId: 'bug-0002',
        anchor: 'anchor-line',
        resolved: 'Z:/ws/.forge/issues/bug-0002',
      }),
    )
    expect(f.violations).toEqual([
      'anchor: anchor-line',
      'resolved: Z:/ws/.forge/issues/bug-0002',
    ])
  })

  it('无 data 派生的错误码：携带 data 也得空清单', async () => {
    const f = await failureOf(
      typedError('ERR_TASK_NOT_FOUND', { unknownField: 'x' }),
    )
    expect(f.violations).toEqual([])
  })

  it('失败 DTO 携带 typed error 的人话 message 与 code', async () => {
    const f = await failureOf(typedError('ERR_CYCLE_DETECTED', { cycle: [] }))
    expect(f.ok).toBe(false)
    expect(f.code).toBe('ERR_CYCLE_DETECTED')
    expect(f.message).toBe('boom: ERR_CYCLE_DETECTED')
  })
})

describe('data 劣形 → 空清单，不抛新错', () => {
  const malformedProbe = async (
    code: string,
    data: MalformedValue | undefined,
  ): Promise<readonly string[]> =>
    (await failureOf(typedError(code, data))).violations

  it('data 缺席 / null / 原始值 → 空清单', async () => {
    await expect(
      malformedProbe('ERR_DEPENDENCIES_UNMET', undefined),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_DEPENDENCIES_UNMET', null),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_DEPENDENCIES_UNMET', 'not-an-object'),
    ).resolves.toEqual([])
    await expect(malformedProbe('ERR_CYCLE_DETECTED', 42)).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_TEST_EVIDENCE_REQUIRED', ['bare-array']),
    ).resolves.toEqual([])
  })

  it('派生字段劣形（非数组）→ 空清单', async () => {
    await expect(
      malformedProbe('ERR_DEPENDENCIES_UNMET', { unmet: 'no-array' }),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_CYCLE_DETECTED', { cycle: 'no-array' }),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_TEST_EVIDENCE_REQUIRED', { acceptanceCriteria: 7 }),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_BUG_COVERAGE_DECLARATION_REQUIRED', {
        missing: null,
      }),
    ).resolves.toEqual([])
  })

  it('条目级劣形：unmet 缺字段的条目被守卫跳过，不产 undefined 行', async () => {
    await expect(
      malformedProbe('ERR_DEPENDENCIES_UNMET', {
        unmet: [{ slug: 'alpha' }, { slug: 'beta', localId: 'T2' }, 'junk'],
      }),
    ).resolves.toEqual([])
  })

  it('结构字段类型劣形 → 该段省略，不抛新错', async () => {
    await expect(
      malformedProbe('ERR_SUSPECTED_MOVE', {
        existingDir: 1,
        derivedDir: {},
        guidance: true,
      }),
    ).resolves.toEqual([])
    await expect(
      malformedProbe('ERR_BUG_COVERAGE_ANCHOR_INVALID', {
        anchor: [],
        resolved: 9,
      }),
    ).resolves.toEqual([])
  })

  it('劣形 data 全程零抛错（对所有码探测一遍）', async () => {
    const codes = [
      'ERR_DEPENDENCIES_UNMET',
      'ERR_CYCLE_DETECTED',
      'ERR_TEST_EVIDENCE_REQUIRED',
      'ERR_SUSPECTED_MOVE',
      'ERR_SPAWN_FAILED',
      'ERR_BUG_COVERAGE_DECLARATION_REQUIRED',
      'ERR_BUG_COVERAGE_ANCHOR_INVALID',
    ] as const
    for (const code of codes) {
      await malformedProbe(code, { unmet: {}, cycle: 0, missing: 'x' })
      await expect(malformedProbe(code, 'junk')).resolves.toEqual([])
    }
  })
})

describe('非 typed error 的抛出行为（fail-loud）', () => {
  it('errorCodeOf 对无 code / 码不在册的对象得 undefined', () => {
    expect(errorCodeOf(new Error('plain'))).toBeUndefined()
    expect(errorCodeOf({ code: 'NOT_A_REGISTERED_CODE' })).toBeUndefined()
    expect(errorCodeOf(null)).toBeUndefined()
    expect(errorCodeOf('string')).toBeUndefined()
  })

  it('callToolFace 对非 typed error 原样重抛', async () => {
    const plain = new Error('assembly bug')
    await expect(callToolFace(() => Promise.reject(plain))).rejects.toBe(plain)
  })

  it('callToolFace 对 typed error 转失败 DTO 并回调 onTypedError 一次', async () => {
    const seen: string[] = []
    const result = await callToolFace(
      () => Promise.reject(typedError('ERR_TASK_NOT_FOUND')),
      (failure) => {
        seen.push(failure.code)
      },
    )
    expect(result).toMatchObject({ ok: false, code: 'ERR_TASK_NOT_FOUND' })
    expect(seen).toEqual(['ERR_TASK_NOT_FOUND'])
  })
})
