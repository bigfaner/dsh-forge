import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
// 结构镜像测试（plugin-project skeleton 先例——激活链结构面在单测 pin，真机逐环重验归
// 结算门）：cordis Loader / plugin-manager 识别合法 bundle 所消费的全部声明面，逐一
// 镜像断言；门禁序铁律四条（plugin-project fix-6 假绿家族判例，bug eed9583b）脚本面 pin。
import taskLoopPlugin from '../host/index.js'
import { apply as clientApply, taskLoopClient } from '../ui/index.js'
import * as contractConstants from '../shared/contract-constants.js'
import type { OnResolveOptions, OnResolveResult } from 'esbuild'

interface OnResolveBuild {
  onResolve(
    options: OnResolveOptions,
    callback: (args: {
      path: string
      importer: string
    }) => OnResolveResult | null | undefined,
  ): void
}

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOST_DIST_ENTRY = resolve(pkgDir, 'dist', 'host', 'index.js')
const CLIENT_DIST_ENTRY = resolve(pkgDir, 'dist', 'client.js')
const pkg = JSON.parse(
  readFileSync(resolve(pkgDir, 'package.json'), 'utf8'),
) as {
  name: string
  version: string
  scripts?: Record<string, string>
  dsh?: {
    bundle?: { patch?: string }
    client?: { platform?: string; inject?: readonly string[] }
  }
  exports?: Record<string, string | Record<string, string>>
  peerDependencies?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

describe('包骨架结构（提案 §二「目录布局」三目录单包样板）', () => {
  it('三目录 host/ui/shared 在位、无 src 层', () => {
    for (const dir of ['host', 'ui', 'shared']) {
      expect(existsSync(resolve(pkgDir, dir)), `${dir}/ 缺席`).toBe(true)
    }
    expect(existsSync(resolve(pkgDir, 'src')), '禁止 src 中间层').toBe(false)
  })

  it('tests/ 与 scripts/ 目录在位', () => {
    for (const dir of ['tests', 'scripts']) {
      expect(existsSync(resolve(pkgDir, dir)), `${dir}/ 缺席`).toBe(true)
    }
  })

  it('配置件全在包根：三 tsconfig + 三构建脚本 + cordis.patch.yml + ambient 协议壳', () => {
    for (const file of [
      'package.json',
      'tsconfig.json',
      'tsconfig.host.json',
      'tsconfig.client.json',
      'typert-protocol.d.ts',
      'scripts/generate-typert.mjs',
      'scripts/bundle.config.mjs',
      'cordis.patch.yml',
    ]) {
      expect(existsSync(resolve(pkgDir, file)), `${file} 缺席`).toBe(true)
    }
  })

  it('host 编译链 = host（shared 随链收编）、client 编译链 = ui（face 纯度：client 链零 host 收编）', () => {
    const host = JSON.parse(
      readFileSync(resolve(pkgDir, 'tsconfig.host.json'), 'utf8'),
    ) as {
      include?: string[]
      references?: { path: string }[]
    }
    const client = JSON.parse(
      readFileSync(resolve(pkgDir, 'tsconfig.client.json'), 'utf8'),
    ) as {
      include?: string[]
    }
    expect(host.include).toEqual(['host', 'shared'])
    expect(client.include).toEqual(['ui'])
    expect(host.references?.map((r) => r.path)).toContain(
      './tsconfig.client.json',
    )
    // 骨架期消费面 = lib-diag/lib-util（bundle 内联验证锚）；五子包 devDeps 接线面另行断言。
    expect(host.references?.map((r) => r.path)).toEqual(
      expect.arrayContaining(['../../lib/diag', '../../lib/util']),
    )
  })
})

describe('bundle 声明结构镜像（cordis Loader / plugin-manager 识别面）', () => {
  it('exports 基线双键 + typert 工件键（1.13：typert worker 落 ./typert + ./remote 两键——基线双键不排斥工件键扩展，project f4ccd57d 先例）', () => {
    const keys = Object.keys(pkg.exports ?? {}).sort()
    expect(keys).toContain('.')
    expect(keys).toContain('./client')
    expect(keys).toContain('./typert')
    expect(keys).toContain('./remote')
    expect(pkg.exports?.['.']).toBeTypeOf('object')
    expect(pkg.exports?.['./client']).toBeTypeOf('object')
  })

  it('dsh.bundle.patch 指向 cordis.patch.yml 且文件在场', () => {
    expect(pkg.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(readFileSync(resolve(pkgDir, 'cordis.patch.yml'), 'utf8')).toContain(
      '- insert:',
    )
  })

  it("dsh.client.platform 值为 'web' 字面量（机检锁定——官方 resolveMeta 精确等值判定，缺 web = UI 静默缺失）", () => {
    expect(pkg.dsh?.client?.platform).toBe('web')
  })

  it('cordis.patch.yml 单行插入 {id, name}——loader 组合行识别面', () => {
    const patchYaml = readFileSync(resolve(pkgDir, 'cordis.patch.yml'), 'utf8')
    const insertBlock = patchYaml.match(
      /- insert:\s*\n\s+- id:\s*(\S+)\s*\n\s+name:\s*'?([^\n']+)'?/,
    )
    expect(insertBlock, 'patch 缺单行 insert {id, name} 结构').not.toBeNull()
    expect(insertBlock?.[1]).toBe('task-loop')
    expect(insertBlock?.[2]).toBe('@dsh-forge/task-loop')
  })

  it('peer DSH 版本精确 pin（无范围符号）——cordis 4.1.0 版本线', () => {
    const peers = pkg.peerDependencies ?? {}
    expect(Object.keys(peers)).toContain('@deepseek-ai/cordis')
    expect(peers['@deepseek-ai/cordis']).toBe('4.1.0')
    for (const range of Object.values(peers)) {
      expect(range).toMatch(/^[0-9]/)
      expect(range).not.toMatch(/[~^><*]/)
    }
  })

  it('dependencies 零 workspace/file 协议且零 @dsh-forge/*（独立安装自含——lib 子包只允许 devDependencies）', () => {
    for (const [name, range] of Object.entries(pkg.dependencies ?? {})) {
      expect(
        range,
        `${name} 使用 workspace/file 协议，独立安装形态断链`,
      ).not.toMatch(/^(workspace|file|link):/)
      expect(
        name.startsWith('@dsh-forge/'),
        '@dsh-forge/* private 包不可 registry 解析，不得入 dependencies',
      ).toBe(false)
    }
  })

  it('lib 五子包 devDeps 接线 + 本包触面 @deepseek-ai/* pin 升 0.2.2-rc.5 版本线', () => {
    const devDeps = pkg.devDependencies ?? {}
    for (const lib of [
      'lib-api',
      'lib-db',
      'lib-diag',
      'lib-path',
      'lib-util',
    ]) {
      expect(Object.keys(devDeps)).toContain(`@dsh-forge/${lib}`)
    }
    expect(devDeps['@deepseek-ai/dsh-client-ui-primitives']).toBe('0.2.2-rc.5')
    expect(devDeps['@deepseek-ai/dsh-typert-generator']).toBe('0.2.2-rc.5')
    expect(devDeps['@deepseek-ai/cordis']).toBe('4.1.0')
  })

  it('运行期依赖归位（1.20 desktop staging 判例——driver 挂 dependencies 时 autoInstallPeers 沿其旧代际 peer 族整树拉入 dsh-llm/dsh-agent/dsh-tools/dsh-session/dsh-subagent/dsh-system-prompt@0.2.0-rc.2，better-sqlite3@11.x node-gyp 混入即 ELIFECYCLE 1）：driver 迁 devDependencies（bundle-host onResolve 内联进 dist，Peer/selfProbe 运行时消费吃内联副本）+ 零 dependencies 残留；dsh-session 不入 dependencies（host 单例解析——dependencies 形态会在 profile node_modules 落第二副本，被 plugin-manager 扫成 profile plugin row 与宿主运行时版本线撞车，启动期整环禁用判例 2026-11-16）', () => {
    const deps = pkg.dependencies ?? {}
    const devDeps = pkg.devDependencies ?? {}
    expect(
      deps['@deepseek-ai/dsh-subagent-in-process-driver'],
      'driver 不得入 dependencies（autoInstallPeers 沿 peer 族整树拉入老代际件——staging 污染源）',
    ).toBeUndefined()
    expect(
      devDeps['@deepseek-ai/dsh-subagent-in-process-driver'],
      'driver 须在 devDependencies（构建期解析 + bundle 内联）',
    ).toBe('0.2.0-rc.2')
    expect(
      deps['@deepseek-ai/dsh-session'],
      'dsh-session 不得入 dependencies（官方单例 + plugin row 撞车）',
    ).toBeUndefined()
    expect(devDeps['@deepseek-ai/dsh-session']).toBe('0.2.2-rc.5')
  })

  it('版本号 semver 形态（pin 读 package.json 现值——不钉具体值防 bump 再次过期）', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

describe('门禁序铁律四条（bug eed9583b 假绿家族判例——脚本面 pin）', () => {
  it('铁律①：tsc -b 仅 build 第一步段（clean → generate-typert → tsc -b → 共享 bundle host → client；tsc 永不产 .js）', () => {
    expect(pkg.scripts?.build).toBe(
      'node ../../scripts/plugin-bundle.mjs clean && node scripts/generate-typert.mjs && tsc -b && node ../../scripts/plugin-bundle.mjs host && node ../../scripts/plugin-bundle.mjs client',
    )
  })

  it('铁律②：离手门绑 bundle 脚本执行期（bundle.config audit 声明 + 共享脚本执行 auditDist，非 0 即败）+ prepack 复跑', () => {
    expect(pkg.scripts?.prepack).toBe(
      'node ../../scripts/plugin-bundle.mjs self-check',
    )
    const config = readFileSync(
      resolve(pkgDir, 'scripts/bundle.config.mjs'),
      'utf8',
    )
    expect(config).toContain('audit:')
    const shared = readFileSync(
      resolve(pkgDir, '..', '..', 'scripts', 'plugin-bundle.mjs'),
      'utf8',
    )
    expect(shared).toContain('auditDist(pluginDir')
    expect(shared).toContain('process.exit(1)')
  })

  it('铁律③：ENTRY_POINTS/KEEP 从 package.json exports 单源生成，禁手工清单', () => {
    const text = readFileSync(
      resolve(pkgDir, 'scripts/bundle.config.mjs'),
      'utf8',
    )
    expect(text).toContain('exportsDistPaths(pkg)')
    expect(text).not.toMatch(/ENTRY_POINTS\s*=\s*\[/)
  })

  it('铁律④：self-containment 断言绑 bundle 配置执行期而非独立测试会话（bundle 配置 import 同一断言面）', () => {
    const text = readFileSync(
      resolve(pkgDir, 'scripts/bundle.config.mjs'),
      'utf8',
    )
    // 引号无关匹配（prettier 重排不敏感——只钉 import 同源断言面，不钉引号排版）
    expect(text).toMatch(
      /from\s*['"]\.\.\/\.\.\/\.\.\/scripts\/plugin-bundle\.mjs['"]/,
    )
  })

  it('bundle 配置外置表零 @dsh-forge/*（lib 子包必须内联）', () => {
    const script = readFileSync(
      resolve(pkgDir, 'scripts', 'bundle.config.mjs'),
      'utf8',
    )
    // 引号无关匹配（prettier 重排不敏感——只钉豁免表语义，不钉引号排版）
    expect(script).toMatch(/['"]@deepseek-ai\/\*['"]/)
    expect(script).not.toMatch(/["']@dsh-forge\/[^"']*["']\s*(?:,|\])/)
  })

  it('bundle 配置内联豁免含 dsh-typert-protocol（bug d19122cc——内联 npm 件用字符串 ctx.root，官方 dsh web 宿主上 Typert 控制器 fiber 全体 FAILED）', () => {
    const script = readFileSync(
      resolve(pkgDir, 'scripts', 'bundle.config.mjs'),
      'utf8',
    )
    // 换行无关提取（prettier 重排可把常量值拆到下一行——取值行后 trim 成正则字面量）
    const exemptMatch = /const INLINE_EXEMPT =\s*([^\n]+)/
      .exec(script)?.[1]
      ?.trim()
    if (exemptMatch === undefined) throw new Error('INLINE_EXEMPT 常量缺席')
    const pattern = new RegExp(exemptMatch.replace(/^\/|\/$/g, ''))
    expect(pattern.test('@deepseek-ai/dsh-typert-protocol')).toBe(true)
    expect(
      pattern.test('@deepseek-ai/dsh-typert-protocol/remote-methods'),
    ).toBe(true)
    expect(pattern.test('@deepseek-ai/cordis')).toBe(true)
    // dsh-session 豁免（bug 6772ae40——会话事件词汇表 KNOWN_SESSION_EVENT_TYPES 须与宿主
    // 日志观察者同一实例：内联第二副本使 forge/progress 注册落插件私有 Set，宿主拒读整本日志）
    expect(pattern.test('@deepseek-ai/dsh-session')).toBe(true)
    expect(pattern.test('@deepseek-ai/dsh-session/types')).toBe(true)
    // 其余官方件仍内联（豁免面不外溢）
    expect(pattern.test('@deepseek-ai/dsh-subagent-in-process-driver')).toBe(
      false,
    )
  })

  it('内联豁免判定行为断言（执行共享 inline-official 位 onResolve 判定逻辑 + 配置豁免表——豁免判定行删除即红，非只钉常量文本）', async () => {
    const script = readFileSync(
      resolve(pkgDir, 'scripts', 'bundle.config.mjs'),
      'utf8',
    )
    // 换行无关提取（prettier 重排可把常量值拆到下一行——取值行后 trim 成正则字面量）
    const exemptLiteralMatch = /const INLINE_EXEMPT =\s*([^\n]+)/
      .exec(script)?.[1]
      ?.trim()
    if (exemptLiteralMatch === undefined)
      throw new Error('INLINE_EXEMPT 常量缺席')
    const exempt = new RegExp(exemptLiteralMatch.replace(/^\/|\/$/g, ''))
    const { cordisExempt } = await import(
      pathToFileURL(
        resolve(
          pkgDir,
          '..',
          '..',
          'scripts',
          'plugin-bundle',
          'plugins',
          'cordis-exempt.mjs',
        ),
      ).href
    )
    const [inlineOfficial] = cordisExempt({ pkgDir, exempt }) as [
      { setup: (build: OnResolveBuild) => void },
    ]
    let onResolve:
      | ((args: {
          path: string
          importer: string
        }) => OnResolveResult | null | undefined)
      | undefined
    inlineOfficial.setup({
      onResolve: (_opts, cb) => {
        onResolve = cb
      },
    })
    expect(onResolve).toBeTypeOf('function')
    if (onResolve === undefined)
      throw new Error('expected inline-official onResolve callback')
    // 豁免面 → undefined（外置落回默认解析）——判定行删除则此处拿到内联对象即红
    expect(
      onResolve({ path: '@deepseek-ai/cordis', importer: '' }),
    ).toBeUndefined()
    expect(
      onResolve({
        path: '@deepseek-ai/dsh-typert-protocol/remote-methods',
        importer: '',
      }),
    ).toBeUndefined()
    expect(
      onResolve({ path: '@deepseek-ai/dsh-session', importer: '' }),
    ).toBeUndefined()
    // 其余官方件 → 内联（createRequire 解析出绝对路径对象）
    const inlined = onResolve({
      path: '@deepseek-ai/dsh-subagent-in-process-driver',
      importer: '',
    })
    expect(typeof inlined?.path).toBe('string')
  })
})

describe('装载面形态（cordis Loader / 官方 client-modules 消费契约）', () => {
  it('host 半 default 导出为 Plugin.Function（loader 只认 default 导出）+ inject 名单恰为 systemPrompt/tools/sessionProjections（依赖分类终态——webServer 零消费点已退出名单）', () => {
    expect(taskLoopPlugin).toBeTypeOf('function')
    expect([...taskLoopPlugin.inject]).toEqual([
      'systemPrompt',
      'tools',
      'sessionProjections',
    ])
    expect(taskLoopPlugin.inject).toContain('sessionProjections')
  })

  it('host/ 目录源文本不含 webServer 字面量（依赖声明清账——登记空 webServer 的激活缝一并退役）', () => {
    const hostDir = resolve(pkgDir, 'host')
    const files = readdirSync(hostDir, { recursive: true }) as string[]
    const hits = files
      .filter((f) => f.endsWith('.ts'))
      .filter((f) =>
        readFileSync(resolve(hostDir, f), 'utf8').includes('webServer'),
      )
    expect(hits, `webServer 字面量残留: ${hits.join(', ')}`).toEqual([])
  })

  it('forgeTasks/forgeCheckpoints 服务键已删除（M2 任务 8——在场判据改在场问询事件，域服务本体保留）', () => {
    // shared 契约常量与 host provide 一并退役——负断言钉住不得回潮
    expect(
      (contractConstants as Record<string, string | undefined>)
        .FORGE_TASKS_SERVICE_KEY,
    ).toBeUndefined()
  })

  it('client 半为组合 apply 插件面（DI 库件 → 真机 invalid plugin）', () => {
    expect(taskLoopClient.apply).toBeTypeOf('function')
    expect(clientApply).toBeTypeOf('function')
  })
})

// 产物面断言（dist 构建后在场才跑——CI/本地 build 后恒在场）。
describe('bundle 管线产物 self-containment', () => {
  // dist 缺席（纯 src 测试树）走原生 skip 形态（skipIf——reporter 可见 skipped，build 后复跑补证）；
  // 测试体内零 console 留痕（诊断纪律正本——宿主侧包禁直落 console.warn）。
  it.skipIf(!existsSync(HOST_DIST_ENTRY))(
    'host bundle 产物自含：@dsh-forge/lib-* devDeps 内联，官方机械外置',
    () => {
      const bundled = readFileSync(HOST_DIST_ENTRY, 'utf8')
      // 内联后 import 形态残留 = bundle 未生效（self-containment 口径：dist 零 @dsh-forge/* 运行期 import）
      expect(bundled).not.toMatch(
        /(?:from\s*|require\(\s*|import\(\s*)["']@dsh-forge\//,
      )
      expect(bundled).toContain('function rootCtxOf') // lib-util 内联锚（host/index.ts 消费点——lib/util/src/cordis-root.ts 定义随 bundle 内联）
    },
  )

  it.skipIf(!existsSync(HOST_DIST_ENTRY))(
    'host bundle 运行期 @deepseek-ai/* import 面对账：driver 内联生效（bundle 零 driver 字面量 import）+ 宿主壳单例豁免（dsh-session/dsh-client-connection——host 壳单例解析 + plugin row 撞车禁入 dependencies——fix-12 判例）+ peer 族零 dependencies 拉入（1.20 判例——autoInstallPeers 污染源根除）',
    () => {
      const bundled = readFileSync(HOST_DIST_ENTRY, 'utf8')
      const deps = pkg.dependencies ?? {}
      // 宿主壳单例豁免面：静态 import 经宿主解析路径成功（010-final 轮 boot 实证），
      // 且该包自带 cordis plugin manifest——入 dependencies 即 profile plugin row 撞车。
      const hostSingleton = new Set([
        '@deepseek-ai/dsh-session',
        '@deepseek-ai/dsh-client-connection',
      ])
      // dependencies 合法面白名单：当前代际类型面单件（无 peer 族、无 install 脚本——非 staging 污染源）。
      const registrySingleton = new Set(['@deepseek-ai/dsh-typert-protocol'])
      const specs = new Set<string>()
      for (const m of bundled.matchAll(
        /(?:\bfrom\s*|\bimport\s*\(\s*)["'](@deepseek-ai\/[^"']+)["']/g,
      )) {
        const specifier = m.at(1)
        if (specifier === undefined)
          throw new Error('expected capture group in bundle import match')
        specs.add(specifier.split('/').slice(0, 2).join('/'))
      }
      expect(
        specs.size,
        'host bundle 零官方包运行期 import（对账面漂移——判据失效）',
      ).toBeGreaterThan(0)
      expect(
        specs.has('@deepseek-ai/dsh-subagent-in-process-driver'),
        'driver 内联未生效（bundle 残留字面量 import——运行时回退 node_modules 解析即污染回归）',
      ).toBe(false)
      for (const spec of specs) {
        if (hostSingleton.has(spec) || registrySingleton.has(spec)) {
          expect(
            hostSingleton.has(spec) ? deps[spec] : undefined,
            `${spec} 豁免面漂移：不得入 dependencies（plugin row 撞车）`,
          ).toBeUndefined()
          continue
        }
        expect(
          deps[spec],
          `${spec} 运行期 import 落 dependencies（autoInstallPeers 沿 peer 族整树拉入——1.20 staging 污染源，须内联进 dist + 声明迁 devDeps）`,
        ).toBeUndefined()
      }
    },
  )

  it.skipIf(!existsSync(HOST_DIST_ENTRY))(
    'host bundle 的 dsh-session 为外置宿主单例（bug 6772ae40——内联副本使 forge/progress 词汇注册落插件私有 Set，宿主拒读整本会话日志）',
    () => {
      const bundled = readFileSync(HOST_DIST_ENTRY, 'utf8')
      expect(bundled).toMatch(/from\s*["']@deepseek-ai\/dsh-session["']/)
      // 内联第二副本的定义形态 = 本包内出现 KNOWN_SESSION_EVENT_TYPES 的 Set 构造（含 PURE 注释
      // 变体）；须词首锚定——FORGE_KNOWN_SESSION_EVENT_TYPES 等本包自有别名不构成内联。
      expect(bundled).not.toMatch(
        /(?<![\w$])KNOWN_SESSION_EVENT_TYPES\s*=\s*(?:\/\*[^*]*\*\/\s*)?new\s+Set/,
      )
    },
  )

  it.skipIf(!existsSync(HOST_DIST_ENTRY))(
    'host bundle 零静态 dsh-client-connection 具名导入（装载期解耦——bug e4aa1a5f：宿主解析面无 Peer 导出即整 entry 拒激活；运行期 ctor 惰性动态加载承担）',
    () => {
      const bundled = readFileSync(HOST_DIST_ENTRY, 'utf8')
      expect(bundled).not.toMatch(
        /import\s*\{[^}]*Peer[^}]*\}\s*from\s*["']@deepseek-ai\/dsh-client-connection["']/,
      )
    },
  )

  it.skipIf(!existsSync(CLIENT_DIST_ENTRY))(
    'client bundle 产物自含：ui 内联、零 @dsh-forge/* import、自注册装载头在位',
    () => {
      const bundled = readFileSync(CLIENT_DIST_ENTRY, 'utf8')
      // 装载头 PLUGIN_ID 字面量（"@dsh-forge/task-loop"）为自注册识别面，非 import——
      // 口径只断 import 形态（from/require/import()）。
      expect(bundled).not.toMatch(
        /(?:from\s*|require\(\s*|import\(\s*)["']@dsh-forge\//,
      )
      expect(bundled).toContain('window.__ModuleLoader__.load')
      expect(bundled).toContain('@dsh-forge/task-loop')
    },
  )
})
