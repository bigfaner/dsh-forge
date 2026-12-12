import { ERROR_CODES } from '@dsh-forge/lib-api/errors'
import { describe, expect, it } from 'vitest'
import {
  RPC_UI_STATE_BY_CODE,
  rpcUiState,
  type RpcUiStateKind,
} from './rpc-ui-state.js'

describe('RPC_UI_STATE_BY_CODE 全码完整性', () => {
  it('ERROR_CODES 全部在册且值合法（三态封闭）', () => {
    const kinds: readonly RpcUiStateKind[] = [
      'error-bar',
      'banner',
      'empty-state',
    ]
    expect(Object.keys(RPC_UI_STATE_BY_CODE).sort()).toEqual(
      [...ERROR_CODES].sort(),
    )
    for (const code of ERROR_CODES) {
      expect(kinds).toContain(RPC_UI_STATE_BY_CODE[code])
    }
  })
})

describe('各状态档抽样', () => {
  it('banner 档（补偿孤儿 / 库不可用 / 阶段门未收口）', () => {
    expect(RPC_UI_STATE_BY_CODE.ERR_COMPENSATION).toBe('banner')
    expect(RPC_UI_STATE_BY_CODE.ERR_WORKSPACE_DB_UNAVAILABLE).toBe('banner')
    expect(RPC_UI_STATE_BY_CODE.ERR_PHASE_GATE_UNSETTLED).toBe('banner')
  })

  it('empty-state 档（读未命中 / 索引过期 / 目录不可达 / spec 域 404 族）', () => {
    expect(RPC_UI_STATE_BY_CODE.ERR_ENTRY_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_INDEX_STALE).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_INVALID_KNOWLEDGE_DIR).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_TASK_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_FEATURE_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_PROPOSAL_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_BUG_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPEC_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPEC_GOAL_NOT_FOUND).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPEC_ROADMAP_UNKNOWN).toBe('empty-state')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPEC_MILESTONE_UNKNOWN).toBe('empty-state')
  })

  it('error-bar 档（写面校验 / 结算语境原地反馈）', () => {
    expect(RPC_UI_STATE_BY_CODE.ERR_WORKSPACE_CREATE).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_PROJECT_WRITE).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_INVALID_TRANSITION).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_DEPENDENCIES_UNMET).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_AC_NOT_MET).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPAWN_FAILED).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_SPEC_INCLUDE_UNKNOWN).toBe('error-bar')
    expect(RPC_UI_STATE_BY_CODE.ERR_KNOWLEDGE_DIRTY_WORKTREE).toBe('error-bar')
  })
})

describe('rpcUiState 未知/传输层码兜底', () => {
  it('未知码兜底 error-bar，不外溢 undefined', () => {
    expect(rpcUiState('ERR_FUTURE_CODE_FROM_NEWER_MAIN')).toBe('error-bar')
    expect(rpcUiState('NOT_A_FORGE_CODE')).toBe('error-bar')
    expect(rpcUiState('')).toBe('error-bar')
  })

  it('传输层形态码（ECONNREFUSED 等）兜底 error-bar', () => {
    expect(rpcUiState('ECONNREFUSED')).toBe('error-bar')
    expect(rpcUiState('ETIMEDOUT')).toBe('error-bar')
  })

  it('在册码原样返回映射值', () => {
    expect(rpcUiState('ERR_COMPENSATION')).toBe('banner')
    expect(rpcUiState('ERR_BUG_NOT_FOUND')).toBe('empty-state')
    expect(rpcUiState('ERR_AC_NOT_MET')).toBe('error-bar')
  })
})
