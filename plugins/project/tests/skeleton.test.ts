import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { OnResolveArgs, OnResolveOptions, OnResolveResult } from 'esbuild'
// 结构镜像测试（expert-squad bundle-structure 先例——激活链结构面在单测 pin，
// 真机逐环重验归结算门）：cordis Loader / plugin-manager 识别合法 bundle 所消费的
// 全部声明面，逐一镜像断言。
import projectPlugin from '../host/index.js'
import { apply as clientApply, projectClient } from '../ui/index.js'

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

interface PackageExportEntry {
  readonly types?: string
  readonly import?: string
  readonly default?: string
}

interface PackageExports {
  readonly '.': PackageExportEntry
  readonly './client': PackageExportEntry
}

const pkg = JSON.parse(
  readFileSync(resolve(pkgDir, 'package.json'), 'utf8'),
) as {
  name: string
  dsh?: {
    bundle?: { patch?: string }
    client?: { platform?: string; inject?: readonly string[] }
  }
  exports?: PackageExports
  peerDependencies?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

describe('包骨架结构（提案 §二「目录布局」三目录单包）', () => {
  it('双目录 host/ui 在位、无 src 层（shared 死骨架已退役）', () => {
    for (const dir of ['host', 'ui']) {
      expect(existsSync(resolve(pkgDir, dir)), `${dir}/ 缺席`).toBe(true)
    }
    expect(existsSync(resolve(pkgDir, 'shared')), 'shared 死骨架应缺席').toBe(
      false,
    )
    expect(existsSync(resolve(pkgDir, 'src')), '禁止 src 中间层').toBe(false)
  })

  it('tests/ 目录在位', () => {
    expect(existsSync(resolve(pkgDir, 'tests')), 'tests/ 缺席').toBe(true)
  })

  it('配置件全在包根：双 tsconfig + bundle 配置锚 + cordis.patch.yml（bundle 构建实现收敛根 scripts/plugin-bundle.mjs）', () => {
    for (const file of [
      'package.json',
      'tsconfig.json',
      'tsconfig.host.json',
      'tsconfig.client.json',
      'scripts/bundle.config.mjs',
      'cordis.patch.yml',
    ]) {
      expect(existsSync(resolve(pkgDir, file)), `${file} 缺席`).toBe(true)
    }
  })

  it('host 编译链 = host、client 编译链 = ui（face 纯度：client 链零 host 收编，双链无 src 层）', () => {
    // host face 叶 = tsconfig.host.json（generator 工作区根规则的双 face 命名约定）；
    // tsconfig.json 为 solution 壳（references 汇总双 face 叶）。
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
    expect(host.include).toEqual(['host'])
    // AheadBehind 已落 @dsh-forge/lib-api dto——ui 面经 lib-api 消费纯类型，
    // client 链不再收编 host/worktrees（face 纯度恢复）。
    expect(client.include).toEqual(['ui'])
    expect(host.references?.map((r) => r.path)).toContain(
      './tsconfig.client.json',
    )
  })
})

describe('bundle 声明结构镜像（cordis Loader / plugin-manager 识别面）', () => {
  it('exports "."（host）+ "./client"（ui）双入口声明', () => {
    expect(pkg.exports?.['.']).toBeTypeOf('object')
    expect(pkg.exports?.['./client']).toBeTypeOf('object')
  })

  it('dsh.bundle.patch 指向 cordis.patch.yml 且文件在场（bundle 形态恢复——已安装清单收行）', () => {
    expect(pkg.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(readFileSync(resolve(pkgDir, 'cordis.patch.yml'), 'utf8')).toContain(
      '- insert:',
    )
  })

  it("dsh.client.platform 值为 'web' 字面量（机检锁定——官方 resolveMeta 精确等值判定，缺 web = UI 静默缺失）", () => {
    expect(pkg.dsh?.client?.platform).toBe('web')
  })

  it('dsh.client.inject 零消费零 inject 边：不声明 settings 域激活边（settings-unification 圆桌处方——configForms.get/whileServed 命名空间绑定不构成跨包消费；缺席降级由消费点现查承担）', () => {
    expect(pkg.dsh?.client?.inject ?? []).not.toContain(
      '@deepseek-ai/dsh-client-ui-settings',
    )
  })

  it('cordis.patch.yml 单行插入 {id, name}——loader 组合行识别面', () => {
    const patchYaml = readFileSync(resolve(pkgDir, 'cordis.patch.yml'), 'utf8')
    const insertBlock = patchYaml.match(
      /- insert:\s*\n\s+- id:\s*(\S+)\s*\n\s+name:\s*'?([^\n']+)'?/,
    )
    expect(insertBlock, 'patch 缺单行 insert {id, name} 结构').not.toBeNull()
    expect(insertBlock?.[1]).toBe('project')
    expect(insertBlock?.[2]).toBe('@dsh-forge/project')
  })

  it('peer DSH 版本精确 pin（无范围符号）', () => {
    const peers = pkg.peerDependencies ?? {}
    expect(Object.keys(peers)).toContain('@deepseek-ai/cordis')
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
    for (const lib of [
      'lib-api',
      'lib-db',
      'lib-diag',
      'lib-path',
      'lib-util',
    ]) {
      expect(Object.keys(pkg.devDependencies ?? {})).toContain(
        `@dsh-forge/${lib}`,
      )
    }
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
    const exempt = /const INLINE_EXEMPT =\s*([^\n]+)/.exec(script)?.[1]?.trim()
    expect(typeof exempt, 'INLINE_EXEMPT 常量缺席').toBe('string')
    const pattern = new RegExp(exempt!.replace(/^\/|\/$/g, ''))
    expect(pattern.test('@deepseek-ai/dsh-typert-protocol')).toBe(true)
    expect(
      pattern.test('@deepseek-ai/dsh-typert-protocol/remote-methods'),
    ).toBe(true)
    expect(pattern.test('@deepseek-ai/cordis')).toBe(true)
    // dsh-session 豁免（bug 6772ae40——会话事件词汇表 KNOWN_SESSION_EVENT_TYPES 须与宿主
    // 日志观察者同一实例：内联第二副本使 forge/worktree-bind 注册落插件私有 Set，宿主拒读整本日志）
    expect(pattern.test('@deepseek-ai/dsh-session')).toBe(true)
    expect(pattern.test('@deepseek-ai/dsh-session/types')).toBe(true)
    // 其余官方件仍内联（豁免面不外溢）
    expect(pattern.test('@deepseek-ai/dsh-client-connection')).toBe(false)
  })

  it('内联豁免判定行为断言（执行共享 inline-official 位 onResolve 判定逻辑 + 配置豁免表——豁免判定行删除即红，非只钉常量文本）', async () => {
    const script = readFileSync(
      resolve(pkgDir, 'scripts', 'bundle.config.mjs'),
      'utf8',
    )
    // 换行无关提取（prettier 重排可把常量值拆到下一行——取值行后 trim 成正则字面量）
    const exemptLiteral = /const INLINE_EXEMPT =\s*([^\n]+)/
      .exec(script)?.[1]
      ?.trim()
    expect(exemptLiteral, 'INLINE_EXEMPT 常量缺席').toMatch(/^\/.+\/$/) // 具体断言：正则字面量形态（/.../）
    const exempt = new RegExp(exemptLiteral!.replace(/^\/|\/$/g, ''))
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
      {
        setup: (build: {
          onResolve(
            options: OnResolveOptions,
            callback: (
              args: OnResolveArgs,
            ) => OnResolveResult | null | undefined,
          ): void
        }) => void
      },
    ]
    let onResolve:
      | ((args: OnResolveArgs) => OnResolveResult | null | undefined)
      | undefined
    inlineOfficial.setup({
      onResolve: (_opts, cb) => {
        onResolve = cb
      },
    })
    expect(onResolve).toBeTypeOf('function')
    // 豁免面 → undefined（外置落回默认解析）——判定行删除则此处拿到内联对象即红
    expect(
      onResolve!({ path: '@deepseek-ai/cordis', importer: '' }),
    ).toBeUndefined()
    expect(
      onResolve!({
        path: '@deepseek-ai/dsh-typert-protocol/remote-methods',
        importer: '',
      }),
    ).toBeUndefined()
    expect(
      onResolve!({ path: '@deepseek-ai/dsh-session', importer: '' }),
    ).toBeUndefined()
    // 其余官方件 → 内联（createRequire 解析出绝对路径对象）
    const inlined = onResolve!({
      path: '@deepseek-ai/dsh-client-connection',
      importer: '',
    })
    expect(typeof inlined?.path).toBe('string')
  })

  it('host 半 default 导出为 Plugin.Function（loader 只认 default 导出）', () => {
    expect(projectPlugin).toBeTypeOf('function')
  })

  it('client 半为组合 apply 插件面（DI 库件 → 真机 invalid plugin）', () => {
    expect(projectClient.apply).toBeTypeOf('function')
    expect(clientApply).toBeTypeOf('function')
  })

  it('client 静态 inject 边含 uiConversation（bug 2dde7c9e 候选 A——entry fiber 依赖表 Loader 级等待，官方 ui-secret-mask 同配方先例）', () => {
    expect(projectClient.inject).toContain('uiConversation')
  })
})

