// worktree-branch-management 1.7：扩展点注入装配（集成层实现——host 装配方，提案「架构
// 分层」右块 → 左块连线）。两扩展点在此实现并注入通用层（host/worktrees 域——
// plugin-project 1.17 批二自 src/ipc/worktree-identity.ts 运行时等价下沉，
// 装配段消费面 = assembly/host-side.ts）：
//   ① resolveProject(cwd)：归并实现——消费 lib-git 身份归并结果（createGitIdentityPort 的
//      common dir realpath 锚 = 归并键）+ forgeProjects 行集（ws_path 归一比对）；cwd 同锚
//      的 projects 行即主项目归属（精确 ws_path 命中优先；存量双行仲裁归 core 注册链——
//      读面恒取首条锚命中行）。非 git / 无同锚行 / 任何失败 = null（fail-soft）。
//   ② getWorktreeDir(projectRoot)：worktree 存放目录提供者——projects.worktree_dir 列值
//      （每项目可配）。同步契约（扩展点签名 string 返回），列值经 refresh() 快照缓存
//      （装配期 + 每次 resolveProject 顺带刷新）；未命中退默认 `<root>/.forge/worktrees`。
// 注入缝：函数值扩展点不可经 YAML config 承载——cordis ctx 服务面唯一跨插件缝。
// 装配方 = assembly/host-side.ts（runProfile 后 ctx.reflect.provide('forgeWorktreeIdentity', …)）；
// 插件侧惰性 ctx.get 消费（激活早于 provide 不受阻），缺席 = 插件退默认实现
//（独立 worktree 模式）。结构化类型本地声明——零反向依赖。
// identity 依赖 @dsh-forge/lib-git（git 归并锚——M1 阶段 C 自 core 迁入公共库）+
// @dsh-forge/lib-path project-root（主检出根归拢单源——2026-11-24 用户裁决：porcelain 现查
// 归拢推导抽 lib 三插件共享，本域附属 worktree 身份归属面消费单源零本地复本）——项目包
// devDependencies 承载（根 scripts/plugin-bundle.mjs host 步构建期内联进 dist——产物自含，EXTERNAL 仅 @deepseek-ai/*）。
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { createGitIdentityPort } from '@dsh-forge/lib-git'
import { normalizeFsPath } from '@dsh-forge/lib-path'
import {
  resolveMainCheckoutRoot,
  spawnGitWorktreePorcelain,
  type GitPorcelainRunner,
} from '@dsh-forge/lib-path/project-root'
import type {
  Project,
  ProjectService,
  ProjectSummary,
} from '@dsh-forge/lib-api/dto/project'

/** GitIdentityPort 归并键窄面（结构化本地声明——锚查询，零包类型依赖） */
interface GitAnchorFace {
  commonDirAnchor(dir: string): Promise<string | null>
}

/**
 * desktop 兼容 git 锚端口（bug 779422b0 根治面）：desktop windows-hide-console shim
 * 以包装函数替换 child_process.execFile，丢失 util.promisify.custom——进程内
 * promisify(execFile) 退化为 callback 推断形态，promise 恒 resolve 裸 stdout 字符串，
 * lib-git gitOut 的 r.stdout.trim() 抛 TypeError 被 fail-soft 吞成 null（上游契约破坏，
 * 0b5230e1 同形态承接）。本端口自持 **callback 形态** execFile（shim 透传正常）复刻
 * lib-git 语义：锚 = realpath(git rev-parse --git-common-dir)，相对输出按 dir 解析，
 * realpath 失败退解析结果；探针失败 fail-loud 留痕一次（进程级去重）。非 desktop 宿主
 * 行为与 lib-git 默认实现逐位一致。
 */
