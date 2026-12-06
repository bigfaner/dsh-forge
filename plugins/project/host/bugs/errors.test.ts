// bug 0880892f pin——插件侧 bugs 域 typed error code 字面量必须全部登记于
// lib/api errors.ts ERROR_CODES 单源（头注自述锚定该单源；缺登记即 RPC 边界
// 判型不入带内信封）。三向断言：码集零重复、逐一在场（少登记或多一个未登记码均红）。
import { describe, expect, it } from 'vitest'
import { ERROR_CODES } from '@dsh-forge/lib-api/errors'
import {
  BugAlreadyResolvedError,
  BugCloseKindRequiredError,
  BugDuplicateOfInvalidError,
  BugNotFoundError,
  BugProjectKeyRequiredError,
  BugRecurrenceCycleError,
  BugRecurrenceDanglingError,
  BugRecurrenceInvalidError,
  BugSummaryTooLongError,
  BugCoverageDeclarationRequiredError,
  CommitHashRequiredError,
  ReasonRequiredError,
} from './errors.js'

/** 插件侧 bugs 域 typed error 全量 code 集（逐类实例化取样） */
function pluginBugErrorCodes(): string[] {
  return [
    new ReasonRequiredError({ verb: 'resolveBug' }).code,
    new BugNotFoundError({ projectId: 'p', bugId: 'b' }).code,
    new BugSummaryTooLongError({ summary: 's', max: 50 }).code,
    new BugAlreadyResolvedError({ projectId: 'p', bugId: 'b', current: 'open' })
      .code,
    new CommitHashRequiredError({ bugId: 'b' }).code,
    new BugRecurrenceInvalidError({ recurrenceOf: 'x' }).code,
    new BugRecurrenceDanglingError({ recurrenceOf: 'x' }).code,
    new BugRecurrenceCycleError({ bugId: 'b', recurrenceOf: 'x' }).code,
    new BugCloseKindRequiredError({ closeKind: 'x' }).code,
    new BugDuplicateOfInvalidError({ duplicateOf: 'x', reason: 'missing' })
      .code,
    new BugProjectKeyRequiredError({ projectId: 'p' }).code,
    new BugCoverageDeclarationRequiredError({
      bugId: 'b',
      missing: ['declaration'],
    }).code,
  ]
}

describe('bugs 域错误码锚定 lib/api ERROR_CODES 单源（bug 0880892f pin）', () => {
  it('插件侧全量 bug 错误码逐一登记于 ERROR_CODES（零重复；缺席/多出未登记码即红）', () => {
    const codes = pluginBugErrorCodes()
    expect(new Set(codes).size).toBe(codes.length)
    const registered = ERROR_CODES as readonly string[]
    for (const code of codes) {
      expect(registered, `${code} 未登记于 lib/api ERROR_CODES 单源`).toContain(
        code,
      )
    }
  })
})
