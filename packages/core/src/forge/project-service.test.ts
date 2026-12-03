// 任务 2.2 测试 —— registerProject 四步补偿链（AC1–AC6）：vitest + 临时 SQLite + registry 桩。
// 桩语义按 G1 pin 第 4 项（上游 dsh-workspace 源码核实）：create 幂等（同 canonical path 返回
// 既有实体）、delete 保目录保日志且未知 id 幂等 no-op（false）、list 同步投影。
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import Database from '@dsh-forge/lib-db'
import { openDatabase } from '../db/index.js'
import { CompensationError, ProjectWriteError, WorkspaceCreateError } from './errors.js'
import { createProjectService, defaultWorktreeDir, type ProjectServiceDeps, type RegisteredProject } from './project-service.js'
import { deriveDirName, normalizeFsPath } from '@dsh-forge/lib-path'
import { type GitIdentityPort, type WorktreeEntry } from '@dsh-forge/lib-git'
import { SuspectedMoveError } from './workspace/errors.js'
import type { WorkspaceRenamePort } from './registry.js'
// registry 桩（G1 pin 4 语义）——fix-34 收编 testutil 单份（注入面 superset）；
// readRows/keyLogs 行读取——fix-35 收编 testutil 单份（与 reconcile-queries 同源）；
// seedRow/失败触发器——fix-37 收编 db-seeds 单源（与 reconcile-queries/e2e 同源）。
import { StubRegistry } from '../testutil/registry-stub.js'
import { keyLogs, readRows } from '../testutil/project-rows.js'
import { isParseableDateStyle } from '../testutil/date-assertions.js'
import { installProjectInsertFailure, seedProjectRow } from '../testutil/db-seeds.js'

// ── 测试环境（每用例独占临时库，2.1 口径） ──

// fix-39：注册链目录自愈（② 前 mkdir 三目录）落地后，新建径用例会真实建目录——WS 基座
// 迁临时根（盘副作用入 tmpdir，afterAll 统一清理；原 C: 常量路径会污染用户盘）
const WS_ROOT = mkdtempSync(join(tmpdir(), 'dsh-forge-reg-ws-'))
const WS = join(WS_ROOT, 'ws')
let dir: string
let seq = 0
const dbs: Database.Database[] = []
const dbPath = () =>
  join((dir ??= mkdtempSync(join(tmpdir(), 'dsh-forge-reg-'))), `state-${String(++seq).padStart(3, '0')}.db`)

afterAll(() => {
  for (const db of dbs) db.close()
  if (dir) rmSync(dir, { recursive: true, force: true })
  rmSync(WS_ROOT, { recursive: true, force: true })
})

// ── rename 桩（fix-24 ②：官方 workspace/rename 命令形状记录——调用形状 = 断言面） ──

class StubRename implements WorkspaceRenamePort {
  readonly calls: { workspaceId: string; title: string }[] = []
  failRename?: Error
  async rename(request: { readonly workspaceId: string; readonly title: string }): Promise<unknown> {
    this.calls.push({ workspaceId: request.workspaceId, title: request.title })
    if (this.failRename) throw this.failRename
    return { workspace: {} }
  }
}

function setup(gitIdentity?: GitIdentityPort) {
  const db = openDatabase(dbPath())
  dbs.push(db)
  const registry = new StubRegistry()
  const rename = new StubRename()
  const service = createProjectService({ db, registry, rename, gitIdentity } satisfies ProjectServiceDeps)
  return { db, registry, rename, service }
}

/** 种入陈旧 projects 行 + ③ 失败注入载体：经 testutil/db-seeds 单源（fix-37——与
 *  reconcile-queries/e2e 同源；触发器名 e2e_fail_projects_insert） */

const input = (o: { workspaceDir?: string; forgeDir?: string; worktreeDir?: string } = {}) => ({
  workspaceDir: o.workspaceDir ?? join(WS, 'proj'),
  name: 'proj',
  forgeDir: o.forgeDir ?? join(WS, 'proj', '.forge'),
  ...(o.worktreeDir === undefined ? {} : { worktreeDir: o.worktreeDir }),
})

// ── AC1 新建路径全链成功 ──

describe('AC1 新建路径全链成功：create + 行落库 + attachedToExisting=false', () => {
  it('①未命中 → ②create → ③行落库：字段齐备、ws_path=canonical、仓内 external=0', async () => {
    const { db, registry, service } = setup()
    const result = await service.registerProject(input())
    expect(registry.createCalls).toEqual([input().workspaceDir])
    expect(result.attachedToExisting).toBe(false)
    expect(result.workspaceId).toBe(registry.list()[0]?.id)
    expect(result.projectId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
    const row = readRows(db)[0]
    expect(row).toBeDefined()
    expect(row).toMatchObject({
      id: result.projectId,
      workspace_id: result.workspaceId,
      ws_path: resolve(join(WS, 'proj')),
      name: 'proj',
      forge_dir: join(WS, 'proj', '.forge'),
      forge_dir_external: 0,
      archived: 0,
    })
    expect(isParseableDateStyle(row?.created_at ?? '')).toBe(true)
    expect(isParseableDateStyle(row?.updated_at ?? '')).toBe(true)
  })

  it('非规范拼写传入 → 落库 ws_path 以 registry 返回的 canonical 为准（非用户拼写原样）', async () => {
    const { db, service } = setup()
    const messy = join(WS, 'proj', '..', 'proj') + '\\'
    const result = await service.registerProject(input({ workspaceDir: messy }))
    const row = readRows(db)[0]
    expect(row?.ws_path).toBe(resolve(join(WS, 'proj')))
    expect(row?.ws_path).not.toBe(messy)
    expect(result.workspaceId).toBeTruthy()
  })

  it('forge 目录位于工作区外 → forge_dir_external=1（路径关系自动推导）', async () => {
    const { db, service } = setup()
    // fix-39：注册链会真实建 forge 目录——仓外路径取临时根内工作区外位置（不触真实盘符）
    await service.registerProject(input({ forgeDir: join(WS_ROOT, 'elsewhere-forge') }))
    expect(readRows(db)[0]?.forge_dir_external).toBe(1)
  })
})

// ── 1.6 worktree_dir 注册链配置（提案「取值恒非空」裁决） ──

describe('1.6 worktree_dir 注册链：未输入落默认绝对路径 / 输入透传 / updateProject patch', () => {
  it('未输入 worktree_dir → 落默认值绝对路径（<canonical ws_path>/.forge/worktrees，与 ws_path canonical 同口径）', async () => {
    const { db, service } = setup()
    await service.registerProject(input())
    expect(readRows(db)[0]?.worktree_dir).toBe(join(resolve(join(WS, 'proj')), '.forge', 'worktrees'))
  })

  it('输入 worktreeDir → 原值落库（canonical 归一口径可达则 realpath）', async () => {
    const { db, service } = setup()
    const wt = join(WS_ROOT, 'custom-wts')
    mkdirSync(wt, { recursive: true })
    await service.registerProject(input({ worktreeDir: wt }))
    expect(readRows(db)[0]?.worktree_dir).toBe(realpathSync(wt))
  })

  it('getProject 返回 worktreeDir；updateProject patch worktreeDir 生效（白名单面）', async () => {
    const { service } = setup()
    const { projectId } = await service.registerProject(input())
    const before = await service.getProject(projectId)
    expect(before?.worktreeDir).toBe(join(resolve(join(WS, 'proj')), '.forge', 'worktrees'))
    const wt = join(WS_ROOT, 'reconfigured-wts')
    mkdirSync(wt, { recursive: true })
    const after = await service.updateProject(projectId, { worktreeDir: realpathSync(wt) })
    expect(after.worktreeDir).toBe(realpathSync(wt))
  })

  it('默认派生单一来源：defaultWorktreeDir = join(wsPath, .forge, worktrees)', async () => {
    expect(defaultWorktreeDir('C:\\ws\\proj')).toBe(join('C:\\ws\\proj', '.forge', 'worktrees'))
  })
})

// ── AC2 幂等命中 → 挂接不登记补偿（ownership 保护） ──

describe('AC2 幂等命中（canonical 命中既有）→ 挂接不登记补偿', () => {
  it('命中既有 → ②create 不执行，attachedToExisting=true，行挂既有 workspace_id', async () => {
    const { db, registry, service } = setup()
    const existing = registry.seed(join(WS, 'proj'))
    const result = await service.registerProject(input())
    expect(registry.createCalls).toEqual([])
    expect(result.attachedToExisting).toBe(true)
    expect(result.workspaceId).toBe(existing.id)
    const row = readRows(db)[0]
    expect(row?.workspace_id).toBe(existing.id)
    expect(row?.ws_path).toBe(existing.path)
  })

  it('canonical 等价拼写（.. 回折）仍命中挂接', async () => {
    const { registry, service } = setup()
    const existing = registry.seed(join(WS, 'proj'))
    const result = await service.registerProject(input({ workspaceDir: join(WS, 'proj', '..', 'proj') }))
    expect(result.attachedToExisting).toBe(true)
    expect(registry.createCalls).toEqual([])
    expect(result.workspaceId).toBe(existing.id)
  })

  it('挂接后 ③ 写入失败 → 不删既有工作区（ownership 保护：delete 零调用、零记账）', async () => {
    const { db, registry, service } = setup()
    const existing = registry.seed(join(WS, 'proj'))
    seedProjectRow(db, { id: 'stale', workspaceId: existing.id, wsPath: 'C:\\other' }) // workspace_id UNIQUE 冲突 → ③ 失败
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError)
    expect((err as ProjectWriteError).code).toBe('ERR_PROJECT_WRITE')
    expect((err as ProjectWriteError).data.compensated).toBeUndefined()
    expect(registry.deleteCalls).toEqual([]) // 既有工作区绝不被补偿删除
    expect(registry.records.has(existing.id)).toBe(true)
    expect(keyLogs(db)).toEqual([])
  })
})

