// G3 spec 子 tab 本体（overview-dockkit-alignment——对齐 apps/web 提案子 tab 形态）：
// 状态 chips 行（七态中文：草稿/送审中/已批准/进行中/待验收/已完成/已废弃——六态客户端
// 并集过滤 + 已废弃单值互斥筛选[服务端承载 statusFilter=discarded——spec-discard-and-delete
// 24]）+ 列表行（标题 +
// 状态 tag + 打开入口[打开新会话——onStartSession 缺席 = 不呈现，降级安全] + 状态流转钮
// [终态无出边 = 不呈现；点击开 SpecTransitionDialog] + 删除钮[spec-discard-and-delete 23——
// draft/discarded 才呈现；点击开 SpecDeleteDialog 确认框] + 行展开元数据（两列网格：标识 |
// 档位 / Goal·AC | 更新；文档区在最下方——本体行与目录其余文件合一清单「文档（N 篇）」
// [detail 按需装载——doc 悬空态标注]）。SpecCardDto 字段面消费——mode/谱系/作者无等价物不映射（spec 裁定留痕）。
// 数据源 = forgeSpecs Typert namespace（overviewSpecsRpcFactory 单门——rpc.ts specs 切片）。
// 失败两支分开（spec AC）：typed 拒绝（spec 插件缺席 = namespace/方法缺席）→ 错误条 +
// emitDiag 面（forgeDiagEmit）error 留痕；身份未解析（host 半 ws null = ok([])）→ 静默
// 空态 + info 留痕。刷新 = 进入 tab 拉取（本组件仅在 spec 子 tab 激活时挂载——卸载即清态）
// + 搜索/手动刷新重取；⚠ 无 spec-changed 事件缝（forge:events 仅 tasks-changed——已核销
// rpc-channels 订阅面）→ spec 数据变更无推送重取，以手动刷新按钮兜底（声明注释即本段）。
// chips 过滤 = 客户端承载（forgeSpecs/list statusFilter 为单值参，多选并集不可表达——
// 提案域同款差异，非漂移）；搜索 = 服务端承载（list search 参透传——Hard Rule）。
// 1.2 增强（overview-dockkit-alignment）：文档区目录列举——spec.md 本体行保留既有文档入口，
// 其余条目逐行呈现（dsh-forge 文档行同形：图标 + 文件名 [+（状态）] + 行尾 ›，无类型
// chip；子目录行静态、无查看入口——listDir 契约扩展后混合入列，经 DirEntry.kind 分流；
// 子树递归列举，行名 = 相对 specs/{slug}/ 的路径）。数据源 = forgeDirs.facts workspaceRoot
// 锚定 + forgeFs.listDir 列 relPath 所在目录（既有 @Remote 零新端点）；列举失败 = fail-soft
// 单行降级 + diag 留痕（不阻断元数据区渲染）。查看通道官方唯一径（2.8 用户裁决
// 2026-11-24：文档打开沿用官方渠道）：文档行/目录列举文件点击 = onOpenDoc → 官方
// documentpreview（ctx.sidebarRight.openResource + sessionFileAddress——内置 markdown/
// html/文本/图片/pdf/office 渲染，按后缀自动选渲染器）；全部文件同一通道，无分流降级。
// ⚠ forgeFs 键归属与 f5 联动声明（判定留痕）：目录锚定用 forgeDirs.facts 的 workspaceRoot
// ——主根项目形态下 .forge/specs 归主根；worktree 检出形态的同构错位（主根 vs worktree
// .forge 归属）归 f5-task-key-family 聚合修口，本任务只做联动声明不重复修。
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { DirListing } from '@dsh-forge/lib-api/dto/fs'
import {
  Tag,
  Tooltip,
  StateDot,
  type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { EmptyState, ErrorBar, isoTimeLabelZh } from '../../components.js'
import {
  createForgeRpcClient,
  forgeDiagEmit,
  type ForgeRpcClient,
  type SpecCardDto,
  type SpecDetailDto,
} from '../../rpc.js'
import { overviewSpecsRpcFactory } from './overview-client.js'
import {
  absSpecDirOf,
  hasActiveStatusFilter,
  isChipDisabled,
  joinSpecFileRel,
  searchQueryOf,
  specDocDirOf,
  specForgeDocRelOf,
} from './overview-model.js'
import type { SessionOpenRequest } from './message-format.js'
import {
  SPEC_TRANSITION_MATRIX,
  SpecTransitionDialog,
} from './spec-transition-dialog.js'
import { SpecDeleteDialog } from './spec-delete-dialog.js'
import './overview.css'

/** 行头状态流转钮文案（单点——改名只动此行） */
export const SPEC_ADVANCE_LABEL = '流转'

/** 行头删除钮文案（单点——改名只动此行） */
export const SPEC_DELETE_LABEL = '删除'

/** 删除开放状态集（draft / discarded——plugins/spec host 删除守卫白名单的 UI 消费边；
 *  其余状态不渲染删除钮——design/ui.md §3.1 可见性规则） */
const SPEC_DELETE_OPEN_STATUSES: ReadonlySet<string> = new Set([
  'draft',
  'discarded',
])

/** 行头删除钮可见性（纯投影——开放集之外不渲染） */
export function specDeleteAvailable(specStatus: string): boolean {
  return SPEC_DELETE_OPEN_STATUSES.has(specStatus)
}

/** Spec 七态值域（形状权威 = plugins/spec status-machines SPEC_STATES——行序 = 生命周期序，
 *  discarded 居末；chips 行序同源——spec-discard-and-delete 24） */
export const SPEC_STATUSES = [
  'draft',
  'awaiting_approval',
  'approved',
  'in_progress',
  'awaiting_acceptance',
  'completed',
  'discarded',
] as const

export type SpecStatus = (typeof SPEC_STATUSES)[number]

/** 七态中文标签（spec AC 词汇：草稿/送审中/已批准/进行中/待验收/已完成/已废弃） */
export const SPEC_STATUS_LABELS: Readonly<Record<SpecStatus, string>> = {
  draft: '草稿',
  awaiting_approval: '送审中',
  approved: '已批准',
  in_progress: '进行中',
  awaiting_acceptance: '待验收',
  completed: '已完成',
  discarded: '已废弃',
}

/** 状态 → 官方 StateDot 语义（官方无蓝/紫令牌——中性三档映射，提案子 tab 同款取舍） */
export const SPEC_STATUS_DOT: Readonly<
  Record<SpecStatus, 'idle' | 'warning' | 'ongoing' | 'done'>
> = {
  draft: 'idle',
  awaiting_approval: 'warning',
  approved: 'done',
  in_progress: 'ongoing',
  awaiting_acceptance: 'warning',
  completed: 'done',
  discarded: 'idle',
}

/** 状态 → 官方 Tag tone（行状态 tag 着色单源；spec 域零 danger 语义） */
export const SPEC_STATUS_TAG_TONE: Readonly<Record<SpecStatus, TagTone>> = {
  draft: 'neutral',
  awaiting_approval: 'info',
  approved: 'success',
  in_progress: 'neutral',
  awaiting_acceptance: 'info',
  completed: 'success',
  discarded: 'quiet',
}

/** 七态计数（无参全量行投影——chips 计数单源，不随搜索/过滤漂移） */
export function specStatusCounts(
  cards: readonly SpecCardDto[],
): Record<SpecStatus, number> {
  const counts: Record<SpecStatus, number> = {
    draft: 0,
    awaiting_approval: 0,
    approved: 0,
    in_progress: 0,
    awaiting_acceptance: 0,
    completed: 0,
    discarded: 0,
  }
  for (const card of cards) {
    const status = card.specStatus as SpecStatus
    if (status in counts) counts[status] += 1
  }
  return counts
}

/** 多选并集过滤（激活集空 = 全部；forgeSpecs/list statusFilter 单值参 → 客户端承载——见头注） */
export function filterSpecsByStatuses(
  cards: readonly SpecCardDto[],
  active: ReadonlySet<SpecStatus>,
): readonly SpecCardDto[] {
  if (active.size === 0) return cards
  return cards.filter((card) => active.has(card.specStatus as SpecStatus))
}

/** 展开元数据行集（纯投影——静态可测；两列网格行主序：标识|档位 / Roadmap|Milestone / Goal·AC|更新；
 *  未挂链的独立 Spec = Roadmap/Milestone 两行呈 —） */
export function specMetaRows(
  card: SpecCardDto,
  now: number,
): readonly { readonly label: string; readonly value: string }[] {
  return [
    { label: '标识', value: card.slug },
    {
      label: '档位',
      value: card.tiers.length > 0 ? card.tiers.join('/') : '—',
    },
    { label: 'Roadmap', value: card.milestone?.roadmapTitle ?? '—' },
    {
      label: 'Milestone',
      value: card.milestone
        ? `${card.milestone.seq}. ${card.milestone.title}`
        : '—',
    },
    { label: 'Goal·AC', value: `${card.goalCount} · ${card.acCount}` },
    { label: '更新', value: isoTimeLabelZh(card.updatedAt, now) },
  ]
}

/** 打开新会话预填（spec 渠道——无 mode 切换、不自动发送）：
 * `/forge-spec` 首行（spec 侧 /forge-spec 指令契约用例见
 * plugins/spec/tests/commands/forge-spec.test.ts——两插件以字面量样本互指，不互相 import）→
 * `@<spec 目录>/`（doc.relPath 所在目录——项目根相对，会话 @ 引用按工作区根解析；
 * doc 缺席 = 行省略）→ 标识/状态/档位/Goal·AC → `已生成文档：`（本体行 + 目录其余条目，
 * 悬空括注）→ 空行 → `我的意图：` 空位。 */
export function specSessionRequest(
  card: SpecCardDto,
  doc?: { readonly relPath: string; readonly dangling: boolean },
  extraNames: readonly string[] = [],
): SessionOpenRequest {
  const lines: string[] = ['/forge-spec']
  if (doc !== undefined) lines.push(`@${specDocDirOf(doc.relPath)}/`)
  lines.push(`名称：${card.title || card.slug}`)
  lines.push(`标识：${card.slug}`)
  lines.push(
    `状态：${SPEC_STATUS_LABELS[card.specStatus as SpecStatus] ?? card.specStatus}`,
  )
  lines.push(`档位：${card.tiers.length > 0 ? card.tiers.join('/') : '—'}`)
  lines.push(`Goal·AC：${card.goalCount} · ${card.acCount}`)
  if (doc !== undefined) {
    lines.push('已生成文档：')
    lines.push(
      `· ${docBaseNameOf(doc.relPath)}${doc.dangling ? '（悬空）' : ''}`,
    )
    for (const name of extraNames) lines.push(`· ${name}`)
  }
  lines.push('', '我的意图：')
  return { prefill: lines.join('\n') }
}

/**
 * spec 目录其余条目列举（本体行与 spec.md 过滤——展开区文档清单与预填共用单源）。
 * 递归全子树（对齐提案子 tab）：name = 相对 specs/{slug}/ 的 posix 路径；子目录不入列，只继续下钻——清单只呈文档。
 */
async function loadSpecDirEntries(
  client: Pick<ForgeRpcClient, 'fs' | 'dirs'>,
  projectId: string,
  doc: { readonly relPath: string },
): Promise<
  readonly {
    readonly name: string
    readonly rel: string
    readonly kind?: 'dir' | 'file'
  }[]
> {
  const dirRel = specDocDirOf(doc.relPath)
  const facts = await client.dirs.facts(projectId)
  const root = facts.find((row) => row.dirKey === 'workspaceRoot')?.dir ?? null
  if (root === null) throw new Error('workspaceRoot 解析缺席')
  const docBase = docBaseNameOf(doc.relPath)
  const out: { name: string; rel: string; kind?: 'dir' | 'file' }[] = []
  const visited = new Set<string>()
  const walk = async (subRel: string): Promise<void> => {
    const abs = absSpecDirOf(root, [dirRel, subRel].filter(Boolean).join('/'))
    if (visited.has(abs)) return // 回环防线（同一目录只列一次）
    visited.add(abs)
    const listing: DirListing = await client.fs.listDir(abs)
    for (const entry of listing.entries) {
      const name = joinSpecFileRel(subRel, entry.name)
      if (subRel === '' && (entry.name === docBase || entry.name === 'spec.md'))
        continue
      if (entry.kind === 'dir') {
        await walk(name)
        continue
      }
      out.push({ name, rel: joinSpecFileRel(dirRel, name), kind: entry.kind })
    }
  }
  await walk('')
  return out
}

export interface SpecStatusChipsProps {
  readonly counts: Readonly<Record<SpecStatus, number>>
  readonly active: ReadonlySet<SpecStatus>
  readonly onToggle: (status: SpecStatus) => void
  readonly onClear?: () => void
  /** 手动刷新（无 spec-changed 事件缝的兜底入口——缺席 = 无刷新面） */
  readonly onRefresh?: () => void
  /** 刷新在途标注 */
  readonly busy?: boolean
}

/** 六态 chips 行（复用任务 chips dswf-ov-stchips 同族 CSS——锚独立 data-dswf-ov-spchip） */
export function SpecStatusChips({
  counts,
  active,
  onToggle,
  onClear,
  onRefresh,
  busy,
}: SpecStatusChipsProps): ReactNode {
  const hasFilter = hasActiveStatusFilter(active)
  return (
    <div
      className="dswf-ov-stchips"
      role="group"
      aria-label="spec 状态过滤"
      data-dswf-ov-spchips=""
    >
      {SPEC_STATUSES.map((status) => {
        const count = counts[status] ?? 0
        // discarded chip 恒可点（单值互斥筛选入口——默认视图服务端不含 discarded，
        // 计数恒 0；禁用则永远进不了已废弃视图——design/ui.md §4.2）
        const disabled = status === 'discarded' ? false : isChipDisabled(count)
        const on = active.has(status)
        const cls = [
          'dswf-ov-stchip',
          on ? 'is-on' : '',
          disabled ? 'is-zero' : '',
        ]
          .filter(Boolean)
          .join(' ')
        return (
          <button
            key={status}
            type="button"
            className={cls}
            data-dswf-ov-spchip={status}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => {
              onToggle(status)
            }}
          >
            <StateDot state={SPEC_STATUS_DOT[status]} size={8} />
            <span className="dswf-ov-stchip-label">
              {SPEC_STATUS_LABELS[status]}
            </span>
            <span className="dswf-ov-stchip-count">{count}</span>
          </button>
        )
      })}
      {hasFilter && onClear !== undefined ? (
        <button
          type="button"
          className="dswf-ov-stchip dswf-ov-stchip-clear"
          data-dswf-ov-spchip-clear=""
          onClick={onClear}
        >
          ✕ 重置
        </button>
      ) : null}
      {onRefresh !== undefined ? (
        // 无 spec-changed 事件缝——手动刷新兜底入口（头注声明）
        <button
          type="button"
          className="dswf-ov-stchip dswf-ov-stchip-clear"
          data-dswf-ov-sprefresh=""
          aria-busy={busy === true}
          onClick={onRefresh}
        >
          ⟳ 刷新
        </button>
      ) : null}
    </div>
  )
}

