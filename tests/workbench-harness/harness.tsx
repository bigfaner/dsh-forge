// 测试壳控制条与挂载：宽度预设 / 浅深主题 / 激活态 / 会话位三态 / 四态覆盖层场景——
// 全部状态经 data-dswf-* 锚暴露（所见即所得：显示的选中态 = 实际传入装配的属性）。
// 仅测试目录；直接挂载真实 plugins/forge 页面装配，不经过任何打包产物。
import { useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { ForgeWorkbenchPage } from '../../plugins/forge/ui/workbench/page/index.js'
import type { WorkbenchPhase } from '../../plugins/forge/ui/workbench/layout/overlay.js'
import { fixtureService } from './fixture-service.js'

const WIDTH_PRESETS = [2100, 1440, 788] as const
type WidthPreset = (typeof WIDTH_PRESETS)[number]

const PHASE_OPTIONS = ['loading', 'empty', 'error', 'ready'] as const
type PhaseOption = WorkbenchPhase

const SESSION_MODES = ['visible', 'hidden', 'empty'] as const
type SessionMode = (typeof SESSION_MODES)[number]

const EMPTY_MESSAGE = '主区暂无内容（夹具）'
const ERROR_MESSAGE = '模拟加载失败（夹具）'

function ControlButton(props: {
  readonly ctl: string
  readonly value: string
  readonly label: string
  readonly selected: boolean
  readonly onSelect: () => void
}): ReactElement {
  return (
    <button
      type="button"
      className="dswf-fx-btn"
      data-dswf-ctl={props.ctl}
      data-dswf-ctl-value={props.value}
      data-dswf-ctl-selected={props.selected ? '' : undefined}
      onClick={props.onSelect}
    >
      {props.label}
    </button>
  )
}

function SessionNode(props: { readonly mode: SessionMode }): ReactNode {
  if (props.mode === 'empty') return null
  return (
    <div
      className="dswf-fx-session-node"
      data-dswf-fixture-session-node=""
      hidden={props.mode === 'hidden'}
    >
      原生会话节点（夹具替身）
    </div>
  )
}

function ControlBar(props: {
  readonly width: WidthPreset
  readonly dark: boolean
  readonly active: boolean
  readonly session: SessionMode
  readonly phase: PhaseOption
  readonly retryCount: number
  readonly onWidth: (width: WidthPreset) => void
  readonly onDark: (dark: boolean) => void
  readonly onActive: (active: boolean) => void
  readonly onSession: (mode: SessionMode) => void
  readonly onPhase: (phase: PhaseOption) => void
}): ReactElement {
  return (
    <div
      className="dswf-fx-bar"
      data-dswf-fixture-bar=""
      data-dsh-no-drag=""
      data-dswf-fixture-theme={props.dark ? 'dark' : 'light'}
      data-dswf-fixture-active={props.active ? 'on' : 'off'}
      data-dswf-fixture-width={String(props.width)}
      data-dswf-fixture-session={props.session}
      data-dswf-fixture-phase={props.phase}
      data-dswf-fixture-retry-count={String(props.retryCount)}
    >
      {WIDTH_PRESETS.map((preset) => (
        <ControlButton
          key={preset}
          ctl="width"
          value={String(preset)}
          label={`${preset}px`}
          selected={props.width === preset}
          onSelect={() => props.onWidth(preset)}
        />
      ))}
      <ControlButton
        ctl="theme"
        value="light"
        label="浅色主题"
        selected={!props.dark}
        onSelect={() => props.onDark(false)}
      />
      <ControlButton
        ctl="theme"
        value="dark"
        label="深色主题"
        selected={props.dark}
        onSelect={() => props.onDark(true)}
      />
      <ControlButton
        ctl="active"
        value="on"
        label="激活"
        selected={props.active}
        onSelect={() => props.onActive(true)}
      />
      <ControlButton
        ctl="active"
        value="off"
        label="非激活"
        selected={!props.active}
        onSelect={() => props.onActive(false)}
      />
      {SESSION_MODES.map((mode) => (
        <ControlButton
          key={mode}
          ctl="session"
          value={mode}
          label={mode}
          selected={props.session === mode}
          onSelect={() => props.onSession(mode)}
        />
      ))}
      {PHASE_OPTIONS.map((phase) => (
        <ControlButton
          key={phase}
          ctl="phase"
          value={phase}
          label={phase}
          selected={props.phase === phase}
          onSelect={() => props.onPhase(phase)}
        />
      ))}
    </div>
  )
}

export function WorkbenchHarness(): ReactElement {
  const [width, setWidth] = useState<WidthPreset>(1440)
  const [dark, setDark] = useState(false)
  const [active, setActive] = useState(true)
  const [session, setSession] = useState<SessionMode>('empty')
  const [phase, setPhase] = useState<PhaseOption>('ready')
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (dark) document.body.setAttribute('data-ds-dark-theme', '')
    else document.body.removeAttribute('data-ds-dark-theme')
  }, [dark])

  const stateMessage =
    phase === 'empty'
      ? EMPTY_MESSAGE
      : phase === 'error'
        ? ERROR_MESSAGE
        : undefined

  return (
    <div className="dswf-fx-app">
      <ControlBar
        width={width}
        dark={dark}
        active={active}
        session={session}
        phase={phase}
        retryCount={retryCount}
        onWidth={setWidth}
        onDark={setDark}
        onActive={setActive}
        onSession={setSession}
        onPhase={setPhase}
      />
      <div
        className="dswf-fx-viewport"
        data-dswf-fixture-viewport=""
        style={{ width }}
      >
        <ForgeWorkbenchPage
          service={fixtureService}
          entry={{ id: 'forge-workbench-harness' }}
          active={active}
          conversation={
            session === 'empty' ? null : <SessionNode mode={session} />
          }
          phase={phase}
          stateMessage={stateMessage}
          onRetry={() => setRetryCount((count) => count + 1)}
        />
      </div>
    </div>
  )
}
