// dirKeys 声明表（M2 §5.1/§5.3——project 消费侧数据源）：键 = 声明方插件名（declarer），
// 同方重复声明覆盖旧行（幂等），撤回删行；snapshot() 提供合并视图快照（按声明序逐行
// 原样收集——同名键不去重不吞，撞名由解析期注册表报错点名两方，bug 32532117 语义保留）。
// 事件接线归任务 13（dir-keys-declared/-withdrawn 监听回调调 declare/withdraw）；本任务
// 只让数据源可注入：构造时可注入默认声明源闭包（默认仍接现有 collectDeclaredDirKeys
// 反射枚举结果以保持行为）——首条声明/撤回事件落地即接管，枚举默认源不再参与。
// 表实例归插件闭包（fiber 卸载级联销毁，重建靠双方重载各发一轮）。
import type { ForgeDirDeclaration } from '@dsh-forge/lib-path'

/** 表内条目松散形状（各声明方 deps/params 各异——形状校验单源 = lib/path dirKeyEntryShapeError，解析期权威） */
export type DirKeysTableEntryLoose = {
  description: string
  deps: readonly string[]
  params?: readonly string[]
  resolve(deps: Record<string, string>, params: Record<string, string>): string
}

/** 条目集形状（键 = 目录键，值 = 条目——DirKeysDeclaredPayload.entries 同形） */
export type DirKeysTableEntries = Record<string, DirKeysTableEntryLoose>

/** dirKeys 声明表（键 = 声明方插件名——M2 §5.1 表结构） */
export interface DirKeysTable {
  /** 声明落行（declared 事件回调消费）：同 declarer 覆盖旧行（幂等） */
  declare(declarer: string, entries: DirKeysTableEntries): void
  /** 撤回删行（withdrawn 事件回调消费）：无此行 = 幂等 no-op */
  withdraw(declarer: string): void
  /** 合并视图快照（消费点现取）：事件接管后 = 表内行按声明序；接管前 = 注入的默认声明源 */
  snapshot(): readonly ForgeDirDeclaration[]
}

/**
 * 构造声明表。deps.declarations = 默认声明源闭包（本任务默认接现有反射枚举结果——
 * collectDeclaredDirKeys 产物；任务 13 接线声明事件后该默认源退役）。
 */
export function createDirKeysTable(deps?: {
  readonly declarations?: () => readonly ForgeDirDeclaration[]
}): DirKeysTable {
  const rows = new Map<
    string,
    { source: string; entries: DirKeysTableEntries }
  >()
  let eventDriven = false
  return {
    declare(declarer, entries) {
      eventDriven = true
      rows.set(declarer, { source: declarer, entries })
    },
    withdraw(declarer) {
      eventDriven = true
      rows.delete(declarer)
    },
    snapshot(): readonly ForgeDirDeclaration[] {
      if (eventDriven)
        return [...rows.values()].map((row) => ({
          source: row.source,
          entries: row.entries as ForgeDirDeclaration['entries'],
        }))
      return deps?.declarations?.() ?? []
    },
  }
}
