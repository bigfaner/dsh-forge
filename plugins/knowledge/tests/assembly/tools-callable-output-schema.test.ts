// 装配 7 员可调用 + 返回值过各自 output.schema 官方校验：
// ① 七员经 host/index.ts 的注册缝（knowledgePlugin apply → ctx.tools.register）逐员调用，
//    返回值通过各自 output.schema 的官方校验（@deepseek-ai/dsh-tools validateJsonSchemaValue）；
// ② 含未知键的入参调用不被拒绝（不抛），且执行体收到的入参不含 parameters 未声明的键
//    （服务缝捕获侧证——provided 'knowledge' 服务方法包装捕获，序列化不含 rogue 键名）；
//    丢弃包装单源 withUnknownKeyDrop（host/tools/register.ts）套在注册链最外层。
// 写法照 plugins/project/tests/assembly/tools-callable-output-schema.test.ts（判例同构）；
// 假宿主夹具形态照 tests/plugin.test.ts 的 TempRuntime（临时 Cordis runtime + 自持库显式
// config.dbFile 指临时文件）。
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import knowledgePlugin, { KNOWLEDGE_SERVICE_NAME } from '../../host/index.js'
import {
  validateJsonSchemaValue,
  type ToolDefinition,
} from '@deepseek-ai/dsh-tools'
import type {
  BrowseKnowledgeService,
  KnowledgeService,
} from '../../host/service/index.js'
import type { DiagEventPayload } from '@dsh-forge/lib-api/diag'
import type {
  KnowledgeContextFace,
  KnowledgePromptSection,
} from '../../host/tools/index.js'
import { execWithSession } from '../support/tool-exec.js'

const ROGUE = '__rogue_unknown_key__'

type ServiceMethodQuery = Parameters<
  KnowledgeService[
    | 'write'
    | 'read'
    | 'readAbstract'
    | 'browseEntries'
    | 'search'
    | 'supersedeEntry'
    | 'reinstateEntry']
>[0]

// 自持存储自启的宿主环境锚摘除（hermetic——plugin.test.ts 同款）：本文件全部装配走显式
// config.dbFile——开发机 shell 携带 DSH_HOME/DSH_FORGE_TASKS_HOME 时避免缺省锚落盘真数据域。
const prevEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_FORGE_TASKS_HOME: process.env.DSH_FORGE_TASKS_HOME,
}
delete process.env.DSH_HOME
delete process.env.DSH_FORGE_TASKS_HOME
afterAll(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

/** 轻量捕获式假宿主（plugin.test.ts TempRuntime 的窄面——本测试只消费 tools 注册 + provide + disposer） */
function makeRuntime(): {
  registeredTools: ToolDefinition[]
  provided: Map<string, KnowledgeService>
  ctx(): KnowledgeContextFace
  dbFile(): string
  cleanup(): void
} {
  const registeredTools: ToolDefinition[] = []
  const provided = new Map<string, KnowledgeService>()
  let dir: string | undefined
  return {
    registeredTools,
    provided,
    ctx() {
      return {
        tools: {
          register: (d: ToolDefinition) => {
            registeredTools.push(d)
            return () => {}
          },
        },
        systemPrompt: {
          section: (_s: KnowledgePromptSection) => () => {},
        },
        reflect: {
          provide: (name: string, service: KnowledgeService) => {
            provided.set(name, service)
            return () => provided.delete(name)
          },
        },
        workspaceRegistry: { list: () => [], get: () => undefined },
        emit: (_event: 'diag/log', _payload: DiagEventPayload) => {},
      }
    },
    dbFile() {
      dir ??= mkdtempSync(join(tmpdir(), 'dsh-forge-kn-assembly-'))
      return join(dir, 'knowledge.db')
    },
    cleanup() {
      if (dir !== undefined)
        rmSync(dir, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        })
    },
  }
}

