// worker 工具收窄常量 pin（类型职责迁移终态——task-loop-expert-carried-tasks Goal #2）。
// 类型 → 族映射与族 × 工具族矩阵已退役；断言面：全局拒绝集 / forge 面六动词 / 工具名映射表
// 骨架（OQ#2——名表与全局拒绝集保留，deny 维度收敛为「全局拒绝集 + forge 闭环」）。
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  WORKER_FORGE_TOOLS,
  WORKER_GLOBAL_DENY_TOOLS,
  WORKER_TOOL_NAME_FAMILY,
} from './worker-matrix.js'

type WorkerToolFamily = (typeof WORKER_TOOL_NAME_FAMILY)[string]

describe('AC2 全局拒绝集 + forge 面两动词（worker 面不含派发动词）', () => {
  it('全局拒绝 = 实面实名十员（fix-1/drift #10 重映射 + worker-lean-execution S5：todo_write 解禁、goal 三件套入拒；skill 不拒；惰性 subagent 刻意不入）', () => {
    expect(WORKER_GLOBAL_DENY_TOOLS).toEqual([
      'ask_user_question',
      'subagent_fork',
      'list_agents',
      'send_message',
      'interrupt_agent',
      'workflow',
      'present',
      'create_goal',
      'get_goal',
      'update_goal',
    ])
    expect(WORKER_GLOBAL_DENY_TOOLS).not.toContain('skill')
    expect(WORKER_GLOBAL_DENY_TOOLS).not.toContain('todo_write')
    // 族代称已死：driver tools.restrict() 对未知名 loud 校验（3.9 实跑拆 spawn 的根因）
    for (const alias of ['ask-user', 'delegation', 'goal', 'todo']) {
      expect(
        (WORKER_GLOBAL_DENY_TOOLS as readonly string[]).includes(alias),
      ).toBe(false)
    }
    // 惰性注册面不入表（provider 缺席环境 unknown-name 复发防线）
    expect(WORKER_GLOBAL_DENY_TOOLS).not.toContain('subagent')
  })

  it('forge 面 = 六员（submitTask + recordBug/resolveBug 两 bug 写径 + getBug 链上下文读径——fix-bug coding-fix worker 挂链深查；+ forge_dirs/forge_resolve_path 目录查询双只读径——forge-dirs-unification §2.3 查询零副作用 worker 双面可用；addTask 不入 worker 面——任务派生权限归主会话；claimTask/queryTask/dispatchTask 不入 worker 面）', () => {
    expect(WORKER_FORGE_TOOLS).toEqual([
      'submitTask',
      'recordBug',
      'resolveBug',
      'getBug',
      'forge_dirs',
      'forge_resolve_path',
    ])
    expect(WORKER_FORGE_TOOLS).not.toContain('addTask')
    expect(WORKER_FORGE_TOOLS).not.toContain('claimTask')
    expect(WORKER_FORGE_TOOLS).not.toContain('queryTask')
    expect(WORKER_FORGE_TOOLS).not.toContain('dispatchTask')
  })

  it('类型退役随动：类型 → 族映射与族 × 工具族矩阵常量已退役（白名单 = 专家档案 tools ∪ 管线必备集）', async () => {
    const mod = await import('./worker-matrix.js')
    expect('WORKER_TASK_FAMILIES' in mod).toBe(false)
    expect('WORKER_TASK_FAMILY_BY_TYPE' in mod).toBe(false)
    expect('WORKER_TOOL_MATRIX' in mod).toBe(false)
  })
})

describe('AC2 工具名映射表（OQ#2 兑现·5.1——上游 0.2.0-rc.2 standard 组合实面枚举核对）', () => {
  it('工具族词汇恰六值（fs/shell/jobs/read-image/web/forge——名表收窄语义族；族集合经映射表值域承载）', () => {
    expect([...new Set(Object.values(WORKER_TOOL_NAME_FAMILY))].sort()).toEqual(
      ['forge', 'fs', 'jobs', 'read-image', 'shell', 'web'],
    )
    expectTypeOf<WorkerToolFamily>().toEqualTypeOf<
      'fs' | 'shell' | 'jobs' | 'read-image' | 'web' | 'forge'
    >()
  })

  it('全表 21 名 = forge 六员 + 五上游族逐名（机械核对记录归 G1 pin #20；addTask 仅主 agent 不入表）', () => {
    expect(Object.keys(WORKER_TOOL_NAME_FAMILY).sort()).toEqual(
      [
        'bash',
        'edit',
        'forge_dirs',
        'forge_resolve_path',
        'getBug',
        'glob',
        'grep',
        'job_kill',
        'job_list',
        'job_output',
        'pwsh',
        'read',
        'read_image',
        'recordBug',
        'resolveBug',
        'submitTask',
        'web_fetch',
        'web_search',
        'write',
      ].sort(),
    )
  })

  it('族归属逐名（fs 六 / shell 二含平台行 / jobs 三 / read-image 一 / web 二 / forge 六）', () => {
    const byFamily = new Map<WorkerToolFamily, string[]>()
    for (const [name, family] of Object.entries(WORKER_TOOL_NAME_FAMILY)) {
      byFamily.set(family, [...(byFamily.get(family) ?? []), name].sort())
    }
    expect(byFamily.get('forge')).toEqual([
      'forge_dirs',
      'forge_resolve_path',
      'getBug',
      'recordBug',
      'resolveBug',
      'submitTask',
    ])
    expect(byFamily.get('fs')).toEqual([
      'edit',
      'glob',
      'grep',
      'read',
      'write',
    ])
    expect(byFamily.get('shell')).toEqual(['bash', 'pwsh'])
    expect(byFamily.get('jobs')).toEqual(['job_kill', 'job_list', 'job_output'])
    expect(byFamily.get('read-image')).toEqual(['read_image'])
    expect(byFamily.get('web')).toEqual(['web_fetch', 'web_search'])
  })

  it('forge 面 ⊆ WORKER_FORGE_TOOLS（单源子集——映射表不引入 forge 新名）', () => {
    for (const [name, family] of Object.entries(WORKER_TOOL_NAME_FAMILY)) {
      if (family === 'forge') expect(WORKER_FORGE_TOOLS).toContain(name)
    }
  })
})
