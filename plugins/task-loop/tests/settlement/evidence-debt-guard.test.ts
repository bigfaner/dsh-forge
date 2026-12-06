// bug 82e26739（e2e 欠账卡伪清账）定向单测——两种伪清形态的结算门：
// ① evidence_debt 申报 specs 指向非 e2e 执行树（vitest 单测/源码文件）→ submit_task 直接拒写
//    （入参校验，错误信息写明原因与改法）；
// ② 欠账卡（context E2E_DEBT_SOURCE 在场）无验收判据（ac_json 空）→ 不得结算 success。
// e2e spec 判定口径：仓内既定划分——Playwright 旅程 *.spec.ts（e2e/specs 执行树，suite
// 相对路径形如 specs/a.spec.ts 亦合法）；vitest 单测为 *.test.ts（vitest.config.ts include 面）。
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { submitTask } from '../../host/domain/tasks/submit.js'
import {
  EvidenceDebtCheckoutRootUnavailableError,
  EvidenceDebtSpecFileInvalidError,
} from '../../host/domain/tasks/errors.js'
import { createTasksHarness, seedTask } from '../domain-tasks/harness.js'

const DEBT_SOURCE_CONTEXT = JSON.stringify({
  E2E_DEBT_SOURCE: 'feat-x/2.5',
  E2E_DEBT_SPECS: 'e2e/specs/a.spec.ts',
})

function inProgressDebtCard(
  h: ReturnType<typeof createTasksHarness>,
  acJson: string | null,
): { slug: string; localId: string } {
  seedTask(h, 'feat-x', '2.6', {
    status: 'in_progress',
    type: 'test-run',
    contextJson: DEBT_SOURCE_CONTEXT,
    acJson,
  })
  return { slug: 'feat-x', localId: '2.6' }
}

function inProgressPlainCard(h: ReturnType<typeof createTasksHarness>): {
  slug: string
  localId: string
} {
  seedTask(h, 'feat-x', '2.7', {
    status: 'in_progress',
    type: 'coding-feature',
  })
  return { slug: 'feat-x', localId: '2.7' }
}

describe('bug 82e26739 · evidence_debt 伪清账结算门', () => {
  it('evidence_debt.specs 指向 vitest 单测文件 → 拒写（ERR_EVIDENCE_DEBT_SPEC_NOT_E2E，含原因与改法）', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressPlainCard(h)
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: 'success',
          summary: '跑绿了单测',
          evidenceDebt: {
            suite: 'e2e',
            specs: ['plugins/task-loop/tests/dispatch/settle-e2e-debt.test.ts'],
          },
        }),
      ).rejects.toThrow(/evidence_debt\.specs/)
    } finally {
      h.dispose()
    }
  })

  it('evidence_debt.specs 指向源码文件 → 拒写', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressPlainCard(h)
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: 'success',
          summary: '改了源码',
          evidenceDebt: {
            suite: 'e2e',
            specs: ['plugins/task-loop/host/dispatch-core/settle.ts'],
          },
        }),
      ).rejects.toThrow(/e2e/)
    } finally {
      h.dispose()
    }
  })

  it('evidence_debt.specs 指向 e2e/ 下含容器 slug 段的 Playwright spec → 放行', async () => {
    const h = createTasksHarness()
    const root = mkdtempSync(join(tmpdir(), 'debt-specs-pass-'))
    try {
      const specRel = 'e2e/specs/feat-x/a.spec.ts'
      const specAbs = join(root, ...specRel.split('/'))
      mkdirSync(join(specAbs, '..'), { recursive: true })
      writeFileSync(specAbs, '')
      const ref = inProgressPlainCard(h)
      const deps = { ...h.verbDeps, resolveCheckoutRoot: async () => root }
      const result = await submitTask(deps, {
        gate: { test: true },
        projectKey: h.projectKey,
        taskRef: ref,
        result: 'success',
        summary: '实现完成，真机 e2e 欠账',
        evidenceDebt: { suite: 'e2e', specs: [specRel] },
      })
      expect(result.status).toBe('completed')
    } finally {
      h.dispose()
    }
  })

  it('欠账卡（E2E_DEBT_SOURCE 在场）ac_json 空 → success 拒写（ERR_EVIDENCE_DEBT_CARD_AC_REQUIRED）', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressDebtCard(h, null)
      await expect(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: 'success',
          summary: '过自动债务任务',
        }),
      ).rejects.toThrow(/acceptance criteria/)
    } finally {
      h.dispose()
    }
  })

  it('欠账卡带验收判据 + ac_results 全 met → success 放行', async () => {
    const h = createTasksHarness()
    try {
      const ac = JSON.stringify(['在官方宿主内实际执行被测路径并留取证产物'])
      const ref = inProgressDebtCard(h, ac)
      const result = await submitTask(h.verbDeps, {
        projectKey: h.projectKey,
        taskRef: ref,
        result: 'success',
        summary: '真机 e2e 已执行并留取证',
        gate: { test: true },
        acceptanceCriteria: [
          { criterion: '在官方宿主内实际执行被测路径并留取证产物', met: true },
        ],
      })
      expect(result.status).toBe('completed')
    } finally {
      h.dispose()
    }
  })

  it('普通卡（非欠账卡）无验收判据 → 结算行为不变（不设新门）', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressPlainCard(h)
      const result = await submitTask(h.verbDeps, {
        gate: { test: true },
        projectKey: h.projectKey,
        taskRef: ref,
        result: 'success',
        summary: '普通卡零 AC 直通',
      })
      expect(result.status).toBe('completed')
    } finally {
      h.dispose()
    }
  })
})

