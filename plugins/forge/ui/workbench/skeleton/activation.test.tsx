import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ForgeWorkbenchEntry } from './entry.js'
import type { ForgeWorkbenchProps } from './slots.js'

const skeletonFiles = ['register.ts', 'entry.tsx', 'slots.ts'] as const
const pageFiles = [
  'index.tsx',
  'header.tsx',
  'main.tsx',
  'page-views.tsx',
  'session.tsx',
  'overlay.tsx',
] as const

function sourceOf(relative: string): string {
  return readFileSync(
    join(process.cwd(), 'plugins/forge/ui/workbench/skeleton', relative),
    'utf8',
  )
}

describe('非激活暂停（AC 15–16——结构单测）', () => {
  it('骨架层与页面装配零定时器（setInterval / setTimeout / requestAnimationFrame）', () => {
    for (const file of [
      ...skeletonFiles,
      ...pageFiles.map((f) => `../page/${f}`),
    ]) {
      const source = sourceOf(file)
      expect(source, file).not.toMatch(
        /\bsetInterval\b|\bsetTimeout\b|\brequestAnimationFrame\b|\bqueueMicrotask\b/,
      )
    }
  })

  it('骨架层与页面装配零数据拉取（fetch / XMLHttpRequest / 数据通道 import）', () => {
    for (const file of [
      ...skeletonFiles,
      ...pageFiles.map((f) => `../page/${f}`),
    ]) {
      const source = sourceOf(file)
      expect(source, file).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket/)
      expect(source, file).not.toMatch(/from\s+['"][^'"]*rpc/)
      expect(source, file).not.toMatch(/createForgeRpc/)
    }
  })

  it('workbench 骨架面零会话创建接口引用（newSession 三径只透传服务实例、不调用）', () => {
    for (const file of skeletonFiles) {
      expect(sourceOf(file), file).not.toMatch(
        /\bnewSession\s*\(|\bnewWorkspaceSession\s*\(|\bensureSession\s*\(/,
      )
    }
  })

  it('零窗口宽度读取（宿主决定可见性——workbench 全域禁引的结构自证）', () => {
    for (const file of [
      ...skeletonFiles,
      ...pageFiles.map((f) => `../page/${f}`),
    ]) {
      expect(sourceOf(file), file).not.toMatch(/innerWidth|matchMedia|resize/)
    }
  })
})

describe('非激活渲染（整页常驻挂载——宿主靠隐藏切换，骨架层不卸载）', () => {
  const service = {
    register: (): (() => void) => (): void => undefined,
  } satisfies ForgeWorkbenchProps['service']

  it('非激活时整页照常挂载（五插槽锚在、零卸载分支）', () => {
    const html = renderToStaticMarkup(
      <ForgeWorkbenchEntry
        service={service}
        entry={{ id: 'forge-workbench' }}
        active={false}
        conversation={null}
      />,
    )
    expect(html).toContain('data-dswf-workbench-frame')
    expect(html).toContain('data-dswf-workbench-main')
    expect(html).toContain('data-dswf-workbench-overlays')
    expect(html).not.toContain('data-dswf-native-conversation')
  })
})