// ── fix-27 重注册自愈/幂等（① 前防御：既有行在场 → 不新 INSERT，绝不撞 UNIQUE(ws_path)） ──

describe('fix-27 重注册自愈/幂等：悬空行自愈 / 健康行幂等（走查人 Z:\\learn 死锁场景）', () => {
  it('悬空行（引用 registry 无实体——fix-18 home 翻转遗留）→ recreate 自愈 + 幂等成功返回既有行', async () => {
    const { db, registry, service } = setup()
    const canonical = resolve(join(WS, 'proj'))
    seedProjectRow(db, { id: 'legacy', workspaceId: 'ws-gone', wsPath: canonical }) // 悬空引用占位
    const result = await service.registerProject(input())
    expect(result).toMatchObject({ projectId: 'legacy', attachedToExisting: true }) // 既有项目幂等返回
    expect(result.workspaceId).not.toBe('ws-gone') // 引用已修（幂等重建新实体）
    const rows = readRows(db)
    expect(rows).toHaveLength(1) // 不新 INSERT——原行 UPDATE 单向修引用
    expect(rows[0]).toMatchObject({ id: 'legacy', workspace_id: result.workspaceId, ws_path: canonical })
    expect(registry.records.get(result.workspaceId)?.path).toBe(canonical) // 幂等重建落地
    expect(registry.deleteCalls).toEqual([]) // 不登记补偿（挂接保护恒成立）
    expect(keyLogs(db)).toEqual([]) // recreated 成功路径不记（§交互三口径）
  })

  it('悬空行但 registry 按 path 找回既有实体 → relink 自愈（零 create）+ 幂等成功 + warn 单条记账', async () => {
    const { db, registry, service } = setup()
    const canonical = resolve(join(WS, 'proj'))
    const found = registry.seed(canonical) // path 在场、行引用却指向别的 id
    seedProjectRow(db, { id: 'legacy', workspaceId: 'ws-other', wsPath: canonical })
    const result = await service.registerProject(input())
    expect(result).toMatchObject({ projectId: 'legacy', workspaceId: found.id, attachedToExisting: true })
    expect(registry.createCalls).toEqual([]) // relink 路径零 create
    expect(readRows(db)[0]?.workspace_id).toBe(found.id)
    // relink 自动修复 = 关键一致性事件 → warn 单条（§交互三记名域②口径复用）
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ level: 'warn', scope: 'reconcile' })
  })

  it('健康行（registry 实体在场且 path 一致——正常重注册场景）→ 幂等成功零写零记账，不炸 UNIQUE', async () => {
    const { db, registry, service } = setup()
    const canonical = resolve(join(WS, 'proj'))
    const existing = registry.seed(canonical)
    seedProjectRow(db, { id: 'healthy', workspaceId: existing.id, wsPath: canonical })
    const before = readRows(db)[0]
    const result = await service.registerProject(input())
    expect(result).toEqual({ projectId: 'healthy', workspaceId: existing.id, attachedToExisting: true })
    expect(registry.createCalls).toEqual([])
    expect(registry.deleteCalls).toEqual([]) // 绝不删既有工作区
    const after = readRows(db)
    expect(after).toHaveLength(1)
    expect(after[0]?.updated_at).toBe(before?.updated_at) // 健康短路：零写
    expect(keyLogs(db)).toEqual([])
  })
})

// ── AC3 ③ 写入失败 → ④ 补偿删除 ──

describe('AC3 ③ 写入失败（模拟）→ ④ 补偿删除，dsh 零孤儿、目录日志保留', () => {
  it('新建路径 ③ 失败（INSERT 触发器 ABORT 注入）→ delete 补偿一次 + ProjectWriteError(compensated)', async () => {
    const { db, registry, service } = setup()
    const canonical = resolve(join(WS, 'proj'))
    installProjectInsertFailure(db) // fix-27：ws_path 冲突行已被自愈面消费——③ 失败注入载体改触发器
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError)
    const pwe = err as ProjectWriteError
    expect(pwe.code).toBe('ERR_PROJECT_WRITE')
    // 65e7a104 可见性钉：writeCause 经 data.writeError 过桥保真（桥序列化剥 cause 链——文本入 data）
    expect(String(pwe.data.writeError).length).toBeGreaterThan(0)
    expect(pwe.data.compensated).toEqual({
      workspaceId: expect.any(String) as string,
      reason: expect.stringContaining('写入失败') as string,
    })
    // ④ 补偿：本次新建工作区被删一次（registry 记录清空 = dsh 侧零孤儿）
    expect(registry.deleteCalls).toEqual([pwe.data.compensated?.workspaceId])
    expect(registry.list()).toEqual([])
    // 保目录保日志（G1 pin 4：delete 不触碰目录）——桩 dirs 模拟 dsh 侧目录留存
    expect(registry.dirs.has(canonical)).toBe(true)
    // 应用库零新增行（触发器拦截）+ 补偿成功不记关键日志（成功路径不记流水）
    expect(readRows(db)).toHaveLength(0)
    expect(keyLogs(db)).toEqual([])
  })
})

// ── AC4 补偿幂等：重复 registry.delete 为 no-op ──

describe('AC4 补偿幂等（重复 registry.delete 为 no-op）', () => {
  it('桩语义 pin：未知 id delete → false 且不抛（G1 pin 4）', async () => {
    const registry = new StubRegistry()
    await expect(registry.delete('unknown-id')).resolves.toBe(false)
    await expect(registry.delete('unknown-id')).resolves.toBe(false) // 重复 delete 仍 no-op
  })

  it('补偿删除返回 false（工作区已被清理）→ 仍视为补偿成功，不抛 ERR_COMPENSATION', async () => {
    const { db, registry, service } = setup()
    installProjectInsertFailure(db)
    registry.beforeDelete = (id) => registry.records.delete(id) // 并发清理在前 → 本次 delete 返回 false
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError) // 而非 CompensationError
    expect((err as ProjectWriteError).data.compensated).toBeDefined()
    expect(registry.deleteCalls).toHaveLength(1)
    expect(keyLogs(db)).toEqual([]) // no-op 补偿非失败事件，不记账
  })
})

// ── AC5 补偿失败 → app_key_logs 记账 + ERR_COMPENSATION ──

describe('AC5 补偿失败 → app_key_logs 记账（scope=compensation）+ 抛 ERR_COMPENSATION', () => {
  it('delete 抛错 → 单事件单条记账（结果入 data_json）+ CompensationError，孤儿留存不自动删', async () => {
    const { db, registry, service } = setup()
    const canonical = resolve(join(WS, 'proj'))
    installProjectInsertFailure(db)
    registry.failDelete = new Error('dsh storage down')
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(CompensationError)
    expect((err as CompensationError).code).toBe('ERR_COMPENSATION')
    // 单事件单条：仅补偿失败一条（③ 失败原因并入同条 data_json，不另记）
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ level: 'error', scope: 'compensation' })
    const data = JSON.parse(logs[0]?.data_json ?? '{}') as Record<string, unknown>
    expect(data.workspaceId).toBe((err as CompensationError).data.workspaceId)
    expect(data.wsPath).toBe(canonical)
    expect(data.writeError).toBeTruthy() // 触发原因（③ 写入失败）
    expect(data.deleteError).toBe('dsh storage down')
    expect(String(data.disposition)).toContain('不自动删') // 处置结果并入同条
    // 孤儿留存（dsh 侧记录未删，交启动对账提示）
    expect(registry.records.size).toBe(1)
    expect(readRows(db)).toHaveLength(0) // 触发器拦截 → 应用库零行
  })
})

// ── AC6 registry.create 失败 → ERR_WORKSPACE_CREATE 中止 ──

describe('AC6 registry.create 失败 → ERR_WORKSPACE_CREATE 中止，无补偿需要', () => {
  it('create 抛错 → 中止：无 delete、无落库、无记账、无 rename（fix-24 ② 排序免疫）', async () => {
    const { db, registry, rename, service } = setup()
    registry.failCreate = new Error('ENOTDIR: not a directory')
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(WorkspaceCreateError)
    expect((err as WorkspaceCreateError).code).toBe('ERR_WORKSPACE_CREATE')
    expect((err as WorkspaceCreateError).data.wsPath).toBe(input().workspaceDir)
    expect(registry.deleteCalls).toEqual([]) // 无补偿需要
    expect(readRows(db)).toEqual([]) // 无落库
    expect(keyLogs(db)).toEqual([]) // 无记账
    expect(rename.calls).toEqual([]) // fix-24 ②：② 失败径 rename 未发生（零残留）
  })
})

