// ui/shared/client-seams —— client 半官方机械缝窄面（ui/index 与 settings 共用；bundle 自含，零跨包值 import）。
import type { ComponentType } from 'react'
import type { SummonPlatform } from '../panel/summon-session.js'
import type { RemoteEnvelope } from '@dsh-forge/lib-util/remote-envelope'
import type { CatalogPayload } from '../panel/model-catalog.js'

/** reflect.get 消费切片映射：'uiWorkspace'→openWorkspace、'remote.agentPresets'→select、
 *  'remote.session'→modelCatalog、'pluginNavigation'→openBundle（命中体直挂顶层）、'remote'→agentPresets/session/pluginManager、'remote.pluginManager'→listBundles；
 *  成员全可选，调用侧取用成员 + 运行期守卫收窄。 */
export interface ReflectService {
  openWorkspace?: SummonPlatform['openWorkspace']
  select?: SummonPlatform['selectPreset']
  agentPresets?: { select?: SummonPlatform['selectPreset'] }
  session?: {
    modelCatalog?: () => Promise<RemoteEnvelope<CatalogPayload>>
  }
  modelCatalog?: () => Promise<RemoteEnvelope<CatalogPayload>>
  openBundle?: (pkg: string) => void
  pluginManager?: {
    listBundles?: () => Promise<RemoteEnvelope<readonly ReflectBundleEntry[]>>
  }
  listBundles?: () => Promise<RemoteEnvelope<readonly ReflectBundleEntry[]>>
}

export interface ReflectBundleEntry {
  readonly name?: string
  readonly rows?: readonly {
    readonly rowId?: string
    readonly moduleName?: string
  }[]
}

export interface ReflectFace {
  get(name: string): ReflectService | undefined
}

export interface SlotEntryOptions<P> {
  name: string
  key?: string
  id?: string
  order?: number
  label?: string
  priority?: number
  inject?: () => P
}

export interface SlotsFace {
  inject?(key: string, callback: () => (() => void) | undefined): () => void
  register?<P>(
    options: SlotEntryOptions<P>,
    component: ComponentType<P>,
  ): () => void
}

export interface ConfigFormValue {
  readonly experts?: Readonly<Record<string, ExpertsConfigEntry>>
  readonly defaultAgentOptions?: Readonly<{
    provider?: string
    model?: string
    reasoning?: string
  }>
}

export interface ExpertsConfigEntry {
  disabled?: boolean
  skills?: readonly string[]
  agentOptions?: Readonly<{
    provider?: string
    model?: string
    reasoning?: string
  }>
  tools?: readonly string[]
}

export interface ConfigFormMirror {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable'
    value: ConfigFormValue | undefined
    revision: number | undefined
    writable: boolean
  }
  subscribe(listener: () => void): () => void
  set(
    field: string,
    value:
      | Readonly<Record<string, ExpertsConfigEntry>>
      | Readonly<Record<string, string>>,
  ): Promise<boolean>
  unset(field: string): Promise<boolean>
}

export interface ConfigFormsFace {
  get(entryId: string): ConfigFormMirror | undefined
  whileServed?(
    namespaces: readonly string[],
    register: (served: ReadonlySet<string>) => () => void,
  ): () => void
}

export interface ClientPluginCtx {
  readonly slots?: SlotsFace
  readonly configForms?: ConfigFormsFace
  readonly reflect?: ReflectFace
}
