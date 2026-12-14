// bug 3a776ecc：task-loop 取 bugs 服务的次序与取法——project 端口（forge/project-ports-query
// 查询事件应答的 'forge.bugs' 工厂形态）优先，查询无应答/劣形才退 core forgeBugs（服务本体）；
// 与宿主 src/boot/child.ts forgeBugsServiceOf 同序。修复前：core 在前恒读 core；仅插件在场时
// 把工厂当服务查方法 → 判缺席 → 四动词剔除 worker allowlist、T2/T3 静默关停。
// M2（plugin-interaction-contract-m2）：'forge.bugs' 服务键反射读取退役——取法改查询事件
// 现取端口快照（serial 异步，await 后再判定）；查询整体无应答（project 缺席）= 降级矩阵
// bugs 面行：独立模式兜底；恰一条 warn（评审整改 1.3——留痕单点在 lib querySerial，
// event = forge/project-ports-query，消费方不重复留痕）。

import { describe, expect, it } from 'vitest'
import {
  FORGE_PROJECT_PORTS_QUERY,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type { BugsFaceCandidate } from '../../host/assembly/bugs-face.js'
import { resolveBugsFace } from '../../host/assembly/bugs-face.js'
import type { RecurrenceBugsFace } from '../../host/dispatch-core/recurrence-faces.js'

/** bugs 面替身（RecurrenceBugsFace 最小实现——聚合读面零调用，身份以 tag 区分） */
const face = (
  tag: string,
): RecurrenceBugsFace & { readonly tag: string } => ({
  findRecurrenceCandidates: async () => [],
  tag,
})

/** project 端口查询替身：ctx.serial 应答快照（'forge.bugs' 端口 = 服务本体——M2 查询应答直出面）；
 *  bugs === undefined = project 整体缺席（serial 无应答返回 undefined） */
const portsHost = (
  bugs: BugsFaceCandidate | undefined,
  opts: { reject?: boolean } = {},
): { queryPorts: PluginEventEmit; diags: DiagEventPayload[] } => {
  const diags: DiagEventPayload[] = []
  return {
    queryPorts: async (event: string) => {
      if (event !== FORGE_PROJECT_PORTS_QUERY) return undefined
      if (opts.reject === true) throw new Error('serial down')
      return bugs === undefined ? undefined : { 'forge.bugs': bugs }
    },
    diags,
  }
}

describe('resolveBugsFace：project 端口优先、工厂解包、core 兜底（bug 3a776ecc；M2 查询化）', () => {
  it('project 在场 + core 在场 → 读端口，不读 core', async () => {
    const plugin = face('plugin')
    const core = face('core')
    const { queryPorts } = portsHost(plugin)
    expect(
      await resolveBugsFace({ forgeBugs: core, queryPorts }),
    ).toBe(plugin)
  })

  it('仅 project 在场（core 不可达）→ 工厂解包得服务（修复前判缺席）', async () => {
    const plugin = face('plugin')
    const { queryPorts } = portsHost(plugin)
    expect(await resolveBugsFace({ queryPorts })).toBe(plugin)
  })

  it('端口劣形（无 findRecurrenceCandidates）→ 退 core', async () => {
    const core = face('core')
    // 独立模式 stubBugsService 形态（findRecurrenceCandidates 抹除——isBugsFace 拒收被测面）
    const stub = Object.assign(face('plugin-stub'), {
      findRecurrenceCandidates: undefined,
      listBugs: async () => [],
      tag: 'plugin-stub',
    })
    const { queryPorts } = portsHost(stub)
    expect(
      await resolveBugsFace({ forgeBugs: core, queryPorts }),
    ).toBe(core)
  })

  it('查询发射抛错（serial down）→ 退 core', async () => {
    const core = face('core')
    const { queryPorts } = portsHost(undefined, { reject: true })
    expect(
      await resolveBugsFace({ forgeBugs: core, queryPorts }),
    ).toBe(core)
  })

  it('core 直接是服务本体——不做工厂解包（无查询通道）', async () => {
    const core = face('core')
    expect(await resolveBugsFace({ forgeBugs: core })).toBe(core)
  })

  it('project 与 core 皆缺席 → undefined', async () => {
    expect(await resolveBugsFace({})).toBeUndefined()
  })

  it('降级矩阵 bugs 面行：查询无应答（project 缺席）→ 恰一条 warn（lib querySerial 单点留痕）+ 退 core/undefined', async () => {
    const { queryPorts, diags } = portsHost(undefined)
    // 无 core：独立模式兜底（读空清单/写拒不可用）→ undefined
    expect(
      await resolveBugsFace({
        queryPorts,
        diag: (p: DiagEventPayload) => diags.push(p),
      }),
    ).toBeUndefined()
    expect(diags).toHaveLength(1)
    expect(diags[0]!.level).toBe('warn')
    // 留痕单点在 lib querySerial：event = 查询事件本身（消费方「bugs-face」warn 已去重删除）
    expect(diags[0]!.event).toBe(FORGE_PROJECT_PORTS_QUERY)
    expect(String(diags[0]!.message)).toContain('空应答')
    // 有 core：同一条 warn 后退 core（对照铁则——project 在场零诊断）
    const core = face('core')
    const diags2: DiagEventPayload[] = []
    expect(
      await resolveBugsFace({
        forgeBugs: core,
        queryPorts,
        diag: (p: DiagEventPayload) => diags2.push(p),
      }),
    ).toBe(core)
    expect(diags2).toHaveLength(1)
  })

  it('对照：project 在场 → 零降级诊断（防降级常态化假绿）', async () => {
    const plugin = face('plugin')
    const { queryPorts, diags } = portsHost(plugin)
    expect(
      await resolveBugsFace({
        queryPorts,
        diag: (p: DiagEventPayload) => diags.push(p),
      }),
    ).toBe(plugin)
    expect(diags).toEqual([])
  })
})
