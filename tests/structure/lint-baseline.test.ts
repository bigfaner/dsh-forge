// lint-baseline 比对逻辑的单元测试（临时目录上跑，不碰真实仓库树），
// 末组为真实仓库根的只读核对——第二入口（spec §2.5「核对用例自身受保护」）：
// 基线文件（lints/lint-baseline.json）由后续任务建立，本卡时点该用例允许红，建立后转绿。
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BASELINE_REL,
  compareBaseline,
  enumerateProtectedFiles,
  findMissingApprovals,
  hashAll,
  hashFile,
  loadBaseline,
  runCheck,
  updateBaseline,
} from '../../lints/lint-baseline.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

type Approval = { question: string; answer: string; date: string }
type BaselineEntry = { sha256?: string; approved?: Approval | undefined }

const APPROVED: Approval = { question: 'q?', answer: 'a', date: '2026-12-07' }
const FILE_SET = {
  'lints/a.mjs': 'export const a = 1\n',
  'lints/b.mjs': 'export const b = 2\n',
  'tests/structure/lint-baseline-a.test.ts': 'it("a", () => {})\n',
  'prettier.config.mjs': 'export default {}\n',
}

/** 在临时目录上构造一个带完整基线的仓库根，返回根路径 */
function makeProtectedRoot(extraFiles = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lint-baseline-test-'))
  writeRootFiles(root, { ...FILE_SET, ...extraFiles })
  writeBaseline(root)
  return root
}

function writeRootFiles(root: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), content, 'utf8')
  }
}

/** 按磁盘现状对给定文件集生成基线（缺省全部带齐全批准复述） */
function writeBaseline(
  root: string,
  files: Record<string, string> = FILE_SET,
  entryOverride: Record<string, BaselineEntry> = {},
) {
  const entries: Record<string, BaselineEntry> = {}
  for (const rel of Object.keys(files)) {
    entries[rel] = {
      sha256: hashFile(join(root, rel)),
      approved: { ...APPROVED },
      ...entryOverride[rel],
    }
  }
  writeFileSync(
    join(root, BASELINE_REL),
    JSON.stringify({ version: 1, files: entries }),
    'utf8',
  )
}

const roots: string[] = []
function tracked(root: string): string {
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

describe('受保护文件枚举（spec §2.2 规则表）', () => {
  it('lints/ 平铺一层 *.mjs 全收，.json 与子目录不收', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, {
      'lints/x.mjs': 'x',
      'lints/x.baseline.json': '{}',
      'lints/sub/y.mjs': 'y',
    })
    expect(enumerateProtectedFiles(root)).toEqual(['lints/x.mjs'])
  })

  it('tests/structure/ 只收 lint-baseline*.test.ts', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, {
      'tests/structure/lint-baseline-x.test.ts': 'x',
      'tests/structure/other.test.ts': 'x',
      'tests/structure/lint-baseline-x.ts': 'x',
    })
    expect(enumerateProtectedFiles(root)).toEqual([
      'tests/structure/lint-baseline-x.test.ts',
    ])
  })

  it('仓库根按六种形态收，不匹配的文件名不收', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, {
      'oxlint.config.ts': 'x',
      'prettier.config.mjs': 'x',
      '.prettierrc.json': 'x',
      'eslint.config.js': 'x',
      '.oxlintrc.json': 'x',
      '.prettierignore': 'x',
      'package.json': 'x',
      'oxlint.config': 'x',
      notprettierrc: 'x',
    })
    expect(enumerateProtectedFiles(root)).toEqual([
      '.oxlintrc.json',
      '.prettierignore',
      '.prettierrc.json',
      'eslint.config.js',
      'oxlint.config.ts',
      'prettier.config.mjs',
    ])
  })

  it('结果排序且为 POSIX 相对键', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, { 'lints/z.mjs': 'x', 'lints/a.mjs': 'x' })
    expect(enumerateProtectedFiles(root)).toEqual([
      'lints/a.mjs',
      'lints/z.mjs',
    ])
  })
})

describe('哈希', () => {
  it('内容变化即哈希变化；文件删除收入 missing', () => {
    const root = tracked(makeProtectedRoot())
    const before = hashFile(join(root, 'lints/a.mjs'))
    writeFileSync(join(root, 'lints/a.mjs'), 'export const a = 0\n', 'utf8')
    expect(hashFile(join(root, 'lints/a.mjs'))).not.toBe(before)
    const { hashes, missing } = hashAll(root, [
      'lints/a.mjs',
      'lints/ghost.mjs',
    ])
    expect(missing).toEqual(['lints/ghost.mjs'])
    expect(hashes.has('lints/a.mjs')).toBe(true)
  })

  it('哈希比对：内容一致零差异，篡改即 mismatched', () => {
    const root = tracked(makeProtectedRoot())
    const { hashes } = hashAll(root, Object.keys(FILE_SET))
    expect(compareBaseline(loadBaseline(root).files, hashes)).toEqual({
      added: [],
      removed: [],
      mismatched: [],
    })
    writeFileSync(join(root, 'lints/b.mjs'), 'export const b = 999\n', 'utf8')
    const tampered = hashAll(root, Object.keys(FILE_SET)).hashes
    expect(
      compareBaseline(loadBaseline(root).files, tampered).mismatched,
    ).toEqual(['lints/b.mjs'])
  })
})

