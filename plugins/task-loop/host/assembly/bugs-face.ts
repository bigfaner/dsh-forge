// host/assembly · bugs-face.ts —— bugs 域服务面取法（bug 3a776ecc；M2 五缝退役改查询）。
//
// 两个来源形状不同：
//   · project 端口快照 'forge.bugs'（forge/project-ports-query 查询事件应答——project 提供）
//     = 工厂 () => service——独立模式兜底 stubBugsService 无 findRecurrenceCandidates
//     即不合格，落 core 兜底；
//   · core 'forgeBugs' = 服务本体（迁移期兜底，查询无应答/端口劣形时才用）。
// 次序与判定同宿主 src/boot/child.ts forgeBugsServiceOf：插件端口优先；查询不可达、抛错、
// 或解包后不合格 → 退 core。
//
// M2（plugin-interaction-contract-m2）：'forge.bugs' 服务键反射读取退役——改经
// forge/project-ports-query 查询事件现取端口快照（serial 异步，await 后再判定）。查询整体
// 无应答（project 缺席）= 降级矩阵 bugs 面行：warn 诊断留痕（文案含「bugs seam absent」）
// + 独立模式兜底（读空清单 / 写拒不可用）。

import {
  queryForgeProjectPorts,
  type DiagSink,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { RecurrenceBugsFace } from '../dispatch-core/recurrence-faces.js'

type BugsFaceHost = {
  forgeBugs?: unknown
  /** project 端口查询发射面（cordis ctx.serial 绑定闭包——缺席 = 查询通道降级） */
  queryPorts?: PluginEventEmit
  /** 诊断发射面（降级矩阵 bugs 面行——warn 留痕不静默） */
  diag?: DiagSink
}

/** 值是否为合格 bugs 面（findRecurrenceCandidates 可调） */
function faceOf(value: unknown): RecurrenceBugsFace | undefined {
  return typeof (value as RecurrenceBugsFace | undefined)
    ?.findRecurrenceCandidates === 'function'
    ? (value as RecurrenceBugsFace)
    : undefined
}

/**
 * project 端口优先解 bugs 面；查询无应答（project 缺席——降级矩阵行，warn 文案含
 * 「bugs seam absent」）/ 端口劣形退 core；两者皆不可得 = undefined（四动词缺席语义）。
 * 不缓存——每次调用现查（AGENTS 1.6：插件可中途装卸）。serial 异步面：await 后再判定。
 */
export async function resolveBugsFace(
  host: BugsFaceHost,
): Promise<RecurrenceBugsFace | undefined> {
  let snapshot: Awaited<ReturnType<typeof queryForgeProjectPorts>> | undefined
  if (host.queryPorts !== undefined) {
    try {
      snapshot = await queryForgeProjectPorts(host.queryPorts, host.diag)
    } catch {
      snapshot = undefined
    }
  }
  const viaSeam = faceOf(snapshot?.['forge.bugs'])
  if (viaSeam !== undefined) return viaSeam
  if (snapshot === undefined && host.queryPorts !== undefined) {
    host.diag?.({
      level: 'warn',
      process: 'main',
      event: 'bugs-face',
      message:
        'bugs seam absent（project-ports 查询无应答）——bugs 面退独立模式兜底（读空清单/写拒不可用）',
    })
  }
  try {
    return faceOf(host.forgeBugs)
  } catch {
    return undefined
  }
}