// ── fix-24 ② 注册时 workspace 标题对齐项目名（官方 workspace/rename 调用形状） ──

describe('fix-24 ② 注册时标题对齐：新建/挂接/自愈三径收口 + fail-soft + 补偿链零 rename 残留', () => {
  it('新建路径全链成功 → rename({workspaceId, title=name}) 恰一调用（title 跟项目名不跟目录名）', async () => {
    const { db, registry, rename, service } = setup()
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(false)
    expect(registry.records.has(result.workspaceId)).toBe(true)
    expect(rename.calls).toEqual([{ workspaceId: result.workspaceId, title: 'proj' }]) // 调用形状
    expect(readRows(db)[0]?.name).toBe('proj') // 行 name 与 title 同源
  })

  it('挂接既有路径（① 预检命中 dsh 既有工作区）→ 同对齐（attachedToExisting=true 时 rename 仍发生）', async () => {
    const { rename, registry, service } = setup()
    registry.seed(join(WS, 'proj')) // dsh 侧既有（canonical path 命中）
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(true)
    expect(rename.calls).toEqual([{ workspaceId: result.workspaceId, title: 'proj' }])
  })

  it('重注册幂等（fix-27 自愈路径）→ rename 以既有行 name 对齐（input.name 对既有行不生效；存量项目重注册即愈）', async () => {
    const { db, rename, registry, service } = setup()
    const existing = registry.seed(join(WS, 'proj'))
    seedProjectRow(db, { id: 'legacy-row', workspaceId: existing.id, wsPath: existing.path }) // 存量行 name=id
    const result = await service.registerProject(input({ workspaceDir: join(WS, 'proj') }))
    expect(result.projectId).toBe('legacy-row') // 幂等复用既有行
    expect(rename.calls).toEqual([{ workspaceId: existing.id, title: 'legacy-row' }]) // title 跟行不跟输入
  })

  it('同项目重注册不炸（幂等可重入）：官方 rename 等值跳过由官方面承接——本链每次注册恰一调用', async () => {
    const { rename, service } = setup()
    const first = await service.registerProject(input())
    const second = await service.registerProject(input()) // 重注册 → 自愈路径幂等成功
    expect(second.projectId).toBe(first.projectId) // 幂等复用
    expect(rename.calls).toHaveLength(2) // 每次注册各恰一；等值幂等（零写）归官方命令语义
    expect(rename.calls[0]).toEqual(rename.calls[1])
  })

  it('rename 失败（name-conflict 模拟）→ fail-soft：注册仍成功、无重试、行不受影响', async () => {
    const { db, rename, service } = setup()
    rename.failRename = new Error("Workspace name 'proj' is already in use")
    const result = await service.registerProject(input())
    expect(result.projectId).toBeTypeOf('string') // 注册不受对齐失败拖垮
    expect(rename.calls).toHaveLength(1) // 无重试
    expect(readRows(db)).toHaveLength(1) // 行已落定
  })

  it('③ 写入失败（补偿路径）→ rename 零调用（补偿链 rename 零残留——排序免疫：rename 仅在 ③ 落定后执行）', async () => {
    const { db, rename, service } = setup()
    installProjectInsertFailure(db)
    const err: unknown = await service.registerProject(input()).catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError)
    expect(rename.calls).toEqual([]) // 失败径 rename 未发生——补偿链无需 rename 回滚
  })
})

// ── fix-30 拼写变体归一：盘符大小写/尾分隔符/…回折/symlink 击穿面收口 ──
// 缺陷形态（修复前）：BINARY 预检/自愈查询未命中变体 → dsh（按 canonical）返回既有实体
// 而误判「本次新建」→ ③ 撞 UNIQUE(ws_path) 或 ④ 把流程前就存在的健康工作区补偿删除。

/** 大小写翻转（非字母不变）——盘符/段大小写变体生成器 */
const flipCase = (s: string): string =>
  s
    .split('')
    .map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()))
    .join('')

describe('fix-30 拼写变体注册：幂等 / 零身份 churn / 既有实体绝不被补偿删除', () => {
  it('已注册后以盘符大小写+尾分隔符变体再注册（真实目录）→ 幂等成功：项目/工作区 id 不变、零 create、零补偿删除', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-fix30-case-'))
    try {
      const { db, registry, service } = setup()
      const reg = { workspaceDir: root, name: 'learn', forgeDir: join(root, '.forge') }
      const first = await service.registerProject(reg)
      expect(first.attachedToExisting).toBe(false)
      const variant = flipCase(root) + '\\'
      const second = await service.registerProject({
        ...reg,
        workspaceDir: variant,
        forgeDir: join(variant, '.forge'),
      })
      expect(second).toEqual({ projectId: first.projectId, workspaceId: first.workspaceId, attachedToExisting: true })
      expect(registry.createCalls).toEqual([root]) // 变体径零 create——归一键在 ①/自愈面命中
      expect(registry.deleteCalls).toEqual([]) // 绝无补偿删除
      expect(registry.list()).toHaveLength(1) // dsh 侧零身份 churn（id 稳定）
      expect(registry.list()[0]?.id).toBe(first.workspaceId)
      expect(readRows(db)).toHaveLength(1) // 应用侧零身份 churn（不新 INSERT）
      expect(keyLogs(db)).toEqual([]) // 健康短路零记账
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('大小写+尾分隔符变体（无盘面依赖）→ 自愈查询归一键命中：幂等成功、零补偿', async () => {
    const { db, registry, service } = setup()
    const canonical = join(WS, 'learn') // 不存在路径——realpath fail-soft 回退原拼写（边界口径）
    const existing = registry.seed(canonical)
    seedProjectRow(db, { id: 'row-learn', workspaceId: existing.id, wsPath: canonical })
    const result = await service.registerProject(input({ workspaceDir: `${flipCase(canonical)}\\` }))
    expect(result).toEqual({ projectId: 'row-learn', workspaceId: existing.id, attachedToExisting: true })
    expect(registry.createCalls).toEqual([])
    expect(registry.deleteCalls).toEqual([])
    expect(readRows(db)).toHaveLength(1) // 幂等：不新 INSERT（id 稳定）
    expect(keyLogs(db)).toEqual([]) // 健康引用短路——零写零记账
  })

  it('结构判据：变体径穿透预检但 ② 返回既有实体 → attachedToExisting=true，③ 失败绝不补偿删除既有', async () => {
    const { db, registry, service } = setup()
    const canonical = join(WS, 'learn')
    const existing = registry.seed(canonical)
    installProjectInsertFailure(db) // ③ 恒失败（触发器）——修复前缺陷形态即在此径把既有工作区 delete
    const err: unknown = await service
      .registerProject(input({ workspaceDir: `${canonical}\\sub\\..` })) // 归一键不可折叠 '..'（lexical 折叠对 symlink 父级不安全）——穿透面载体
      .catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError)
    expect((err as ProjectWriteError).data.compensated).toBeUndefined()
    expect(registry.deleteCalls).toEqual([]) // id 快照差集判「本次新建」——既有实体绝不被补偿删除
    expect(registry.records.has(existing.id)).toBe(true)
    expect(readRows(db)).toHaveLength(0) // 触发器拦截零行
  })

  it('兜底①：变体径穿透预检且 ③ 撞 UNIQUE(ws_path) → 重入自愈幂等成功（无补偿删除、无错误上抛）', async () => {
    const { db, registry, rename, service } = setup()
    const canonical = join(WS, 'learn')
    const existing = registry.seed(canonical)
    seedProjectRow(db, { id: 'row-learn', workspaceId: 'ws-gone', wsPath: canonical }) // 悬空引用行（撞键载体）
    const result = await service.registerProject(input({ workspaceDir: `${canonical}\\sub\\..` }))
    expect(result).toEqual({ projectId: 'row-learn', workspaceId: existing.id, attachedToExisting: true })
    expect(rename.calls).toEqual([{ workspaceId: existing.id, title: 'row-learn' }]) // 确经 attachExistingRow 自愈径（title 跟行不跟输入）
    expect(registry.deleteCalls).toEqual([]) // 撞 UNIQUE 不进补偿——既有工作区存活
    expect(registry.records.has(existing.id)).toBe(true)
    expect(readRows(db)).toHaveLength(1) // 不新 INSERT——原行 UPDATE 单向修引用（relink）
    expect(readRows(db)[0]?.workspace_id).toBe(existing.id)
  })

  it('symlink/junction 变体再注册（可行平台）→ realpath 展开收敛既有：幂等、零补偿删除', async (ctx) => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-fix30-sym-'))
    const link = `${root}-link`
    try {
      symlinkSync(root, link, process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      rmSync(root, { recursive: true, force: true })
      ctx.skip() // 平台/权限不可建 symlink——任务文件「可行平台」口径
      return
    }
    try {
      const { db, registry, service } = setup()
      const reg = { workspaceDir: root, name: 'sym', forgeDir: join(root, '.forge') }
      const first = await service.registerProject(reg)
      const second = await service.registerProject({
        ...reg,
        workspaceDir: link,
        forgeDir: join(link, '.forge'),
      })
      expect(second).toEqual({ projectId: first.projectId, workspaceId: first.workspaceId, attachedToExisting: true })
      expect(registry.deleteCalls).toEqual([])
      expect(registry.list()).toHaveLength(1)
      expect(readRows(db)).toHaveLength(1)
    } finally {
      rmSync(link, { recursive: true, force: true })
      rmSync(root, { recursive: true, force: true })
    }
  })
})

// ── fix-33 ⑪⑫⑬ 加固批次（rename 联动 / 自愈降级记账 / 对账记账防护） ──

describe('fix-33 ⑪ updateProject name patch 联动 workspace 标题对齐', () => {
  it('name patch 成功 → fire-and-forget rename({workspaceId, title=新名})——chip/账本跟项目名（fix-24 注记耦合收口）', async () => {
    const { rename, service } = setup()
    const reg = await service.registerProject(input())
    await service.updateProject(reg.projectId, { name: 'renamed' })
    expect(rename.calls).toEqual([
      { workspaceId: reg.workspaceId, title: 'proj' }, // 注册链末位对齐
      { workspaceId: reg.workspaceId, title: 'renamed' }, // fix-33 ⑪：改名联动
    ])
  })

  it('archived-only patch → 零 rename（展示名未变不折腾）；空 patch 同径', async () => {
    const { rename, service } = setup()
    const reg = await service.registerProject(input())
    await service.updateProject(reg.projectId, { archived: true })
    await service.updateProject(reg.projectId, {})
    expect(rename.calls).toEqual([{ workspaceId: reg.workspaceId, title: 'proj' }]) // 仅注册一次
  })

  it('rename 失败（name-conflict 模拟）→ fail-soft：更新仍成功返回、无重试', async () => {
    const { db, rename, service } = setup()
    const reg = await service.registerProject(input())
    rename.failRename = new Error("Workspace name 'renamed' is already in use")
    const updated = await service.updateProject(reg.projectId, { name: 'renamed' })
    expect(updated.name).toBe('renamed') // 行已更新——对齐是展示面增益不拖垮更新面
    expect(readRows(db)[0]?.name).toBe('renamed')
    expect(rename.calls).toHaveLength(2) // 注册 1 + 改名联动 1，无重试
  })
})

describe('fix-33 ⑫ attachExistingRow 自愈失败降级记账（现场可追溯）', () => {
  it('自愈链失败（悬空引用 + create 不可用）→ warn/reconcile 单条记账后降级现行链（原静默零记账）', async () => {
    const { db, registry, service } = setup()
    const canonical = join(WS, 'learn')
    seedProjectRow(db, { id: 'row-x', workspaceId: 'ws-gone', wsPath: canonical }) // 悬空引用 → 自愈径进 reconcileProjectRef
    registry.failCreate = new Error('dsh create down') // 找不回 → create 重建失败 → 自愈链抛
    const err: unknown = await service.registerProject(input({ workspaceDir: canonical })).catch((e) => e)
    // 降级现行链：① list 命中不了（无此路径）→ ② create 仍失败 → WorkspaceCreateError（错误面由现行链承接）
    expect(err).toBeInstanceOf(WorkspaceCreateError)
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ level: 'warn', scope: 'reconcile' })
    expect(logs[0]?.message).toContain('自愈面失败')
    expect(logs[0]?.message).toContain(canonical)
  })

  it('无既有行（正常首注册）→ 零记账（自愈未参与不记流水）', async () => {
    const { db, service } = setup()
    await service.registerProject(input())
    expect(keyLogs(db)).toEqual([])
  })
})

