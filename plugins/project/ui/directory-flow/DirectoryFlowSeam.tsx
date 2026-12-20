// directoryFlow 缝组件（定位：装配——spec -browser  /
// architect §2.1/）：官方 `sidebar.workspaces.directoryFlow` single 槽 headless 占缝——
// owner 契约 {open, busy, onPicked, onCancel, onError}（官方 DirectoryFlowOwnerProps
// 结构同型镜像，见 attach.ts 头注）+ 本面 inject face {t, deps: AttachDeps}。
// 形态契约：
//   · headless——`open` 上升沿触发一次（armed ref、下降沿复位，官方 NativeDirectoryFlow
//     flow.ts 同形）；关闭态 `return null`。
//   · Modal 承载 AddProjectFlowView（官方 @deepseek-ai/dsh-client-ui-primitives 非 headless
//     Modal——默认 header/关闭钮 chrome；title = t('workspace.add')，closeLabel = t('close')
//     ——common NS 键随 workspace 绑定 seat 的官方 common 回落链解析，locale 客户端
//     translate 回落语义源码核销）。portal = Modal 自带 document.body——向导 UI 不侵
//     入官方 sidebar 布局树（B4）。
//   · busy 透传（B7）：owner busy=true（官方 pickingFolder——createWorkspace 在途）期间
//     表单保持挂载（不卸载不重排，DESIGN.md「状态切换稳定性」），提交钮 disabled
//     （RegisterForm commitDisabled 面）+ 等待指示 t('workspace.adding') + Esc/遮罩/✕
//     ignore（官方 DirectoryBrowser busy pin 同语义——in-flight adoption pins the flow）。
//   · 注册时点后移（architect §2.3 五字段表单零改动语义）：表单校验通过 → onPicked 回呼
//     （官方 createWorkspace 收尾）→ attachAfterOfficialLand 等官方落地 → projects.register
//     归并挂接。注册成功 → 成功反馈 + 自动关闭；注册失败 → 失败反馈面板（产品注册链
//     自身失败——官方采纳失败 B6b 由官方 owner 自弹，本缝零另弹提示）。
//   · 选取失败走 onError（B6c——design/ui-usage.md 状态表）：原生选取被拒 / canonical 列举
//     被拒 → 向 owner 调用 onError(message) 恰一次 + Modal 自关（官方以同一错误 Modal
//     呈现，本缝不另弹错误面）；经 forgeDiagEmit 诊断面留痕（§7 失败路径不静默）。
//   · 直达编排（spec 同形）：open 上升沿先做
//     owner 门控 + 通道现查——remoteAccess.whenAccess('directoryPicker/pick') 授权且原生
//     通道在场时走 `flowActions.open()` 直达（复用 冷启直达编排：pick 在途 Modal
//     不挂载，选中落 form 相位 reveal 开 Modal，取消 ≡ onCancel() 零写入干净退出）；通道
//     优先级 = preload 桥 __DSH_DIRECTORY_PICKER__（dir-picker.ts 既有探测）→
//     ctx.uiWorkspace.pickDirectory()（官方 native picker 同径，结构同型镜像）→ 均不可用
//     回 Modal 浏览径。remoteAccess/uiWorkspace 为可选服务消费（AGENTS 1.6：调用期现查 +
//     形状守卫，经 face 递达的现查器闭包，不进主插件 inject 硬边），缺席/未授权 =
//     browse 回退（Modal 浏览径，native pick 面不出场）。
//   · 关闭 ≡ 取消（B6a）：非 busy 关闭（取消/Esc/遮罩/✕/失败 dismiss）= 放弃等待 +
//     onCancel()，零 register 零第二次 onPicked。
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from '@deepseek-ai/dsh-client-locale/client'
import type { RegisterProjectInput } from '@dsh-forge/lib-api/dto/project'
import {
  AddProjectFlowView,
  loadRegisteredPaths,
  rpcRegisteredPathsSource,
  type RegisteredPathsSource,
} from '../add-project/AddProjectFlow.js'
import {
  EMPTY_REGISTERED,
  resolveNativePickSource,
  type NativePickSource,
} from '../add-project/dir-picker.js'
import { rpcDirSource, type DirSource } from '../add-project/dir-source.js'
import { flowActions } from '../add-project/flow-actions.js'
import type { StartSessionSource } from '../add-project/flow-actions.js'
import {
  beginExecute,
  failExecute,
  finishExecute,
  initialFlowState,
  modalClassName,
  toFlowFailure,
  type FlowState,
} from '../add-project/flow-model.js'
import { forgeDiagEmit } from '../rpc.js'
import { attachAfterOfficialLand, type AttachDeps } from './attach.js'

