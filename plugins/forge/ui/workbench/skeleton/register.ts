// 调用方须在 ctx.inject(['desktopWorkbenches']) 子 fiber 内调用（注入边已声明，具名服务直读；静态 inject 缺席即整个插件挂起）。
import type { ComponentType } from 'react'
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

declare module '@deepseek-ai/cordis' {
  interface Context {
    desktopWorkbenches?: ForgeWorkbenchServiceFace | undefined
  }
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
  component: ComponentType<ForgeWorkbenchProps>,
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
  const registration = {
    title: FORGE_WORKBENCH_TITLE,
    customFrame: true,
    headerLayout: 'compact',
  } satisfies ForgeWorkbenchRegistration
  try {
    disposerOfPreviousApply?.()
    disposerOfPreviousApply = undefined
    const disposer = service.register(registration, component)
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
