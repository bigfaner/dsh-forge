// pin-official-face-drift-anchors——sidebar-official-workspace-browser 升版漂移面锚定测试。
// 台账正本：docs/conventions/official-face-contract-anchors.md「升版漂移面」节（每行锚 id
// 与本文件 describe 一一对应）。锚策略：pin 实装版本（profile 锚点工程，PIN_VERSION 精确
// pin）+ 上游随包分发面（src / d.ts / bundle）语义文本片段——升版漂移即红，按台账重核销。
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  expectPinnedVersion,
  norm,
  PIN_VERSION,
  readUpstream,
  ROOT,
} from './pins.js'

const UI_WORKSPACE = '@deepseek-ai/dsh-client-ui-workspace'
const CLIENT_LOCALE = '@deepseek-ai/dsh-client-locale'
const WORKSPACE = '@deepseek-ai/dsh-workspace'
const STORAGE_DOMAIN = '@deepseek-ai/dsh-storage-domain'
const SIDEBAR_RIGHT = '@deepseek-ai/dsh-client-ui-sidebar-right'
const CONTEXT_MENU = '@deepseek-ai/dsh-client-ui-context-menu'

describe('① offi-browser-jsx：WorkspaceBrowser 内部 JSX（官方直渲左栏的结构锚）', () => {
  it('根容器/列表区/滚动绑定逐片段 pin + 槽位登记在位', () => {
    expectPinnedVersion('profile', UI_WORKSPACE)
    const browser = readUpstream(
      'profile',
      UI_WORKSPACE,
      'src/client/rows/WorkspaceBrowser.tsx',
    )
    // 宽态/rail 态根容器（e2e 官方结构锚与壳侧 wco.css 补偿保留判据的锚）
    expect(browser).toContain('clsx(css.root, !wide && css.rail)')
    // 列表区容器锚（e2e 长列表滚动锚的 DOM 锚点）
    expect(browser).toContain('data-sidebar-list-area')
    // 官方 sidebar 壳契约：useSectionScroller 绑定仅在宽态生效
    expect(browser).toContain(
      'const { bindScrollerRef } = useSectionScroller()',
    )
    expect(browser).toContain('ref={wide ? bindScrollerRef : undefined}')
    // 官方注册面：WorkspaceBrowser 是 sidebar.workspaces 洞的官方占用者（无 priority = 0 胜出）
    const index = readUpstream('profile', UI_WORKSPACE, 'src/client/index.ts')
    expect(index).toContain("from './rows/WorkspaceBrowser.tsx'")
    expect(index).toContain('WorkspaceBrowser,')
  })
})

describe('② offi-directoryflow-owner：directoryFlow owner props 契约面', () => {
  it('DirectoryFlowOwnerProps 五成员 + 洞声明（single · owner）逐字 pin', () => {
    expectPinnedVersion('profile', UI_WORKSPACE)
    const slots = readUpstream(
      'profile',
      UI_WORKSPACE,
      'src/client/contract/slots.ts',
    )
    for (const member of [
      'open: boolean',
      'busy: boolean',
      'onPicked: (path: string) => void',
      'onCancel: () => void',
      'onError: (message: string) => void',
    ]) {
      expect(slots, `DirectoryFlowOwnerProps 成员漂移：${member}`).toContain(
        member,
      )
    }
    // 产品 headless 缝组件占用的洞位声明（single · scope root · owner 契约）
    expect(slots).toContain(
      "'sidebar.workspaces.directoryFlow': { kind: 'single'; scope: 'root'; owner: DirectoryFlowOwnerProps }",
    )
  })
})

