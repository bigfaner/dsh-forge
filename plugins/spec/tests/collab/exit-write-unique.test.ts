// 单测 —— exit_spec 退出写入唯一性（spec-review-and-design 5.5）：
//   1. 结构 pin：host/collab 下写入 active=false 事件的调用点唯一，位于退出写入函数 recordSpecExit；
//      工具面（tools/exit-spec.ts）不自拼退出载荷，只经 recordSpecExit 落事件。
//   2. 描述契约：exit_spec 描述写明仅协作状态下使用。
//   3. 行为：recordSpecExit 立即/挂起两支均落 active=false 状态（复用写入时点单源）。
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  PendingSpecIntents,
  recordSpecExit,
  type ForgeSpecEventSink,
  type SpecIntentDeps,
} from '../../host/collab/pending.js'
import {
  FORGE_SPEC_EVENT_TYPE,
  type ForgeSpecState,
} from '../../host/collab/projection.js'
import type { Session } from '@deepseek-ai/dsh-session'
import { sessionOf, turnBoundaryFace } from '../support/index.js'
import { createExitSpecTool } from '../../host/tools/exit-spec.js'

/** host/collab 目录源文件清单（结构 pin 扫描面 = 单目录，不做仓库级扫描）。 */
const here = dirname(fileURLToPath(import.meta.url))
const collabDir = join(here, '../../host/collab')
const collabSources = readdirSync(collabDir)
  .filter((f) => f.endsWith('.ts'))
  .map((f) => ({ file: f, text: readFileSync(join(collabDir, f), 'utf8') }))

/** 退出事件写入调用形态：recordSpecIntent(...) 携带 active=false 载荷。 */
const EXIT_WRITE_CALL =
  /recordSpecIntent\((?![^)]*\brecordSpecExit)[^;]*active:\s*false/

describe('结构 pin：active=false 写入调用点唯一', () => {
  it('host/collab 下恰有一处 active=false 写入调用，且位于退出写入函数 recordSpecExit 内', () => {
    const hits = collabSources.flatMap(({ file, text }) =>
      text
        .split('\n')
        .flatMap((lineText, i) =>
          EXIT_WRITE_CALL.test(lineText)
            ? [{ file, line: i + 1, lineText }]
            : [],
        ),
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]?.file).toBe('pending.ts')
    // 该调用落在 recordSpecExit 函数体内（函数声明在调用行之前）
    const text = collabSources.find((s) => s.file === 'pending.ts')!.text
    const fnAt = text.indexOf('export function recordSpecExit')
    expect(fnAt).toBeGreaterThan(-1)
    expect(text.indexOf(hits[0]?.lineText ?? '', fnAt)).toBeGreaterThan(-1)
  })

  it('工具面 exit-spec.ts 不自拼退出载荷：无 active=false 事件写入调用，退出经 recordSpecExit', () => {
    const toolText = readFileSync(
      join(here, '../../host/tools/exit-spec.ts'),
      'utf8',
    )
    expect(EXIT_WRITE_CALL.test(toolText)).toBe(false)
    expect(toolText).toMatch(/recordSpecExit\(/)
  })
})

describe('描述契约：exit_spec 描述写明仅协作状态下使用', () => {
  it('工具 description 含「仅协作状态激活时可用」语义', () => {
    const { deps } = assemble(null)
    const tool = createExitSpecTool({
      loggedOf: () => ({ active: false, slug: null }),
      intent: deps,
    })
    expect(tool.description).toMatch(
      /Only usable while the spec state is active/,
    )
  })
})

describe('行为：recordSpecExit 落 active=false 退出状态', () => {
  it('无开启回合：立即写入 active=false 事件，applies = now', () => {
    const { deps, sink } = assemble(null)
    const result = recordSpecExit(deps, sessionOf())
    expect(result.applies).toBe('now')
    expect(sink.appended).toEqual([{ active: false, slug: null, stage: null }])
  })

  it('有开启回合：记挂起 active=false 意图，applies = next-step，零日志写入', () => {
    const { deps, sink } = assemble(3)
    const session = sessionOf()
    const result = recordSpecExit(deps, session)
    expect(result.applies).toBe('next-step')
    expect(sink.appended).toEqual([])
    expect(deps.pending.get(session)).toEqual({ active: false, slug: null })
  })
})

// ---- 测试组合根（替身日志 + 替身回合边界 + 单槽挂起）----

class FakeSink implements ForgeSpecEventSink {
  readonly appended: ForgeSpecState[] = []
  append(
    _session: Session,
    type: typeof FORGE_SPEC_EVENT_TYPE,
    data: ForgeSpecState,
  ): void {
    expect(type).toBe('forge/spec')
    this.appended.push(data)
  }
}

const assemble = (
  openTurnStartSeq: number | null,
): { deps: SpecIntentDeps; sink: FakeSink } => {
  const sink = new FakeSink()
  return {
    deps: {
      sink,
      agentsOf: () => turnBoundaryFace(openTurnStartSeq),
      pending: new PendingSpecIntents(),
    },
    sink,
  }
}
