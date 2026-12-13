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
import type {
  SpecAssembleContext,
  SpecHostContext,
  SpecPromptSection,
  SpecSessionEventFace,
  SpecSessionFace,
} from '../../host/faces.js'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'
import {
  FORGE_PROJECT_PORTS_QUERY,
  type ProjectPortsSnapshot,
} from '@dsh-forge/lib-api/plugin-events'
import type {
  DirAnchorFact,
  DirFactsPort,
  ProjectResolutionPort,
  ProjectsServicePort,
} from '@dsh-forge/lib-api/ports'
import type {
  ProjectService,
  ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'
import type { PromptPresentation } from '@deepseek-ai/dsh-system-prompt'
import type { PluginEventOn } from '@dsh-forge/lib-api/plugin-events'
import {
  SESSION_FORMAT_VERSION,
  type SessionHeader,
} from '@deepseek-ai/dsh-session/types'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import { createExecSession } from '../support/exec.js'
import { createServiceLifecycleContext } from '../support/ctx.js'

// ─────────────────────────── 合成会话/装配上下文 ───────────────────────────

/** 事件面（官方 SessionEvent 消费切片——词汇表外事件按 SpecSessionEventFace 消费） */
const selected = (agentPreset: string): SpecSessionEventFace => ({
  type: 'agent-preset/selected',
  data: { agentPreset },
})
const unrelated: SpecSessionEventFace = {
  type: 'session/renamed',
  data: undefined,
}

function headerOf(patch: Partial<SessionHeader> = {}): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    id: SessionId('prompt-session'),
    createdAt: 0,
    isSeeded: false,
    ...patch,
  }
}

function sessionOf(
  header?: Partial<SessionHeader>,
  events?: readonly SpecSessionEventFace[],
  snapshotEvents?: () => never,
): SpecSessionFace {
  return {
    ...(header !== undefined ? { header: headerOf(header) } : {}),
    ...(events !== undefined ? { snapshotEvents: () => events } : {}),
    ...(snapshotEvents !== undefined ? { snapshotEvents } : {}),
  }
}

const MAIN: SpecAssembleContext = { agent: { id: 'main-s' } }
const SUB: SpecAssembleContext = {
  agent: {
    id: 'child-s',
    session: createExecSession('child-s', { origin: 'subagent' }),
  },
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
    expect(specPipelineSectionText({ agent: {} }, vars)).toBe(
      renderPipelineSection(),
    )
  })

  it('presetBinding=forge + 会话预设命中（事件投影）：主会话注入；未命中（无预设/他预设）：空串过滤', () => {
    const bound = { presetBinding: 'forge' }
    const hitMain = {
      agent: {
        id: 's1',
        session: createExecSession('s1', { agentPreset: 'forge' }),
      },
    }
    const hitByEvent = {
      agent: {
        id: 's2',
        session: sessionOf({ agentPreset: 'other' }, [
          selected('forge'),
        ]) as Session,
      },
    }
    const missNoPreset = { agent: { id: 's3' } }
    const missOther = {
      agent: {
        id: 's4',
        session: createExecSession('s4', { agentPreset: 'other' }),
      },
    }
    const missStaleHeader = {
      agent: {
        id: 's5',
        session: sessionOf({ agentPreset: 'other' }, [
          selected('not-forge'),
        ]) as Session,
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
        session: createExecSession('c1', {
          origin: 'subagent',
          agentPreset: 'forge',
        }),
      },
    }
    const subMiss = {
      agent: {
        id: 'c2',
        session: createExecSession('c2', { origin: 'subagent' }),
      },
    }
    expect(specPipelineSectionText(subHit, bound)).toBe('')
    expect(specPipelineSectionText(subMiss, bound)).toBe('')
  })

  it('子会话装配单点判据 isSubagentAssembly（origin === subagent；缺席/异常形状 = 主会话）', () => {
    expect(isSubagentAssembly(SUB)).toBe(true)
    expect(isSubagentAssembly(MAIN)).toBe(false)
    expect(isSubagentAssembly(undefined)).toBe(false)
    expect(isSubagentAssembly({ agent: {} })).toBe(false)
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
      sessionAgentPresetOf(
        sessionOf({ agentPreset: 'forge' }, undefined, () => {
          throw new Error('boom')
        }),
      ),
    ).toBe('forge')
    expect(
      sessionAgentPresetOf(
        sessionOf(undefined, [
          {
            type: 'agent-preset/selected',
            // @ts-expect-error 防御用例：非 string 型 agentPreset 载荷应编译拒绝（运行期按防御读取回落出生头）
            data: { agentPreset: 42 },
          },
        ]),
      ),
    ).toBeUndefined()
  })
})