describe('③ offi-locale-chain：locale addLanguage/register/fallback 链', () => {
  it('addLanguage 契约面（d.ts）：fallback 必已注册且链必须到达 English', () => {
    expectPinnedVersion('profile', CLIENT_LOCALE)
    const dts = norm(
      readUpstream('profile', CLIENT_LOCALE, 'lib/types/client/index.d.ts'),
    )
    expect(dts).toContain(
      'addLanguage(input: LanguageRegistration): () => void',
    )
    expect(dts).toContain('private assertFallbackChain')
    // fallback 传递依赖的公开口径：fallback 须已注册、沿链定义必须终止于 English
    expect(dts).toContain('Its fallback must already be registered')
    expect(dts).toContain(
      'following fallback definitions must terminate at English',
    )
  })

  it('链行为面（bundle）：BCP 47 区域码检测 / 重复与依赖抛错 / fallback 归一', () => {
    const js = readUpstream('profile', CLIENT_LOCALE, 'lib/client.js')
    // 区域码检测（产品 zh-CN id 的合法性判据——BCP 47 风格 pattern）
    expect(js).toContain(
      'LOCALE_ID_PATTERN=/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u',
    )
    expect(js).toContain('is not a BCP 47-style tag')
    // addLanguage：id 占用与 fallback 未注册的抛错面
    expect(js).toContain('is already registered')
    expect(js).toContain('is not registered')
    // fallback 传递依赖：链成环/不到 en 的 fail-loud（zh-CN → zh → en 链依赖此判定）
    expect(js).toContain('fallback cycle includes')
    expect(js).toContain('fallback chain does not reach')
    // addLanguage 把 fallback 归一到 catalog 拼写后冻结（fallback:fallback.id）
    expect(js).toContain('fallback:fallback.id')
    // register：(ns, locale) 二元组唯一
    expect(js).toContain('already has locale')
  })

  it('bind 闭包 this.translate 动态派发（wrap 对已绑定 t 生效的承重机械——offi-locale-bind-dispatch）', () => {
    expectPinnedVersion('profile', CLIENT_LOCALE)
    const src = readUpstream('profile', CLIENT_LOCALE, 'src/client/index.ts')
    // bind(ns) 闭包在调用期动态派发 this.translate（face.ts translate 方法 wrap 的生效前提：
    // 先 bind 后 wrap 的已绑定 t 同样命中覆盖值）
    expect(src).toContain(
      't = (key, params) => this.translate(ns, key, params)',
    )
    // translate 为 private 原型方法（实例赋值即遮蔽——wrap 实现的结构前提）
    expect(src).toContain(
      'private translate(ns: string, key: string, params?: Record<string, unknown>): string',
    )
  })

  // offi-renderer-t-cache 随壳退役出表（ui-renderer 已不在任何存活 workspace 工程依赖树内——
  // host-and-packages-retirement 1.7；台账行随升版重核销时迁官方宿主实机取证面）

  it('resolveText(LocalizedText) 绕过 translate 的既有面（左栏不经此通道，仅登记——offi-resolvetext-bypass）', () => {
    expectPinnedVersion('profile', CLIENT_LOCALE)
    const src = readUpstream('profile', CLIENT_LOCALE, 'src/client/index.ts')
    // resolveText 直解 LocalizedText（plain string 原样、map 不查注册字典）——wrap 覆盖面之外
    expect(src).toContain('resolveText(text: LocalizedText): string {')
    expect(src).toContain(
      'Plain strings stay verbatim; maps do not consult registered dictionaries.',
    )
    expect(src).toContain('this.fallbackChain(this.snapshot.active)')
  })
})

