// assembly · forge 十个提示段段序表对账（prompt-consolidation——入库正本
// fixtures/prompts/registry/section-orders.json，官方已知值正本 official-orders.json）。
// 本测试对账入库表：表十行且逐项等于 spec 段序表字面值、forge 段 order 两两不同、
// 不与官方 order 已知值重合；并逐行读取 source 源文件文本（读文件 + 正则，不跨插件
// import——plugins 只依赖 lib 的 import 边不破坏），取出 orderConstant 与 nameConstant
// 的字面值，断言等于入库表行——任一段源内值与入库表不一致即红。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** 段序表的段级事实（spec 文档字面值与入库表共有的部分）。 */
interface SectionOrderBase {
  readonly order: number
  readonly name: string
  readonly plugin: string
}

/** 入库表行：段级事实 + 源内定位（供逐段读源码对账）。 */
interface SectionOrderRow extends SectionOrderBase {
  /** 该段 order/name 常量所在的源文件（相对仓库根）。 */
  readonly source: string
  /** 源内 order 常量名。 */
  readonly orderConstant: string
  /** 源内段名常量名。 */
  readonly nameConstant: string
}

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const REGISTRY_DIR = fileURLToPath(
  new URL('../fixtures/prompts/registry/', import.meta.url),
)

const TABLE: readonly SectionOrderRow[] = JSON.parse(
  readFileSync(`${REGISTRY_DIR}section-orders.json`, 'utf8'),
) as readonly SectionOrderRow[]

const OFFICIAL_ORDERS = JSON.parse(
  readFileSync(`${REGISTRY_DIR}official-orders.json`, 'utf8'),
) as Readonly<Record<string, number>>

/** spec.md 段序表逐行字面值（入库表的对账锚）。 */
const SPEC_TABLE: readonly SectionOrderBase[] = [
  { order: 510, name: 'forge:tenets', plugin: 'project' },
  { order: 520, name: 'forge:doc-style', plugin: 'project' },
  { order: 530, name: 'forge:pipeline', plugin: 'spec' },
  { order: 540, name: 'forge:commander', plugin: 'expert-squad' },
  { order: 550, name: 'forge:test-discipline', plugin: 'task-loop' },
  { order: 560, name: 'forge:knowledge', plugin: 'knowledge' },
  { order: 570, name: 'forge:knowledge-domains', plugin: 'knowledge' },
  { order: 580, name: 'forge:spec', plugin: 'spec' },
  { order: 590, name: 'forge:spec-state', plugin: 'spec' },
  { order: 650, name: 'forge:task-loop', plugin: 'task-loop' },
]

/** 从源文本取出常量的字面值：数字常量取数值，段名常量取引号内文本；找不到 = undefined。 */
function constantValueOf(
  sourceText: string,
  constant: string,
): number | string | undefined {
  const numberMatch = sourceText.match(
    new RegExp(`(?:export\\s+)?const\\s+${constant}\\s*=\\s*(\\d+)`),
  )
  if (numberMatch !== null) return Number(numberMatch[1])
  const stringMatch = sourceText.match(
    new RegExp(`(?:export\\s+)?const\\s+${constant}\\s*=\\s*["']([^"']+)["']`),
  )
  return stringMatch === null ? undefined : stringMatch[1]
}

/** 段序表行齐全性：source / orderConstant / nameConstant 三字段在每行都在场。 */
function requireSourceFields(row: SectionOrderRow): {
  source: string
  orderConstant: string
  nameConstant: string
} {
  expect(row.source, `${row.name} 行缺 source 字段`).toBeTypeOf('string')
  expect(row.orderConstant, `${row.name} 行缺 orderConstant 字段`).toBeTypeOf(
    'string',
  )
  expect(row.nameConstant, `${row.name} 行缺 nameConstant 字段`).toBeTypeOf(
    'string',
  )
  return {
    source: row.source,
    orderConstant: row.orderConstant,
    nameConstant: row.nameConstant,
  }
}

describe('forge 十段段序表（入库表对账，prompt-consolidation）', () => {
  it('入库表十行且逐行等于 spec 段序表字面值', () => {
    expect(TABLE).toHaveLength(10)
    expect(
      TABLE.map(({ order, name, plugin }) => ({ order, name, plugin })),
    ).toEqual(SPEC_TABLE)
  })

  it('逐段读取插件源内 order 与段名常量，等于入库表行（读文件 + 正则，不跨插件 import）', () => {
    expect(TABLE).toHaveLength(10)
    for (const row of TABLE) {
      const { source, orderConstant, nameConstant } = requireSourceFields(row)
      const sourceText = readFileSync(join(REPO_ROOT, source), 'utf8')
      const orderValue = constantValueOf(sourceText, orderConstant)
      expect(
        orderValue,
        `${source} 内取不到 order 常量 ${orderConstant}`,
      ).toBeTypeOf('number')
      expect(
        orderValue,
        `${row.name} 源内 order ${orderValue} ≠ 入库表 ${row.order}`,
      ).toBe(row.order)
      const nameValue = constantValueOf(sourceText, nameConstant)
      expect(
        nameValue,
        `${source} 内取不到段名常量 ${nameConstant}`,
      ).toBeTypeOf('string')
      expect(
        nameValue,
        `${row.name} 源内段名 ${nameValue} ≠ 入库表 ${row.name}`,
      ).toBe(row.name)
    }
  })

  it('任意两个 forge 段的 order 互不相同——无段序碰撞', () => {
    for (const a of TABLE) {
      for (const b of TABLE) {
        if (a.name === b.name) continue
        expect(
          a.order === b.order,
          `${a.name} 与 ${b.name} 段序碰撞：${a.order}`,
        ).toBe(false)
      }
    }
  })

  it('forge 段 order 不与官方 order 已知值清单重合', () => {
    const officialValues = new Set(Object.values(OFFICIAL_ORDERS))
    expect(officialValues.size).toBeGreaterThan(0)
    for (const row of TABLE) {
      expect(
        officialValues.has(row.order),
        `${row.name} order ${row.order} 与官方已知值重合`,
      ).toBe(false)
    }
  })
})
