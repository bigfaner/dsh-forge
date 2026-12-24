// 5.3 审计锚（AC2–AC5）——可重复自动化断言（Hard Rule：禁仅人工 checklist）。
// 消费面双轨：vitest（e2e-support 池——`pnpm test` 单测门常驻）+ Playwright。
// 锚清单：
//   ④ 旧技能悬空引用零残留（1.16 断言面迁移：引用形制 = 裸名「X 技能」+ experts 档案域
//      skills 标签——Skill(skill="X") 形制随 1.9 技能退役零残留，扫描域迁至档案域接线正门；
//      「web 无编排」锚随 apps/web 退役移除）。
//   （锚①SC2 无 watch/回流/锚②SC8 零迁移/锚③发现面只读——扫描载体 packages/core 归
//    host-and-packages-retirement 1.15 整体退役，三锚随载体删除。）
import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listSourceFiles, pathExists, readSourceOrNull } from './source-scan.js'

/** 仓库根（audit/anchors.ts → audit → support → e2e → 根：四级上溯） */
export const REPO_ROOT = join(
  fileURLToPath(import.meta.url),
  '..',
  '..',
  '..',
  '..',
)

/** 审计 finding（anchor = 锚名；detail = 人类可读定位） */
export interface AuditFinding {
  readonly anchor: string
  readonly detail: string
}

// ───────────────────────── 锚④：旧技能引用零悬空 ─────────────────────────

/**
 * 技能引用扫描域（expert-squad-forge-2 档案域——技能接线正门：frontmatter skills 标签 +
 * 正文技能指引）。1.9 技能退役后 `Skill(skill="X")` 形制在产品文本零残留（同型判例
 * 72b20463 处置链），引用以裸名「X 技能」形态落在档案域——哨兵意图「产品文本技能引用
 * 可解析」不变，扫描域随之迁移（旧 core prompt/plugin src 扫描域退役）。
 */
const SKILL_REF_SCAN_DIRS = [
  'plugins/task-loop/experts',
  'plugins/spec/experts',
  'plugins/knowledge/experts',
  'plugins/forge/experts',
] as const

