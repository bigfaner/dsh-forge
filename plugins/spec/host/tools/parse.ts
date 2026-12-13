// spec tool 入参解析共享面（plugin-spec 1.4——goals 全集取型口；结构校验经 zod schema
// 单点完成（AGENTS §1.10：zod 只用于包内部数据），违规归一抛 ToolArgsError 转失败面）。
import { ToolArgsError } from '@dsh-forge/lib-api/tools/args'
import { z } from 'zod'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

/** Goal 输入形状（域 GoalInput 同形——tools 层入参经 schema 校验收窄后组装） */
interface ParsedGoalInput {
  title: string
  brief?: string
  acs: string[]
}

const goalEntrySchema = z.object({
  title: z.string().min(1),
  brief: z.string().optional(),
  acs: z.array(z.string().min(1)).min(1),
})

/**
 * goals 全集解析（createSpec / replaceSpecGoals 共用）：数组根 + 逐 goal
 * {title 必填, brief 可选, acs 非空字符串数组必填}；形状非法即抛（fail-loud——
 * 服务层校验门只管语义，形状防御在执行点自证）。空串 brief 视为缺省（与
 * 可选字符串原语同口径）。
 */
export function parseGoals(raw: JsonValue, tool: string): ParsedGoalInput[] {
  const parsed = z.array(goalEntrySchema).min(1).safeParse(raw)
  if (!parsed.success) {
    throw new ToolArgsError(
      `${tool}: goals must be a non-empty array of {title, acs[]}`,
    )
  }
  return parsed.data.map((entry) => ({
    title: entry.title,
    ...(entry.brief !== undefined && entry.brief !== ''
      ? { brief: entry.brief }
      : {}),
    acs: entry.acs,
  }))
}
