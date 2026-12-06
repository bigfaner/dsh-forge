// debtSpecViolationsOf 纯校验函数单测（loop-mechanics-followups §一）：分隔符归一、
// slug 按段全等（子串不命中）、存在性经注入 exists 指向临时目录、收集制不短路。
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { debtSpecViolationsOf } from '../../host/domain/tasks/evidence-debt-files.js'

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'debt-specs-'))
})

const specFileOf = (...segments: string[]): string => {
  const abs = join(root, ...segments)
  mkdirSync(join(abs, '..'), { recursive: true })
  writeFileSync(abs, '')
  return abs
}

describe('debtSpecViolationsOf', () => {
  it('文件存在且含 slug 段 → 零违规', () => {
    specFileOf('e2e', 'specs', 'feat-x', 'race-window.spec.ts')
    expect(
      debtSpecViolationsOf({
        specs: ['e2e/specs/feat-x/race-window.spec.ts'],
        slug: 'feat-x',
        root,
        exists: existsSync,
      }),
    ).toEqual([])
  })

  it('文件不存在 → missing；反斜杠分隔符先归一为 / 再判定', () => {
    const violations = debtSpecViolationsOf({
      specs: ['e2e\\specs\\missing.spec.ts'],
      slug: 'feat-x',
      root,
      exists: existsSync,
    })
    expect(violations).toEqual([
      {
        spec: 'e2e/specs/missing.spec.ts',
        reasons: ['missing', 'slug-segment-miss'],
      },
    ])
  })

  it('AC 一.3：路径段只是包含 slug 子串时判为未命中，不做子串匹配', () => {
    specFileOf('e2e', 'specs', 'feat-x-suffix', 'race-window.spec.ts')
    const violations = debtSpecViolationsOf({
      specs: ['e2e/specs/feat-x-suffix/race-window.spec.ts'],
      slug: 'feat-x',
      root,
      exists: existsSync,
    })
    expect(violations).toEqual([
      {
        spec: 'e2e/specs/feat-x-suffix/race-window.spec.ts',
        reasons: ['slug-segment-miss'],
      },
    ])
  })

  it('AC 一.4 收集制不短路：两文件各因一项不过时逐文件报齐，顺序对应 specs', () => {
    specFileOf('e2e', 'specs', 'other', 'mismatch.spec.ts')
    const violations = debtSpecViolationsOf({
      specs: ['e2e/specs/gone.spec.ts', 'e2e/specs/other/mismatch.spec.ts'],
      slug: 'feat-x',
      root,
      exists: existsSync,
    })
    expect(violations).toEqual([
      {
        spec: 'e2e/specs/gone.spec.ts',
        reasons: ['missing', 'slug-segment-miss'],
      },
      {
        spec: 'e2e/specs/other/mismatch.spec.ts',
        reasons: ['slug-segment-miss'],
      },
    ])
  })

  it('不读文件内容：exists 收到的是 join(root, 归一路径) 的绝对路径', () => {
    const seen: string[] = []
    debtSpecViolationsOf({
      specs: ['e2e\\specs\\a.spec.ts'],
      slug: 'feat-x',
      root,
      exists: (p) => {
        seen.push(p)
        return true
      },
    })
    expect(seen).toEqual([join(root, 'e2e', 'specs', 'a.spec.ts')])
  })
})
