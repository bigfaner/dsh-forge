// 真实宿主装配夹具：临时目录跟踪、git 检出根初始化、官方 cordis Context 装载、会话替身类型。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import {
  SESSION_FORMAT_VERSION,
  type SessionEvent,
} from '@deepseek-ai/dsh-session/types'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import type { ForgeSpecsService } from '../../host/domain/specs/service.js'
import type { TaskCard } from '@dsh-forge/lib-api/dto/forge'

export type SpecPluginFiber = Awaited<ReturnType<Context['plugin']>>

export type SessionEventData = SessionEvent['data'] | undefined

export interface SessionStub {
  readonly id: string
  readonly header: Session['header']
  append(type: string, data: SessionEventData): void
}

/** 会话头替身构造（官方 SessionHeader 形——顶层会话省 origin；子代理会话显式传 'subagent'） */
export function sessionHeader(
  id: string,
  origin?: 'subagent',
): Session['header'] {
  return {
    version: SESSION_FORMAT_VERSION,
    id: SessionId(id),
    createdAt: 0,
    isSeeded: false,
    ...(origin !== undefined ? { origin } : {}),
  }
}

export class TempDirs {
  private readonly paths: string[] = []

  add(path: string): string {
    this.paths.push(path)
    return path
  }

  disposeAll(): void {
    for (const path of this.paths.splice(0)) {
      try {
        rmSync(path, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 200,
        })
      } catch {
        continue
      }
    }
  }
}

export function initGitRoot(dirs: TempDirs, prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  dirs.add(root)
  const git = (args: readonly string[]): void => {
    execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  }
  git(['init', '-b', 'main'])
  git(['config', 'user.email', 't@t'])
  git(['config', 'user.name', 't'])
  git(['commit', '--allow-empty', '-m', 'init'])
  return root
}

export async function loadCordisContext(): Promise<Context> {
  const cordisUrl = pathToFileURL(
    resolve('./plugins/spec/node_modules/@deepseek-ai/cordis/lib/index.js'),
  )
  const mod: typeof import('@deepseek-ai/cordis') = await import(
    cordisUrl.href
  )
  return new mod.Context()
}

/** ForgeSpecsService 真实域服务替身（:memory: 域装配——注册三态测试只作「服务在场」标记消费） */
export function stubSpecsService(): ForgeSpecsService {
  const services = assembleSpecServices({ dbFile: ':memory:' })
  if (services === undefined) throw new Error('expected spec services assembly')
  return services.specs
}

/** 接口级替身任务卡（守卫只判非空——零字段消费，形随 lib-api TaskCard 行） */
export function stubTaskCard(taskId: string): TaskCard {
  return {
    taskId,
    slug: taskId,
    localId: taskId,
    title: taskId,
    taskType: 'chore',
    taskStatus: 'in_progress',
    prerequisites: [],
    sessionCount: 0,
  }
}

export type { SpecAssembly }