/**
 * 官方 directoryFlow 槽 owner 契约消费切片（@deepseek-ai/dsh-client-ui-workspace
 * DirectoryFlowOwnerProps 结构同型镜像——升版漂移面登记 official-face-contract-anchors）。
 */
export interface DirectoryFlowOwnerProps {
  /** True while a picking interaction is requested; flipping back to false withdraws the request. */
  readonly open: boolean
  /** True while the owner adopts a picked path (`createWorkspace` in flight). */
  readonly busy: boolean
  /** The operator picked a directory (absolute host path); the owner adopts it. */
  readonly onPicked: (path: string) => void
  /** The operator dismissed the interaction; the owner just closes the flow. */
  readonly onCancel: () => void
  /** The interaction itself failed (chooser missing, listing denied); the owner shows its error surface. */
  readonly onError: (message: string) => void
}

/** 缝组件 props = owner 对话 + inject face（槽 runtime 并合透传）。 */
export interface DirectoryFlowSeamProps extends DirectoryFlowOwnerProps {
  /** locale seat（workspace NS 绑定——Modal title/closeLabel/等待指示取词）。 */
  readonly t: Translate
  /** 注册时序依赖（快照源 + RPC 工厂 + canonicalize host 通道——inject face 闭包绑定，测试注入内存桩）。 */
  readonly deps: AttachDeps
  /** 向导数据源透传（测试桩缝——缺省 RPC 真身）。 */
  readonly dirSource?: DirSource
  readonly registeredPathsSource?: RegisteredPathsSource
  /** 原生选取源（缺省 = 桥探测；null = 强制回退内嵌浏览器——回退面测试口径）。 */
  readonly nativePicker?: NativePickSource | null
  /**
   * remoteAccess/uiWorkspace 通道现查器（可选服务消费缝——face 注入递达，测试注桩；
   * 缺省 undefined = 服务缺席 → browse 回退，桥亦不出场——owner 门控覆盖原生通道全量）。
   */
  readonly channels?: NativeChannelsSource
  /** 初始流程态（缺省 initialFlowState；测试缝——busy 禁用面直接落 form 相位断言）。 */
  readonly initialFlow?: FlowState
  readonly startSessionSource?: StartSessionSource
}

/** 成功反馈自动关闭时序缺省（AddProjectFlow 同值——反馈呈现窗口）。 */
const SUCCESS_AUTOCLOSE_MS = 1600

/**
 * remoteAccess/uiWorkspace 可选服务消费切片（结构同型镜像——运行期边界禁 import 官方/host
 * 源码）：authorized = remoteAccess.whenAccess('directoryPicker/pick') 判定（fail-closed：
 * 非 boolean true 一律未授权）；workspacePicker = ctx.uiWorkspace.pickDirectory 包装
 * （官方 native picker 同径——ui-directory-picker-native 桥→uiWorkspace 同语义）。
 */
export interface NativeChannels {
  readonly authorized: boolean
  readonly workspacePicker?: NativePickSource
}

/**
 * 通道现查器（AGENTS 1.6 检测永不缓存——face 递达 ctx 闭包，每次调用重新现查；缺席/劣形
 * 返回 undefined = browse 回退）。
 */
export type NativeChannelsSource = () => NativeChannels | undefined

