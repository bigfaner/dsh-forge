import { forwardRef, useState } from 'react'
import type {
  FocusEventHandler,
  PointerEventHandler,
  ReactElement,
} from 'react'
import {
  HoverCard,
  IconCopyOutlineRegular,
  Toast,
  Tooltip,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'

export interface WorkbenchProjectDirectory {
  readonly label: string
  readonly path: string
  readonly reachable: boolean
}

export interface WorkbenchSpecCrumb {
  readonly slug: string
  readonly title: string
  readonly ownership: string
}

export interface HeaderSegmentProps {
  readonly projectName?: string
  readonly directories?: readonly WorkbenchProjectDirectory[]
  readonly spec?: WorkbenchSpecCrumb | undefined
  readonly onBackToOverview?: () => void
}

interface CopyReceipt {
  readonly seq: number
  readonly text: string
  readonly success: boolean
}

function CrumbRoot(props: { onBack?: () => void }): ReactElement {
  if (props.onBack === undefined) {
    return (
      <span className="dswf-crumb-root" data-dswf-crumb-root="">
        Forge
      </span>
    )
  }
  return (
    <button
      type="button"
      className="dswf-crumb-root"
      data-dswf-crumb-root=""
      onClick={props.onBack}
    >
      Forge
    </button>
  )
}

interface CrumbChipProps {
  readonly kind: 'project' | 'spec'
  readonly label: string
  readonly onBack?: () => void
}

type CrumbChipAnchorHandlers = {
  readonly onPointerEnter?: PointerEventHandler
  readonly onPointerLeave?: PointerEventHandler
  readonly onPointerDown?: PointerEventHandler
  readonly onFocus?: FocusEventHandler
  readonly onBlur?: FocusEventHandler
}

type CrumbChipAnchorProps = CrumbChipProps & CrumbChipAnchorHandlers

const CrumbChipAnchor = forwardRef<HTMLSpanElement, CrumbChipAnchorProps>(
  function CrumbChipAnchor(props, ref) {
    return (
      <span
        ref={ref}
        className="dswf-crumb-chip"
        data-dswf-crumb-chip={props.kind}
        onPointerEnter={props.onPointerEnter}
        onPointerLeave={props.onPointerLeave}
        onPointerDown={props.onPointerDown}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
      >
        {props.label}
      </span>
    )
  },
)

function CrumbChipButton(props: CrumbChipProps): ReactElement {
  return (
    <button
      type="button"
      className="dswf-crumb-chip"
      data-dswf-crumb-chip={props.kind}
      onClick={props.onBack}
    >
      {props.label}
    </button>
  )
}

function ProjectDirectoryCard(props: {
  readonly projectName: string
  readonly directories: readonly WorkbenchProjectDirectory[]
  readonly onCopy: (directory: WorkbenchProjectDirectory) => void
}): ReactElement {
  const degraded = props.directories.filter(
    (directory) => !directory.reachable,
  ).length
  return (
    <div className="dswf-crumb-tip" data-dswf-project-tip="">
      <div className="dswf-crumb-tip-head" data-dswf-project-tip-head="">
        项目 {props.projectName}
      </div>
      {props.directories.map((directory) => (
        <div
          key={directory.label}
          className="dswf-crumb-tip-row"
          data-dswf-dir-row={directory.reachable ? 'ok' : 'bad'}
        >
          <span className="dswf-crumb-tip-label">{directory.label}</span>
          <span
            className={
              directory.reachable
                ? 'dswf-crumb-tip-value'
                : 'dswf-crumb-tip-value is-bad'
            }
          >
            {directory.path}
          </span>
          {directory.reachable ? (
            <button
              type="button"
              className="dswf-crumb-tip-copy"
              data-dswf-dir-copy={directory.label}
              aria-label={`复制${directory.label}`}
              onClick={() => props.onCopy(directory)}
            >
              <IconCopyOutlineRegular size={12} />
            </button>
          ) : (
            <span className="dswf-crumb-tip-bad">异常</span>
          )}
        </div>
      ))}
      {degraded === 0 ? null : (
        <div className="dswf-crumb-tip-foot" data-dswf-dir-degraded={degraded}>
          {degraded} 项目录服务降级
        </div>
      )}
    </div>
  )
}

export function HeaderSegment(props: HeaderSegmentProps = {}): ReactElement {
  const { projectName, directories, spec, onBackToOverview } = props
  const [receipt, setReceipt] = useState<CopyReceipt | null>(null)
  const copyDirectory = async (
    directory: WorkbenchProjectDirectory,
  ): Promise<void> => {
    const accepted = await writeClipboard(directory.path)
    setReceipt((previous) => ({
      seq: (previous?.seq ?? 0) + 1,
      text: accepted
        ? `已复制${directory.label}`
        : '复制失败——浏览器未授予剪贴板权限',
      success: accepted,
    }))
  }
  return (
    <>
      <nav className="dswf-crumb" data-dswf-workbench-crumb="">
        <CrumbRoot onBack={onBackToOverview} />
        {projectName === undefined ? null : (
          <>
            <span className="dswf-crumb-sep">›</span>
            {directories === undefined ? (
              <CrumbChipButton
                kind="project"
                label={projectName}
                onBack={onBackToOverview}
              />
            ) : (
              <HoverCard
                anchor={
                  <CrumbChipButton
                    kind="project"
                    label={projectName}
                    onBack={onBackToOverview}
                  />
                }
                content={
                  <ProjectDirectoryCard
                    projectName={projectName}
                    directories={directories}
                    onCopy={(directory) => {
                      void copyDirectory(directory)
                    }}
                  />
                }
              />
            )}
          </>
        )}
        {spec === undefined ? null : (
          <>
            <span className="dswf-crumb-sep">›</span>
            <Tooltip
              label={`Spec\n标题：${spec.title}\n归属：${spec.ownership}`}
              side="bottom"
              portal
            >
              <CrumbChipAnchor kind="spec" label={spec.slug} />
            </Tooltip>
          </>
        )}
      </nav>
      {receipt === null ? null : (
        <Toast
          key={receipt.seq}
          text={receipt.text}
          tone={receipt.success ? 'success' : undefined}
          onDone={() => {
            setReceipt(null)
          }}
        />
      )}
    </>
  )
}