/**
 * 欠账声明门逐文件盘面校验（loop-mechanics-followups §一——检出根注入缝 + 临时检出根）：
 * 断言形态 = toThrow(EvidenceDebtSpecFileInvalidError) + data.violations 形状
 * （violation = { spec, reasons: ("missing" | "slug-segment-miss")[] }，architecture §1.5）；
 * 错误信息断言以声明 specs 原文出现（含其分隔符形态），不写死宿主分隔符。
 */
describe('欠账声明门 · 逐文件盘面校验', () => {
  /** 起带检出根注入缝的夹具：resolveCheckoutRoot 指向临时目录，specs 按布局真建/不建 */
  function harnessWithRoot(files: readonly string[]): {
    h: ReturnType<typeof createTasksHarness>
    ref: { slug: string; localId: string }
    deps: ReturnType<typeof createTasksHarness>['verbDeps']
    dispose(): void
  } {
    const h = createTasksHarness()
    const root = mkdtempSync(join(tmpdir(), 'debt-specs-'))
    for (const rel of files) {
      const abs = join(root, ...rel.split('/'))
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, '')
    }
    return {
      h,
      ref: inProgressPlainCard(h),
      deps: { ...h.verbDeps, resolveCheckoutRoot: async () => root },
      dispose: () => h.dispose(),
    }
  }

  function errorOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.catch((e: unknown) => e)
  }

  it('#1 文件不存在 → 拒写，violations 恰 1 项 reasons=[missing]，错误信息写明缺失文件', async () => {
    const fx = harnessWithRoot([])
    try {
      const error = await errorOf(
        submitTask(fx.deps, {
          projectKey: fx.h.projectKey,
          taskRef: fx.ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: {
            suite: 'e2e',
            specs: ['e2e/specs/feat-x/race-window.spec.ts'],
          },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      expect(
        (error as EvidenceDebtSpecFileInvalidError).data.violations,
      ).toEqual([
        { spec: 'e2e/specs/feat-x/race-window.spec.ts', reasons: ['missing'] },
      ])
      expect((error as EvidenceDebtSpecFileInvalidError).message).toContain(
        'e2e/specs/feat-x/race-window.spec.ts',
      )
    } finally {
      fx.dispose()
    }
  })

  it('#2 文件存在但路径段不含容器 slug → 拒写，reasons=[slug-segment-miss]，信息写明未命中', async () => {
    const rel = 'e2e/specs/other/race-window.spec.ts'
    const fx = harnessWithRoot([rel])
    try {
      const error = await errorOf(
        submitTask(fx.deps, {
          projectKey: fx.h.projectKey,
          taskRef: fx.ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: { suite: 'e2e', specs: [rel] },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      expect(
        (error as EvidenceDebtSpecFileInvalidError).data.violations,
      ).toEqual([{ spec: rel, reasons: ['slug-segment-miss'] }])
      expect((error as EvidenceDebtSpecFileInvalidError).message).toContain(
        '路径段未命中容器 slug',
      )
    } finally {
      fx.dispose()
    }
  })

  it('#3 路径段只是 slug 子串（feat-x-suffix）→ 判未命中，不因子串放行', async () => {
    const rel = 'e2e/specs/feat-x-suffix/race-window.spec.ts'
    const fx = harnessWithRoot([rel])
    try {
      const error = await errorOf(
        submitTask(fx.deps, {
          projectKey: fx.h.projectKey,
          taskRef: fx.ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: { suite: 'e2e', specs: [rel] },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      expect(
        (error as EvidenceDebtSpecFileInvalidError).data.violations,
      ).toEqual([{ spec: rel, reasons: ['slug-segment-miss'] }])
    } finally {
      fx.dispose()
    }
  })

  it('#4 两个文件各因一项不过 → 一次报齐，violations 恰 2 项且顺序对应 specs', async () => {
    const missing = 'e2e/specs/feat-x/missing-a.spec.ts'
    const mismatch = 'e2e/specs/feat-x-mismatch.spec.ts'
    const fx = harnessWithRoot([mismatch])
    try {
      const error = await errorOf(
        submitTask(fx.deps, {
          projectKey: fx.h.projectKey,
          taskRef: fx.ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: { suite: 'e2e', specs: [missing, mismatch] },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      expect(
        (error as EvidenceDebtSpecFileInvalidError).data.violations,
      ).toEqual([
        { spec: missing, reasons: ['missing'] },
        { spec: mismatch, reasons: ['slug-segment-miss'] },
      ])
      expect((error as EvidenceDebtSpecFileInvalidError).message).toContain(
        missing,
      )
      expect((error as EvidenceDebtSpecFileInvalidError).message).toContain(
        mismatch,
      )
    } finally {
      fx.dispose()
    }
  })

  it('缝缺席纪律：evidenceDebt 在场而 resolveCheckoutRoot 缺席 → ERR_EVIDENCE_DEBT_CHECKOUT_ROOT_UNAVAILABLE，不静默放行', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressPlainCard(h)
      const error = await errorOf(
        submitTask(h.verbDeps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: { suite: 'e2e', specs: ['e2e/specs/feat-x/a.spec.ts'] },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtCheckoutRootUnavailableError)
      expect((error as EvidenceDebtCheckoutRootUnavailableError).code).toBe(
        'ERR_EVIDENCE_DEBT_CHECKOUT_ROOT_UNAVAILABLE',
      )
    } finally {
      h.dispose()
    }
  })

  it('缝缺席纪律：检出根解析为 undefined → 同样拒写不放行', async () => {
    const h = createTasksHarness()
    try {
      const ref = inProgressPlainCard(h)
      const deps = { ...h.verbDeps, resolveCheckoutRoot: async () => undefined }
      const error = await errorOf(
        submitTask(deps, {
          projectKey: h.projectKey,
          taskRef: ref,
          result: 'success',
          summary: '真机 e2e 欠账',
          gate: { test: true },
          evidenceDebt: { suite: 'e2e', specs: ['e2e/specs/feat-x/a.spec.ts'] },
        }),
      )
      expect(error).toBeInstanceOf(EvidenceDebtCheckoutRootUnavailableError)
    } finally {
      h.dispose()
    }
  })

  it('校验只读：被拒后 spec 文件仍在原布局、内容不变，再提交结果一致', async () => {
    const rel = 'e2e/specs/other/race-window.spec.ts'
    const fx = harnessWithRoot([rel])
    try {
      const input = {
        projectKey: fx.h.projectKey,
        taskRef: fx.ref,
        result: 'success',
        summary: '真机 e2e 欠账',
        gate: { test: true },
        evidenceDebt: { suite: 'e2e', specs: [rel] },
      } as const
      const first = await errorOf(submitTask(fx.deps, input))
      expect(first).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      const second = await errorOf(submitTask(fx.deps, input))
      expect(second).toBeInstanceOf(EvidenceDebtSpecFileInvalidError)
      expect(
        (second as EvidenceDebtSpecFileInvalidError).data.violations,
      ).toEqual([{ spec: rel, reasons: ['slug-segment-miss'] }])
    } finally {
      fx.dispose()
    }
  })
})
