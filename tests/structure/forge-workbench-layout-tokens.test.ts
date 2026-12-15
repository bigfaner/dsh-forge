// forge-workbench M1 结构 pin —— layout/styles.ts 令牌唯一纪律（AC「样式文件不含 DESIGN.md
// 令牌以外的色值与尺寸」的机械面；读文件法 = d36/d44 先例）。
// 断言面：
//   ① 色值字面量：hex / rgb(a) / hsl(a) 形态零出现；
//   ② 尺寸字面量：px / rem / em / vh / vw 形态零出现——色值与尺寸一律 var(--dsw-*) 或
//      由令牌组成的 calc()；
//   ③ 豁免面：仅行内 dsw-raw 注记行放行（DESIGN.md Signature Patterns #2 口径——例外刻度
//      须注明官方出处），且豁免行的数值字面量收在官方固有刻度白名单内（0.5px 描边、
//      999px 胶囊、2px focus ring）；
//   ④ 令牌消费面：var(--dsw-*) 在场（零令牌即失守）。
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const STYLES_PATH = join(ROOT, 'plugins/forge/ui/workbench/layout/styles.ts')

/** 官方固有刻度白名单（dsw-raw 豁免行允许的尺寸字面量——超出即漂移） */
const RAW_ALLOWED_PX = new Set(['0.5px', '999px', '2px'])

describe('forge-workbench layout/styles.ts 令牌唯一纪律', () => {
  const source = readFileSync(STYLES_PATH, 'utf8')
  const lines = source.split('\n')
  const rawLines = lines.filter((l) => l.includes('dsw-raw'))
  const checked = lines.filter((l) => !l.includes('dsw-raw')).join('\n')

  it('① 色值字面量零出现（hex / rgb / hsl）', () => {
    expect(checked, 'hex 色值').not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(checked, 'rgb(a) 色值').not.toMatch(/\brgba?\s*\(/)
    expect(checked, 'hsl(a) 色值').not.toMatch(/\bhsla?\s*\(/)
  })

  it('② 尺寸字面量零出现（px / rem / em / vh / vw）', () => {
    expect(checked).not.toMatch(/\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw)\b/)
  })

  it('③ dsw-raw 豁免行数值收在官方固有刻度白名单内', () => {
    const rawValues = rawLines.flatMap((line) =>
      [...line.matchAll(/\d+(?:\.\d+)?px\b/g)].map((m) => m[0]),
    )
    for (const value of rawValues) {
      expect(RAW_ALLOWED_PX.has(value), `dsw-raw 豁免值越界：${value}`).toBe(
        true,
      )
    }
    expect(
      rawLines.length,
      'dsw-raw 豁免行在场（豁免面非空即有注记）',
    ).toBeGreaterThan(0)
  })

  it('④ 令牌消费面在场（var(--dsw-*)）', () => {
    expect(source).toMatch(/var\(--dsw-/)
  })
})