export function createDiagGitIdentityPort(
  log: (message: string) => void,
): GitAnchorFace {
  const seen = new Set<string>()
  return {
    commonDirAnchor(dir) {
      return new Promise<string | null>((resolveProbe) => {
        execFile(
          'git',
          ['rev-parse', '--git-common-dir'],
          { cwd: dir, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
          (error, stdout, stderr) => {
            if (error !== null && error !== undefined) {
              if (!seen.has(dir)) {
                seen.add(dir)
                const code = (error as NodeJS.ErrnoException).code
                log(
                  `[git-worktree] anchor 探针失败（fail-soft null）：cwd=${dir} code=${String(code)} stderr=${JSON.stringify(stderr)}`,
                )
              }
              resolveProbe(null)
              return
            }
            const out = String(stdout ?? '').trim()
            if (out.length === 0) {
              resolveProbe(null)
              return
            }
            const abs = isAbsolute(out) ? out : resolve(dir, out)
            realpath(abs)
              .then((real) => resolveProbe(real))
              .catch(() => resolveProbe(abs))
          },
        )
      })
    },
  }
}

/** 路径归属解析结果（= ProjectResolution 同形 + 项目名——工作区命名继承源） */
export interface WorktreeProjectResolution {
  readonly projectId: string
  readonly projectRoot: string
  readonly isGit: boolean
  /** 项目名（projects.name——hero 项目行同源；缺席 = 旧行形状） */
  readonly projectName?: string
}

/** 两扩展点覆写集（形状单源 = worktrees 域 extension-points——本域产出附加 projectName） */
export type { WorktreeIdentityOverrides } from '../worktrees/extension-points.js'
import type { WorktreeIdentityOverrides } from '../worktrees/extension-points.js'

export interface WorktreeIdentityAssembly extends WorktreeIdentityOverrides {
  /** worktree_dir 列快照刷新（装配期一次 + resolveProject 顺带；返回刷新成败） */
  refresh(): Promise<boolean>
}

/** forgeProjects 消费窄面（bridge 代理 / 真服务结构兼容） */
export type ForgeProjectsIdentityFace = Pick<
  ProjectService,
  'listProjects' | 'getProject'
>

/** worktree_dir 列快照（normalizeFsPath(ws_path) → worktree_dir；刷新失败退 null 留旧快照） */
async function refreshDirSnapshot(
  projects: ForgeProjectsIdentityFace,
  log: (message: string) => void,
): Promise<Map<string, string> | null> {
  try {
    const rows = await projects.listProjects()
    const next = new Map<string, string>()
    for (const row of rows) {
      // worktree_dir 列在 Project（getProject 读面）——Summary 不携带，逐行补读（行数 = 项目数，量级小）
      const full: Project | null = await projects
        .getProject(row.id)
        .catch(() => null)
      if (full?.worktreeDir !== undefined && full.worktreeDir !== '') {
        next.set(normalizeFsPath(full.wsPath), full.worktreeDir)
      }
    }
    return next
  } catch (cause) {
    log(
      `[git-worktree] worktree_dir 快照刷新失败（提供者退默认目录）：${String(cause)}`,
    )
    return null
  }
}

/**
 * git 域归属核验（bug bc81f4b8/57b494f5——非 git 注册项目被祖先仓锚误判为 git 项目的
 * 收口面）：git rev-parse 向上行走，非 git 目录落任一祖先 git 仓库内即得非空锚——锚
 * 命中不等于该目录受本仓库治理。判据（两条任一成立 = 该行 ws_path 是真 git 工作树）：
 *   ① 主树判据（createWorktreeIdentity 归并谓词同款）：锚（realpath git-common-dir）坐落在行 ws_path 内；
 *   ② 附属 worktree 根（lib-path project-root 单源——2026-11-24 用户裁决三插件共享）：
 *      行 ws_path 在本仓 worktree 清单内（git worktree list --porcelain 现查解析，
 *      porcelainRun 缝注入——单测注桩，生产 = lib spawn 真探针）。
 * 两者皆不成立（祖先仓清单不含该行）= 非 git 目录误判 → 拒绝归属（能力位 false）。
 * git 缺席/探针失败/空清单 = fail-soft false（lib reason 错误面——不静默，log 留痕）。
 */
async function isGenuineGitRoot(
  rowPath: string,
  anchorKey: string,
  porcelainRun: GitPorcelainRunner,
  log: (message: string) => void,
): Promise<boolean> {
  if (anchorKey.startsWith(`${normalizeFsPath(rowPath)}/`)) return true
  const probe = resolveMainCheckoutRoot(rowPath, porcelainRun)
  if (probe.entries === undefined) {
    log(
      `[git-worktree] worktree 清单探针 fail-soft（判非本仓成员）：${rowPath}：${probe.reason ?? 'unknown'}`,
    )
    return false
  }
  const rowKey = normalizeFsPath(rowPath)
  return probe.entries.some((entry) => normalizeFsPath(entry.path) === rowKey)
}

/**
 * 同锚行仲裁扫描（createWorktreeIdentity 归并主循环——行序裁决）：
 *   - 精确命中（cwd 即注册根）短路取胜；
 *   - 非 git 注册根独占其子树（bug bc81f4b8/57b494f5）：cwd 落在非 git 注册根内（含精确
 *     命中）→ 归属即 null——祖先仓锚不越权把该子树判回 git 项目（防 seal 误封存拒发 /
 *     list 误注入祖先仓清单）。核验只对包含 cwd 的行做（其余行与本 cwd 归属无关）。
 *   - 锚命中行经主树行必胜仲裁（INV-U 统一选主谓词的 host 正本——bug 0c677db2 收口）：
 *     锚 = realpath(git-common-dir) 恒坐落在主树内，「锚目录在该行 ws_path 之下」即主行；
 *     同锚多行时 worktree 行按 created_at 序可排在主行之前（树行根/title 会劫持归属）。
 *     wrap 面以祖先前缀判镜像同构此谓词——契约锚定测试 master-arbitration.test.ts，
 *     判据书面化正本 docs/conventions/official-face-contract-anchors.md（成立域限定 M1）。
 * 返回：命中行；null = 非 git 注册根独占（短路拒绝）；undefined = 行集无归属。
 */
async function pickAnchorRow(
  rows: readonly ProjectSummary[],
  cwdKey: string,
  anchorKey: string,
  git: GitAnchorFace,
  porcelainRun: GitPorcelainRunner,
  log: (message: string) => void,
): Promise<ProjectSummary | null | undefined> {
  let hit: ProjectSummary | undefined
  for (const row of rows) {
    if (row.archived) continue // 归档行不参与归属（同锚存量双行按 created_at 序，归档行在前会劫持解析）
    const rowKey = normalizeFsPath(row.wsPath)
    if (
      (cwdKey === rowKey || cwdKey.startsWith(`${rowKey}/`)) &&
      !(await isGenuineGitRoot(row.wsPath, anchorKey, porcelainRun, log))
    ) {
      return null
    }
    // 精确命中（cwd 即注册根）短路——退路 = 同锚首行（存量双行归 core 注册链仲裁归档，读面不重判）。
    if (rowKey === cwdKey) {
      hit = row
      break
    }
    const rowAnchor = await git.commonDirAnchor(row.wsPath)
    if (rowAnchor !== null && normalizeFsPath(rowAnchor) === anchorKey) {
      // git 域归属核验同门（非 git 注册根不参与归属——防误判路径自同锚退路复入）
      if (!(await isGenuineGitRoot(row.wsPath, anchorKey, porcelainRun, log)))
        continue
      // 主树行必胜仲裁（INV-U——判据正本见上方注释）
      if (anchorKey.startsWith(`${normalizeFsPath(row.wsPath)}/`)) {
        hit = row
        break
      }
      hit ??= row
    }
  }
  return hit
}

/** 无同锚活跃行 fail-loud 留痕（bug 779422b0 第二轮诊断——进程级去重不刷屏，含行集概要） */
function logMissRowDiag(
  rows: readonly ProjectSummary[],
  cwd: string,
  anchorKey: string,
  missWarned: Set<string>,
  log: (message: string) => void,
): void {
  if (missWarned.has(cwd)) return
  missWarned.add(cwd)
  const rowsBrief = rows
    .map((r) => `${normalizeFsPath(r.wsPath)}${r.archived ? '(archived)' : ''}`)
    .join(' | ')
  log(
    `[git-worktree] identity：无同锚活跃行——归属恒 null：cwd=${cwd} anchor=${anchorKey} rows(${rows.length})=${rowsBrief || '<空集>'}`,
  )
}

/**
 * 集成层扩展点实现（归并 resolveProject + worktree_dir 提供者）。
 * git 探针默认 lib-git createGitIdentityPort（真机 git CLI）；单测可注入桩。
 */
export function createWorktreeIdentity(
  projects: ForgeProjectsIdentityFace,
  git: GitAnchorFace = createGitIdentityPort(),
  log: (message: string) => void = console.warn,
  porcelainRun: GitPorcelainRunner = spawnGitWorktreePorcelain,
): WorktreeIdentityAssembly {
  let dirSnapshot = new Map<string, string>()

  const refresh = async (): Promise<boolean> => {
    const next = await refreshDirSnapshot(projects, log)
    if (next === null) return false
    dirSnapshot = next
    return true
  }

  /** 诊断去重锚（进程级一次——bug 779422b0 第二轮诊断面） */
  const anchorNullWarned = new Set<string>()
  const missWarned = new Set<string>()

  const resolveProject = async (
    cwd: string,
  ): Promise<WorktreeProjectResolution | null> => {
    try {
      const anchor = await git.commonDirAnchor(cwd)
      if (anchor === null) {
        // bug 779422b0 第二轮诊断：锚探针 null（非 git/git 缺席/探针失败）是归属失效静默
        // 出口之一——fail-loud 留痕一次（进程级去重不刷屏）。
        if (!anchorNullWarned.has(cwd)) {
          anchorNullWarned.add(cwd)
          log(
            `[git-worktree] identity：git 锚探针 null——归属恒 null：cwd=${cwd}`,
          )
        }
        return null // 非 git / git 缺席 / 探测失败 → 能力位 false（fail-soft）
      }
      const anchorKey = normalizeFsPath(anchor)
      const rows: readonly ProjectSummary[] = await projects
        .listProjects()
        .catch(() => [])
      const hit = await pickAnchorRow(
        rows,
        normalizeFsPath(cwd),
        anchorKey,
        git,
        porcelainRun,
        log,
      )
      if (hit === null) return null // 非 git 注册根独占其子树 → 归并失效
      if (hit === undefined) {
        // bug 779422b0 第二轮诊断：无同锚活跃行（listProjects 空集/行集不含 cwd 归属）是
        // 另一静默出口——fail-loud 留痕一次（含行集概要，进程级去重不刷屏）。
        logMissRowDiag(rows, cwd, anchorKey, missWarned, log)
        return null // 无同锚活跃行 → 归并失效（未注册仓库）
      }
      await refresh().catch(() => false) // 顺带刷新目录快照（同步提供者取数缓存——随归并自愈）
      return {
        projectId: hit.id,
        projectRoot: hit.wsPath,
        isGit: true,
        projectName: hit.name,
      }
    } catch (cause) {
      log(
        `[git-worktree] resolveProject 归并失败（fail-soft null）：${String(cause)}`,
      )
      return null
    }
  }

  const getWorktreeDir = (projectRoot: string): string =>
    dirSnapshot.get(normalizeFsPath(projectRoot)) ??
    join(projectRoot, '.forge', 'worktrees')

  return { resolveProject, getWorktreeDir, refresh }
}