// 流程态镜像单源钩子（ref 先行 + setState 渲染投影——Promise 续体可先于 commit 到达，纯渲染态 ref 恒读旧相位）
function useTrackedFlow(initialFlow?: FlowState): {
  readonly flow: FlowState
  readonly flowRef: { current: FlowState }
  readonly setFlowTracked: (
    update: FlowState | ((prev: FlowState) => FlowState),
  ) => void
} {
  const flowRef = useRef<FlowState>(initialFlow ?? initialFlowState())
  const [flow, setFlow] = useState<FlowState>(flowRef.current)
  // 镜像推进写（ref 即时 + setState 投影——flowActions 与缝组件全部流程态写走此唯一入口）
  const setFlowTracked = useCallback(
    (update: FlowState | ((prev: FlowState) => FlowState)): void => {
      const next =
        typeof update === 'function' ? update(flowRef.current) : update
      flowRef.current = next
      setFlow(next)
    },
    [],
  )
  return { flow, flowRef, setFlowTracked }
}

// 等待期放弃守卫钩子（B6a 零半注册；abandonCb = attach 下降沿退订回调）
function useAbandonGuard(): {
  readonly abandonedRef: { current: boolean }
  readonly abandonCbRef: { current: (() => void) | null }
  readonly abandonWait: () => void
} {
  const abandonedRef = useRef(false)
  const abandonCbRef = useRef<(() => void) | null>(null)
  const abandonWait = useCallback((): void => {
    abandonedRef.current = true
    abandonCbRef.current?.()
    abandonCbRef.current = null
  }, [])
  return { abandonedRef, abandonCbRef, abandonWait }
}

/** 已注册路径集合钩子（段一/重选行级标记判据 + ref 桥——原生选取 resolve 期读最新集） */
function useRegisteredPaths(): {
  readonly registeredPaths: ReadonlySet<string>
  readonly setRegisteredPaths: (paths: ReadonlySet<string>) => void
  readonly registeredPathsRef: { current: ReadonlySet<string> }
} {
  const [registeredPaths, setRegisteredPaths] =
    useState<ReadonlySet<string>>(EMPTY_REGISTERED)
  const registeredPathsRef = useRef(registeredPaths)
  registeredPathsRef.current = registeredPaths
  return { registeredPaths, setRegisteredPaths, registeredPathsRef }
}

// 原生通道组合钩子（owner 门控 + 调用期现查；优先级 桥 → uiWorkspace.pickDirectory → browse 回退）
function usePickChannel(
  effectiveNativePick: NativePickSource | null,
  channels?: NativeChannelsSource,
): {
  readonly pickSourceOf: () => NativePickSource | null
  readonly pickRef: { current: () => NativePickSource | null }
  readonly pickSource: NativePickSource | null
} {
  const channelsLatest = useRef(channels)
  channelsLatest.current = channels
  const pickSourceOf = useCallback((): NativePickSource | null => {
    let channel: NativeChannels | undefined
    try {
      channel = channelsLatest.current?.()
    } catch {
      channel = undefined // 现查异常 = 缺席（browse 回退，不炸流程壳）
    }
    if (channel === undefined || channel.authorized !== true) return null
    if (effectiveNativePick !== null) return effectiveNativePick // ① preload 桥
    const workspacePicker = channel.workspacePicker // ② uiWorkspace.pickDirectory
    return typeof workspacePicker === 'function' ? workspacePicker : null // ③ browse 回退
  }, [effectiveNativePick])
  const pickRef = useRef(pickSourceOf)
  pickRef.current = pickSourceOf
  // 渲染投影（nativePickEnabled 判据——view 面 native pick 按钮随通道实况出场）
  const pickSource = pickSourceOf()
  return { pickSourceOf, pickRef, pickSource }
}

