import type { ComponentType } from 'react'
import type { ReactElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { emitDiagOrFallback } from '@dsh-forge/lib-diag'
import { DIAG_EVENT, type DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type {} from '@dsh-forge/lib-api/plugin-events'
import {
  FORGE_WORKBENCH_TITLE,
  type ForgeWorkbenchProps,
  type ForgeWorkbenchRegistration,
  type ForgeWorkbenchServiceFace,
} from './slots.js'
import type {
  SessionSummaryPort,
  WorkbenchHandles,
} from '../ports/workbench-faces.js'
import { officialOpenDocument } from '../ports/open-document.js'
import { officialSessionSummary } from '../ports/session-summary.js'
import { createWorkbenchReadFaces } from '../ports/remote-faces.js'
import {
  anchorSourceOf,
  workbenchAnchorServices,
  type WorkbenchSessionsFace,
} from '../ports/project-anchor.js'
import { officialProjectFollow } from '../ports/project-follow.js'
import { createElement } from 'react'

declare module '@deepseek-ai/cordis' {
  interface Context {
    desktopWorkbenches?: ForgeWorkbenchServiceFace | undefined
  }
}

// 页面装配注入面（diagnostics + 读面句柄束——骨架层装配期注入，业务组件零装配语义）
export type ForgeWorkbenchInjectedProps = ForgeWorkbenchProps & {
  readonly handles?: WorkbenchHandles
}

function diagEmitOf(
  ctx: Context,
): (payload: Omit<DiagEventPayload, 'process'>) => void {
  const emit =
    typeof ctx.emit === 'function'
      ? (payload: Omit<DiagEventPayload, 'process'>): void => {
          ctx.emit(DIAG_EVENT, { ...payload, process: 'renderer' })
        }
      : undefined
  return (payload) => {
    emitDiagOrFallback(emit, payload)
  }
}

let disposerOfPreviousApply: (() => void) | undefined

export function registerForgeWorkbench(
  ctx: Context,
  component: ComponentType<ForgeWorkbenchInjectedProps>,
): void {
  const emit = diagEmitOf(ctx)
  const service = ctx.desktopWorkbenches
  if (service === undefined || typeof service.register !== 'function') {
    emit({
      event: 'forge-workbench.service-absent',
      level: 'warn',
      message: 'desktopWorkbenches 服务缺席——工作台面板不注册（诚实降级）',
    })
    return
  }
  const handles: WorkbenchHandles = {
    diag: emit,
    ...createWorkbenchReadFaces(),
    sessionSummary: lazySessionSummaryOf(),
    openDocument: officialOpenDocument(ctx.get('sidebarRight')),
    projectFollow: officialProjectFollow(ctx, workbenchAnchorServices()),
  }
  const InjectedEntry = (props: ForgeWorkbenchProps): ReactElement =>
    createElement(component, { ...props, handles })
  const registration = {
    title: FORGE_WORKBENCH_TITLE,
    customFrame: true,
    headerLayout: 'compact',
  } satisfies ForgeWorkbenchRegistration
  try {
    disposerOfPreviousApply?.()
    disposerOfPreviousApply = undefined
    const disposer = service.register(registration, InjectedEntry)
    disposerOfPreviousApply = disposer
    ctx.effect(() => {
      disposerOfPreviousApply = undefined
      return disposer
    }, 'forge: workbench panel')
    emit({
      event: 'forge-workbench.registered',
      level: 'info',
      message: `工作台面板已注册：${FORGE_WORKBENCH_TITLE}（customFrame 整页、compact 顶栏）`,
    })
  } catch (error) {
    emit({
      event: 'forge-workbench.register-failed',
      level: 'error',
      message: `工作台面板注册失败：${
        error instanceof Error ? error.message : String(error)
      }`,
    })
  }
}

function lazySessionSummaryOf(): SessionSummaryPort {
  return {
    summaryOf: (sessionId) =>
      officialSessionSummary(
        anchorSourceOf('sessions') as WorkbenchSessionsFace | undefined,
      )?.summaryOf(sessionId),
  }
}
