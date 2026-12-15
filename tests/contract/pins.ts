// G1 契约面 pin 池共用基座（tests/contract/）。
// Hard Rule：本池只 pin 上游公开面（npm 包导出与运行时契约），不 pin 上游内部实现细节（防脆断）。
//
// 锚定策略（host-and-packages-retirement 1.7 改锚）：旧三锚 host = apps/host、web = apps/web、
// profile = profile.dev 随 apps/ 退役——上游包解析改为「存活 workspace 工程逐包可达性」：
// 依 `anchor` 入参声明的旧锚名不再参与解析（保留入参为源级兼容），实际按包名在存活插件包
// 与 lib/api 的依赖树内解析（pnpm 严格布局下各工程 node_modules 即真相）。被钉上游包若已
// 不在任何存活工程依赖树内（如 dsh 元包 / dsh-system-prompt / dsh-tool-jobs / ui-chat 族），
// 解析即 fail-loud——该 pin 的被测物已随壳退役，断言面应随删而非改锚。
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect } from 'vitest'

/** 仓库根（tests/contract/pins.ts → 上两级） */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 上游 dsh 公开栈精确 pin 版本（tech-design Dependencies：P1 期不开升级窗口） */
export const PIN_VERSION = '0.2.2-rc.5'

/** 兼容旧调用面的锚名（不再参与解析——见文件头改锚注记） */
export type Anchor = 'host' | 'web' | 'profile'

/** 存活 workspace 锚工程（逐包可达性解析的候选根——apps/ 退役后仍实依赖官方包的工程） */
const ANCHOR_PROJECTS = [
  'plugins/project',
  'plugins/expert-squad',
  'plugins/quote-reference',
  'plugins/super-composer',
  'plugins/task-loop',
  'plugins/knowledge',
  'plugins/spec',
  'plugins/markdown-kit',
  'plugins/input-history',
  'lib/api',
] as const

const ANCHOR_REQUIRES = ANCHOR_PROJECTS.map((dir) =>
  createRequire(join(ROOT, dir, 'package.json')),
)

/** 上游包根解析（首个可达锚胜出；全不可达 = 被测物随壳退役 fail-loud） */
function resolveUpstream(name: string): string {
  const failures: string[] = []
  for (const req of ANCHOR_REQUIRES) {
    try {
      return req.resolve(`${name}/package.json`)
    } catch (err) {
      failures.push((err as Error).message.split('\n')[0] ?? '')
    }
  }
  throw new Error(
    `上游包 ${name} 不在任何存活 workspace 锚（${ANCHOR_PROJECTS.join(', ')}）的依赖树内——apps/ 退役后不可达，该 pin 的被测物随壳退役`,
  )
}

/** 上游包根目录（经 `<name>/package.json` 出口解析） */
export function upstreamDir(_anchor: Anchor, name: string): string {
  return dirname(resolveUpstream(name))
}

/** 读上游包内文件文本（d.ts / README / client bundle 等随包分发面） */
export function readUpstream(
  _anchor: Anchor,
  name: string,
  relPath: string,
): string {
  return readFileSync(join(upstreamDir(_anchor, name), relPath), 'utf8')
}

/** 上游 package.json dsh.client 声明（boot manifest 组合依赖清单——pin 断言消费面） */
export interface DshClientDecl {
  platform?: string
  inject?: string[]
}

/** 上游 package.json（解析后的 JSON 对象——pin 断言消费键：version / dsh.client） */
interface UpstreamPkg {
  version?: string
  dsh?: { client?: DshClientDecl }
}

/** 上游 package.json（解析后的 JSON 对象） */
export function upstreamPkg(_anchor: Anchor, name: string): UpstreamPkg {
  return JSON.parse(
    readFileSync(join(upstreamDir(_anchor, name), 'package.json'), 'utf8'),
  ) as UpstreamPkg
}

/**
 * 动态引入上游包模块（bare 说明符在 tests/ 不解析，经锚点 require.resolve 转文件 URL）。
 * 仅用于无浏览器副作用的入口（Node 直载通过；浏览器面 bundle 走文本 pin）。
 */
/** 动态 import 命名空间（上游入口模块——本面无成员消费，键域留待消费侧收窄） */
type UpstreamModule = Record<string, never>

