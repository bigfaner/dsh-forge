// forge-workbench M1 结构 pin —— layout/styles.ts 令牌唯一纪律（AC「样式文件不含 DESIGN.md
// 令牌以外的色值与尺寸」的机械面；读文件法 = d36/d44 先例）。
// 断言面：
//   ① 色值字面量：hex / rgb(a) / hsl(a) 形态零出现；
//   ② 尺寸字面量：px / rem / em / vh / vw 形态零出现——判据面剥掉 /* … */ 出处注记后逐行扫，
//      值面尺寸字面量必须逐行携带 dsw-raw 豁免注记（原型出处注记行是散文，不在值面判据内）；
//   ③ 豁免面：仅行内 dsw-raw 注记行放行（DESIGN.md Signature Patterns #2 口径——例外刻度
//      须注明出处），官方固有刻度（0.5px 描边、999px 胶囊、2px focus ring）直放；
//      白名单外数值行的豁免以出处注记为凭（原型 L… / DESIGN.md / 官方 / ui-usage 任一在行）；
//   ④ 令牌消费面：var(--dsw-*) 在场（零令牌即失守）。
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const STYLES_PATH = join(ROOT, 'plugins/forge/ui/workbench/layout/styles.ts')

/** 官方固有刻度白名单（dsw-raw 豁免行直放值——出处注记豁免面之外的硬凭据刻度） */
const RAW_ALLOWED_PX = new Set(['0.5px', '999px', '2px'])

/** 出处注记凭据（dsw-raw 行白名单外数值的放行条件——例外刻度须注明出处） */
const PROVENANCE = /(原型|DESIGN\.md|官方|ui-usage)/

describe('forge-workbench layout/styles.ts 令牌唯一纪律', () => {
  const source = readFileSync(STYLES_PATH, 'utf8')
  const lines = source.split('\n')
  const rawLines = lines.filter((l) => l.includes('dsw-raw'))
  // ② 判据面：块注释（/* … */，跨行展开体）态机剥出每行值面——值面非空的行携带尺寸
  //    字面量时必须在该行注有 dsw-raw（注记在行内注释中）
  let inBlock = false
  const valueFaceOf = (line: string): string => {
    let code = ''
    let rest = line
    if (inBlock) {
      const end = rest.indexOf('*/')
      if (end === -1) return ''
      rest = rest.slice(end + 2)
      inBlock = false
    }
    for (;;) {
      const open = rest.indexOf('/*')
      if (open === -1) {
        code += rest
        break
      }
      code += rest.slice(0, open)
      const close = rest.indexOf('*/', open + 2)
      if (close === -1) {
        inBlock = true
        break
      }
      rest = rest.slice(close + 2)
    }
    return code.trim()
  }
  const valueFaces = lines.map(valueFaceOf)

  it('① 色值字面量零出现（hex / rgb / hsl）', () => {
    const checked = lines.filter((l) => !l.includes('dsw-raw')).join('\n')
    expect(checked, 'hex 色值').not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(checked, 'rgb(a) 色值').not.toMatch(/\brgba?\s*\(/)
    expect(checked, 'hsl(a) 色值').not.toMatch(/\bhsla?\s*\(/)
  })

  it('② 尺寸字面量零出现（px / rem / em / vh / vw——值面逐行 dsw-raw 注记）', () => {
    const unannotated = lines.filter(
      (l, i) =>
        valueFaces[i] !== '' &&
        /\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw)\b/.test(valueFaces[i]!) &&
        !l.includes('dsw-raw'),
    )
    expect(
      unannotated,
      `未注 dsw-raw 的尺寸字面量值面行：\n${unannotated.join('\n')}`,
    ).toEqual([])
  })

  it('③ dsw-raw 豁免行数值收在官方固有刻度白名单或带出处注记', () => {
    const offenders = rawLines.flatMap((line) =>
      [...line.matchAll(/(\d+(?:\.\d+)?px)\b/g)]
        .filter((m) => !RAW_ALLOWED_PX.has(m[1]!) && !PROVENANCE.test(line))
        .map((m) => m[1]!),
    )
    expect(
      offenders,
      `dsw-raw 豁免值越界且无出处注记：${offenders.join(', ')}`,
    ).toEqual([])
    expect(
      rawLines.length,
      'dsw-raw 豁免行在场（豁免面非空即有注记）',
    ).toBeGreaterThan(0)
  })

  it('④ 令牌消费面在场（var(--dsw-*)）', () => {
    expect(source).toMatch(/var\(--dsw-/)
  })
})
