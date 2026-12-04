// 1.4 AC2 pin：profile 模板首启落地 {profile-dir} + 幂等不重写 + 模板内容形状
//（官方行 + 产品 insert 行 = PRODUCT_PLUGINS 配置派生——knowledge 1.9 A5 重开放：
// 全局装载 + 随包，dev / 打包两形态同含行）+ dev 形态文件同步。
// M3 3.7 增：ui-settings 开关行首启预置（模板补行 + 增量补行 id 键控——此后归用户运行时）。
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ensureProfileMaterialized } from './materialize.js'
import { DSH_STACK_VERSION, PROFILE_ROOT_BOOTSTRAP, PROFILE_TEMPLATE_FILES, productUserLayerInsertEntry, UI_SETTINGS_PRESET_ROW } from './template.js'
import { PRODUCT_PLUGINS } from '@dsh-forge/lib-api/product-plugins'

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-forge-profile-'))
})
afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('AC2 首启落地：模板三件 + 空根兜底', () => {
  it('首启 created = 全量四文件，内容与模板常量逐字节一致', () => {
    const first = ensureProfileMaterialized(dir)
    expect([...first.created].sort()).toEqual(
      ['cordis.patch.yml', 'cordis.yml', 'package.json', 'pnpm-workspace.yaml'].sort(),
    )
    expect(first.kept).toEqual([])
    for (const [name, content] of Object.entries(PROFILE_TEMPLATE_FILES)) {
      expect(readFileSync(join(dir, name), 'utf8')).toBe(content)
    }
    expect(readFileSync(join(dir, PROFILE_ROOT_BOOTSTRAP.name), 'utf8')).toBe(PROFILE_ROOT_BOOTSTRAP.content)
  })

  it('package.json 模板：官方 web bundles 精确 pin + dsh.profile.bundles', () => {
    const pkg = JSON.parse(PROFILE_TEMPLATE_FILES['package.json']!) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    expect(pkg.dependencies).toEqual({
      '@deepseek-ai/cordis-plugin-group': '~1.0.4',
      '@deepseek-ai/dsh': DSH_STACK_VERSION,
      '@deepseek-ai/dsh-base': DSH_STACK_VERSION,
      '@deepseek-ai/dsh-web-app': DSH_STACK_VERSION,
    })
    expect(pkg.dsh.profile.bundles).toEqual(['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
  })

  it('bug: 模板缺 boot 链树依赖行——打包形态用户装插件物化树后恒无法启动（fix-20 只同步了 profile.dev，模板漏同步；2026-10-19 D:\\software\\dsh-forge 部署机事故）', () => {
    const pkg = JSON.parse(PROFILE_TEMPLATE_FILES['package.json']!) as {
      dependencies: Record<string, string>
    }
    // @deepseek-ai/dsh = boot 链两件之二：不在 dsh-base/dsh-web-app 依赖闭包，树物化时
    // 永不进树 → fix-20 半树守卫 fail-closed 拒启（dev 形态 profile.dev 先例行）
    expect(pkg.dependencies['@deepseek-ai/dsh']).toBe(DSH_STACK_VERSION)
    // cordis-plugin-group = dsh-app-boot 六 peer 中唯一不被任何正常依赖携带者
    // （autoInstallPeers: false 下其余五件经闭包 hoist 进树，唯它缺席）→ 齐树后
    // dsh-app-boot 树内 import 必崩（版本范围对齐 dsh-app-boot peerDependencies 声明）
    expect(pkg.dependencies['@deepseek-ai/cordis-plugin-group']).toBe('~1.0.4')
  })

  it('cordis.patch.yml 模板：官方行 + client-hmr 置停 + 产品 insert 行 = PRODUCT_PLUGINS 配置派生（单一配置源：userLayerRow 门——翻转布尔即行增减，不改模板代码；现值 core / expert-squad / knowledge 开——knowledge 1.9 A5 重开放）', () => {
    const patch = PROFILE_TEMPLATE_FILES['cordis.patch.yml']!
    expect(patch).toContain('- id: system-prompt')
    // client-hmr 置停（2.7）：全图 sync 对账掉掌舵产品行——S2 残留 #3 的 profile 面处置
    expect(patch).toContain('- id: client-hmr')
    expect(patch).toContain('disabled: true')
    // insert 块 = 配置派生全集（行 config 不在用户层书写——dbFile / tasksHome /
    // skills 挂载目录 = boot overlay 装配期注入）
    const expectedRows = Object.entries(PRODUCT_PLUGINS)
      .filter(([, toggle]) => toggle.userLayerRow)
      .flatMap(([key]) => {
        const short = key.split('/').pop()!
        return [`    - id: dsh-forge-${short}`, `      name: '@dsh-forge/${short}'`]
      })
    expect(expectedRows.length, '配置应至少含一个 userLayerRow 行（全关 = 打包形态零产品服务——疑配置误改）').toBeGreaterThan(0)
    expect(patch).toContain(['- insert:', ...expectedRows].join('\n'))
    // 现值 pin：knowledge 开（1.9 A5 重开放——阶段①地基落位，全局装载 + 随包）；
    // dir = 迁移批1.3 root 级 plugins/knowledge 居所声明（expert-squad 行同型）
    expect(PRODUCT_PLUGINS['knowledge']).toEqual({ userLayerRow: true, dir: 'plugins/knowledge' })
    expect(patch).toContain("name: '@dsh-forge/knowledge'")
    // 预设携带插件不入配置表（行在预设底稿内——产品裁决 2026-10-09 标准模式零 forge
    // 面；staging 由 assemble 从底稿扫描 + 依赖闭包自动推导）
    expect(PRODUCT_PLUGINS).not.toHaveProperty('plugin-forge')
    expect(patch).not.toContain("name: '@dsh-forge/plugin-forge'")
  })

  it('pnpm-workspace.yaml 模板：hoisted + autoInstallPeers false（S1 pin 形状）', () => {
    const ws = PROFILE_TEMPLATE_FILES['pnpm-workspace.yaml']!
    expect(ws).toContain('nodeLinker: hoisted')
    expect(ws).toContain('autoInstallPeers: false')
  })
})

describe('AC2 幂等：重复启动不重写', () => {
  it('二次落地 created=[] kept=全量，文件 mtime 不变', () => {
    const before = statSync(join(dir, 'cordis.patch.yml')).mtimeMs
    const second = ensureProfileMaterialized(dir)
    expect(second.created).toEqual([])
    expect([...second.kept].sort()).toEqual(
      ['cordis.patch.yml', 'cordis.yml', 'package.json', 'pnpm-workspace.yaml'].sort(),
    )
    expect(statSync(join(dir, 'cordis.patch.yml')).mtimeMs).toBe(before)
  })

  it('用户已改写的 cordis.patch.yml 原样保留（不回写模板；3.7 起仅增量补 ui-settings 行）', () => {
    const custom = '# user-owned layer\n- id: system-prompt\n  config: {}\n'
    writeFileSync(join(dir, 'cordis.patch.yml'), custom, 'utf8')
    const again = ensureProfileMaterialized(dir)
    expect(again.created).toEqual([])
    // 3.7 增量补行（id 键控）：用户内容逐字保留 + ui-settings 开关行尾置补写（老用户升级径）
    const after = readFileSync(join(dir, 'cordis.patch.yml'), 'utf8')
    expect(after.startsWith(custom)).toBe(true)
    expect(after).toContain('- id: ui-settings\n  config:\n    enabled: true')
  })

  it('bug 6de958b6：老用户 cordis.patch.yml 缺新增产品插件行 → 增量补 insert 行（老用户升级径）；已补行二次稳态零动作；用户自有内容逐字保留', () => {
    const oldDir = join(dir, 'missing-product-row')
    mkdirSync(oldDir, { recursive: true })
    // 老用户现场：修复前建档（无 expert-squad 行——PRODUCT_PLUGINS 该行后加）
    const oldPatch = '# dsh-forge product profile user layer\n- insert:\n    - id: dsh-forge-core\n      name: \'@dsh-forge/core\'\n'
    writeFileSync(join(oldDir, 'cordis.patch.yml'), oldPatch, 'utf8')
    const result = ensureProfileMaterialized(oldDir)
    expect(result.patched).toContain('cordis.patch.yml')
    const after = readFileSync(join(oldDir, 'cordis.patch.yml'), 'utf8')
    // 用户自有内容逐字保留 + 缺失的产品插件行补齐（userLayerRow 全集）
    expect(after.startsWith(oldPatch)).toBe(true)
    expect(after).toContain('- id: dsh-forge-expert-squad')
    expect(after).toContain("name: '@dsh-forge/expert-squad'")
    // 二次稳态：行在场不再补写
    const stable = ensureProfileMaterialized(oldDir)
    expect(stable.patched).toEqual([])
  })

  it('bug 6de958b6：行已存在（含用户自写变体）不重复补写', () => {
    const hasRowDir = join(dir, 'has-product-row')
    mkdirSync(hasRowDir, { recursive: true })
    const withRow =
      '# user layer\n- id: ui-settings\n  config:\n    enabled: true\n- insert:\n    - id: dsh-forge-core\n      name: \'@dsh-forge/core\'\n    - id: dsh-forge-knowledge\n      name: \'@dsh-forge/knowledge\'\n    - id: dsh-forge-expert-squad\n      name: \'@dsh-forge/expert-squad\'\n    - id: dsh-forge-markdown-kit\n      name: \'@dsh-forge/markdown-kit\'\n'
    writeFileSync(join(hasRowDir, 'cordis.patch.yml'), withRow, 'utf8')
    const result = ensureProfileMaterialized(hasRowDir)
    expect(result.patched).toEqual([])
    expect(readFileSync(join(hasRowDir, 'cordis.patch.yml'), 'utf8')).toBe(withRow)
  })
})

describe('落地机制边界', () => {
  it('深层不存在路径自动建目录', () => {
    const deep = join(dir, 'a', 'b', 'c', 'profile')
    const result = ensureProfileMaterialized(deep)
    expect(result.created).toHaveLength(4)
    expect(existsSync(join(deep, 'package.json'))).toBe(true)
  })

  it('部分已存在时仅补缺失文件', () => {
    const partial = join(dir, 'partial')
    mkdirSync(partial, { recursive: true })
    writeFileSync(join(partial, 'package.json'), '{"name":"kept"}', 'utf8')
    const result = ensureProfileMaterialized(partial)
    expect(result.created.sort()).toEqual(['cordis.patch.yml', 'cordis.yml', 'pnpm-workspace.yaml'].sort())
    expect(result.kept).toEqual(['package.json'])
    expect(readFileSync(join(partial, 'package.json'), 'utf8')).toBe('{"name":"kept"}')
  })
})

describe('M3 3.7 ui-settings 开关行首启预置（行所有权用户侧径）', () => {
  it('模板补行：cordis.patch.yml 模板含开关行 enabled: true（首启替用户写成开）', () => {
    expect(PROFILE_TEMPLATE_FILES['cordis.patch.yml']).toContain('- id: ui-settings\n  config:\n    enabled: true')
    // 模板行与增量补行同源（template.ts 单源常量——两径字面一致）
    expect(PROFILE_TEMPLATE_FILES['cordis.patch.yml']).toContain(UI_SETTINGS_PRESET_ROW)
  })

  it('增量补行（id 键控）：老用户 cordis.patch.yml 无行 → 补写一次（patched 记账）；二次稳态零动作', () => {
    const oldDir = join(dir, 'old-user')
    mkdirSync(oldDir, { recursive: true })
    const legacy = '# legacy profile (pre-M3)\n- id: system-prompt\n  config: {}\n'
    writeFileSync(join(oldDir, 'cordis.patch.yml'), legacy, 'utf8')
    const first = ensureProfileMaterialized(oldDir)
    expect(first.patched).toEqual(['cordis.patch.yml'])
    const patchedText = readFileSync(join(oldDir, 'cordis.patch.yml'), 'utf8')
    expect(patchedText.startsWith(legacy)).toBe(true)
    expect(patchedText).toContain('- id: ui-settings\n  config:\n    enabled: true')
    // 行在场 → 不再触碰（mtime 稳态）
    const mtime = statSync(join(oldDir, 'cordis.patch.yml')).mtimeMs
    const second = ensureProfileMaterialized(oldDir)
    expect(second.patched).toEqual([])
    expect(statSync(join(oldDir, 'cordis.patch.yml')).mtimeMs).toBe(mtime)
  })

  it('行在场不覆盖：用户已改值（enabled: false）原样保留——此后归用户运行时；缺失产品行仍补齐（bug 6de958b6）', () => {
    const userDir = join(dir, 'user-owned')
    mkdirSync(userDir, { recursive: true })
    const userChoice = '- id: ui-settings\n  config:\n    enabled: false\n'
    writeFileSync(join(userDir, 'cordis.patch.yml'), `# user layer\n${userChoice}`, 'utf8')
    const result = ensureProfileMaterialized(userDir)
    // 用户自有 ui-settings 行（enabled: false）逐字保留不覆盖；缺失的产品插件行补齐
    const after = readFileSync(join(userDir, 'cordis.patch.yml'), 'utf8')
    expect(after.startsWith(`# user layer\n${userChoice}`)).toBe(true)
    expect(after).toContain('enabled: false')
    expect(after).toContain('- id: dsh-forge-core')
    expect(after).toContain('- id: dsh-forge-expert-squad')
    expect(result.patched).toEqual(['cordis.patch.yml'])
  })

  it('行锚精确：ui-settings-general 等前缀行不误判（insert 块内缩进行不匹配顶层行锚）', () => {
    const tricky = join(dir, 'tricky')
    mkdirSync(tricky, { recursive: true })
    writeFileSync(
      join(tricky, 'cordis.patch.yml'),
      ['- id: ui-settings-general', '  config: {}', '- insert:', '    - id: ui-settings-account', "      name: '@deepseek-ai/dsh-client-ui-settings-account'", ''].join('\n'),
      'utf8',
    )
    const result = ensureProfileMaterialized(tricky)
    expect(result.patched).toEqual(['cordis.patch.yml']) // 前缀行/缩进行 ≠ ui-settings 行 → 补写
    expect(readFileSync(join(tricky, 'cordis.patch.yml'), 'utf8')).toMatch(/^- id: ui-settings$/m)
  })
})

describe('closure：PRODUCT_PLUGINS userLayerRow ↔ materialize 增量补行闭环（发版新增产品插件 → 老用户升级自动补行）', () => {
  const userLayerShorts = Object.entries(PRODUCT_PLUGINS)
    .filter(([, toggle]) => toggle.userLayerRow)
    .map(([key]) => key.split('/').pop()!)

  it('每个 userLayerRow 插件的 productUserLayerInsertEntry 补行均可被 materialize id 键控识别且幂等（逐插件缺席现场 → 补行恰一次 → 重复跑零动作不重复写）', () => {
    expect(userLayerShorts.length, '配置应至少含一个 userLayerRow 行（全关 = 闭环扫描面失效）').toBeGreaterThan(0)
    for (const short of userLayerShorts) {
      const oldDir = join(dir, `closure-${short}`)
      mkdirSync(oldDir, { recursive: true })
      // 老用户现场：其余产品行在场、唯独缺本插件行（该插件发版前建档的升级前快照）
      const others = userLayerShorts
        .filter((s) => s !== short)
        .map((s) => productUserLayerInsertEntry(s))
      writeFileSync(join(oldDir, 'cordis.patch.yml'), `${others.join('\n')}${others.length > 0 ? '\n' : ''}`, 'utf8')
      const first = ensureProfileMaterialized(oldDir)
      expect(first.patched, `${short} 缺行应触发补行`).toContain('cordis.patch.yml')
      const after = readFileSync(join(oldDir, 'cordis.patch.yml'), 'utf8')
      // 补行形制 = productUserLayerInsertEntry 产物（id 键控识别 + name 行同源）
      expect(after).toContain(productUserLayerInsertEntry(short))
      // 幂等：id 键控行恰一次（重复跑不重复写）
      const rowHits = after.match(new RegExp(`^\\s*- id:\\s*dsh-forge-${short}\\s*$`, 'gm'))
      expect(rowHits, `${short} 补行应恰一次`).toHaveLength(1)
      const second = ensureProfileMaterialized(oldDir)
      expect(second.patched, `${short} 行在场后重复跑应零动作`).toEqual([])
      expect(readFileSync(join(oldDir, 'cordis.patch.yml'), 'utf8')).toBe(after)
    }
  })
})

describe('dev 形态文件同步 pin（apps/host/profile.dev ↔ 打包模板）', () => {
  const devDir = join(import.meta.dirname, '..', '..', 'profile.dev')
  it('package.json：官方 bundle 行与模板逐键一致 + 产品插件 link 三件与原生依赖兜底（4.2 dev 直链）', () => {
    const dev = JSON.parse(readFileSync(join(devDir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
      dsh: { profile: { bundles: string[] } }
    }
    const packaged = JSON.parse(PROFILE_TEMPLATE_FILES['package.json']!) as typeof dev
    // 官方 bundle 逐键一致（模板全集 ⊆ dev——dev 另有产品插件行）
    for (const [name, version] of Object.entries(packaged.dependencies)) {
      expect(dev.dependencies[name], `dev profile 缺官方行 ${name}`).toBe(version)
    }
    // dev bundles = 模板官方两行 + expert-squad 行（bundle 形态恢复裁决：包重声明
    // dsh.bundle——dev 装载走 bundle 选择（plugins.bundle.config 单入口），插件页呈现
    // 单源 = 已安装卡片（官方组 plugins.item 条目注册已退役）。snapnote 分支未合入本
    // 分支——dev bundles 三层为当前事实，判例 d59e9026 同径）。
    expect(dev.dsh.profile.bundles).toEqual([...packaged.dsh.profile.bundles, '@dsh-forge/expert-squad'])
    // dev 直链 workspace 构建产物（4.2：装载面 = loader 行 import 以 profileDir 为锚）
    expect(dev.dependencies['@dsh-forge/core']).toBe('link:../../../packages/core')
    expect(dev.dependencies['@dsh-forge/knowledge']).toBe('link:../../../plugins/knowledge')
    expect(dev.dependencies['@dsh-forge/lib-api']).toBe('link:../../../lib/api')
    // 旧包 @dsh-forge/plugin-forge[+spec] link 已退役（M1 阶段B——依赖出清）
    expect(dev.dependencies['@dsh-forge/plugin-forge']).toBeUndefined()
    expect(dev.dependencies['@dsh-forge/plugin-forge-spec']).toBeUndefined()
    // md-mermaid 迁居批 1.2：root 级 plugins/ 树 link（'/plugins' 前缀推导——project 同型）
    expect(dev.dependencies['@dsh-forge/markdown-kit']).toBe('link:../../../plugins/markdown-kit')
    // expert-squad 批1 包归位（root 级 plugins/ 树）——host 装载表值直拼（批3 pin 姊妹面）
    expect(dev.dependencies['@dsh-forge/expert-squad']).toBe('link:../../../plugins/expert-squad')
    // 1.40 持久层 node:sqlite 迁移：dev profile 零原生依赖兜底（better-sqlite3 退役）
    expect(dev.dependencies['better-sqlite3']).toBeUndefined()
    expect(dev.dependencies['gray-matter']).toBe('4.0.3')
  })
  it('cordis.patch.yml 语义一致（官方行 + client-hmr 置停 + core 产品行启用——4.2 转正；产品裁决 2026-10-09：plugin-forge 移出用户层；knowledge 1.9 A5 重开放——dev 与打包模板同含行）', () => {
    const dev = readFileSync(join(devDir, 'cordis.patch.yml'), 'utf8')
    const packagedPatch = PROFILE_TEMPLATE_FILES['cordis.patch.yml']!
    expect(dev).toContain('- id: system-prompt')
    expect(dev).toContain('- id: client-hmr')
    expect(dev).toContain("name: '@dsh-forge/core'")
    // knowledge 行：dev 与打包模板同含（1.9 A5 重开放——上方模板测试已 pin 在场）
    expect(dev).toContain("name: '@dsh-forge/knowledge'")
    expect(packagedPatch).toContain("name: '@dsh-forge/knowledge'")
    // plugin-forge 行移出（标准模式零 forge 面——forge 工具/技能仅预设组合携带）
    expect(dev).not.toContain("name: '@dsh-forge/plugin-forge'")
    expect(dev).not.toMatch(/dsh-forge-(core|knowledge)[\s\S]{0,80}disabled/)
    // M3 3.7：ui-settings 开关行（dev = 已落地用户层等价物——语义同步模板补行）
    expect(dev).toContain('- id: ui-settings\n  config:\n    enabled: true')
  })
  it('bug d3f84052：system-prompt 行 = 出厂真 no-op 重述（零 personaSuffix——官方 0.2.2-rc.5 变量注册面仅 provider/model，{{cwd}} 未注册，重述即发送期 prompt 装配失败不落账）', () => {
    const patch = PROFILE_TEMPLATE_FILES['cordis.patch.yml']!
    const dev = readFileSync(join(devDir, 'cordis.patch.yml'), 'utf8')
    for (const [label, text] of [['打包模板', patch], ['dev 形态', dev]] as const) {
      expect(text, `${label} 不得携带 personaSuffix 行`).not.toContain('personaSuffix')
      expect(text, `${label} 不得携带未注册 prompt 变量 {{cwd}}`).not.toContain('{{cwd}}')
    }
  })
  it('pnpm-workspace.yaml 全文一致', () => {
    const dev = readFileSync(join(devDir, 'pnpm-workspace.yaml'), 'utf8')
    expect(dev).toBe(PROFILE_TEMPLATE_FILES['pnpm-workspace.yaml'])
  })
})
