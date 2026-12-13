// dirKey 声明缝（forge-dirs-unification §2.2/§2.5——目录事实单源 = @dsh-forge/lib-path
// ForgeDirs 基座）：基座键（FORGE_BASE_DIR_ENTRIES）+ project 自身条目（project-entries.ts）
// 为内置声明，其它插件经根 scope `reflect.provide('dirKeys.<声明方>', entries)` 反向拉取
// 合并——查询时现拉，不缓存不落注册表。
// 本模块只做三件事：
//   ① 声明合并（mergeDeclarations：基座 + project + 拉取声明）+ 解析入口薄封装
//      （resolveForgeDirs 直通 lib/path 单源）；
//   ② dirKeys.* 声明拉取缝（形状校验 fail-soft 单源 = lib/path dirKeyEntryShapeError：
//      malformed/forge.* 保留名跳过并 warn——诊断经装配期注入的 DirKeysPullDiagFace，不直落
//      console，AGENTS §7；同名键不去重不吞——两条声明原样收集，解析期注册表撞名报错点名
//      两方，bug 32532117）；
//   ③ 工作区分区派生（workspacePartitionsOf——.forge 初始化与审计的分区/允许集由键表
//      派生，无独立目录清单常量；解析失败 warn 降级内置声明集）。
// workspace/docs 相对派生 helpers 自 lib/path dir-segments 再导出（本域消费单入口）。
// 推式登记缝（服务键 forgeDirs 的 registerDirKeys/declareDirKeys/createDirKeyRegistry）
// 与独立目的地表（DIR_DESTINATIONS/ForgeDirDestinations/proposalDir）已删——forge_resolve_path
// 的枚举/参数/校验全部由带参条目派生（§2.3）。
import { FORGE_DIR_SEGMENT } from '@dsh-forge/lib-api/forge-dir-segments'
import { join } from 'node:path'
import type {
  ForgeDirDeclaration,
  ForgeDirEntry,
  ForgeDirSources,
} from '@dsh-forge/lib-path'
import {
  dirKeyEntryShapeError,
  FORGE_BASE_DIR_ENTRIES,
  FORGE_DIR_KEYS,
  isValidDirParam,
  resolveForgeDirs,
} from '@dsh-forge/lib-path'
import { PROJECT_DIRS_DECLARATION } from './project-entries.js'

export {
  forgeDirOfWorkspace,
  docsRootOfForgeDir,
  workspaceDocsRoot,
} from '@dsh-forge/lib-path'

/** 基座键清单再导出（测试/界面派生单源——lib/path FORGE_DIR_KEYS） */
export { FORGE_DIR_KEYS }

/** 基座声明（lib/path 单源直通——forge_dirs / dirFacts / init / audit 同一声明拉取的起点） */
export const FORGE_DIRS_BASE_DECLARATION: ForgeDirDeclaration = {
  source: 'forge 本体（@dsh-forge/lib-path）',
  entries: FORGE_BASE_DIR_ENTRIES,
}

// ─────────────────── dirKeys.* 反向拉取缝（跨 scope 装配形态的声明合并） ───────────────────

/**
 * 第三方声明约定服务名前缀：声明方插件在根 scope `reflect.provide('dirKeys.<declarer>', entries)`
 * 提供自己的目录条目对象（键 = 目录键，值 = ForgeDirEntry——plugin-forge 按会话隔离实例化、
 * 声明方为全局行——跨 scope 下推式注册均被隔离过滤，唯一可达方向 = 消费侧拉取）。
 */
export const DECLARED_DIR_KEYS_PREFIX = 'dirKeys.'

export type DirKeyEntryRecord = Record<
  string,
  ForgeDirEntry<readonly never[], readonly never[]>
>

export type DirKeyDeclaredValue = // dirKeys.* 取值全集（运行期未定形——取值侧 typeof 分流）
  DirKeyEntryRecord | string | number | boolean | null | undefined

