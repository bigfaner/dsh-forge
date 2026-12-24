// 读面集成夹具（替身只落测试目录，零进生产 import 图）：:memory: 域库
// （tests/domain-tasks/harness.ts 同径）+ 真实读面编排 + 测试侧组合根注入 SessionReaderFace 接口级替身。在场性不缓存一条退用可翻转标志替身，差距声明：presence 翻转标志由 readerOf 每次调用期读取，替身只验证「消费点每次调用期现查、缺席不缓存」这一侧契约——真实 cordis unmount 后子 fiber 挂起/续接、存储后端切换与 base bundle 挂载行为不在替身覆盖内，归收口真机抽验项。
import { readAuditSessions } from '../../../host/assembly/audit-read.js'
import { sessionQuerySeamOf } from '../../../host/assembly/session-query-seam.js'
import type { AuditReadDeps } from '../../../host/assembly/audit-read.js'
import type { SessionReaderFace } from '../../../host/assembly/audit-session-reader.js'
import type { ToolArgValue, ToolArgsRecord } from '../../../host/tools/args.js'
import { createAuditEfficiencyTool } from '../../../host/tools/audit-efficiency.js'
import type { TaskToolDefinitionFace } from '../../../host/tools/faces.js'
import type { HostCtxFace, HostEventResult } from '../../../host/faces.js'
import { necessarySeamsStub } from '../../support/assembly-ctx.js'
import { createTasksHarness } from '../../domain-tasks/harness.js'
import {
  seedLink,
  seedTask,
  type TasksHarness,
} from '../../domain-tasks/harness.js'
import {
  SessionReaderFake,
  type FakeSessionLog,
} from './session-reader-fake.js'

export { sessionQuerySeamOf }

/** 服务缺席桩宿主 ctx：inject 记录依赖名单、不调用回调——cordis 子 fiber 缺席挂起语义 */
export function seamAbsentCtx(): HostCtxFace & {
  readonly injectCalls: readonly string[][]
} {
  const injectCalls: string[][] = []
  const ctx: HostCtxFace = {
    ...necessarySeamsStub(),
    inject(
      deps: readonly string[],
      _cb: (scope: never) => void,
    ): HostEventResult {
      injectCalls.push([...deps])
      return undefined
    },
  }
  return { ...ctx, injectCalls }
}

export class ReadFaceHarness {
  readonly tasks: TasksHarness
  readonly reader: SessionReaderFake
  readonly deps: AuditReadDeps
  readonly tool: TaskToolDefinitionFace
  present = true

  constructor(logs: ReadonlyMap<string, FakeSessionLog> = new Map()) {
    this.tasks = createTasksHarness()
    this.reader = new SessionReaderFake(logs)
    const readerOf = (): SessionReaderFace | undefined =>
      this.present ? this.reader : undefined
    this.deps = { verbDeps: this.tasks.verbDeps, readerOf }
    this.tool = createAuditEfficiencyTool({
      verbDeps: this.tasks.verbDeps,
      resolveProjectKey: () => this.tasks.projectKey,
      readerOf,
    })
  }

  seedTaskWithSessions(
    slug: string,
    localId: string,
    sessionIds: readonly string[],
  ): string {
    const taskId = seedTask(this.tasks, slug, localId)
    for (const sessionId of sessionIds) {
      seedLink(this.tasks, taskId, sessionId)
    }
    return taskId
  }

  async toolExecute(args: ToolArgsRecord): Promise<ToolArgValue> {
    return this.tool.execute(args, {})
  }

  read(input: {
    request: Parameters<typeof readAuditSessions>[1]['request']
    topN?: number
  }): ReturnType<typeof readAuditSessions> {
    return readAuditSessions(this.deps, {
      projectKey: this.tasks.projectKey,
      request: input.request,
      topN: input.topN ?? 10,
    })
  }

  dispose(): void {
    this.tasks.dispose()
  }
}