/** 缝组件动作面钩子（flowActions 相位转移——结构拆分抽出；注册源不可达：执行链由缝组件替换） */
function useSeamActions({
  flowRef,
  setFlowTracked,
  effectiveDirSource,
  registeredPathsRef,
  pickRef,
  setSession,
}: {
  readonly flowRef: { current: FlowState }
  readonly setFlowTracked: (
    update: FlowState | ((prev: FlowState) => FlowState),
  ) => void
  readonly effectiveDirSource: DirSource
  readonly registeredPathsRef: { current: ReadonlySet<string> }
  readonly pickRef: { current: () => NativePickSource | null }
  readonly setSession: (session: boolean) => void
}): ReturnType<typeof flowActions> {
  return useMemo(
    () =>
      flowActions({
        register: async () => {
          throw new Error(
            'unreachable: directoryFlow seam executes registration via attachAfterOfficialLand',
          )
        },
        setState: (updater) => setFlowTracked(updater),
        getState: () => flowRef.current,
        finish: () => {
          setSession(false)
        },
        // 直达收场通知：选中/失败收场开 Modal（取消不开——干净退出零模态残留，取消
        // 面由直达取消收场 effect 转译 onCancel）。幂等 no-op 语义保留。
        reveal: () => {
          setSession(true)
        },
        // 原生选取转发缝（调用期现查——每次 pick 重读通道组合；null = 不可达，防御性拒绝）。
        nativePick: ((startDir?: string): Promise<string | null> => {
          const current = pickRef.current()
          if (current === null)
            return Promise.reject(
              new Error('native directory picker unavailable'),
            )
          return current(startDir)
        }) as NativePickSource,
        dirSource: effectiveDirSource,
        getRegisteredPaths: () => registeredPathsRef.current,
      }),
    [effectiveDirSource, setFlowTracked],
  )
}

// 上升沿/下降沿守卫钩子（官方 NativeDirectoryFlow effect 同形——armed ref；上升沿直达路由、下降沿放弃等待 + 残态复位）
function useSeamOpenEdge({
  open,
  armed,
  directPickRef,
  abandonedRef,
  pickFailureReportedRef,
  abandonWait,
  setSession,
  setFlowTracked,
  initialFlow,
  effectiveRegisteredSource,
  setRegisteredPaths,
  pickSourceOf,
  actions,
}: {
  readonly open: boolean
  readonly armed: { current: boolean }
  readonly directPickRef: { current: boolean }
  readonly abandonedRef: { current: boolean }
  readonly pickFailureReportedRef: { current: boolean }
  readonly abandonWait: () => void
  readonly setSession: (session: boolean) => void
  readonly setFlowTracked: (
    update: FlowState | ((prev: FlowState) => FlowState),
  ) => void
  readonly initialFlow: FlowState | undefined
  readonly effectiveRegisteredSource: RegisteredPathsSource
  readonly setRegisteredPaths: (paths: ReadonlySet<string>) => void
  readonly pickSourceOf: () => NativePickSource | null
  readonly actions: ReturnType<typeof flowActions>
}): void {
  useEffect(() => {
    if (!open) {
      armed.current = false
      directPickRef.current = false
      abandonWait()
      setSession(false)
      setFlowTracked(initialFlow ?? initialFlowState())
      return
    }
    if (armed.current) return
    armed.current = true
    abandonedRef.current = false
    pickFailureReportedRef.current = false
    void loadRegisteredPaths(effectiveRegisteredSource).then(setRegisteredPaths) // fail-soft
    if (pickSourceOf() !== null) {
      directPickRef.current = true
      setSession(false) // pick 在途 Modal 不挂载（直达编排）
      actions.open()
      return
    }
    setSession(true) // browse 回退：Modal 浏览径起步
  }, [
    open,
    effectiveRegisteredSource,
    initialFlow,
    setFlowTracked,
    abandonWait,
    actions,
    pickSourceOf,
  ])
}

