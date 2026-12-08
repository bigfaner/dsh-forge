// dirKeys 声明表（M2 §5.1/§5.3——task-loop 消费侧数据源，project 侧同型）：键 = 声明方
// 插件名（declarer），同方重复声明覆盖旧行（幂等），撤回删行；snapshot() 提供合并视图
// 快照（按声明序逐行原样收集——同名键不去重不吞，撞名由解析期注册表报错点名两方，
// bug 32532117 语义保留）。声明表以握手事件为唯一来源（dir-keys-declared/-withdrawn
// 监听回调调 declare/withdraw——host/index.ts 接线）；零声明事件 = 表空，无任何默认
// 声明源（dirKeys.* 反射枚举缺省闭包与注入缝已拆除——bug def63c1e）。表实例归插件闭包
// （fiber 卸载级联销毁，重建靠双方重载各发一轮）。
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
  /** 合并视图快照（消费点现取）：表内行按声明序 */
  snapshot(): readonly ForgeDirDeclaration[]
}

/** 构造声明表（握手事件为唯一数据源——零声明即空表）。 */
export function createDirKeysTable(): DirKeysTable {
  const rows = new Map<
    string,
    { source: string; entries: DirKeysTableEntries }
  >()
  return {
    declare(declarer, entries) {
      rows.set(declarer, { source: declarer, entries })
    },
    withdraw(declarer) {
      rows.delete(declarer)
    },
    snapshot(): readonly ForgeDirDeclaration[] {
      return [...rows.values()].map((row) => ({
        source: row.source,
        entries: row.entries as ForgeDirDeclaration['entries'],
      }))
    },
  }
}
