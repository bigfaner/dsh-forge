// facets → tiers 更名零残留机检（delivery-tiers-unification「术语」节——facets 一名退役：
// 工具入参、查询快照、错误码、数据库列全链改用 tiers）：plugins/task-loop 源码树（host/）
// 禁止功能性引用 facets。豁免面（三类，均为历史兼容/迁移语义，非功能性引用）：
// ① 注释与退役说明行；
// ② FACETS_KEY 消费行 + evidence_json 历史 facets 键容忍面（历史结算载荷键不改写——读面原样容忍）；
// ③ host/db/migrations/ 迁移语句 trail（v2 建 facets 列的历史 DDL、v4 RENAME COLUMN facets TO tiers
//    迁移本体——列改名迁移自身必须点名旧列名）。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HOST_DIR = fileURLToPath(new URL('../../host', import.meta.url))

/** 递归收集 .ts 文件（零三方依赖——目录规模小）。 */
function tsFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...tsFiles(p))
    else if (name.endsWith('.ts')) out.push(p)
  }
  return out
}

/** 豁免面：历史兼容/迁移语义行（语义 = 历史 evidence_json facets 键容忍 + 列改名迁移 trail）。 */
const ALLOWED_SUBSTRINGS = [
  'FACETS_KEY',
  'readonly facets?: readonly string[]', // SubmitTaskInput 历史 facets 透传字段（evidence_json 容忍面，门判读不消费）
  'RENAME COLUMN facets TO tiers',
  'context_json, facets, fix_of_task_id',
  'facets          TEXT',
]

describe('facets → tiers 更名零残留机检（task-loop host 树）', () => {
  it('host/ 树零 facets 功能性引用（豁免 FACETS_KEY 容忍面 + migrations trail + 注释行）', () => {
    const offenders: string[] = []
    for (const file of tsFiles(HOST_DIR)) {
      const isMigrationTrail = /migrations[\\/]/.test(file)
      const text = readFileSync(file, 'utf8')
      for (const [i, line] of text.split('\n').entries()) {
        if (!/\bfacets\b/.test(line)) continue
        const t = line.trim()
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'))
          continue // 注释/退役说明豁免
        if (isMigrationTrail) continue // 迁移语句 trail（历史 DDL + 列改名迁移本体）豁免
        if (ALLOWED_SUBSTRINGS.some((s) => line.includes(s))) continue
        offenders.push(`${file}:${i + 1}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('词表正本在 lib-api 单源：host 树不再本地定义档位词表（TASK_FACET_ENUM / E2E_OBSERVABLE_FACES 退役）', () => {
    for (const file of tsFiles(HOST_DIR)) {
      const text = readFileSync(file, 'utf8')
      expect(text, `${file} 不得再定义 TASK_FACET_ENUM`).not.toContain(
        'TASK_FACET_ENUM',
      )
      expect(text, `${file} 不得再定义 E2E_OBSERVABLE_FACES`).not.toContain(
        'E2E_OBSERVABLE_FACES',
      )
    }
  })
})
