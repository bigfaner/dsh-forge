import type { Context, Effect } from '@deepseek-ai/cordis'
import type { ClientFiberCtxFace } from '../../../ui/official-seams.js'

type ServiceValue = Context[keyof Context]

export function clientCtxFake(
  services: Readonly<Record<string, ServiceValue>> = {},
  inject?: (
    deps: readonly string[],
    mixin: (
      fiberCtx: ClientFiberCtxFace | undefined,
    ) => (() => void) | undefined,
  ) => (() => void) | undefined,
): Context {
  const handler: ProxyHandler<Context> = {
    get(_target, key) {
      if (key === 'get')
        return (name: string): ServiceValue | undefined => services[name]
      if (key === 'inject') return inject
      if (key === 'effect')
        return (factory: () => Effect): void => {
          factory()
        }
      return services[String(key)]
    },
  }
  return new Proxy({} as Context, handler)
}
