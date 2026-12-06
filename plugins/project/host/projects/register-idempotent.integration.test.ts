// register 幂等归并集成测试（sidebar-official Goal 2 / B5 集成半，test-strategy §1 G2 行）：
// 组合根在测试进程内组装真实模块——真 mem 域库（openDomainDb :memory:）+ 真
// createRegistryAdapter 适配 + 真 ProjectsRegisterService 五步链，官方 registry 面以
// 接口级 fake 注入（集成层合法，替身只落测试树）。fake face 承载官方 createCanonical
// 幂等语义（@dsh-forge dsh-workspace lib/index.js:647-648：同 canonical path 返回既有实体
// ——pin-04 S4 语义桩同规格），断言：对已注册路径再添加 → 官方 registry 幂等不新建、
// projects 行按 ws_path 归并（同 projectId/workspaceId 稳定、零重复行）。
import { describe, expect, it, vi } from 'vitest'
import {
  PROJECT_DB_PREFIX,
  openDomainDb,
  type DomainDb,
} from '../db/connection.js'
import {
  createRegistryAdapter,
  type OfficialRegistryFace,
  type OfficialWorkspaceFace,
} from './registry-adapter.js'
import { ProjectsRegisterService } from './register.js'

/** 官方 registry face fake（createCanonical 幂等语义——canonical 键归一后 find-or-create）。 */
function officialRegistryFake(): OfficialRegistryFace & {
  /** face.create 调用次数（幂等断言面） */
  createCalls(): number
} {
  const byId = new Map<
    string,
    OfficialWorkspaceFace & { setTitle(t: string): Promise<void> }
  >()
  const byCanonical = new Map<string, string>()
  let seq = 0
  let calls = 0
  const canonicalize = (p: string): string =>
    p.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() // 官方 realpath canonical 的 fake 投影
  return {
    createCalls: () => calls,
    list: async () => [...byId.values()],
    get: async (id) => byId.get(id),
    create: async (path, title) => {
      calls += 1
      const canonical = canonicalize(path)
      const existingId = byCanonical.get(canonical)
      if (existingId !== undefined) return byId.get(existingId)! // 同 canonical → 既有实体（标题不变）
      seq += 1
      const ws: OfficialWorkspaceFace & { setTitle(t: string): Promise<void> } =
        {
          id: `ws-official-${seq}`,
          path: canonical,
          title: title ?? `ws-${seq}`,
          setTitle: async (t) => {
            ws.title = t
          },
        }
      byId.set(ws.id, ws)
      byCanonical.set(canonical, ws.id)
      return ws
    },
    delete: async (id) => {
      const ws = byId.get(id)
      if (ws !== undefined) {
        byId.delete(id)
        byCanonical.delete(ws.path)
      }
    },
    resolveByPath: async (path) => {
      const id = byCanonical.get(canonicalize(path))
      return id === undefined ? undefined : byId.get(id)
    },
  }
}

function mem(): DomainDb {
  return openDomainDb('.', { prefix: PROJECT_DB_PREFIX, file: ':memory:' })
}

/** 集成组合根：真 mem 库 + 真 adapter + 真注册链（official face fake 唯一替身）。 */
function rigOf(face: ReturnType<typeof officialRegistryFake>) {
  const db = mem()
  const onDiag = vi.fn()
  const service = new ProjectsRegisterService({
    projects: db.repos.projects,
    workspaces: db.repos.workspaces,
    registry: createRegistryAdapter(face),
    workspacesTable: db.tables.workspaces,
    onDiag,
  })
  return { db, face, service, onDiag }
}

const WS = 'Z:\\ws\\proj'
const INPUT = {
  workspaceDir: WS,
  name: 'proj',
  forgeDir: 'Z:\\ws\\proj\\.forge',
}

describe('注册幂等归并集成（真实注册链 × 官方 createCanonical 幂等面）', () => {
  it('对已注册路径再添加：registry 幂等不新建 + projects 行按 ws_path 归并（零重复行）', async () => {
    const rig = rigOf(officialRegistryFake())
    const first = await rig.service.register(INPUT)
    expect(first.attachedToExisting).toBe(false)
    expect(await rig.face.list()).toHaveLength(1)

    // 同路径再添加（官方 directoryFlow 用户重复添加场景）
    const second = await rig.service.register(INPUT)
    expect(second.attachedToExisting).toBe(true)
    expect(second.projectId).toBe(first.projectId)
    expect(second.workspaceId).toBe(first.workspaceId)
    // 官方 registry 幂等不新建：实体数不变、链不再触 create（自愈预检归并——零 registry 写）
    expect(await rig.face.list()).toHaveLength(1)
    expect(rig.face.createCalls()).toBe(1)
    // projects 行按 ws_path 归并：单行、main 关系行 ws_path = canonical、projectId/workspaceId 稳定
    const rows = rig.db.repos.projects.list({ includeArchived: true })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.id).toBe(first.projectId)
    const main = rig.db.repos.workspaces.findByWsPath(WS)
    expect(main).toBeDefined()
    expect(main!.memberRole).toBe('main')
    expect(main!.projectId).toBe(first.projectId)
    expect(main!.workspaceId).toBe(first.workspaceId)
    expect(main!.wsPath).toBe(WS)
    // 零诊断（幂等归并是正常径——非善后非降级）
    expect(rig.onDiag).not.toHaveBeenCalled()
  })

  it('官方 registry 已建实体（官方先建）→ 再添加挂接既有实体零新建，行落 canonical ws_path', async () => {
    const face = officialRegistryFake()
    const seeded = await face.create(WS) // 官方先建（createWorkspace 已落地）
    const rig = rigOf(face)
    const result = await rig.service.register(INPUT)
    // 官方幂等不新建：链内 create 命中既有实体（find-or-create），实体数不增、
    // workspaceId = 官方既有实体 id（attachedToExisting=false 新行挂接）
    expect(result.workspaceId).toBe(seeded.id)
    expect(await face.list()).toHaveLength(1)
    expect(face.createCalls()).toBe(2) // 官方先建 1 次 + 链内 create 1 次（幂等命中既有实体）
    // 行按 canonical ws_path 落库归并
    const rows = rig.db.repos.projects.list({ includeArchived: true })
    expect(rows).toHaveLength(1)
    expect(rig.db.repos.workspaces.findByWsPath(WS)!.workspaceId).toBe(
      seeded.id,
    )
  })

  it('createCanonical 幂等自证（dsh-workspace lib/index.js:647-648 同规格）：同 canonical 两次 create 同实体', async () => {
    const face = officialRegistryFake()
    const a = await face.create('Z:\\ws\\proj')
    const b = await face.create('z:/ws/proj/') // 拼写变体 → canonical 归一命中
    expect(b).toBe(a)
    expect(await face.list()).toHaveLength(1)
    expect(face.createCalls()).toBe(2)
  })
})
