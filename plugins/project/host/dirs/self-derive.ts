// host/dirs · self-derive——deriveTaskStoreDir 唯一实现缝（plugin-task-loop/1.32② 起源，
// core 委托缝已退役）：添加项目向导派生行由本缝承接同语义动词：tasksHome 两级解析
//（config.tasksHome > forge 根派生 {forgeHome}/projects——§2.4 forge 根单点）+ lib-path 单源算法
//（deriveTaskStoreDir/classifyRegistrationCollision——零复制）+ 碰撞三态同收口（suspected-move →
// ERR_SUSPECTED_MOVE typed 拒绝；在册项目任务库消歧——行源 = 插件 project.db）。
// 单源纪律：core forgeProjects 服务键在场也不读——派生实现只在插件自有链。
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { errMessage } from '@dsh-forge/lib-util'
import {
  classifyRegistrationCollision,
  deriveTaskStoreDir as deriveStoreDir,
} from '@dsh-forge/lib-path'
import type { DeriveTaskStoreDirResult } from '@dsh-forge/lib-api/dto/forge'
import type { SuspectedMoveData } from '@dsh-forge/lib-api/errors'

/**
 * ERR_SUSPECTED_MOVE typed 拒绝（形状 = projects/errors SuspectedMoveError 同构——
 * boundaries 机检 ① 四域互禁横向 import，本域内形状复制零语义：code 字面量锚
 * lib-api ERROR_CODES 单源，data 载荷 = classifier guidance 三元原样透传）。
 */
class SelfSuspectedMoveError extends Error {
  readonly code = 'ERR_SUSPECTED_MOVE' as const
  readonly data: SuspectedMoveData
  constructor(data: SuspectedMoveData) {
    super(data.guidance)
    this.name = this.code
    this.data = data
  }
}

/** 自 derivation 依赖缝（tasksHome 双缺 = fail-loud 普通错误） */
export interface SelfDeriveDeps {
  /** tasksHome（config.tasksHome——patch 下发 {forge}/projects，首优先） */
  readonly tasksHome?: string
  /** forge 根（resolveForgeHome 产物——缺席 tasksHome 时派生 {forgeHome}/projects） */
  readonly forgeHome?: string
  /** 中央在册 ws_path 清单（疑似移动消歧；缺席 = 空集） */
  readonly registeredWsPaths?: () =>
    | readonly string[]
    | Promise<readonly string[]>
  /** 诊断缝（realpath fail-soft 回退留痕——缺席零发射） */
  readonly onDiag?: (payload: {
    readonly level: 'info'
    readonly event: string
    readonly message: string
  }) => void
}

/** 自 derivation 动词（ForgeProjectsRemote deriveTaskStoreDir 端点消费面） */
export type SelfDeriveVerb = (
  workspaceDir: string,
) => Promise<DeriveTaskStoreDirResult>

/**
 * 入口归一（core canonicalizeDir 同口径——fix-30）：可达则 realpath（磁盘真值拼写），失败
 * 回退原拼写（fail-soft：网络盘等不可达场景零变化）。归一只统一 hash8 输入基准。
 */
async function canonicalizeDir(
  p: string,
  onDiag: SelfDeriveDeps['onDiag'],
): Promise<string> {
  try {
    return await realpath(p)
  } catch (cause) {
    onDiag?.({
      level: 'info',
      event: 'project-derive',
      message: `self-derive 目录 realpath 失败（fail-soft 回退原拼写）：${p}：${errMessage(cause)}`,
    })
    return p
  }
}

const nonEmpty = (v: string | undefined): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined

/**
 * 建自 derivation 动词（装配单例——typert-remotes 兜底消费）。tasksHome 两级解析与
 * 碰撞三态收口语义 = core deriveTaskStoreDirVerb 镜像（算法/分类器 lib-path 单源，
 * 本缝零复制零重推）。
 */
export function createSelfDeriveOf(deps: SelfDeriveDeps): SelfDeriveVerb {
  return async (workspaceDir) => {
    const forgeHome = nonEmpty(deps.forgeHome)
    const tasksHome =
      nonEmpty(deps.tasksHome) ??
      (forgeHome !== undefined ? join(forgeHome, 'projects') : undefined)
    if (tasksHome === undefined) {
      throw new Error(
        'deriveTaskStoreDir 不可用：tasksHome 未注入（config.tasksHome / forge 根双缺）',
      )
    }
    const canonical = await canonicalizeDir(workspaceDir, deps.onDiag)
    const collision = classifyRegistrationCollision(tasksHome, canonical)
    if (collision.state === 'suspected-move') {
      const rows = (await deps.registeredWsPaths?.()) ?? []
      const registered = new Set(
        rows.map((ws) => deriveStoreDir(tasksHome, ws)),
      )
      // 在册项目任务库消歧：existingDir 恰为某在册项目任务库 = 另一条
      // 在册工作区非孤儿——放行；孤儿（行源缺席）仍 ERR_SUSPECTED_MOVE typed 拒绝。
      if (!registered.has(collision.data.existingDir))
        throw new SelfSuspectedMoveError(collision.data)
    }
    return { dir: deriveStoreDir(tasksHome, canonical) }
  }
}
