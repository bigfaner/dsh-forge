// 结构 pin（goal-auto-confirm-on-retro-done 任务 4）：检查点域服务对 forge/retro-done
// 零感知——事件常量与 emit 帮助函数只落在 lib/api 单源，task-loop host 侧在缺省接线层
// （host/index.ts）组合，检查点域服务（host/domain/checkpoints/service.ts）不引用这些
// 标识符。按标识符整词匹配（\b 边界），不按 retro-done 子串匹配——该文件本就含
// retro-done 标记字面量（检查点 mark 词汇与写点通报），子串匹配恒红。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SERVICE_FILE = fileURLToPath(
  new URL('../../host/domain/checkpoints/service.ts', import.meta.url),
)

/** 禁入标识符（整词匹配）：lib/api 单源的事件常量与 emit 帮助函数名。 */
const FORBIDDEN_IDENTIFIERS = [
  'FORGE_RETRO_DONE',
  'emitForgeRetroDone',
] as const

describe('检查点域服务对 forge/retro-done 零感知（结构 pin）', () => {
  it('host/domain/checkpoints/service.ts 源码不含 FORGE_RETRO_DONE / emitForgeRetroDone 标识符（\\b 整词）', () => {
    const source = readFileSync(SERVICE_FILE, 'utf8')
    const offenders = FORBIDDEN_IDENTIFIERS.filter((id) =>
      new RegExp(`\\b${id}\\b`).test(source),
    )
    expect(offenders).toEqual([])
  })
})

// 结构 pin 第二段（goal-auto-confirm-on-retro-done 任务 13，AC 3.10）：循环结束指引
// 及其两份夹具 expect 文件全文零 ask_user_question——收口第③段呈报经 query_spec 读
// Goal 状态与复核结论，不以提问工具等待确认。
const PROMPT_FILES = [
  '../../prompts/loop-finished-all.md',
  '../../tests/fixtures/prompts/loop-finished-all.expect.md',
  '../../tests/fixtures/prompts/loop-finished-all-experts-absent.expect.md',
] as const

describe('循环结束指引与夹具零 ask_user_question（结构 pin）', () => {
  it.each(PROMPT_FILES)('%s 不含 ask_user_question', (relativePath) => {
    const text = readFileSync(
      fileURLToPath(new URL(relativePath, import.meta.url)),
      'utf8',
    )
    expect(text).not.toContain('ask_user_question')
  })
})