describe('fix-33 ⑬ 对账记账防护（记账抛错不截断本轮剩余行）', () => {
  it('逐项 catch 内 recordKeyLog 抛错（app_key_logs 损坏）→ 吞掉并继续对账剩余行', async () => {
    const { db, registry, service } = setup()
    const ok = registry.seed(join(WS, 'repair-ok'))
    // 行序：失败行在前（id 序）——记账被吞后第二行必须仍被修复（原样上抛 = 本轮截断）
    seedProjectRow(db, { id: 'a-bad', workspaceId: 'ws-x', wsPath: join(WS, 'missing') })
    seedProjectRow(db, { id: 'b-ok', workspaceId: ok.id, wsPath: ok.path })
    db.exec(`CREATE TRIGGER fail_projects_delete BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT, 'delete down'); END`) // a-bad 删行失败 → 逐项 catch 走记账
    db.exec('DROP TABLE app_key_logs') // 记账面本身损坏 → recordKeyLog 抛

    const report = await service.reconcileAtStartup() // 不 reject 即达成（外层整体降级兜底）

    expect(report.repaired).toEqual([]) // a-bad 失败不入清单（b-ok 健康短路零修复）
    expect(readRows(db).find((r) => r.id === 'b-ok')?.workspace_id).toBe(ok.id) // 剩余行照常对账
    // a-bad 行保留、引用未动（删行失败语义 = 单项降级跳过）
    expect(readRows(db).find((r) => r.id === 'a-bad')?.workspace_id).toBe('ws-x')
  })
})

// ── fix-39 注册链目录自愈：新建径两目录缺则建；挂接/自愈径零盘副作用（Hard Rule） ──
// 1.15：知识目录建面随 knowledge_dir 列退役迁 knowledge 插件注册径（本域不再建）。

describe('fix-39 注册链目录自愈（② 前置步）', () => {
  it('新建径：全新空工作区（无 .forge）注册 → 成功且目录落盘（验收①）', async () => {
    const { service } = setup()
    const ws = join(WS_ROOT, 'fresh-ws') // 全新空目录——两目录均不存在
    const result = await service.registerProject({
      workspaceDir: ws,
      name: 'fresh',
      forgeDir: join(ws, '.forge'),
    })
    expect(result.attachedToExisting).toBe(false)
    expect(existsSync(ws)).toBe(true)
    expect(existsSync(join(ws, '.forge'))).toBe(true)
  })

  it('直输多级缺失路径 → 注册成功，目录递归创建（验收②：D:\\a\\b\\c\\.forge 同构面）', async () => {
    const { service } = setup()
    const ws = join(WS_ROOT, 'deep-ws')
    const deepDir = join(WS_ROOT, 'deep-ws', 'a', 'b', 'c', '.forge') // 多级缺失
    const result = await service.registerProject({
      workspaceDir: ws,
      name: 'deep',
      forgeDir: deepDir,
    })
    expect(result.attachedToExisting).toBe(false)
    expect(existsSync(deepDir)).toBe(true) // 递归建齐
  })

  it('workspaceDir 选定后被删再注册 → 注册成功（目录自愈）而非 ERR_WORKSPACE_CREATE（验收④）', async () => {
    const { service } = setup()
    const ws = join(WS_ROOT, 'racy-ws')
    mkdirSync(ws) // 模拟浏览器/原生选取器选定时刻在场
    rmSync(ws, { recursive: true, force: true }) // 选定后被删（竞态窗口）——修复前 ② realpath 门必炸
    const result = await service.registerProject({
      workspaceDir: ws,
      name: 'racy',
      forgeDir: join(ws, '.forge'),
    })
    expect(result.attachedToExisting).toBe(false)
    expect(existsSync(ws)).toBe(true) // 自愈重建
  })

  it('挂接径（① 预检命中 dsh 既有）零建目录：.forge 缺失不落盘（Hard Rule）', async () => {
    const { registry, service } = setup()
    const ws = join(WS_ROOT, 'attach-ws')
    registry.seed(ws) // dsh 侧既有 → ① 命中（挂接径）
    const result = await service.registerProject({
      workspaceDir: ws,
      name: 'attach',
      forgeDir: join(ws, '.forge'),
    })
    expect(result.attachedToExisting).toBe(true)
    expect(existsSync(ws)).toBe(false) // 挂接径零 mkdir——工作区目录亦不建
    expect(existsSync(join(ws, '.forge'))).toBe(false)
  })

  it('自愈径（attachExistingRow 既有行幂等重注册）零建目录（Hard Rule：幂等语义不破）', async () => {
    const { db, registry, service } = setup()
    const ws = join(WS_ROOT, 'reattach-ws')
    const existing = registry.seed(ws)
    seedProjectRow(db, { id: 'row-39', workspaceId: existing.id, wsPath: ws }) // 既有行在场
    const result = await service.registerProject({
      workspaceDir: ws,
      name: 'reattach',
      forgeDir: join(ws, '.forge'),
    })
    expect(result).toMatchObject({ projectId: 'row-39', attachedToExisting: true })
    expect(existsSync(ws)).toBe(false) // 自愈径零 mkdir
    expect(existsSync(join(ws, '.forge'))).toBe(false)
  })

  it('workspaceDir 建失败（路径为普通文件）→ WorkspaceCreateError（现行六码面承接；② 未启动无补偿）', async () => {
    const { db, registry, service } = setup()
    const fileWs = join(WS_ROOT, 'ws-as-file')
    writeFileSync(fileWs, '占位文件', 'utf8') // mkdir recursive 对在场文件抛 EEXIST
    const err: unknown = await service
      .registerProject({
        workspaceDir: fileWs,
        name: 'x',
        forgeDir: join(WS_ROOT, 'f-forge'),
      })
      .catch((e) => e)
    expect(err).toBeInstanceOf(WorkspaceCreateError)
    expect((err as WorkspaceCreateError).code).toBe('ERR_WORKSPACE_CREATE')
    expect((err as WorkspaceCreateError).data.wsPath).toBe(fileWs)
    expect(registry.createCalls).toEqual([]) // ② 前中止——dsh 侧零副作用
    expect(readRows(db)).toEqual([])
  })

  it('forgeDir 空串（未指定）→ 注册全跳成功（65e7a104 真因钉：空串不进 mkdirSync）', async () => {
    const { db, registry, service } = setup()
    const r = await service.registerProject({
      workspaceDir: join(WS_ROOT, 'ws-empty-forge'),
      name: 'ef',
      forgeDir: '',
    })
    expect(r.attachedToExisting).toBe(false)
    expect(registry.createCalls).toHaveLength(1) // ② 正常执行——空串 forgeDir 不再前置炸
    expect(readRows(db)).toHaveLength(1) // ③ 写入成功
  })

  it('forgeDir 建失败（父级为普通文件）→ ProjectWriteError 前置（建失败沿现行六码面，不扩码）', async () => {
    const { db, registry, service } = setup()
    const parentFile = join(WS_ROOT, 'forge-parent-file')
    writeFileSync(parentFile, '占位文件', 'utf8')
    const err: unknown = await service
      .registerProject({
        workspaceDir: join(WS_ROOT, 'forge-fail-ws'),
        name: 'x',
        forgeDir: join(parentFile, 'sub', '.forge'), // 父级为文件 → mkdir ENOTDIR
      })
      .catch((e) => e)
    expect(err).toBeInstanceOf(ProjectWriteError)
    const pwe = err as ProjectWriteError
    expect(pwe.code).toBe('ERR_PROJECT_WRITE')
    // 65e7a104 可见性钉：stage 判别标记 + writeError 进 data（过桥保真——现场直接可诊断）
    expect(pwe.data.stage).toBe('dirs-ensure')
    expect(String(pwe.data.writeError).length).toBeGreaterThan(0)
    expect(pwe.message).toContain('注册目录落盘失败')
    expect(pwe.message).not.toContain('应用库 projects 行写入失败')
    expect(registry.createCalls).toEqual([]) // ② 前置失败——dsh 侧零副作用、零补偿需要
    expect(readRows(db)).toEqual([])
  })
})

