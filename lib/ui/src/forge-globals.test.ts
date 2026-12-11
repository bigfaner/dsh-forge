import { expect, it } from 'vitest'
import type { FunctionComponent } from 'react'
import type { ForgeHostPluginsMap, ForgeViewsMap } from './forge-globals.js'

declare const views: ForgeViewsMap
declare const plugins: ForgeHostPluginsMap

function readonlyAssertions(): void {
  const _viewsProbe =
    /* @ts-expect-error 类型反向断言：只读视图映射的属性赋值必须编译报错（Readonly 生效） */ null
  views.ForgeShellHost = () => null
  const _pluginsProbe = /* @ts-expect-error 类型反向断言：只读插件开关映射的属性赋值必须编译报错（Readonly 生效） */ false
  plugins.knowledge = false
}
void readonlyAssertions

it('ambient 全局在位且类型正确', () => {
  const v: ForgeViewsMap | undefined = globalThis.__DSH_FORGE_VIEWS__
  const k: boolean | undefined =
    globalThis.__DSH_FORGE_HOST_PLUGINS__?.knowledge
  expect(v).toBeUndefined()
  expect(k).toBeUndefined()
})

it('映射值须为 React 函数组件类型', () => {
  const Comp: FunctionComponent = () => null
  const m: ForgeViewsMap = { Comp }
  expect(m.Comp).toBe(Comp)
})
