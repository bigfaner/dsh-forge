// G1 pin ⑤（S2 清单处置）：官方 ui-* props——逐项入池或显式记残留（任务 2.13 AC3；
// 残留清单已于任务 3.9 收口，见下方「3.9 收口」台账）。
// 权威：tech-design Appendix 契约面清单第 5 项 + S2 清点（spikes/s2-web-shell-inventory.md §2/§3）。
//
// host-and-packages-retirement 1.7 改锚注记：ui-chat / ui-trajectory / ui-theme / ui-dockkit
// 已不在任何存活 workspace 工程依赖树内（apps/ 退役后不可达）——其断言面随壳退役出表；
// ui-conversation 经 quote-reference/super-composer 插件锚可达，保留。
//
// ── 已入池 ──────────────────────────────────────────────────────────────────
// ② ui-conversation：dsh.client 声明（inject 9 包）；槽面已文档化子集（含 conversation.view
//    = list/session——产品视图注册目标位）；ConversationStoreState = {draft, view, viewRequest}
//    （视图偏好/聚焦请求语义）
//
// ── 3.9 收口（Open Question ① 全量处置记录：入池 / 显式豁免及理由）───────────────
// R2 → 入池（⑤-8）：uiConversation 快照通道类型面——assembly.d.ts（ConversationBinding
//      4 成员 + UiConversation extends Service + binding 签名）+ index.d.ts（Context 双属性行
//      conversation + uiConversation——S2 §2.2「ctx.uiConversation」单属性表述修正）。
// R3 → 显式豁免：ui-theme 8 张样式表清单枚举 = 插件内部配置（e2e 已断言
//      style[data-plugin] 激活面，S2 §1）；逐张枚举 pin 属内部实现细节（Hard Rule 防脆断）。
// R4 → 显式豁免：ConversationTimelineSnapshot / ConversationTurnDataMap 深层 wire 形状——
//      2.11 终裁形态 (a)（自有 views/session 三 tab 组装，数据源 = forge:knowledge/* RPC），
//      P1 无逐行轨迹渲染消费方；轨迹级契约原由 ⑤-4 入池（随壳退役出表）。
// R5 → 显式豁免：HMR 全图 sync = client-hmr 置停（profile cordis.patch.yml disabled——产品
//      组合静态，P1 无热替换面，重启/刷新即重掌舵）；locale 面细节（LocaleNamespaceMap 扩展
//      等）2.x 视图任务未消费，随需入池（S2 §4#3/#4 处置维持）。
import { describe, expect, it } from 'vitest'
import {
  dshClientDecl,
  expectPinnedVersion,
  interfaceMembers,
  norm,
  readUpstream,
  slotMapKeys,
} from './pins.js'

describe('pin ⑤-1 版本锚（存活插件锚逐包可达——1.7 改锚）', () => {
  it('@deepseek-ai/dsh-client-ui-conversation = 精确 pin 版本', () => {
    expectPinnedVersion('profile', '@deepseek-ai/dsh-client-ui-conversation')
  })
})

