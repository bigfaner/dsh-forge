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
  OpenDocumentPort,
  ProjectFollowFace,
  SessionSummaryPort,
  WorkbenchHandles,
} from '../ports/workbench-faces.js'
import { activeSessionIdOf } from '@dsh-forge/lib-ui/active-session'
import { officialOpenDocument } from '../ports/open-document.js'
import { officialSessionSummary } from '../ports/session-summary.js'
import { createWorkbenchReadFaces } from '../ports/remote-faces.js'
import {
  anchorSourceOf,
  workbenchAnchorServices,
  type WorkbenchSessionsFace,
} from '../ports/project-anchor.js'
import { officialProjectFollow } from '../ports/project-follow.js'
import { officialSessionHero } from '../ports/session-hero.js'
import type { OfficialWorkbenchSessionFace } from '../ports/session-hero.js'
import {
  isDuplicateProviderError,
  scheduleTakeoverRetries,
} from '../ports/registration-retry.js'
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

export function diagEmitOf(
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
let cancelPendingTakeover: (() => void) | undefined

function registerAndAdopt(
  ctx: Context,
  service: ForgeWorkbenchServiceFace,
  registration: ForgeWorkbenchRegistration,
  entry: ComponentType<ForgeWorkbenchProps>,
): void {
  const disposer = service.register(registration, entry)
  disposerOfPreviousApply = disposer
  try {
    ctx.effect(() => {
      disposerOfPreviousApply = undefined
      return disposer
    }, 'forge: workbench panel')
  } catch (error) {
    disposer()
    disposerOfPreviousApply = undefined
    throw error
  }
}

function scheduleTakeoverRetriesFor(
  ctx: Context,
  service: ForgeWorkbenchServiceFace,
  registration: ForgeWorkbenchRegistration,
  entry: ComponentType<ForgeWorkbenchProps>,
  emit: (payload: Omit<DiagEventPayload, 'process'>) => void,
): void {
  cancelPendingTakeover = scheduleTakeoverRetries({
    tryRegister: (): void => {
      registerAndAdopt(ctx, service, registration, entry)
    },
    hasLiveRegistration: (): boolean => disposerOfPreviousApply !== undefined,
    isRetryable: (error): boolean => isDuplicateProviderError(error),
    onRegistered: (): void => {
      cancelPendingTakeover = undefined
      emit({
        event: 'forge-workbench.registered',
        level: 'info',
        message: `工作台面板经重试接管注册成功（旧 generation 登记撤销后补位）：${FORGE_WORKBENCH_TITLE}`,
      })
    },
    onExhausted: (): void => {
      cancelPendingTakeover = undefined
      emit({
        event: 'forge-workbench.register-retry-exhausted',
        level: 'warn',
        message:
          '工作台面板接管重试窗口耗尽（旧登记未撤销）——待下次 apply 或宿主重载',
      })
    },
  })
}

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
    openDocument: lazyOpenDocumentOf(ctx, emit),
    onScreenSessionId: () =>
      activeSessionIdOf(
        (anchorSourceOf('sessions') as WorkbenchSessionsFace | undefined)?.list,
      ) ?? '',
    projectFollow: lazyProjectFollowOf(ctx, emit),
    sessionHero: officialSessionHero(
      ctx.desktopWorkbenches as OfficialWorkbenchSessionFace,
    ),
  }
  const InjectedEntry = (props: ForgeWorkbenchProps): ReactElement =>
    createElement(component, { ...props, handles })
  const registration = {
    title: FORGE_WORKBENCH_TITLE,
    customFrame: true,
    headerLayout: 'compact',
  } satisfies ForgeWorkbenchRegistration
  try {
    cancelPendingTakeover?.()
    cancelPendingTakeover = undefined
    disposerOfPreviousApply?.()
    disposerOfPreviousApply = undefined
    registerAndAdopt(ctx, service, registration, InjectedEntry)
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
    if (error instanceof Error && isDuplicateProviderError(error)) {
      scheduleTakeoverRetriesFor(
        ctx,
        service,
        registration,
        InjectedEntry,
        emit,
      )
    }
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

function lazyOpenDocumentOf(
  ctx: Context,
  emit: (payload: Omit<DiagEventPayload, 'process'>) => void,
): OpenDocumentPort {
  return {
    openDocument: (request) => {
      const port = officialOpenDocument(ctx.get('sidebarRight'))
      if (port === undefined) {
        emit({
          event: 'forge-workbench.open-document-absent',
          level: 'warn',
          message: 'sidebarRight 服务缺席——文档打开不可用（诚实降级）',
        })
        return
      }
      port.openDocument(request)
    },
  }
}

function lazyProjectFollowOf(
  ctx: Context,
  emit: (payload: Omit<DiagEventPayload, 'process'>) => void,
): ProjectFollowFace {
  const face = officialProjectFollow(
    ctx,
    () => {
      const services = workbenchAnchorServices()
      return services.sessions === undefined &&
        services.workspaces === undefined
        ? undefined
        : services
    },
    emit,
  )
  if (face !== undefined) return face
  return {
    current: () => ({ projectId: null }),
    subscribe: () => () => undefined,
  }
}
