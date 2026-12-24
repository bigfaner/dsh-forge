// G1 pin（forge-dirs-unification 3.7 改写）：旧包（packages/plugin-forge /
// plugin-forge-spec）已从根 tsconfig references 与 vitest 配置摘出——本 pin 改钉
// 新包（plugins/project）的 tool 注册面：forge_dirs / forge_resolve_path 双只读
// 查询工具的常量面与装配面代码审计。
// Hard Rule：pin = 机械断言（代码审计/枚举）——本文件扫描源码文本与常量面，不做行为装配
// （行为面在 plugins/project 的单测临时 runtime 装配——两池互不替代）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT } from './pins.js'

const FORGE_PATHS_FILE = join(ROOT, 'plugins/project/host/tools/forge-paths.ts')
// 装配根拆分后双工具注册行落在 surface-tools 装配段（index.ts 只留分阶段调用）
const SURFACE_TOOLS_FILE = join(
  ROOT,
  'plugins/project/host/assembly/surface-tools.ts',
)

describe('pin：project 包 tool 面（forge_dirs / forge_resolve_path 双只读查询工具）', () => {
  const forgePaths = readFileSync(FORGE_PATHS_FILE, 'utf8')

  it('常量面 = 两员：forge_dirs 与 forge_resolve_path（`const *_TOOL = <名>` 单源）', () => {
    // 引号无关匹配（prettier 重排不敏感——只钉常量字面语义，不钉引号排版）
    expect(forgePaths).toMatch(/const DIRS_TOOL\s*=\s*['"]forge_dirs['"]/)
    expect(forgePaths).toMatch(
      /const RESOLVE_TOOL\s*=\s*['"]forge_resolve_path['"]/,
    )
  })

  it('缺席面（旧包退役名）：tool 常量与注册面均不含旧名', () => {
    const absent = [
      'claimTask',
      'spawnWorker',
      'transitionTask',
      'setProposalMode',
    ] as const
    for (const name of absent) {
      expect(forgePaths, `forge-paths.ts 不应含旧名 ${name}`).not.toContain(
        `'${name}'`,
      )
    }
  })

  it('装配面：host 装配段 surface-tools.ts 经 registerForgePathsTools 注册（forge-dirs-unification §2.3 双工具挂载缝）', () => {
    const surfaceTools = readFileSync(SURFACE_TOOLS_FILE, 'utf8')
    expect(surfaceTools).toContain('registerForgePathsTools(')
    expect(surfaceTools).toContain("from '../tools/forge-paths.js'")
  })
})