describe('pin ⑤-3 ui-conversation（S2 §2.2：槽面全集 + 视图偏好语义）', () => {
  const raw = readUpstream(
    'profile',
    '@deepseek-ai/dsh-client-ui-conversation',
    'lib/types/client/contract/slots.d.ts',
  )
  const viewTypes = readUpstream(
    'profile',
    '@deepseek-ai/dsh-client-ui-conversation',
    'lib/types/client/contract/views.d.ts',
  )

  it('dsh.client：platform=web + inject 9 包（0.2.2-rc.5 实装清单，按上游声明序）', () => {
    const decl = dshClientDecl(
      'profile',
      '@deepseek-ai/dsh-client-ui-conversation',
    )
    expect(decl['platform']).toBe('web')
    expect(decl['inject']).toEqual([
      '@deepseek-ai/dsh-api-session-controller',
      '@deepseek-ai/dsh-client-file-upload',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-renderer',
      '@deepseek-ai/dsh-client-ui-session',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-ui-workspace',
      '@deepseek-ai/dsh-client-ui-context-menu',
    ])
  })

  it('槽面已文档化子集在场（S2 表 18 行——壳全会话面，非穷举）', () => {
    const declared = new Set(slotMapKeys(raw))
    for (const hole of [
      'main.conversation',
      'conversation.session',
      'conversation.view',
      'conversation.header',
      'conversation.header.leading',
      'conversation.session.header',
      'conversation.session.header.lineage',
      'conversation.session.header.actions',
      'conversation.session.header.utilities',
      'conversation.session.header.corner',
      'conversation.composer',
      'conversation.hero.workspace',
      'conversation.hero.brand.mark',
      'conversation.hero.agentPreset',
      'conversation.input.dock',
      'conversation.input.overlay',
      'conversation.composer.dock',
    ]) {
      expect(declared.has(hole), `ui-conversation 槽 ${hole} 缺席`).toBe(true)
    }
  })

  it('conversation.view = list/session（注册目标视图逐个渲染——产品 2.11/官方 chat+trajectory 的挂载位）', () => {
    const types = norm(raw)
    expect(types).toContain(
      "'conversation.view': { kind: 'list'; scope: 'session';",
    )
  })

  it('ConversationStoreState = {draft, view, viewRequest}（draft 跨会话持久 + view=null 解析 chat + 一次性聚焦请求）', () => {
    expect(interfaceMembers(viewTypes, 'ConversationStoreState')).toEqual([
      'draft',
      'view',
      'viewRequest',
    ])
    const types = norm(viewTypes)
    expect(types).toContain('survives session switches and reloads')
    expect(types).toContain('null resolves to Chat when registered')
  })
})

// ── 3.9 M1 批：R1/R2 收口（处置台账见文件头；R1 文本锚已按池规则删除）──────────

/** 提取 interface 成员名集合（属性 + 方法 + 泛型方法行——interfaceMembers 的方法面本地扩展） */
function faceMembers(rawTypes: string, interfaceName: string): string[] {
  const block = rawTypes.match(
    new RegExp(`export interface ${interfaceName} \\{\\n([\\s\\S]*?)\\n\\}`),
  )?.[1]
  expect(block, `d.ts 未找到 export interface ${interfaceName}`).toBeTypeOf(
    'string',
  )
  const members = new Set<string>()
  for (const line of (block ?? '').split('\n')) {
    const m = line.match(/^ {4}(?:readonly )?([A-Za-z_$][\w$]*)\??\s*[(:<]/)
    if (m) members.add(m[1] as string)
  }
  return [...members].sort()
}

describe('pin ⑤-8 R2 收口：uiConversation 快照通道类型面（binding().target() 数据源契约）', () => {
  const assembly = readUpstream(
    'profile',
    '@deepseek-ai/dsh-client-ui-conversation',
    'lib/types/client/conversation/assembly.d.ts',
  )
  const clientIndex = readUpstream(
    'profile',
    '@deepseek-ai/dsh-client-ui-conversation',
    'lib/types/client/index.d.ts',
  )

  it('ConversationBinding 成员集 = {snapshot, openTurn, activate, target}（会话绑定快照通道）', () => {
    expect(faceMembers(assembly, 'ConversationBinding')).toEqual([
      'activate',
      'openTurn',
      'snapshot',
      'target',
    ])
  })

  it('UiConversation extends Service + binding(source) 签名（root 服务官方注册径）', () => {
    const types = norm(assembly)
    expect(types).toContain('UiConversation extends Service')
    expect(types).toContain(
      'binding(source: SessionBinding | SessionId): ConversationBinding',
    )
  })

  it('Context 双属性行：conversation（动作面）+ uiConversation（装配面）——S2 单属性表述修正', () => {
    const types = norm(clientIndex)
    expect(types).toContain(
      "conversation: import('./service.ts').IConversation;",
    )
    expect(types).toContain(
      "uiConversation: import('./conversation/assembly.ts').UiConversation;",
    )
  })
})
