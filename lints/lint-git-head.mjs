#!/usr/bin/env node
// HEAD 归属守卫（G0）——工作区的 HEAD 必须挂在分支上，游离 HEAD 即违规。
// 判例 bug 36c1827e：共享 worktree 里 `git checkout <提交哈希>` 后没切回分支，其后 10 个提交只挂在
// 游离 HEAD 上、不属于任何分支；全部质量门照样通过，直到有人 push 才暴露。
// 本项目每个 worktree 对应一条分支，游离 HEAD 从不是合法工作状态。要对比历史用
// `git show <提交>:<路径>` 或 `git diff <提交> -- <路径>`，不检出提交。
// 规则两条（判定经 git 命令输出，不读 .git 文件——worktree 布局下 .git 是文件）：
//   1. 当前工作区：`git symbolic-ref --quiet HEAD` 非零退出 = HEAD 游离；
//   2. 同仓全部 worktree：`git worktree list --porcelain` 中带 detached 标记的条目逐个点名
//      （其它 worktree 游离时提交同样会悬空，只查当前工作区拦不住）。
// 非 git 工作区按环境问题报错（本项目恒为 git 仓库）。
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TAG = '[git-head-lint]'
const RECOVER =
  '恢复：git switch <分支>（分支落后于 HEAD 时用 git switch -C <分支> 快进，先确认 HEAD 未独有提交会丢）；对比历史用 git show 或 git diff <提交> -- <路径>，不检出提交'

/** 路径归一（分隔符统一；大小写只在 win32 归一——porcelain 路径与 resolve 结果在 Windows 上拼写可能不同） */
function normPath(p) {
  const unified = p.split('\\').join('/').replace(/\/+$/, '')
  if (process.platform === 'win32') {
    return unified.toLowerCase()
  }
  return unified
}

function gitOf(root) {
  return (...args) => {
    const r = spawnSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    })
    return { status: r.status, out: r.stdout ?? '' }
  }
}

/**
 * 判定本体（root 可注入——selftest 在临时仓库上构造负样例）。
 * 返回 { ok, kind, findings: [{ worktree, current, message }] }；kind = 'ok' | 'detached' | 'not-git'。
 */
export function gitHeadFindings(root) {
  const git = gitOf(root)
  const inside = git('rev-parse', '--is-inside-work-tree')
  if (inside.status !== 0 || inside.out.trim() !== 'true') {
    return {
      ok: false,
      kind: 'not-git',
      findings: [
        {
          worktree: root,
          current: true,
          message: `${TAG} 非 git 工作区（git rev-parse --is-inside-work-tree 失败）——环境问题，HEAD 归属无法判定`,
        },
      ],
    }
  }
  const currentNorm = normPath(resolve(root))
  const findings = []
  const list = git('worktree', 'list', '--porcelain')
  if (list.status === 0) {
    let path
    for (const line of list.out.split('\n')) {
      if (line.startsWith('worktree '))
        path = line.slice('worktree '.length).trim()
      else if (line.trim() === 'detached' && path !== undefined) {
        findings.push(path)
        path = undefined
      } else if (line.trim() === '') path = undefined
    }
  }
  // porcelain 不可得或未列当前工作区时，以 symbolic-ref 兜底判定当前工作区
  const sym = git('symbolic-ref', '--quiet', 'HEAD')
  if (sym.status !== 0 && !findings.some((p) => normPath(p) === currentNorm)) {
    findings.push(resolve(root))
  }
  if (findings.length === 0) return { ok: true, kind: 'ok', findings: [] }
  return {
    ok: false,
    kind: 'detached',
    findings: findings.map((p) => {
      const current = normPath(p) === currentNorm
      return {
        worktree: p,
        current,
        message: `${TAG} HEAD 游离：${p}${current ? '（当前工作区）' : '（同仓其它 worktree）'}——HEAD 检出到了具体提交、不在分支上，其后的提交不属于任何分支。${RECOVER}`,
      }
    }),
  }
}

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const rootArg = process.argv.indexOf('--root')
  const root =
    rootArg !== -1 && process.argv[rootArg + 1] !== undefined
      ? resolve(process.argv[rootArg + 1])
      : resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const result = gitHeadFindings(root)
  if (!result.ok) {
    console.error(
      `${TAG} ${result.findings.length} 处${result.kind === 'not-git' ? '环境问题' : '违规'}：`,
    )
    for (const f of result.findings) console.error('  ' + f.message)
    process.exit(1)
  }
  console.log(`${TAG} 0 违规（HEAD 挂在分支上，同仓各 worktree 均无游离）`)
}
