// host/assembly · bugs-face.ts——bugs 域服务面取法（五缝退役改查询）。
// 两个来源形状不同：
// · project 端口快照 'forge.bugs'（forge/project-ports-query 查询事件应答——project 提供）
// = 工厂 => service——独立模式兜底 stubBugsService 无 findRecurrenceCandidates
// 即不合格，落 core 兜底；
// · core 'forgeBugs' = 服务本体（迁移期兜底，查询无应答/端口劣形时才用）。
// 次序与判定同宿主 src/boot/child.ts forgeBugsServiceOf：插件端口优先；查询不可达、抛错、
// 或解包后不合格 → 退 core。
// 'forge.bugs' 服务键反射读取退役——改经
// forge/project-ports-query 查询事件现取端口快照（serial 异步，await 后再判定）。查询整体
// 无应答（project 缺席）= 降级矩阵 bugs 面行：独立模式兜底（读空清单 写拒不可用）；
// 诊断留痕单点在 lib querySerial（评审整改——diag 缝透传，同一缺席只留一条 warn，
// 消费方不重复留痕）。

import {
  queryForgeProjectPorts,
  type DiagSink,
  type PluginEventEmit,
} from '@dsh-forge/lib-api/plugin-events'
import type { BugsServicePort } from '@dsh-forge/lib-api/ports'
import type { BugCard, ListBugsQuery } from '@dsh-forge/lib-api/dto/bugs'
import type { RecurrenceBugsFace } from '../dispatch-core/recurrence-faces.js'

/** bugs 面候选（core 服务本体 / project 端口快照条目——findRecurrenceCandidates 在场即合格） */
export type BugsFaceCandidate = RecurrenceBugsFace | BugsServicePort

type BugsFaceHost = {
  forgeBugs?: BugsFaceCandidate
  /** project 端口查询发射面（cordis ctx.serial 绑定闭包——缺席 = 查询通道降级） */
  queryPorts?: PluginEventEmit
  /** 诊断发射面（降级矩阵 bugs 面行——warn 留痕不静默） */
  diag?: DiagSink
}

/** 值是否为合格 bugs 面（findRecurrenceCandidates 可调——端口快照条目可能缺该成员） */
function isBugsFace(
  value: BugsFaceCandidate | undefined,
): value is RecurrenceBugsFace {
  return (
    value !== undefined &&
    'findRecurrenceCandidates' in value &&
    typeof value.findRecurrenceCandidates === 'function'
  )
}

function faceOf(
  value: BugsFaceCandidate | undefined,
): RecurrenceBugsFace | undefined {
  return isBugsFace(value) ? value : undefined
}

/**
 * project 端口优先解 bugs 面；查询无应答（project 缺席——降级矩阵行，留痕单点在
 * lib querySerial）/ 端口劣形退 core；两者皆不可得 = undefined（四动词缺席语义）。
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
  // 查询无应答 = 退 core：留痕单点在 lib querySerial（diag 缝已透传——消费方不重复留痕）
  try {
    return faceOf(host.forgeBugs)
  } catch {
    return undefined
  }
}

export interface BugsListFace {
  listBugs(q: ListBugsQuery): Promise<BugCard[]>
}

function listFaceOf(
  value: BugsFaceCandidate | undefined,
): BugsListFace | undefined {
  if (
    value === undefined ||
    !('listBugs' in value) ||
    typeof value.listBugs !== 'function'
  ) {
    return undefined
  }
  return value
}

export async function resolveBugsListFace(
  host: BugsFaceHost,
): Promise<BugsListFace | undefined> {
  let snapshot: Awaited<ReturnType<typeof queryForgeProjectPorts>> | undefined
  if (host.queryPorts !== undefined) {
    try {
      snapshot = await queryForgeProjectPorts(host.queryPorts, host.diag)
    } catch {
      snapshot = undefined
    }
  }
  const viaSeam = listFaceOf(snapshot?.['forge.bugs'])
  if (viaSeam !== undefined) return viaSeam
  try {
    return listFaceOf(host.forgeBugs)
  } catch {
    return undefined
  }
}