// ── 1.4 M2 面：tasksHome + onRegistered 协作者注入（碰撞复检 + 动词——Interface 5） ──

/** M2 测试库根（每用例独占——同主体目录布景载体） */
const m2Homes: string[] = []
afterAll(() => {
  for (const h of m2Homes) rmSync(h, { recursive: true, force: true })
})
const m2TasksHome = (): string => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-forge-m2-home-'))
  m2Homes.push(home)
  return home
}

/** setup 变体：deps 增 tasksHome + onRegistered 记录协作者（缺省记录；可注入失败协作者） */
function setupM2(o: { onRegistered?: (project: RegisteredProject) => void } = {}) {
  const db = openDatabase(dbPath())
  dbs.push(db)
  const registry = new StubRegistry()
  const rename = new StubRename()
  const tasksHome = m2TasksHome()
  const onRegisteredCalls: RegisteredProject[] = []
  const service = createProjectService({
    db,
    registry,
    rename,
    tasksHome,
    onRegistered:
      o.onRegistered ??
      ((project) => {
        onRegisteredCalls.push(project)
      }),
  } satisfies ProjectServiceDeps)
  return { db, registry, rename, tasksHome, service, onRegisteredCalls }
}

describe('1.4 注册碰撞三态（tasksHome 注入 → ① 预检前复检；Hard Rule：中央行落库之前拒绝、拒绝注册零副作用）', () => {
  it('正常新建：库根空 → 复检放行，注册成功（三态之 F 分支）', async () => {
    const { db, service } = setupM2()
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(false)
    expect(readRows(db)).toHaveLength(1)
  })

  it('疑似移动：同主体异 hash8 目录在场 → SuspectedMoveError；零副作用（无中央行/无 ② create/无目录确保/无 rename/无记账/协作者不触发）', async () => {
    const { db, registry, rename, tasksHome, service, onRegisteredCalls } = setupM2()
    const wsDir = join(WS, 'moved')
    // 复检口径 = canonicalizeDir 后拼写（目录未建 → realpath fail-soft 回退原拼写——确定态）
    mkdirSync(join(tasksHome, `${deriveDirName(wsDir).split('@')[0]}@deadbeef`))
    const err: unknown = await service.registerProject(input({ workspaceDir: wsDir })).catch((e) => e)
    expect(err).toBeInstanceOf(SuspectedMoveError)
    const typed = err as SuspectedMoveError
    expect(typed.code).toBe('ERR_SUSPECTED_MOVE')
    expect(typed.data.existingDir).toBe(join(tasksHome, `${deriveDirName(wsDir).split('@')[0]}@deadbeef`))
    expect(typed.data.derivedDir).toBe(join(tasksHome, deriveDirName(wsDir)))
    expect(typed.data.guidance).toContain(typed.data.existingDir) // data 带手工指引（删孤儿目录或改回原名）
    // 拒绝注册零副作用：② 未启动（dsh 零变更）、目录确保未启动（三目录均未落盘）、中央行未落库
    expect(registry.createCalls).toEqual([])
    expect(existsSync(wsDir)).toBe(false)
    expect(existsSync(join(WS, 'moved', '.forge'))).toBe(false)
    expect(existsSync(join(WS, 'moved', '.knowledge'))).toBe(false)
    expect(readRows(db)).toEqual([])
    expect(rename.calls).toEqual([])
    expect(keyLogs(db)).toEqual([])
    expect(onRegisteredCalls).toEqual([])
  })

  it('目标目录在场而中央行缺席（§6-33 兜底：hash 自身碰撞/中央库重置遗留孤儿）→ SuspectedMoveError（existingDir=derivedDir）', async () => {
    const { db, registry, tasksHome, service } = setupM2()
    const wsDir = join(WS, 'orphan-occupied')
    mkdirSync(join(tasksHome, deriveDirName(wsDir))) // 恰为本次推导目录（hash 一致）
    const err: unknown = await service.registerProject(input({ workspaceDir: wsDir })).catch((e) => e)
    expect(err).toBeInstanceOf(SuspectedMoveError)
    const typed = err as SuspectedMoveError
    expect(typed.data.existingDir).toBe(typed.data.derivedDir)
    expect(typed.data.derivedDir).toBe(join(tasksHome, deriveDirName(wsDir)))
    expect(registry.createCalls).toEqual([]) // 零副作用同上
    expect(readRows(db)).toEqual([])
  })

  it('幂等复用：已注册 + 目标目录在场（库已建形态）再注册 → attachExisting 幂等成功（E 分支：中央 ws_path 精确确认），零 SuspectedMove、协作者不再触发', async () => {
    const { db, tasksHome, service, onRegisteredCalls } = setupM2()
    const wsDir = join(WS, 'proj')
    const first = await service.registerProject(input()) // 首注册：目录确保 → realpath 可达
    expect(onRegisteredCalls).toHaveLength(1)
    // 模拟 3.4 装配后 store 建库形态：目标目录落盘（hash 一致——realpath 真值拼写）
    mkdirSync(join(tasksHome, deriveDirName(realpathSync(wsDir))), { recursive: true })
    const second = await service.registerProject(input())
    expect(second.attachedToExisting).toBe(true)
    expect(second.projectId).toBe(first.projectId)
    expect(readRows(db)).toHaveLength(1) // 无新行、无 UNIQUE 撞击
    expect(onRegisteredCalls).toHaveLength(1) // 幂等径不触发协作者（AC3）
  })

  it('present 态 + dsh registry 持同路径实体（应用侧行缺席 = 挂接可达前置）→ 复检放行走 ① 挂接分支（fix：复检不再截断挂接——e2e idem-a 回归收口）', async () => {
    const { db, registry, tasksHome, service, rename } = setupM2()
    const wsDir = join(WS, 'attach-present')
    registry.seed(wsDir) // dsh 中央实体在场（对应 e2e：应用侧行活删、registry 保留）
    mkdirSync(join(tasksHome, deriveDirName(wsDir))) // 任务库目录在场且 hash 一致（present 态）
    const result = await service.registerProject(input({ workspaceDir: wsDir }))
    expect(result.attachedToExisting, '① 预检命中 = 挂接分支（attachedToExisting=true）').toBe(true)
    expect(readRows(db), '挂接登记恰一行').toHaveLength(1)
    expect(rename.calls, '挂接径标题对齐照常（fix-24 ②）').toHaveLength(1)
  })

  it('tasksHome 未注入（P1 装配面）→ 复检降级缺席：同主体异 hash8 在场仍注册成功（P1 五法行为零变化）', async () => {
    const { db, service } = setup() // P1 deps：无 tasksHome
    const tasksHome = m2TasksHome()
    const wsDir = join(WS, 'p1-degrade')
    mkdirSync(join(tasksHome, `${deriveDirName(wsDir).split('@')[0]}@deadbeef`))
    const result = await service.registerProject(input({ workspaceDir: wsDir }))
    expect(result.attachedToExisting).toBe(false)
    expect(readRows(db)).toHaveLength(1)
  })
})

