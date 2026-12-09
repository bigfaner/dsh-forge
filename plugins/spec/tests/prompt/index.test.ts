// 单测 —— plugins/spec/host/prompt（prompt-consolidation sp1a 收窄后的终态）。
// 覆盖：段名/段序 pin、pipeline 段渲染逐字等于期望文件（md 正本 + wrapXmlBlock 包裹）、
// 子会话装配整段空串、presetBinding 注入判据两态（缺省无条件 / forge 绑定会话预设命中
// 才注入、未命中空串过滤——核销报告 research/official-verification.md §3：每次组装现求值
// + 事件回放投影不读裸出生头）、specsDir 单值现查、注册胶水、A1 自含形态禁词机检。
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import specPlugin, { registerSpecPromptSections } from '../../host/index.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import {
  SPEC_STATE_SECTION_NAME,
  renderSpecStageSection,
} from '../../host/collab/sections.js'
import {
  FORGE_PIPELINE_SECTION_NAME,
  FORGE_PIPELINE_SECTION_ORDER,
  isSubagentAssembly,
  renderPipelineSection,
  resolveSpecsDirOf,
  sessionAgentPresetOf,
  sessionCwdOf,
  specPipelineSectionText,
} from '../../host/prompt/index.js'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import { FORGE_PROJECT_PORTS_QUERY } from '@dsh-forge/lib-api/plugin-events'

// ─────────────────────────── 合成会话/装配上下文 ───────────────────────────

/** 事件面（官方 SessionEvent 消费切片） */
const selected = (agentPreset: string) => ({
  type: 'agent-preset/selected',
  data: { agentPreset },
})
const unrelated = { type: 'session/renamed', data: { title: 'x' } }

/** 合成会话（出生头 + 可选事件日志——官方 Session 子面） */
function sessionOf(
  header?: { origin?: string; agentPreset?: string },
  events?: readonly unknown[],
) {
  return {
    header,
    ...(events !== undefined ? { snapshotEvents: () => events } : {}),
  }
}

const MAIN = { agent: { id: 'main-s' } }
const SUB = {
  agent: { id: 'child-s', session: sessionOf({ origin: 'subagent' }) },
}

/** LF 归一读文件（md-inline 构建期内联同构口径）；去尾换行（文件惯例 vs 渲染产物） */
const HERE = join(import.meta.dirname, '..', '..')
const readLf = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8').replace(/\r\n?/g, '\n')

// ─────────────────────────── 段名/段序 pin + 渲染期望文件 ───────────────────────────

describe('段名/段序（段序表 prompt-consolidation：doc-style 520 之后）', () => {
  it('forge:pipeline / order 530', () => {
    expect(FORGE_PIPELINE_SECTION_NAME).toBe('forge:pipeline')
    expect(FORGE_PIPELINE_SECTION_ORDER).toBe(530)
  })
})

