import type { FunctionComponent } from 'react'

export type ForgeViewsMap = Readonly<Partial<Record<string, FunctionComponent>>>
export type ForgeHostPluginsMap = Readonly<Partial<Record<string, boolean>>>

declare global {
  var __DSH_FORGE_VIEWS__: ForgeViewsMap | undefined
  var __DSH_FORGE_HOST_PLUGINS__: ForgeHostPluginsMap | undefined
}