// 产物面断言（dist 构建后在场才跑——CI/本地 build 后恒在场）。
describe('bundle 管线产物 self-containment', () => {
  it('host bundle 产物自含：@dsh-forge/lib-* devDeps 内联，官方机械外置', () => {
    const distEntry = resolve(pkgDir, 'dist', 'host', 'index.js')
    if (!existsSync(distEntry)) return // 未构建（纯 src 测试树）——结构面其余用例已覆盖声明面
    const bundled = readFileSync(distEntry, 'utf8')
    // 内联后 import 形态残留 = bundle 未生效（self-containment 口径：dist 零 @dsh-forge/* 运行期 import）
    expect(bundled).not.toMatch(
      /(?:from\s*|require\(\s*|import\(\s*)["']@dsh-forge\//,
    )
    expect(bundled).toContain('errMessage') // lib-util 内联锚（host/index.ts 消费点）
  })

  it('host bundle 的 dsh-session 为外置宿主单例（bug 6772ae40——内联副本使 forge/worktree-bind 词汇注册落插件私有 Set，宿主拒读整本会话日志）', () => {
    const distEntry = resolve(pkgDir, 'dist', 'host', 'index.js')
    if (!existsSync(distEntry)) return // 未构建（纯 src 测试树）
    const bundled = readFileSync(distEntry, 'utf8')
    expect(bundled).toMatch(/from\s*["']@deepseek-ai\/dsh-session["']/)
    expect(bundled).not.toMatch(/KNOWN_SESSION_EVENT_TYPES = /)
  })

  it('client bundle 产物自含：ui 内联、零 @dsh-forge/* import、自注册装载头在位', () => {
    const distClient = resolve(pkgDir, 'dist', 'client.js')
    if (!existsSync(distClient)) return
    const bundled = readFileSync(distClient, 'utf8')
    // 装载头 PLUGIN_ID 字面量（"@dsh-forge/project"）为自注册识别面，非 import——
    // 口径只断 import 形态（from/require/import()）。
    expect(bundled).not.toMatch(
      /(?:from\s*|require\(\s*|import\(\s*)["']@dsh-forge\//,
    )
    expect(bundled).toContain('window.__ModuleLoader__.load')
    expect(bundled).toContain('@dsh-forge/project')
  })
})
