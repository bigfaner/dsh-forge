// 组装·添加项目流程（定位：业务——：两段状态机 + 模态外壳 + 确认执行 + 反馈）。
// 结构三分：AddProjectFlowView 纯渲染面（相位内嵌 DirectoryBrowser 段一/重选与 RegisterForm
// 段二——repick 同位元素 hidden 保挂载，selection.path 变更经 relinkExternal 联动 + 执行态 +
// 成功/失败反馈）、AddProjectFlow 模态壳（官方 Modal requestClose 三分守卫 + confirm 执行链 +
// 成功自动关闭 + onRegistered 通知，打开缝 = flow-open）、数据源注入面（缺省 preload RPC
// 真身 / __DSH_DIRECTORY_PICKER__ 桥探测，注入 = 测试桩）。
// 桥在场（Electron 桌面 preload）→ 段一/重选渲染 NativePickPanel（系统 OS 目录
// 对话框主路径——官方 native 优先哲学）；桥缺席 → 内嵌 DirectoryBrowser 回退面。
// 入口直达——桥在场冷启（项目树「＋」/ hero CTA）直开系统 OS 目录对话框。
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Button,
  Modal,
  Tag,
  TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  ProjectSummary,
  RegisterProjectInput,
  RegisterResult,
} from '@dsh-forge/lib-api/dto/project'
import { createForgeRpcClient, forgeDiagEmit } from '../rpc.js'
import { registeredPathsOf, type BrowserSelection } from './browser-model.js'
import { DirectoryBrowser } from './DirectoryBrowser.js'
import {
  EMPTY_REGISTERED,
  resolveNativePickSource,
  type NativePickSource,
} from './dir-picker.js'
import { rpcDirSource, type DirSource } from './dir-source.js'
import {
  flowActions,
  rpcRegisterSource,
  startProjectSession,
  type RegisterSource,
  type StartSessionSource,
  type WorkspaceRegisterSource,
} from './flow-actions.js'
import { rpcWorkspaceRegisterSource } from './workspace-register-source.js'
import {
  registerFailureCopy,
  registeredWorkspaceIdOf,
  formMountedOf,
  initialFlowState,
  modalClassName,
  type FlowState,
} from './flow-model.js'
import { publishAddProjectFlow } from './flow-open.js'
import { RegisterForm } from './RegisterForm.js'
import './flow.css'

/** 已注册路径数据源（注入面：RPC 真身 / 测试桩） */
export type RegisteredPathsSource = () => Promise<readonly ProjectSummary[]>

/** 成功反馈自动关闭时序缺省（毫秒——反馈呈现窗口；宿主可注入覆盖） */
export const DEFAULT_SUCCESS_AUTOCLOSE_MS = 1600

/**
 * 拉取已注册路径集合（纯异步面——fail-soft：源失败 → 空集，标记缺席不阻塞浏览器）。
 * 含 archived：core ① 预检 = registry.list() 按 canonical path 匹配（无 archived 维）。
 */
export async function loadRegisteredPaths(
  source: RegisteredPathsSource,
): Promise<ReadonlySet<string>> {
  try {
    return registeredPathsOf(await source())
  } catch {
    return new Set()
  }
}

/** 缺省已注册源真身：preload RPC 面（forge:projects/list）——构造延迟到调用点（fail-soft 由 loadRegisteredPaths 收敛） */
export function rpcRegisteredPathsSource(): RegisteredPathsSource {
  return () => createForgeRpcClient().projects.list()
}

const REPICK_HINT =
  '重新选择工作区目录；未手改的表单字段将随新工作区重构，手改或浏览选定过的保留。'
const NATIVE_PICK_HINT =
  '点击打开系统「选择文件夹」对话框——盘符、快速访问与网络位置均为操作系统原生交互。'
const NATIVE_PICK_BUSY_HINT =
  '系统目录对话框已打开；取消或关闭对话框将返回此处（零副作用）。'

