// forge/retro-done 监听体工厂单元锚（goal-auto-confirm-on-retro-done 2.7）：
// 经 makeRetroDoneAutoConfirmHandler 注入缝注入抛错确认依赖桩，断言监听体调用不抛出、
// 错误级诊断恰一条（沿用 forge-event-listeners.test.ts 的容错断言口径）；另覆盖
// ERR_SPEC_NOT_FOUND 静默档与 spec 不存在（缺省动词返回空）零诊断。
// seed 径：被装服务同 config 文件库直连域装配（同 forge-event-listeners.test.ts 配方）。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assembleSpecServices,
  type SpecAssembly,
} from '../../host/assembly/default-assembly.js'
import { makeRetroDoneAutoConfirmHandler } from '../../host/index.js'
import type { RetroDonePayload } from '@dsh-forge/lib-api/plugin-events'
import { createSpecHostCtxStub } from '../support/index.js'
import { SpecError } from '../../host/domain/specs/errors.js'
import type { AutoConfirmedGoal } from '../../host/domain/specs/goal-auto-confirm.js'
import type { GoalVerbDeps } from '../../host/domain/specs/goal-advance.js'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      })
    } catch {
      // tmp 目录清理 best-effort（Windows 句柄延迟释放 EPERM 不炸测试）
    }
  }
})

interface DiagLine {
  line: string
  level: string | undefined
}

/** 真实 spec 域装配（文件库——与生产同 config；只作 deps 组装的真实底座，确认动词由注入缝替换） */
function mountServices(): {
  services: SpecAssembly
  diag: DiagLine[]
} {
  const home = mkdtempSync(join(tmpdir(), 'retro-done-listener-home-'))
  dirs.push(home)
  const diag: DiagLine[] = []
  const services = assembleSpecServices({
    home: join(home, 'home'),
    dbFile: join(home, 'spec.db'),
    resolveWsPath: (projectKey: string) => join(home, 'ws', projectKey),
  })!
  return { services, diag }
}

const payloadOf = (slug: string): RetroDonePayload => ({
  projectKey: 'proj-1',
  containerSlug: slug,
})

/** 注入缝桩签名（与缺省事件确认动词同型） */
type ConfirmStub = (
  deps: GoalVerbDeps,
  input: { projectKey: string; specSlug: string },
) => AutoConfirmedGoal[]

/** 监听体宿主 ctx 替身（SpecHostContext 消费面全量构造——handlers 注册留痕不外溢） */
function retroDoneCtx() {
  return createSpecHostCtxStub().ctx
}

describe('makeRetroDoneAutoConfirmHandler（监听体 fail-soft 单元锚）', () => {
  it('确认依赖抛错：监听体调用不抛出、错误级诊断恰一条', () => {
    const { services, diag } = mountServices()
    const boom: ConfirmStub = () => {
      throw new Error('db 故障桩')
    }
    const handlerInjected = makeRetroDoneAutoConfirmHandler(
      retroDoneCtx(),
      services,
      (line, level) => diag.push({ line, level }),
      boom,
    )
    expect(() => handlerInjected(payloadOf('alpha'))).not.toThrow()
    const errorLines = diag.filter((l) => l.level === 'error')
    expect(errorLines).toHaveLength(1)
    expect(errorLines[0]!.line).toContain('监听体异常')
    expect(diag.some((l) => l.level === 'warn')).toBe(false)
  })

  it('ERR_SPEC_NOT_FOUND（容器不是 spec）：静默跳过——零诊断留痕、发射方不炸', () => {
    const { services, diag } = mountServices()
    const notFound: ConfirmStub = () => {
      throw new SpecError('ERR_SPEC_NOT_FOUND', '容器不是 spec', {})
    }
    const handler = makeRetroDoneAutoConfirmHandler(
      retroDoneCtx(),
      services,
      (line, level) => diag.push({ line, level }),
      notFound,
    )
    expect(() => handler(payloadOf('not-a-spec'))).not.toThrow()
    expect(diag).toEqual([])
  })

  it('冻结拒绝（ERR_SPEC_ARCHIVED_FROZEN）：不向发射方抛出、错误级诊断恰一条', () => {
    const { services, diag } = mountServices()
    const frozen: ConfirmStub = () => {
      throw new SpecError(
        'ERR_SPEC_ARCHIVED_FROZEN',
        '冻结态（discarded）写面拒绝：demo-spec',
        { slug: 'demo-spec', status: 'discarded' },
      )
    }
    const handler = makeRetroDoneAutoConfirmHandler(
      retroDoneCtx(),
      services,
      (line, level) => diag.push({ line, level }),
      frozen,
    )
    expect(() => handler(payloadOf('demo-spec'))).not.toThrow()
    const errorLines = diag.filter((l) => l.level === 'error')
    expect(errorLines).toHaveLength(1)
    expect(errorLines[0]!.line).toContain('冻结态（discarded）写面拒绝')
  })

  it('载荷双键映射：confirm 收到 projectKey 原值与 specSlug = containerSlug', () => {
    const { services, diag } = mountServices()
    const seen: Array<{ projectKey: string; specSlug: string }> = []
    const record: ConfirmStub = (_deps, input) => {
      seen.push(input)
      return []
    }
    const handler = makeRetroDoneAutoConfirmHandler(
      retroDoneCtx(),
      services,
      (line, level) => diag.push({ line, level }),
      record,
    )
    handler(payloadOf('alpha'))
    expect(seen).toEqual([{ projectKey: 'proj-1', specSlug: 'alpha' }])
    expect(diag).toEqual([])
  })

  it('spec 不存在（缺省动词）：静默返回零写零诊断——不外抛不留痕', () => {
    const { services, diag } = mountServices()
    const handler = makeRetroDoneAutoConfirmHandler(
      retroDoneCtx(),
      services,
      (line, level) => diag.push({ line, level }),
    )
    expect(() => handler(payloadOf('no-such-spec'))).not.toThrow()
    expect(diag).toEqual([])
  })
})
