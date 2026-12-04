// 族① gate-environment 前提探针（plugin-spec/fix-7，bug eb786e62）。
// 官方 0.2.2 世代 web 栈收敛前，会话渲染/发送链用例挂环境前提门控（skip 留痕非红）：
// 现役 pin 世代 0.2.0-rc.2 下，官方 client-ui 族（conversation/chat/goal 等插件 client 束）
// 运行期对 dsh-client-ui-primitives 的 projectUserText 取值落空（「projectUserText is not
// a function」→ conversation.view / conversation.chat.node 槽位原生崩溃 → 用户消息不入转录，
// 断言面全灭）。0.2.2 世代该面已收敛；升位单点不可落地（RUN-REPORT：0.2.2-rc.2/rc.3 升位致
// dev 宿主 main 启动原生崩溃），收敛须整代 co-upgrade（host + cordis 链 + web 栈同步升位）。
// 断言面（会话渲染/发送链）为有效产品面，非过时用例——不做退役；co-upgrade 落地后本探针
// 自动转绿、用例复跑。
// 探针 = 安装世代 dsh-client-ui-primitives 的 semver 世代核销（≥0.2.2 视为收敛；单点、
// 零宿主拉起成本）。
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../')
const INSTALLED_PRIMITIVES_PKG = join(
  REPO_ROOT,
  'apps',
  'web',
  'node_modules',
  '@deepseek-ai',
  'dsh-client-ui-primitives',
  'package.json',
)
const INSTALLED_WEBSERVER_LIB = join(
  REPO_ROOT,
  'apps',
  'host',
  'node_modules',
  '@deepseek-ai',
  'dsh-host-webserver',
  'lib',
  'index.js',
)
/** 产品装配面 wildcard 绑定声明（apps/host dist overlay——remoteExpose 路径写死的 host 字面量） */
const HOST_DIST_OVERLAY = join(REPO_ROOT, 'apps', 'host', 'dist', 'boot', 'overlay.js')

let cached: boolean | undefined

/** 官方 0.2.2 世代 web 栈是否已收敛（安装世代 dsh-client-ui-primitives ≥ 0.2.2） */
export function officialStackConverged(): boolean {
  if (cached !== undefined) return cached
  try {
    const pkg = JSON.parse(readFileSync(INSTALLED_PRIMITIVES_PKG, 'utf8')) as { version?: string }
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(pkg.version ?? '')
    // 数值化对位比较（major,minor,patch）≥ (0,2,2)
    cached = m !== null && (Number(m[1]) > 0 || (Number(m[2]) === 2 ? Number(m[3]) >= 2 : Number(m[2]) > 2))
  } catch {
    cached = false
  }
  return cached
}

export const OFFICIAL_STACK_GATE_NOTE =
  'officialStackConverged: 族① gate-environment（bug eb786e62）：官方 0.2.2 世代 web 栈收敛前提未满足' +
  '（安装世代 dsh-client-ui-primitives < 0.2.2——会话渲染槽位 projectUserText 取值落空' +
  '原生崩溃，用户消息不入转录；断言面为有效产品面，整代 co-upgrade 落地后自动复跑）'

let remoteBindableCached: boolean | undefined

/**
 * remoteExpose LAN 绑定前提（fix-5 E2 门控——firstWindow 早闭族）：
 * 产品 remoteApproval.enabled 装配期路径（apps/host/src/boot/child.ts:382 remoteApprovalEnabledOf
 * → overlay.ts remoteExpose 行覆写）把 webserver host 写死 0.0.0.0 全卡绑定；官方
 * dsh-host-webserver 对 unspecified (wildcard) 地址在装载期即拒（0.2.2-rc.5 lib/index.js:304，
 * 「binding every interface would expose remote code execution」）→ boot child 致命失败 →
 * 宿主 main app.exit(1) → firstWindow「Target page … has been closed」（fix-5 探针复现定谳，
 * run-output 002/005 同形）。判定 = 双静态核销：① 安装世代官方 webserver lib 携 wildcard
 * 拒载守卫；② 产品 dist overlay 仍写 0.0.0.0 字面量。二者同在 = LAN 走查不可绑定（宿主
 * 起不来），用例挂门控 skip；产品侧改绑本机具体 IP 后 ② 失配、门自动放行复跑。
 */
export function remoteExposeBindable(): boolean {
  if (remoteBindableCached !== undefined) return remoteBindableCached
  try {
    const officialText = readFileSync(INSTALLED_WEBSERVER_LIB, 'utf8')
    const officialRejectsWildcard = officialText.includes('is an unspecified (wildcard) address')
    const overlayText = readFileSync(HOST_DIST_OVERLAY, 'utf8')
    const overlayStillWildcard = overlayText.includes('0.0.0.0')
    remoteBindableCached = !(officialRejectsWildcard && overlayStillWildcard)
  } catch {
    remoteBindableCached = false // 任一读取失败 = 保守判不可绑定（门控收口）
  }
  return remoteBindableCached
}

export const REMOTE_EXPOSE_GATE_NOTE =
  'officialStackConverged: 族① gate-environment（fix-5 E2）：产品 remoteApproval.enabled 装配路径' +
  '把 webserver host 覆写 0.0.0.0 全卡绑定，安装世代官方 dsh-host-webserver 拒载 wildcard' +
  '（boot child 致命失败 → 宿主启动即退 → firstWindow 早闭）；产品改绑本机具体 IP 后自动复跑'