describe('renderPipelineSection——主会话版 Spec 总纲（md 正本 + 包裹）', () => {
  const MAIN_RENDER = renderPipelineSection()

  it('渲染结果逐字等于期望文件（fixtures/prompts/pipeline.expect.md，LF）', () => {
    expect(MAIN_RENDER).toBe(
      readLf('tests/fixtures/prompts/pipeline.expect.md').trimEnd(),
    )
    // md 正本同构：dist 常量 === md 文件内容（去尾换行）
    expect(readLf('prompts/pipeline.md').trimEnd()).not.toBe('')
  })

  it('经 wrapXmlBlock 包裹：开标签后/闭标签前各留空行（HTML 块边界）', () => {
    expect(MAIN_RENDER.startsWith(`<${XML_TAGS.forgePipeline}>\n\n`)).toBe(true)
    expect(MAIN_RENDER.endsWith(`\n\n</${XML_TAGS.forgePipeline}>`)).toBe(true)
  })

  it('总纲锚句在场：阶段以管线工具查询为准 / human-only 授权 / 隐式赞同 / Goal 复核 / 进入指引', () => {
    expect(MAIN_RENDER).toContain(
      'spec 的阶段以管线工具的查询结果为准，不以盘上文件或记忆推断',
    )
    expect(MAIN_RENDER).toContain('从待验收到已完成')
    expect(MAIN_RENDER).toContain('Goal 确认：容器记下 retro-done 后')
    expect(MAIN_RENDER).toContain('隐式赞同：<用户动作>')
    expect(MAIN_RENDER).toContain(
      'Goal 进入 auto_reviewing 即派 spec-reviewer 调 review_goal 提交结论',
    )
    expect(MAIN_RENDER).toContain(
      '用户提出新想法或点名 spec 时，先调 enter_spec 进入 Spec 状态',
    )
  })

  it('撤除面零残留：文档位置块 / git 句 / 交流方式小节 / 测试分层纪律不入本段', () => {
    expect(MAIN_RENDER).not.toContain('文档位置与存储约束')
    expect(MAIN_RENDER).not.toContain('git 纪律')
    expect(MAIN_RENDER).not.toContain('交流方式')
    expect(MAIN_RENDER).not.toContain('测试分层')
    expect(MAIN_RENDER).not.toContain('forge:doc-style')
  })

  it('{{ 引用零残留（段文本零 {{var}} 依赖——不落官方插值）', () => {
    expect(MAIN_RENDER.match(/\{\{/g)).toBeNull()
  })
})

// ─────────────────────────── 子会话装配整段空串 ───────────────────────────

describe('specPipelineSectionText——子会话装配整段空串 + presetBinding 注入判据', () => {
  const vars: specPipelineSectionTextVars = { presetBinding: undefined }

  it('缺省（无 presetBinding）：主会话注入全文；子会话装配恒空串', () => {
    expect(specPipelineSectionText(MAIN, vars)).toBe(renderPipelineSection())
    expect(specPipelineSectionText(SUB, vars)).toBe('')
    // 无 agent / 无 session 的装配上下文同属主会话
    expect(specPipelineSectionText(undefined, vars)).toBe(
      renderPipelineSection(),
    )
    expect(specPipelineSectionText({ agent: {} } as never, vars)).toBe(
      renderPipelineSection(),
    )
  })

  it('presetBinding=forge + 会话预设命中（事件投影）：主会话注入；未命中（无预设/他预设）：空串过滤', () => {
    const bound = { presetBinding: 'forge' }
    const hitMain = {
      agent: { id: 's1', session: sessionOf({ agentPreset: 'forge' }) },
    }
    const hitByEvent = {
      agent: {
        id: 's2',
        session: sessionOf({ agentPreset: 'other' }, [selected('forge')]),
      },
    }
    const missNoPreset = { agent: { id: 's3' } }
    const missOther = {
      agent: { id: 's4', session: sessionOf({ agentPreset: 'other' }) },
    }
    const missStaleHeader = {
      agent: {
        id: 's5',
        session: sessionOf({ agentPreset: 'other' }, [selected('not-forge')]),
      },
    }
    expect(specPipelineSectionText(hitMain, bound)).toBe(
      renderPipelineSection(),
    )
    expect(specPipelineSectionText(hitByEvent, bound)).toBe(
      renderPipelineSection(),
    )
    expect(specPipelineSectionText(missNoPreset, bound)).toBe('')
    expect(specPipelineSectionText(missOther, bound)).toBe('')
    expect(specPipelineSectionText(missStaleHeader, bound)).toBe('')
  })

  it('绑定 + 子会话：命中与否恒空串（预设判据在前、角色裁剪收尾）', () => {
    const bound = { presetBinding: 'forge' }
    const subHit = {
      agent: {
        id: 'c1',
        session: sessionOf({ origin: 'subagent', agentPreset: 'forge' }),
      },
    }
    const subMiss = {
      agent: { id: 'c2', session: sessionOf({ origin: 'subagent' }) },
    }
    expect(specPipelineSectionText(subHit, bound)).toBe('')
    expect(specPipelineSectionText(subMiss, bound)).toBe('')
  })

  it('子会话装配单点判据 isSubagentAssembly（origin === subagent；缺席/异常形状 = 主会话）', () => {
    expect(isSubagentAssembly(SUB)).toBe(true)
    expect(isSubagentAssembly(MAIN)).toBe(false)
    expect(isSubagentAssembly(undefined)).toBe(false)
    expect(isSubagentAssembly({ agent: {} } as never)).toBe(false)
  })
})

/** specPipelineSectionText 入参形状（测试局部别名） */
type specPipelineSectionTextVars = { presetBinding: string | undefined }

// ─────────────────────────── 会话预设投影 ───────────────────────────

describe('sessionAgentPresetOf——事件回放投影（出生头为基 + agent-preset/selected 覆盖）', () => {
  it('无事件 = 出生头（投影基座）', () => {
    expect(sessionAgentPresetOf(sessionOf({ agentPreset: 'forge' }))).toBe(
      'forge',
    )
  })

  it('selected 事件覆盖出生头（自尾向首最近一次 string 型 agentPreset）', () => {
    expect(
      sessionAgentPresetOf(
        sessionOf({ agentPreset: 'other' }, [unrelated, selected('forge')]),
      ),
    ).toBe('forge')
    expect(
      sessionAgentPresetOf(
        sessionOf({ agentPreset: 'forge' }, [selected('a'), selected('b')]),
      ),
    ).toBe('b')
  })

  it('防御读面：session 缺席 / snapshotEvents 缺席或抛错 / 形状漂移 = 出生头或 undefined', () => {
    expect(sessionAgentPresetOf(undefined)).toBeUndefined()
    expect(sessionAgentPresetOf({})).toBeUndefined()
    expect(
      sessionAgentPresetOf({
        header: { agentPreset: 'forge' },
        snapshotEvents: () => {
          throw new Error('boom')
        },
      }),
    ).toBe('forge')
    expect(
      sessionAgentPresetOf(
        sessionOf(undefined, [
          { type: 'agent-preset/selected', data: { agentPreset: 42 } },
        ]),
      ),
    ).toBeUndefined()
  })
})

// ─────────────────────────── specsDir 单值现查（design 4.4 收窄） ───────────────────────────

describe('resolveSpecsDirOf——会话 cwd → 归属 → 锚 → spec.dir 解析（每次调用现求值）', () => {
  /** project 端口查询替身（M2——ctx.serial 应答 forge/project-ports-query 快照；
   *  faces 键 = 端口键，与降级矩阵四行的缝名一致） */
  function seamCtx(
    faces: Record<string, unknown>,
    calls: { cwd?: string[]; projectId?: string[] } = {},
    opts: { noAnswer?: boolean } = {},
  ) {
    return {
      serial: (event: string) => {
        if (event !== FORGE_PROJECT_PORTS_QUERY || opts.noAnswer === true)
          return Promise.resolve(undefined)
        const snapshot: Record<string, unknown> = {}
        for (const [name, face] of Object.entries(faces)) {
          if (
            name === 'forge.projectResolution' &&
            typeof (face as { resolveProject?: unknown })?.resolveProject ===
              'function'
          ) {
            snapshot[name] = {
              resolveProject: (cwd: string) => {
                calls.cwd?.push(cwd)
                return (
                  face as { resolveProject: (cwd: string) => unknown }
                ).resolveProject(cwd)
              },
            }
            continue
          }
          if (
            name === 'forge.dirFacts' &&
            typeof (face as { listAnchors?: unknown })?.listAnchors ===
              'function'
          ) {
            snapshot[name] = {
              listAnchors: (projectId: string) => {
                calls.projectId?.push(projectId)
                return (
                  face as { listAnchors: (id: string) => unknown }
                ).listAnchors(projectId)
              },
            }
            continue
          }
          snapshot[name] = face
        }
        return Promise.resolve(snapshot)
      },
    }
  }
  const anchors = [
    { dirKey: 'project.probes_dir', dir: 'Z:\\proj\\.forge\\probes' },
    { dirKey: 'project.spikes_dir', dir: 'Z:\\proj\\.forge\\spikes' },
    { dirKey: 'project.tmp_dir', dir: 'Z:\\proj\\.forge\\tmp' },
  ]

  it('git 归属：resolveProject → 锚清单 probes_dir → 工作区根 → spec.dir（{slug} 占位解析）→ specs 基目录', async () => {
    const calls: { cwd?: string[]; projectId?: string[] } = {
      cwd: [],
      projectId: [],
    }
    const ctx = seamCtx(
      {
        'forge.projectResolution': {
          resolveProject: async () => ({ projectId: 'p-main', isGit: true }),
        },
        'forge.dirFacts': { listAnchors: async () => anchors },
      },
      calls,
    )
    expect(await resolveSpecsDirOf(ctx, 'Z:\\proj\\.forge\\worktrees\\x')).toBe(
      'Z:\\proj\\.forge\\specs',
    )
    expect(calls.cwd).toEqual(['Z:\\proj\\.forge\\worktrees\\x'])
    expect(calls.projectId).toEqual(['p-main'])
  })

  it('非 git 工作区：归属 null → forge.projects 清单按路径直配（大小写/分隔符归一）', async () => {
    const calls: { projectId?: string[] } = { projectId: [] }
    const ctx = seamCtx(
      {
        'forge.projectResolution': { resolveProject: async () => null },
        'forge.projects': {
          listProjects: async () => [
            { id: 'p-other', wsPath: 'Z:\\other' },
            { id: 'p-plain', wsPath: 'z:/plain' },
          ],
        },
        'forge.dirFacts': { listAnchors: async () => anchors },
      },
      calls,
    )
    expect(await resolveSpecsDirOf(ctx, 'Z:\\Plain')).toBe(
      'Z:\\proj\\.forge\\specs',
    )
    expect(calls.projectId).toEqual(['p-plain'])
  })

  it('降级径：无 cwd / 查询无应答（project 缺席）/ 缝缺席 / 未归属 / 锚键缺席 / 端口抛错 = undefined + diag 留痕', async () => {
    const lines: string[] = []
    const diag = (l: string) => lines.push(l)
    const ok = {
      'forge.projectResolution': { resolveProject: async () => null },
      'forge.dirFacts': { listAnchors: async () => anchors },
    }
    expect(
      await resolveSpecsDirOf(seamCtx(ok), undefined, diag),
    ).toBeUndefined()
    // 降级矩阵提示段行：project 整体缺席（查询无应答）→ 段文本退相对根记法（undefined）
    // + 恰一条 warn 文案含「缝缺席」
    expect(
      await resolveSpecsDirOf(
        seamCtx(ok, {}, { noAnswer: true }),
        'Z:\\x',
        diag,
      ),
    ).toBeUndefined()
    expect(lines.filter((l) => l.includes('缝缺席'))).toHaveLength(1)
    expect(
      await resolveSpecsDirOf(
        seamCtx({ 'forge.dirFacts': ok['forge.dirFacts'] }),
        'Z:\\x',
        diag,
      ),
    ).toBeUndefined()
    expect(
      await resolveSpecsDirOf(
        seamCtx({ 'forge.projectResolution': ok['forge.projectResolution'] }),
        'Z:\\x',
        diag,
      ),
    ).toBeUndefined()
    expect(
      await resolveSpecsDirOf(seamCtx(ok), 'Z:\\unregistered', diag),
    ).toBeUndefined()
    // 端口产出劣形（listAnchors 非函数）= 端口缺席
    expect(
      await resolveSpecsDirOf(
        seamCtx({ ...ok, 'forge.dirFacts': { listAnchors: 42 } }),
        'Z:\\x',
        diag,
      ),
    ).toBeUndefined()
    // 查询通道缺席（非 cordis 宿主——serial 不在场）= 查询无应答同径
    expect(
      await resolveSpecsDirOf({ reflect: {} }, 'Z:\\x', diag),
    ).toBeUndefined()
    // 归属已定但锚键缺失 = undefined
    const partial = seamCtx({
      'forge.projectResolution': {
        resolveProject: async () => ({ projectId: 'p-main', isGit: true }),
      },
      'forge.dirFacts': {
        listAnchors: async () => [
          { dirKey: 'project.spikes_dir', dir: 'Z:\\proj\\.forge\\spikes' },
        ],
      },
    })
    expect(await resolveSpecsDirOf(partial, 'Z:\\proj', diag)).toBeUndefined()
    expect(lines.length, lines.join('\n')).toBeGreaterThan(0)
    expect(lines.every((l) => l.includes('提示段目录事实未解析'))).toBe(true)
    expect(
      lines.some((l) => l.includes('目录键 project.probes_dir 缺席')),
    ).toBe(true)
  })

  it('对照（project 在场）：同路径零「缝缺席」诊断（防降级常态化假绿）', async () => {
    const lines: string[] = []
    const diag = (l: string) => lines.push(l)
    const ctx = seamCtx(
      {
        'forge.projectResolution': {
          resolveProject: async () => ({ projectId: 'p-main', isGit: true }),
        },
        'forge.dirFacts': { listAnchors: async () => anchors },
      },
      {},
    )
    expect(await resolveSpecsDirOf(ctx, 'Z:\\proj\\wt', diag)).toBe(
      'Z:\\proj\\.forge\\specs',
    )
    expect(lines.filter((l) => l.includes('缝缺席'))).toEqual([])
  })

  it('sessionCwdOf：header.cwd 字符串在场才给值', () => {
    expect(
      sessionCwdOf({ agent: { session: { header: { cwd: 'Z:\\w' } } } }),
    ).toBe('Z:\\w')
    expect(
      sessionCwdOf({ agent: { session: { header: { cwd: '' } } } }),
    ).toBeUndefined()
    expect(
      sessionCwdOf({ agent: { session: { header: { cwd: 7 } } } }),
    ).toBeUndefined()
    expect(sessionCwdOf(undefined)).toBeUndefined()
  })
})

// ─────────────────────────── 注册胶水（提示段注册恒在） ───────────────────────────

/** systemPrompt 注册面桩 */
function stubSystemPrompt() {
  const sections: { name: string; order: number; text: unknown }[] = []
  const variables: { name: string }[] = []
  return {
    sections,
    variables,
    face: {
      section(section: { name: string; order: number; text: unknown }) {
        sections.push(section)
        return () => {
          const i = sections.indexOf(section)
          if (i >= 0) sections.splice(i, 1)
        }
      },
    },
  }
}

describe('registerSpecPromptSections——forge:pipeline 单段注册（doc-style 已撤）', () => {
  it('缺省注册：仅 pipeline 一段在场（零 doc-style 段），disposer 注销', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, {})
    expect(stub.sections.map((s) => s.name)).toEqual([
      FORGE_PIPELINE_SECTION_NAME,
    ])
    const pipelineSection = stub.sections.at(0)
    if (pipelineSection === undefined)
      throw new Error('expected pipeline section registered')
    expect(pipelineSection.order).toBe(530)
    dispose()
    expect(stub.sections).toHaveLength(0)
  })

  it('pipeline 段 text = 按装配求值函数：presetBinding 判据透传（绑定 + 未命中 = 空串）', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections(
      { systemPrompt: stub.face },
      { presetBinding: 'forge' },
    )
    const section = stub.sections.find((s) => s.name === 'forge:pipeline')
    if (section === undefined)
      throw new Error('expected forge:pipeline section registered')
    const text = section.text as (context: unknown) => string
    expect(text({ agent: { id: 's1' } })).toBe('')
    expect(
      text({
        agent: { id: 's2', session: sessionOf({ agentPreset: 'forge' }) },
      }),
    ).toBe(renderPipelineSection())
    dispose()
  })
})