describe('1.4 onRegistered 协作者（仅新建径触发 = 中央新行落定；fail-soft 永不抛断注册）', () => {
  it('新建径全链成功 → 恰一调用：{projectId, workspaceId, wsPath=canonical 落库口径, forgeDir, name}', async () => {
    const { service, onRegisteredCalls } = setupM2()
    const result = await service.registerProject(input())
    expect(onRegisteredCalls).toHaveLength(1)
    expect(onRegisteredCalls[0]).toEqual({
      projectId: result.projectId,
      workspaceId: result.workspaceId,
      wsPath: resolve(join(WS, 'proj')), // 与中央行 ws_path 同口径（registry canonical）
      forgeDir: join(WS, 'proj', '.forge'),
      name: 'proj',
    })
  })

  it('① 预检命中既有 dsh 工作区（中央新行）→ 同触发（新建径 = 中央新行落定，非 ② create 独占）', async () => {
    const { registry, service, onRegisteredCalls } = setupM2()
    const existing = registry.seed(join(WS, 'proj'))
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(true)
    expect(onRegisteredCalls).toHaveLength(1)
    expect(onRegisteredCalls[0]?.workspaceId).toBe(existing.id)
  })

  it('attachExisting 幂等径（中央行在场）→ 不触发（库在场确认/缺席补建归 store 惰性首开——与存量首开同构）', async () => {
    const { service, onRegisteredCalls } = setupM2()
    await service.registerProject(input())
    await service.registerProject(input()) // 重注册 → attachExistingRow 幂等返回
    expect(onRegisteredCalls).toHaveLength(1)
  })

  it('协作者抛错（建库/扫描失败模拟）→ fail-soft：注册仍成功返回 + console.warn 单条降级（与开库失败同语义——记账隔离态归闭包自身）', async () => {
    const boom = new Error('openDatabase 建库失败模拟')
    const { db, service } = setupM2({
      onRegistered: () => {
        throw boom
      },
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await service.registerProject(input())
      expect(result.attachedToExisting).toBe(false) // 注册整体不受阻（AC4）
      expect(readRows(db)).toHaveLength(1)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]?.[0]).toContain('注册协作者失败')
    } finally {
      warn.mockRestore()
    }
  })
})

describe('1.4 deriveTaskStoreDir 动词（Interface 5 表单预检位——纯读；与注册闭包同基准单源）', () => {
  it('常规 → { dir } = {tasksHome}/{flatten}@{hash8}（G1-12 布局；与注册闭包推导同源）', async () => {
    const { tasksHome, service } = setupM2()
    const wsDir = join(WS, 'proj') // 未建 → canonicalizeDir fail-soft 回退原拼写（确定态）
    const result = await service.deriveTaskStoreDir({ workspaceDir: wsDir })
    expect(result.dir).toBe(join(tasksHome, deriveDirName(wsDir)))
  })

  it('推导目录已存在且与推导结果逐字相同（present 态）→ 幂等复用候选放行返回 dir（fix：不再误抛 ERR_SUSPECTED_MOVE——中央确认归注册闭包）', async () => {
    const { tasksHome, service } = setupM2()
    const wsDir = join(WS, 'proj')
    mkdirSync(join(tasksHome, deriveDirName(wsDir)), { recursive: true }) // 恰为本次推导目录（hash 一致）
    const result = await service.deriveTaskStoreDir({ workspaceDir: wsDir })
    expect(result.dir).toBe(join(tasksHome, deriveDirName(wsDir)))
  })

  it('疑似移动布局 → SuspectedMoveError（表单预检位提前拦截——data 带手工指引留场文案）', async () => {
    const { tasksHome, service } = setupM2()
    const wsDir = join(WS, 'preview-move')
    mkdirSync(join(tasksHome, `${deriveDirName(wsDir).split('@')[0]}@feedface`))
    const err: unknown = await service.deriveTaskStoreDir({ workspaceDir: wsDir }).catch((e) => e)
    expect(err).toBeInstanceOf(SuspectedMoveError)
    expect((err as SuspectedMoveError).data.existingDir).toBe(join(tasksHome, `${deriveDirName(wsDir).split('@')[0]}@feedface`))
  })

  it('拼写变体输入 → realpath 收敛后与规范拼写同 dir（S10：hash8 输入 = canonical 串本机原样——单源一致）', async () => {
    const { service } = setupM2()
    mkdirSync(join(WS, 'proj'), { recursive: true }) // 真实目录 → realpath 可达（.. 回折折叠）
    const direct = await service.deriveTaskStoreDir({ workspaceDir: join(WS, 'proj') })
    const folded = await service.deriveTaskStoreDir({ workspaceDir: join(WS, 'proj', '..', 'proj') + '\\' })
    expect(folded.dir).toBe(direct.dir)
  })

  it('tasksHome 未注入（3.4 前装配面缺席）→ 配置缺口普通错误（非 typed 面——fail-loud 提示装配缝）', async () => {
    const { service } = setup() // P1 deps：无 tasksHome
    const err: unknown = await service.deriveTaskStoreDir({ workspaceDir: join(WS, 'proj') }).catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(SuspectedMoveError)
    expect((err as Error).message).toContain('tasksHome')
  })
})

// ── 1.5 集成层身份归并（common dir 锚 → 主项目行；插 attachExistingRow 之前） ──

/** git 身份探针桩：按锚声明仓库（path→锚映射 + 在场 worktree 清单 + origin 默认分支） */
class StubGitIdentity implements GitIdentityPort {
  fail?: Error
  private readonly pathAnchor = new Map<string, string>()
  private readonly repos = new Map<string, { worktrees: WorktreeEntry[]; origin: string | null }>()

  repo(
    anchor: string,
    o: { worktrees: WorktreeEntry[]; removed?: string[]; origin?: string | null },
  ): this {
    for (const e of [...o.worktrees, ...(o.removed ?? []).map((p) => ({ path: p, branch: null as string | null }))]) {
      this.pathAnchor.set(normalizeFsPath(e.path), anchor)
    }
    this.repos.set(anchor, { worktrees: o.worktrees, origin: o.origin ?? null })
    return this
  }

  async commonDirAnchor(dir: string): Promise<string | null> {
    if (this.fail !== undefined) throw this.fail
    return this.pathAnchor.get(normalizeFsPath(dir)) ?? null
  }

  async worktrees(dir: string): Promise<WorktreeEntry[] | null> {
    if (this.fail !== undefined) throw this.fail
    const anchor = this.pathAnchor.get(normalizeFsPath(dir))
    return anchor === undefined ? null : (this.repos.get(anchor)?.worktrees ?? null)
  }

  async originDefaultBranch(dir: string): Promise<string | null> {
    const anchor = this.pathAnchor.get(normalizeFsPath(dir))
    return anchor === undefined ? null : (this.repos.get(anchor)?.origin ?? null)
  }
}

const ROOT = resolve(join(WS, 'repo-root')) // 主 worktree（根）
const WTA = resolve(join(WS, 'wt-a')) // 附属 worktree
const ANCHOR = resolve(join(WS, '.git-common')) // 仓库锚（桩内任意恒同值）

