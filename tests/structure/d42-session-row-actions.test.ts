// M3.1 D42/D45 结构 pin —— 会话行 hover 动作组机械面退役收口
// （sidebar-official-workspace-browser：官方 WorkspaceBrowser 直渲左栏——产品复刻面
// ui/sidebar/sidebar.css 与面板本体整目录退役，官方 dsh-client-ui-sidebar 自带会话行
// 机械[fading 动作组/置顶标记/归档弱化/浮现 overlay]直接生效）。
// 断言面（产品侧退役 pin——上游 CSS 内部实现细节不入 pin 池，tests/contract/pins.ts Hard Rule）：
//   1. 产品会话行机械 class 族（.dswf-sidebar-session-*）全产品源零在场；
//   2. 产品项目行/骨架/错误条等其余 dswf-sidebar-* 面随目录退役零漂移；
//   3. 品牌行 class（.dswf-sidebar-brand-*，迁壳侧 apps/web/src/views/sidebar/brand.css）保留。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const PRODUCT_SRC_ROOTS = ['apps/web/src', 'plugins/project/ui', 'plugins/knowledge/ui', 'plugins/task-loop/ui'] as const

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) yield* walk(p)
    else if (/\.(ts|tsx|css)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.test.tsx')) yield p
  }
}

const productSources = (): string[] =>
  PRODUCT_SRC_ROOTS.flatMap((root) => [...walk(join(ROOT, root))])

describe('D42/D45 会话行机械面退役 pin（官方 WorkspaceBrowser 直渲——产品复刻面零残留）', () => {
  it('产品会话行 class 族（.dswf-sidebar-session-*）产品源零在场（css 随 ui/sidebar/ 目录退役）', () => {
    const offenders: string[] = []
    for (const p of productSources()) {
      const src = readFileSync(p, 'utf8')
      if (/\.dswf-sidebar-session/.test(src)) offenders.push(p.slice(ROOT.length + 1).replaceAll('\\', '/'))
    }
    expect(offenders, `会话行机械面残留（官方 ui-sidebar 直渲后零产品复刻面）: ${offenders.join(', ')}`).toEqual([])
  })

  it('ui/sidebar/ 目录退役（面板本体 + sidebar.css 零在场——目录结构 pin = web-shell.test 同源断言面）', () => {
    expect(statSync(join(ROOT, 'plugins/project/ui/sidebar'), { throwIfNoEntry: false })?.isDirectory() ?? false).toBe(false)
  })

  it('品牌行 class（.dswf-sidebar-brand-*）保留于壳侧 brand.css（ForgeBrand.tsx 消费——样式零失联）', () => {
    const css = readFileSync(join(ROOT, 'apps/web/src/views/sidebar/brand.css'), 'utf8')
    expect(css).toContain('.dswf-sidebar-brand-mark')
    expect(css).toContain('.dswf-sidebar-brand-name')
  })
})