export interface SpecTabProps {
  readonly projectId: string
  /** 搜索关键词原文（服务端承载——list search 参透传） */
  readonly search?: string
  /** 文档行点击（dock 开 tab——装配接线；缺席 = 文档行静态呈现） */
  readonly onOpenDoc?: (docRel: string) => void
  /** 打开新会话通道（装配注入 openSessionWithPreset——缺席 = 行头按钮不呈现，降级安全） */
  readonly onStartSession?: (request: SessionOpenRequest) => void
  /** forgeSpecs 消费切片（缺省 overviewSpecsRpcFactory 真身；注入 = 测试面） */
  readonly makeSpecsClient?: typeof overviewSpecsRpcFactory
  /** 目录列举/根锚定消费切片（forgeFs.listDir + forgeDirs.facts——缺省 ui rpc 真身；注入 = 测试面） */
  readonly makeRpc?: () => Pick<ForgeRpcClient, 'fs' | 'dirs'>
  /** 相对时间基准（缺省 Date.now()——测试注入固定值） */
  readonly now?: number
}

/** spec 目录列举态（单文件区——fail-soft 三支：在途/降级/条目集） */
type SpecDirListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ok'
      readonly entries: readonly {
        readonly name: string
        readonly rel: string
        readonly kind?: 'dir' | 'file'
      }[]
    }

