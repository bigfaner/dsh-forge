import type { ReactNode } from 'react'
import type { BugCard } from '@dsh-forge/lib-api/dto/bugs'
import {
  formatStamp,
  statusLabelOf,
  statusesOf,
  StatusChip,
  type WorkbenchStatusTone,
} from '../atomic/index.js'
import { DetailModal } from './detail-modal.js'

function bugToneOf(status: string): WorkbenchStatusTone {
  return (
    statusesOf('bug').find((entry) => entry.value === status)?.tone ?? 'neutral'
  )
}

export interface BugDetailModalProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly bug: BugCard
  readonly chain?: readonly BugCard[]
}

function Kv(props: {
  readonly k: string
  readonly children: ReactNode
}): ReactNode {
  return (
    <div className="dswf-ovl-kv" data-dswf-bugd-kv={props.k}>
      <span className="dswf-ovl-kv-k">{props.k}</span>
      <span className="dswf-ovl-kv-v">{props.children}</span>
    </div>
  )
}

const MISSING = '—'

function chainLocatorOf(index: number): string {
  return index === 0 ? '链根' : `复发${index}`
}

export function BugDetailModal(props: BugDetailModalProps): ReactNode {
  const { bug, chain } = props
  const errorType = (bug.errorType ?? '').trim()
  const suspected = (bug.suspected ?? '').trim()
  const inChain = (chain?.length ?? 0) > 1
  return (
    <DetailModal
      open={props.open}
      onClose={props.onClose}
      title={`缺陷 · ${bug.bugId}`}
      closeLabel="关闭"
      width="regular"
    >
      <div className="dswf-wb dswf-ovl-bugd" data-dswf-bugd="">
        <div className="dswf-ovl-sec" data-dswf-bugd-summary="">
          <span className="dswf-ovl-sec-t">一句话摘要</span>
          <b>{bug.summary}</b>　
          <StatusChip
            status={bugToneOf(bug.bugStatus)}
            label={statusLabelOf('bug', bug.bugStatus)}
          />
          {bug.recurrenceOf === undefined ? null : (
            <span className="dswf-ovl-recflag" data-dswf-bugd-recflag="">
              <i />
              {`复发 · 前驱 ${bug.recurrenceOf}`}
            </span>
          )}
        </div>
        <Kv k="错误类型">
          <span className="dswf-ovl-mono" data-dswf-bugd-error-type="">
            {errorType === '' ? MISSING : errorType}
          </span>
        </Kv>
        <Kv k="疑似位置">
          <span className="dswf-ovl-mono" data-dswf-bugd-suspected="">
            {suspected === '' ? MISSING : suspected}
          </span>
        </Kv>
        <Kv k="登记时间">
          <span data-dswf-bugd-created-at="">{formatStamp(bug.createdAt)}</span>
        </Kv>
        <div className="dswf-ovl-sec" data-dswf-bugd-body="">
          <span className="dswf-ovl-sec-t">描述 / 触发 / 期望 / 实际</span>
          缺陷：{bug.bugDesc}
          <br />
          触发：{bug.triggerDesc}
          <br />
          期望：{bug.expected}
          <br />
          实际：{bug.actual}
        </div>
        {bug.fixApproach === undefined ? null : (
          <Kv k="修复方式">
            <span data-dswf-bugd-fix-approach="">
              {bug.fixApproach}
              {bug.commitHash === undefined ? null : (
                <>
                  {' · commit '}
                  <span className="dswf-ovl-mono">{bug.commitHash}</span>
                </>
              )}
            </span>
          </Kv>
        )}
        {bug.unresolvedReason === undefined ? null : (
          <Kv k="无法复现原因">
            <span className="dswf-ovl-warn" data-dswf-bugd-unresolved="">
              {bug.unresolvedReason}
            </span>
          </Kv>
        )}
        {bug.closeKind === undefined ? null : (
          <Kv k="关闭方式">
            <span data-dswf-bugd-close="">
              {`${bug.closeKind} · ${bug.closeReason ?? ''}`}
            </span>
          </Kv>
        )}
        {inChain ? (
          <div className="dswf-ovl-sec" data-dswf-bugd-chain="">
            <span className="dswf-ovl-sec-t">
              {`复发链（${chain!.length} 条 · 沿前驱指针回溯）`}
            </span>
            {chain!.map((entry, index) => (
              <div
                key={entry.bugId}
                className="dswf-ovl-chain-row"
                data-dswf-bugd-chain-entry={entry.bugId}
              >
                {`${chainLocatorOf(index)} · ${entry.bugId} · ${statusLabelOf('bug', entry.bugStatus)} · ${entry.summary}`}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </DetailModal>
  )
}
