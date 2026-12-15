// pin-domain-changed-payload——官方 `domain/changed` 载荷形状契约锚定（sidebar-official
// Goal 4 host 半场）。锚两点：
//   ① 类型面 pin：dsh-storage-domain lib/types/events.d.ts 的 DomainChanged* 形状与
//     'domain/changed' 事件声明（升版漂移即红——workspace-follow.ts 载荷窄类型本地
//     声明的漂移面，design §4.7-3 台账锚）。
//   ② 行为面契约：以官方载荷形状逐条喂入插件 handler（官方 feed.js:83 同款过滤——
//     domain==='workspace' 且 table!==''；官方删除附带 table='' 全局 put 被过滤）。
import { describe, expect, it } from 'vitest'
import {
  PROJECT_DB_PREFIX,
  openDomainDb,
} from '../../plugins/project/host/db/connection.js'
import {
  attachWorkspaceFollow,
  type DomainChangedEvent,
} from '../../plugins/project/host/projects/workspace-follow.js'
import { expectPinnedVersion, readUpstream } from './pins.js'

/** on 缝捕获面：登记 handler 即返回，测试直接逐条喂官方载荷形状 */
function captureOn(): {
  on: (
    event: string,
    handler: (change: DomainChangedEvent) => void,
  ) => () => void
  feed: (change: DomainChangedEvent) => void
} {
  let handler: ((change: DomainChangedEvent) => void) | undefined
  return {
    on: (_event, h) => {
      handler = h
      return () => {
        handler = undefined
      }
    },
    feed: (change) => handler?.(change),
  }
}

describe('pin：官方 DomainChanged 载荷形状（dsh-storage-domain events.d.ts）', () => {
  it('精确 pin 版本 + 形状成员集（domain/table/key + operation 判别 + put value）', () => {
    expectPinnedVersion('profile', '@deepseek-ai/dsh-storage-domain')
    // CRLF 归一（interfaceMembers 顶层块正则按 LF 匹配——上游 d.ts 分发面行尾不 pin）
    const raw = readUpstream(
      'profile',
      '@deepseek-ai/dsh-storage-domain',
      'lib/types/events.d.ts',
    ).replaceAll('\r\n', '\n')
    // 本地块提取（pins.ts interfaceMembers 正则不含 extends 头——本文件判别族皆 extends）
    const blockOf = (name: string): string[] => {
      const block = raw.match(
        new RegExp(
          `export interface ${name}(?: extends \\w+)? \\{\\n([\\s\\S]*?)\\n\\}`,
        ),
      )?.[1]
      expect(block, `events.d.ts 未找到 export interface ${name}`).toBeTypeOf(
        'string',
      )
      return [
        ...new Set(
          (block as string)
            .split('\n')
            .flatMap((l) =>
              [...l.matchAll(/(?:readonly )?([A-Za-z_$][\w$]*)\??:/g)].map(
                (m) => m[1] as string,
              ),
            ),
        ),
      ].sort()
    }
    expect(blockOf('DomainChangedBase')).toEqual(['domain', 'key', 'table'])
    expect(blockOf('DomainChangedPut')).toEqual(['operation', 'value'])
    // deleted 分支：value?: never 仍在声明面（墓碑无值语义）
    expect(blockOf('DomainChangedDeleted')).toEqual(['operation', 'value'])
    // 事件名与判别动词 pin（cordis Events 增强块——'put' | 'deleted' 闭集）
    expect(raw).toContain("'domain/changed'(change: DomainChanged): void")
    expect(raw).toContain("operation: 'put'")
    expect(raw).toContain("operation: 'deleted'")
    // 全局单例口径 pin：table '' / key '' 语义注释在位（过滤谓词的官方事实源）
    expect(raw).toContain("Table name; `''` for a global-singleton write")
  })
})

describe('契约：官方载荷形状喂入——过滤口径（feed.js:83 同款）', () => {
  /** 官方载荷形状构造器（形状即 events.d.ts 声明——①面漂移即本表失锚） */
  const officialPut = (table: string, key: string): DomainChangedEvent => ({
    domain: 'workspace',
    table,
    key,
    operation: 'put',
    value: { workspaceIds: [], archivedSessionIds: [], pinnedSessionIds: [] },
  })
  const officialDeleted = (table: string, key: string): DomainChangedEvent => ({
    domain: 'workspace',
    table,
    key,
    operation: 'deleted',
  })

  function dbWithRegisteredWorkspace(workspaceId: string) {
    const db = openDomainDb('.', {
      prefix: PROJECT_DB_PREFIX,
      file: ':memory:',
    })
    const project = {
      id: 'p-1',
      projectKey: 'key-1',
      title: 'proj-1',
      forgeDir: 'Z:\\forge\\projects\\x',
      forgeDirExternal: false,
      worktreeDir: '',
      sortOrder: null,
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    db.repos.workspaces.insertProjectWithMain(project, {
      id: null,
      projectId: project.id,
      workspaceId,
      wsPath: 'Z:\\ws\\1',
      memberRole: 'main',
      boundAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    return db
  }

  it("官方删除附带 table='' 全局写（put/deleted）被过滤——projects 行不删", () => {
    const db = dbWithRegisteredWorkspace('ws-official')
    const bus = captureOn()
    const off = attachWorkspaceFollow(bus, {
      projects: db.repos.projects,
      workspaces: db.repos.workspaces,
    })
    expect(typeof off).toBe('function')
    bus.feed(officialPut('', ''))
    bus.feed(officialDeleted('', ''))
    off?.()
    expect(db.repos.projects.get('p-1')).toBeInstanceOf(Object)
    expect(db.repos.workspaces.listByProject('p-1')).toHaveLength(1)
  })

  it('非 workspace 域被过滤——projects 行不删', () => {
    const db = dbWithRegisteredWorkspace('ws-official')
    const bus = captureOn()
    attachWorkspaceFollow(bus, {
      projects: db.repos.projects,
      workspaces: db.repos.workspaces,
    })
    bus.feed({
      domain: 'session',
      table: 'sessions',
      key: 's-1',
      operation: 'deleted',
    })
    expect(db.repos.projects.get('p-1')).toBeInstanceOf(Object)
  })

  it("workspace 域 table='workspaces' deleted 直达删行——projects 行删净", () => {
    const db = dbWithRegisteredWorkspace('ws-official')
    const bus = captureOn()
    attachWorkspaceFollow(bus, {
      projects: db.repos.projects,
      workspaces: db.repos.workspaces,
    })
    bus.feed(officialDeleted('workspaces', 'ws-official'))
    expect(db.repos.projects.get('p-1')).toBeUndefined()
    expect(db.repos.workspaces.listByProject('p-1')).toEqual([])
  })
})
