// writeBaselineGuarded（三条 lint 的 --write-baseline 共用写入口）分支单测：
// 临时目录上跑，不碰真实仓库树。覆盖 bug 3fd6561d 教训——写入口的两条允许分支
// （基线不存在整体写入 / 新计数均不高于既有基线写入）与两条拒绝分支
// （任一条目超基线拒整体写 / 既有基线不可解析拒写不覆盖）都要有可运行的证据。
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeBaselineGuarded } from '../../lints/lint-comment-density.mjs'

const roots: string[] = []
function tracked(): string {
  const root = mkdtempSync(join(tmpdir(), 'lint-count-baseline-test-'))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

const COMMENT = '单测注释头'
const mapOf = (entries: Record<string, number>) =>
  new Map(Object.entries(entries))

describe('writeBaselineGuarded 允许分支', () => {
  it('基线文件不存在 → 整体写入：条目按比较键排序、零计数条目不入基线', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    const n = writeBaselineGuarded(
      mapOf({ 'b/x.ts': 2, 'a/x.ts': 1, 'c/x.ts': 0 }),
      file,
      COMMENT,
    )
    expect(n).toBe(2)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      comment: COMMENT,
      files: { 'a/x.ts': 1, 'b/x.ts': 2 },
    })
  })

  it('新计数均不高于既有基线 → 写入：等于基线的条目放行、新文件计数 0 也可写', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    writeBaselineGuarded(mapOf({ 'a/x.ts': 3, 'b/x.ts': 1 }), file, COMMENT)
    const n = writeBaselineGuarded(
      mapOf({ 'a/x.ts': 3, 'b/x.ts': 0, 'c/new.ts': 0 }),
      file,
      COMMENT,
    )
    expect(n).toBe(1)
    expect(JSON.parse(readFileSync(file, 'utf8')).files).toEqual({
      'a/x.ts': 3,
    })
  })
})

describe('writeBaselineGuarded 拒绝分支', () => {
  it('任一条目新计数高于既有基线 → 拒绝整体写入，既有文件逐字不变', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    writeBaselineGuarded(mapOf({ 'a/x.ts': 2, 'b/x.ts': 4 }), file, COMMENT)
    const before = readFileSync(file, 'utf8')
    expect(() =>
      writeBaselineGuarded(mapOf({ 'a/x.ts': 3, 'b/x.ts': 4 }), file, COMMENT),
    ).toThrow(/只减不增.*a\/x\.ts/s)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('既有基线无法解析 → 拒写且不得覆盖（bug 9d91a397 同类风险护栏）', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    const corrupted = '{ "comment": "broken", "files": {'
    writeFileSync(file, corrupted, 'utf8')
    expect(() =>
      writeBaselineGuarded(mapOf({ 'a/x.ts': 1 }), file, COMMENT),
    ).toThrow(/无法解析，拒写不覆盖/)
    expect(readFileSync(file, 'utf8')).toBe(corrupted)
    expect(existsSync(file)).toBe(true)
  })
})

describe('writeBaselineGuarded allowNewPaths 回调（移动/拆分放行，bug 88d4a2e5）', () => {
  it('回调放行 → 允许整体写入：既有条目缩减 + 新路径入库，不再误拒合规拆分', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    writeBaselineGuarded(mapOf({ 'a/old.ts': 3 }), file, COMMENT)
    // 拆分形态：old.ts 缩到 1、新路径 new.ts 占 2——默认严格语义必拒，回调放行后写入
    const n = writeBaselineGuarded(
      mapOf({ 'a/old.ts': 1, 'a/new.ts': 2 }),
      file,
      COMMENT,
      { allowNewPaths: () => true },
    )
    expect(n).toBe(2)
    expect(JSON.parse(readFileSync(file, 'utf8')).files).toEqual({
      'a/new.ts': 2,
      'a/old.ts': 1,
    })
  })

  it('回调拒绝 → 拒绝整体写入，既有文件逐字不变（超释放量分支）', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    writeBaselineGuarded(mapOf({ 'a/old.ts': 1 }), file, COMMENT)
    const before = readFileSync(file, 'utf8')
    expect(() =>
      writeBaselineGuarded(
        mapOf({ 'a/old.ts': 1, 'a/new.ts': 5 }),
        file,
        COMMENT,
        {
          allowNewPaths: () => false,
        },
      ),
    ).toThrow(/只减不增.*a\/new\.ts/s)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('默认严格语义不变：不传回调时任何非零新路径仍拒写', () => {
    const root = tracked()
    const file = join(root, 'baseline.json')
    writeBaselineGuarded(mapOf({ 'a/old.ts': 1 }), file, COMMENT)
    expect(() =>
      writeBaselineGuarded(
        mapOf({ 'a/old.ts': 1, 'a/new.ts': 1 }),
        file,
        COMMENT,
      ),
    ).toThrow(/只减不增.*a\/new\.ts/s)
  })
})