describe('1.5 身份归并层（注册链 attachExistingRow 之前——同锚 worktree 解析主项目行）', () => {
  it('同锚 worktree 路径注册 → 解析主项目既有行：不新增行、不撞 UNIQUE(ws_path)、零 create（短路唯一行——根切分支不误判缺失）', async () => {
    const git = new StubGitIdentity().repo(ANCHOR, {
      worktrees: [
        { path: ROOT, branch: 'feat/x' }, // 根 worktree 已切非默认分支
        { path: WTA, branch: 'feat/a' },
      ],
    })
    const { db, registry, service } = setup(git)
    const existing = registry.seed(ROOT)
    seedProjectRow(db, { id: 'root', workspaceId: existing.id, wsPath: ROOT })
    const result = await service.registerProject(input({ workspaceDir: WTA }))
    expect(result).toEqual({ projectId: 'root', workspaceId: existing.id, attachedToExisting: true })
    expect(registry.createCalls).toEqual([]) // 归并挂接——零新建工作区
    expect(readRows(db)).toHaveLength(1) // 不新增行
    expect(keyLogs(db)).toEqual([]) // 成功归并零记账
  })

  it('存量双行归并：origin 默认分支检出行为主，未命中行提示并归档（archived=1），主行管线数据可见', async () => {
    const git = new StubGitIdentity().repo(ANCHOR, {
      worktrees: [
        { path: ROOT, branch: 'main' },
        { path: WTA, branch: 'feat/a' },
      ],
      origin: 'main',
    })
    const { db, registry, service } = setup(git)
    const rootWs = registry.seed(ROOT)
    const wtaWs = registry.seed(WTA)
    seedProjectRow(db, { id: 'root', workspaceId: rootWs.id, wsPath: ROOT, createdAt: '2026-01-01T00:00:00.000Z' })
    seedProjectRow(db, { id: 'wta', workspaceId: wtaWs.id, wsPath: WTA, createdAt: '2026-02-01T00:00:00.000Z' })
    // 经 wt-a 自身路径重注册（会命中既有 wt-a 行——归并层在 attachExistingRow 之前截住）
    const result = await service.registerProject(input({ workspaceDir: WTA }))
    expect(result).toEqual({ projectId: 'root', workspaceId: rootWs.id, attachedToExisting: true })
    const rows = readRows(db)
    expect(rows).toHaveLength(2) // 归档不删行
    expect(rows.find((r) => r.id === 'root')).toMatchObject({ archived: 0 })
    expect(rows.find((r) => r.id === 'wta')).toMatchObject({ archived: 1 })
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ level: 'warn', scope: 'reconcile' })
    expect(logs[0]?.message).toContain('归档')
  })

  it('主 worktree 缺失（主行不在 git worktree list）→ 弹明确记账 + 降级独立项目现行为（新行落库）', async () => {
    const git = new StubGitIdentity().repo(ANCHOR, {
      worktrees: [{ path: WTA, branch: 'feat/a' }],
      removed: [ROOT], // 根 worktree 已被删除/修剪
    })
    const { db, service } = setup(git)
    seedProjectRow(db, { id: 'root', workspaceId: 'ws-root', wsPath: ROOT })
    const result = await service.registerProject(input({ workspaceDir: WTA }))
    expect(result.projectId).not.toBe('root') // 降级：独立新项目
    expect(result.attachedToExisting).toBe(false)
    const rows = readRows(db)
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id === 'root')).toMatchObject({ archived: 0 }) // 降级不误归档
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]?.message).toContain('主 worktree 缺失')
    expect(logs[0]?.message).not.toContain('启动对账整体失败') // 显式识别，非泛化 error
  })

  it('非 git 路径（锚 null）→ 现行为独立项目；同仓库首注册（无同锚行）→ 现行为', async () => {
    const { db, registry, service } = setup(new StubGitIdentity()) // 桩空映射 = 全 null
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(false)
    expect(registry.createCalls).toEqual([input().workspaceDir])
    expect(readRows(db)).toHaveLength(1)

    const { db: db2, registry: reg2, service: svc2 } = setup(
      new StubGitIdentity().repo(ANCHOR, { worktrees: [{ path: WTA, branch: 'feat/a' }] }),
    )
    const r2 = await svc2.registerProject(input({ workspaceDir: WTA }))
    expect(r2.attachedToExisting).toBe(false) // 首注册无同锚行 → 既有链
    expect(readRows(db2)).toHaveLength(1)
    expect(reg2.createCalls).toHaveLength(1)
  })

  it('子模块 worktree（自锚 B ≠ 父仓锚 A）→ 归并到子模块项目而非父项目（无同锚行 → 现行为新行）', async () => {
    const subAnchor = resolve(join(WS, 'submodule/.git'))
    const sub = resolve(join(WS, 'submodule-wt'))
    const git = new StubGitIdentity()
      .repo(ANCHOR, { worktrees: [{ path: ROOT, branch: 'main' }], origin: 'main' })
      .repo(subAnchor, { worktrees: [{ path: sub, branch: 'main' }] })
    const { db, registry, service } = setup(git)
    const rootWs = registry.seed(ROOT)
    seedProjectRow(db, { id: 'root', workspaceId: rootWs.id, wsPath: ROOT })
    const result = await service.registerProject(input({ workspaceDir: sub }))
    expect(result.projectId).not.toBe('root') // 不归并进父项目
    expect(result.attachedToExisting).toBe(false)
    expect(readRows(db)).toHaveLength(2) // 子模块项目独立成行
  })

  it('归并层失败（探针抛错）→ warn 记账 + 降级现行链（注册不受阻）', async () => {
    const git = new StubGitIdentity()
    git.fail = new Error('git probe exploded')
    const { db, service } = setup(git)
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(false)
    const logs = keyLogs(db)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ level: 'warn', scope: 'reconcile' })
    expect(logs[0]?.message).toContain('身份归并层失败')
  })
})

// ── project-manual-order 1.1：listProjects 四键排序 + patch.sortOrders 批量写面 ──

/** setup 变体（onDiag 缝捕获——排序写面 emit 断言面） */
function setupWithDiag() {
  const db = openDatabase(dbPath())
  dbs.push(db)
  const registry = new StubRegistry()
  const rename = new StubRename()
  const diagCalls: Array<{ level: string; event: string; message: string; projectId?: string; projectCount?: number }> = []
  const service = createProjectService({
    db,
    registry,
    rename,
    onDiag: (p) => diagCalls.push(p),
  } satisfies ProjectServiceDeps)
  return { db, service, diagCalls }
}

/** 种入行集（created_at 可控——四键排序夹具；ws_path 随机错开不撞 UNIQUE） */
function seedN(db: Database.Database, rows: Array<{ id: string; createdAt?: string; sortOrder?: number }>): void {
  for (const r of rows) {
    seedProjectRow(db, { id: r.id, workspaceId: `ws-${r.id}`, wsPath: `Z:\\proj\\${r.id}`, createdAt: r.createdAt })
    if (r.sortOrder !== undefined) {
      db.prepare(`UPDATE projects SET sort_order = ? WHERE id = ?`).run(r.sortOrder, r.id)
    }
  }
}

const idsOf = (list: Array<{ id: string }>): string[] => list.map((p) => p.id)

describe('project-manual-order：listProjects 四键字典序（严格全序）', () => {
  it('混合 NULL/有值：已排序在前按 sort_order 升序，NULL 垫底组内按 created_at, id 注册序', async () => {
    const { db, service } = setup()
    seedN(db, [
      { id: 'n1', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 's2', createdAt: '2026-01-02T00:00:00.000Z', sortOrder: 2 },
      { id: 'n2', createdAt: '2025-12-01T00:00:00.000Z' },
      { id: 's1', createdAt: '2026-01-03T00:00:00.000Z', sortOrder: 1 },
    ])
    const list = await service.listProjects()
    expect(idsOf(list)).toEqual(['s1', 's2', 'n2', 'n1'])
    expect(list.map((p) => p.sortOrder)).toEqual([1, 2, undefined, undefined])
  })

  it('病态夹具：created_at 并列 + 同 order 值——由 id 终结排序，两次查询序完全一致（确定性）', async () => {
    const { db, service } = setup()
    const same = '2026-01-01T00:00:00.000Z'
    seedN(db, [
      { id: 'b', createdAt: same, sortOrder: 7 },
      { id: 'a', createdAt: same, sortOrder: 7 },
      { id: 'c', createdAt: same, sortOrder: 3 },
    ])
    const first = idsOf(await service.listProjects())
    const second = idsOf(await service.listProjects())
    expect(first).toEqual(['c', 'a', 'b']) // 同 order 由 id 终结；两次不抖动
    expect(second).toEqual(first)
  })

  it('零排序全 NULL：序 = created_at, id 注册序（存量布局零扰动）', async () => {
    const { db, service } = setup()
    seedN(db, [
      { id: 'late', createdAt: '2026-06-01T00:00:00.000Z' },
      { id: 'early', createdAt: '2026-01-01T00:00:00.000Z' },
    ])
    expect(idsOf(await service.listProjects())).toEqual(['early', 'late'])
  })
})

