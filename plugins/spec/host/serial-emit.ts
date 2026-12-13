import type { Events } from '@deepseek-ai/cordis'
import type { PluginEventEmit } from '@dsh-forge/lib-api/plugin-events'
import type { SpecHostContext } from './faces.js'

export function serialEmitOf(
  ctx: Pick<SpecHostContext, 'serial'>,
): PluginEventEmit | undefined {
  const serial = ctx.serial
  if (typeof serial !== 'function') return undefined
  return (event, payload) =>
    serial(
      event as keyof Events,
      payload as Parameters<Events[keyof Events]>[0],
    )
}