/** cordis reflect 面消费子面（反向拉取缝——props 枚举约定名 + get 取值） */
export interface ReflectDeclarePullFace {
  /** 已声明服务名表（ReflectService.props——根级单例，含全部已声明属性名） */
  readonly props?: Readonly<Record<string, DirKeyDeclaredValue>>
  /** 按名取服务值（未隔离名解析至根 scope 实现） */
  get(name: string): DirKeyDeclaredValue
}

/**
 * 拉取缝诊断发射面（注入闭包——本模块纯函数零依赖，不 import faces；形状兼容 ForgeDiagBase
 * 子集，装配点以 emit 桥接接线）。降级不静默：缺席 = 零发射，业务行为不变。
 */
export type DirKeysPullDiagFace = (payload: {
  readonly level: 'warn'
  readonly event: string
  readonly message: string
}) => void

/** 条目形状校验单源 = lib/path dirKeyEntryShapeError（两条拉取缝共用——再导出供域内测试/工具引用） */
export { dirKeyEntryShapeError }

/**
 * 反向拉取第三方目录键声明（AGENTS 1.6 在场性现查——每个消费点现查，检测结果不缓存）：
 * 枚举 reflect.props 中 `dirKeys.` 前缀约定名，逐名现取条目对象（键 = 目录键），
 * 逐条形状校验（lib/path dirKeyEntryShapeError 单源——malformed/forge.* 保留名跳过不抛，
 * warn 留痕）；同名键不吞不去重——两条声明各自原样收集，撞名由解析期注册表报错点名
 * 两个声明方（bug 32532117——不取先到者）。reflect 缺席 / 读取抛 / 约定名无值 = 该名
 * 零贡献零抛——降级径经 onDiag warn 留痕。
 */
export function collectDeclaredDirKeys(
  reflect: ReflectDeclarePullFace | undefined,
  onDiag?: DirKeysPullDiagFace,
): readonly ForgeDirDeclaration[] {
  const collected: ForgeDirDeclaration[] = []
  const props = reflect?.props
  if (props === undefined) {
    if (reflect !== undefined) {
      onDiag?.({
        level: 'warn',
        event: 'forge-dirs-declare',
        message:
          '声明拉取缝降级：reflect 在场但 props 名表缺席，第三方 dirKeys.* 声明不可枚举',
      })
    }
    return collected
  }
  let conventionNames = 0
  for (const name of Object.keys(props)) {
    if (!name.startsWith(DECLARED_DIR_KEYS_PREFIX)) continue
    conventionNames += 1
    let value: DirKeyDeclaredValue
    try {
      value = reflect?.get(name)
    } catch (error) {
      onDiag?.({
        level: 'warn',
        event: 'forge-dirs-declare',
        message: `声明拉取缝降级：约定名 ${name} 取值抛（${error instanceof Error ? error.message : String(error)}），该名零贡献`,
      })
      continue
    }
    if (value === null || typeof value !== 'object') {
      onDiag?.({
        level: 'warn',
        event: 'forge-dirs-declare',
        message: `声明拉取缝降级：约定名 ${name} 取值非对象（条目集形态 = Record<目录键, ForgeDirEntry>），该名零贡献`,
      })
      continue
    }
    const entries: DirKeyEntryRecord = {}
    for (const [key, entry] of Object.entries(value)) {
      const shapeError = dirKeyEntryShapeError(key, entry)
      if (shapeError !== undefined) {
        onDiag?.({
          level: 'warn',
          event: 'forge-dirs-declare',
          message: `声明拉取缝降级：约定名 ${name} 条目 malformed 跳过（${shapeError}）`,
        })
        continue
      }
      entries[key] = entry
    }
    if (Object.keys(entries).length > 0)
      collected.push({ source: name, entries })
    else {
      onDiag?.({
        level: 'warn',
        event: 'forge-dirs-declare',
        message: `声明拉取缝零产出：约定名 ${name} 无一条可用条目（取值非对象/malformed/保留名）`,
      })
    }
  }
  return collected
}