/** AddProjectFlowView props（纯渲染面——静态标记可测） */
export interface AddProjectFlowViewProps {
  /** 流程态（相位唯一源——flow-model 状态机） */
  readonly state: FlowState
  /** 已注册路径集合（段一/重选行级标记 + 表单相位挂接提示——ownership 预检可视化） */
  readonly registeredPaths: ReadonlySet<string>
  /** 目录数据源（透传浏览器；注入 = 测试桩） */
  readonly dirSource?: DirSource
  /** 原生选取启用（桥在场——段一/重选渲染按钮面；缺省 = 回退内嵌浏览器） */
  readonly nativePickEnabled?: boolean
  /** 段一原生选取触发（系统 OS 目录对话框打开） */
  readonly onNativePick?: () => void
  /** 段一确认（初始进入 / 返回上一步重选同径——回退浏览器面） */
  readonly onPick?: (selection: BrowserSelection) => void
  /** 返回上一步（form → repick） */
  readonly onBack?: () => void
  /** 表单「确认」载荷上抛（执行链接线——form 相位一次性放行） */
  readonly onSubmit?: (input: RegisterProjectInput) => void
  /** 提交禁用（directoryFlow 缝 B7 透传——owner busy=true 采纳在途；缺省 false 现行行为零变化） */
  readonly commitDisabled?: boolean
  /** 失败反馈关闭（dismiss——事后关闭非取消） */
  readonly onDismissFailure?: () => void
  readonly startSessionSource?: StartSessionSource
}

/** 段一原生选取面板（桥在场主路径——系统 OS 目录对话框；桥缺席由装配回退 DirectoryBrowser） */
function NativePickPanel({
  origin,
  busy,
  error,
  onPick,
}: {
  /** 起源相位（重选 = repick 起源——表单挂载保持 + 联动语义提示） */
  readonly origin: 'browser' | 'repick'
  /** 在途态（系统对话框打开中——按钮禁用防双开） */
  readonly busy: boolean
  /** pick/对账失败文案（回落起源相位后呈现） */
  readonly error: string | null
  readonly onPick?: () => void
}): ReactNode {
  return (
    <div
      className="dswf-ap-nativepick"
      data-dswf-np="panel"
      data-dswf-np-origin={origin}
      data-dswf-np-busy={busy || undefined}
    >
      <p className="dswf-ap-note">
        {busy ? NATIVE_PICK_BUSY_HINT : NATIVE_PICK_HINT}
      </p>
      {origin === 'repick' && !busy ? (
        <p className="dswf-ap-note">{REPICK_HINT}</p>
      ) : null}
      {error === null ? null : (
        <p className="dswf-np-error" role="alert" data-dswf-np-error>
          目录选择失败：{error}
        </p>
      )}
      <Button
        variant="primary"
        size="md"
        className="dswf-np-pick"
        data-dswf-np-pick
        disabled={busy}
        onClick={busy ? undefined : onPick}
      >
        选择工作区目录
      </Button>
    </div>
  )
}

/** 执行态面板（进度指示 + 不可交互中断——零交互路径） */
function ExecutingPanel(): ReactNode {
  return (
    <div
      className="dswf-ap-exec"
      data-dswf-ap="executing"
      aria-busy="true"
      role="status"
    >
      <TextShimmer active className="dswf-ap-exec-title">
        正在注册项目…
      </TextShimmer>
      <p className="dswf-ap-note">
        正在执行注册链（ownership 预检 → dsh 工作区 →
        应用库写入）；此过程不可中断，失败将自动补偿。
      </p>
    </div>
  )
}

