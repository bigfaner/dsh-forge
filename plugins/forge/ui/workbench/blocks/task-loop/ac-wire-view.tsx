// AC 连线视图业务组件（目标与任务卡中段·任务弹窗共用）：连线对应关系经 planAcWires 逐次推导（lib 规则单源），
// 执行会话经注入的 SessionSummaryPort 取标题与结束态——显示 = 实际生效状态，零猜测。
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { SessionSummaryPort } from '../../ports/session-summary.js'
import { AcWireGoalCard, AcWireTaskRow } from './ac-wire-cards.js'
import { measureWires, type WireSegment } from './ac-wire-geometry.js'
import { planAcWires } from './ac-wire-model.js'
import { ensureAcWireStyles } from './ac-wire-styles.js'
import type { AcWireGoalView, AcWireTaskView } from './ac-wire-view-types.js'

export type { AcWireGoalView, AcWireTaskView } from './ac-wire-view-types.js'

export interface AcWireViewProps {
  readonly goals: readonly AcWireGoalView[]
  readonly tasks: readonly AcWireTaskView[]
  /** 执行会话概要句柄（缺席 = 会话行显示「会话不可用」——降级显式可读） */
  readonly sessionSummary?: SessionSummaryPort
}

export function AcWireView(props: AcWireViewProps): ReactElement {
  const { goals, tasks, sessionSummary } = props
  ensureAcWireStyles()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [wires, setWires] = useState<readonly WireSegment[]>([])
  const plan = useMemo(() => planAcWires(goals, tasks), [goals, tasks])
  const goalKeyOfAc = useMemo(() => {
    const map = new Map<string, string>()
    for (const goal of plan.goals) {
      for (const ac of goal.acs) map.set(ac.acKey, goal.goalKey)
    }
    return map
  }, [plan])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (container === null) return
    const measure = (): void => {
      setWires(measureWires(container, collapsed, goalKeyOfAc, plan.edges))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [plan, collapsed])

  const toggleGoal = (goalKey: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(goalKey)) next.delete(goalKey)
      else next.add(goalKey)
      return next
    })
  }

  return (
    <div className="dswf-acw" data-dswf-ac-wire="" ref={containerRef}>
      <svg className="dswf-acw-wires" aria-hidden="true">
        {wires.map((segment, i) => (
          <path
            key={i}
            d={segment.d}
            fill="none"
            stroke="var(--dsw-alias-label-tertiary)"
            strokeWidth="1"
          />
        ))}
      </svg>
      <div className="dswf-acw-goals" data-dswf-acw-goals="">
        {plan.goals.map((goal) => (
          <AcWireGoalCard
            key={goal.goalKey}
            goal={goal}
            collapsed={collapsed.has(goal.goalKey)}
            onToggle={toggleGoal}
          />
        ))}
      </div>
      <div className="dswf-acw-tasks" data-dswf-acw-tasks="">
        {tasks.length === 0 ? (
          <div className="dswf-acw-empty" data-dswf-acw-empty="">
            该 Spec 暂无任务
          </div>
        ) : (
          plan.tasks.map((taskPlan) => {
            const view = tasks.find((t) => t.taskKey === taskPlan.taskKey)
            if (view === undefined) return null
            return (
              <AcWireTaskRow
                key={view.taskKey}
                view={view}
                plan={taskPlan}
                sessionSummary={sessionSummary}
              />
            )
          })
        )}
      </div>
    </div>
  )
}
