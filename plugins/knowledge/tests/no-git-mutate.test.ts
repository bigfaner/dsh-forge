// knowledge-worktree-multi-checkout「钉住 knowledge 源码零 git 变更调用」：
// knowledge 源码（host/shared/ui 非测试 .ts）零 git 变更子进程调用（commit、checkout、
// restore、clean、stash）——git status 只读探针（覆写保护缝）不在禁列。既有唯一 git
// 调用点 = host/service/write.ts probeGitStatus（spawnSync git status --porcelain）。
// 机械自证形态沿用 tests/boundaries.test.ts：全量走源码树、逐文件正则钉死。
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const PKG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

// 禁列的 git 变更子命令（AC 载明五项）
const FORBIDDEN_GIT_SUBCOMMANDS = [
  'commit',
  'checkout',
  'restore',
  'clean',
  'stash',
] as const

// 子进程调用形态：spawn/spawnSync/spawnDetached/spawnDetachedSync/exec/execSync/execFile/execFileSync
// 首实参 'git'；后续 git 变更子命令字面（注释/字符串文案中提及不计——只钉调用面）。
const gitCallRe =
  /(?:spawn(?:Detached)?(?:Sync)?|exec(?:Sync)?|execFile(?:Sync)?)\s*\(\s*['"`]git['"`]/g

describe('钉住 knowledge 源码零 git 变更子进程调用', () => {
  it('host/shared/ui 非测试源零 git 变更调用（commit/checkout/restore/clean/stash）；git status 只读探针不在禁列', () => {
    const files: string[] = []
    const walk = (dir: string): void => {
      let ents
      try {
        ents = readdirSync(dir, { withFileTypes: true })
      } catch {
        return // 目录缺席（如 ui 未生成）跳过
      }
      for (const ent of ents) {
        const p = join(dir, ent.name)
        if (ent.isDirectory()) walk(p)
        else if (ent.name.endsWith('.ts') && !ent.name.endsWith('.test.ts'))
          files.push(p)
      }
    }
    for (const sub of ['host', 'shared', 'ui']) walk(join(PKG_DIR, sub))
    expect(files.length).toBeGreaterThan(0)

    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      // 先钉调用面：凡 git 子进程调用点，逐点核对其 args 不含禁列子命令
      for (const m of src.matchAll(gitCallRe)) {
        const tail = src.slice(m.index)
        // 截到该语句末尾（分号 / 换行），检查禁列子命令是否出现在 git 调用实参里
        const stmt = tail.slice(0, tail.search(/[;\n]/))
        const called = FORBIDDEN_GIT_SUBCOMMANDS.filter((sub) =>
          stmt.includes(`'${sub}'`),
        )
        expect(
          called,
          `${f}：git 子进程调用不得使用变更子命令（发现 ${called.join(',')}）`,
        ).toEqual([])
      }
      // 再钉反面：若未来新增 git 变更调用形态（模板串/变量转发）——至少字面量
      // `'git'` + 变更子命令组合被上面的调用面正则覆盖；此处兜底钉住源码中
      // 不得出现 git 变更子命令的 spawn 字面组合（双引号形态）
      for (const sub of FORBIDDEN_GIT_SUBCOMMANDS) {
        expect(src, `${f} 不得含 "${sub}" git 调用字面`).not.toMatch(
          new RegExp(`['"\`]git['"\`]\\s*,\\s*\\[[^\\]]*['"\`]${sub}['"\`]`),
        )
      }
    }
  })
})
