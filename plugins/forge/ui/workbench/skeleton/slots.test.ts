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

describe('WORKBENCH_SLOT_KEYS（五插槽声明）', () => {
  it('五键齐且仅五个：顶栏、主区块位、页内视图位、会话位、覆盖层', () => {
    expect(WORKBENCH_SLOT_KEYS).toEqual([
      'header',
      'main',
      'pageViews',
      'session',
      'overlay',
    ])
  })

  it('WorkbenchSlots 以五键为键域（Record<WorkbenchSlotKey, ReactNode>）', () => {
    expect(slotsSource).toContain('Record<WorkbenchSlotKey, ReactNode>')
    expect(slotsSource).toContain('WorkbenchSlotKey')
  })

  it('样本插槽对象通过类型检查（五键全量、值域 ReactNode）', () => {
    const sample: WorkbenchSlots = {
      header: null,
      main: null,
      pageViews: null,
      session: null,
      overlay: null,
    }
    expect(Object.keys(sample).sort()).toEqual([...WORKBENCH_SLOT_KEYS].sort())
  })
})

describe('宿主属性窄面（单源在 slots.ts）', () => {
  it('标题常量 = Forge（注册名，宿主切换器显示）', () => {
    expect(FORGE_WORKBENCH_TITLE).toBe('Forge')
  })

  it('四元组属性 { service, entry, active, conversation } 声明于 slots.ts', () => {
    expect(slotsSource).toContain('interface ForgeWorkbenchProps')
    for (const field of ['service', 'entry', 'active', 'conversation']) {
      expect(slotsSource).toContain(`readonly ${field}:`)
    }
  })

  it('注册形状带 customFrame 与 headerLayout（default | compact）', () => {
    expect(slotsSource).toContain('customFrame')
    expect(slotsSource).toContain("'default' | 'compact'")
  })

  it('样本属性对象通过类型检查（宿主传入形状可原样构造）', () => {
    const props: ForgeWorkbenchProps = {
      service: { register: () => () => undefined },
      entry: { id: 'entry-1' },
      active: true,
      conversation: null,
    }
    expect(props.active).toBe(true)
    expect(props.entry.id).toBe('entry-1')
  })
})
