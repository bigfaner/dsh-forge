// forge:tenets / forge:doc-style 段契约（prompt-consolidation B3a——段归属归 project 插件：
// 注册面 name/order、md 内联同构、渲染结果逐字等于期望文件、doc-style 经 wrapXmlBlock 包裹、
// 目录占位符替换与 git/退路条件行、lib/api 退役导出零消费）。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  FORGE_TENETS_SECTION_NAME,
  FORGE_TENETS_SECTION_ORDER,
  renderTenetsDocLocations,
  renderTenetsSection,
  type TenetsDirs,
} from '../../host/prompt/tenets.js'
import {
  FORGE_DOC_STYLE_SECTION_NAME,
  FORGE_DOC_STYLE_SECTION_ORDER,
  renderDocStyleSection,
} from '../../host/prompt/doc-style.js'
import type { ProjectPortsSnapshot } from '@dsh-forge/lib-api/plugin-events'
import type { ProjectResolution } from '@dsh-forge/lib-api/ports'
import type { DirKeyEntryRecord } from '../../host/dirs/anchors.js'
import {
  installProjectPromptSections,
  resolveTenetsFacts,
  type ForgePromptSection,
  type PortsOf,
  type PromptAssemblyFace,
  type PromptCtxFace,
  type WaterfallListener,
} from '../../host/prompt/index.js'
import {
  TENETS_COMMUNICATION_MD,
  TENETS_DOC_LOCATIONS_MD,
  DOC_STYLE_MD,
} from '../../host/prompt/prompts.js'
import {
  FORGE_DOC_STYLE_SECTION_NAME as DIRS_DOC_STYLE_NAME,
  FORGE_DOC_STYLE_SECTION_ORDER as DIRS_DOC_STYLE_ORDER,
  renderDocStyleSection as dirsRenderDocStyleSection,
} from '../../host/dirs/doc-style.js'

const HERE = join(import.meta.dirname, '..', '..')
/** LF 归一读文件（md-inline 构建期内联同构口径）；去尾换行（文件惯例 vs 渲染产物） */
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

/** 目录事实现查 fixture（虚构绝对路径，行尾带 Windows 分隔符——与 spec 渲染示意同径） */
const DIRS: TenetsDirs = {
  docsRoot: 'Z:\\proj\\demo\\.forge\\',
  specsBase: 'Z:\\proj\\demo\\.forge\\specs\\',
  probes: 'Z:\\proj\\demo\\.forge\\probes\\',
  spikes: 'Z:\\proj\\demo\\.forge\\spikes\\',
  tmp: 'Z:\\proj\\demo\\.forge\\tmp\\',
  roundtables: 'Z:\\proj\\demo\\.forge\\roundtables\\',
}

describe('forge:tenets 段（project 注册契约）', () => {
  it('段名/段序（prompt-consolidation 段序表：order 510）', () => {
    expect(FORGE_TENETS_SECTION_NAME).toBe('forge:tenets')
    expect(FORGE_TENETS_SECTION_ORDER).toBe(510)
  })

  it('内联同构：两 md 常量 === prompts/ 文件内容（LF 归一）', () => {
    expect(TENETS_COMMUNICATION_MD).toBe(
      readLf(join('prompts', 'tenets-communication.md')),
    )
    expect(TENETS_DOC_LOCATIONS_MD).toBe(
      readLf(join('prompts', 'tenets-doc-locations.md')),
    )
  })

  it('主会话渲染逐字等于期望文件（交流方式在前、文档位置在后；可查目录 + git 句）', () => {
    const rendered = renderTenetsSection({
      role: 'main',
      isGit: true,
      dirs: DIRS,
    })
    expect(rendered).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'tenets-main.expect.md')),
    )
    expect(rendered.indexOf('### 交流方式')).toBeLessThan(
      rendered.indexOf('### 文档位置与存储约束'),
    )
  })

  it('子会话渲染逐字等于期望文件（仅文档位置与存储约束；不含交流方式）', () => {
    const rendered = renderTenetsSection({
      role: 'subagent',
      isGit: true,
      dirs: DIRS,
    })
    expect(rendered).toBe(
      readLf(join('tests', 'fixtures', 'prompts', 'tenets-sub.expect.md')),
    )
    expect(rendered).not.toContain('交流方式')
  })

  it('目录不可查退路逐字等于期望文件（六占位符退相对根记法 + 退路指引行）', () => {
    const rendered = renderTenetsSection({
      role: 'subagent',
      isGit: false,
      dirs: undefined,
    })
    expect(rendered).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'tenets-dirs-fallback.expect.md'),
      ),
    )
  })

  it('git 句按归属条件追加于「存储约束」末尾：非 git 不出 git 句', () => {
    const body = renderTenetsDocLocations({ isGit: false, dirs: DIRS })
    expect(body).not.toContain('项目为 git 仓库')
    expect(body).not.toContain('以上目录的绝对路径经 forge_dirs 查询')
  })

  it('段文本禁裸 {{（SystemPrompt 插值炸渲染防护）', () => {
    const main = renderTenetsSection({ role: 'main', isGit: true, dirs: DIRS })
    expect(main).not.toContain('{{')
  })
})

