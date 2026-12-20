import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { submitTask } from '../../host/domain/tasks/submit.js'
import { GateRerunMismatchError } from '../../host/domain/tasks/errors.js'
import { createGateRerunVerifier } from '../../host/tools/gate-rerun.js'
import type { VerifyGateClaimFace } from '../../host/tools/gate-rerun.js'
import { noopWorkerTreeGuard } from '../../host/spawn/job-tree.js'
import type { WorkerTreeGuard } from '../../host/spawn/job-tree.js'
import type { DiagEventPayload } from '../../host/domain/tasks/types.js'
import {
  createTasksHarness,
  seedTask,
  type TasksHarness,
} from '../domain-tasks/harness.js'

function seedInProgressCard(h: TasksHarness): void {
  seedTask(h, 'feat-x', '1.1', {
    status: 'in_progress',
    acJson: JSON.stringify(['AC-1']),
    tiers: ['function'],
  })
}

const SUCCESS_INPUT = {
  result: 'success' as const,
  summary: 'done',
  gate: { test: true },
  acceptanceCriteria: [{ criterion: 'AC-1', met: true, evidence: 'vitest' }],
  runtimeEvidence: {
    face: 'public-api' as const,
    artifacts: ['tests/a.test.ts'],
    tiers: { unit: ['tests/a.test.ts'] },
  },
}

describe('submitTask 结算门机械校验（声明与实测不符 = 拒绝结算）', () => {
  it('复跑实测红（ok=false）：抛 GateRerunMismatchError，任务保持 in_progress 零结算落库', async () => {
    const h = createTasksHarness()
    try {
      seedInProgressCard(h)
      await expect(
        submitTask(
          {
            ...h.verbDeps,
            verifyGateClaim: async () => ({
              ok: false,
              message: 'vitest run tests/a.test.ts → 1 failed',
            }),
          },
          {
            projectKey: h.projectKey,
            taskRef: { slug: 'feat-x', localId: '1.1' },
            ...SUCCESS_INPUT,
          },
        ),
      ).rejects.toBeInstanceOf(GateRerunMismatchError)
      expect(
        h.db
          .prepare(
            `SELECT task_status FROM task_tasks WHERE slug = 'feat-x' AND local_id = '1.1'`,
          )
          .get(),
      ).toMatchObject({ task_status: 'in_progress' })
    } finally {
      h.dispose()
    }
  })

  it('复跑实测绿（ok=true）：正常结算 completed', async () => {
    const h = createTasksHarness()
    try {
      seedInProgressCard(h)
      const result = await submitTask(
        {
          ...h.verbDeps,
          verifyGateClaim: async () => ({ ok: true }),
        },
        {
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '1.1' },
          ...SUCCESS_INPUT,
        },
      )
      expect(result.status).toBe('completed')
    } finally {
      h.dispose()
    }
  })

  it('声明 test 门未带（gate.test !== true）或零证据测试路径：门不触发零行为变化', async () => {
    const h = createTasksHarness()
    let calls = 0
    try {
      seedTask(h, 'feat-x', '1.1', { status: 'in_progress' })
      await submitTask(
        {
          ...h.verbDeps,
          verifyGateClaim: async () => {
            calls += 1
            return { ok: false, message: 'should not be called' }
          },
        },
        {
          projectKey: h.projectKey,
          taskRef: { slug: 'feat-x', localId: '1.1' },
          result: 'success',
          summary: 'done',
          gate: { test: false },
          acceptanceCriteria: [
            { criterion: 'AC-1', met: true, evidence: 'vitest' },
          ],
        },
      )
      expect(calls).toBe(0)
    } finally {
      h.dispose()
    }
  })
})