/**
 * spec 子 tab（进入 tab 拉取——本组件仅 spec 子 tab 激活期挂载，子 tab 切换卸载即清态；
 * 搜索/手动刷新 = nonce 重取；详情按行展开按需装载并按 slug 缓存）。
 */
export function SpecTab({
  projectId,
  search,
  onOpenDoc,
  onStartSession,
  makeSpecsClient = overviewSpecsRpcFactory,
  makeRpc = () => createForgeRpcClient(),
  now,
}: SpecTabProps): ReactNode {
  const at = now ?? Date.now()
  const [load, setLoad] = useState<
    | { kind: 'loading' }
    | { kind: 'ready'; cards: readonly SpecCardDto[] }
    | { kind: 'error'; message: string }
  >({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [nonce, setNonce] = useState(0)
  const [activeStatuses, setActiveStatuses] = useState<ReadonlySet<SpecStatus>>(
    new Set(),
  )
  // 已废弃单值互斥筛选（spec-discard-and-delete 24——服务端承载：list 带
  // statusFilter='discarded'；六态 chips 客户端并集过滤与它互斥不叠加）
  const [discardedOnly, setDiscardedOnly] = useState(false)
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set())
  const [details, setDetails] = useState<ReadonlyMap<string, SpecDetailDto>>(
    new Map(),
  )
  const [dirLists, setDirLists] = useState<
    ReadonlyMap<string, SpecDirListState>
  >(new Map())
  // 流转对话框目标行（null = 关闭）
  const [advanceTarget, setAdvanceTarget] = useState<SpecCardDto | null>(null)
  // 删除确认对话框目标行（null = 关闭）
  const [deleteTarget, setDeleteTarget] = useState<SpecCardDto | null>(null)
  const seqRef = useRef(0)

  // 列路：mount / projectId / search / 手动刷新 nonce（序号守卫——快速切换不串台）
  useEffect(() => {
    const seq = ++seqRef.current
    const client = makeSpecsClient()
    setBusy(true)
    void client
      .list({
        projectId,
        // 已废弃视图 = 服务端单值筛选（statusFilter=discarded——与 listSpecs 默认过滤同源）
        ...(discardedOnly ? { statusFilter: 'discarded' as const } : {}),
        ...(searchQueryOf(search ?? '') !== undefined
          ? { search: searchQueryOf(search ?? '') }
          : {}),
      })
      .then((cards) => {
        if (seq !== seqRef.current) return
        setBusy(false)
        if (cards.length === 0) {
          // 静默空态（含 host 半身份未解析 ws null = ok([]) 径——诊断 info 留痕，UI 零错误面）
          forgeDiagEmit(
            `[spec-tab] forgeSpecs/list ok([])——空态呈现（projectId=${projectId}${searchQueryOf(search ?? '') !== undefined ? ` search=${search}` : ''}）`,
          )
        }
        setLoad({ kind: 'ready', cards })
      })
      .catch((cause: unknown) => {
        if (seq !== seqRef.current) return
        setBusy(false)
        // typed 拒绝（spec 插件缺席/通道不可达）→ 错误条 + emitDiag 面 error 留痕
        const message = cause instanceof Error ? cause.message : String(cause)
        forgeDiagEmit(
          `[spec-tab] forgeSpecs/list typed 拒绝——错误条呈现（projectId=${projectId}）：${message}`,
        )
        setLoad({ kind: 'error', message })
      })
  }, [projectId, search, nonce, discardedOnly, makeSpecsClient])

  const handleToggleStatus = useCallback((status: SpecStatus): void => {
    // 已废弃 chip = 单值互斥筛选（不在六态并集内——点按切换 discardedOnly 并清并集）
    if (status === 'discarded') {
      setDiscardedOnly((prev) => !prev)
      setActiveStatuses(new Set())
      return
    }
    // 点六态 chip = 回默认视图（互斥——废弃视图下六态 chips 计数为 0 恒禁用，防御收敛）
    setDiscardedOnly(false)
    setActiveStatuses((prev) => {
      const next = new Set(prev)
      if (next.has(status)) next.delete(status)
      else next.add(status)
      return next
    })
  }, [])
  const handleClearStatuses = useCallback((): void => {
    setActiveStatuses(new Set())
    setDiscardedOnly(false)
  }, [])
  const handleRefresh = useCallback((): void => {
    setNonce((n) => n + 1)
  }, [])
  const handleToggleRow = useCallback((slug: string): void => {
    setOpenRows((prev) => {
      const next = new Set(prev)
      if (next.has(slug)) next.delete(slug)
      else next.add(slug)
      return next
    })
  }, [])

  // 详情按需装载（展开行触发——按 slug 缓存；失败 fail-soft 空 meta + emitDiag 面 warn 留痕）
  useEffect(() => {
    if (load.kind !== 'ready') return
    for (const slug of openRows) {
      if (details.has(slug)) continue
      const client = makeSpecsClient()
      void client
        .detail({ projectId, slug })
        .then((detail) => {
          setDetails((prev) => new Map(prev).set(slug, detail))
        })
        .catch((cause: unknown) => {
          forgeDiagEmit(
            `[spec-tab] forgeSpecs/detail 失败（slug=${slug}）：${cause instanceof Error ? cause.message : String(cause)}`,
          )
        })
    }
  }, [load, openRows, details, projectId, makeSpecsClient])

  // 文档区目录列举（1.2——detail.doc 在场且非悬空触发；forgeDirs.facts workspaceRoot 锚定 +
  // forgeFs.listDir 列 relPath 所在目录；失败 fail-soft 单行降级 + diag 留痕，不阻断元数据区）
  // 读取路径闭环（评审 D 观察②判定留痕）：列举与读取同源——forgeDirs.facts workspaceRoot 是
  // forgeDir（= workspaceRoot/.forge）派生单源（host self-anchors joinDirSegment 链），
  // docs.read 守卫基准 canonical(forge_dir)（可达 realpath / 不可达词法 resolve）与
  // listDir 入参 resolve(workspaceRoot)/… 在 worktree 检出形态（真实目录、零 junction）
  // 下逐点重合：读 = resolve(canonical(forge_dir), docRel)，列 = resolve(workspaceRoot, dirRel)
  // 同一 .forge 子树——读写同源成立。dev junction 形态（realpath ≠ 词法）不在取证范围。
  useEffect(() => {
    if (load.kind !== 'ready') return
    const client = makeRpc()
    for (const slug of openRows) {
      const doc = details.get(slug)?.doc
      if (doc === undefined || doc.dangling || dirLists.has(slug)) continue
      setDirLists((prev) =>
        new Map(prev).set(slug, { kind: 'loading' as const }),
      )
      void loadSpecDirEntries(client, projectId, doc)
        .then((entries) => {
          setDirLists((prev) =>
            new Map(prev).set(slug, { kind: 'ok' as const, entries }),
          )
        })
        .catch((cause: unknown) => {
          const message = cause instanceof Error ? cause.message : String(cause)
          forgeDiagEmit(
            `[spec-tab] spec 目录列举失败（slug=${slug}）——单行降级：${message}`,
          )
          setDirLists((prev) =>
            new Map(prev).set(slug, { kind: 'error' as const, message }),
          )
        })
    }
  }, [load, openRows, details, dirLists, projectId, makeRpc])

  // 打开新会话：点击时现查 detail + 目录（收起行 ≠ 空清单；参考实现 proposalSessionRequest
  // 同径）——任一环节失败 fail-soft 降级（无 doc = 无 @ 锚/文档区；列举失败 = 仅本体行）
  const handleStartSession = useCallback(
    (card: SpecCardDto): void => {
      if (onStartSession === undefined) return
      const cached = details.get(card.slug)
      const client = makeSpecsClient()
      void (async () => {
        let detail = cached
        if (detail === undefined) {
          try {
            detail = await client.detail({ projectId, slug: card.slug })
            setDetails((prev) => new Map(prev).set(card.slug, detail!))
          } catch (cause) {
            forgeDiagEmit(
              `[spec-tab] 打开新会话：detail 拉取失败（slug=${card.slug}）——降级无 @ 锚：${cause instanceof Error ? cause.message : String(cause)}`,
            )
          }
        }
        const doc = detail?.doc
        let names: readonly string[] = []
        if (doc !== undefined && !doc.dangling) {
          try {
            names = (await loadSpecDirEntries(makeRpc(), projectId, doc)).map(
              (entry) => entry.name,
            )
          } catch (cause) {
            forgeDiagEmit(
              `[spec-tab] 打开新会话：目录列举失败（slug=${card.slug}）——降级仅本体行：${cause instanceof Error ? cause.message : String(cause)}`,
            )
          }
        }
        onStartSession(specSessionRequest(card, doc, names))
      })()
    },
    [onStartSession, details, makeSpecsClient, makeRpc, projectId],
  )

  // 行级失效（重展开即重取）+ 清单重拉——流转成功与删除成功共用
  const handleRowInvalidated = useCallback((slug: string): void => {
    setDetails((prev) => {
      const next = new Map(prev)
      next.delete(slug)
      return next
    })
    setDirLists((prev) => {
      const next = new Map(prev)
      next.delete(slug)
      return next
    })
    setNonce((n) => n + 1)
  }, [])

  // 流转成功：关闭对话框 + 行级失效
  const handleAdvanced = useCallback(
    (slug: string): void => {
      setAdvanceTarget(null)
      handleRowInvalidated(slug)
    },
    [handleRowInvalidated],
  )

  // 删除成功：关闭确认框 + 行级失效（同 handleAdvanced 缓存失效 + nonce 重取路径）
  const handleDeleted = useCallback(
    (slug: string): void => {
      setDeleteTarget(null)
      handleRowInvalidated(slug)
    },
    [handleRowInvalidated],
  )

  if (load.kind === 'error') {
    return (
      <div className="dswf-ov-proposalpage" data-dswf-ov-specpage="">
        <ErrorBar
          className="dswf-ov-error"
          message={`spec 列表装载失败：${load.message}`}
          retryClassName="dswf-ov-retry"
          onRetry={handleRefresh}
          anchor="data-dswf-ov-spec-error"
          retryAnchor="data-dswf-ov-spec-retry"
        />
      </div>
    )
  }

  if (load.kind !== 'ready') {
    return (
      <div
        className="dswf-ov-proposalpage"
        data-dswf-ov-specpage=""
        aria-busy="true"
      >
        <div className="dswf-ov-empty">装载中…</div>
      </div>
    )
  }

  const counts = specStatusCounts(load.cards)
  // 已废弃视图 = 服务端已按 statusFilter=discarded 筛过，客户端并集过滤不叠加（单值互斥）
  const visible = discardedOnly
    ? load.cards
    : filterSpecsByStatuses(load.cards, activeStatuses)
  const hasFilter = discardedOnly || activeStatuses.size > 0
  return (
    <div className="dswf-ov-proposalpage" data-dswf-ov-specpage="">
      <SpecStatusChips
        counts={counts}
        active={
          discardedOnly ? new Set<SpecStatus>(['discarded']) : activeStatuses
        }
        onToggle={handleToggleStatus}
        onClear={handleClearStatuses}
        onRefresh={handleRefresh}
        {...(busy ? { busy: true } : {})}
      />
      {visible.length === 0 ? (
        <EmptyState
          className="dswf-ov-empty"
          title={
            discardedOnly
              ? '暂无已废弃的 spec'
              : hasFilter
                ? '无匹配当前状态过滤的 spec'
                : '暂无 spec'
          }
          description={
            discardedOnly
              ? '在默认视图选中 spec 点「流转」→「已废弃」可将其移入此处'
              : hasFilter
                ? '调整或清除过滤后重试'
                : 'spec 由 agent 会话经 spec 管线产生'
          }
        />
      ) : (
        <div className="dswf-ov-list" data-dswf-ov-specs="">
          {visible.map((card) => {
            const open = openRows.has(card.slug)
            const detail = details.get(card.slug)
            return (
              <div className="dswf-ov-item" key={card.slug}>
                <div
                  className={open ? 'dswf-ov-parent is-open' : 'dswf-ov-parent'}
                  data-dswf-ov-spec-parent={card.slug}
                >
                  <Tooltip label={card.title} portal>
                    <button
                      type="button"
                      className="dswf-ov-parent-toggle"
                      aria-expanded={open}
                      data-dswf-ov-spec-toggle={card.slug}
                      onClick={() => {
                        handleToggleRow(card.slug)
                      }}
                    >
                      <span className="dswf-ov-caret" aria-hidden="true">
                        {open ? '▾' : '▸'}
                      </span>
                      <span className="dswf-ov-parent-title">
                        {card.title || card.slug}
                      </span>
                    </button>
                  </Tooltip>
                  <Tag
                    tone={
                      SPEC_STATUS_TAG_TONE[card.specStatus as SpecStatus] ??
                      'neutral'
                    }
                    className="dswf-ov-parent-chip"
                  >
                    {SPEC_STATUS_LABELS[card.specStatus as SpecStatus] ??
                      card.specStatus}
                  </Tag>
                  {onStartSession !== undefined ? (
                    <Tooltip
                      label="打开新会话（spec 现状上下文预填·不发送）"
                      portal
                    >
                      <button
                        type="button"
                        className="dswf-ov-act"
                        data-dswf-ov-spec-open={card.slug}
                        onClick={() => {
                          handleStartSession(card)
                        }}
                      >
                        打开新会话
                      </button>
                    </Tooltip>
                  ) : null}
                  {SPEC_TRANSITION_MATRIX[card.specStatus as SpecStatus]
                    ?.length > 0 ? (
                    <Tooltip
                      label="状态流转（更改 spec 状态·目标态按状态机允许集）"
                      portal
                    >
                      <button
                        type="button"
                        className="dswf-ov-act"
                        data-dswf-ov-spec-advance={card.slug}
                        onClick={() => {
                          setAdvanceTarget(card)
                        }}
                      >
                        {SPEC_ADVANCE_LABEL}
                      </button>
                    </Tooltip>
                  ) : null}
                  {specDeleteAvailable(card.specStatus) ? (
                    <Tooltip label="删除 spec（不可恢复）" portal>
                      <button
                        type="button"
                        className="dswf-ov-act dswf-ov-act-danger"
                        data-dswf-ov-spec-delete={card.slug}
                        onClick={() => {
                          setDeleteTarget(card)
                        }}
                      >
                        {SPEC_DELETE_LABEL}
                      </button>
                    </Tooltip>
                  ) : null}
                </div>
                {open ? (
                  <div
                    className="dswf-ov-meta"
                    data-dswf-ov-spec-meta={card.slug}
                  >
                    {/* 两列网格（行主序：标识|档位 / Roadmap|Milestone / Goal·AC|更新） */}
                    <div className="dswf-ov-fmeta-grid">
                      {specMetaRows(card, at).map((row) => (
                        <div className="dswf-ov-meta-row" key={row.label}>
                          <span className="dswf-ov-meta-k">{row.label}</span>
                          <span className="dswf-ov-meta-v">{row.value}</span>
                        </div>
                      ))}
                    </div>
                    {/* 文档区（最下方——本体行与其余文件合一；detail 在途 = 「…」占位）。
                        行形态对齐 dsh-forge 文档行：📄 名称 [（状态）] … ›——左对齐连排、无类型 chip。
                        本体行 = SpecDetailDto doc（悬空态括注）；其余条目 = 目录列举（文件行整行
                        可点走 onOpenDoc——官方渠道按后缀选渲染器；子目录行静态）。
                        列举失败 = fail-soft 单行降级，本体行照常 */}
                    <div
                      className="dswf-ov-docs"
                      data-dswf-ov-spec-docs={card.slug}
                    >
                      {(() => {
                        const doc = detail?.doc
                        const files =
                          doc === undefined || doc.dangling
                            ? undefined
                            : dirLists.get(card.slug)
                        const extra = files?.kind === 'ok' ? files.entries : []
                        const count = (doc !== undefined ? 1 : 0) + extra.length
                        return (
                          <>
                            <div className="dswf-ov-docs-head">{`文档（${count} 篇）`}</div>
                            {detail === undefined ? (
                              <div className="dswf-ov-doc is-static">…</div>
                            ) : doc === undefined ? (
                              <div className="dswf-ov-doc is-static">—</div>
                            ) : (
                              <button
                                type="button"
                                className="dswf-ov-doc"
                                data-dswf-ov-spec-doc-open={doc.relPath}
                                onClick={() => {
                                  onOpenDoc?.(specForgeDocRelOf(doc.relPath))
                                }}
                              >
                                <span
                                  className="dswf-ov-doc-icon"
                                  aria-hidden="true"
                                >
                                  📄
                                </span>
                                <Tooltip label={doc.relPath} portal>
                                  <span className="dswf-ov-doc-name">
                                    {docBaseNameOf(doc.relPath)}
                                  </span>
                                </Tooltip>
                                {doc.dangling ? (
                                  <span className="dswf-ov-doc-state">
                                    （悬空）
                                  </span>
                                ) : null}
                                <span
                                  className="dswf-ov-doc-arrow"
                                  aria-hidden="true"
                                >
                                  ›
                                </span>
                              </button>
                            )}
                            {files?.kind === 'loading' ? (
                              <div className="dswf-ov-doc is-static">…</div>
                            ) : null}
                            {files?.kind === 'error' ? (
                              <div
                                className="dswf-ov-doc is-static"
                                data-dswf-ov-spec-files-error=""
                              >
                                目录列举失败（降级呈现）
                              </div>
                            ) : null}
                            {extra.map((entry) => (
                              <button
                                type="button"
                                className="dswf-ov-doc"
                                key={entry.rel}
                                data-dswf-ov-spec-file={entry.rel}
                                data-dswf-ov-spec-file-open={entry.rel}
                                onClick={() => {
                                  onOpenDoc?.(specForgeDocRelOf(entry.rel))
                                }}
                              >
                                <span
                                  className="dswf-ov-doc-icon"
                                  aria-hidden="true"
                                >
                                  📄
                                </span>
                                <span className="dswf-ov-doc-name">
                                  {entry.name}
                                </span>
                                <span
                                  className="dswf-ov-doc-arrow"
                                  aria-hidden="true"
                                >
                                  ›
                                </span>
                              </button>
                            ))}
                          </>
                        )
                      })()}
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
      {advanceTarget !== null ? (
        <SpecTransitionDialog
          projectId={projectId}
          slug={advanceTarget.slug}
          title={advanceTarget.title || advanceTarget.slug}
          from={advanceTarget.specStatus as SpecStatus}
          transition={makeSpecsClient().transition}
          onCancel={() => {
            setAdvanceTarget(null)
          }}
          onDone={() => {
            handleAdvanced(advanceTarget.slug)
          }}
          onDiag={forgeDiagEmit}
        />
      ) : null}
      {deleteTarget !== null ? (
        <SpecDeleteDialog
          projectId={projectId}
          slug={deleteTarget.slug}
          title={deleteTarget.title || deleteTarget.slug}
          remove={makeSpecsClient().deleteSpec}
          onCancel={() => {
            setDeleteTarget(null)
          }}
          onDone={() => {
            handleDeleted(deleteTarget.slug)
          }}
          onDiag={forgeDiagEmit}
        />
      ) : null}
    </div>
  )
}

/** relPath 末段文件名（文档行呈现——相对 spec 目录的真实文件名） */
function docBaseNameOf(relPath: string): string {
  return relPath.replaceAll('\\', '/').split('/').pop() ?? relPath
}