describe('forge:doc-style 段（project 注册契约）', () => {
  it('段名/段序（prompt-consolidation 段序表：order 520）', () => {
    expect(FORGE_DOC_STYLE_SECTION_NAME).toBe('forge:doc-style')
    expect(FORGE_DOC_STYLE_SECTION_ORDER).toBe(520)
  })

  it('内联同构：DOC_STYLE_MD 常量 === prompts/doc-style.md 文件内容（LF 归一）', () => {
    expect(DOC_STYLE_MD).toBe(readLf(join('prompts', 'doc-style.md')))
  })

  it('渲染结果逐字等于期望文件（ADR 目录占位符替换 + doc-style 标签包裹）', () => {
    expect(
      renderDocStyleSection({ adrDir: 'Z:\\proj\\demo\\.forge\\adr\\' }),
    ).toBe(
      readLf(
        join('tests', 'fixtures', 'prompts', 'doc-style.expect.md'),
      ).replace(/\n+$/, ''),
    )
  })

  it('经 wrapXmlBlock 包裹：doc-style 标签行独立成 HTML 块（开标签后/闭标签前各留空行）', () => {
    const rendered = renderDocStyleSection({ adrDir: 'Z:\\x\\adr\\' })
    expect(rendered.startsWith('<doc-style>\n\n')).toBe(true)
    expect(rendered.endsWith('\n\n</doc-style>')).toBe(true)
    expect(rendered).toContain('落 `Z:\\x\\adr\\YYYY-MM-DD-{slug}.md`，进 git')
  })

  it('目录不可查退路：ADR 目录退 .forge/adr/', () => {
    expect(renderDocStyleSection()).toContain(
      '落 `.forge/adr/YYYY-MM-DD-{slug}.md`，进 git',
    )
  })
})

describe('host/dirs 出口（本地实现切面）', () => {
  it('doc-style 出口与 host/prompt 本地实现同源（段名/段序/渲染三导出不再指向 lib/api）', () => {
    expect(DIRS_DOC_STYLE_NAME).toBe(FORGE_DOC_STYLE_SECTION_NAME)
    expect(DIRS_DOC_STYLE_ORDER).toBe(FORGE_DOC_STYLE_SECTION_ORDER)
    expect(dirsRenderDocStyleSection()).toBe(renderDocStyleSection())
  })
})

