// tools · 结算质量门复跑核验生产实现（缺口五）：worker 结算声明 gate.test=true 时，
// 循环侧以检出根的 vitest 定向复跑声明测试路径（run-once，进程内注入 spawn 缝——
// 测试替身只落测试进程）。裁决不可伪造：复跑由循环进程执行，声明无法替代实测。
// fail-soft 边界：检出根/vitest 入口不可得 = 核销不可得 ≠ 实测不符——warn 留痕放行，
// 不误拒（误判面 = 仅复跑实测非绿才拒写，诊断带失败摘录）。
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type {
  DiagEventPayload,
  GateVerificationInput,
  GateVerificationVerdict,
} from '../domain/tasks/types.js'

/** 结算质量门复跑核验面（域 TasksVerbDeps.verifyGateClaim 同形——生产实现由此工厂产出） */
export type VerifyGateClaimFace = (
  input: GateVerificationInput,
) => Promise<GateVerificationVerdict>

/** 复跑进程结果（退出码 + 合并输出） */
export interface GateRerunSpawnResult {
  readonly code: number
  readonly output: string
}

/** spawn 缝（注入可替换——测试替身；生产 = node:child_process 直调 run-once） */
export type GateRerunSpawn = (
  command: string,
  args: readonly string[],
  cwd: string,
) => Promise<GateRerunSpawnResult>

/** 复跑超时上界（run-once 纪律——超时 kill 进程计非绿） */
const RERUN_TIMEOUT_MS = 900_000

/** 失败摘录限幅（输出尾段——诊断面不吞全量长输出） */
const OUTPUT_TAIL_CHARS = 4000

/** 生产 spawn（windowsHide 直调 node 入口、零 cmd 壳——AGENTS §2；超时 kill 计非绿） */
const defaultSpawn: GateRerunSpawn = (command, args, cwd) =>
  new Promise<GateRerunSpawnResult>((resolve) => {
    const child = spawn(command, [...args], { cwd, windowsHide: true })
    let output = ''
    child.stdout?.on('data', (chunk) => {
      output += String(chunk)
    })
    child.stderr?.on('data', (chunk) => {
      output += String(chunk)
    })
    const timer = setTimeout(() => {
      child.kill()
      output += `\n[gate-rerun] timeout after ${String(RERUN_TIMEOUT_MS)}ms — killed`
    }, RERUN_TIMEOUT_MS)
    child.on('error', (cause) => {
      clearTimeout(timer)
      resolve({ code: -1, output: `${output}\nspawn error: ${String(cause)}` })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, output })
    })
  })

function outputTailOf(output: string): string {
  const tail = output.length > OUTPUT_TAIL_CHARS
    ? `…${output.slice(-OUTPUT_TAIL_CHARS)}`
    : output
  return tail.trim()
}

/**
 * 建结算质量门复跑核验器（default-assembly 生产接线；spawn 缺席 = 生产直调）。
 * 判定：复跑退出码 0 = 实测绿；非 0（含超时/spawn 故障）= 实测不符 → 拒写。
 */
export function createGateRerunVerifier(deps: {
  readonly resolveCheckoutRoot: (
    projectKey: string,
  ) => Promise<string | undefined>
  readonly spawn?: GateRerunSpawn
  readonly onDiag?: (payload: DiagEventPayload) => void
}): VerifyGateClaimFace {
  const runOnce = deps.spawn ?? defaultSpawn
  return async (input: GateVerificationInput): Promise<GateVerificationVerdict> => {
    const checkoutRoot = await deps.resolveCheckoutRoot(input.projectKey)
    if (checkoutRoot === undefined || checkoutRoot.trim() === '') {
      deps.onDiag?.({
        level: 'warn',
        event: 'gate-rerun-unavailable',
        message: `结算门复跑降级：检出根解析不出（${input.taskRef.slug}/${input.taskRef.localId}）——核销不可得 ≠ 实测不符，放行不拒（fail-soft）`,
      })
      return { ok: true }
    }
    const vitestEntry = join(checkoutRoot, 'node_modules', 'vitest', 'vitest.mjs')
    if (!existsSync(vitestEntry)) {
      deps.onDiag?.({
        level: 'warn',
        event: 'gate-rerun-unavailable',
        message: `结算门复跑降级：vitest 入口不在检出根（${vitestEntry}）——核销不可得 ≠ 实测不符，放行不拒（fail-soft）`,
      })
      return { ok: true }
    }
    const result = await runOnce(
      process.execPath,
      [vitestEntry, 'run', ...input.testPaths],
      checkoutRoot,
    )
    if (result.code === 0) return { ok: true }
    return {
      ok: false,
      message: `vitest run ${input.testPaths.join(' ')}（exit ${String(result.code)}）：\n${outputTailOf(result.output)}`,
    }
  }
}