describe('④ offi-domain-changed-payload：domain/changed 载荷形状', () => {
  it("DomainChanged 成员集 + 全局单例 table='' 口径 pin（行为面见 pin-domain-changed-payload.test.ts）", () => {
    expectPinnedVersion('profile', STORAGE_DOMAIN)
    const raw = readUpstream(
      'profile',
      STORAGE_DOMAIN,
      'lib/types/events.d.ts',
    ).replaceAll('\r\n', '\n')
    // 判别族成员集（domain/table/key 基座 + operation 判别 + put value）
    const base = raw.match(
      /export interface DomainChangedBase \{\n([\s\S]*?)\n\}/,
    )?.[1]
    expect(base, 'events.d.ts 未找到 DomainChangedBase').toBeTypeOf('string')
    const members = [
      ...new Set(
        (base as string)
          .split('\n')
          .flatMap((l) =>
            [...l.matchAll(/(?:readonly )?([A-Za-z_$][\w$]*)\??:/g)].map(
              (m) => m[1] as string,
            ),
          ),
      ),
    ].sort()
    expect(members).toEqual(['domain', 'key', 'table'])
    // 事件名与全局单例写口径（workspace-follow 过滤谓词的官方事实源）
    expect(raw).toContain("'domain/changed'(change: DomainChanged): void")
    expect(raw).toContain("Table name; `''` for a global-singleton write")
  })
})

describe('⑤ offi-create-canonical：createWorkspace canonical 幂等', () => {
  it('create() 公开契约（d.ts JSDoc）：realpath canonical 化 + 同 canonical 重复调用复用既有实体', () => {
    expectPinnedVersion('profile', WORKSPACE)
    const dts = norm(readUpstream('profile', WORKSPACE, 'lib/types/index.d.ts'))
    // canonical 化口径（projects 注册链落地确认按 canonical path 判据的承重假设）
    expect(dts).toContain('canonicalized through')
    // 幂等口径：同 canonical 重复创建返回既有实体且不改标题（重复注册行风险的防线）
    expect(dts).toContain(
      'Repeated calls for the same canonical path return the existing entity without changing its title',
    )
  })
})

describe('⑥ offi-delete-order-first：deleteKnown order-before-table 写序', () => {
  it('delete() 公开契约（d.ts JSDoc）：durable order 先于 table 删除写 + 失败回滚保发布 + 未知 id 幂等', () => {
    expectPinnedVersion('profile', WORKSPACE)
    const dts = norm(readUpstream('profile', WORKSPACE, 'lib/types/index.d.ts'))
    expect(dts).toContain(
      'The durable order is updated before the table deletion',
    )
    // table 写失败：恢复既有 order 且实体保持发布（删除级联「删除被尊重」的官方保证）
    expect(dts).toContain(
      'a failed table write restores the prior order and keeps the entity',
    )
    // 未知 id 幂等 no-op（级联重放/对账重入的官方保证）
    expect(dts).toContain('Unknown ids are an idempotent no-op')
  })
})

describe('⑦ offi-createcanonical-three-phase：createCanonical 三段写回滚', () => {
  it('pendingMutation 判别联合 + createCanonical/recoverPendingMutation 声明面 pin', () => {
    expectPinnedVersion('profile', WORKSPACE)
    // 三段写的中段标记：pending 标记（create/delete 判别联合）先行入全局态——
    // table put / 终态 order 写任一失败即凭标记启动恢复（recoverPendingMutation）
    const spec = readUpstream('profile', WORKSPACE, 'lib/types/spec.d.ts')
    expect(spec).toContain(
      'pendingMutation: z.ZodOptional<z.ZodDiscriminatedUnion',
    )
    expect(spec).toContain('z.ZodLiteral<"create">')
    expect(spec).toContain('z.ZodLiteral<"delete">')
    expect(spec).toContain('"operation">')
    // 三段写的执行体与恢复体在公开 d.ts 的声明面（私有成员签名漂移即红）
    const dts = readUpstream('profile', WORKSPACE, 'lib/types/index.d.ts')
    expect(dts).toContain('private createCanonical;')
    expect(dts).toContain('private recoverPendingMutation;')
  })
})

