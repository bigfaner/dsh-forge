// INV-3 安装互斥 loud-fail 守卫（bug ef3e92ea——forge-aggregate-bundle 1.32）：
// 对侧 forge 聚合 bundle 已激活（经 forge/plugin-presence-query bail 问询同步现查——
// forge 侧 apply 守卫段挂应答监听、问询对侧、裁决在同一同步段内完成，AGENTS §1.6
// 三铁律：调用期求值、零缓存、异常视同缺席）而本行缺 bundle 组合标记（comboMark
// 缺席 = solo patch 行越装——bundle 六插行与 solo patch 行同 id 键合并整行替换，裸
// config 越装激活）→ throw loud-fail，不静默共存。forge 侧对偶守卫见 plugins/forge/host/index.ts。

import { z } from 'zod'

/** launcher 供服 profileContext 服务键（官方 cordis Context 声明——Path B 名单现查；forge patch !!js 同键先例） */
export const PROFILE_CONTEXT_SERVICE_KEY = 'profileContext'

/** forge 聚合 bundle 包名（Path B 名单比对锚——与 plugins/forge/package.json name 同值单源） */
export const FORGE_PKG = '@dsh-forge/forge'

/** forge 在场问询闭包（同步——互斥守卫整段不得跨 await；返回 true = forge 已激活）。
 *  生产真身 = lib/api plugin-events 的 forgePresenceProbeOf(ctx)；测试侧注入同步替身。 */
export type ForgePresenceProbe = () => boolean

/** 安装互斥守卫消费的 config 面（成员 HostConfig 以 comboMark 字段结构兼容） */
export interface InstallMutexConfigFace {
  /** bundle 六插行组合装载标记（forge patch 成员行下发 comboMark: true——solo patch 行越装缺此键） */
  readonly comboMark?: boolean
}

/** reflect 子面 schema（外部无类型数据入口的运行期收窄——reflect 在场且 get 为函数） */
const REFLECT_FACE_SCHEMA = z.object({
  get: z.function({ input: [z.string()] }),
})

/** profileContext 服务载荷 schema（startedBundles 字符串数组；缺席或劣形 = 未检出） */
const PROFILE_CONTEXT_SCHEMA = z.object({
  startedBundles: z.array(z.string()),
})

interface ReflectCarrierFace {
  readonly reflect?: z.infer<typeof REFLECT_FACE_SCHEMA>
}

/**
 * 安装互斥守卫（成员 apply 激活期首查——任何装配副作用之前）。
 *
 * 双判据（launcher 层序官方语义——后应用层整行替换同 id 行，README.zh「后应用的层优先」）：
 * ① Path A（bundle 先装、solo 后装）：solo 层在后 → solo 裸行整行替换 bundle comboMark
 *    行 → comboMark 缺席 + forge 在场问询应答 → throw；
 * ② Path B（solo 先装、bundle 后装）：bundle 层在后 → comboMark 行获胜，①失效——
 *    改判据 = profileContext.startedBundles 名单同时含 forge 与本包（solo bundle 仍以
 *    独立 bundle 名单在场）→ throw（官方面核销 packages/boot/app-boot profile-context.ts
 *    ProfileContext.startedBundles——启动期 bundles 名单快照，dsh launcher 供服）。
 * @param ctx 宿主 ctx（泛型入参——schema 收窄 reflect 子面后取服务；Path B 名单现查 / Path A 问询闭包）
 * @param config 插件行 config（comboMark 在场 = bundle 组合装载行获胜）
 * @param member 本包名（冲突报文指名 + Path B 名单比对锚）
 * @param forgePresence forge 在场问询闭包（同步替身注入点——测试侧组合根装配）
 */
export function assertInstallMutex<C>(
  ctx: C,
  config: InstallMutexConfigFace | undefined,
  member: string,
  forgePresence: ForgePresenceProbe,
): void {
  let forgeActive = false
  try {
    forgeActive = forgePresence()
  } catch {
    forgeActive = false // 问询异常视同缺席（fail-soft——检测不阻载正常激活）
  }
  if (!forgeActive) return // forge 缺席（solo 正常单装）——放行
  if (config?.comboMark !== true) {
    throw conflictError(
      member,
      'solo patch 裸行越装（bundle comboMark 组合标记缺席）',
    )
  }
  if (soloBundleCoInstalled(ctx, member)) {
    throw conflictError(
      member,
      'solo bundle 仍在 profile bundles 名单在场（后装 bundle 层行获胜形态）',
    )
  }
}

/** 冲突 loud-fail 报文（INV-3 指名——可见失败非静默共存） */
function conflictError(member: string, why: string): Error {
  return new Error(
    `[INV-3] 安装互斥冲突：forge 聚合 bundle 已激活（在场问询应答），` +
      `${member} 不得经 solo 通道越装（${why}）——请卸载 solo 包或改用 forge 聚合 bundle 通道`,
  )
}

/** Path B 判据（launcher 供服 profileContext 现查——schema 校验不过 = 未检出，fail-soft 放行） */
function soloBundleCoInstalled<C>(ctx: C, member: string): boolean {
  try {
    const carrier = ctx as C & ReflectCarrierFace
    const reflect = carrier.reflect
    if (
      reflect === undefined ||
      !REFLECT_FACE_SCHEMA.safeParse(reflect).success
    ) {
      return false
    }
    // get 经原 reflect 对象调用（this 绑定承重——schema 解析副本会换载体）
    const profileParsed = PROFILE_CONTEXT_SCHEMA.safeParse(
      reflect.get(PROFILE_CONTEXT_SERVICE_KEY),
    )
    if (!profileParsed.success) return false
    const list = profileParsed.data.startedBundles
    return list.includes(FORGE_PKG) && list.includes(member)
  } catch {
    return false
  }
}