// ─────────────────────────── specsDir 单值现查（design 4.4 收窄） ───────────────────────────

const dirAnchor = (dirKey: string, dir: string): DirAnchorFact => ({
  dirKey,
  dir,
  description: '',
})

const anchors = [
  dirAnchor('project.probes_dir', 'Z:\\proj\\.forge\\probes'),
  dirAnchor('project.spikes_dir', 'Z:\\proj\\.forge\\spikes'),
  dirAnchor('project.tmp_dir', 'Z:\\proj\\.forge\\tmp'),
]

const gitResolution: ProjectResolutionPort = {
  resolveProject: async () => ({
    projectId: 'p-main',
    projectRoot: 'Z:\\proj',
    isGit: true,
  }),
  getWorktreeDir: () => 'Z:\\proj\\.forge\\worktrees',
}

const nullResolution: ProjectResolutionPort = {
  resolveProject: async () => null,
  getWorktreeDir: () => 'Z:\\proj\\.forge\\worktrees',
}

const resolutionPort = (
  resolved: ProjectResolutionPort,
): ProjectPortsSnapshot => ({
  'forge.projectResolution': resolved,
})

/** dirFacts 端口替身（消费面只走 listAnchors） */
function dirFactsPortOf(
  anchors: readonly DirAnchorFact[],
  listAnchors?: DirFactsPort['listAnchors'],
): DirFactsPort {
  return {
    listAnchors: listAnchors ?? (async () => anchors),
    resolveDestination: async () => '',
    audit: () => ({ missingPartitions: [], misplacedDirs: [], strayFiles: [] }),
  }
}

