// e2e worktree 夹具单源（knowledge-worktree-multi-checkout / 真机收口卡 14——测试策略 §7
// 支撑件清单）：真实 git 仓主检出 + `.forge/worktrees/` 保留段子树 worktree、主检出
// `.knowledge/` 条目预置、文件路径断言读面、宿主项目注册通道。纯 Node 面零 Playwright
// import——vitest e2e-support 池单测与 Playwright spec 同一消费口径。
//
// git 步骤配方 = tests/contract/migrate-state-db.test.ts:556 buildGitProject 与
// plugins/task-loop/tests/assembly/worktree-rollup.test.ts:115 initRepoWithWorktree 同构
// 提取（init -b main → user/email → empty commit → worktree add -b）。零 shell 包装，
// execFileSync 直调 git（lint-shell-spawn 规则范围外的测试目录约束不适用本仓根 e2e/）。
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** worktree 夹具产物：主检出根 + worktree 根 */
export interface WorktreeFixture {
  /** 主检出根（项目注册 workspaceDir 与主检出 `.knowledge/` 断言基） */
  readonly root: string
  /** worktree 根（保留段子树——会话 cwd 与零写入断言基） */
  readonly wt: string
  /** 清理句柄（rmSync 递归；Windows 句柄延迟释放 best-effort） */
  readonly cleanup: () => void
}

/** git 顺序执行（utf8 输出；非零退出由 execFileSync 直接抛） */
function git(args: readonly string[], cwd: string): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8' })
}

/**
 * 造真实 git 项目 + `.forge/worktrees/wt-a` 保留段 worktree（MARKER_PATTERN 命中子树
 * ——归属归拢正源口径）。目录落在 os.tmpdir()，用毕 cleanup。
 */
export function createWorktreeProject(prefix: string): WorktreeFixture {
  const dir = join(
    tmpdir(),
    `${prefix}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  )
  mkdirSync(dir, { recursive: true })
  return createWorktreeProjectAt(dir)
}

/** 同上，落显式目录（重建式——既有内容清空；供重启续用证据取证的稳定夹具路径） */
export function createWorktreeProjectAt(root: string): WorktreeFixture {
  rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  mkdirSync(root, { recursive: true })
  const wt = join(root, '.forge', 'worktrees', 'wt-a')
  mkdirSync(dirname(wt), { recursive: true })
  git(['init', '-b', 'main'], root)
  git(['config', 'user.email', 't@t'], root)
  git(['config', 'user.name', 't'], root)
  git(['commit', '--allow-empty', '-m', 'init'], root)
  git(['worktree', 'add', '-b', 'wt-a', wt, 'main'], root)
  return {
    root,
    wt,
    cleanup: () => {
      try {
        rmSync(root, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 200,
        })
      } catch {
        // Windows 句柄延迟释放 EPERM——best-effort，不炸调用方
      }
    },
  }
}

/** 预置条目产物定位面 */
export interface SeededEntry {
  /** 相对主检出根的 POSIX 形态路径（断言与截图标注用） */
  readonly relPath: string
  /** 绝对路径 */
  readonly absPath: string
  /** 条目 id（frontmatter id——knowledge_read 检索锚） */
  readonly id: string
  /** 条目标题（检索锚） */
  readonly title: string
}

/**
 * 主检出 `.knowledge/<domain>/<slug>.md` 条目预置（frontmatter 契约 = parser.ts 最小
 * 契约——summary 必填、keywords 字符串数组；id 显式给 slug 形）。返回定位面供断言与
 * 会话内检索指令引用。
 */
export function seedMainKnowledgeEntry(
  root: string,
  o: {
    readonly domain: string
    readonly slug: string
    readonly id: string
    readonly title: string
    readonly summary: string
  },
): SeededEntry {
  const relPath = [o.domain, `${o.slug}.md`].join('/')
  const absPath = join(root, '.knowledge', o.domain, `${o.slug}.md`)
  const frontmatter = [
    '---',
    `id: ${o.id}`,
    `title: ${JSON.stringify(o.title)}`,
    `summary: ${JSON.stringify(o.summary)}`,
    'keywords:',
    `  - ${o.slug}`,
    '  - kwmc-e2e',
    '---',
    '',
    `${o.title}——主检出预置条目正文（kwmc 真机取证锚）。`,
    '',
  ].join('\n')
  mkdirSync(dirname(absPath), { recursive: true })
  writeFileSync(absPath, frontmatter, 'utf8')
  return { relPath, absPath, id: o.id, title: o.title }
}

/** dir 下递归收集全部 md 文件（绝对路径清单；目录缺席 = 空清单） */
export function markdownFilesUnder(dir: string): readonly string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  const walk = (cur: string): void => {
    for (const dirent of readdirSync(cur, { withFileTypes: true })) {
      const abs = join(cur, dirent.name)
      if (dirent.isDirectory()) walk(abs)
      else if (dirent.name.toLowerCase().endsWith('.md')) out.push(abs)
    }
  }
  walk(dir)
  return out
}

/** 主检出 `.knowledge/` md 全集（文件路径断言正侧基） */
export function mainKnowledgeFiles(root: string): readonly string[] {
  return markdownFilesUnder(join(root, '.knowledge'))
}

/** worktree 树内 `.knowledge/` md 全集（零写入断言负侧基——空清单即通过） */
export function worktreeKnowledgeFiles(wt: string): readonly string[] {
  return markdownFilesUnder(join(wt, '.knowledge'))
}

/** forge 项目注册负载（输入同 e2e/support/rpc.ts registerPayload 表单面口径） */
export interface RegisterProjectPayload {
  readonly workspaceDir: string
  readonly name: string
  readonly forgeDir: string
}

/** 注册负载构造（forgeDir = {dir}/.forge，canonical 化由注册链承接） */
export function registerProjectPayload(
  dir: string,
  name: string,
): RegisterProjectPayload {
  return { workspaceDir: dir, name, forgeDir: join(dir, '.forge') }
}