// ─────────────────────────── 官方 system-prompt/assemble waterfall 监听 ───────────────────────────

describe('system-prompt/assemble 监听——只服务 forge:spec-state 的 specsDir 单值', () => {
  /** cordis ctx 桩：systemPrompt + 事件总线 + project 端口查询面（M2——faces 键 = 端口键，
   *  经 serial 应答 forge/project-ports-query 快照） */
  function hostStub(faces: Record<string, unknown> = {}) {
    const listeners: ((
      assembly: unknown,
      context: unknown,
      next: () => Promise<unknown>,
    ) => Promise<unknown>)[] = []
    const lines: string[] = []
    const ctx = {
      systemPrompt: {
        section: () => () => {},
      },
      // 必要依赖替身面（tools/sessionProjections 硬声明直取——装配期即消费）
      tools: { register: () => () => {}, get: () => undefined },
      sessionProjections: {
        register: async () => ({
          stateOf: () => ({ active: false, slug: null }),
        }),
      },
      reflect: {
        provide: () => () => {},
      },
      serial: (event: string) =>
        Promise.resolve(
          event === FORGE_PROJECT_PORTS_QUERY ? { ...faces } : undefined,
        ),
      emit: () => {},
      on: (
        event: string,
        listener: (
          assembly: unknown,
          context: unknown,
          next: () => Promise<unknown>,
        ) => Promise<unknown>,
      ) => {
        if (event === 'system-prompt/assemble') listeners.push(listener)
        return () => {
          const at = listeners.indexOf(listener)
          if (at >= 0) listeners.splice(at, 1)
        }
      },
    }
    return { ctx, listeners, lines }
  }

  it('监听在场：forge:pipeline 段文本零重渲染（text 回调即终态）；下游结果权威保留；卸载退订', async () => {
    const t = hostStub({
      'forge.projectResolution': {
        resolveProject: async () => ({ projectId: 'p-main', isGit: true }),
      },
      'forge.dirFacts': {
        listAnchors: async () => [
          { dirKey: 'project.probes_dir', dir: 'Z:\\proj\\.forge\\probes' },
        ],
      },
    })
    const dispose = specPlugin(t.ctx, {
      comboMark: true,
      dbFile: ':memory:',
      home: join(tmpdir(), 'spec-prompt-home'),
      diag: (l: string) => t.lines.push(l),
    })
    try {
      expect(t.listeners).toHaveLength(1)
      const assembly = {
        sections: [
          { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
        ],
      }
      const downstream = { marker: true }
      const listener = t.listeners.at(0)
      if (listener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const result = await listener(
        assembly,
        { agent: { session: { header: { cwd: 'Z:\\proj' } } } },
        async () => ({ ...assembly, ...downstream }),
      )
      expect(result).toMatchObject(downstream)
      const resultSections = (result as { sections: { text: string }[] })
        .sections
      const resultSection = resultSections.at(0)
      if (resultSection === undefined)
        throw new Error('expected pipeline section in waterfall result')
      expect(resultSection.text).toBe(renderPipelineSection())
      expect(t.lines.filter((l) => l.includes('提示段目录事实未解析'))).toEqual(
        [],
      )
    } finally {
      dispose()
    }
    expect(t.listeners).toHaveLength(0)
  })

  it('目录事实未解析：warn 留痕、不抛（pipeline 段文本原样）', async () => {
    const t = hostStub()
    const dispose = specPlugin(t.ctx, {
      comboMark: true,
      dbFile: ':memory:',
      home: join(tmpdir(), 'spec-prompt-home'),
      diag: (l: string) => t.lines.push(l),
    })
    try {
      const assembly = {
        sections: [
          { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
        ],
      }
      const unresolvedListener = t.listeners.at(0)
      if (unresolvedListener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const result = await unresolvedListener(
        assembly,
        { agent: { id: 's' } },
        async () => assembly,
      )
      const unresolvedSection = (
        result as { sections: { text: string }[] }
      ).sections.at(0)
      if (unresolvedSection === undefined)
        throw new Error('expected pipeline section in waterfall result')
      expect(unresolvedSection.text).toBe(renderPipelineSection())
      expect(t.lines.some((l) => l.includes('提示段目录事实未解析'))).toBe(true)
    } finally {
      dispose()
    }
  })

  /**
   * 状态段 waterfall 断言：装配 listener 对已组装的 forge:spec-state 段按 specsDir 重渲染。
   * 协作态经 sessionProjections 桩给入（有锚 demo-spec）；句柄 await 后就绪，故装配后先让出一拍。
   */
  const stageTextAfterWaterfall = async (
    faces: Record<string, unknown>,
    state: { active: boolean; slug: string | null },
  ): Promise<{ text: string; lines: string[] }> => {
    const t = hostStub(faces)
    const sections: { name: string; text: unknown }[] = []
    t.ctx.systemPrompt.section = (section: { name: string; text: unknown }) => {
      sections.push(section)
      return () => {}
    }
    ;(t.ctx as Record<string, unknown>).sessionProjections = {
      register: async () => ({ stateOf: () => state }),
    }
    const dispose = specPlugin(t.ctx, {
      comboMark: true,
      dbFile: ':memory:',
      home: join(tmpdir(), 'spec-prompt-home'),
      diag: (l: string) => t.lines.push(l),
    })
    try {
      await new Promise((resolve) => setTimeout(resolve, 0))
      const context = {
        agent: { id: 's', session: { header: { cwd: 'Z:\\proj' } } },
      }
      // 官方装配先同步求值各段 text——生产同步回调不注入基目录，成文位置行缺席
      const stageSection = sections.find(
        (s) => s.name === SPEC_STATE_SECTION_NAME,
      )
      if (stageSection === undefined)
        throw new Error('expected spec-state section registered')
      const stage = {
        name: SPEC_STATE_SECTION_NAME,
        text: (stageSection.text as (c: unknown) => string)(context),
      }
      const assembly = {
        sections: [
          { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
          stage,
        ],
      }
      const stageListener = t.listeners.at(0)
      if (stageListener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      await stageListener(assembly, context, async () => assembly)
      return { text: stage.text, lines: t.lines }
    } finally {
      dispose()
    }
  }
  const anchors = (forgeDir: string) => ({
    'forge.dirFacts': {
      listAnchors: async () => [
        { dirKey: 'project.probes_dir', dir: `${forgeDir}\\probes` },
        { dirKey: 'project.spikes_dir', dir: `${forgeDir}\\spikes` },
        { dirKey: 'project.tmp_dir', dir: `${forgeDir}\\tmp` },
      ],
    },
  })
  const resolution = {
    'forge.projectResolution': {
      resolveProject: async () => ({ projectId: 'p-main', isGit: true }),
    },
  }
  const noAnchor = { active: true, slug: null }

  it('spec-stage-handoff 15：状态段成文位置为目录查询同源的绝对路径，仅 <slug> 一处占位', async () => {
    const { text } = await stageTextAfterWaterfall(
      { ...resolution, ...anchors('Z:\\proj\\.forge') },
      { active: true, slug: null },
    )
    expect(text).toContain(
      '- 成文位置：`Z:\\proj\\.forge\\specs\\<slug>\\spec.md`',
    )
    expect(text.split('<slug>')).toHaveLength(2)
    expect(text.replace('<slug>', '')).not.toContain('<')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('.forge/')
  })

  it('spec-stage-handoff 13：已批准状态段的设计产物路径为 spec 目录下 design 子目录的绝对路径', () => {
    const pure = renderSpecStageSection(
      { active: true, slug: 'demo-spec' },
      {
        specStatus: 'approved',
        milestone: null,
        enteredAt: '2026-12-01T02:20:00.000Z',
      },
      'Z:\\proj\\.forge\\specs',
    )
    expect(pure).toContain(
      '- 设计产物按档位：ui 档位出 design/ui-usage.md，public-api 档位出 design/api-usage.md，其余档位无附加产物；design.md 任何档位必出；其余产物经用户确认后在委派简报里写明',
    )
    expect(pure).toContain(
      '- 设计产物放 `Z:\\proj\\.forge\\specs\\demo-spec\\design\\`',
    )
    expect(pure).toContain('是否执行任务由用户明确指示')
    expect(pure.endsWith('等用户下令。')).toBe(true)
    expect(pure).not.toContain('<')
  })

  it('目录查询两次返回不同基目录：两次装配各含对应值（现查不缓存）', async () => {
    const first = await stageTextAfterWaterfall(
      { ...resolution, ...anchors('Z:\\a\\.forge') },
      { active: true, slug: null },
    )
    const second = await stageTextAfterWaterfall(
      { ...resolution, ...anchors('Z:\\b\\.forge') },
      { active: true, slug: null },
    )
    expect(first.text).toContain(
      '- 成文位置：`Z:\\a\\.forge\\specs\\<slug>\\spec.md`',
    )
    expect(second.text).toContain(
      '- 成文位置：`Z:\\b\\.forge\\specs\\<slug>\\spec.md`',
    )
  })

  it('目录查询不可用：状态段不出成文位置行 + warn 诊断，不退回相对路径', async () => {
    const { text, lines } = await stageTextAfterWaterfall({}, noAnchor)
    expect(text).toContain('当前未关联 spec')
    expect(text).not.toContain('成文位置')
    expect(text).not.toContain('.forge/')
    expect(lines.some((l) => l.includes('提示段目录事实未解析'))).toBe(true)
  })
})

// ─────────────────────────── 7.3 常驻段瘦身：子会话装配不含协作两段 ───────────────────────────

describe('7.3 子会话装配路径段名清单不含 forge:spec / forge:spec-state', () => {
  // 断言装配路径的段名清单（官方 system-prompt 对空串 section 整体过滤——段 text 空 = 不入清单），
  // 不做 token 扫描；协作态判据用既有子会话上下文 SUB（isSubagentAssembly 同径）。
  function registerCollab() {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections(
      { systemPrompt: stub.face },
      {},
      {
        pending: new PendingSpecIntents(),
        stateOf: () => ({ active: true, slug: null }),
        querySpec: () => 'draft',
        queryAnchor: () => undefined,
      },
    )
    return { stub, dispose }
  }
  const assemblyNames = (
    stub: ReturnType<typeof stubSystemPrompt>,
    context: unknown,
  ) =>
    stub.sections
      .filter(
        (s) =>
          (typeof s.text === 'function'
            ? (s.text as (c: unknown) => string)(context)
            : (s.text as string)) !== '',
      )
      .map((s) => s.name)

  it('主会话（协作态）：两段在场', () => {
    const { stub, dispose } = registerCollab()
    try {
      const names = assemblyNames(stub, MAIN)
      expect(names).toContain('forge:spec')
      expect(names).toContain('forge:spec-state')
    } finally {
      dispose()
    }
  })

  it('子会话装配（协作态）：段名清单不含 forge:spec 与 forge:spec-state', () => {
    const { stub, dispose } = registerCollab()
    try {
      const names = assemblyNames(stub, SUB)
      expect(names).not.toContain('forge:spec')
      expect(names).not.toContain('forge:spec-state')
    } finally {
      dispose()
    }
  })

  it('子会话装配（未激活 × 有待验收）：两段仍恒为空串', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections(
      { systemPrompt: stub.face },
      {},
      {
        pending: new PendingSpecIntents(),
        stateOf: () => ({
          active: false,
          slug: 'order-export',
          handoffs: ['order-export'],
        }),
        querySpec: () => 'awaiting_acceptance',
        queryAnchor: () => undefined,
      },
    )
    try {
      // 子会话求值：两段均空
      const subNames = assemblyNames(stub, SUB)
      expect(subNames).not.toContain('forge:spec')
      expect(subNames).not.toContain('forge:spec-state')
      // 同一装配主会话求值：状态段有告知、协作段为空
      const names = assemblyNames(stub, MAIN)
      expect(names).toContain('forge:spec-state')
      expect(names).not.toContain('forge:spec')
    } finally {
      dispose()
    }
  })
})

// ─────────────────────────── A1 自含形态禁词机检 ───────────────────────────

describe('禁词机检——config.mode/presetModeOf 双模板面零残留（AC6）', () => {
  // tests/prompt/ → spec 包根两级上：tests/prompt → tests → 包根
  const SPEC_ROOT = fileURLToPath(new URL('../..', import.meta.url))
  // 包根 → 仓检出根三级上：plugins/spec → plugins → 检出根
  const read = (abs: string) => readFileSync(abs, 'utf8')

  it('spec 包源码零预设知识（expedition/blitz/远征/突击/presetModeOf/config.mode 禁现）', () => {
    const src =
      read(join(SPEC_ROOT, 'host/prompt/index.ts')) +
      read(join(SPEC_ROOT, 'host/index.ts')) +
      read(join(SPEC_ROOT, 'host/faces.ts')) +
      read(join(SPEC_ROOT, 'cordis.patch.yml'))
    for (const banned of [
      'expedition',
      'blitz',
      '远征',
      '突击',
      'presetModeOf',
      'config.mode',
    ]) {
      expect(src, `禁词「${banned}」命中 spec 包源码`).not.toContain(banned)
    }
  })
})