// 直达取消收场钩子（在途取消且 Modal 未出场 → ≡ onCancel——spec 「取消 ≡ onCancel」）
function useDirectPickCancel({
  directPickRef,
  flow,
  session,
  onCancel,
}: {
  readonly directPickRef: { current: boolean }
  readonly flow: FlowState
  readonly session: boolean
  readonly onCancel: () => void
}): void {
  useEffect(() => {
    if (!directPickRef.current) return
    if (flow.phase === 'native-pick') return // 在途
    if (session) {
      directPickRef.current = false // 选中/失败收场：Modal 已开，交既有相位面
      return
    }
    if (flow.phase === 'browser' && flow.nativePickError === null) {
      directPickRef.current = false
      onCancel()
    }
  }, [flow, session])
}

// 选取失败上报钩子（B6c 恰一次 + Modal 自关——native-pick 相位复位守卫，repick 再失败各报一次）
function usePickFailureReport({
  flow,
  pickFailureReportedRef,
  setSession,
  onError,
}: {
  readonly flow: FlowState
  readonly pickFailureReportedRef: { current: boolean }
  readonly setSession: (session: boolean) => void
  readonly onError: (message: string) => void
}): void {
  useEffect(() => {
    if (flow.phase === 'native-pick') {
      pickFailureReportedRef.current = false
      return
    }
    if (flow.nativePickError === null || pickFailureReportedRef.current) return
    pickFailureReportedRef.current = true
    forgeDiagEmit(
      `[directory-flow] 选取失败——onError 转交 owner 并自关 Modal：${flow.nativePickError}`,
    )
    setSession(false)
    onError(flow.nativePickError)
  }, [flow])
}

