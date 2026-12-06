// AGENTS §1.8 文本 pin —— 插件真机验证方式（官方宿主安装通道）的关键纪律句留在正本。
// 权威来源：AGENTS.md §1.8。只 pin 文本形态（机械守卫），不测行为。
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const agents = read('AGENTS.md')

const section = (name: string, text: string): string => {
  const start = text.indexOf(`### ${name}`)
  if (start < 0) throw new Error(`AGENTS.md 缺少 ${name} 段`)
  const next = text.indexOf('### ', start + 1)
  return text.slice(start, next < 0 ? text.length : next)
}

const s18 = section('1.8', agents)

describe('AGENTS §1.8 插件真机验证方式文本 pin', () => {
  it('第 2 条：e2e 与真机取证一律走经本工具起的 dsh web', () => {
    expect(s18).toContain('一律走经本工具起的 dsh web')
    expect(s18).toContain('scripts/test-host.mjs')
  })

  it('第 4 条：测试宿主隔离数据目录（DSH_HOME），每个 worktree 只起一个', () => {
    expect(s18).toContain('每个 worktree 只起一个')
    expect(s18).toContain('DSH_HOME')
  })

  it('第 5 条：`.forge/tmp/test-host/` 子树豁免于「用完即清」', () => {
    expect(s18).toContain('豁免于「用完即清」')
    expect(s18).toContain('.forge/tmp/test-host/')
  })
})

describe('AGENTS §1.8 执行面副 pin', () => {
  it('package.json scripts 含 test:test-host（真机测试入口入跑批脚本）', () => {
    const scripts = (
      JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    ).scripts
    expect(scripts['test:test-host']).toContain('test-host')
  })

  it('tests/tsconfig.json files 含 ../scripts/test-host.mjs（脚本入测试类型门）', () => {
    const tsconfig = JSON.parse(read('tests/tsconfig.json')) as {
      files?: string[]
    }
    expect(tsconfig.files).toContain('../scripts/test-host.mjs')
  })

  it('scripts/test-host.mjs 首行为 // @ts-check（类型检查的真正开关）', () => {
    // tests/tsconfig.json 的 compilerOptions 是 allowJs: true、checkJs: false（不整目录检查 JS）；
    // 该文件受检全靠首行的逐文件指令。指令被删则类型门对该文件静默失效而 lint 照样绿——
    // 收口评审曾因只看 checkJs: false 误判「未生效」，故以 pin 钉住开关本体。
    const firstLine = read('scripts/test-host.mjs').split(/\r?\n/)[0] ?? ''
    expect(firstLine.trim()).toBe('// @ts-check')
  })
})
