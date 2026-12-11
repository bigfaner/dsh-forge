// 概览数据路测试钉（bugs 读缝 = forgeBugs Typert 单通路）：
//   fix-19（bug 24311b78）/ fix-20（bug 145b3d3b）的本地 preload 读缝（window.dshForge.invoke
//   投影 + Typert 回落）随 preload 提供方退役整删——bugs 读取直走 forgeBugs Typert
//   namespace（官方宿主与 dsh-forge 集成态 apply 期 installForgeRemoteFace 同源装配均命中）。
//   测试钉：
//   ① bugs 读缝 Typert 正缝正测：installForgeRemoteFace 种入 forgeBugs.list 远端面
//     （供数 = 插件本地 createBugsService，同 service.test.ts 口径）→ client.bugs.list
//     解析为种子行；
//   ② 头路 Typert 单通路（T1-head）：projects.list 走 forgeProjects namespace——
//     window.dshForge 缺席环境解析成立。
import { describe, expect, it } from 'vitest'
import {
  openDomainDb,
  PROJECT_DB_PREFIX,
  type DomainDb,
} from '../../../host/db/connection.js'
import { createBugsService } from '../../../host/bugs/service.js'
import { installForgeRemoteFace } from '../../rpc.js'
import { type ForgeRpcClient } from '../rpc-channels.js'
import { overviewRpcClientFactory } from './overview-client.js'

/** 写缝夹具：project.db :memory: + 种项目行 + createBugsService（同 service.test.ts 口径） */
function writeSeamOf() {
  const domain: DomainDb = openDomainDb('.', {
    prefix: PROJECT_DB_PREFIX,
    file: ':memory:',
  })
  domain.repos.projects.insert({
    id: 'p-1',
    projectKey: 'key-1',
    title: 'p-1',
    forgeDir: 'Z:\\forge\\x',
    forgeDirExternal: false,
    worktreeDir: '',
    sortOrder: null,
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
  const service = createBugsService({
    bugs: domain.repos.bugs,
    resolveProjectKey: (projectId) =>
      domain.repos.projects.get(projectId)?.projectKey ?? null,
    resolveMainPath: () => 'Z:/repo/main',
    execFile: (_cmd, args, _opts, cb) => {
      const err = Object.assign(new Error(`git ${args.join(' ')} failed`), {
        code: 1,
      })
      cb(err, '', '')
    },
  })
  return { service }
}

describe('概览读缝（forgeBugs/forgeProjects Typert 单通路）', () => {
  it('① bugs 读缝 Typert 正缝：forgeBugs.list 种入远端面 → client.bugs.list 解析为种子行', async () => {
    const { service } = writeSeamOf()
    await service.registerBug({
      projectId: 'p-1',
      summary: '概览 bugs 读缝 Typert 正测种子',
      bugDesc: '注入 bug',
      triggerDesc: 'journey 注入',
      expected: 'client.bugs.list 解析为种子行',
      actual: '远端面缺席恒抛',
    })
    installForgeRemoteFace(
      () =>
        ({
          forgeBugs: {
            list: async (q) => ({ ok: true, value: await service.listBugs(q) }),
          },
        }) as never,
    )
    const client = overviewRpcClientFactory()
    const rows = await client.bugs.list({ projectId: 'p-1' })
    expect(rows.map((b) => b.summary)).toEqual([
      '概览 bugs 读缝 Typert 正测种子',
    ])
  })

  it('② 头路 Typert 单通路（T1-head）：projects.list 走 forgeProjects namespace——window.dshForge 缺席环境解析成立', async () => {
    // window.dshForge 缺席（官方宿主形态）
    delete (globalThis as { dshForge?: unknown }).dshForge
    const calls: string[] = []
    installForgeRemoteFace(
      () =>
        ({
          forgeProjects: {
            list: async () => {
              calls.push('forgeProjects.list')
              return { ok: true, value: [{ id: 'p-1', name: 'demo' }] }
            },
          },
        }) as never,
    )
    const client: ForgeRpcClient = overviewRpcClientFactory()
    await expect(client.projects.list()).resolves.not.toThrow()
    expect(calls).toEqual(['forgeProjects.list'])
  })
})
