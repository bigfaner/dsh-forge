// 单测 —— plugins/spec/host/prompt（plugin-spec/1.8 提示段迁入）。
// 覆盖：段名/段序 pin、唯一模式 Spec 词汇模板、子会话裁剪版、git 条件注入、
// presetBinding 注入判据两态（缺省无条件 / forge 绑定会话预设命中才注入、未命中
// 空串过滤——核销报告 research/official-verification.md §3：每次组装现求值 + 事件
// 回放投影不读裸出生头）、注册胶水、A1 自含形态禁词机检。
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import specPlugin, { registerSpecPromptSections } from '../../host/index.js'
import { PendingSpecIntents } from '../../host/collab/pending.js'
import { SPEC_STATE_SECTION_NAME, renderSpecStageSection } from '../../host/collab/sections.js'
import {
  FORGE_DOC_STYLE_SECTION_NAME,
  FORGE_DOC_STYLE_SECTION_ORDER,
  FORGE_PIPELINE_SECTION_NAME,
  FORGE_PIPELINE_SECTION_ORDER,
  isSubagentAssembly,
  renderDocStyleSection,
  renderPipelineDirsInto,
  renderSpecPipelineSection,
  resolveSpecPromptProject,
  sessionAgentPresetOf,
  sessionCwdOf,
  specPipelineSectionText,
} from '../../host/prompt/index.js'
import { XML_TAGS } from '@dsh-forge/lib-api/xml-tags'

// ─────────────────────────── 合成会话/装配上下文 ───────────────────────────

/** 事件面（官方 SessionEvent 消费切片） */
const selected = (agentPreset: string) => ({ type: 'agent-preset/selected', data: { agentPreset } })
const unrelated = { type: 'session/renamed', data: { title: 'x' } }

/** 合成会话（出生头 + 可选事件日志——官方 Session 子面） */
function sessionOf(header?: { origin?: string; agentPreset?: string }, events?: readonly unknown[]) {
  return {
    header,
    ...(events !== undefined ? { snapshotEvents: () => events } : {}),
  }
}

const MAIN = { agent: { id: 'main-s' } }
const SUB = { agent: { id: 'child-s', session: sessionOf({ origin: 'subagent' }) } }

// ─────────────────────────── 段名/段序 pin ───────────────────────────

describe('段名/段序（knowledge 500 之后 forge 段族）', () => {
  it('forge:pipeline / order 510；forge:doc-style 直迁在位（单源 = project host-dirs）', () => {
    expect(FORGE_PIPELINE_SECTION_NAME).toBe('forge:pipeline')
    expect(FORGE_PIPELINE_SECTION_ORDER).toBe(510)
    expect(FORGE_DOC_STYLE_SECTION_NAME).toBe('forge:doc-style')
    expect(FORGE_DOC_STYLE_SECTION_ORDER).toBe(511)
    expect(renderDocStyleSection()).toContain('文档风格公约')
  })
})

// ─────────────────────────── 唯一模式模板（Spec/Goal/AC 词汇） ───────────────────────────