describe('resolveSpecsDirOf——会话 cwd → 归属 → 锚 → spec.dir 解析（每次调用现求值）', () => {
  /** project 端口查询替身（M2——faces 键 = 端口键，经 serial 应答 forge/project-ports-query 快照） */
  function seamCtx(
    faces: ProjectPortsSnapshot,
    calls: { cwd?: string[]; projectId?: string[] } = {},
    opts: { noAnswer?: boolean } = {},
  ): SpecHostContext {
    const resolution = faces['forge.projectResolution']
    const dirFacts = faces['forge.dirFacts']
    const wrappedResolution =
      resolution !== undefined &&
      typeof resolution.resolveProject === 'function'
        ? {
            'forge.projectResolution': {
              getWorktreeDir: resolution.getWorktreeDir,
              resolveProject: (cwd: string) => {
                calls.cwd?.push(cwd)
                return resolution.resolveProject(cwd)
              },
            },
          }
        : {}
    const wrappedDirFacts =
      dirFacts !== undefined && typeof dirFacts.listAnchors === 'function'
        ? {
            'forge.dirFacts': {
              ...dirFacts,
              listAnchors: (projectId: string) => {
                calls.projectId?.push(projectId)
                return dirFacts.listAnchors(projectId)
              },
            },
          }
        : {}
    return {
      ...seamCtxBaseWithoutSerial(),
      serial: (event: string) => {
        if (event !== FORGE_PROJECT_PORTS_QUERY || opts.noAnswer === true)
          return Promise.resolve(undefined)
        const snapshot: ProjectPortsSnapshot = {
          ...faces,
          ...wrappedResolution,
          ...wrappedDirFacts,
        }
        return Promise.resolve(snapshot)
      },
    }
  }
  const projectsPort = (
    rows: ProjectService['listProjects'] extends () => Promise<infer R>
      ? Awaited<R>
      : never,
  ): ProjectsServicePort => ({
    registerProject: async () => ({
      projectId: 'stub',
      workspaceId: 'stub-ws',
      attachedToExisting: false,
    }),
    listProjects: async () => rows,
    getProject: async () => null,
    updateProject: async () => ({
      id: 'stub',
      workspaceId: 'stub-ws',
      wsPath: 'Z:\\stub',
      name: 'stub',
      forgeDir: 'Z:\\stub\\.forge',
      forgeDirExternal: false,
      archived: false,
      createdAt: '',
      updatedAt: '',
    }),
    reconcileAtStartup: async () => ({ repaired: [], orphans: [] }),
    findProjectIdByWorkspace: async () => null,
    deleteProject: async () => false,
    mainPathOf: () => undefined,
  })

  it('git 归属：resolveProject → 锚清单 probes_dir → 工作区根 → spec.dir（{slug} 占位解析）→ specs 基目录', async () => {
    const calls: { cwd?: string[]; projectId?: string[] } = {
      cwd: [],
      projectId: [],
    }
    const ctx = seamCtx(
      {
        ...resolutionPort(gitResolution),
        'forge.dirFacts': dirFactsPortOf(anchors),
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
        ...resolutionPort(nullResolution),
        'forge.projects': projectsPort([
          {
            id: 'p-other',
            workspaceId: 'w-other',
            name: 'other',
            wsPath: 'Z:\\other',
            archived: false,
          },
          {
            id: 'p-plain',
            workspaceId: 'w-plain',
            name: 'plain',
            wsPath: 'z:/plain',
            archived: false,
          },
        ]),
        'forge.dirFacts': dirFactsPortOf(anchors),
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
    const ok: ProjectPortsSnapshot = {
      ...resolutionPort(nullResolution),
      'forge.dirFacts': dirFactsPortOf(anchors),
    }
    expect(
      await resolveSpecsDirOf(seamCtx(ok), undefined, diag),
    ).toBeUndefined()
    // 降级矩阵提示段行：project 整体缺席（查询无应答）→ 段文本退相对根记法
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
        seamCtx({ ...resolutionPort(nullResolution) }),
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
        seamCtx({
          ...resolutionPort(nullResolution),
          // @ts-expect-error 防御用例：listAnchors 劣形（非函数）应编译拒绝——运行期按端口缺席降级
          'forge.dirFacts': { listAnchors: 42 },
        }),
        'Z:\\x',
        diag,
      ),
    ).toBeUndefined()
    // 查询通道缺席（非 cordis 宿主——serial 不在场）= 查询无应答同径
    expect(
      await resolveSpecsDirOf(seamCtxBaseWithoutSerial(), 'Z:\\x', diag),
    ).toBeUndefined()
    // 归属已定但锚键缺失 = undefined
    const partial = seamCtx({
      ...resolutionPort(gitResolution),
      'forge.dirFacts': dirFactsPortOf([
        dirAnchor('project.spikes_dir', 'Z:\\proj\\.forge\\spikes'),
      ]),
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
    const ctx = seamCtx({
      ...resolutionPort(gitResolution),
      'forge.dirFacts': dirFactsPortOf(anchors),
    })
    expect(await resolveSpecsDirOf(ctx, 'Z:\\proj\\wt', diag)).toBe(
      'Z:\\proj\\.forge\\specs',
    )
    expect(lines.filter((l) => l.includes('缝缺席'))).toEqual([])
  })

  it('sessionCwdOf：header.cwd 字符串在场才给值', () => {
    expect(
      sessionCwdOf({
        agent: {
          session: createExecSession('cwd-s', { cwd: 'Z:\\w' }),
        },
      }),
    ).toBe('Z:\\w')
    expect(
      // @ts-expect-error 空串 cwd 劣形用例——官方 Session 拒绝非绝对路径 cwd，按消费面替身构造
      sessionCwdOf({ agent: { session: sessionOf({ cwd: '' }) } }),
    ).toBeUndefined()
    expect(
      // @ts-expect-error 防御用例：cwd 劣形（非 string）应编译拒绝——运行期按缺席回落
      sessionCwdOf({ agent: { session: { header: { cwd: 7 } } } }),
    ).toBeUndefined()
    expect(sessionCwdOf(undefined)).toBeUndefined()
  })
})

function seamCtxBaseWithoutSerial(): SpecHostContext {
  return {
    tools: { register: () => () => {}, get: () => undefined },
    systemPrompt: { section: () => () => {} },
    workspaceRegistry: { list: () => [], get: () => undefined },
    sessionProjections: {
      register: async () => ({
        stateOf: () => ({ active: false, slug: null }),
      }),
    },
    agents: {
      turnBoundaryOf: () => ({
        openTurnStartSeq: null,
        lastStepStartSeq: null,
        lastStepBoundary: null,
        lastTurn: 0,
      }),
      get: () => undefined,
    },
    reflect: createServiceLifecycleContext().reflect,
  }
}

// ─────────────────────────── 注册胶水（提示段注册恒在） ───────────────────────────

function stubSystemPrompt() {
  const sections: SpecPromptSection[] = []
  const variables: { name: string }[] = []
  return {
    sections,
    variables,
    face: {
      section(section: SpecPromptSection) {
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
    const text = section.text
    if (typeof text !== 'function')
      throw new Error('expected text callback registered')
    // 官方 section.text 形参为官方 AssembleContext——host 装配实际按 SpecAssembleContext 消费面投喂
    const textFn = text as (context: SpecAssembleContext) => string
    expect(textFn({ agent: { id: 's1' } })).toBe('')
    expect(
      textFn({
        agent: {
          id: 's2',
          session: createExecSession('s2', { agentPreset: 'forge' }),
        },
      }),
    ).toBe(renderPipelineSection())
    dispose()
  })
})

// ─────────────────────────── 官方 system-prompt/assemble waterfall 监听 ───────────────────────────

type AssembleListener = (
  assembly: PromptPresentation,
  context?: SpecAssembleContext,
  next?: () => Promise<PromptPresentation>,
) => Promise<PromptPresentation>

const presentationOf = (
  sections: ReadonlyArray<{ name: string; text: string }>,
): PromptPresentation => ({
  sections: sections.map((s) => ({ ...s })),
  contexts: [],
  variables: {},
})

describe('system-prompt/assemble 监听——只服务 forge:spec-state 的 specsDir 单值', () => {
  function hostStub(
    faces: ProjectPortsSnapshot = {},
    overrides: {
      sectionSink?: (section: SpecPromptSection) => void
      state?: { active: boolean; slug: string | null }
    } = {},
  ) {
    const listeners: AssembleListener[] = []
    const lines: string[] = []
    const state = overrides.state
    const ctx: SpecHostContext = {
      ...seamCtxBaseWithoutSerial(),
      systemPrompt: {
        section: (section: SpecPromptSection) => {
          overrides.sectionSink?.(section)
          return () => {}
        },
      },
      ...(state !== undefined
        ? {
            sessionProjections: {
              register: async () => ({
                stateOf: () => state,
              }),
            },
          }
        : {}),
      serial: (event: string) =>
        Promise.resolve(
          event === FORGE_PROJECT_PORTS_QUERY ? { ...faces } : undefined,
        ),
      emit: () => {},
      on: (
        event: string,
        listener: Parameters<PluginEventOn>[1],
      ): (() => void) => {
        if (event === 'system-prompt/assemble')
          listeners.push(listener as AssembleListener)
        return () => {
          const at = listeners.indexOf(listener as AssembleListener)
          if (at >= 0) listeners.splice(at, 1)
        }
      },
    }
    return { ctx, listeners, lines }
  }

  it('监听在场：forge:pipeline 段文本零重渲染（text 回调即终态）；下游结果权威保留；卸载退订', async () => {
    const t = hostStub({
      ...resolutionPort(gitResolution),
      'forge.dirFacts': dirFactsPortOf([
        dirAnchor('project.probes_dir', 'Z:\\proj\\.forge\\probes'),
      ]),
    })
    const dispose = specPlugin(t.ctx, {
      comboMark: true,
      dbFile: ':memory:',
      home: join(tmpdir(), 'spec-prompt-home'),
      diag: (l: string) => t.lines.push(l),
    })
    try {
      expect(t.listeners).toHaveLength(1)
      const assembly = presentationOf([
        { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
      ])
      const downstream = { marker: true }
      const listener = t.listeners.at(0)
      if (listener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const result = await listener(
        assembly,
        {
          agent: {
            session: createExecSession('waterfall-s', { cwd: 'Z:\\proj' }),
          },
        },
        async () => ({ ...assembly, ...downstream }),
      )
      expect(result).toMatchObject(downstream)
      const resultSection = result.sections.at(0)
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
      const assembly = presentationOf([
        { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
      ])
      const unresolvedListener = t.listeners.at(0)
      if (unresolvedListener === undefined)
        throw new Error('expected system-prompt/assemble listener registered')
      const result = await unresolvedListener(
        assembly,
        { agent: { id: 's' } },
        async () => assembly,
      )
      const unresolvedSection = result.sections.at(0)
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
    faces: ProjectPortsSnapshot,
    state: { active: boolean; slug: string | null },
  ): Promise<{ text: string; lines: string[] }> => {
    const sections: SpecPromptSection[] = []
    const t = hostStub(faces, {
      sectionSink: (section) => sections.push(section),
      state,
    })
    const dispose = specPlugin(t.ctx, {
      comboMark: true,
      dbFile: ':memory:',
      home: join(tmpdir(), 'spec-prompt-home'),
      diag: (l: string) => t.lines.push(l),
    })
    try {
      await new Promise((resolve) => setTimeout(resolve, 0))
      const context: SpecAssembleContext = {
        agent: {
          id: 's',
          session: createExecSession('stage-s', { cwd: 'Z:\\proj' }),
        },
      }
      // 官方装配先同步求值各段 text——生产同步回调不注入基目录，成文位置行缺席
      const stageSection = sections.find(
        (s) => s.name === SPEC_STATE_SECTION_NAME,
      )
      if (stageSection === undefined)
        throw new Error('expected spec-state section registered')
      const stageText = stageSection.text
      if (typeof stageText !== 'function')
        throw new Error('expected spec-state text callback')
      // 官方 section.text 形参为官方 AssembleContext——host 装配实际按 SpecAssembleContext 消费面投喂
      const stageTextFn = stageText as (context: SpecAssembleContext) => string
      const stage = {
        name: SPEC_STATE_SECTION_NAME,
        text: stageTextFn(context),
      }
      // 装配段行持原对象引用——waterfall 改写体按引用就地重渲染
      const assembly: PromptPresentation = {
        sections: [
          { name: FORGE_PIPELINE_SECTION_NAME, text: renderPipelineSection() },
          stage,
        ],
        contexts: [],
        variables: {},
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
  const anchors = (forgeDir: string): ProjectPortsSnapshot => ({
    'forge.dirFacts': dirFactsPortOf([
      dirAnchor('project.probes_dir', `${forgeDir}\\probes`),
      dirAnchor('project.spikes_dir', `${forgeDir}\\spikes`),
      dirAnchor('project.tmp_dir', `${forgeDir}\\tmp`),
    ]),
  })
  const noAnchor = { active: true, slug: null }

  it('spec-stage-handoff 15：状态段成文位置为目录查询同源的绝对路径，仅 <slug> 一处占位', async () => {
    const { text } = await stageTextAfterWaterfall(
      { ...resolutionPort(gitResolution), ...anchors('Z:\\proj\\.forge') },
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
      { ...resolutionPort(gitResolution), ...anchors('Z:\\a\\.forge') },
      { active: true, slug: null },
    )
    const second = await stageTextAfterWaterfall(
      { ...resolutionPort(gitResolution), ...anchors('Z:\\b\\.forge') },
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
    context: SpecAssembleContext,
  ): readonly string[] =>
    stub.sections
      .filter((s) => {
        const text = s.text
        // 官方 section.text 形参为官方 AssembleContext——host 装配实际按 SpecAssembleContext 消费面投喂
        const textFn =
          typeof text === 'function'
            ? (text as (context: SpecAssembleContext) => string)
            : undefined
        return (textFn !== undefined ? textFn(context) : text) !== ''
      })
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