/** 合并声明视图（基座 + project 条目 + 拉取声明追加——逐查询现算，不落注册表；project 即
 *  汇总工具所在插件，自身条目直接并入，不走 dirKeys.* 反射拉取） */
export function mergeDeclarations(
  pulled: readonly ForgeDirDeclaration[],
): readonly ForgeDirDeclaration[] {
  return [FORGE_DIRS_BASE_DECLARATION, PROJECT_DIRS_DECLARATION, ...pulled]
}

/** 已声明键清单（声明序——基座键、project 键在前、第三方按拉取序追加） */
export function declaredDirKeys(
  declarations: readonly ForgeDirDeclaration[],
): readonly string[] {
  const keys: string[] = []
  for (const declaration of declarations)
    keys.push(...Object.keys(declaration.entries))
  return keys
}

/** 按键查条目（缺席 = undefined——调用方决定拒绝形态） */
export function declaredEntryOf(
  declarations: readonly ForgeDirDeclaration[],
  key: string,
): ForgeDirEntry<readonly never[], readonly never[]> | undefined {
  for (const declaration of declarations) {
    const entry = (declaration.entries as DirKeyEntryRecord)[key]
    if (entry !== undefined) return entry
  }
  return undefined
}

/** 解析当次声明集（直通 lib/path 单源——成环/缺依赖/撞名报错与参数校验同源） */
export function resolveDeclaredDirs(
  declarations: readonly ForgeDirDeclaration[],
  sources: ForgeDirSources,
  params: Readonly<Partial<Record<'slug' | 'localId', string>>> = {},
): Record<string, string> {
  return resolveForgeDirs(declarations, sources, params)
}

/** 参数合法性判读（lib/path 单源再导出——forge_resolve_path typed 拒绝预检用） */
export { isValidDirParam }

// ─────────────────── 工作区分区派生（.forge 初始化与审计的键表派生单点） ───────────────────

const toPosix = (p: string): string => p.replaceAll('\\', '/')

/**
 * 工作区分区派生（AC：.forge 初始化与审计的目录清单由 ForgeDirs 键表派生，无独立清单常量）：
 * 以 {workspaceRoot, dshHome:'', projectRoot:''} 注入解析全部声明键，取解析结果中落在
 * `{workspaceRoot}/{FORGE_DIR_SEGMENT}/` 下的键为分区（.forge 前缀 posix 相对路径，声明序）。
 * 解析失败 = warn 降级内置声明集（基座 + project——工作区三个分区键只依赖 workspaceRoot，
 * 恒可解析）；工作区外键（如 knowledge.root = {workspaceRoot}/.knowledge）不入分区。
 */
export function workspacePartitionsOf(
  workspaceRoot: string,
  declarations: readonly ForgeDirDeclaration[],
  onDiag?: DirKeysPullDiagFace,
): readonly string[] {
  const sources: ForgeDirSources = {
    dshHome: '',
    projectRoot: '',
    workspaceRoot,
  }
  let resolved: Record<string, string>
  try {
    resolved = resolveForgeDirs(declarations, sources)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    onDiag?.({
      level: 'warn',
      event: 'forge-dirs-declare',
      message: `目录键解析降级（${message}）——回退内置声明集（基座 + project）派生分区`,
    })
    resolved = resolveForgeDirs(mergeDeclarations([]), sources)
  }
  const prefix = toPosix(join(workspaceRoot, FORGE_DIR_SEGMENT)) + '/'
  const partitions: string[] = []
  for (const [key, abs] of Object.entries(resolved)) {
    void key
    const rel = toPosix(abs)
    if (!rel.startsWith(prefix)) continue
    partitions.push(FORGE_DIR_SEGMENT + '/' + rel.slice(prefix.length))
  }
  return partitions
}