const splitTagEntries = (inner: string): string[] =>
  inner
    .split(',')
    .map((raw) => raw.trim().replace(/^['"]|['"]$/g, ''))
    .filter((e) => e !== '')

/**
 * frontmatter skills 标签条目提取——三种写法同一解析：行内数组 `skills: [a, b]`、
 * 下一行数组、`- a` 列表。漏认一种写法 = 该档案的悬空引用整体逃过审计。
 */
export function skillTagEntries(
  src: string,
): { line: number; entries: string[] }[] {
  const lines = src.split('\n')
  const out: { line: number; entries: string[] }[] = []
  for (const [idx, line] of lines.entries()) {
    const key = line.match(/^skills:\s*(.*)$/)
    if (key === null) continue
    const rest = key[1]!.trim()
    const inline = rest.match(/^\[(.*)\]$/)
    if (inline !== null) {
      out.push({ line: idx + 1, entries: splitTagEntries(inline[1]!) })
      continue
    }
    if (rest !== '') {
      out.push({ line: idx + 1, entries: splitTagEntries(rest) })
      continue
    }
    const next = (lines[idx + 1] ?? '').match(/^\s*\[(.*)\]\s*$/)
    if (next !== null) {
      out.push({ line: idx + 1, entries: splitTagEntries(next[1]!) })
      continue
    }
    const items: string[] = []
    for (let j = idx + 1; j < lines.length; j++) {
      const item = lines[j]!.match(/^\s+-\s*(.+?)\s*$/)
      if (item === null) break
      items.push(item[1]!.replace(/^['"]|['"]$/g, ''))
    }
    out.push({ line: idx + 1, entries: items })
  }
  return out
}

/** 档案域技能条目两形态：kebab-case 技能名 → 挂载集解析；含 `/` 或 `.md` 结尾 → 仓内文档在场 */
const isSkillName = (s: string): boolean => /^[a-z0-9][a-z0-9-]*$/.test(s)

/**
 * 锚④b：旧技能悬空引用零残留——档案域（experts/*.md）内一切技能引用必须可解析。
 * 双引用面解析规则（1.16 断言面迁移）：
 *   ① frontmatter skills 标签：kebab 技能名条目 → plugin-forge 挂载技能目录（customSkillDirs
 *      物理挂载面，物理在场才可用）；文档路径条目（含 `/` 或 `.md` 结尾）→ 仓内文件在场；
 *   ② 正文裸名「X 技能」指引 → 挂载技能目录。
 * 皆不命中 = 悬空残留（executor/委托方将调用不存在的技能）。档案域零引用 = 断言面失效。
 */
export function auditSkillReferencesResolved(
  root: string = REPO_ROOT,
): AuditFinding[] {
  const anchor = 'skill-refs-resolved'
  const findings: AuditFinding[] = []
  // 挂载技能集（断言面随迁）：技能挂载面随 1.9/1.10 迁移分域——fix-bug/investigate-bug/
  // grilling 物理落位 plugins/spec/skills（specSkillsDir 锚 @dsh-forge/spec；fix-bug/investigate-bug
  // 同居；loop-blocking 已退役——循环阻塞处置迁 task-loop 域 rescue-task-loop）。
  // 旧包 plugin-forge 本域目录随 M1 阶段B 退役出并集（解析集 = spec 域单源）。
  const skillsDirs = ['plugins/spec/skills'] as const
  const mounted = new Set<string>()
  for (const dir of skillsDirs) {
    const absDir = join(root, dir)
    if (!pathExists(absDir)) continue
    for (const e of readdirSync(absDir, { withFileTypes: true })) {
      if (e.isDirectory()) mounted.add(e.name)
    }
  }
  const mountedList = [...mounted].sort().join('/') || '空'
  let refCount = 0
  const checkSkillName = (
    rel: string,
    line: number,
    kind: string,
    name: string,
  ): void => {
    refCount++
    if (mounted.has(name)) return
    findings.push({
      anchor,
      detail: `${rel}:${line} ${kind}引用 ${name} 不在挂载技能目录（${mountedList}）——技能悬空引用残留`,
    })
  }
  for (const dir of SKILL_REF_SCAN_DIRS) {
    const absDir = join(root, dir)
    if (!pathExists(absDir)) continue
    for (const abs of listSourceFiles(absDir, { extensions: ['.md'] })) {
      const src = readSourceOrNull(abs)
      if (src === null) continue
      const rel = `${dir}/${relative(join(root, dir), abs).split('\\').join('/')}`
      const lines = src.split('\n')
      // ① frontmatter skills 标签（三种写法同一解析，行号 = skills 键所在行）
      for (const tag of skillTagEntries(src)) {
        for (const entry of tag.entries) {
          if (isSkillName(entry)) {
            checkSkillName(rel, tag.line, 'skills 标签', entry)
          } else if (!pathExists(join(root, entry))) {
            refCount++
            findings.push({
              anchor,
              detail: `${rel}:${tag.line} skills 标签引用 ${entry} 不在仓内（文档路径悬空）——技能悬空引用残留`,
            })
          } else {
            refCount++
          }
        }
      }
      // ② 正文裸名「X 技能」指引
      for (const [idx, line] of lines.entries()) {
        for (const m of line.matchAll(/([a-z0-9][a-z0-9-]*) 技能/g)) {
          checkSkillName(rel, idx + 1, '正文', m[1]!)
        }
      }
    }
  }
  if (refCount === 0) {
    findings.push({
      anchor,
      detail:
        '档案域零技能引用——扫描面异常（bug-hunter fix-bug 等既有接线缺席即断言面失效）',
    })
  }
  return findings
}

/** 审计锚全集（源码面）——spec/单测单入口消费；任一 finding = 对应产码任务缺陷回流 */
export function runAllSourceAuditAnchors(
  root: string = REPO_ROOT,
): AuditFinding[] {
  return [...auditSkillReferencesResolved(root)]
}
