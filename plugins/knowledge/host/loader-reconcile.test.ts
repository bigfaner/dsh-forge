// 装载期对账纯函数单测（spec §3.1 新文件承诺——目录探针、集合差、归一比对各至少一例）
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonicalWsPath } from './storage/registry.js'
import { dirReachable, orphanWsPaths } from './loader-reconcile.js'

describe('loader-reconcile 纯函数（装载期孤儿注册行判定——spec §2.1）', () => {
  it('目录探针：在场目录可达 true，缺席路径 false', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-lrc-probe-'))
    try {
      expect(dirReachable(root)).toBe(true)
      expect(dirReachable(join(root, 'missing'))).toBe(false)
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('集合差：注册行键减官方行 path 的平键差集，不做嵌套路径豁免，结果去重保序', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-lrc-diff-'))
    try {
      mkdirSync(join(root, 'gone'), { recursive: true })
      const kept = canonicalWsPath(root)
      const gone = canonicalWsPath(join(root, 'gone'))
      const child = canonicalWsPath(join(root, 'gone', 'child')) // 嵌套子路径不做豁免
      expect(orphanWsPaths([kept, gone, child], [root])).toEqual([gone, child])
      // 去重
      expect(orphanWsPaths([kept, kept], [root])).toEqual([])
      expect(orphanWsPaths([gone, gone], [])).toEqual([gone])
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })

  it('归一比对：官方行 path 连接变体拼写（尾分隔符）两侧 canonicalWsPath 归一后命中同键不判孤儿', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-lrc-norm-'))
    try {
      const key = canonicalWsPath(join(root, 'ws'))
      const variant = `${join(root, 'ws')}${sep}` // 词法不可达 + 尾分隔符——canonical 回退 resolve 归一
      expect(canonicalWsPath(variant)).toBe(canonicalWsPath(join(root, 'ws')))
      expect(orphanWsPaths([key], [variant])).toEqual([])
    } finally {
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })
})
