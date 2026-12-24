// 装配 pin：桩捕获 tools.register 经生产装配
// 入口驱动；名字从工具定义单源直读（createAuditEfficiencyTool 产物 .name），不手抄第二份。
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { WORKER_GLOBAL_DENY_TOOLS } from '@dsh-forge/lib-api/worker-matrix'
import { registerToolFamily } from '../../host/index.js'
import {
  assembleTaskLoopServices,
  type TaskLoopAssembly,
} from '../../host/assembly/default-assembly.js'
import {
  deriveWorkerToolFilter,
  FORGE_DENY_IN_WORKER,
} from '../../host/dispatch-core/assemble.js'
import { createAuditEfficiencyTool } from '../../host/tools/audit-efficiency.js'
import type { HostCtxFace } from '../../host/faces.js'
import { necessarySeamsStub } from '../support/assembly-ctx.js'
import type { TaskToolDefinitionFace } from '../../host/tools/faces.js'

/** 注册面桩（unknown-key-drop.test.ts captureCtx 同形——tools.register 捕获进数组） */
function captureCtx(): {
  ctx: HostCtxFace
  registered: TaskToolDefinitionFace[]
} {
  const registered: TaskToolDefinitionFace[] = []
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    emit: () => {},
    tools: {
      register: (definition: TaskToolDefinitionFace) => {
        registered.push(definition)
        return () => {}
      },
    },
  }
  return { ctx, registered }
}

let services: TaskLoopAssembly

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), 'task-loop-audit-pin-'))
  services = assembleTaskLoopServices({ home, dbFile: ':memory:' })!
})

/** 工具名单源：工具定义产物直读（不手抄字符串第二份） */
function auditToolNameOf(svc: TaskLoopAssembly): string {
  return createAuditEfficiencyTool({
    verbDeps: { db: svc.db.db, events: svc.events },
    resolveProjectKey: () => 'proj-1',
    readerOf: () => undefined,
  }).name
}

describe('audit_efficiency 工具注册到全局工具缝（装配 pin）', () => {
  it('经 registerToolFamily 正门注册，捕获名单含工具定义单源名且注册参数面为 defineTool 产物', () => {
    const name = auditToolNameOf(services)
    const { ctx, registered } = captureCtx()
    const family = registerToolFamily(ctx, services, () => {})
    try {
      const audit = registered.find((t) => t.name === name)
      expect(audit).toBeInstanceOf(Object)
      expect(audit?.output.schema).toBeInstanceOf(Object)
      expect(typeof audit?.output.render).toBe('function')
    } finally {
      family.dispose()
      services.dispose()
    }
  })

  it('不在 worker 全局拒绝表（WORKER_GLOBAL_DENY_TOOLS）内', () => {
    const name = auditToolNameOf(services)
    expect(WORKER_GLOBAL_DENY_TOOLS).not.toContain(name)
  })

  it('不在 forge 的 worker 拒绝表（FORGE_DENY_IN_WORKER）内', () => {
    const name = auditToolNameOf(services)
    expect(FORGE_DENY_IN_WORKER).not.toContain(name)
  })

  it('不在派发 worker 工具 allow 集（generic 档与 expert 档）与 deny 面内', () => {
    const name = auditToolNameOf(services)
    for (const route of [{ kind: 'generic' }, { kind: 'expert' }] as const) {
      const { allow, deny } = deriveWorkerToolFilter(
        route,
        undefined,
        undefined,
        {
          bugsPresent: () => true,
        },
      )
      expect(allow ?? []).not.toContain(name)
      expect(deny).not.toContain(name)
    }
  })
})
