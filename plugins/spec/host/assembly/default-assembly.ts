// host/assembly · default-assembly.ts —— spec 单装缺省装配（plugin-spec 1.4）：
//   ① db 缺省路径：{home}/forge/db/spec/spec.db（openSpecDb/specDbFileName 单源——1.3）；
//   ② forgeSpecs 域服务常驻构建：writeSpecDoc 文件写缝注真实现（tmp+rename 原子写，
//      落 resolveWsPath(projectKey) 检出根——失败上抛 → 服务层事务回滚零半态）；
//      removeSpecDoc 文件移除缝注真实现（fs.rm——删除提交后移除，失败由服务层诊断留痕）；
//   ③ home 缺省约定：env DSH_HOME（project/task-loop 实况同径；显式 config.home 覆写）。
// home 缺席 / db 打开失败 = 整体降级缺席（返回 undefined——零 provide，诊断留痕不阻载）。
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DiagEventPayload, DiagLevel } from '@dsh-forge/lib-diag'
import {
  openSpecDb,
  specDbFileName,
  type SpecDomainDb,
} from '../db/connection.js'
import { SpecError } from '../domain/specs/errors.js'
import type { ForgeTasksContainerCardsFace } from './task-cards-face.js'
import {
  createForgeSpecsService,
  type ForgeSpecsService,
} from '../domain/specs/service.js'
import { canonicalizePath, resolveProjectKey } from '@dsh-forge/lib-path'

export { specDbFileName }

/** 单装装配 config（全可选——缺省面 = DSH_HOME + 缺省 db 落点）。 */
export interface SpecAssemblyConfig {
  /** DSH home（db 缺省落点根；缺席 = env DSH_HOME，双缺 = 降级缺席） */
  readonly home?: string
  /** 库文件覆盖（':memory:' 供测试；缺省 = {home}/forge/db/spec/spec.db） */
  readonly dbFile?: string
  /** projectKey → 项目检出根（Spec 文档落盘根锚；缺席 = 诊断留痕 + 写缝拒绝不落半态） */
  readonly resolveWsPath?: (projectKey: string) => string
  /** git porcelain 探针缝（缺省写缝主根归拢 lib 单源消费——测试注桩；缺省 = lib 真探针） */
  readonly gitPorcelain?: import('@dsh-forge/lib-path/project-root').GitPorcelainRunner
  /**
   * 任务卡守卫现查缝（spec-discard-and-delete §7.1——index.ts 装配位注入
   * taskCardsFaceOf(ctx)；listTasks 回 undefined = 删除守卫按 service-absent
   * fail-closed）。
   */
  readonly taskCardsOf?: () => ForgeTasksContainerCardsFace | undefined
}

type AssemblyDiag = (line: string, level?: DiagLevel) => void

/** 单装装配产物（服务常驻 + 库句柄生命周期）。 */
export interface SpecAssembly {
  readonly db: SpecDomainDb
  readonly specs: ForgeSpecsService
  /** 库句柄关闭（插件 disposer 透传）。 */
  readonly dispose: () => void
}

/**
 * 检出根回退解析器（写缝/移除缝共用单源——bug fefd5149 缝② + M3 写侧归拢双锚）：
 * 按调用会话 cwd 归拢解析——cwd 落 worktree 检出（marker 触发）时归属键已归拢主根键，
 * 文档落盘同步解析主检出根；非 worktree cwd 主根缺席 = 直写 cwd。键不匹配（跨项目
 * cwd）= undefined 拒绝不猜；空 cwd = undefined（键径调用无 cwd 锚，如删除移除段）。
 */
function cwdWsResolver(
  cwd: string,
  gitPorcelain?: import('@dsh-forge/lib-path/project-root').GitPorcelainRunner,
): (projectKey: string) => string | undefined {
  return (projectKey) => {
    if (cwd === '') return undefined
    const rollup = resolveProjectKey(cwd, {
      registryQuery: () => undefined,
      ...(gitPorcelain !== undefined ? { gitRunner: gitPorcelain } : {}),
    })
    return projectKey === rollup.key ? (rollup.mainRoot ?? cwd) : undefined
  }
}

/**
 * Spec 文档文件写缝真实现（tmp+rename 原子写，同步形态——服务层同事务内调用，
 * 写失败同步上抛 → 事务回滚零半态）：relPath 相对项目检出根解析
 *（resolveWsPath(projectKey)），目录逐级创建；任一步失败上抛 → 服务层事务回滚零半态。
 * 检出根解析缺席 = 抛错拒绝（fail-loud——不静默吞写）。
 */
export function createSpecDocWriter(
  resolveWsPath: ((projectKey: string) => string | undefined) | undefined,
): (relPath: string, content: string, projectKey: string) => void {
  return (relPath, content, projectKey) => {
    try {
      const root = resolveWsPath?.(projectKey)
      if (root === undefined || root === '') {
        throw new Error(
          `[spec] Spec 文档写缝缺席检出根解析（resolveWsPath）——拒绝落盘：${relPath}`,
        )
      }
      const absPath = join(root, relPath)
      mkdirSync(dirname(absPath), { recursive: true })
      const tmpPath = `${absPath}.tmp`
      writeFileSync(tmpPath, content, 'utf8')
      renameSync(tmpPath, absPath)
    } catch (cause) {
      // 文件写失败 → typed 上抛（服务层同事务回滚零半态；tool 面 → 失败 DTO 双友好回面）
      const message = cause instanceof Error ? cause.message : String(cause)
      throw new SpecError(
        'ERR_SPEC_DOC_WRITE',
        `Spec 文档写盘失败：${message}`,
        { relPath, projectKey },
      )
    }
  }
}

