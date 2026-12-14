import { describe, expect, it } from 'vitest'
import {
  LOCAL_PREFS_STORAGE_KEY,
  WORKTREE_FIELD,
  dismissedOf,
  localFormMirror,
} from './worktree-prefs.js'

function storageOf(initial: string): {
  backing: Map<string, string>
  storage: {
    getItem(key: string): string | null
    setItem(key: string, value: string): void
    removeItem(key: string): void
  }
} {
  const backing = new Map<string, string>([[LOCAL_PREFS_STORAGE_KEY, initial]])
  return {
    backing,
    storage: {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => backing.set(key, value),
      removeItem: (key) => backing.delete(key),
    },
  }
}

describe('落盘偏好读径 schema 校验（劣形 = 视同空配置，不抛读径）', () => {
  it.each([
    ['坏 JSON', '{"worktree":'],
    ['顶层数组', '[1,2]'],
    ['顶层 null', 'null'],
    ['顶层标量', '"worktree"'],
    ['顶层布尔', 'false'],
  ])('%s：快照 ready + value undefined + dismissedOf false', (_label, raw) => {
    const { storage } = storageOf(raw)
    const form = localFormMirror(storage)
    const snapshot = form.getSnapshot()
    expect(snapshot.status).toBe('ready')
    expect(snapshot.writable).toBe(true)
    expect(snapshot.value).toBeUndefined()
    expect(dismissedOf(snapshot.value)).toBe(false)
  })

  it('合法形状照常读回（worktree 组 + 位布尔）', () => {
    const { storage } = storageOf(
      JSON.stringify({ [WORKTREE_FIELD]: { crossBranchRiskDismissed: true } }),
    )
    const form = localFormMirror(storage)
    const snapshot = form.getSnapshot()
    expect(snapshot.status).toBe('ready')
    expect(dismissedOf(snapshot.value)).toBe(true)
  })

  it('合法形状但位非布尔：schema 放行（组内值取型宽松），dismissedOf 窄读退 false', () => {
    const { storage } = storageOf(
      JSON.stringify({ [WORKTREE_FIELD]: { crossBranchRiskDismissed: 'yes' } }),
    )
    const form = localFormMirror(storage)
    expect(form.getSnapshot().status).toBe('ready')
    expect(dismissedOf(form.getSnapshot().value)).toBe(false)
  })
})
