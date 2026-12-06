// cheapGenerationGate 收窄透传单元测试（bug 7a8e2eab F1——B 簇 5 例假红钉子）：
// 底层 generationDriftViolations（scripts/test-host.mjs——测试侧不改动）恒查全五件；
// cheapGenerationGate 须把调用侧 pkgs 收窄语义落到违例过滤——单装一件时未装四件物理缺席，
// 不得报「冷启动解析缺席」。夹具 = 临时 node_modules 只装 @dsh-forge/project 一件
// （manifest 版本 + exports["./client"] 代际戳均取仓内源真值）。
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { cheapGenerationGate } from './support.js'
import { generationMarker } from '../../../scripts/test-host.mjs'

const PKG = '@dsh-forge/project'
const sourceVersion = (
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('../../../plugins/project/package.json', import.meta.url),
      ),
      'utf8',
    ),
  ) as { version: string }
).version

const fixtureRoot = mkdtempSync(join(tmpdir(), 'dsh-forge-gate-fixture-'))
const nm = join(fixtureRoot, 'node_modules')
const pkgDir = join(nm, '@dsh-forge', 'project')
const forgeDir = join(nm, '@dsh-forge', 'forge')
const manifest = join(pkgDir, 'package.json')
const sourceForgeVersion = (
  JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL('../../../plugins/forge/package.json', import.meta.url),
      ),
      'utf8',
    ),
  ) as { version: string }
).version
mkdirSync(pkgDir, { recursive: true })
mkdirSync(forgeDir, { recursive: true })
// forge 壳件同样就位（versionPairs 缺省六包校验含 @dsh-forge/forge——缺席会在代际探针前
// ENOENT，遮蔽本钉子靶面「四件成员缺席违例」）；代际真值 = 仓内源版本。
writeFileSync(
  join(forgeDir, 'package.json'),
  JSON.stringify({
    name: '@dsh-forge/forge',
    version: sourceForgeVersion,
    exports: { '.': './index.js', './client': { default: './client.js' } },
  }),
  'utf8',
)
writeFileSync(join(forgeDir, 'index.js'), 'export {}\n', 'utf8')
writeFileSync(
  join(forgeDir, 'client.js'),
  `// ${generationMarker('@dsh-forge/forge', sourceForgeVersion)}\nexport {}\n`,
  'utf8',
)
writeFileSync(
  manifest,
  JSON.stringify({
    name: PKG,
    version: sourceVersion,
    exports: { '.': './index.js', './client': { default: './client.js' } },
  }),
  'utf8',
)
writeFileSync(join(pkgDir, 'index.js'), 'export {}\n', 'utf8')
writeFileSync(
  join(pkgDir, 'client.js'),
  `// ${generationMarker(PKG, sourceVersion)}\nexport {}\n`,
  'utf8',
)

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true })
})

describe('cheapGenerationGate pkgs 收窄透传（bug 7a8e2eab F1）', () => {
  it('单装一件：未装四件物理缺席不报「冷启动解析缺席」（收窄过滤生效）', () => {
    expect(() => cheapGenerationGate(nm, [PKG])).not.toThrow()
  })

  it(
    '五件全集（pkgs 缺省）：缺席件门仍红（收窄语义零行为变化）——红面为成员缺席' +
      '（「冷启动解析缺席」违例，或 versionPairs 六包全查对缺席 manifest 的 ENOENT）',
    () => {
      try {
        cheapGenerationGate(nm)
        expect.unreachable('五件全集对缺席件应报违例')
      } catch (e) {
        expect(String(e)).toMatch(/冷启动解析缺席|ENOENT/)
      }
    },
  )

  it('已装件 doctored manifest：收窄门仍抛出（守卫语义不因过滤弱化）', () => {
    const original = readFileSync(manifest, 'utf8')
    const doctored = JSON.parse(original) as { version: string }
    doctored.version = '0.0.0-doctored'
    writeFileSync(manifest, JSON.stringify(doctored), 'utf8')
    try {
      expect(() => cheapGenerationGate(nm, [PKG])).toThrow()
    } finally {
      writeFileSync(manifest, original, 'utf8')
    }
  })
})
