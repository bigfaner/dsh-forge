// rmRfResilient 单元契约（fix-5 E1——只读文件树删除单源）：同夹具上内置反例注入证明——
// 裸 rmSync 对只读文件树恒红（EPERM）、rmRfResilient 同夹具绿；复原重建再绿一次证非偶然。
import { chmodSync, mkdirSync, mkdtempSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { rmRfResilient } from './cleanup.js'

/** git 夹具同构只读树：dir/.git/objects/{ab,cd}/x（文件 0444——git init+commit 的松散对象形态） */
function makeReadonlyTree(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  const obj = join(dir, '.git', 'objects', 'ab', 'deadbeef')
  mkdirSync(dirname(obj), { recursive: true })
  writeFileSync(obj, 'x')
  chmodSync(obj, 0o444)
  return dir
}

describe('rmRfResilient（fix-5 E1：只读文件树删除）', () => {
  it('反例注入：裸 rmSync 对只读文件树红（EPERM）——守卫语义靶', () => {
    const dir = makeReadonlyTree('dsh-fix5-raw-')
    try {
      expect(() => rmSync(dir, { recursive: true, force: true })).toThrow()
      expect(existsSync(dir), '裸 rmSync 后目录仍在场（红留痕）').toBe(true)
    } finally {
      rmRfResilient(dir) // 反例复原
    }
    expect(existsSync(dir), '复原后零残留').toBe(false)
  })

  it('只读文件树删除绿：含 .git 只读对象的目录整树删除成功', () => {
    const dir = makeReadonlyTree('dsh-fix5-rmrf-')
    rmRfResilient(dir)
    expect(existsSync(dir)).toBe(false)
  })

  it('普通目录直删绿（无只读面零行为差异）+ 缺席静默', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-fix5-plain-'))
    writeFileSync(join(dir, 'a.txt'), 'x')
    rmRfResilient(dir)
    expect(existsSync(dir)).toBe(false)
    expect(() => rmRfResilient(dir)).not.toThrow() // 缺席幂等
  })
})
