import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  FORGE_WORKBENCH_TITLE,
  WORKBENCH_SLOT_KEYS,
  type ForgeWorkbenchProps,
  type WorkbenchSlots,
} from './slots.js'

const slotsSource = readFileSync(
  join(process.cwd(), 'plugins/forge/ui/workbench/skeleton/slots.ts'),
  'utf8',
)

describe('WORKBENCH_SLOT_KEYS（四插槽声明——标准分栏会话区归宿主）', () => {
  it('四键齐且仅四个：顶栏、主区块位、页内视图位、覆盖层（会话位不再自绘）', () => {
    expect(WORKBENCH_SLOT_KEYS).toEqual([
      'header',
      'main',
      'pageViews',
      'overlay',
    ])
  })

  it('WorkbenchSlots 以四键为键域（Record<WorkbenchSlotKey, ReactNode>）', () => {
    expect(slotsSource).toContain('Record<WorkbenchSlotKey, ReactNode>')
    expect(slotsSource).toContain('WorkbenchSlotKey')
  })

  it('样本插槽对象通过类型检查（四键全量、值域 ReactNode）', () => {
    const sample: WorkbenchSlots = {
      header: null,
      main: null,
      pageViews: null,
      overlay: null,
    }
    expect(Object.keys(sample).sort()).toEqual([...WORKBENCH_SLOT_KEYS].sort())
  })
})

describe('宿主属性窄面（单源在 slots.ts）', () => {
  it('标题常量 = Forge（注册名，宿主切换器显示）', () => {
    expect(FORGE_WORKBENCH_TITLE).toBe('Forge')
  })

  it('标准分栏属性 { service, entry, active? } 声明于 slots.ts（conversation 不再自槽收取）', () => {
    expect(slotsSource).toContain('interface ForgeWorkbenchProps')
    for (const field of ['service', 'entry']) {
      expect(slotsSource).toContain(`readonly ${field}:`)
    }
    expect(slotsSource).toContain('readonly active?:')
    expect(slotsSource).not.toContain('conversation')
  })

  it('注册形状带 layout（businessSide | businessWidth）与 headerLayout（default | compact），零 customFrame', () => {
    expect(slotsSource).toContain('businessSide')
    expect(slotsSource).toContain('businessWidth')
    expect(slotsSource).toContain("'default' | 'compact'")
    expect(slotsSource).not.toContain('customFrame')
  })

  it('样本属性对象通过类型检查（宿主传入形状可原样构造——active 缺省 = 宿主隐藏挂载语义）', () => {
    const props: ForgeWorkbenchProps = {
      service: { register: () => () => undefined },
      entry: { id: 'entry-1' },
    }
    expect(props.entry.id).toBe('entry-1')
    const activeProps: ForgeWorkbenchProps = { ...props, active: true }
    expect(activeProps.active).toBe(true)
  })
})