describe('集合差：磁盘多出即新增、基线多出即删除', () => {
  it('未登记的 lints/*.mjs 判新增', () => {
    const root = tracked(makeProtectedRoot({ 'lints/new.mjs': 'x' }))
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.added).toEqual(['lints/new.mjs'])
  })

  it('未登记的 tests/structure/lint-baseline*.test.ts 判新增', () => {
    const root = tracked(
      makeProtectedRoot({ 'tests/structure/lint-baseline-new.test.ts': 'x' }),
    )
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.added).toEqual(['tests/structure/lint-baseline-new.test.ts'])
  })

  it('未登记的根配置（按形态命中）判新增', () => {
    const root = tracked(makeProtectedRoot({ '.oxlintrc.json': 'x' }))
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.added).toEqual(['.oxlintrc.json'])
  })

  it('基线登记而磁盘不存在的文件判删除并红', () => {
    const root = tracked(makeProtectedRoot())
    rmSync(join(root, 'lints/a.mjs'))
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.removed).toEqual(['lints/a.mjs'])
  })
})

describe('批准复述三字段', () => {
  it('approved 缺失或 question/answer/date 任一为空即命中', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, FILE_SET)
    writeBaseline(root, FILE_SET, {
      'lints/a.mjs': { approved: undefined },
      'lints/b.mjs': { approved: { ...APPROVED, answer: '' } },
      'prettier.config.mjs': { approved: { ...APPROVED, date: '' } },
    })
    expect(findMissingApprovals(loadBaseline(root))).toEqual([
      'lints/a.mjs',
      'lints/b.mjs',
      'prettier.config.mjs',
    ])
    expect(runCheck(root).ok).toBe(false)
  })

  it('复述齐全不命中且整体绿', () => {
    const root = tracked(makeProtectedRoot())
    expect(findMissingApprovals(loadBaseline(root))).toEqual([])
    expect(runCheck(root).ok).toBe(true)
  })
})

describe('基线文件缺失 / 不可解析 / version 门', () => {
  it('基线文件缺失即红', () => {
    const root = tracked(mkdtempSync(join(tmpdir(), 'lint-baseline-test-')))
    writeRootFiles(root, FILE_SET)
    expect(() => loadBaseline(root)).toThrow()
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.error).toContain('基线不可用')
  })

  it('基线不可解析（截断 JSON）即抛即红', () => {
    const root = tracked(makeProtectedRoot())
    writeFileSync(
      join(root, BASELINE_REL),
      '{ "version": 1, "files": {',
      'utf8',
    )
    expect(() => loadBaseline(root)).toThrow()
    expect(runCheck(root).ok).toBe(false)
  })

  it('version 不等于 1 即红；version = 1 放行', () => {
    const root = tracked(makeProtectedRoot())
    const raw = readFileSync(join(root, BASELINE_REL), 'utf8')
    writeFileSync(
      join(root, BASELINE_REL),
      raw.replace('"version":1', '"version":2'),
      'utf8',
    )
    const r = runCheck(root)
    expect(r.ok).toBe(false)
    expect(r.error).toContain('version')
    writeFileSync(join(root, BASELINE_REL), raw, 'utf8')
    expect(runCheck(root).ok).toBe(true)
  })
})

describe('--update 复述门', () => {
  it('新增或哈希变化的条目缺复述即拒绝且不写盘', () => {
    const root = tracked(makeProtectedRoot({ 'lints/new.mjs': 'x' }))
    const before = readFileSync(join(root, BASELINE_REL), 'utf8')
    const r = updateBaseline(root, [])
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('lints/new.mjs')
    expect(readFileSync(join(root, BASELINE_REL), 'utf8')).toBe(before)
  })

  it('复述字段为空串同样拒绝', () => {
    const root = tracked(makeProtectedRoot({ 'lints/new.mjs': 'x' }))
    const r = updateBaseline(root, [
      { file: 'lints/new.mjs', question: 'q?', answer: ' ' },
    ])
    expect(r.ok).toBe(false)
  })

  it('复述齐全即写入：新条目带三字段，未变化条目原样保留', () => {
    const root = tracked(makeProtectedRoot({ 'lints/new.mjs': 'x' }))
    const r = updateBaseline(root, [
      { file: 'lints/new.mjs', question: '为何新增？', answer: '已批准' },
    ])
    expect(r.ok).toBe(true)
    const baseline = loadBaseline(root)
    expect(baseline.files['lints/new.mjs'].approved).toMatchObject({
      question: '为何新增？',
      answer: '已批准',
    })
    expect(baseline.files['lints/new.mjs'].approved.date).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )
    expect(baseline.files['lints/a.mjs'].approved).toEqual(APPROVED)
    expect(runCheck(root).ok).toBe(true)
  })

  it('复述指向未变化文件即拒绝（防拼错被静默忽略）', () => {
    const root = tracked(makeProtectedRoot())
    const r = updateBaseline(root, [
      { file: 'lints/a.mjs', question: 'q', answer: 'a' },
    ])
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('未变化')
  })
})

describe('真实仓库根核对（只读第二入口）', () => {
  // 基线文件由后续任务建立；本卡时点允许红，建立后本用例转绿。
  it('真实仓库根比对通过', () => {
    expect(runCheck(REPO_ROOT).ok).toBe(true)
  })
})
