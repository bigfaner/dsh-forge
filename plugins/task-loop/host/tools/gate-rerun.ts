import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type {
  DiagEventPayload,
  GateVerificationInput,
  GateVerificationVerdict,
} from '../domain/tasks/types.js'

export type VerifyGateClaimFace = (
  input: GateVerificationInput,
) => Promise<GateVerificationVerdict>

export interface GateRerunSpawnResult {
  readonly code: number
  readonly output: string
}

export type GateRerunSpawn = (
  command: string,
  args: readonly string[],
  cwd: string,
) => Promise<GateRerunSpawnResult>

const RERUN_TIMEOUT_MS = 900_000
const OUTPUT_TAIL_CHARS = 4000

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
  const tail =
    output.length > OUTPUT_TAIL_CHARS
      ? `…${output.slice(-OUTPUT_TAIL_CHARS)}`
      : output
  return tail.trim()
}

export function createGateRerunVerifier(deps: {
  readonly resolveCheckoutRoot: (
    projectKey: string,
  ) => Promise<string | undefined>
  readonly spawn?: GateRerunSpawn
  readonly onDiag?: (payload: DiagEventPayload) => void
}): VerifyGateClaimFace {
  const runOnce = deps.spawn ?? defaultSpawn
  return async (
    input: GateVerificationInput,
  ): Promise<GateVerificationVerdict> => {
    const checkoutRoot = await deps.resolveCheckoutRoot(input.projectKey)
    if (checkoutRoot === undefined || checkoutRoot.trim() === '') {
      deps.onDiag?.({
        level: 'warn',
        event: 'gate-rerun-unavailable',
        message: `结算门复跑降级：检出根解析不出（${input.taskRef.slug}/${input.taskRef.localId}）——核销不可得 ≠ 实测不符，放行不拒（fail-soft）`,
      })
      return { ok: true }
    }
    const vitestEntry = join(
      checkoutRoot,
      'node_modules',
      'vitest',
      'vitest.mjs',
    )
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
