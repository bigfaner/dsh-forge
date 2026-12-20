import { useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState } from '@dsh-forge/lib-ui'
import type {
  SessionHeroPort,
  SessionHeroSnapshot,
} from '../ports/session-hero.js'

const ABSENT_SNAPSHOT: SessionHeroSnapshot = { sessionId: null, bound: false }

export interface SessionSlotProps {
  readonly conversation: ReactNode
  readonly sessionHero?: SessionHeroPort | undefined
  readonly entryId: string
  readonly projectId: string | null
}

export function SessionSlotSegment(props: SessionSlotProps): ReactElement {
  const hero = props.sessionHero
  const [snapshot, setSnapshot] = useState<SessionHeroSnapshot>(
    () => hero?.snapshotOf(props.entryId) ?? ABSENT_SNAPSHOT,
  )
  useEffect(() => {
    if (hero === undefined) return
    setSnapshot(hero.snapshotOf(props.entryId))
    return hero.subscribe(() => setSnapshot(hero.snapshotOf(props.entryId)))
  }, [hero, props.entryId])
  if (props.conversation === null) {
    return (
      <div data-dswf-session-guide="">
        <EmptyState
          title="暂无会话"
          description="依赖会话的功能将在创建会话后可用"
        />
      </div>
    )
  }
  return (
    <>
      {props.conversation}
      {hero !== undefined && !snapshot.bound ? (
        <SessionHeroSegment hero={hero} projectId={props.projectId} />
      ) : null}
    </>
  )
}

function SessionHeroSegment(props: {
  readonly hero: SessionHeroPort
  readonly projectId: string | null
}): ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const start = (run: () => Promise<void>): void => {
    setBusy(true)
    setError(undefined)
    void (async () => {
      try {
        await run()
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error))
      } finally {
        setBusy(false)
      }
    })()
  }
  return (
    <section className="dswf-wb-session-hero" data-dswf-session-hero="">
      <h2>需要 AI 协助时，开始对话</h2>
      <p className="dswf-wb-session-hero-muted">
        你可以先使用业务面板。需要 AI
        协助时，选择工作区开始对话，会话会关联到这个工作台。
      </p>
      {props.projectId === null ? null : (
        <>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              start(() => props.hero.startForProject(props.projectId ?? ''))
            }
            data-dswf-session-hero-start=""
          >
            开始对话
          </Button>
          <span className="dswf-wb-session-hero-muted">
            会话将归属当前锚定的项目
          </span>
        </>
      )}
      <Button
        variant={props.projectId === null ? 'primary' : 'outline'}
        disabled={busy}
        onClick={() => start(() => props.hero.startWithPicker())}
        data-dswf-session-hero-picker=""
      >
        新建工作区并开始对话
      </Button>
      {error === undefined ? null : (
        <span role="alert" data-dswf-session-hero-error="">
          {error}
        </span>
      )}
    </section>
  )
}