/** 成功反馈面板（反馈呈现 + 「在此项目开始对话」动作 + 失败可重试；源缺席 = 现行形态） */
function SuccessPanel({
  input,
  result,
  workspaceRegisterError,
  startSessionSource,
  onDismiss,
}: {
  input: RegisterProjectInput | null
  result: RegisterResult | null
  workspaceRegisterError: string | null
  startSessionSource?: StartSessionSource
  onDismiss?: () => void
}): ReactNode {
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const folder = input?.workspaceDir
  const canStart =
    startSessionSource !== undefined &&
    folder !== undefined &&
    folder !== '' &&
    result !== null
  const onStart = (): void => {
    if (!canStart || starting || folder === undefined) return
    setStarting(true)
    setStartError(null)
    void startProjectSession(startSessionSource, folder).then((outcome) => {
      setStarting(false)
      if (outcome.started) {
        onDismiss?.()
        return
      }
      setStartError(outcome.error)
    })
  }
  return (
    <div className="dswf-ap-feedback" data-dswf-ap="success" role="status">
      <div className="dswf-ap-feedback-head">
        <Tag tone="success">注册成功</Tag>
        <span className="dswf-ap-feedback-title">{input?.name ?? ''}</span>
      </div>
      <p className="dswf-ap-note">
        {result?.attachedToExisting ? '已挂接既有工作区。' : '已创建新工作区。'}
        {canStart
          ? '左栏将出现该项目。'
          : '左栏将出现项目与会话列表，窗口即将自动关闭。'}
      </p>
      {canStart ? (
        <div className="dswf-ap-start" data-dswf-ap-start>
          <Button
            variant="primary"
            size="md"
            className="dswf-ap-start-btn"
            data-dswf-ap-start-btn
            disabled={starting}
            onClick={starting ? undefined : onStart}
          >
            {starting ? '正在创建会话…' : '在此项目开始对话'}
          </Button>
          <p className="dswf-ap-note">
            会话将归属 Forge 工作台并关联该项目工作区（官方机械自动绑定）。
          </p>
        </div>
      ) : null}
      {startError === null ? null : (
        <p
          className="dswf-ap-start-error"
          role="alert"
          data-dswf-ap-start-error
        >
          会话创建失败：{startError}（可重试）
        </p>
      )}
      {workspaceRegisterError === null ? null : (
        <div
          className="dswf-ap-wsreg-fail"
          data-dswf-ap-wsreg-fail
          role="alert"
        >
          <p className="dswf-ap-note">
            项目已登记，但官方工作区登记未确认——左栏可能暂不显示该项目。请关闭后从
            左栏「＋」重新添加该目录重试（重复添加会幂等挂接既有项目）。
          </p>
          <p className="dswf-ap-raw">{workspaceRegisterError}</p>
          <div className="dswf-ap-feedback-foot">
            <Button
              variant="primary"
              size="md"
              className="dswf-ap-dismiss"
              onClick={onDismiss}
            >
              关闭
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** 失败反馈面板（typed code 文案 + 补偿结果说明 + 原始原因 + 关闭路径） */
function FailurePanel({
  state,
  onDismiss,
}: {
  state: FlowState
  onDismiss?: () => void
}): ReactNode {
  const failure = state.failure
  if (failure === null) return null
  const copy = registerFailureCopy(failure)
  return (
    <div className="dswf-ap-feedback" data-dswf-ap="failure" role="alert">
      <div className="dswf-ap-feedback-head">
        <Tag tone="danger">注册失败</Tag>
        <span className="dswf-ap-feedback-title">{copy.title}</span>
      </div>
      <p className="dswf-ap-note">{copy.detail}</p>
      <p className="dswf-ap-raw">{failure.message}</p>
      <div className="dswf-ap-feedback-foot">
        <Button
          variant="primary"
          size="md"
          className="dswf-ap-dismiss"
          onClick={onDismiss}
        >
          关闭
        </Button>
      </div>
    </div>
  )
}

/**
 * 添加项目流程纯渲染面（数据进/回调出——静态标记可测； 装配经模态壳承载）。
 * 表单挂载判据：form / repick 相位保持挂载（repick = hidden 同位元素——浏览器⇄表单返回
 * 不丢已填状态，selection.path 变更由 RegisterForm relinkExternal 联动）。
 */
export function AddProjectFlowView({
  state,
  registeredPaths,
  dirSource,
  nativePickEnabled = false,
  onNativePick,
  onPick,
  onBack,
  onSubmit,
  commitDisabled = false,
  onDismissFailure,
  startSessionSource,
}: AddProjectFlowViewProps): ReactNode {
  const { phase, selection } = state
  // 表单挂载判据（flow-model 纯函数抽出）：form / repick / native-pick（repick
  // 起源的在途选取）相位且选定在场 → 保持挂载（同位元素 hidden——往返不丢已填状态）
  const formMounted = formMountedOf(phase, selection)
  const browserLike =
    phase === 'browser' || phase === 'repick' || phase === 'native-pick'

  return (
    <div className="dswf-ap" data-dswf-ap={phase}>
      {browserLike ? (
        nativePickEnabled ? (
          <NativePickPanel
            origin={
              phase === 'repick' ||
              (phase === 'native-pick' && selection !== null)
                ? 'repick'
                : 'browser'
            }
            busy={phase === 'native-pick'}
            error={state.nativePickError}
            onPick={onNativePick}
          />
        ) : (
          <DirectoryBrowser
            source={dirSource}
            startDir={
              phase === 'repick' && selection !== null
                ? selection.path
                : undefined
            }
            registeredPaths={registeredPaths}
            confirmLabel={phase === 'repick' ? '选择此文件夹' : '下一步'}
            hint={phase === 'repick' ? REPICK_HINT : undefined}
            onConfirm={onPick}
          />
        )
      ) : null}
      {formMounted ? (
        <>
          {phase === 'form' ? (
            <div className="dswf-ap-stepbar">
              <span className="dswf-ap-steptitle">第二步 · 注册信息</span>
              <Button
                variant="ghost"
                size="sm"
                className="dswf-ap-back"
                onClick={onBack}
              >
                返回上一步
              </Button>
            </div>
          ) : null}
          <div
            className="dswf-ap-form"
            data-dswf-ap-keepalive
            hidden={phase !== 'form'}
          >
            <RegisterForm
              selection={selection}
              source={dirSource}
              registeredPaths={registeredPaths}
              onSubmit={onSubmit}
              commitDisabled={commitDisabled}
            />
          </div>
        </>
      ) : null}
      {phase === 'executing' ? <ExecutingPanel /> : null}
      {phase === 'success' ? (
        <SuccessPanel
          input={state.input}
          result={state.result}
          workspaceRegisterError={state.workspaceRegisterError}
          startSessionSource={startSessionSource}
          onDismiss={onDismissFailure}
        />
      ) : null}
      {phase === 'failure' ? (
        <FailurePanel state={state} onDismiss={onDismissFailure} />
      ) : null}
    </div>
  )
}

/** AddProjectFlow 模态壳 props */
export interface AddProjectFlowProps {
  /** 注册执行源（缺省 = RPC 真身 forge:projects/register；注入 = 测试桩） */
  readonly register?: RegisterSource
  readonly registerWorkspace?: WorkspaceRegisterSource
  /** 目录数据源（透传浏览器与表单浏览改选 + 原生选取 canonical 对账；注入 = 测试桩） */
  readonly dirSource?: DirSource
  /** 已注册路径源（缺省 = RPC 真身 forge:projects/list；注入 = 测试桩） */
  readonly registeredPathsSource?: RegisteredPathsSource
  /** 原生选取源（缺省 = globalThis.__DSH_DIRECTORY_PICKER__ 桥探测；注入 = 测试桩；
   * null 注入 = 强制回退内嵌浏览器——回退面测试口径） */
  readonly nativePicker?: NativePickSource | null
  /** 成功反馈自动关闭时序（缺省 1600ms；注入 = 测试面） */
  readonly successAutoCloseMs?: number
  /** 注册成功通知（hero 消退锚——项目数驱动面的刷新提示） */
  readonly onRegistered?: (result: RegisterResult) => void
  /**
   * 注册成功会话开户面（官方 uiWorkspace.startSession(workspaceId)）：
   * 成功相位一次性调用（显式传参官方绑定缝——session.create({workspaceId}) 即官方唯一
   * attachSession durable 挂账径；AGENTS 3.4 创建绑定 = 创建请求显式传参）。缺席 =
   * 现行形态（注册后不开户，零行为差异——fail-soft 装配面）。
   */
  readonly openRegisteredWorkspace?: (workspaceId: string) => void
  readonly startSessionSource?: StartSessionSource
  /** 流程收场通知（取消干净退出 / 失败关闭 / 成功自动关闭同径） */
  readonly onClose?: () => void
}

/**
 * 添加项目流程本体（模态壳——模态覆盖中区；宿主 =  工作台装配）。
 * 打开缝：mount 期发布 __DSH_FORGE_ADD_PROJECT_FLOW__（项目树「＋」/ hero CTA 经
 * openAddProjectFlow 直达；unmount 撤销）。Esc/✕/遮罩 → requestClose（三分守卫：
 * 取消点 cancel / 失败 dismiss / 执行中 ignore——不可交互中断）。
 */
/** 模态壳运行时钩子——状态/ref 桥/装配 memo 集中（行为零变化） */
function useAddProjectFlowRuntime({
  register,
  registerWorkspace,
  dirSource,
  registeredPathsSource,
  nativePicker,
  onClose,
}: Pick<
  AddProjectFlowProps,
  | 'register'
  | 'registerWorkspace'
  | 'dirSource'
  | 'registeredPathsSource'
  | 'nativePicker'
  | 'onClose'
>): {
  readonly open: boolean
  readonly setOpen: (open: boolean) => void
  readonly flow: FlowState
  readonly registeredPaths: ReadonlySet<string>
  readonly effectiveDirSource: DirSource
  readonly effectiveNativePick: NativePickSource | null
  readonly actions: ReturnType<typeof flowActions>
  readonly finish: () => void
  readonly openFlow: () => void
} {
  const [open, setOpen] = useState(false)
  const [flow, setFlow] = useState<FlowState>(initialFlowState)
  const [registeredPaths, setRegisteredPaths] =
    useState<ReadonlySet<string>>(EMPTY_REGISTERED)

  // 最新态 ref 桥（actions 读 render 后最新值——browser-actions 同形制）
  const flowRef = useRef(flow)
  flowRef.current = flow
  // 已注册集合 ref 桥（原生选取 resolve 期读最新集——挂接预演标记判据）
  const registeredPathsRef = useRef(registeredPaths)
  registeredPathsRef.current = registeredPaths

  const effectiveRegister = useMemo<RegisterSource>(
    () => register ?? rpcRegisterSource(),
    [register],
  )
  const effectiveRegisterWorkspace = useMemo<WorkspaceRegisterSource>(
    () => registerWorkspace ?? rpcWorkspaceRegisterSource(),
    [registerWorkspace],
  )
  const effectiveRegisteredSource = useMemo<RegisteredPathsSource>(
    () => registeredPathsSource ?? rpcRegisteredPathsSource(),
    [registeredPathsSource],
  )
  const effectiveDirSource = useMemo<DirSource>(
    () => dirSource ?? rpcDirSource(),
    [dirSource],
  )
  // 原生选取源解析（dir-picker 共享纯函数——RegisterForm 同判据收敛）：mount 期
  // 一次，桥在场性会话内不变（preload 装配期决定）
  const effectiveNativePick = useMemo<NativePickSource | null>(
    () => resolveNativePickSource(nativePicker),
    [nativePicker],
  )

  // 模态开面（冷启直达收场通知——选中/失败开模态、取消不开；幂等 setOpen(true)）
  const reveal = useCallback(() => {
    setOpen(true)
  }, [])
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const finish = useCallback(() => {
    setOpen(false)
    onCloseRef.current?.()
  }, [])

  const actions = useMemo(
    () =>
      flowActions({
        register: effectiveRegister,
        registerWorkspace: effectiveRegisterWorkspace,
        setState: setFlow,
        getState: () => flowRef.current,
        finish,
        reveal,
        nativePick: effectiveNativePick ?? undefined,
        dirSource: effectiveDirSource,
        getRegisteredPaths: () => registeredPathsRef.current,
      }),
    [
      effectiveRegister,
      effectiveRegisterWorkspace,
      finish,
      reveal,
      effectiveNativePick,
      effectiveDirSource,
    ],
  )

  // 打开缝路由（直达编排收口动作面）：桥在场 actions.open() 直开系统 OS 目录对话框
  // （模态不出场——复位+直入 native-pick 在途+收场 reveal 全在动作面）；桥缺席同径开模态
  // browser 相位起步（现行形态零变化）。已注册集合预载与直达选取并行（fail-soft）。
  const openFlow = useCallback(() => {
    actions.open()
    void loadRegisteredPaths(effectiveRegisteredSource).then(setRegisteredPaths) // fail-soft
  }, [actions, effectiveRegisteredSource])

  return {
    open,
    setOpen,
    flow,
    registeredPaths,
    effectiveDirSource,
    effectiveNativePick,
    actions,
    finish,
    openFlow,
  }
}

/**
 * 添加项目流程本体（模态壳——模态覆盖中区；宿主 =  工作台装配）。
 * 打开缝：mount 期发布 __DSH_FORGE_ADD_PROJECT_FLOW__（项目树「＋」/ hero CTA 经
 * openAddProjectFlow 直达；unmount 撤销）。Esc/✕/遮罩 → requestClose（三分守卫：
 * 取消点 cancel / 失败 dismiss / 执行中 ignore——不可交互中断）。
 */
export function AddProjectFlow({
  register,
  registerWorkspace,
  dirSource,
  registeredPathsSource,
  nativePicker,
  successAutoCloseMs = DEFAULT_SUCCESS_AUTOCLOSE_MS,
  onRegistered,
  openRegisteredWorkspace,
  startSessionSource,
  onClose,
}: AddProjectFlowProps): ReactNode {
  const {
    open,
    flow,
    registeredPaths,
    effectiveDirSource,
    effectiveNativePick,
    actions,
    finish,
    openFlow,
  } = useAddProjectFlowRuntime({
    register,
    registerWorkspace,
    dirSource,
    registeredPathsSource,
    nativePicker,
    onClose,
  })

  // 回调 ref 桥（onRegistered 稳定引用）
  const onRegisteredRef = useRef(onRegistered)
  onRegisteredRef.current = onRegistered
  // 会话开户面 ref 桥 + 一次性守卫（成功相位恰一调用——strict 重挂/终态
  // 重入不重复开户；面缺席 = 不开户零行为差异）
  const openRegisteredWorkspaceRef = useRef(openRegisteredWorkspace)
  openRegisteredWorkspaceRef.current = openRegisteredWorkspace
  const startSessionSourceRef = useRef(startSessionSource)
  startSessionSourceRef.current = startSessionSource
  const openedWorkspaceRef = useRef<string | undefined>(undefined)

  // 打开缝发布（mount 发布 / unmount 撤销——flow-open 单测覆盖时序面）
  useEffect(() => {
    publishAddProjectFlow({ open: openFlow })
    return () => {
      publishAddProjectFlow(undefined)
    }
  }, [openFlow])

  // 成功：通知宿主（hero 消退锚）+ 会话开户 + 自动关闭；半成功（官方工作区缝确认失败）
  // 时开户与自动关闭跳过——呈报面常驻（closeIntentOf success+error = dismiss，Esc/✕ 可关）。
  useEffect(() => {
    if (flow.phase !== 'success') return
    if (flow.result !== null) onRegisteredRef.current?.(flow.result)
    if (flow.workspaceRegisterError !== null) return
    const workspaceId = registeredWorkspaceIdOf(flow.result)
    if (
      workspaceId !== undefined &&
      openedWorkspaceRef.current !== workspaceId
    ) {
      openedWorkspaceRef.current = workspaceId
      openRegisteredWorkspaceRef.current?.(workspaceId)
    }
    try {
      if (startSessionSourceRef.current?.() !== undefined) return // 开户面在场：不自动关闭（动作呈现窗）
    } catch (cause) {
      forgeDiagEmit(
        `[add-project] 开户面现查失败——按缺席收场（不阻断自动关闭）：${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      )
    }
    const timer = setTimeout(finish, successAutoCloseMs)
    return () => {
      clearTimeout(timer)
    }
  }, [flow, finish, successAutoCloseMs])

  return (
    <Modal
      open={open}
      onClose={actions.requestClose}
      title="添加项目"
      closeLabel="关闭"
      className={modalClassName(flow.phase)}
    >
      <AddProjectFlowView
        state={flow}
        registeredPaths={registeredPaths}
        dirSource={effectiveDirSource}
        nativePickEnabled={effectiveNativePick !== null}
        onNativePick={actions.nativePick}
        onPick={actions.pick}
        onBack={actions.back}
        onSubmit={actions.confirm}
        onDismissFailure={actions.requestClose}
        startSessionSource={startSessionSourceRef.current}
      />
    </Modal>
  )
}
