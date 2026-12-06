// 官方建会话入口 helper 纯函数半单测（spec e2e-sidebar-anchor-migration G1-3；
// vitest e2e-support 池——零 page 依赖）。交互半（官方行择行 / 建会话径端到端）归
// e2e spec sidebar-loop-tri-state-1-6 改调 helper 兼作验收旅程，不在此重复。
import { describe, expect, it, vi } from 'vitest'

// realpathSync.native 打桩（test-strategy §4.3——bug 9d2905a4 防回归点：双侧归一）
const realpathImpl = vi.hoisted(() => ({ fn: (p: string): string => p }))
vi.mock('node:fs', () => ({
  realpathSync: { native: (p: string) => realpathImpl.fn(p) },
}))

import {
  findNewSessionKey,
  groupSessionKeyOf,
  isGroupExpanded,
  isUngroupedBucketRow,
  normalizeWorkspacePathKey,
  workspaceRowSelector,
} from './navigation.js'

describe('workspaceRowSelector（行选择器构造——纯半）', () => {
  it('正常名：base = 官方项目行锚、hasText = 字面名', () => {
    const sel = workspaceRowSelector('anchor-probe-ws')
    expect(sel.base).toBe('[data-row-key^="workspace:"][role="treeitem"]')
    expect(sel.hasText).toBe('anchor-probe-ws')
  })

  it('名含正则特殊字符：按字面串透传（Playwright hasText 子串匹配，非正则——零歧义）', () => {
    const sel = workspaceRowSelector('a$*b(c)')
    expect(sel.hasText).toBe('a$*b(c)')
  })

  it('未分组桶行不由 name 择行命中：谓词层面排除（data-row-key === "workspace:" 字面键）', () => {
    // 桶行文本 =「未分组」；hasText 过滤后仍须过桶行判读（防 name 恰为「未分组」误配）
    expect(isUngroupedBucketRow('workspace:')).toBe(true)
    expect(
      isUngroupedBucketRow('workspace:d3608617-972e-4370-8637-97b87038ea71'),
    ).toBe(false)
    expect(isUngroupedBucketRow(null)).toBe(false)
    expect(isUngroupedBucketRow('session:session-f49c0be6')).toBe(false)
  })
})

describe('isGroupExpanded（折叠态判读谓词——四态全枚举）', () => {
  it.each([
    ['true', true],
    ['false', false],
    [null, false],
    [undefined, false],
  ] as const)('aria-expanded=%s → %s', (attr, expected) => {
    expect(isGroupExpanded(attr as string | null)).toBe(expected)
  })
})

describe('normalizeWorkspacePathKey（realpath 归一——bug 9d2905a4 防回归）', () => {
  it('大小写不同路径：归一后相等（Windows 大小写不敏感形态）', () => {
    realpathImpl.fn = (p: string) => p.toLowerCase()
    const r = normalizeWorkspacePathKey('Z:\\TMP\\WsA', 'z:\\tmp\\wsa')
    expect(r.equal).toBe(true)
    expect(r.verified).toBe(true)
  })

  it('带尾分隔符：resolve 消歧后相等（realpath 保尾分隔符语义 → 归一键保留比较）', () => {
    realpathImpl.fn = (p: string) => p.replace(/[\\/]+$/, '')
    const r = normalizeWorkspacePathKey('Z:\\tmp\\wsa\\', 'Z:\\tmp\\wsa')
    expect(r.equal).toBe(true)
  })

  it('junction 形态字符串：双侧经 fake canonical 等价', () => {
    realpathImpl.fn = (p: string) =>
      p.includes('link') ? 'Z:\\real\\target' : p
    const r = normalizeWorkspacePathKey('Z:\\link\\alias', 'Z:\\real\\target')
    expect(r.equal).toBe(true)
  })

  it('fake 抛 ENOENT：退原始 resolve 比较并标 unverified（语义明确，不吞错）', () => {
    realpathImpl.fn = () => {
      const err = new Error(
        'ENOENT: no such file or directory',
      ) as NodeJS.ErrnoException
      err.code = 'ENOENT'
      throw err
    }
    const r = normalizeWorkspacePathKey('Z:\\gone\\a', 'Z:\\gone\\a')
    expect(r.equal).toBe(true)
    expect(r.verified).toBe(false)
    const miss = normalizeWorkspacePathKey('Z:\\gone\\a', 'Z:\\other\\b')
    expect(miss.equal).toBe(false)
    expect(miss.verified).toBe(false)
  })
})

describe('findNewSessionKey（会话行键差集——bug 1bbdb592 防回归：null 是合法结果）', () => {
  it('有新键：返回首个不在 prev 的键', () => {
    expect(
      findNewSessionKey(
        ['session:a', 'session:b'],
        ['session:a', 'session:c', 'session:b'],
      ),
    ).toBe('session:c')
  })

  it('无新键（blank 复用语义）：返回 null 而非抛错——复用回退分支的可达前提', () => {
    expect(findNewSessionKey(['session:a'], ['session:a'])).toBeNull()
    expect(findNewSessionKey([], [])).toBeNull()
  })
})

describe('groupSessionKeyOf（组作用域会话行键——bug 1bbdb592 复用回退取行）', () => {
  const rows = [
    'workspace:ws-a',
    'session:sa-1',
    'session:sa-2',
    'workspace:ws-b',
    'session:sb-1',
    'workspace:',
  ]

  it('工作区行后首个 session: 行（组内置顶 blank 行 = 复用载体）', () => {
    expect(groupSessionKeyOf(rows, 'workspace:ws-a')).toBe('session:sa-1')
    expect(groupSessionKeyOf(rows, 'workspace:ws-b')).toBe('session:sb-1')
  })

  it('组内无会话行：null（下一工作区行即止，不越组）', () => {
    expect(
      groupSessionKeyOf(['workspace:ws-a', 'workspace:ws-b'], 'workspace:ws-a'),
    ).toBeNull()
  })

  it('末组（后无工作区行）：取至序列尾的 session: 行；未分组桶行（workspace:）不充当组员', () => {
    expect(
      groupSessionKeyOf(
        ['workspace:ws-b', 'session:sb-1', 'workspace:'],
        'workspace:ws-b',
      ),
    ).toBe('session:sb-1')
    expect(
      groupSessionKeyOf(['workspace:ws-b', 'workspace:'], 'workspace:ws-b'),
    ).toBeNull()
  })

  it('工作区行键不在序列中（水化窗）：null——调用方走全树兜底', () => {
    expect(groupSessionKeyOf(rows, 'workspace:ws-missing')).toBeNull()
  })
})
