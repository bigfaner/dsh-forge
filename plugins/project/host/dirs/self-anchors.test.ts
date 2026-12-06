// self-anchors 单测（forge-dirs-unification §2.4/§2.6——三运行时事实自装配）：
// forgeHome = resolveForgeHome 单点（patch 下发 > tasksHome dirname > dshHomePath 服务现查 >
// 降级 ~/.dsh/forge + 「dshHomePath 缺席」warn）；workspaceRoot 经注入缝；projectRoot 取
// resolveProjectKey 归拢的项目主检出（registryQuery 注入免 git）。
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  canonicalizePath,
  FORGE_BASE_DIR_ENTRIES,
  projectKeyOf,
  resolveForgeDirs,
  resolveProjectKey,
} from '@dsh-forge/lib-path'

// 注入侧单点规范化（forge-home-path-canonicalization AC-2）：目录联接入口作 dsh home，
// 注册表解析出的 forge.home 指向联接目标（真实路径写法）；非 Windows 用符号链接，
// 建不了则跳过并说明。
describe('注入侧 dshHome 规范化（目录联接入口）', () => {
  it('forge.home 指向联接目标；反例：入口拼写未经规范化即不相等', async () => {
    const target = await mkdtemp(join(tmpdir(), 'self-anchors-junction-'))
    await mkdir(join(target, 'forge'), { recursive: true })
    const entry = `${target}-entry`
    try {
      try {
        await symlink(
          target,
          entry,
          process.platform === 'win32' ? 'junction' : 'dir',
        )
      } catch {
        console.warn(
          '[self-anchors.test] 目录联接/符号链接建不了——跳过（文件系统或权限限制）',
        )
        return
      }
      const realTarget = canonicalizePath(entry)
      const anchors = await createSelfAnchorsOf({
        wsPathOf: async () => 'Z:\\ws\\demo',
        forgeHome: join(entry, 'forge'),
      })('p-1')
      // 注入侧已规范化：dshHome = 联接目标（真实路径写法）
      expect(anchors.dshHome).toBe(realTarget)
      // 注册表 forge.home（纯 join 条目，零文件系统调用）解析为联接目标的真实路径写法
      const resolved = resolveForgeDirs(
        [{ source: 'forge.base', entries: FORGE_BASE_DIR_ENTRIES }],
        {
          dshHome: anchors.dshHome,
          projectRoot: anchors.projectRoot,
          workspaceRoot: anchors.workspaceRoot,
        },
      )
      expect(resolved['forge.home']).toBe(join(realTarget, 'forge'))
      // 反例：未经规范化按入口拼写拼接的结果与之不同（纯字符串事实）
      expect(join(entry, 'forge')).not.toBe(resolved['forge.home'])
    } finally {
      await rm(entry, { force: true }).catch(() => undefined)
      await rm(target, { recursive: true, force: true })
    }
  })
})
import { createSelfAnchorsOf, resolveForgeHome } from './self-anchors.js'

describe('resolveForgeHome（forge 根四级解析单点）', () => {
  const warn =
    (messages: string[]) =>
    (message: string): void => {
      messages.push(message)
    }

  it('patch 下发 forgeHome 直取；tasksHome 在场 = dirname 派生（{DSH_HOME}/forge/projects → {DSH_HOME}/forge）', () => {
    expect(resolveForgeHome({ forgeHome: 'X:\\dsh\\forge' })).toBe(
      'X:\\dsh\\forge',
    )
    expect(resolveForgeHome({ tasksHome: 'X:\\dsh\\forge\\projects' })).toBe(
      'X:\\dsh\\forge',
    )
    expect(
      resolveForgeHome({ forgeHome: 'X:\\a', tasksHome: 'X:\\b\\projects' }),
    ).toBe('X:\\a') // 下发优先
  })

  it('链后规范化（目录联接入口）：下发 forgeHome 收敛联接目标真实路径；tasksHome dirname 同径；不可达原样返回', async () => {
    const target = await mkdtemp(join(tmpdir(), 'self-anchors-resfh-'))
    await mkdir(join(target, 'forge'), { recursive: true })
    await mkdir(join(target, 'projects'), { recursive: true })
    const entry = `${target}-entry`
    try {
      try {
        await symlink(
          target,
          entry,
          process.platform === 'win32' ? 'junction' : 'dir',
        )
      } catch {
        console.warn(
          '[self-anchors.test] 目录联接/符号链接建不了——跳过（文件系统或权限限制）',
        )
        return
      }
      // 反例（纯字符串事实）：入口拼写 ≠ 联接目标
      expect(entry).not.toBe(target)
      expect(resolveForgeHome({ forgeHome: join(entry, 'forge') })).toBe(
        join(target, 'forge'),
      )
      expect(resolveForgeHome({ tasksHome: join(entry, 'projects') })).toBe(
        target,
      )
      // 不可达路径原样返回（canonicalizePath 兜底语义不因消费点引入而漂移）
      expect(resolveForgeHome({ forgeHome: 'X:\\no\\such\\forge' })).toBe(
        'X:\\no\\such\\forge',
      )
    } finally {
      await rm(entry, { force: true }).catch(() => undefined)
      await rm(target, { recursive: true, force: true })
    }
  })

  it('下发力双缺 = 官方 dshHomePath 服务现查承接（dshHomePath("forge") 结果）', () => {
    expect(
      resolveForgeHome({ dshHomePathOf: () => 'Y:\\svc-home\\forge' }),
    ).toBe('Y:\\svc-home\\forge')
  })

  it('全缺 = 降级 ~/.dsh/forge + 含「dshHomePath 缺席」字样的 warn（经注入诊断面）', () => {
    const messages: string[] = []
    const root = resolveForgeHome({}, warn(messages))
    expect(root.endsWith('.dsh\\forge') || root.endsWith('.dsh/forge')).toBe(
      true,
    )
    expect(messages.some((m) => m.includes('dshHomePath 缺席'))).toBe(true)
  })

  it('空串/空白注入 = 未注入（trim 判空）', () => {
    expect(
      resolveForgeHome({ forgeHome: '  ', dshHomePathOf: () => 'Y:\\f' }),
    ).toBe('Y:\\f')
  })
})

