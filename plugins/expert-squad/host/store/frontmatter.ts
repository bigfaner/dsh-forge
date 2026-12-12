// store/frontmatter —— 专家档案 .md 解析与注册期校验（tech-design §8 数据模型）。
// 单文件 fail-loud：任何不合法 → { ok: false, reason }（reason 含文件路径与原因），
// 由上层（scan/registry）跳过该文件、其余专家不受影响（§9 FMEA 首行）。
// 校验：必填 name/title/description/tools；禁裸 {{（persona {{…}} 插值语义互洽，
// 见 review-tech-report §组装内核）；同层撞名拒绝；name 建档后不可改。

import matter from 'gray-matter'
import type { ReasoningEffortLevel } from '@dsh-forge/lib-api/dto/forge'

/**
 * 推理档位（spec expert-profile-contract-to-lib：改引 lib/api 契约同源取型——
 * dto/forge 的 ReasoningEffortLevel（Exclude<ReasoningLevel, "default">），上游收窄/扩档
 * 编译期同源红/绿；缺省 = 不下发 effort，语义不变）。
 */
export type ExpertReasoning = ReasoningEffortLevel

const EXPERT_REASONING_LEVELS: readonly ExpertReasoning[] = [
  'low',
  'medium',
  'high',
]

function isExpertReasoning(
  v: FrontmatterValue | undefined,
): v is ExpertReasoning {
  return (
    typeof v === 'string' &&
    (EXPERT_REASONING_LEVELS as readonly string[]).includes(v)
  )
}

/** 专家档案解析产物（§7 ExpertRecord 的档案半——origin/enabled 由 registry 层附加）。 */
export interface ExpertRecord {
  /** 英文键正本，唯一，建档后不可改 */
  name: string
  /** 简介（选人依据） */
  title: string
  description: string
  /** 人设 Markdown 原文（frontmatter 块之后，不拼接） */
  personaMd: string
  /** 工具白名单 → 使用方映射 toolFilter */
  tools: string[]
  skills: string[]
  /** 可选，派发模型偏好 */
  model?: string
  /** 可选，派发 provider 偏好（同 model 口径；compose 面与 model 成对消费） */
  provider?: string
  /** 可选，推理档位出厂值（随包档案可选；生效链 experts > 档案 > defaultAgentOptions > 不下发） */
  reasoning?: ExpertReasoning
}

interface FrontmatterRecord extends Record<string, FrontmatterValue> {}
type FrontmatterValue =
  | string
  | number
  | boolean
  | null
  | readonly FrontmatterValue[]
  | FrontmatterRecord

type ExpertParseResult =
  | { ok: true; record: ExpertRecord }
  | { ok: false; reason: string }

function isStringArray(v: FrontmatterValue | undefined): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string')
}

/** 禁裸 {{ ——档案文本任何位置出现裸 `{{` 即拒绝（与 persona 严格 `{{…}}` 插值语义冲突）。 */
function containsBareMustache(s: string): boolean {
  return s.includes('{{')
}

// Root cause (bug b29f77e7): 模型/脚本写入档案时常把换行写成字面 `\n` 转义序列——
// 解析层归一为真实换行，视图渲染/编辑 textarea/persona 注入三面同源生效（编辑保存
// 后归一结果固化落盘）。无字面 \n 的档案零变化。
function normalizeEscapedNewlines(s: string): string {
  return s.includes('\\n') ? s.replaceAll('\\n', '\n') : s
}

function parseFrontmatterBlock(
  filePath: string,
  content: string,
):
  | { ok: true; data: Record<string, FrontmatterValue>; personaMd: string }
  | { ok: false; reason: string } {
  try {
    const parsed = matter(content)
    return {
      ok: true,
      data: parsed.data,
      personaMd: parsed.content.trim(),
    }
  } catch (cause) {
    return {
      ok: false,
      reason: `${filePath}: frontmatter YAML 解析失败——${cause instanceof Error ? cause.message : String(cause)}`,
    }
  }
}

