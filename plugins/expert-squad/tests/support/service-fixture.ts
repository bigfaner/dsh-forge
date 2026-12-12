// 内存取用服务夹具（ExpertsService 结构最小面——get/list/registerRoot/setEnabled）。
import {
  ExpertDisabledError,
  ExpertNotFoundError,
  type ExpertEntry,
  type ExpertsService,
} from '../../host/registry.js'

export function makeService(entries: ExpertEntry[]): ExpertsService {
  const byKey = new Map(entries.map((e) => [e.name, e]))
  const disabled = new Set(entries.filter((e) => !e.enabled).map((e) => e.name))
  return {
    get(key) {
      const hit = byKey.get(key)
      if (hit === undefined) throw new ExpertNotFoundError(key)
      if (disabled.has(key)) throw new ExpertDisabledError(key)
      return hit
    },
    list(opts) {
      return entries.filter((e) => e.enabled || opts?.includeDisabled === true)
    },
    registerRoot() {},
    async setEnabled(key, enabled) {
      if (!byKey.has(key)) throw new ExpertNotFoundError(key)
      if (enabled) disabled.delete(key)
      else disabled.add(key)
    },
  }
}

/** 名册代表档案（code-reviewer）。 */
export const baseExpertEntry: ExpertEntry = {
  name: 'code-reviewer',
  title: '资深评审',
  description: 'Runs code review on diffs and files.',
  personaMd: '## 职责\n\n评审代码。\n',
  tools: ['read', 'grep'],
  skills: ['review'],
  origin: 'user',
  enabled: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
  sourcePath: '/fake/experts/code-reviewer.md',
  instanceId: 'user#code-reviewer',
}