export async function importUpstream(
  _anchor: Anchor,
  specifier: string,
): Promise<UpstreamModule> {
  let entry: string | undefined
  for (const req of ANCHOR_REQUIRES) {
    try {
      entry = req.resolve(specifier)
      break
    } catch {
      // 试下一个锚（逐包可达性——同 resolveUpstream 口径）
    }
  }
  if (entry === undefined) {
    throw new Error(
      `上游入口 ${specifier} 不在任何存活 workspace 锚的依赖树内——apps/ 退役后不可达，该 pin 的被测物随壳退役`,
    )
  }
  return (await import(pathToFileURL(entry).href)) as UpstreamModule
}

/** 版本 pin：实装的上游包必须等于精确 pin 版本（升级窗口外的任何漂移即红） */
export function expectPinnedVersion(_anchor: Anchor, name: string): void {
  const pkg = upstreamPkg(_anchor, name)
  expect(pkg['version'], `${name} 实装版本漂移`).toBe(PIN_VERSION)
}

/** d.ts 文本按需读（快捷面） */
export function readTypes(
  _anchor: Anchor,
  name: string,
  relPath: string,
): string {
  return norm(readUpstream(_anchor, name, relPath))
}

/** 压空白 + 剥 JSDoc 注释装饰：d.ts 断行/缩进无关的短语与签名匹配基（多行折叠为单空格） */
export function norm(text: string): string {
  return text
    .replace(/(^|\n)\s*\/?\*+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 提取 d.ts 顶层 interface 成员名集合（按 4 空格缩进声明行；readonly/可选标记剥除，
 * 文档注释行天然排除——tsc d.ts 输出格式稳定）。须传原始文本（非 norm 压缩）。
 * 用于「成员集 pin」：上游增删公开面成员即红（漂移检测），成员内部形状不逐字 pin（防脆断）。
 */
export function interfaceMembers(
  rawTypes: string,
  interfaceName: string,
): string[] {
  const re = new RegExp(
    `export interface ${interfaceName} \\{\\n([\\s\\S]*?)\\n\\}`,
  )
  const block = rawTypes.match(re)?.[1]
  expect(
    block,
    `d.ts 未找到 export interface ${interfaceName}（或块内为空）`,
  ).toBeTruthy()
  const members = new Set<string>()
  for (const line of (block as string).split('\n')) {
    const m = line.match(/^ {4}(?:readonly )?([A-Za-z_$][\w$]*)\??\s*:/)
    if (m) members.add(m[1] as string)
  }
  return [...members].sort()
}

/**
 * 提取 SlotMap 声明内 8 空格缩进的洞名键全集（`'name': {` 行）。
 * 上游槽位声明（declare module '@deepseek-ai/dsh-client-ui-slots' 内 SlotMap 增强块）。
 */
export function slotMapKeys(rawTypes: string): string[] {
  const keys = new Set<string>()
  for (const m of rawTypes.matchAll(/^ {8}'([^']+)': \{$/gm))
    keys.add(m[1] as string)
  return [...keys].sort()
}

/**
 * 提取具名槽洞声明块（洞名 → `kind/scope/owner` 三行）并压空白。
 * 上游洞形状（single/list/chain + owner props 类型名）即替换占位的注册契约。
 */
export function slotHole(rawTypes: string, holeName: string): string {
  const re = new RegExp(
    `^ {8}'${holeName.replace(/[.*+?${}()|[\]\\]/g, '\\$&')}': \\{([\\s\\S]*?)^ {8}\\}`,
    'm',
  )
  const m = rawTypes.match(re)
  expect(m, `SlotMap 未声明洞位 ${holeName}`).toBeTruthy()
  if (m === null) throw new Error(`SlotMap 未声明洞位 ${holeName}`) // 类型收窄（expect 不窄化——测试类型门）
  return norm(m[1] ?? '')
}

/** 提取上游包 `dsh.client` 声明（boot manifest 组合依赖清单——包级公开常量面） */
export function dshClientDecl(_anchor: Anchor, name: string): DshClientDecl {
  const pkg = upstreamPkg(_anchor, name)
  expect(pkg.dsh?.client, `${name} 缺 dsh.client 声明`).toBeTruthy()
  return pkg.dsh!.client as DshClientDecl
}