/**
 * Spec 文档文件移除缝真实现（写缝 createSpecDocWriter 的对称位，spec-discard-and-delete
 * §6.4）：relPath 相对项目检出根解析后 fs.rm。抛普通 Error 而非 SpecError——移除发生在
 * 删除事务提交之后（不可回滚面），失败由服务层经诊断留痕（§6.5）；检出根解析缺席同样
 * 抛错 → 服务层 error 留痕（诚实降级不静默）。rmSync force —— 登记行在而文件缺失时
 * 幂等通过（无文件可删不算失败）。
 */
export function createSpecDocRemover(
  resolveWsPath: ((projectKey: string) => string | undefined) | undefined,
): (relPath: string, projectKey: string) => void {
  return (relPath, projectKey) => {
    const root = resolveWsPath?.(projectKey)
    if (root === undefined || root === '') {
      throw new Error(
        `[spec] Spec 文档移除缝缺席检出根解析（resolveWsPath）——拒绝移除：${relPath}`,
      )
    }
    rmSync(join(root, relPath), { force: true })
  }
}

/**
 * 单装缺省装配（index.ts 装配本体单点）：db 打开 + forgeSpecs 服务常驻构建。
 * home 缺席（DSH_HOME 未设且无 config.home）或 db 打开失败 → undefined（零 provide 降级）。
 */
export function assembleSpecServices(
  config: SpecAssemblyConfig = {},
  diag?: AssemblyDiag,
): SpecAssembly | undefined {
  // 链后规范化（forge-home-path-canonicalization，dsh home 层级）：最终值收敛真实路径。
  const raw = config.home ?? process.env.DSH_HOME
  const home = raw === undefined ? undefined : canonicalizePath(raw)
  if (home === undefined) {
    diag?.(
      '[spec] 缺省装配缺席：home 未注入（config.home / env DSH_HOME 双缺）——域服务零 provide（降级不阻载）',
      'warn',
    )
    return undefined
  }
  let db: SpecDomainDb
  try {
    db = openSpecDb(
      home,
      config.dbFile !== undefined ? { file: config.dbFile } : {},
    )
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    diag?.(
      `[spec] spec.db 打开失败——域服务降级缺席（fail-soft 不阻载）：${message}`,
      'error',
    )
    return undefined
  }
  const specs = createForgeSpecsService({
    db: db.db,
    repos: db.repos,
    ...(config.gitPorcelain !== undefined
      ? { gitPorcelain: config.gitPorcelain }
      : {}),
    ...(config.taskCardsOf !== undefined
      ? { taskCardsOf: config.taskCardsOf }
      : {}),
    // 结构化诊断发射缝：payload 形态 → 行形态（diagConsoleLine 同构——[event] message 按级分流）
    ...(diag !== undefined
      ? {
          onDiag: (payload: Omit<DiagEventPayload, 'process'>) =>
            diag(`[${payload.event}] ${payload.message}`, payload.level),
        }
      : {}),
    writeSpecDoc: (relPath, content, projectKey, cwd) => {
      // 检出根解析缝（bug fefd5149 缝② + M3 写侧归拢双锚）：config.resolveWsPath 显式
      // 注入优先（组合器/测试缝）；缺席 = 缺省缝按调用 cwd 归拢解析（cwdWsResolver 单源）。
      const write = createSpecDocWriter(
        config.resolveWsPath ?? cwdWsResolver(cwd, config.gitPorcelain),
      )
      return write(relPath, content, projectKey)
    },
    // 文件移除缝真实现（spec-discard-and-delete §6.4——写缝对称位）：检出根解析同写缝
    // 单源（config.resolveWsPath 优先 / cwd 回退）；移除失败抛错 → 服务层 error 级诊断
    // 留痕不回滚（spec 行已删，§6.5 不可回滚面）。
    removeSpecDoc: (relPath, projectKey, cwd) =>
      createSpecDocRemover(
        config.resolveWsPath ?? cwdWsResolver(cwd, config.gitPorcelain),
      )(relPath, projectKey),
  })
  return {
    db,
    specs,
    dispose(): void {
      db.db.close()
    },
  }
}

/** home 目录缺省约定单源：显式 config.home > env DSH_HOME（双缺 = undefined）。链后规范化（forge-home-path-canonicalization，dsh home 层级）——入口拼写收敛真实路径。 */
export function resolveSpecHome(
  config: Pick<SpecAssemblyConfig, 'home'>,
): string | undefined {
  const raw = config.home ?? process.env.DSH_HOME
  return raw === undefined ? undefined : canonicalizePath(raw)
}
