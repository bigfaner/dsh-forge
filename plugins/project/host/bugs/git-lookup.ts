// bugs 域 git 解析径叶子件（只读封闭子命令集；core 同刻度承袭）——service 单向消费，
// 反向零依赖（依赖单向红线）。
import { execFile as execFileCallback } from 'node:child_process'
import { parseWorktreePorcelain } from '@dsh-forge/lib-path/project-root'

/** git 只读子命令封闭集（本域用 config/worktree/branch/show——均只读语义） */
export const GIT_BUG_SUBCOMMANDS = [
  'config',
  'worktree',
  'branch',
  'show',
] as const

/** 只读查找超时（git-lookup 同刻度 2s） */
export const GIT_BUG_TIMEOUT_MS = 2000

/** commit hash 形校验（7-40 位十六进制——RPC 读面入参防脏） */
export const COMMIT_HASH_RE = /^[0-9a-fA-F]{7,40}$/

/** 双缺席身份占位（reporter/fixer NOT NULL——git 可选依赖 fail-soft 落值） */
export const GIT_IDENTITY_FALLBACK = '(unknown)'

/** execFile 注入面（恒 (command, args 数组, options, callback) 四参） */
export type GitExecFile = (
  command: string,
  args: readonly string[],
  options: { cwd: string; timeout: number },
  callback: (
    error: (Error & { code?: string | number | null }) | null,
    stdout: string,
    stderr: string,
  ) => void,
) => void

/** 生产 execFile（[...args] 拷贝入参——数组参字面锚；windowsHide：宿主主进程无控制台，裸启 git 即弹窗） */
export const defaultExecFile: GitExecFile = (
  command,
  args,
  options,
  callback,
) => {
  execFileCallback(
    command,
    [...args],
    { ...options, windowsHide: true },
    callback,
  )
}

/** git 单子命令运行（恒数组参零 shell 拼接；ENOENT/失败/超时同路 → null——可选依赖） */
export function runGit(
  execFile: GitExecFile,
  cwd: string,
  args: readonly string[],
): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        'git',
        args,
        { cwd, timeout: GIT_BUG_TIMEOUT_MS },
        (error, stdout) => {
          resolve(error !== null || stdout === '' ? null : stdout)
        },
      )
    } catch {
      resolve(null) // 注入面同步异常同路回退
    }
  })
}

/**
 * 身份解析（git config user.name，缺席回退 user.email，双缺席 '(unknown)'）。
 * 输出 trim 后取首行——config 值即单行。
 */
export async function resolveGitIdentity(
  execFile: GitExecFile,
  cwd: string,
): Promise<string> {
  for (const key of ['user.name', 'user.email']) {
    const out = await runGit(execFile, cwd, ['config', key])
    const line = out?.split('\n')[0]?.trim()
    if (line !== undefined && line !== '') return line
  }
  return GIT_IDENTITY_FALLBACK
}

/** fixed 证据（hash 锚定反查产物） */
export interface FixEvidence {
  readonly worktree?: string
  readonly branch?: string
}

/**
 * fixed 证据反查（commit_hash 锚）：
 * ① `git worktree list --porcelain` 空行分块，HEAD==hash（大小写不敏感 trim 比较）命中 →
 *    worktree + branch 短名；
 * ② 未命中 → `git branch --contains <hash>` 首非空行剥前缀 → branch、worktree 置空；
 * ③ 双径全败（git 缺席/hash 未知）→ 证据双缺（不拒写——fixed 行照落）。
 */
export async function resolveFixEvidence(
  execFile: GitExecFile,
  q: { readonly cwd: string; readonly commitHash: string },
): Promise<FixEvidence> {
  const hash = q.commitHash.trim().toLowerCase()
  const porcelain = await runGit(execFile, q.cwd, [
    'worktree',
    'list',
    '--porcelain',
  ])
  if (porcelain !== null) {
    for (const entry of parseWorktreePorcelain(porcelain)) {
      if (entry.head.toLowerCase() === hash) {
        return {
          worktree: entry.path,
          ...(entry.branch !== undefined &&
          entry.branch.startsWith('refs/heads/')
            ? { branch: entry.branch.slice('refs/heads/'.length) }
            : {}),
        }
      }
    }
  }
  // 回退：branch --contains（worktree 置空——提交后分支又推进的既定语义）
  const contains = await runGit(execFile, q.cwd, ['branch', '--contains', hash])
  const line = contains?.split('\n').find((l) => l.trim() !== '')
  const branchName = line?.replace(/^\*\s*/, '').trim()
  return branchName !== undefined && branchName !== ''
    ? { branch: branchName }
    : {}
}
