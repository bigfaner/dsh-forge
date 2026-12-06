// forge:tenets 信条段渲染（prompt-consolidation design 二/三/4.1——段归属归 project 插件，
// 正文以 prompts/tenets-communication.md 与 prompts/tenets-doc-locations.md 为正本，经构建期
// 内联为字符串常量）。渲染纯函数「md 文本 + 运行期事实」：角色选块（交流方式仅主会话）+
// 目录占位符替换（lib/api replacePromptPlaceholders——机械在 lib，词表与退路映射归本插件）+
// git 句/退路行按条件追加于「存储约束」末尾。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——文本禁用裸 {{。

import { replacePromptPlaceholders } from '@dsh-forge/lib-api/tools/prompt-placeholder'
import { TENETS_COMMUNICATION_MD, TENETS_DOC_LOCATIONS_MD } from './prompts.js'

/** 段名（prompt-consolidation 段序表：forge:tenets） */
export const FORGE_TENETS_SECTION_NAME = 'forge:tenets'

/** 段序（prompt-consolidation 段序表：510——最稳定的通用规则段） */
export const FORGE_TENETS_SECTION_ORDER = 510

/** 会话角色（交流方式小节仅主会话拼接——选块在渲染函数，md 内不做切除） */
export type TenetsRole = 'main' | 'subagent'

/** 预渲染目录事实（装配期经目录键注册表现查——与 forge_dirs 工具同源；目录行尾带分隔符） */
export interface TenetsDirs {
  /** 文档根（工作区 .forge 目录，行尾带分隔符） */
  readonly docsRoot: string
  /** Spec 文档基目录（其下按 slug 分子目录，行尾带分隔符） */
  readonly specsBase: string
  /** 探针目录（行尾带分隔符） */
  readonly probes: string
  /** Spike 目录（行尾带分隔符） */
  readonly spikes: string
  /** 工作区临时区（行尾带分隔符） */
  readonly tmp: string
  /** 圆桌纪要目录（行尾带分隔符） */
  readonly roundtables: string
}

/** 段渲染入参（git 归属 + 预渲染目录事实；dirs 缺席 = 目录不可查退路） */
export interface TenetsSectionVars {
  readonly role: TenetsRole
  /** 本项目是否为 git 仓库（渲染纯函数不做探测——调用点注入） */
  readonly isGit: boolean
  /** 目录事实（缺席 = 六占位符退相对根记法 + 退路指引行） */
  readonly dirs?: TenetsDirs
}

/** 会话 → 提示段项目事实现查产物（归属 git 能力位 + 预渲染目录事实） */
export interface TenetsFacts {
  readonly isGit: boolean
  readonly dirs?: TenetsDirs
}

/** git 纪律行（isGit 条件追加于「存储约束」末尾——spec 条件句逐字） */
const GIT_LINE = '- 项目为 git 仓库：提交按逻辑单元分批，不混入无关改动'

/** 目录不可查退路指引行（dirs 缺席时追加于「存储约束」末尾——spec 条件句逐字） */
const FALLBACK_LINE = '- 以上目录的绝对路径经 forge_dirs 查询'

/** 条件行追加锚（「存储约束」末条bullet 前缀——逐行定位后紧随追加） */
const ANCHOR_PREFIX = '- 其余目录经 forge_dirs 查询'

/** 目录不可查退路值表（相对根记法——spec 占位符替换表逐字） */
const FALLBACK_DIR_VALUES: Readonly<Record<string, string>> = {
  文档根: '.forge/',
  'Spec 文档基目录': '.forge/specs/',
  探针目录: '.forge/probes/',
  'Spike 目录': '.forge/spikes/',
  临时区目录: '.forge/tmp/',
  圆桌纪要目录: '.forge/roundtables/',
}

/** 目录可查值表（行尾分隔符随基目录写法） */
function dirValuesOf(dirs: TenetsDirs): Readonly<Record<string, string>> {
  return {
    文档根: dirs.docsRoot,
    'Spec 文档基目录': dirs.specsBase,
    探针目录: dirs.probes,
    'Spike 目录': dirs.spikes,
    临时区目录: dirs.tmp,
    圆桌纪要目录: dirs.roundtables,
  }
}

/**
 * 文档位置与存储约束块（主/子共用）：条件行（git 句 / 退路指引行）逐行定位于
 * 「存储约束」末条 bullet 之后追加，再做目录占位符替换。
 */
export function renderTenetsDocLocations(vars: {
  isGit: boolean
  dirs?: TenetsDirs
}): string {
  let body = TENETS_DOC_LOCATIONS_MD
  const extras = [
    ...(vars.isGit ? [GIT_LINE] : []),
    ...(vars.dirs === undefined ? [FALLBACK_LINE] : []),
  ]
  if (extras.length > 0) {
    const lines = body.split('\n')
    const anchorIndex = lines.findIndex((line) =>
      line.startsWith(ANCHOR_PREFIX),
    )
    if (anchorIndex !== -1) lines.splice(anchorIndex + 1, 0, ...extras)
    body = lines.join('\n')
  }
  return replacePromptPlaceholders(
    body,
    vars.dirs === undefined ? FALLBACK_DIR_VALUES : dirValuesOf(vars.dirs),
  )
}

/**
 * forge:tenets 段全文（角色选块 + 条件句——纯胶水）：主会话 = 交流方式小节在前 +
 * 文档位置与存储约束在后；子会话 = 仅文档位置与存储约束。
 */
export function renderTenetsSection(vars: TenetsSectionVars): string {
  const docLocations = renderTenetsDocLocations(vars)
  return vars.role === 'main'
    ? `${TENETS_COMMUNICATION_MD}\n${docLocations}`
    : docLocations
}