describe('project-manual-order：updateProject patch.sortOrders 批量写面', () => {
  it('单事务批量写全部行：写后 list 序 = 重编号序，sort_order 严格递增全部非 NULL', async () => {
    const { db, service } = setup()
    seedN(db, [
      { id: 'p1', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'p2', createdAt: '2026-01-02T00:00:00.000Z' },
      { id: 'p3', createdAt: '2026-01-03T00:00:00.000Z' },
    ])
    const updated = await service.updateProject('p1', { sortOrders: { p3: 1, p1: 2, p2: 3 } })
    expect(updated.id).toBe('p1')
    const list = await service.listProjects()
    expect(idsOf(list)).toEqual(['p3', 'p1', 'p2'])
    expect(list.map((p) => p.sortOrder)).toEqual([1, 2, 3])
    // 幂等：同 payload 重放结果一致
    await service.updateProject('p1', { sortOrders: { p3: 1, p1: 2, p2: 3 } })
    expect(idsOf(await service.listProjects())).toEqual(['p3', 'p1', 'p2'])
  })

  it('失败注入（UPDATE 触发器 ABORT）→ 事务回滚零写入 + warn 埋点', async () => {
    const { db, service, diagCalls } = setupWithDiag()
    seedN(db, [
      { id: 'p1', sortOrder: 1 },
      { id: 'p2', sortOrder: 2 },
    ])
    db.exec(
      `CREATE TRIGGER fail_sort_update BEFORE UPDATE ON projects BEGIN SELECT RAISE(ABORT, 'inject sort failure'); END`,
    )
    await expect(service.updateProject('p1', { sortOrders: { p1: 1, p2: 9 } })).rejects.toThrowError(/inject sort failure/)
    // p1 未被先行写坏（事务整体回滚）
    expect(
      db.prepare<unknown[], { sort_order: number }>(`SELECT sort_order FROM projects WHERE id = 'p2'`).get(),
    ).toEqual({ sort_order: 2 })
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'warn', event: 'project-sort', projectCount: 2 })
  })

  it('typed 拒绝面：缺项目 id / 空 map / 非法值——ERR_PROJECT_SORT_INVALID，零写入', async () => {
    const { db, service, diagCalls } = setupWithDiag()
    seedN(db, [{ id: 'p1', sortOrder: 1 }])
    // 缺项目 id
    await expect(service.updateProject('p1', { sortOrders: { p1: 1, ghost: 2 } })).rejects.toMatchObject({
      code: 'ERR_PROJECT_SORT_INVALID',
      name: 'ProjectSortOrderInvalidError',
      data: { missingProjectIds: ['ghost'] },
    })
    // 空 map
    await expect(service.updateProject('p1', { sortOrders: {} })).rejects.toMatchObject({
      code: 'ERR_PROJECT_SORT_INVALID',
    })
    // 非法值（非整数 / 非安全数值）
    await expect(service.updateProject('p1', { sortOrders: { p1: 1.5 } })).rejects.toMatchObject({
      code: 'ERR_PROJECT_SORT_INVALID',
      data: { invalidOrders: [{ projectId: 'p1', order: 1.5 }] },
    })
    await expect(service.updateProject('p1', { sortOrders: { p1: Number.NaN } })).rejects.toMatchObject({
      code: 'ERR_PROJECT_SORT_INVALID',
    })
    // 零写入 + 零成功埋点
    expect(
      db.prepare<unknown[], { sort_order: number }>(`SELECT sort_order FROM projects WHERE id = 'p1'`).get(),
    ).toEqual({ sort_order: 1 })
    expect(diagCalls).toHaveLength(0)
  })

  it('成功路径 emitDiag（project-sort info，projectCount=批量行数）；缝缺席 = 零 emit 不抛', async () => {
    const { db, service, diagCalls } = setupWithDiag()
    seedN(db, [
      { id: 'p1' },
      { id: 'p2' },
    ])
    await service.updateProject('p1', { sortOrders: { p1: 1, p2: 2 } })
    expect(diagCalls).toEqual([
      { level: 'info', event: 'project-sort', projectId: 'p1', projectCount: 2, message: expect.stringContaining('批量写成功') },
    ])
    // 缝缺席（默认 setup 无 onDiag）——不抛、写面照常
    const plain = setup()
    seedN(plain.db, [{ id: 'p1' }, { id: 'p2' }])
    await expect(plain.service.updateProject('p1', { sortOrders: { p1: 1, p2: 2 } })).resolves.toBeDefined()
  })
})

// ── diag-milestone-coverage：双失败径「记账失败」warn emit（嵌套 catch 补点——失败留痕全失时 diag 域不静默） ──

/** setup 变体（onDiag 缝捕获——双失败径 emit 断言面；可选 gitIdentity 注入归并层失败） */
function setupDiag(gitIdentity?: GitIdentityPort) {
  const db = openDatabase(dbPath())
  dbs.push(db)
  const registry = new StubRegistry()
  const rename = new StubRename()
  const diagCalls: Array<{ level: string; event: string; message: string }> = []
  const service = createProjectService({
    db,
    registry,
    rename,
    ...(gitIdentity !== undefined ? { gitIdentity } : {}),
    onDiag: (p) => diagCalls.push(p as { level: string; event: string; message: string }),
  } satisfies ProjectServiceDeps)
  return { db, registry, service, diagCalls }
}

describe('diag-milestone-coverage 双失败径：归并/自愈/对账失败且记账亦失败 → project-reconcile warn emit 不静默', () => {
  it('身份归并层失败 + 记账失败（app_key_logs 损坏）→ warn emit 双因俱载，降级现行链语义零变化', async () => {
    const git = new StubGitIdentity()
    git.fail = new Error('git probe exploded')
    const { db, service, diagCalls } = setupDiag(git)
    db.exec('DROP TABLE app_key_logs') // 记账面损坏 → 嵌套 catch 命中
    const result = await service.registerProject(input())
    expect(result.attachedToExisting).toBe(false) // 降级现行链（归并放弃）
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'warn', event: 'project-reconcile' })
    expect(diagCalls[0]?.message).toContain('身份归并层失败记账降级')
    expect(diagCalls[0]?.message).toContain('git probe exploded') // 归并失败原因
    expect(diagCalls[0]?.message).toContain('记账失败') // 记账失败原因段
  })

  it('重注册自愈面失败 + 记账失败 → warn emit 后仍走现行链（错误面由 WorkspaceCreateError 承接，语义零变化）', async () => {
    const { db, registry, service, diagCalls } = setupDiag()
    const canonical = join(WS, 'learn')
    seedProjectRow(db, { id: 'row-x', workspaceId: 'ws-gone', wsPath: canonical }) // 悬空引用 → 自愈径
    registry.failCreate = new Error('dsh create down') // 找不回 → recreate 失败 → 自愈链抛
    db.exec('DROP TABLE app_key_logs')
    const err: unknown = await service.registerProject(input({ workspaceDir: canonical })).catch((e) => e)
    expect(err).toBeInstanceOf(WorkspaceCreateError) // 降级现行链承接不变
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'warn', event: 'project-reconcile' })
    expect(diagCalls[0]?.message).toContain('重注册自愈面失败记账降级')
    expect(diagCalls[0]?.message).toContain('dsh create down')
  })

  it('启动对账整体失败 + 记账失败 → warn emit（启动优先于记账的 AC5 口径零变化，report 照常返回）', async () => {
    const { db, service, diagCalls } = setupDiag()
    db.exec('DROP TABLE projects') // 行读面失效 → 整体 try 抛
    db.exec('DROP TABLE app_key_logs')
    const report = await service.reconcileAtStartup()
    expect(report).toEqual({ repaired: [], orphans: [] }) // 不抛断启动
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'warn', event: 'project-reconcile' })
    expect(diagCalls[0]?.message).toContain('启动对账整体失败记账降级')
  })

  it('对账单项失败（删行径 DELETE 触发器 ABORT）+ 记账失败 → warn emit，剩余行继续对账（逐项循环不被记账失败截断）', async () => {
    const { db, registry, service, diagCalls } = setupDiag()
    const ok = registry.seed(join(WS, 'repair-ok'))
    seedProjectRow(db, { id: 'a-bad', workspaceId: 'ws-x', wsPath: join(WS, 'missing') })
    seedProjectRow(db, { id: 'b-ok', workspaceId: ok.id, wsPath: ok.path })
    db.exec(`CREATE TRIGGER fail_projects_delete BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT, 'delete down'); END`) // a-bad 删行失败 → 逐项 catch 走记账
    db.exec('DROP TABLE app_key_logs')
    const report = await service.reconcileAtStartup()
    expect(report.repaired).toEqual([])
    expect(readRows(db).find((r) => r.id === 'a-bad')?.workspace_id).toBe('ws-x') // 行保留（删行失败）
    expect(readRows(db).find((r) => r.id === 'b-ok')?.workspace_id).toBe(ok.id) // 剩余行照常对账
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'warn', event: 'project-reconcile' })
    expect(diagCalls[0]?.message).toContain('对账单项失败记账降级')
  })
})

// ── sidebar-official fix-2：善后链委托动词（findProjectIdByWorkspace / deleteProject） ──

describe('善后链委托动词（sidebar-official fix-2 共库≠同表收口——bug 7b50891f）', () => {
  it('findProjectIdByWorkspace：workspace_id 命中解析 projectId；未命中 null', async () => {
    const { db, service } = setupDiag()
    seedProjectRow(db, { id: 'p-find', workspaceId: 'ws-hit', wsPath: join(WS, 'hit') })
    await expect(service.findProjectIdByWorkspace('ws-hit')).resolves.toBe('p-find')
    await expect(service.findProjectIdByWorkspace('ws-miss')).resolves.toBeNull()
  })

  it('deleteProject：删前 emitDiag info 整行留痕，行删净返回 true', async () => {
    const { db, service, diagCalls } = setupDiag()
    seedProjectRow(db, { id: 'p-del', workspaceId: 'ws-del', wsPath: join(WS, 'del') })
    await expect(service.deleteProject('p-del')).resolves.toBe(true)
    expect(readRows(db).find((r) => r.id === 'p-del')).toBeUndefined()
    expect(diagCalls).toHaveLength(1)
    expect(diagCalls[0]).toMatchObject({ level: 'info', event: 'project-delete', projectId: 'p-del' })
    expect(diagCalls[0]?.message).toContain('"workspace_id":"ws-del"')
  })

  it('deleteProject 未知 id 幂等 false（B13 同语义零抛错），零诊断零删行', async () => {
    const { db, service, diagCalls } = setupDiag()
    seedProjectRow(db, { id: 'p-keep', workspaceId: 'ws-keep', wsPath: join(WS, 'keep') })
    await expect(service.deleteProject('p-nope')).resolves.toBe(false)
    expect(diagCalls).toEqual([])
    expect(readRows(db).find((r) => r.id === 'p-keep')).toBeDefined()
  })
})