describe('gate-rerun 生产实现（vitest 定向复跑——spawn 缝注入集成）', () => {
  function tempCheckout(): string {
    const root = mkdtempSync(join(tmpdir(), 'gate-rerun-'))
    mkdirSync(join(root, 'node_modules', 'vitest'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'vitest', 'vitest.mjs'), '// stub')
    return root
  }

  it('复跑退出码 0 → ok:true；退出码非 0 → ok:false 带失败摘录诊断', async () => {
    const root = tempCheckout()
    try {
      const verifier = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => noopWorkerTreeGuard(),
        spawn: async () => ({
          kind: 'exit' as const,
          code: 0,
          output: 'Tests  3 passed',
        }),
      })
      expect(
        await verifier({
          projectKey: 'pk',
          taskRef: { slug: 'feat-x', localId: '1.1' },
          testPaths: ['tests/a.test.ts'],
        }),
      ).toEqual({ ok: true })

      const failing = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => noopWorkerTreeGuard(),
        spawn: async () => ({
          kind: 'exit' as const,
          code: 1,
          output: 'FAIL tests/a.test.ts > x\nTests  1 failed',
        }),
      })
      const verdict = await failing({
        projectKey: 'pk',
        taskRef: { slug: 'feat-x', localId: '1.1' },
        testPaths: ['tests/a.test.ts'],
      })
      expect(verdict.ok).toBe(false)
      if (verdict.ok === false) expect(verdict.message).toContain('1 failed')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('vitest 入口不在检出根 → fail-soft ok:true（核销不可得 ≠ 实测不符，不误拒）', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gate-rerun-empty-'))
    try {
      const verifier: VerifyGateClaimFace = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => noopWorkerTreeGuard(),
        spawn: async () => ({ kind: 'exit' as const, code: 0, output: '' }),
      })
      expect(
        await verifier({
          projectKey: 'pk',
          taskRef: { slug: 'feat-x', localId: '1.1' },
          testPaths: ['tests/a.test.ts'],
        }),
      ).toEqual({ ok: true })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('spawn error → 环境不可核验 fail-soft ok:true + warn 诊断（核销不可得 ≠ 实测不符，不拒写）', async () => {
    const root = tempCheckout()
    try {
      const diags: DiagEventPayload[] = []
      const verifier = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => noopWorkerTreeGuard(),
        spawn: async () => ({
          kind: 'spawn-error' as const,
          code: -1,
          output: 'spawn error: Error: spawn EPERM',
        }),
        onDiag: (payload) => diags.push(payload),
      })
      expect(
        await verifier({
          projectKey: 'pk',
          taskRef: { slug: 'feat-x', localId: '1.1' },
          testPaths: ['tests/a.test.ts'],
        }),
      ).toEqual({ ok: true })
      expect(diags).toHaveLength(1)
      expect(diags[0]).toMatchObject({
        level: 'warn',
        event: 'gate-rerun-unavailable',
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('复跑超时（整树回收）→ 同口径环境不可核验 fail-soft ok:true + warn 诊断', async () => {
    const root = tempCheckout()
    try {
      const diags: DiagEventPayload[] = []
      const verifier = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => noopWorkerTreeGuard(),
        spawn: async () => ({
          kind: 'timeout' as const,
          code: -1,
          output: '[gate-rerun] timeout after 900000ms — killed',
        }),
        onDiag: (payload) => diags.push(payload),
      })
      expect(
        await verifier({
          projectKey: 'pk',
          taskRef: { slug: 'feat-x', localId: '1.1' },
          testPaths: ['tests/a.test.ts'],
        }),
      ).toEqual({ ok: true })
      expect(diags).toHaveLength(1)
      expect(diags[0]).toMatchObject({
        level: 'warn',
        event: 'gate-rerun-unavailable',
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('复跑子进程经进程树守卫整树回收：spawn 面收守卫、终态 reclaim 恰一次', async () => {
    const root = tempCheckout()
    try {
      let receivedGuard: WorkerTreeGuard | undefined
      let reclaimCalls = 0
      const noop = noopWorkerTreeGuard()
      const trackedGuard: WorkerTreeGuard = {
        ...noop,
        reclaim: async () => {
          reclaimCalls += 1
          return true
        },
      }
      const verifier = createGateRerunVerifier({
        resolveCheckoutRoot: async () => root,
        createTreeGuard: () => trackedGuard,
        spawn: async (_command, _args, _cwd, treeGuard) => {
          receivedGuard = treeGuard
          return { kind: 'exit' as const, code: 0, output: '' }
        },
      })
      expect(
        await verifier({
          projectKey: 'pk',
          taskRef: { slug: 'feat-x', localId: '1.1' },
          testPaths: ['tests/a.test.ts'],
        }),
      ).toEqual({ ok: true })
      expect(receivedGuard).toBe(trackedGuard)
      expect(reclaimCalls).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
