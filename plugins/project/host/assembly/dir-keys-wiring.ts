// host/assembly · dirKeys 声明表装配（从 index.ts 装配根拆出）——dirKeys 握手：
// declared/withdrawn 事件维护声明表（表实例归插件闭包，fiber 卸载级联销毁）；forge-paths
// refresh 钩子后接线（工具注册晚于监听挂接——装配序上先置 no-op 缺省）。
import { dirKeyEntryShapeError } from '../dirs/anchors.js'
import {
  createDirKeysTable,
  type DirKeysTable,
} from '../dirs/dir-keys-table.js'
import {
  emitForgeDirKeysRequest,
  onForgeDirKeysDeclared,
  onForgeDirKeysWithdrawn,
  type DirKeysEntryLocal,
  type PluginEventEmit,
  type PluginEventOn,
} from '@dsh-forge/lib-api/plugin-events'
import type { DeclareDiag } from './diag-bridge.js'
import type { ProjectPluginCtx } from './ctx-service-faces.js'
import type { SeamDiag } from './seams.js'

/** dirKeys 装配产物：声明表 + 变化回调 + forge-paths refresh 钩子后接线缝 */
export interface DirKeysWiring {
  readonly table: DirKeysTable
  readonly dirKeysChanged: () => void
  readonly setRefreshForgePaths: (refresh: () => boolean) => void
}

/**
 * dirKeys 声明表消费监听挂接：declared 落表（形状校验单源 = lib/path dirKeyEntryShapeError
 * ——malformed/forge.* 保留名跳过 + warn）、withdrawn 删行，变化后回调（forge-paths refresh）；
 * 启动时 emitForgeDirKeysRequest 广播请求。emit/on 缝缺席或挂接抛错 = fail-soft + warn
 * 留痕不阻载。监听随插件 fiber 卸载级联摘除。
 */
function mountDirKeysConsumers(
  face: ProjectPluginCtx,
  table: DirKeysTable,
  diag: SeamDiag,
  onDeclareDiag: DeclareDiag,
  onChanged: () => void,
): void {
  try {
    const onFaceRaw = (face as { readonly on?: PluginEventOn }).on
    const onFace =
      typeof onFaceRaw === 'function' ? onFaceRaw.bind(face) : undefined
    const emitFace = (face as { readonly emit?: PluginEventEmit }).emit
    const emitBound =
      emitFace !== undefined && typeof emitFace === 'function'
        ? emitFace.bind(face)
        : undefined
    if (onFace === undefined) {
      diag(
        '[project] ctx.on 缺席——dirKeys 声明表监听零挂接（目录声明零收敛，降级不阻载）',
        'warn',
      )
      return
    }
    onForgeDirKeysDeclared(onFace, (payload) => {
      const entries: Record<string, DirKeysEntryLocal> = {}
      for (const [key, entry] of Object.entries(payload.entries)) {
        const shapeError = dirKeyEntryShapeError(key, entry)
        if (shapeError !== undefined) {
          onDeclareDiag({
            level: 'warn',
            event: 'forge-dirs-declare',
            message: `目录键声明降级：${payload.declarer} 条目 ${key} 跳过（${shapeError}）`,
          })
          continue
        }
        entries[key] = entry
      }
      table.declare(payload.declarer, entries)
      onChanged()
    })
    onForgeDirKeysWithdrawn(onFace, (payload) => {
      table.withdraw(payload.declarer)
      onChanged()
    })
    if (emitBound !== undefined) emitForgeDirKeysRequest(emitBound, {})
    else {
      diag(
        '[project] ctx.emit 缺席——dir-keys-request 广播未发出（既有声明零补收，降级不阻载）',
        'warn',
      )
    }
  } catch (cause) {
    diag(
      `[project] dirKeys 声明表监听挂接失败（fail-soft 不阻载）：${String(cause)}`,
      'warn',
    )
  }
}

/** dirKeys 声明表装配（监听挂接 + 变化回调 + refresh 钩子后接线缝） */
export function createDirKeysWiring(
  face: ProjectPluginCtx,
  diag: SeamDiag,
  declareDiag: DeclareDiag,
): DirKeysWiring {
  const table = createDirKeysTable()
  let refreshForgePaths: () => boolean = () => false
  const dirKeysChanged = (): void => {
    if (refreshForgePaths()) {
      diag(
        '[project] 目录键声明变化——forge_dirs/forge_resolve_path 已按当次声明集重注册',
        'info',
      )
    }
  }
  mountDirKeysConsumers(face, table, diag, declareDiag, dirKeysChanged)
  return {
    table,
    dirKeysChanged,
    setRefreshForgePaths: (refresh) => {
      refreshForgePaths = refresh
    },
  }
}
