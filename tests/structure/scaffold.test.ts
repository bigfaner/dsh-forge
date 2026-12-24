// 任务 1.2 结构化 pin 测试 ——Monorepo 五工件骨架 + G0–G2 质量门基建。
// 权威来源：docs/features/dsh-forge-p1-mvp/design/tech-design.md「Monorepo 工程规范与协作机制」
// /「样式风格纪律」/「Testing Strategy」。业务实现自 2.x 起，本文件只 pin 骨架形状。
// apps/* 断言随壳退役剔除（host-and-packages-retirement 1.7——1.5/1.6/1.8 删除后会红的
// 断言先于删除收口；packages/* 条目归退役步骤 6/1.15 批次随删收口）。
import { existsSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')
const readJson = (p: string) =>
  JSON.parse(read(p)) as {
    name?: string
    extends?: string
    compilerOptions?: {
      extends?: string
      composite?: boolean
      references?: { path: string }[]
      strict?: boolean
      noUncheckedIndexedAccess?: boolean
      verbatimModuleSyntax?: boolean
    }
    references?: { path: string }[]
    scripts?: Record<string, string>
  }
/** 全量 lint 链单进程编排（lints/lint-all.mjs）——步骤在场以步骤名为锚 */
const lintChainHas = (step: string): boolean =>
  read('lints/lint-all.mjs').includes(`name: '${step}`)
const rel = (p: string) =>
  relative(ROOT, resolve(ROOT, p)).split('\\').join('/')

describe('AC1 workspace 工件与 references 拓扑', () => {
  it('pnpm-workspace.yaml 收敛 lib/* 与 plugins/*（apps/*、packages/* 退役——host-and-packages-retirement 1.3）', () => {
    const yaml = read('pnpm-workspace.yaml')
    expect(yaml).toMatch(/^\s*-\s+lib\/\*\s*$/m)
    expect(yaml).toMatch(/^\s*-\s+plugins\/\*\s*$/m)
    expect(yaml).not.toMatch(/^\s*-\s+apps\/\*\s*$/m)
    expect(yaml).not.toMatch(/^\s*-\s+packages(\/plugins)?\/\*\s*$/m)
  })

  const artifacts = [['plugins/knowledge', '@dsh-forge/knowledge']] as const

  it.each(artifacts)('%s 包名 %s 就位', (dir, name) => {
    expect(readJson(join(dir, 'package.json')).name).toBe(name)
  })

  it('根 solution tsconfig references 工件拓扑（tsc -b 全拓扑入口；apps/*、packages/* 退役出拓扑——host-and-packages-retirement 1.3；md-mermaid/input-history/expert-squad/quote-reference/mobile-bridge 先后入 packages/plugins/ 子居所，super-composer 迁根级 plugins/ 三目录制；1.17 批二 git-worktree 旧包退役；M1 阶段B plugin-forge[-spec] 旧包退役出拓扑）', () => {
    const refs = (readJson('tsconfig.json').references ?? []).map((r) =>
      rel(r.path),
    )
    expect([...refs].sort()).toEqual(
      [
        // lib 公共包群（plugin-project 1.2 建位 + 1.6 path 归并到位）
        'lib/api',
        'lib/db',
        'lib/diag',
        // M1 阶段C1：worktree identity 公共库入拓扑（core/project/host 消费）
        'lib/git',
        'lib/path',
        'lib/session-log',
        // plugin-spec-roadmaps 1.1：泛型状态机公共包入拓扑
        'lib/status-machine',
        // lib/ui 公共包（概览槽键族单源——tsconfig refs 实际在位，pin 随合并补记）
        'lib/ui',
        'lib/util',
        // plugin-project：project 插件包（1.3 建位——tsc -b 全拓扑入口补记）
        'plugins/project',
        // plugin-task-loop 1.5 包骨架入拓扑（引用面随包建位补记——1.13 欠账校正）
        'plugins/task-loop',
        // plugin-spec：spec 插件包（提示段迁入批建位——forge:pipeline/forge:doc-style 段归属）
        'plugins/spec',
        'plugins/knowledge',
        // forge-deep-pack 1.3：forge 组合器包骨架建位（双链构建链随批入拓扑）
        'plugins/forge',
        'plugins/expert-squad',
        'plugins/input-history',
        'plugins/markdown-kit',
        'plugins/quote-reference',
        'plugins/super-composer',
      ].sort(),
    )
  })

  it.each([
    // knowledge-stage1 1.8：core 知识域退役——过渡型 plugins/knowledge 引用随迁收口
    // knowledge 迁移批1.3：root 级 plugins/knowledge 三目录制——references 增 client 面
    // （tsconfig.client.json，exports["./client"] 类型链）
    // 镜像族退役后 host 面消费 lib/ui 单源——references 增 lib/ui
    [
      'plugins/knowledge',
      ['plugins/knowledge/tsconfig.client.json', 'lib/api', 'lib/ui'],
    ],
    // apps/*、packages/* 退役（host-and-packages-retirement 1.3）——core/host/web 工件拓扑断言随迁出表
  ] as const)('%s references 拓扑 = %j（composite 联通）', (dir, expected) => {
    const ts = readJson(join(dir, 'tsconfig.json'))
    expect(ts.compilerOptions?.composite).toBe(true)
    expect(ts.extends).toBe('../../tsconfig.base.json')
    const refs = (ts.references ?? []).map((r) => rel(join(dir, r.path)))
    expect([...refs].sort()).toEqual([...expected].sort())
  })

  it('tsconfig.base.json 严格模式（strict 家族）', () => {
    const base = readJson('tsconfig.base.json').compilerOptions ?? {}
    expect(base.strict).toBe(true)
    expect(base.noUncheckedIndexedAccess).toBe(true)
    expect(base.verbatimModuleSyntax).toBe(true)
  })
})

describe('AC2–AC4 G0 规则面（oxlint 三铁律 + SC2 watch 禁令）', () => {
  const ox = read('oxlint.config.ts')

  it('三条依赖铁律的 override 文件域全部就位（apps/web 扫描域随壳退役出表——1.7；packages/core 域随 1.15 整体退役出表）', () => {
    for (const scope of [
      // 铁律① 基础 ↛ 业务（lib/db）
      'lib/db/src/**',
    ]) {
      expect(ox).toContain(scope)
    }
    expect(ox).not.toContain('packages/core')
    expect(ox).toContain("'no-restricted-imports'")
  })

  it('SC2 watch 回流禁令随 core 载体退役收空（fs.watch/watchFile / chokidar 扫描面移除；import-lint 执行面保留——1.15）', () => {
    const imp = read('lints/lint-imports.mjs')
    expect(imp).not.toContain('chokidar')
    expect(imp).not.toContain('watchFile')
    expect(imp).not.toContain('packages/core')
    expect(lintChainHas('lint:imports'))
  })

  it('renderer 运行期边界退役（web RPC 边界随 apps/web 退役归 1.8——1.7 出表；pin 改锚新拓扑：RPC 规则不复在场）', () => {
    const imp = read('lints/lint-imports.mjs')
    expect(imp).not.toContain('(?:core|knowledge)')
    expect(imp).not.toContain('运行期边界')
  })

  it('plugins 只依赖 lib 铁律就位（plugins/* 禁 import 非 lib-* 的 @dsh-forge/*；存量清账后零容忍）', () => {
    const imp = read('lints/lint-imports.mjs')
    expect(imp).toContain('plugins 只依赖 lib')
    // 规则本体：非 lib- 前缀的 @dsh-forge/* 即违规（白名单只放 lib-*）
    expect(imp).toMatch(/\(\?!lib-\)/)
    // 基线已清账退役：基线文件与加载段不复存在
    expect(
      existsSync(join(ROOT, 'lints/lint-imports.plugins-baseline.json')),
    ).toBe(false)
    expect(imp).not.toContain('plugins-baseline.json')
    expect(imp).not.toContain('待清账')
    // lib-api 裸根禁令：plugins/* 只许 @dsh-forge/lib-api/<域>，裸根即违规；其它 lib-* 裸根不限
    expect(imp).toContain('lib-api 裸根')
    expect(imp).toMatch(/lib-api\['"\]/)
    // 零空白形态也拦截：from 分支收紧为 from\s*（判例：`from'@dsh-forge/lib-api'` 曾绕过）
    expect(imp).toMatch(
      /from\\s\*\|import\\s\*\\\(\\s\*\|require\\s\*\\\(\\s\*\)\['"\]@dsh-forge\\\/lib-api/,
    )
    // plugins/* 单独枚举（host/ui/shared/src 四目录；1.8 起不走 SCAN 表——packages/core watch 面随 1.15 退役，plugins 枚举为唯一扫描面）
    expect(imp).toContain('walkPluginsSources')
    expect(imp).toMatch(
      /PLUGINS_SUBDIRS\s*=\s*\['host',\s*'ui',\s*'shared',\s*'src'\]/,
    )
    // 负样例自证在场（lint-selftest FIXTURES 含 plugins 铁律与 lib-api 裸根负样例）
    const selftest = read('lints/lint-selftest.mjs')
    expect(selftest).toContain('plugins 只依赖 lib')
    expect(selftest).toContain('lib-api 裸根')
  })

  it('lint-tool-schema 基线（存在时）：计数级映射（文件 → 违规条数）、条目文件均在场、试点文件不在列——未迁移工具清账后缩空即删', () => {
    const baseline = join(ROOT, 'lints/lint-tool-schema.baseline.json')
    // 缩空即删（AGENTS §1.11）：基线文件缺席 = 已清账，合法终态
    if (!existsSync(baseline)) return
    const files = JSON.parse(readFileSync(baseline, 'utf8')).files as Record<
      string,
      number
    >
    expect(typeof files).toBe('object')
    expect(Array.isArray(files)).toBe(false)
    for (const rel of Object.keys(files))
      expect(existsSync(join(ROOT, rel))).toBe(true)
    expect(Object.keys(files)).not.toContain(
      'plugins/markdown-kit/host/tools/validate-mermaid.ts',
    )
  })

  it('负样例自证脚本就位（种植 → 拦截断言 → 清理）且入 G0（lint:tokens 随 apps/web 退役归 1.8——1.7 出表）', () => {
    expect(existsSync(join(ROOT, 'lints/lint-selftest.mjs'))).toBe(true)
    expect(lintChainHas('lint:selftest'))
  })
})

describe('AC5 G0–G2 门脚本与测试基座', () => {
  it('pnpm lint / test = G0 / G1+单测 门入口（test:e2e 脚本随壳池退役归 1.6——1.7 出表）', () => {
    const scripts = readJson('package.json').scripts ?? {}
    expect(scripts.test).toBe('vitest run')
    // 全量 lint 链 = lints/lint-all.mjs 单进程编排（根 lint 脚本只调它——不再逐段起 pnpm）
    expect(scripts.lint).toBe('node lints/lint-all.mjs')
    // G0 = oxlint + 规则自证 + tsc（project references 全拓扑）
    expect(lintChainHas('lint:ox'))
    expect(lintChainHas('lint:types'))
    expect(lintChainHas('lint:test-types'))
  })

  it('vitest 基座就位（Playwright 壳池配置与 canary 随壳退役归 1.5——1.7 出表）', () => {
    expect(existsSync(join(ROOT, 'vitest.config.ts'))).toBe(true)
  })
})

describe('Hard Rule 2 子模块占位（按设计定位标注建立；apps/* 占位随壳退役出表——1.7）', () => {
  const submodules = [
    'plugins/project/ui/add-project',
    'plugins/knowledge/host/tools',
    'plugins/knowledge/host/prompt',
    // plugin-spec 1.8 提示段迁入——prompt 定位归 plugins/spec/host/prompt
    'plugins/spec/host/prompt',
  ] as const

  it.each(submodules)('%s/ 定位标注 README 就位', (dir) => {
    expect(existsSync(join(ROOT, dir, 'README.md'))).toBe(true)
  })

  it('工件入口占位就位（apps/* 入口随壳退役出表——1.7；packages/core 入口随 1.15 退役出表）', () => {
    for (const f of [
      'plugins/knowledge/host/index.ts',
      'plugins/spec/host/index.ts',
    ]) {
      expect(existsSync(join(ROOT, f))).toBe(true)
    }
  })
})
