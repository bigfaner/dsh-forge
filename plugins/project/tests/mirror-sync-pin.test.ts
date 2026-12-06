// 镜像同步 pin（project 侧——正本所在套件的对账半边）：components / components-mirror /
// keyed-section 三件的 project 正本改动时，本套件即红，不待 knowledge 侧套件发现。
// 对账口径与 plugins/knowledge/ui/mirrors-pin.test.ts 逐字相同：去注释去空行去 import 后
// sha256 相等。两侧 pin 分处两个测试树，互不 import（插件间不 import 铁律）。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '..', '..', '..')

function read(rel: string): string {
  return readFileSync(join(REPO_ROOT, rel), 'utf8')
}

/** 去注释（// 行）去空行归一文本（与 knowledge 侧 mirrors-pin.test.ts 的 codeOf 逐字相同） */
function codeOf(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line !== '' &&
        !line.startsWith('//') &&
        !line.startsWith('/*') &&
        !line.startsWith('*') &&
        !line.startsWith('*/') &&
        !/^import\b/.test(line),
    )
    .join('\n')
}

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

describe('镜像同步 pin（project 正本 ↔ knowledge 副本）', () => {
  it.each([
    ['components', 'ui/components.tsx'],
    ['components-mirror', 'ui/components-mirror.tsx'],
    ['keyed-section', 'ui/keyed-section.ts'],
  ])('%s：project 正本与 knowledge 副本代码体逐字一致', (_name, rel) => {
    const origin = sha(codeOf(read(`plugins/project/${rel}`)))
    const mirror = sha(codeOf(read(`plugins/knowledge/${rel}`)))
    expect(
      mirror,
      `镜像漂移：plugins/knowledge/${rel} 未同步 plugins/project/${rel}——两侧同步修改后再行`,
    ).toBe(origin)
  })
})