describe('renderSpecPipelineSection——唯一模式（四模板删远征两份、突击两份改写为 Spec 词汇）', () => {
  const MAIN_RENDER = renderSpecPipelineSection({ isGitRepo: true })

  it('主会话全文：总纲（Spec 状态库 / AC 对齐键 / 状态机逐态表 + human-only 边）三段结构在场', () => {
    expect(MAIN_RENDER).toContain('## Forge 任务管线')
    expect(MAIN_RENDER).toContain('### 总纲与核心规则')
    expect(MAIN_RENDER).toContain('### 文档位置与存储约束')
    expect(MAIN_RENDER).toContain('### 流程')
    // Spec 词汇核心规则
    expect(MAIN_RENDER).toContain('Spec/Goal/AC')
    expect(MAIN_RENDER).toContain('querySpec')
    expect(MAIN_RENDER).toContain('completed')
    // XML 标签包裹（HTML 块空行边界）
    expect(MAIN_RENDER.startsWith(`<${XML_TAGS.forgePipeline}>\n\n`)).toBe(true)
    expect(MAIN_RENDER.endsWith(`\n\n</${XML_TAGS.forgePipeline}>`)).toBe(true)
  })

  it('目录树改 .forge/specs/{slug}/；roundtables/probes 新树在场', () => {
    expect(MAIN_RENDER).toContain('specs/{slug}/')
    expect(MAIN_RENDER).toContain('.forge')
    expect(MAIN_RENDER).toContain('probes/')
    expect(MAIN_RENDER).toContain('roundtables/{slug}/')
    // 旧树 proposal/features 行零残留
    expect(MAIN_RENDER).not.toContain('proposals/{slug}/')
    expect(MAIN_RENDER).not.toContain('features/{slug}/')
  })

  it('探索指引（探针与 Spike）：先检索后探索 + 触发情形 + 产物落点按键 + 必备结论文件；主/子会话双模板同在', () => {
    for (const v of [MAIN_RENDER, renderSpecPipelineSection({ subagent: true })]) {
      expect(v).toContain('探索（探针与 Spike）')
      expect(v).toContain('`knowledge_search` 已有结论即复用')
      // 触发情形
      expect(v).toContain('复现缺陷、判别根因、核验外部或官方机械的承重假设')
      expect(v).toContain('对接外部系统、引入第三方库或新机制之前')
      // 产物落点 = 目录键（不写死绝对/相对路径）
      expect(v).toContain('`project.probes_dir`')
      expect(v).toContain('`project.spikes_dir`')
      expect(v).toContain('顶层必须有 `.md` 结论')
      expect(v).toContain('必须有 `README.md`')
      expect(v).toContain('两目录均不入 git')
    }
  });

  it('唯一模式：双模板面零残留（远征/突击词汇、mode 键、分模式标题禁现）', () => {
    for (const v of [MAIN_RENDER, renderSpecPipelineSection({ subagent: true })]) {
      expect(v).not.toContain('远征')
      expect(v).not.toContain('突击')
      expect(v).not.toContain('expedition')
      expect(v).not.toContain('blitz')
      expect(v).not.toContain('（突击模式）')
      expect(v).not.toContain('（远征模式）')
      expect(v).not.toContain('quick-tasks')
    }
  })

  it('流程图 = Spec 管线（grilling → createSpec → 用户评审 → to-tasks 拆解 → 派发 → 交付）', () => {
    expect(MAIN_RENDER).toContain('grilling')
    expect(MAIN_RENDER).toContain('createSpec')
    expect(MAIN_RENDER).toContain('to-tasks')
    expect(MAIN_RENDER).toContain('run-dag-tasks')
    // 拆解挂 approved；completed = 验收冻结，非拆解前置
    expect(MAIN_RENDER).toContain('to-tasks 拆解（approved 态）')
    expect(MAIN_RENDER).not.toContain('completed 拆解前置锚')
    expect(MAIN_RENDER).not.toContain('仅 completed 态')
    expect(MAIN_RENDER).toContain('| completed | 验收通过，冻结 |')
    expect(MAIN_RENDER).toContain('agent 只有在人类对该边显式授权后才可代写')
    expect(MAIN_RENDER).toContain('human-only 边只认显式授权，不适用隐式赞同')
    expect(MAIN_RENDER).toContain('禁止连推多态')
  })

  it('裁决问询顺序：先在响应消息描述、再 ask_user_question 批量提问（主会话；子会话裁剪版不含）', () => {
    expect(MAIN_RENDER).toContain('先在本轮响应消息正文里逐项写清背景、待裁决点与各选项的影响，再调 `ask_user_question` 把本轮全部待裁决项一次打包发出')
    expect(MAIN_RENDER).toContain('也不把一项裁决拆成多轮逐个提问')
    expect(renderSpecPipelineSection({ subagent: true })).not.toContain('裁决问询顺序')
  })

  it('常驻段瘦身（7.1）：大需求/里程诊断条目移除（迁 forge:spec-state 起步规则）；进入指引在（主会话；子会话裁剪版不含总纲词汇）', () => {
    expect(MAIN_RENDER).not.toContain('大需求走 Roadmap/Milestone')
    expect(MAIN_RENDER).not.toContain('Roadmap')
    expect(MAIN_RENDER).not.toContain('Milestone')
    expect(MAIN_RENDER).not.toContain('里程诊断')
    expect(MAIN_RENDER).not.toContain('spec_stats')
    expect(MAIN_RENDER).not.toContain('里程碑')
    // 进入指引：新想法或点名 spec 先进协作状态
    expect(MAIN_RENDER).toContain('用户提出新想法或点名 spec 时，先调 `enter_spec`')
    // 既有字符串 pin 保持
    expect(MAIN_RENDER).toContain('grilling')
    expect(MAIN_RENDER).toContain('to-tasks 拆解（approved 态）')
    const sub = renderSpecPipelineSection({ subagent: true })
    expect(sub).not.toContain('spec_stats')
    expect(sub).not.toContain('Milestone')
    expect(sub).not.toContain('enter_spec')
  })

  it('Goal 复核派发：主会话段写明委派 spec-reviewer，禁自写报告与手写 persona 替代；子会话裁剪版不含', () => {
    expect(MAIN_RENDER).toContain('Goal 处于 auto_reviewing 时，主 agent 必须经 `delegate_expert` 委派 `spec-reviewer` 执行复核')
    expect(MAIN_RENDER).toContain('复核报告由该 review agent 调 `review_goal` 提交')
    expect(MAIN_RENDER).toContain('主 agent 不自写复核报告，也不以 subagent 手写 persona 替代专家委派')
    expect(MAIN_RENDER).toContain('仅当 expert-squad 不在场（`delegate_expert` 工具不可用）时才退子代理')
    expect(MAIN_RENDER).toContain('Goal 进入 auto_reviewing 即派发，不等用户指令')
    const sub = renderSpecPipelineSection({ subagent: true })
    expect(sub).not.toContain('spec-reviewer')
    expect(sub).not.toContain('review_goal')
  })

  it('常驻段回归守卫（7.2）：瘦身不误删——状态机表与边表、文档位置与存储约束、AC 判据逐字一致规则在（主会话段）', () => {
    // 状态机逐态表：表头 + 六个状态行
    expect(MAIN_RENDER).toContain('| 状态 | 含义 | 进入条件 | 本环节做什么 | 输入 | 输出 |')
    expect(MAIN_RENDER).toContain('| draft | 文档草稿 |')
    expect(MAIN_RENDER).toContain('| awaiting_approval | 文档待评审 |')
    expect(MAIN_RENDER).toContain('| approved | 文档定稿，可拆解 |')
    expect(MAIN_RENDER).toContain('| in_progress | 实现中 |')
    expect(MAIN_RENDER).toContain('| awaiting_acceptance | 实现完成，待验收 |')
    expect(MAIN_RENDER).toContain('| completed | 验收通过，冻结 |')
    // 边表：表头 + 关键边行
    expect(MAIN_RENDER).toContain('| 边 | 触发方 | 条件 |')
    expect(MAIN_RENDER).toContain('| draft → awaiting_approval | agent | 用户要求送审 |')
    expect(MAIN_RENDER).toContain('| awaiting_acceptance → completed | 用户，或经用户显式授权的 agent（human-only） | 用户明示验收通过 |')
    expect(MAIN_RENDER).toContain('| completed 之后 | 无出边 | — |')
    // 文档位置与存储约束块
    expect(MAIN_RENDER).toContain('### 文档位置与存储约束')
    expect(MAIN_RENDER).toContain('存储约束')
    // AC 判据与拆解逐字一致规则
    expect(MAIN_RENDER).toContain('AC 判据 = 投影对齐键')
    expect(MAIN_RENDER).toContain('拆解时与 AC 判据逐字一致')
  })

  it('spec-stage-handoff 18：推进条件不写开始派发、add_tasks 在位、零 Spec 文档落点路径', () => {
    for (const v of [MAIN_RENDER, renderSpecPipelineSection({ dirs: DIRS }), renderSpecPipelineSection({ subagent: true, dirs: DIRS })]) {
      expect(v).not.toContain('开始派发')
      expect(v).not.toContain('batch_add_tasks')
      expect(v).not.toContain('spec.md（进 git 活正本）')
      expect(v).not.toMatch(/Spec 文档落\s*\S*spec\.md/)
    }
    expect(MAIN_RENDER).toContain('| approved → in_progress | 程序 | 拆解任务时由程序流转；执行任务须用户明确指示 |')
    expect(MAIN_RENDER).toContain('| in_progress | 实现中 | 拆解任务时由程序流转（approved → in_progress 机械边） |')
    expect(MAIN_RENDER).toContain('单次 add_tasks')
    // 隐式赞同规则保留不动
    expect(MAIN_RENDER).toContain('用户消息明确指向某一阶段（送审、批准、拆解、开跑、退回等）即视为赞同')
    // 落点改指协作状态注入的成文位置
    for (const v of [renderSpecPipelineSection({ dirs: DIRS }), renderSpecPipelineSection({ subagent: true })]) {
      expect(v).toContain('Spec 文档的成文位置以 Spec 状态段注入的「成文位置」行为准')
      expect(v).toContain('├─ specs')
    }
  })

  it('git 纪律条件注入：isGitRepo=true 追加；false/缺省零差异', () => {
    expect(renderSpecPipelineSection({ isGitRepo: true })).toContain('git 纪律')
    expect(renderSpecPipelineSection({})).not.toContain('git 纪律')
  })

  it('子会话裁剪版：目录树 + git 句在；六条总纲/流程图不入；测试分层纪律段在（类型职责迁移——层间不降级不越级）', () => {
    const sub = renderSpecPipelineSection({ subagent: true, isGitRepo: true })
    expect(sub).toContain('## Forge 工作纪律（子会话）')
    expect(sub).toContain('specs/{slug}/')
    expect(sub).toContain('git 纪律')
    expect(sub).toContain('### 测试分层纪律')
    expect(sub).toContain('判别锚恒为装配位置')
    expect(sub).toContain('能单元覆盖的不升集成，能集成覆盖的不升 e2e')
    expect(sub).not.toContain('### 总纲与核心规则')
    expect(sub).not.toContain('### 流程')
    expect(sub).not.toContain('```mermaid')
  })

  it('测试分层纪律段只入子会话变体（主会话职责面）', () => {
    expect(MAIN_RENDER).not.toContain('### 测试分层纪律')
    expect(renderSpecPipelineSection({ subagent: true })).toContain('### 测试分层纪律')
  })

  it('{{ 引用零残留（段文本零 {{var}} 依赖——目录事实由程序渲染，不落官方插值）', () => {
    for (const v of [MAIN_RENDER, renderSpecPipelineSection({ subagent: true }), renderSpecPipelineSection({ dirs: DIRS })]) {
      expect(v.match(/\{\{/g)).toBeNull()
      expect(v).toContain('forge_dirs')
    }
  })
})

// ─────────────────────────── 目录事实预渲染（绝对路径直出） ───────────────────────────

/** 合成目录事实（Windows 拼写——分隔符随文档根） */
const DIRS = {
  forgeDir: 'Z:\\proj\\.forge',
  specsDir: 'Z:\\proj\\.forge\\specs',
  probesDir: 'Z:\\proj\\.forge\\probes',
  spikesDir: 'Z:\\proj\\.forge\\spikes',
  tmpDir: 'Z:\\proj\\.forge\\tmp',
  roundtablesDir: 'Z:\\proj\\.forge\\roundtables',
}

describe('renderSpecPipelineSection——目录事实在场：绝对路径直出，零占位/指代', () => {
  const RESOLVED = renderSpecPipelineSection({ isGitRepo: true, dirs: DIRS })

  it('文档根/Spec 文档目录/探针/Spike/临时区均为绝对路径', () => {
    expect(RESOLVED).toContain('文档根：`Z:\\proj\\.forge\\`')
    expect(RESOLVED).toContain('Spec 文档目录 = `Z:\\proj\\.forge\\specs\\{slug}\\`')
    expect(RESOLVED).toContain('- 探针 → `Z:\\proj\\.forge\\probes` 下')
    expect(RESOLVED).toContain('- Spike → `Z:\\proj\\.forge\\spikes` 下')
    expect(RESOLVED).toContain('统一放 `Z:\\proj\\.forge\\tmp`，用完即清')
    // 目录树：根行为绝对路径，tmp 分区入树
    expect(RESOLVED).toContain('```text\nZ:\\proj\\.forge' + '\\\n├─ specs\\{slug}\\')
    expect(RESOLVED).toContain('├─ tmp\\')
    expect(RESOLVED).toContain('└─ roundtables\\{slug}\\')
  })

  it('指代与工具查询指引零残留（相对根/dirKey 指代/「经工具查询」句）', () => {
    for (const v of [RESOLVED, renderSpecPipelineSection({ subagent: true, dirs: DIRS })]) {
      expect(v).not.toContain('`.forge/`')
      expect(v).not.toContain('project.probes_dir')
      expect(v).not.toContain('project.spikes_dir')
      expect(v).not.toContain('统一放临时区')
      expect(v).not.toContain('经 forge_dirs 工具查询')
      expect(v).not.toContain('.forge/specs/{slug}/')
      // 带参路径仍指向受控解析工具
      expect(v).toContain('forge_resolve_path')
    }
  })

  it('posix 拼写的目录事实按 / 渲染', () => {
    const posix = renderSpecPipelineSection({
      dirs: { forgeDir: '/repo/.forge', specsDir: '/repo/.forge/specs', probesDir: '/repo/.forge/probes', spikesDir: '/repo/.forge/spikes', tmpDir: '/repo/.forge/tmp', roundtablesDir: '/repo/.forge/roundtables' },
    })
    expect(posix).toContain('文档根：`/repo/.forge/`')
    expect(posix).toContain('```text\n/repo/.forge/\n├─ specs/{slug}/')
    expect(posix).toContain('Spec 文档目录 = `/repo/.forge/specs/{slug}/`')
  })

  it('目录事实缺席 = 相对根记法 + 工具查询指引（降级态即改写前形态）', () => {
    const fallback = renderSpecPipelineSection({ isGitRepo: true })
    expect(fallback).toContain('文档根：`.forge/`（相对项目根；实际绝对路径经 forge_dirs 工具查询）')
    expect(fallback).toContain('`project.probes_dir`')
    expect(fallback).toContain('统一放临时区')
    expect(fallback).not.toContain('├─ tmp')
    expect(renderSpecPipelineSection({ isGitRepo: true, dirs: undefined })).toBe(fallback)
  })
})

describe('resolveSpecPromptProject——会话 cwd → 两缝现查（每次调用现求值）', () => {
  const anchors = [
    { dirKey: 'project.probes_dir', dir: 'Z:\\proj\\.forge\\probes' },
    { dirKey: 'project.spikes_dir', dir: 'Z:\\proj\\.forge\\spikes' },
    { dirKey: 'project.tmp_dir', dir: 'Z:\\proj\\.forge\\tmp' },
    { dirKey: 'project.docs_dir', dir: 'Z:\\proj\\.forge\\docs' },
  ]

  /** 五缝桩（惰性工厂 provide 形态——reflect.get(缝键) 返回工厂） */
  function seamCtx(faces: Record<string, unknown>, calls: { cwd?: string[]; projectId?: string[] } = {}) {
    return {
      reflect: {
        get: (name: string) => () => {
          const face = faces[name]
          if (name === 'forge.projectResolution' && typeof (face as { resolveProject?: unknown })?.resolveProject === 'function') {
            return { resolveProject: (cwd: string) => { calls.cwd?.push(cwd); return (face as { resolveProject: (cwd: string) => unknown }).resolveProject(cwd) } }
          }
          if (name === 'forge.dirFacts' && typeof (face as { listAnchors?: unknown })?.listAnchors === 'function') {
            return { listAnchors: (projectId: string) => { calls.projectId?.push(projectId); return (face as { listAnchors: (id: string) => unknown }).listAnchors(projectId) } }
          }
          return face
        },
      },
    }
  }

  it('git 主树/worktree：归属归拢主项目 → 锚清单 → 目录事实（spec.dir 经登记条目解析）', async () => {
    const calls: { cwd?: string[]; projectId?: string[] } = { cwd: [], projectId: [] }
    const ctx = seamCtx(
      {
        'forge.projectResolution': { resolveProject: async () => ({ projectId: 'p-main', projectRoot: 'Z:\\proj', isGit: true }) },
        'forge.dirFacts': { listAnchors: async () => anchors },
      },
      calls,
    )
    expect(await resolveSpecPromptProject(ctx, 'Z:\\proj\\.forge\\worktrees\\x')).toEqual({
      isGit: true,
      dirs: {
        ...DIRS,
        roundtablesDir: 'Z:\\proj\\.forge\\roundtables',
      },
    })
    expect(calls.cwd).toEqual(['Z:\\proj\\.forge\\worktrees\\x'])
    expect(calls.projectId).toEqual(['p-main'])
  })

  it('非 git 工作区：归属 null → forge.projects 清单按路径直配（大小写/分隔符归一）', async () => {
    const calls: { projectId?: string[] } = { projectId: [] }
    const ctx = seamCtx(
      {
        'forge.projectResolution': { resolveProject: async () => null },
        'forge.projects': { listProjects: async () => [{ id: 'p-other', wsPath: 'Z:\\other' }, { id: 'p-plain', wsPath: 'z:/plain' }] },
        'forge.dirFacts': { listAnchors: async () => anchors },
      },
      calls,
    )
    expect((await resolveSpecPromptProject(ctx, 'Z:\\Plain'))?.dirs?.probesDir).toBe('Z:\\proj\\.forge\\probes')
    expect(calls.projectId).toEqual(['p-plain'])
  })

  it('降级径：无 cwd / 缝缺席 / 未归属 / 锚键缺席 / 缝抛错 = undefined + diag 留痕', async () => {
    const lines: string[] = []
    const diag = (l: string) => lines.push(l)
    const ok = {
      'forge.projectResolution': { resolveProject: async () => null },
      'forge.dirFacts': { listAnchors: async () => anchors },
    }
    expect(await resolveSpecPromptProject(seamCtx(ok), undefined, diag)).toBeUndefined()
    expect(await resolveSpecPromptProject(seamCtx({ 'forge.dirFacts': ok['forge.dirFacts'] }), 'Z:\\x', diag)).toBeUndefined()
    expect(await resolveSpecPromptProject(seamCtx({ 'forge.projectResolution': ok['forge.projectResolution'] }), 'Z:\\x', diag)).toBeUndefined()
    expect(await resolveSpecPromptProject(seamCtx(ok), 'Z:\\unregistered', diag)).toBeUndefined()
    // 工厂产出劣形（listAnchors 非函数）= 缝缺席
    expect(await resolveSpecPromptProject(seamCtx({ ...ok, 'forge.dirFacts': { listAnchors: 42 } }), 'Z:\\x', diag)).toBeUndefined()
    expect(await resolveSpecPromptProject(seamCtx({ ...ok, 'forge.projects': { listProjects: async () => [{ id: 'p-plain', wsPath: 'Z:\\x' }] }, 'forge.dirFacts': { listAnchors: async () => [] } }), 'Z:\\x', diag)).toEqual({ isGit: false })
    const throwing = { reflect: { get: () => () => { throw new Error('boom') } } }
    expect(await resolveSpecPromptProject(throwing, 'Z:\\x', diag)).toBeUndefined()
    // 归属已定但目录不可达（dirFacts 缝缺席 / 锚键缺失）= 只给 isGit、dirs 缺席
    const gitOnly = seamCtx({ 'forge.projectResolution': { resolveProject: async () => ({ projectId: 'p-main', isGit: true }) } })
    expect(await resolveSpecPromptProject(gitOnly, 'Z:\\proj', diag)).toEqual({ isGit: true })
    const partial = seamCtx({ ...ok, 'forge.projectResolution': { resolveProject: async () => ({ projectId: 'p-main', isGit: true }) }, 'forge.dirFacts': { listAnchors: async () => [{ dirKey: 'project.spikes_dir', dir: 'Z:\\proj\\.forge\\spikes' }] } })
    expect(await resolveSpecPromptProject(partial, 'Z:\\proj', diag)).toEqual({ isGit: true })
    expect(lines.every((l) => l.includes('提示段目录事实未解析')), lines.join('\n')).toBe(true)
    expect(lines.some((l) => l.includes('目录键 project.probes_dir 缺席'))).toBe(true)
  })

  it('sessionCwdOf：header.cwd 字符串在场才给值', () => {
    expect(sessionCwdOf({ agent: { session: { header: { cwd: 'Z:\\w' } } } })).toBe('Z:\\w')
    expect(sessionCwdOf({ agent: { session: { header: { cwd: '' } } } })).toBeUndefined()
    expect(sessionCwdOf({ agent: { session: { header: { cwd: 7 } } } })).toBeUndefined()
    expect(sessionCwdOf(undefined)).toBeUndefined()
  })
})

describe('renderPipelineDirsInto——官方 system-prompt/assemble waterfall 改写体', () => {
  const assembly = (context?: unknown, presetBinding?: string) => ({
    sections: [{ name: FORGE_PIPELINE_SECTION_NAME, text: specPipelineSectionText(context as never, { presetBinding }) }],
  })

  it('命中段重渲染为绝对路径；非自有段不动；下游改写（next 结果）保留', async () => {
    const a = assembly(MAIN)
    a.sections.push({ name: 'other', text: 'keep' })
    await renderPipelineDirsInto(a, { isGit: false, dirs: DIRS }, {}, false)
    expect(a.sections[0]!.text).toBe(renderSpecPipelineSection({ dirs: DIRS }))
    expect(a.sections[1]!.text).toBe('keep')
    const sub = assembly(SUB)
    await renderPipelineDirsInto(sub, { isGit: false, dirs: DIRS }, {}, true)
    expect(sub.sections[0]!.text).toContain('## Forge 工作纪律（子会话）')
    expect(sub.sections[0]!.text).toContain('文档根：`Z:\\proj\\.forge\\`')
  })

  it('段缺席 / 空串（预设未命中）/ 目录事实未解析 = 原样', async () => {
    const none = { sections: [{ name: 'other', text: 'keep' }] }
    await renderPipelineDirsInto(none, { isGit: false, dirs: DIRS }, {}, false)
    expect(none.sections[0]!.text).toBe('keep')
    const miss = assembly(MAIN, 'forge')
    await renderPipelineDirsInto(miss, { isGit: true, dirs: DIRS }, { presetBinding: 'forge' }, false)
    expect(miss.sections[0]!.text).toBe('')
    const unresolved = assembly(MAIN)
    const before = unresolved.sections[0]!.text
    await renderPipelineDirsInto(unresolved, undefined, {}, false)
    expect(unresolved.sections[0]!.text).toBe(before)
    expect(before).toContain('文档根：`.forge/`')
  })
})

describe('插件装配——system-prompt/assemble 监听挂接（目录事实预渲染）', () => {
  /** cordis ctx 桩：systemPrompt + 事件总线 + 两缝 */
  function hostStub(faces: Record<string, unknown> = {}) {
    const listeners: ((assembly: unknown, context: unknown, next: () => Promise<unknown>) => Promise<unknown>)[] = []
    const lines: string[] = []
    const ctx = {
      systemPrompt: {
        section: () => () => {},
      },
      reflect: { provide: () => () => {}, get: (name: string) => () => faces[name] },
      emit: () => {},
      on: (event: string, listener: (assembly: unknown, context: unknown, next: () => Promise<unknown>) => Promise<unknown>) => {
        if (event === 'system-prompt/assemble') listeners.push(listener)
        return () => {
          const at = listeners.indexOf(listener)
          if (at >= 0) listeners.splice(at, 1)
        }
      },
    }
    return { ctx, listeners, lines }
  }

  it('监听在场：装配后 forge:pipeline 段文本即绝对路径；卸载退订', async () => {
    const t = hostStub({
      'forge.projectResolution': { resolveProject: async () => ({ projectId: 'p-main', isGit: true }) },
      'forge.dirFacts': { listAnchors: async () => [{ dirKey: 'project.probes_dir', dir: 'Z:\\proj\\.forge\\probes' }, { dirKey: 'project.spikes_dir', dir: 'Z:\\proj\\.forge\\spikes' }, { dirKey: 'project.tmp_dir', dir: 'Z:\\proj\\.forge\\tmp' }] },
    })
    const dispose = specPlugin(t.ctx, { comboMark: true, dbFile: ':memory:', home: join(tmpdir(), 'spec-prompt-home'), diag: (l: string) => t.lines.push(l) })
    try {
      expect(t.listeners).toHaveLength(1)
      const text = renderSpecPipelineSection({})
      const downstream = { marker: true }
      const assembly = { sections: [{ name: FORGE_PIPELINE_SECTION_NAME, text }], contexts: [], tools: [], variables: {} }
      const result = await t.listeners[0]!(assembly, { agent: { session: { header: { cwd: 'Z:\\proj' } } } }, async () => ({ ...assembly, ...downstream }))
      // 下游结果权威保留 + 自有段已重渲染
      expect(result).toMatchObject(downstream)
      expect((result as { sections: { text: string }[] }).sections[0]!.text).toContain('文档根：`Z:\\proj\\.forge\\`')
      expect(t.lines.filter((l) => l.includes('提示段目录事实未解析'))).toEqual([])
    } finally {
      dispose()
    }
    expect(t.listeners).toHaveLength(0)
  })

  it('bug 5e453b16：git 纪律行按归属解析 isGit 能力位注入（宿主注册径）；非 git 工作区不含', async () => {
    const run = async (resolution: unknown, projects?: unknown) => {
      const t = hostStub({
        'forge.projectResolution': resolution,
        ...(projects === undefined ? {} : { 'forge.projects': projects }),
      })
      const dispose = specPlugin(t.ctx, { comboMark: true, dbFile: ':memory:', home: join(tmpdir(), 'spec-prompt-home'), diag: () => {} })
      try {
        const assembly = { sections: [{ name: FORGE_PIPELINE_SECTION_NAME, text: renderSpecPipelineSection({}) }] }
        const result = await t.listeners[0]!(assembly, { agent: { session: { header: { cwd: 'Z:\\proj' } } } }, async () => assembly)
        return (result as { sections: { text: string }[] }).sections[0]!.text
      } finally {
        dispose()
      }
    }
    const git = await run({ resolveProject: async () => ({ projectId: 'p-main', projectRoot: 'Z:\\proj', isGit: true }) })
    expect(git).toContain('git 纪律')
    const plain = await run(
      { resolveProject: async () => null },
      { listProjects: async () => [{ id: 'p-plain', wsPath: 'Z:\\proj' }] },
    )
    expect(plain).not.toContain('git 纪律')
    expect(plain).toContain('文档根：`.forge/`')
  })

  it('目录事实未解析：段文本原样（相对根记法）+ warn 留痕，不抛', async () => {
    const t = hostStub()
    const dispose = specPlugin(t.ctx, { comboMark: true, dbFile: ':memory:', home: join(tmpdir(), 'spec-prompt-home'), diag: (l: string) => t.lines.push(l) })
    try {
      const text = renderSpecPipelineSection({})
      const assembly = { sections: [{ name: FORGE_PIPELINE_SECTION_NAME, text }] }
      const result = await t.listeners[0]!(assembly, { agent: { id: 's' } }, async () => assembly)
      expect((result as { sections: { text: string }[] }).sections[0]!.text).toBe(text)
      expect(t.lines.some((l) => l.includes('提示段目录事实未解析'))).toBe(true)
    } finally {
      dispose()
    }
  })

  /**
   * 状态段 waterfall 断言：装配 listener 对已组装的 forge:spec-state 段按目录事实重渲染。
   * 协作态经 sessionProjections 桩给入（有锚 demo-spec）；句柄 await 后就绪，故装配后先让出一拍。
   */
  const stageTextAfterWaterfall = async (
    faces: Record<string, unknown>,
    state: { active: boolean; slug: string | null },
  ): Promise<{ text: string; lines: string[] }> => {
    const t = hostStub(faces)
    const sections: { name: string; text: unknown }[] = []
    t.ctx.systemPrompt.section = (section: { name: string; text: unknown }) => { sections.push(section); return () => {} }
    ;(t.ctx as Record<string, unknown>).sessionProjections = { register: async () => ({ stateOf: () => state }) }
    const dispose = specPlugin(t.ctx, { comboMark: true, dbFile: ':memory:', home: join(tmpdir(), 'spec-prompt-home'), diag: (l: string) => t.lines.push(l) })
    try {
      await new Promise((resolve) => setTimeout(resolve, 0))
      const context = { agent: { id: 's', session: { header: { cwd: 'Z:\\proj' } } } }
      // 官方装配先同步求值各段 text——生产同步回调不注入基目录，成文位置行缺席
      const stage = {
        name: SPEC_STATE_SECTION_NAME,
        text: (sections.find((s) => s.name === SPEC_STATE_SECTION_NAME)!.text as (c: unknown) => string)(context),
      }
      const assembly = { sections: [{ name: FORGE_PIPELINE_SECTION_NAME, text: renderSpecPipelineSection({}) }, stage] }
      await t.listeners[0]!(assembly, context, async () => assembly)
      return { text: stage.text, lines: t.lines }
    } finally {
      dispose()
    }
  }
  const anchors = (forgeDir: string) => ({ 'forge.dirFacts': { listAnchors: async () => [
    { dirKey: 'project.probes_dir', dir: `${forgeDir}\\probes` },
    { dirKey: 'project.spikes_dir', dir: `${forgeDir}\\spikes` },
    { dirKey: 'project.tmp_dir', dir: `${forgeDir}\\tmp` },
  ] } })
  const resolution = { 'forge.projectResolution': { resolveProject: async () => ({ projectId: 'p-main', isGit: true }) } }
  const noAnchor = { active: true, slug: null }

  it('spec-stage-handoff 15：状态段成文位置为目录查询同源的绝对路径，仅 <slug> 一处占位', async () => {
    const { text } = await stageTextAfterWaterfall({ ...resolution, ...anchors('Z:\\proj\\.forge') }, { active: true, slug: null })
    expect(text).toContain('- 成文位置：Z:\\proj\\.forge\\specs\\<slug>\\spec.md')
    expect(text.split('<slug>')).toHaveLength(2)
    expect(text.replace('<slug>', '')).not.toContain('<')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('.forge/')
  })

  it('spec-stage-handoff 13：已批准状态段的设计产物路径为 spec 目录下 design 子目录的绝对路径', () => {
    const pure = renderSpecStageSection({ active: true, slug: 'demo-spec' }, { specStatus: 'approved', milestone: null, enteredAt: '2026-12-01T02:20:00.000Z' }, 'Z:\\proj\\.forge\\specs')
    expect(pure).toContain('- 设计产物落 Z:\\proj\\.forge\\specs\\demo-spec\\design\\（design.md、wireframe.md、prototype\\、api-handbook.md）。')
    expect(pure).toContain('是否执行任务由用户明确指示')
    expect(pure.endsWith('等用户下令。')).toBe(true)
    expect(pure).not.toContain('<')
  })

  it('目录查询两次返回不同基目录：两次装配各含对应值（现查不缓存）', async () => {
    const first = await stageTextAfterWaterfall({ ...resolution, ...anchors('Z:\\a\\.forge') }, { active: true, slug: null })
    const second = await stageTextAfterWaterfall({ ...resolution, ...anchors('Z:\\b\\.forge') }, { active: true, slug: null })
    expect(first.text).toContain('- 成文位置：Z:\\a\\.forge\\specs\\<slug>\\spec.md')
    expect(second.text).toContain('- 成文位置：Z:\\b\\.forge\\specs\\<slug>\\spec.md')
  })

  it('目录查询不可用：状态段不出成文位置行 + warn 诊断，不退回相对路径', async () => {
    const { text, lines } = await stageTextAfterWaterfall({}, noAnchor)
    expect(text).toContain('当前未关联 spec')
    expect(text).not.toContain('成文位置')
    expect(text).not.toContain('.forge/')
    expect(lines.some((l) => l.includes('提示段目录事实未解析'))).toBe(true)
  })
})

// ─────────────────────────── presetBinding 注入判据（两态必红） ───────────────────────────

describe('sessionAgentPresetOf——事件回放投影（出生头为基 + agent-preset/selected 覆盖）', () => {
  it('无事件 = 出生头（投影基座）', () => {
    expect(sessionAgentPresetOf(sessionOf({ agentPreset: 'forge' }))).toBe('forge')
  })

  it('selected 事件覆盖出生头（自尾向首最近一次 string 型 agentPreset）', () => {
    expect(sessionAgentPresetOf(sessionOf({ agentPreset: 'other' }, [unrelated, selected('forge')]))).toBe('forge')
    expect(sessionAgentPresetOf(sessionOf({ agentPreset: 'forge' }, [selected('a'), selected('b')]))).toBe('b')
  })

  it('防御读面：session 缺席 / snapshotEvents 缺席或抛错 / 形状漂移 = 出生头或 undefined', () => {
    expect(sessionAgentPresetOf(undefined)).toBeUndefined()
    expect(sessionAgentPresetOf({})).toBeUndefined()
    expect(sessionAgentPresetOf({ header: { agentPreset: 'forge' }, snapshotEvents: () => { throw new Error('boom') } })).toBe('forge')
    expect(sessionAgentPresetOf(sessionOf(undefined, [{ type: 'agent-preset/selected', data: { agentPreset: 42 } }]))).toBeUndefined()
  })
})

describe('specPipelineSectionText——presetBinding 注入判据（核销报告 §3：每次组装现求值）', () => {
  const vars = { presetBinding: undefined as string | undefined, isGitRepo: false }

  it('缺省（无 presetBinding）：无条件注入——主会话全文、子会话裁剪版', () => {
    expect(specPipelineSectionText(MAIN, vars)).toContain('## Forge 任务管线')
    expect(specPipelineSectionText(SUB, vars)).toContain('## Forge 工作纪律（子会话）')
    // 无 agent / 无 session 的装配上下文同属缺省态
    expect(specPipelineSectionText(undefined, vars)).toContain('## Forge 任务管线')
  })

  it('presetBinding=forge + 会话预设命中（事件投影）：注入；未命中（无预设/他预设）：空串过滤', () => {
    const bound = { ...vars, presetBinding: 'forge' }
    const hitMain = { agent: { id: 's1', session: sessionOf({ agentPreset: 'forge' }) } }
    const hitByEvent = { agent: { id: 's2', session: sessionOf({ agentPreset: 'other' }, [selected('forge')]) } }
    const missNoPreset = { agent: { id: 's3' } }
    const missOther = { agent: { id: 's4', session: sessionOf({ agentPreset: 'other' }) } }
    const missStaleHeader = { agent: { id: 's5', session: sessionOf({ agentPreset: 'other' }, [selected('not-forge')]) } }
    expect(specPipelineSectionText(hitMain, bound)).toContain('## Forge 任务管线')
    expect(specPipelineSectionText(hitByEvent, bound)).toContain('## Forge 任务管线')
    expect(specPipelineSectionText(missNoPreset, bound)).toBe('')
    expect(specPipelineSectionText(missOther, bound)).toBe('')
    expect(specPipelineSectionText(missStaleHeader, bound)).toBe('')
  })

  it('绑定 + 子会话命中：裁剪版照常注入（判据只看预设投影，角色分流照旧）', () => {
    const bound = { ...vars, presetBinding: 'forge' }
    const subHit = { agent: { id: 'c1', session: sessionOf({ origin: 'subagent', agentPreset: 'forge' }) } }
    const subMiss = { agent: { id: 'c2', session: sessionOf({ origin: 'subagent' }) } }
    expect(specPipelineSectionText(subHit, bound)).toContain('## Forge 工作纪律（子会话）')
    expect(specPipelineSectionText(subMiss, bound)).toBe('')
  })

  it('空串 = 官方 dsh-system-prompt 对空串 section 整体过滤语义（与从未注册一致）', () => {
    expect(specPipelineSectionText(MAIN, { ...vars, presetBinding: 'forge' })).toBe('')
  })

  it('子会话装配单点判据 isSubagentAssembly（origin === subagent；缺席/异常形状 = 主会话）', () => {
    expect(isSubagentAssembly(SUB)).toBe(true)
    expect(isSubagentAssembly(MAIN)).toBe(false)
    expect(isSubagentAssembly(undefined)).toBe(false)
    expect(isSubagentAssembly({ agent: {} } as never)).toBe(false)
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

describe('registerSpecPromptSections——提示段注册恒在（A1 自含形态）', () => {
  it('缺省注册：pipeline + doc-style 两段在场，disposer 全注销', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, {})
    expect(stub.sections.map((s) => s.name).sort()).toEqual(['forge:doc-style', 'forge:pipeline'])
    expect(stub.sections.find((s) => s.name === 'forge:pipeline')?.order).toBe(510)
    dispose()
    expect(stub.sections).toHaveLength(0)
  })

  it('pipeline 段 text = 按装配求值函数：presetBinding 判据透传（绑定 + 未命中 = 空串）', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, { presetBinding: 'forge' })
    const section = stub.sections.find((s) => s.name === 'forge:pipeline')!
    const text = section.text as (context: unknown) => string
    expect(text({ agent: { id: 's1' } })).toBe('')
    expect(text({ agent: { id: 's2', session: sessionOf({ agentPreset: 'forge' }) } })).toContain('## Forge 任务管线')
    dispose()
  })
})

// ─────────────────────────── 7.3 常驻段瘦身：子会话装配不含协作两段 ───────────────────────────

describe('7.3 子会话装配路径段名清单不含 forge:spec / forge:spec-state', () => {
  // 断言装配路径的段名清单（官方 system-prompt 对空串 section 整体过滤——段 text 空 = 不入清单），
  // 不做 token 扫描；协作态判据用既有子会话上下文 SUB（isSubagentAssembly 同径）。
  function registerCollab() {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, {}, {
      pending: new PendingSpecIntents(),
      stateOf: () => ({ active: true, slug: null }),
      querySpec: () => 'draft',
      queryAnchor: () => undefined,
    })
    return { stub, dispose }
  }
  const assemblyNames = (stub: ReturnType<typeof stubSystemPrompt>, context: unknown) =>
    stub.sections.filter((s) => (typeof s.text === 'function' ? (s.text as (c: unknown) => string)(context) : (s.text as string)) !== '').map((s) => s.name)

  it('主会话（协作态）：两段在场', () => {
    const { stub, dispose } = registerCollab()
    try {
      const names = assemblyNames(stub, MAIN)
      expect(names).toContain('forge:spec')
      expect(names).toContain('forge:spec-state')
    } finally { dispose() }
  })

  it('子会话装配（协作态）：段名清单不含 forge:spec 与 forge:spec-state', () => {
    const { stub, dispose } = registerCollab()
    try {
      const names = assemblyNames(stub, SUB)
      expect(names).not.toContain('forge:spec')
      expect(names).not.toContain('forge:spec-state')
    } finally { dispose() }
  })

  it('子会话装配（未激活 × 有待验收）：两段仍恒为空串', () => {
    const stub = stubSystemPrompt()
    const dispose = registerSpecPromptSections({ systemPrompt: stub.face }, {}, {
      pending: new PendingSpecIntents(),
      stateOf: () => ({ active: false, slug: 'order-export', handoffs: ['order-export'] }),
      querySpec: () => 'awaiting_acceptance',
      queryAnchor: () => undefined,
    })
    try {
      // 子会话求值：两段均空
      const subNames = assemblyNames(stub, SUB)
      expect(subNames).not.toContain('forge:spec')
      expect(subNames).not.toContain('forge:spec-state')
      // 同一装配主会话求值：状态段有告知、协作段为空
      const names = assemblyNames(stub, MAIN)
      expect(names).toContain('forge:spec-state')
      expect(names).not.toContain('forge:spec')
    } finally { dispose() }
  })
})

// ─────────────────────────── A1 自含形态禁词机检 ───────────────────────────

describe('禁词机检——config.mode/presetModeOf 双模板面零残留（AC6）', () => {
  // tests/prompt/ → spec 包根两级上：tests/prompt → tests → 包根
  const SPEC_ROOT = fileURLToPath(new URL('../..', import.meta.url))
  // 包根 → 仓检出根三级上：plugins/spec → plugins → 检出根
  const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
  const read = (abs: string) => readFileSync(abs, 'utf8')

  it('spec 包源码零预设知识（expedition/blitz/远征/突击/presetModeOf/config.mode 禁现）', () => {
    const src =
      read(join(SPEC_ROOT, 'host/prompt/index.ts')) +
      read(join(SPEC_ROOT, 'host/index.ts')) +
      read(join(SPEC_ROOT, 'host/faces.ts')) +
      read(join(SPEC_ROOT, 'cordis.patch.yml'))
    for (const banned of ['expedition', 'blitz', '远征', '突击', 'presetModeOf', 'config.mode']) {
      expect(src, `禁词「${banned}」命中 spec 包源码`).not.toContain(banned)
    }
  })

  it('宿主 preset 底稿 plugin-forge 行零 mode 键残留', () => {
    for (const preset of ['expedition.patch.yml', 'blitz.patch.yml']) {
      const lines = read(join(REPO_ROOT, 'apps', 'host', 'src', 'profile', 'presets', preset)).split(/\r?\n/)
      expect(lines.some((l) => /^ *mode: *(expedition|blitz) *$/.test(l)), `${preset} 残留 mode 键`).toBe(false)
    }
  })
})
