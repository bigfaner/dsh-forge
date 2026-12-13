// SpecChip —— conversation.input.left 列表槽状态钮（forge-spec-command-ui）。
// 与官方「计划」钮（@deepseek-ai/dsh-client-ui-plan PlanChip）同型：读会话
// forgeSpec 投影的 wire 客户端视图（useProjection 为渲染器标准 kit prop），仅
// 随协作状态 active 渲染、不读交接标记；结构 = 单一胶囊面，内含标签 `Spec`（纯展示，
// 点击不触发任何动作）+ 右侧删除
// 图标按钮（复用官方基础件 IconCloseOutlineRegular，aria-label「退出 Spec 协作」）。
// 删除钮交互照官方引用预览移除钮先例：指针按下与按键事件阻止冒泡（不外溢
// composer 行），点击才触发。
//
// 悬停提示 = 官方 Tooltip 包裹整钮（label 悬停文案走纯函数 specChipTooltipText；
// portal 逃逸 composer 行）。失败反馈：远端执行 reject 或 Result 信封 ok=false
// 时，Tooltip label 临时切换为失败说明（specChipExitFailureText，官方件直接
// 给出的形态——零自绘样式、零新机械），节流窗后复位为常规悬停文案；失败态
// 以 data-dswf-spchip-failed 落在钮上（测试锚 + 状态可见）。
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import {
  IconCloseOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import './spec-chip.css'

/** forgeSpec 投影 wire 客户端视图（host/collab/projection.ts 形状 { active, slug }）。 */
export interface ForgeSpecView {
  readonly active: boolean
  readonly slug: string | null
  /** 锚的当前阶段中文名（spec 表现查）；无锚或查不到为 null。 */
  readonly stage?: string | null
}

/** 退出指令回执数据面（ok 判读位——成功载荷与失败明细本组件零消费）。 */
export interface SpecChipExitOutcome {
  readonly ok: boolean
}

interface SpecChipProps {
  /** 渲染器标准 kit prop——读会话 forgeSpec 投影客户端视图（缺席 = 协作未激活）。 */
  readonly useProjection?: (key: string) => ForgeSpecView | undefined
  /** 删除图标点击——注册面注入：经 ctx.get('remote.commands') 执行 /forge-spec exit。 */
  readonly onExit?: () => Promise<SpecChipExitOutcome | undefined>
}

/** 常规悬停文案（纯函数——有锚携 slug 与阶段中文名；无锚如实称「未锚定」，不对 spec 阶段作任何宣称）。 */
export function specChipTooltipText(
  view: Pick<ForgeSpecView, 'slug' | 'stage'>,
): string {
  return view.slug === null
    ? 'Spec · 未锚定'
    : view.stage
      ? `Spec · ${view.slug} · ${view.stage}`
      : `Spec · ${view.slug}`
}

/** 退出失败反馈文案（纯函数——Tooltip label 临时切换形态，官方件直接给出）。 */
export function specChipExitFailureText(): string {
  return '退出失败——请重试'
}

/** 失败反馈节流窗（毫秒）——窗后 Tooltip label 复位常规文案。 */
export const SPEC_CHIP_FAILURE_FEEDBACK_MS = 4000

/** 远端执行结果失败判读：reject 或回执 ok=false 均算失败（reject 走 rejection 分支不进入本判读）。 */
function exitFailed(outcome: SpecChipExitOutcome | undefined): boolean {
  return outcome !== undefined && outcome.ok === false
}

export function SpecChip({ useProjection, onExit }: SpecChipProps) {
  const view = useProjection?.(FORGE_SPEC_PROJECTION_KEY)
  const [failed, setFailed] = useState(false)
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (resetTimer.current !== null) clearTimeout(resetTimer.current)
    },
    [],
  )
  if (view === undefined || !view.active) return null
  const stop = (event: PointerEvent | MouseEvent | KeyboardEvent) => {
    event.stopPropagation()
  }
  const exit = () => {
    void Promise.resolve(onExit?.()).then(
      (outcome) => {
        if (!exitFailed(outcome)) return
        setFailed(true)
        if (resetTimer.current !== null) clearTimeout(resetTimer.current)
        resetTimer.current = setTimeout(
          () => setFailed(false),
          SPEC_CHIP_FAILURE_FEEDBACK_MS,
        )
      },
      () => {
        setFailed(true)
        if (resetTimer.current !== null) clearTimeout(resetTimer.current)
        resetTimer.current = setTimeout(
          () => setFailed(false),
          SPEC_CHIP_FAILURE_FEEDBACK_MS,
        )
      },
    )
  }
  return (
    <Tooltip
      label={failed ? specChipExitFailureText() : specChipTooltipText(view)}
      side="top"
      portal
    >
      <span
        className="dswf-spchip"
        data-dswf-spchip
        data-dswf-spchip-failed={failed || undefined}
      >
        <span className="dswf-spchip-label">Spec</span>
        <button
          type="button"
          className="dswf-spchip-exit"
          data-dswf-spchip-exit
          aria-label="退出 Spec 状态"
          onPointerDown={stop}
          onKeyDown={stop}
          onClick={exit}
        >
          <IconCloseOutlineRegular size={14} />
        </button>
      </span>
    </Tooltip>
  )
}

/** forgeSpec 投影键（host/collab/projection.ts FORGE_SPEC_PROJECTION_KEY 同源字面量——客户端半不依赖 host 模块）。 */
const FORGE_SPEC_PROJECTION_KEY = 'forgeSpec'