// 注册成功自动关闭钩子（AddProjectFlow  同径；开户面在场 = 不自动关闭）
function useSuccessAutoclose(
  flow: FlowState,
  setSession: (s: boolean) => void,
  startSessionSource?: StartSessionSource,
): void {
  useEffect(() => {
    if (flow.phase !== 'success') return
    try {
      if (startSessionSource?.() !== undefined) return
    } catch (cause) {
      forgeDiagEmit(
        `[directory-flow] 开户面现查失败——按缺席收场（不阻断自动关闭）：${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      )
    }
    const timer = setTimeout(() => setSession(false), SUCCESS_AUTOCLOSE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [flow, startSessionSource])
}

// 提交执行链（① onPicked 回呼官方 createWorkspace；② attach 等官方落地后 register 归并；放弃 → 零注册）
function runSeamRegister(
  input: RegisterProjectInput,
  ctx: {
    readonly latest: { current: SeamLatest }
    readonly abandonedRef: { current: boolean }
    readonly abandonCbRef: { current: (() => void) | null }
    readonly flowRef: { current: FlowState }
    readonly setFlowTracked: (
      update: FlowState | ((prev: FlowState) => FlowState),
    ) => void
  },
): void {
  if (ctx.latest.current.busy || ctx.flowRef.current.phase !== 'form') return
  ctx.abandonedRef.current = false
  ctx.abandonCbRef.current = null
  ctx.latest.current.onPicked(input.workspaceDir)
  void (async () => {
    try {
      const result = await attachAfterOfficialLand(
        ctx.latest.current.deps,
        input,
        {
          abandoned: () => ctx.abandonedRef.current,
          onAbandon: (abandon) => {
            ctx.abandonCbRef.current = abandon
          },
        },
      )
      if (ctx.abandonedRef.current || result === null) return
      const next = beginExecute(ctx.flowRef.current, input)
      if (next === null) return // 一次性守卫（会话已被取消/复位）
      ctx.setFlowTracked(finishExecute(next, result))
    } catch (error) {
      const next = beginExecute(ctx.flowRef.current, input)
      if (next === null || ctx.abandonedRef.current) return
      ctx.setFlowTracked(
        failExecute(
          next,
          toFlowFailure(error instanceof Error ? error : String(error)),
        ),
      )
    }
  })()
}

/** 缝组件最新 props ref 形状（runSeamRegister 上下文——官方 flow outcome ref 同形） */
interface SeamLatest {
  readonly onPicked: (path: string) => void
  readonly onCancel: () => void
  readonly onError: (message: string) => void
  readonly busy: boolean
  readonly deps: AttachDeps
}

/** 缝数据源装配钩子（缺省 RPC 真身——结构拆分抽出，行为零变化） */
function useSeamSources({
  dirSource,
  registeredPathsSource,
  nativePicker,
}: Pick<
  DirectoryFlowSeamProps,
  'dirSource' | 'registeredPathsSource' | 'nativePicker'
>): {
  readonly effectiveRegisteredSource: RegisteredPathsSource
  readonly effectiveDirSource: DirSource
  readonly effectiveNativePick: NativePickSource | null
} {
  const effectiveRegisteredSource = useMemo<RegisteredPathsSource>(
    () => registeredPathsSource ?? rpcRegisteredPathsSource(),
    [registeredPathsSource],
  )
  const effectiveDirSource = useMemo<DirSource>(
    () => dirSource ?? rpcDirSource(),
    [dirSource],
  )
  const effectiveNativePick = useMemo<NativePickSource | null>(
    () => resolveNativePickSource(nativePicker),
    [nativePicker],
  )
  return { effectiveRegisteredSource, effectiveDirSource, effectiveNativePick }
}

/** 收场转译钩子：直达取消 ≡ onCancel + 选取失败上报（B6c）+ 成功自动关闭 */
function useSeamOutcome({
  directPickRef,
  flow,
  session,
  latest,
  pickFailureReportedRef,
  setSession,
  startSessionSource,
}: {
  readonly directPickRef: { current: boolean }
  readonly flow: FlowState
  readonly session: boolean
  readonly latest: { current: SeamLatest }
  readonly pickFailureReportedRef: { current: boolean }
  readonly setSession: (session: boolean) => void
  readonly startSessionSource?: StartSessionSource
}): void {
  useDirectPickCancel({
    directPickRef,
    flow,
    session,
    onCancel: () => latest.current.onCancel(),
  })
  usePickFailureReport({
    flow,
    pickFailureReportedRef,
    setSession,
    onError: (m) => latest.current.onError(m),
  })
  useSuccessAutoclose(flow, setSession, startSessionSource)
}

/** 缝 Modal 壳（结构拆分抽出——Modal chrome + AddProjectFlowView 装配 + busy 等待指示） */
function SeamModal({
  session,
  busy,
  flow,
  registeredPaths,
  effectiveDirSource,
  pickSource,
  actions,
  handleSubmit,
  handleClose,
  startSessionSource,
  t,
}: {
  readonly session: boolean
  readonly busy: boolean
  readonly flow: FlowState
  readonly registeredPaths: ReadonlySet<string>
  readonly effectiveDirSource: DirSource
  readonly pickSource: NativePickSource | null
  readonly actions: ReturnType<typeof flowActions>
  readonly handleSubmit: (input: RegisterProjectInput) => void
  readonly handleClose: () => void
  readonly startSessionSource?: StartSessionSource
  readonly t: Translate
}): ReactNode {
  return (
    <Modal
      open={session}
      onClose={handleClose}
      title={t('workspace.add')}
      closeLabel={t('close')}
      className={modalClassName(flow.phase)}
    >
      <AddProjectFlowView
        state={flow}
        registeredPaths={registeredPaths}
        dirSource={effectiveDirSource}
        nativePickEnabled={pickSource !== null}
        onNativePick={actions.nativePick}
        onPick={actions.pick}
        onBack={
          busy
            ? undefined // busy pin：采纳在途零相位转移（提交路径禁点——B7）
            : actions.back
        }
        onSubmit={handleSubmit}
        onDismissFailure={handleClose}
        commitDisabled={busy}
        startSessionSource={startSessionSource}
      />
      {busy ? (
        <p className="dswf-ap-note" role="status" data-dswf-df-busy>
          {t('workspace.adding')}
        </p>
      ) : null}
    </Modal>
  )
}

/**
 * headless 占缝组件：关闭态 `return null`；open 上升沿开一轮 Modal 会话（armed ref
 * 防重触发——busy 期间官方保持 open=true，重渲染不重入）；下降沿关会话并放弃在途等待。
 * 相位转移面复用 flowActions 既有状态机（pick/back/nativePick/cancel 语义零重写）；
 * confirm 执行链被缝组件替换为「onPicked → attachAfterOfficialLand」（注入 register
 * 源不可达——五字段表单零改动语义，注册时点后移全部收在缝组件）。
 */
export function DirectoryFlowSeam({
  open,
  busy,
  onPicked,
  onCancel,
  onError,
  t,
  deps,
  dirSource,
  registeredPathsSource,
  nativePicker,
  channels,
  initialFlow,
  startSessionSource,
}: DirectoryFlowSeamProps): ReactNode | null {
  // 最新 props ref（attach/settle 回调读最新 owner handler——官方 flow outcome ref 同形）
  const latest = useRef<SeamLatest>({ onPicked, onCancel, onError, busy, deps })
  latest.current = { onPicked, onCancel, onError, busy, deps }
  // 上升沿 armed（官方 flow.ts armed 同形：busy 重渲染不重入，下降沿复位）
  const armed = useRef(false)
  const [session, setSession] = useState(false)
  // 直达编排在途标记（上升沿直达 native-pick 时置位；取消收场转译 onCancel）
  const directPickRef = useRef(false)
  const { flow, flowRef, setFlowTracked } = useTrackedFlow(initialFlow)
  const { registeredPaths, setRegisteredPaths, registeredPathsRef } =
    useRegisteredPaths()
  const { abandonedRef, abandonCbRef, abandonWait } = useAbandonGuard()
  const pickFailureReportedRef = useRef(false)

  const { effectiveRegisteredSource, effectiveDirSource, effectiveNativePick } =
    useSeamSources({ dirSource, registeredPathsSource, nativePicker })
  const { pickSourceOf, pickRef, pickSource } = usePickChannel(
    effectiveNativePick,
    channels,
  )

  // 相位转移面（flowActions 既有状态机——注册源不可达：confirm 执行链由缝组件替换）
  const actions = useSeamActions({
    flowRef,
    setFlowTracked,
    effectiveDirSource,
    registeredPathsRef,
    pickRef,
    setSession,
  })

  // 上升沿触发一次 / 下降沿收会话 + 直达路由（useSeamOpenEdge 钩子——注释见该钩子）
  useSeamOpenEdge({
    open,
    armed,
    directPickRef,
    abandonedRef,
    pickFailureReportedRef,
    abandonWait,
    setSession,
    setFlowTracked,
    initialFlow,
    effectiveRegisteredSource,
    setRegisteredPaths,
    pickSourceOf,
    actions,
  })

  useSeamOutcome({
    directPickRef,
    flow,
    session,
    latest,
    pickFailureReportedRef,
    setSession,
    startSessionSource,
  })

  // 关闭 ≡ 取消（B6a）：非 busy 关闭 = 放弃等待 + onCancel()；busy=true ignore（官方
  // DirectoryBrowser busy pin 同语义——in-flight adoption pins the flow，避免看似取消而
  // createWorkspace 落地）。
  const handleClose = (): void => {
    if (latest.current.busy) return
    abandonWait()
    setSession(false)
    latest.current.onCancel()
  }

  // 表单提交（校验通过——RegisterForm 五字段校验零改动复用；执行链 = runSeamRegister）
  const handleSubmit = (input: RegisterProjectInput): void => {
    runSeamRegister(input, {
      latest,
      abandonedRef,
      abandonCbRef,
      flowRef,
      setFlowTracked,
    })
  }

  if (!session) return null
  return (
    <SeamModal
      session={session}
      busy={busy}
      flow={flow}
      registeredPaths={registeredPaths}
      effectiveDirSource={effectiveDirSource}
      pickSource={pickSource}
      actions={actions}
      handleSubmit={handleSubmit}
      handleClose={handleClose}
      startSessionSource={startSessionSource}
      t={t}
    />
  )
}
