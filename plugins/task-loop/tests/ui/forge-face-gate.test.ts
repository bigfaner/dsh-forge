// task-loop 硬族门控行为快照（M3 Typert 命名空间单源收敛前置钉——spec 任务 8）：
// 本插件门控策略 = 「缺全部族才缺席」（与 project「缺任一硬族即整体缺席」不同，不统一）。
// 本文件在收敛改引 lib-ui 之前落盘，改后复跑比对一致 = 门控策略原地保留的行为证据。
// project 侧同族快照由既有 plugins/project/ui/rpc.forge-face.test.ts 的
// 「缺一族（Map/顶层形态）→ undefined」两用例承接，不在本文件重复。
import { describe, expect, it } from 'vitest'
import { forgeFaceOf } from '../../ui/rpc.js'

describe('task-loop forgeFaceOf 硬族门控行为快照（缺全部族才缺席）', () => {
  it('全族缺席 → undefined（face 整体缺席的唯一条件）', () => {
    expect(forgeFaceOf({ remote: { namespaces: new Map() } })).toBeUndefined()
    expect(forgeFaceOf({})).toBeUndefined()
    expect(forgeFaceOf({ remote: null })).toBeUndefined()
  })

  it('任一族在场 → face defined（缺其余族不门控——含必选族 forgeWorktree 缺席形态）', () => {
    const remote = {
      namespaces: new Map([['forgeTasks', { service: { list: () => null } }]]),
    }
    expect(forgeFaceOf({ remote })).toBeTypeOf('object')
  })
})