describe('createSelfAnchorsOf（ForgeDirSources 自装配派生链）', () => {
  const depsOf = (
    wsPath: string | null,
    forgeHome: string,
    registryQuery?: (cwd: string) => string | undefined,
  ) => ({
    wsPathOf: async () => wsPath,
    forgeHome,
    ...(registryQuery !== undefined ? { registryQuery } : {}),
  })

  it('dshHome = forgeHome dirname（forge.home = join(dshHome,"forge") 恒等 forgeHome）；workspaceRoot = wsPath', async () => {
    const anchors = await createSelfAnchorsOf(
      depsOf('Z:\\ws\\demo', 'X:\\dsh\\forge'),
    )('p-1')
    expect(anchors.dshHome).toBe('X:\\dsh')
    expect(anchors.workspaceRoot).toBe('Z:\\ws\\demo')
  })

  it('projectRoot = resolveProjectKey 归拢主检出（registryQuery 命中即采信——规范化后路径）', async () => {
    const anchors = await createSelfAnchorsOf(
      depsOf('Z:\\ws\\wt-branch', 'X:\\dsh\\forge', () => 'Z:\\ws\\proj-main'),
    )('p-1')
    expect(anchors.projectRoot).toBe('Z:\\ws\\proj-main')
  })

  it('未归拢分支 projectRoot 也经规范化（bug 55ab9a8f——与磁盘大小写不同的 wsPath，projectKeyOf(projectRoot) = resolveProjectKey 的 key）', async () => {
    const real = canonicalizePath(
      await mkdtemp(join(tmpdir(), 'self-anchors-')),
    )
    // 构造与磁盘拼写不同的工作区路径（首段字母翻转大小写——不落 .forge/worktrees 标记 = 未归拢分支）
    const cased = real.replace(/([a-z])/, (c) =>
      c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(),
    )
    expect(canonicalizePath(cased)).toBe(real)
    const anchors = await createSelfAnchorsOf(depsOf(cased, 'X:\\dsh\\forge'))(
      'p-1',
    )
    expect(anchors.projectRoot).toBe(real)
    expect(projectKeyOf(anchors.projectRoot)).toBe(
      resolveProjectKey(cased, { registryQuery: () => undefined }).key,
    )
  })

  it('workspaceRoot 缺席 / 空串 = fail-loud（错误说明缺少项目主检出——与 task-loop 措辞一致）', async () => {
    await expect(
      createSelfAnchorsOf(depsOf(null, 'X:\\f'))('p-x'),
    ).rejects.toThrow(/workspace root unavailable/)
    await expect(
      createSelfAnchorsOf(depsOf('', 'X:\\f'))('p-x'),
    ).rejects.toThrow(/workspace root unavailable/)
    await expect(
      createSelfAnchorsOf(depsOf(null, 'X:\\f'))('p-x'),
    ).rejects.toThrow(/缺少项目主检出/)
    await expect(
      createSelfAnchorsOf(depsOf('', 'X:\\f'))('p-x'),
    ).rejects.toThrow(/缺少项目主检出/)
  })
})