describe('installProjectPromptSections（官方 systemPrompt.section 正门装配）', () => {
  /** systemPrompt + 事件总线最小桩（捕获注册面与 waterfall 监听；reflect 只承载 dirKeys
   *  声明拉取——M2 起五缝端口经 portsOf 闭包注入，零反射） */
  function stubCtx(): {
    ctx: PromptCtxFace
    sections: ForgePromptSection[]
    listeners: Record<string, WaterfallListener[]>
  } {
    const sections: ForgePromptSection[] = []
    const listeners: Record<string, WaterfallListener[]> = {}
    const ctx: PromptCtxFace = {
      systemPrompt: {
        section: (section: ForgePromptSection) => {
          sections.push(section)
          return () => {
            const index = sections.indexOf(section)
            if (index !== -1) sections.splice(index, 1)
          }
        },
      },
      on: (event, listener) => {
        ;(listeners[event] ??= []).push(listener)
        return () => undefined
      },
      reflect: {
        get: () => undefined,
        props: {},
      },
    }
    return { ctx, sections, listeners }
  }

  function initialTextOf(section: ForgePromptSection): string {
    return typeof section.text === 'function' ? section.text({}) : section.text
  }

  function settledOf(): PromptAssemblyFace {
    return { sections: [], contexts: [], variables: {} }
  }

  it('两段注册到 systemPrompt.section（name/order = 段序表 510/520），disposer 全撤', () => {
    const { ctx, sections } = stubCtx()
    const dispose = installProjectPromptSections(ctx)
    expect(sections.map((s) => s.name).sort()).toEqual([
      'forge:doc-style',
      'forge:tenets',
    ])
    expect(sections.find((s) => s.name === 'forge:tenets')?.order).toBe(510)
    expect(sections.find((s) => s.name === 'forge:doc-style')?.order).toBe(520)
    dispose()
    expect(sections.length).toBe(0)
  })

  it('waterfall：归属未定 = 段文本退相对根记法（不改写）', async () => {
    const { ctx, sections, listeners } = stubCtx()
    installProjectPromptSections(ctx)
    const listener = listeners['system-prompt/assemble']?.at(0)
    if (listener === undefined)
      throw new Error('expected system-prompt/assemble listener registered')
    const assembly: PromptAssemblyFace = {
      sections: sections.map((s) => ({
        name: s.name,
        text: initialTextOf(s),
      })),
      contexts: [],
      variables: {},
    }
    // portsOf 缺席 = 归属解析端口缺席 → facts undefined → 段文本保持相对根记法（退路形态）
    await listener(
      assembly,
      { agent: { session: { header: { cwd: 'Z:\\ws' } } } },
      async () => settledOf(),
    )
    expect(
      assembly.sections.find((s) => s.name === 'forge:tenets')?.text,
    ).toContain('文档根：`.forge/`')
  })

  /** 目录事实可查装配桩：fake 目录键返回样本路径（workspaceRoot = Z:\proj\demo，Windows 分隔符） */
  function resolvableCtx() {
    const ws = join('Z:', 'proj', 'demo')
    const anchors = [
      {
        dirKey: 'project.docs_dir',
        dir: join(ws, '.forge', 'docs'),
        description: '',
      },
      {
        dirKey: 'project.probes_dir',
        dir: join(ws, '.forge', 'probes'),
        description: '',
      },
      {
        dirKey: 'project.spikes_dir',
        dir: join(ws, '.forge', 'spikes'),
        description: '',
      },
      {
        dirKey: 'project.tmp_dir',
        dir: join(ws, '.forge', 'tmp'),
        description: '',
      },
    ]
    const specDirEntry = {
      description: '规格目录',
      deps: ['workspaceRoot'],
      params: ['slug'],
      resolve: (
        deps: Record<string, string>,
        params: Record<string, string>,
      ): string =>
        join(deps.workspaceRoot ?? '', '.forge', 'specs', params.slug ?? ''),
    }
    const base = stubCtx()
    const portsOf: PortsOf = (): ProjectPortsSnapshot => ({
      'forge.projectResolution': {
        resolveProject: async () =>
          ({
            projectId: 'p1',
            projectRoot: join(ws, 'ws-a'),
            isGit: true,
          }) satisfies ProjectResolution,
        getWorktreeDir: () => join(ws, 'ws-a', '.forge', 'worktrees'),
      },
      'forge.dirFacts': {
        listAnchors: async () => anchors,
        resolveDestination: async () => '',
        audit: () => ({
          missingPartitions: [],
          misplacedDirs: [],
          strayFiles: [],
        }),
      },
    })
    const ctx: PromptCtxFace = {
      ...base.ctx,
      reflect: {
        props: { 'dirKeys.spec': true },
        get(name: string) {
          if (name === 'dirKeys.spec')
            // @ts-expect-error 拉取缝靶数据（条目按声明方实形构造——形状校验由拉取缝承担）
            return { 'spec.dir': specDirEntry } as DirKeyEntryRecord
          return undefined
        },
      },
    }
    return {
      ctx,
      portsOf,
      ws,
      sections: base.sections,
      listeners: base.listeners,
    }
  }

  describe('目录事实可查（fake 目录键样本路径——prompt-consolidation/pr3a）', () => {
    it('resolveTenetsFacts：文档根与四目录 = 绝对路径（行尾分隔符随样本路径）', async () => {
      const { ctx, portsOf, ws } = resolvableCtx()
      const facts = await resolveTenetsFacts(ctx, portsOf, join(ws, 'ws-a'))
      expect(facts).toEqual({
        isGit: true,
        dirs: {
          docsRoot: join(ws, '.forge') + '\\',
          specsBase: join(ws, '.forge', 'specs') + '\\',
          probes: join(ws, '.forge', 'probes') + '\\',
          spikes: join(ws, '.forge', 'spikes') + '\\',
          tmp: join(ws, '.forge', 'tmp') + '\\',
          roundtables: join(ws, '.forge', 'roundtables') + '\\',
        },
      })
    })

    it('waterfall：tenets 段文档根与四目录均绝对路径，不含 .forge/ 相对根记法；分隔符随样本路径', async () => {
      const { ctx, portsOf, ws, sections, listeners } = resolvableCtx()
      installProjectPromptSections(ctx, undefined, portsOf)
      const listener = listeners['system-prompt/assemble']?.at(0)
      if (listener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const assembly: PromptAssemblyFace = {
        sections: sections.map((s) => ({
          name: s.name,
          text: initialTextOf(s),
        })),
        contexts: [],
        variables: {},
      }
      await listener(
        assembly,
        { agent: { session: { header: { cwd: join(ws, 'ws-a') } } } },
        async () => settledOf(),
      )
      const tenets = assembly.sections.find(
        (s) => s.name === 'forge:tenets',
      )?.text
      if (tenets === undefined)
        throw new Error('expected forge:tenets section text')
      expect(tenets).toContain(`文档根：\`${join(ws, '.forge')}\\\``)
      expect(tenets).toContain(
        `${join(ws, '.forge', 'specs')}\\{slug}\\spec.md`,
      )
      expect(tenets).toContain(`${join(ws, '.forge', 'probes')}\\`)
      expect(tenets).toContain(`${join(ws, '.forge', 'spikes')}\\`)
      expect(tenets).toContain(`${join(ws, '.forge', 'tmp')}\\`)
      expect(tenets).toContain(`${join(ws, '.forge', 'roundtables')}\\{slug}\\`)
      expect(tenets).not.toContain('.forge/')
      expect(tenets).not.toContain('以上目录的绝对路径经 forge_dirs 查询')
    })

    it('waterfall：doc-style 段 ADR 落点 = 含真实项目根的绝对路径', async () => {
      const { ctx, portsOf, ws, sections, listeners } = resolvableCtx()
      installProjectPromptSections(ctx, undefined, portsOf)
      const listener = listeners['system-prompt/assemble']?.at(0)
      if (listener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const assembly: PromptAssemblyFace = {
        sections: sections.map((s) => ({
          name: s.name,
          text: initialTextOf(s),
        })),
        contexts: [],
        variables: {},
      }
      await listener(
        assembly,
        { agent: { session: { header: { cwd: join(ws, 'ws-a') } } } },
        async () => settledOf(),
      )
      const docStyle = assembly.sections.find(
        (s) => s.name === 'forge:doc-style',
      )?.text
      if (docStyle === undefined)
        throw new Error('expected forge:doc-style section text')
      expect(docStyle).toContain(
        `落 \`${join(ws, '.forge', 'adr')}\\YYYY-MM-DD-{slug}.md\`，进 git`,
      )
      expect(docStyle).not.toContain('.forge/adr/')
    })
  })
})