describe('装配 7 员逐员可调用 + 返回值过各自 output.schema 官方校验（host/index.ts 注册缝）', () => {
  it('七员含未知键调用成功（不抛）且返回值过 validateJsonSchemaValue 零违规；服务收到的入参无未知键', async () => {
    const rt = makeRuntime()
    const root = mkdtempSync(join(tmpdir(), 'dsh-forge-kn-assembly-ws-'))
    try {
      const wsDir = join(root, 'ws')
      mkdirSync(wsDir, { recursive: true })
      const dispose = knowledgePlugin(rt.ctx(), {
        dbFile: rt.dbFile(),
        projects: [{ wsPath: wsDir, projectId: 'p-asm' }],
      })
      try {
        // 注册缝形态锚：七员齐注册（名形 pin 归 plugin.test——这里只取七员全集）
        expect(rt.registeredTools.map((t) => t.name).sort()).toEqual([
          'knowledge_browse',
          'knowledge_read',
          'knowledge_read_abstract',
          'knowledge_reinstate',
          'knowledge_search',
          'knowledge_supersede',
          'knowledge_write',
        ])
        const toolOf = (name: string): ToolDefinition => {
          const t = rt.registeredTools.find((x) => x.name === name)
          expect(t, name).toBeInstanceOf(Object)
          return t!
        }
        // 服务缝捕获：执行体收到的入参沿服务方法入参侧证（rogue 键不得出现在任何服务入参）
        const service = rt.provided.get(
          KNOWLEDGE_SERVICE_NAME,
        ) as BrowseKnowledgeService
        expect(service).toBeInstanceOf(Object)
        const seen: ServiceMethodQuery[] = []
        const record = (q: ServiceMethodQuery): void => {
          seen.push(q)
        }
        const writeBound = service.write.bind(service)
        service.write = async (q) => {
          record(q)
          return writeBound(q)
        }
        const readBound = service.read.bind(service)
        service.read = async (q) => {
          record(q)
          return readBound(q)
        }
        const readAbstractBound = service.readAbstract.bind(service)
        service.readAbstract = async (q) => {
          record(q)
          return readAbstractBound(q)
        }
        const browseBound = service.browseEntries.bind(service)
        service.browseEntries = async (q) => {
          record(q)
          return browseBound(q)
        }
        const searchBound = service.search.bind(service)
        service.search = async (q) => {
          record(q)
          return searchBound(q)
        }
        const supersedeBound = service.supersedeEntry.bind(service)
        service.supersedeEntry = async (q) => {
          record(q)
          return supersedeBound(q)
        }
        const reinstateBound = service.reinstateEntry.bind(service)
        service.reinstateEntry = async (q) => {
          record(q)
          return reinstateBound(q)
        }
        // 注册行落自持注册表（服务面写径——绑定解析后项目须在场，未注册 = fail-loud）
        await service.registerProject({ wsPath: wsDir, projectId: 'p-asm' })

        const EXEC = execWithSession({ id: 's-1', cwd: wsDir })

        // 写两员真实条目（读/摘要/浏览/检索/归并/逆向全部以真实条目供数——零命中假阳被排除）。
        // knowledge_write 先行：必要性三问全 true 过门，written 回执携带 slug id 供后续员消费。
        const writeArgs = {
          summary: 'fixture entry for assembly callable test',
          keywords: ['fixture'],
          body: '# fixture body\n\nassembly callable test entry.',
          domain: 'lessons',
          'necessity.stable': true,
          'necessity.non_trivial': true,
          'necessity.value': true,
        }
        const w1 = (await toolOf('knowledge_write').execute(
          { ...writeArgs, title: 'Assembly fixture entry', [ROGUE]: true },
          EXEC,
        )) as {
          outcome: string
          id: string
        }
        expect(w1.outcome).toBe('written')
        expect(w1.id).not.toBe('')
        const w2 = (await toolOf('knowledge_write').execute(
          { ...writeArgs, title: 'Assembly fixture duplicate', [ROGUE]: true },
          EXEC,
        )) as {
          outcome: string
          id: string
        }
        expect(w2.outcome).toBe('written')
        const entryA = w1.id
        const entryB = w2.id
        // read_abstract 准入：unconfirmed 拒摘要（EntryNotFound 语义面）——entryA 先经服务面
        // confirm 升 confirmed（服务方法非 tool），摘要员才有合法成功支可校验。
        const confirmed = await service.confirm({
          projectId: 'p-asm',
          id: entryA,
        })
        expect(confirmed.outcome).toBe('confirmed')

        // 七员逐员最小入参（每员都注入未知键——不抛 = 含未知键的调用不被拒绝）
        const calls: {
          name: string
          args: Record<string, string | number | boolean | readonly string[]>
        }[] = [
          {
            name: 'knowledge_write',
            args: { ...writeArgs, title: 'Assembly fixture third' },
          },
          { name: 'knowledge_read', args: { id: entryA } },
          { name: 'knowledge_read_abstract', args: { id: entryA } },
          { name: 'knowledge_browse', args: { domain: 'lessons' } },
          { name: 'knowledge_search', args: { text: 'fixture' } },
          {
            name: 'knowledge_supersede',
            args: {
              winner_id: entryA,
              loser_id: entryB,
              reason: 'assembly fixture merge',
            },
          },
          {
            name: 'knowledge_reinstate',
            args: { loser_id: entryB, reason: 'assembly fixture reinstate' },
          },
        ]
        for (const { name, args } of calls) {
          const value = await toolOf(name).execute(
            { ...args, [ROGUE]: true },
            EXEC,
          ) // 不抛 = 含未知键的调用不被拒绝
          expect(value, name).toBeDefined() // weak-assertions-exempt: 表驱动多工具回执形异——精确值断言由各自 output.schema 官方校验承担
          // 返回值过各自 output.schema 的官方校验（@deepseek-ai/dsh-tools）
          const violations = validateJsonSchemaValue(
            toolOf(name).output.schema,
            value,
          )
          expect({ tool: name, violations }).toEqual({
            tool: name,
            violations: [],
          })
        }

        // 执行体收到的入参无未知键：服务缝捕获侧证（任何服务方法入参序列化不含 rogue 键名）
        expect(seen.length).toBeGreaterThanOrEqual(calls.length)
        expect(JSON.stringify(seen)).not.toContain(ROGUE)
      } finally {
        dispose()
      }
    } finally {
      rt.cleanup()
      rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 50,
      })
    }
  })
})
