// ScheduleChip —— conversation.input.left 列表槽状态钮（forge-schedule-chain-edit-and-chip
// §五 / design/ui.md §一）。与官方「计划」钮（@deepseek-ai/dsh-client-ui-plan PlanChip）
// 及 SpecChip（plugins/spec/ui/spec-chip.tsx）同型：读会话 forgeSchedule 投影的 wire
// 客户端视图（useProjection 为渲染器标准 kit prop）。结构 = 单一胶囊面，内含标签
// `Schedule`——纯展示，不绑定任何点击处理（AC 四.13）。
//
// 显示条件 = 纯函数谓词 scheduleChipVisible（open ∧ slugs 非空 ∧ 有未收口节点），
// 视图缺席即不渲染（AC 四.1–4）。悬停提示 = 官方 Tooltip 包裹整钮（label 走纯函数
// scheduleTooltipText，进行中/待执行/已完成三组、空组整段不出现；portal 逃逸
// composer 行）。零点击态、零加载态、零失败态——投影客户端视图本地现读，读不到
// = 不渲染（design/ui.md §八）。
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import './schedule-chip.css'

/** forgeSchedule 投影 wire 客户端视图（host/schedule/projection.ts 视图 = 状态原样）。 */
export interface ForgeScheduleView {
  readonly chainId: string | null
  readonly slugs: readonly string[]
  readonly done: readonly string[]
  readonly open: boolean
}

export interface ScheduleChipProps {
  /** 渲染器标准 kit prop——读会话 forgeSchedule 投影客户端视图（缺席 = 无编排）。 */
  readonly useProjection?: (key: string) => ForgeScheduleView | undefined
}

/** 编排链三组分组的全量结构（空组的省略发生在渲染层——design/ui.md §四）。 */
export interface ScheduleChainGroups {
  /** 当前链头，最多一个；全部收口时为 null。 */
  readonly active: string | null
  readonly pending: readonly string[]
  readonly completed: readonly string[]
}

/**
 * 显示条件纯函数谓词（判定放纯函数、组件只消费布尔结果）：
 * open ∧ slugs 非空 ∧ 有未收口节点（含 `stopped` 写失败残态的一律视同已结束口径）。
 */
export function scheduleChipVisible(view: {
  open: boolean
  slugs: readonly string[]
  done: readonly string[]
}): boolean {
  return (
    view.open &&
    view.slugs.length > 0 &&
    view.slugs.some((slug) => !view.done.includes(slug))
  )
}

/**
 * 分组纯函数：入参编排顺序 `slugs` 与已完成清单 `done`，自己分组、不读投影不读组件态。
 * 链头 = slugs 中第一个不在 done 里的节点；已完成输出顺序以 slugs 为准（done 本身无序）。
 */
export function groupScheduleChain(
  slugs: readonly string[],
  done: readonly string[],
): ScheduleChainGroups {
  const activeIndex = slugs.findIndex((slug) => !done.includes(slug))
  const active = activeIndex === -1 ? null : slugs[activeIndex]!
  const pending =
    activeIndex === -1
      ? []
      : slugs.slice(activeIndex + 1).filter((slug) => !done.includes(slug))
  const completed = slugs.filter((slug) => done.includes(slug))
  return { active, pending, completed }
}

/** 悬停提示文案（纯函数——首行 Schedule + 三组排列，空组整段不出现，`\n` 分行）。 */
export function scheduleTooltipText(view: {
  slugs: readonly string[]
  done: readonly string[]
}): string {
  const { active, pending, completed } = groupScheduleChain(
    view.slugs,
    view.done,
  )
  const lines: string[] = ['Schedule']
  if (active !== null) {
    lines.push('进行中', active)
  }
  if (pending.length > 0) {
    lines.push('待执行', ...pending)
  }
  if (completed.length > 0) {
    lines.push('已完成', ...completed)
  }
  return lines.join('\n')
}

export function ScheduleChip({ useProjection }: ScheduleChipProps) {
  const view = useProjection?.(FORGE_SCHEDULE_PROJECTION_KEY)
  if (view === undefined || !scheduleChipVisible(view)) return null
  return (
    <Tooltip label={scheduleTooltipText(view)} side="top" portal>
      <span className="dswf-schip" data-dswf-schip>
        <span className="dswf-schip-label" data-dswf-schip-label>
          Schedule
        </span>
      </span>
    </Tooltip>
  )
}

/** forgeSchedule 投影键（host/schedule/projection.ts FORGE_SCHEDULE_PROJECTION_KEY 同源字面量——客户端半不依赖 host 模块）。 */
const FORGE_SCHEDULE_PROJECTION_KEY = 'forgeSchedule'