describe('⑧ offi-picker-snapback-retry：WorkspacePicker snap-back 与错误 Modal 重触发语义', () => {
  it('occupant 卸载 snap-back effect + 错误 Modal 上重触发（openDirectoryFlow 清错误态再抬 flow）', () => {
    expectPinnedVersion('profile', UI_WORKSPACE)
    const picker = readUpstream(
      'profile',
      UI_WORKSPACE,
      'src/client/WorkspacePicker.tsx',
    )
    // snap-back：占用者卸载后空洞上的 open flow 收回（含「错误 Modal 挂起时占用者卸载再 Choose again」路径）
    expect(picker).toContain(
      'Choose again after the occupant unloaded with the error',
    )
    expect(picker).toContain(
      'if (flowOpen && !flowAvailable) setFlowOpen(false)',
    )
    expect(picker).toContain('}, [flowOpen, flowAvailable])')
    // 错误 Modal 上的重触发：openDirectoryFlow 先清错误态再抬 flow（重试钮语义）
    expect(picker).toMatch(
      /const openDirectoryFlow = useCallback\(\(\): void => \{[\s\S]*?onClose\(\)[\s\S]*?setErrorOpen\(false\)[\s\S]*?setModalError\(null\)[\s\S]*?setFlowOpen\(true\)/,
    )
    // 重试钮仅在洞有占用者时可用（无占用者不可开无人应答的 flow）
    expect(picker).toContain('disabled={!flowAvailable}')
    expect(picker).toContain("t('folderError.retry')")
  })
})

describe('⑨ offi-workspace-menu-action + offi-sidebar-right-nav：官方项目行菜单与右栏导航消费面', () => {
  it('ISidebarRight 导航面（d.ts）：openTab 二参 params 形态 + isExpanded/toggleExpanded + mounted on-screen Session 快照', () => {
    expectPinnedVersion('profile', SIDEBAR_RIGHT)
    const service = readUpstream(
      'profile',
      SIDEBAR_RIGHT,
      'lib/types/client/service.d.ts',
    )
    // openTab 二参形态（菜单点击开概览 tab：openTab(kind, { params })）
    expect(service).toContain(
      'openTab<K extends string>(kind: K, options?: SidebarRightOpenTabOptions<K>): void;',
    )
    // 展开补判面（休眠 → toggleExpanded；无在场面抛错——调用面 fail-soft 依据）
    expect(service).toContain('isExpanded(): boolean;')
    expect(service).toContain('toggleExpanded(): void;')
    // 锚定交还订阅源（on-screen Session 快照——会话切换即变更的官方语义）
    expect(service).toContain(
      'readonly mounted: ObservableSnapshot<SessionId | undefined>;',
    )
    expect(service).toContain('Moves only when the on-screen Session changes')
  })

  it('MenuContribution 契约面（project 插件直依赖——经插件锚 resolve）：resolve 二参 + Promise 允许 + register 返回撤销器', () => {
    const requireFromPlugin = createRequire(
      join(ROOT, 'plugins/project/package.json'),
    )
    const pkgRoot = dirname(
      requireFromPlugin.resolve(`${CONTEXT_MENU}/package.json`),
    )
    const pkg = JSON.parse(
      readFileSync(join(pkgRoot, 'package.json'), 'utf8'),
    ) as { version?: string }
    expect(
      pkg.version,
      'dsh-client-ui-context-menu 实装版本漂移（project 插件锚）',
    ).toBe(PIN_VERSION)
    const types = readFileSync(join(pkgRoot, 'src/client/types.ts'), 'utf8')
    // resolve 缝（2.1 注册面消费）：target + signal 双参、同步数组或 Promise 均可
    expect(types).toContain(
      'resolve(target: ContextMenuTargetMap[K], signal: AbortSignal): readonly MenuAction[] | Promise<readonly MenuAction[]>',
    )
    // 注册缝：register 返回撤销器（effect 级联拆卸依据）
    const registry = readFileSync(join(pkgRoot, 'src/client/types.ts'), 'utf8')
    expect(registry).toContain(
      'register<K extends keyof ContextMenuTargetMap>(contribution: MenuContribution<K>): () => void',
    )
  })
})
