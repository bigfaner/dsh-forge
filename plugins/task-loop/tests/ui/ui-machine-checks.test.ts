// task-loop 六组件迁批机检锚（ui-slots.md §四 风险 3 对策）：
//   ② task-loop dist/client 产物零 dshForge 引用（产物在场时跑；构建不在场时跳过并注明
//      ——bundle 由根 scripts/plugin-bundle.mjs（配置 plugins/task-loop/scripts/bundle.config.mjs）
//      生成，最终门主会话统一收口）。
//   （原机检 ①「壳 src/client-plugin/plugin.ts 零注册残留」随壳池退役剔除——
//    spec host-and-packages-retirement 2.4：被测物消失的断言随删。）
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url))

/** 注释行剥离（行首斜杠注释与块注释——判读只看代码行） */
function codeLinesOf(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')
}

describe('机检：task-loop dist/client 产物零 dshForge 引用（self-containment——产物缺席跳过）', () => {
  it('dist/client 产物在场时零 dshForge 字面量；缺席 = 跳过并注明（构建不在场）', () => {
    const distClient = join(ROOT, 'plugins/task-loop/dist/client.js')
    if (!existsSync(distClient)) {
      console.info(
        '[ui-machine-checks] task-loop dist/client.js 不在场（构建未落位）——机检跳过',
      )
      return
    }
    const bundle = readFileSync(distClient, 'utf8')
    expect(
      bundle,
      'task-loop client 产物含 dshForge 引用（单装断链风险——ui-slots §四 风险 3）',
    ).not.toMatch(/dshForge/)
  })

  it('client 产物源（ui/ 全树）零 dshForge 引用（源级前置锚——产物缺席时仍承门）', () => {
    const files = [
      'plugins/task-loop/ui/index.ts',
      'plugins/task-loop/ui/conversation-views-face.ts',
      'plugins/task-loop/ui/dock-tabs-face.tsx',
      'plugins/task-loop/ui/dispatch-events-face.tsx',
      'plugins/task-loop/ui/tasks-rpc.ts',
      'plugins/task-loop/ui/tasks-hub.ts',
      'plugins/task-loop/ui/dispatch-events-panel/DispatchEventsPanel.tsx',
    ]
    for (const rel of files) {
      const p = join(ROOT, rel)
      if (!existsSync(p)) continue
      const src = codeLinesOf(readFileSync(p, 'utf8'))
      expect(src, `${rel} 含 dshForge 引用`).not.toMatch(/dshForge/)
    }
  })
})