function validateRequiredFields(
  filePath: string,
  data: Record<string, FrontmatterValue>,
): string | undefined {
  const name = data.name
  if (typeof name !== 'string' || name.trim() === '') {
    return `${filePath}: 必填字段 name 缺失或为空`
  }
  const title = data.title
  if (typeof title !== 'string' || title.trim() === '') {
    return `${filePath}: 必填字段 title 缺失或为空`
  }
  const description = data.description
  if (typeof description !== 'string' || description.trim() === '') {
    return `${filePath}: 必填字段 description 缺失或为空`
  }
  const tools = data.tools
  if (!isStringArray(tools) || tools.length === 0) {
    return `${filePath}: 必填字段 tools 缺失、为空或非字符串数组`
  }
  return undefined
}

function validateOptionalFields(
  filePath: string,
  data: Record<string, FrontmatterValue>,
  personaMd: string,
): string | undefined {
  const skills = data.skills
  if (skills !== undefined && !isStringArray(skills)) {
    return `${filePath}: 字段 skills 非字符串数组`
  }
  const model = data.model
  if (model !== undefined && typeof model !== 'string') {
    return `${filePath}: 字段 model 非字符串`
  }
  const provider = data.provider
  if (provider !== undefined && typeof provider !== 'string') {
    return `${filePath}: 字段 provider 非字符串`
  }
  const reasoning = data.reasoning
  if (reasoning !== undefined && !isExpertReasoning(reasoning)) {
    return `${filePath}: 字段 reasoning 非法（须为 ${EXPERT_REASONING_LEVELS.join('|')}）`
  }
  if (personaMd === '') {
    return `${filePath}: 正文人设 Markdown 缺失`
  }
  return undefined
}

function expertRecordOf(
  data: Record<string, FrontmatterValue>,
  personaMd: string,
): ExpertRecord {
  const name = data.name as string
  const title = data.title as string
  const description = data.description as string
  const tools = data.tools as string[]
  const skills = data.skills as string[] | undefined
  const model = data.model as string | undefined
  const provider = data.provider as string | undefined
  const reasoning = data.reasoning as ExpertReasoning | undefined
  return {
    name,
    title,
    description: normalizeEscapedNewlines(description),
    personaMd: normalizeEscapedNewlines(personaMd),
    tools,
    skills: skills ?? [],
    ...(model !== undefined ? { model } : {}),
    ...(provider !== undefined ? { provider } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
  }
}

/** 解析 + 校验一份专家档案全文。失败 reason 恒含 filePath 与具体原因。 */
export function parseExpertFile(
  filePath: string,
  content: string,
): ExpertParseResult {
  const parsed = parseFrontmatterBlock(filePath, content)
  if (!parsed.ok) return parsed
  if (containsBareMustache(content)) {
    return {
      ok: false,
      reason: `${filePath}: 含裸 {{ ——与 persona {{…}} 插值语义冲突，不被允许`,
    }
  }
  const fieldReason =
    validateRequiredFields(filePath, parsed.data) ??
    validateOptionalFields(filePath, parsed.data, parsed.personaMd)
  if (fieldReason !== undefined) return { ok: false, reason: fieldReason }
  return { ok: true, record: expertRecordOf(parsed.data, parsed.personaMd) }
}

/**
 * 注册期 update 校验：内容照常解析校验，外加 name 不可改约束——
 * 与建档键不一致 → 拒绝（错误含旧键/新键/路径）。
 */
export function validateExpertUpdate(
  existingName: string,
  filePath: string,
  content: string,
): ExpertParseResult {
  const r = parseExpertFile(filePath, content)
  if (!r.ok) return r
  if (r.record.name !== existingName) {
    return {
      ok: false,
      reason: `${filePath}: name 建档后不可改——建档键 ${existingName}，更新内容为 ${r.record.name}`,
    }
  }
  return r
}
