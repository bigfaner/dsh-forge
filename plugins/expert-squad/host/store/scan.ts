// store/scan —— 三层 root 扫描与同名遮蔽索引（tech-design §5 / AD3 / D3 已核销）。
// 三层 root（同构 skill-filesystem）：project = <projectRoot>/.dsh/experts/（cwd 向上
// 解析至 git 根）；user = {forgeRoot}/experts/（forge 根 = dshHomePath('forge') 现查 >
// env DSH_HOME/forge > 降级 ~/.dsh/forge/experts/）；plugin 内置 = 随包 experts/。遮蔽定序 project > user > plugin（同键低层不可见，非合并），origin
// 标记在取用结果上。快照语义：单次同步扫描产出完整一代冻结索引——热刷新中（watch
// 层换代进行时）取用方持有的仍是上代完整快照，无半代索引（§9 FMEA）。
// 降级：root 不可读（存在但读失败）→ warn + 跳过该 root；坏档案 → 单文件跳过，
// 其余不受影响；root 不存在属正常形态 → 静默视为空。

import { readFileSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { canonicalizePath } from '@dsh-forge/lib-path'
import type { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { parseExpertFile, type ExpertRecord } from './frontmatter.js'

/** 官方 dshHomePath 函数类型（type-only import——官方包类型依赖，运行期经服务现查） */
export type DshHomePathService = typeof dshHomePath
/** 防御读取缝：dshHomePath('forge') 每消费点现查（AGENTS 1.6 不缓存），缺席/抛 = undefined */
export type DshHomePathProbe = () => string | undefined

/** 三层来源（优先级 project > user > plugin，AD3）。 */
export type ExpertOrigin = 'project' | 'user' | 'plugin'

/** 取用结果：档案半 + 扫描层附加的 origin、来源文件路径与更新时间。 */
export type ScannedExpert = ExpertRecord & {
  origin: ExpertOrigin
  filePath: string
  /** 来源文件 mtime（ISO-8601；面板卡片更新时间页脚数据源）。 */
  updatedAt: string
  /**
   * 专家实例 ID（proposal expert-squad-default-routing D6/D7，装载时一次性生成）：
   * plugin 层 = `插件名#键`（无插件名 root 回退 `plugin` 前缀）；user/project 层 =
   * `layer:user#键` / `layer:project#键` 保留命名空间前缀（npm 包名不含 `:`，结构性
   * 杜绝与插件名碰撞——verification V2-EX1 收口）。
   */
  instanceId: string
}

/** 一代完整索引快照：冻结对象，整体换代，无半代形态。 */
export interface ExpertSnapshot {
  experts: ReadonlyMap<string, ScannedExpert>
  /**
   * 同键全层条目（展示层聚组数据源，1.60 用户裁决：同名专家 UI 全层可见）：
   * key → 该键在各层命中的 ScannedExpert 列表，低→高优先级序（plugin→user→project）。
   * 仅透出扫描中间态；生效遮蔽语义仍由 experts 单点承担，本表零裁决权。
   */
  layers: ReadonlyMap<string, readonly ScannedExpert[]>
  /** root 级/文件级降级 warning（含路径与原因），供面板 ErrorBar。 */
  warnings: readonly string[]
}

/** 一个待扫描 root：来源层 + 目录；plugin 层可携插件名（实例 ID 前缀）。 */
export interface ExpertRoot {
  origin: ExpertOrigin
  dir: string
  /** plugin 层来源插件包名（实例 ID = `插件名#键`）；缺省回退 `plugin` 前缀。 */
  pluginName?: string
}

/** user/project 层实例 ID 保留命名空间前缀（verification V2-EX1 收口：layer: 前缀结构性无碰撞）。 */
export const INSTANCE_ID_LAYER_USER = 'layer:user' as const
export const INSTANCE_ID_LAYER_PROJECT = 'layer:project' as const
/** plugin 层无插件名 root 的回退前缀。 */
export const INSTANCE_ID_PLUGIN_FALLBACK = 'plugin' as const

/** 实例 ID 拼接单源（registry/测试同径；拼接恒为 `前缀#专家键`）。 */
export function instanceIdOf(
  origin: ExpertOrigin,
  pluginName: string | undefined,
  key: string,
): string {
  if (origin === 'user') return `${INSTANCE_ID_LAYER_USER}#${key}`
  if (origin === 'project') return `${INSTANCE_ID_LAYER_PROJECT}#${key}`
  return `${pluginName ?? INSTANCE_ID_PLUGIN_FALLBACK}#${key}`
}

const EXPERTS_DIR = join('.dsh', 'experts')

/**
 * project root 解析（D3）：从 cwd 逐级向上找含 `.git`（目录或 worktree 文件）的
 * 祖先目录；到达文件系统根仍无 → null（无 project 层）。
 */
export function findProjectRoot(cwd: string): string | null {
  let current = cwd
  for (;;) {
    if (existsAnyKind(join(current, '.git'))) return current
    const parent = join(current, '..')
    if (parent === current) return null
    current = parent
  }
}

function existsAnyKind(p: string): boolean {
  // 存在性检查只需 stat 成功；类型（目录/文件）不区分——worktree 中 .git 是文件
  try {
    statSync(p)
    return true
  } catch {
    return false
  }
}

/**
 * worktree 感知项目根解析（本裁决：专家分层无 worktree 层——project 层锚项目根）：
 * · `<ws>/.git` 为目录 → ws 本身即项目根（主检出/普通目录）；
 * · 为文件（链接 worktree——内容 `gitdir: <main>/.git/worktrees/<name>`）→ 解析回
 *   主检出根（专家档案落主检出，不随 worktree 生灭）；
 * · 无 `.git` → ws 本身（非 git 目录形态容忍——临时目录等照常直挂）。
 */
export function resolveProjectRootFor(workspace: string): string {
  const dotGit = join(workspace, '.git')
  let st
  try {
    st = statSync(dotGit)
  } catch {
    return workspace
  }
  if (st.isDirectory()) return workspace
  try {
    const m = /^gitdir:\s*(.+)$/.exec(readFileSync(dotGit, 'utf8').trim())
    if (m === null) return workspace
    // gitdir = <mainRoot>/.git/worktrees/<name> → 上两级 = <mainRoot>/.git
    const mainGit = dirname(dirname(resolve(dirname(workspace), m[1]!.trim())))
    return basename(mainGit) === '.git' ? dirname(mainGit) : workspace
  } catch {
    return workspace
  }
}

/**
 * cwd 兜底锚合理性（bug a7bdf03f）：打包/无会话环境下 process.cwd() 可能解析到
 * 应用安装目录（如 D:\software\dsh-forge）——以它直挂 project 层会让 watcher 锚定
 * 应用目录并爬升监听 Chromium data（EBUSY 风暴）。判据（留档）：
 * 1. cwd 向上须能解析到含 `.git` 的项目根（非项目根形态 → null）；
 * 2. 项目根路径不得命中应用安装/数据特征段（node_modules——vendor git 仓不是用户项目）。
 * 非法 → null（不产生 project 层 root，user/plugin 层照常）。
 */
export function resolveCwdProjectExpertsRoot(cwd: string): string | null {
  const root = findProjectRoot(cwd)
  if (root === null) return null
  const isAppFeature = root
    .split(/[\\/]+/)
    .some((segment) => segment.toLowerCase() === 'node_modules')
  return isAppFeature ? null : join(root, EXPERTS_DIR)
}

/**
 * user 层 experts 目录（forge-dirs-unification 3.4）：`{forgeRoot}/experts/`（forge 根
 * = dshHomePath('forge') 服务现查 > env DSH_HOME/forge > 降级 `~/.dsh/forge/experts/`，
 * 服务缺席时经 onDegraded 留含「dshHomePath 缺席」字样的 warn）。env 参数注入以便测试；
 * probe 每消费点现查不缓存（AGENTS 1.6）。链后规范化（forge-home-path-canonicalization，
 * forge 根层级）——各腿选出最终值后 canonicalizePath，不再拼 forge 段。
 */
export function resolveUserExpertsRoot(
  env: Record<string, string | undefined> = process.env,
  deps: {
    dshHomePathOf?: DshHomePathProbe
    onDegraded?: (message: string) => void
  } = {},
): string {
  // 链后规范化（forge-home-path-canonicalization，forge 根层级）：各腿选出最终值后
  // canonicalizePath（含 ~/.dsh/forge 降级腿）——不再拼 forge 段（experts 段为消费派生）。
  const viaService = deps.dshHomePathOf?.()
  if (typeof viaService === 'string' && viaService.trim() !== '') {
    return canonicalizePath(join(viaService, 'experts'))
  }
  const envHome = env.DSH_HOME
  if (typeof envHome === 'string' && envHome.trim() !== '') {
    return canonicalizePath(join(envHome, 'forge', 'experts'))
  }
  const fallbackForge = join(homedir(), '.dsh', 'forge')
  deps.onDegraded?.(
    `dshHomePath 缺席——用户层专家目录降级 ${join(fallbackForge, 'experts')}`,
  )
  return canonicalizePath(join(fallbackForge, 'experts'))
}

/** plugin 内置层 experts 目录：随包（package.json files 已含 experts/）根下 experts/。 */
export function resolvePluginExpertsRoot(
  moduleUrl: string = import.meta.url,
): string {
  // src/store/scan.ts → 包根两级上
  return fileURLToPath(new URL('../../experts/', moduleUrl))
}

/** 扫描一个 root 目录：坏文件/不可读单点降级，返回该层键 → 档案映射与 warnings。 */
async function scanRoot(
  root: ExpertRoot,
  warnings: string[],
): Promise<Map<string, ScannedExpert>> {
  const found = new Map<string, ScannedExpert>()
  let entries: string[]
  try {
    entries = (await readdir(root.dir)).filter((e) => e.endsWith('.md')).sort()
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return found
    warnings.push(
      `专家 root 不可读，跳过该层（${root.origin}）：${root.dir}——${errorMessage(cause)}`,
    )
    return found
  }

  for (const entry of entries) {
    const filePath = join(root.dir, entry)
    let content: string
    try {
      content = await readFile(filePath, 'utf8')
    } catch (cause) {
      warnings.push(
        `专家档案读取失败，跳过该文件：${filePath}——${errorMessage(cause)}`,
      )
      continue
    }
    const parsed = parseExpertFile(filePath, content)
    if (!parsed.ok) {
      warnings.push(`专家档案不合法，跳过该文件：${parsed.reason}`)
      continue
    }
    const prior = found.get(parsed.record.name)
    if (prior !== undefined) {
      warnings.push(
        `同层撞名，后者跳过：键 ${parsed.record.name} 同时由 ${prior.filePath} 与 ${filePath} 提供（同层同键拒绝写入）`,
      )
      continue
    }
    found.set(parsed.record.name, {
      ...parsed.record,
      origin: root.origin,
      filePath,
      updatedAt: updatedIsoOf(filePath),
      instanceId: instanceIdOf(
        root.origin,
        root.pluginName,
        parsed.record.name,
      ),
    })
  }
  return found
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** 来源文件 mtime → ISO 串（stat 失败 = 纪元兜底——页脚降级不阻断取用）。 */
function updatedIsoOf(filePath: string): string {
  try {
    return statSync(filePath).mtime.toISOString()
  } catch {
    return new Date(0).toISOString()
  }
}

/**
 * 三层扫描 + 遮蔽合并：按 plugin → user → project 顺序覆盖（高层胜出，同键低层
 * 不可见）。产出一代完整冻结快照——同步完成，无半代索引形态。
 */
export async function scanExpertRoots(
  roots: readonly ExpertRoot[],
): Promise<ExpertSnapshot> {
  const warnings: string[] = []
  const experts = new Map<string, ScannedExpert>()
  const layers = new Map<string, ScannedExpert[]>()
  // 低优先级先扫、高优先级后覆盖：plugin → user → project
  for (const root of [...roots].sort(
    (a, b) =>
      ORIGIN_PRIORITY.indexOf(a.origin) - ORIGIN_PRIORITY.indexOf(b.origin),
  )) {
    const layer = await scanRoot(root, warnings)
    for (const [name, record] of layer) {
      // 同层同键多份（两个插件 root 注册同键内置）：生效份 = root 注册序先者优先
      // （verification V1-EX2 稳定契约收口——先注册者胜出，后者跳过并 warning）。
      const existing = experts.get(name)
      if (existing !== undefined && existing.origin === root.origin) {
        warnings.push(
          `同层同键多份，root 注册序先者优先：键 ${name} 由 ${existing.filePath} 胜出（后者跳过）：${record.filePath}`,
        )
        continue
      }
      experts.set(name, record)
      // 全层中间态：同键跨层逐层追加（低→高优先级序；同层撞名已在 scanRoot 拒绝）
      const list = layers.get(name)
      if (list === undefined) layers.set(name, [record])
      else list.push(record)
    }
  }
  // 冻结即快照语义：取用方拿到的是不可变完整一代索引，换代后仍可安全持有上代。
  // Root cause: Object.freeze 不拦截 Map 内部槽——experts 与 layers 须同等先覆写
  // mutator 再冻结，键集才真正不可变。
  freezeMap(experts, '专家索引')
  for (const list of layers.values()) Object.freeze(list)
  return Object.freeze({
    experts,
    layers: freezeMap(layers, '层索引'),
    warnings: Object.freeze(warnings),
  })
}

/**
 * 冻结快照 Map（experts/layers 同等冻结强度）：覆写三个 mutator 后冻结——
 * Object.freeze 不拦截 Map 内部槽，仅冻结时键集仍可被 set/delete/clear 改写。
 */
function freezeMap<K, V>(map: Map<K, V>, what: string): ReadonlyMap<K, V> {
  const mutators = ['set', 'delete', 'clear'] as const
  for (const m of mutators) {
    ;(map as unknown as Record<string, () => never>)[m] = () => {
      throw new Error(`${what}快照不可变——换代请重新 scanExpertRoots`)
    }
  }
  return Object.freeze(map)
}

/** 遮蔽优先级定序（project > user > plugin——AD3；registry 展示层排序复用）。 */
export const ORIGIN_PRIORITY: readonly ExpertOrigin[] = [
  'plugin',
  'user',
  'project',
]
