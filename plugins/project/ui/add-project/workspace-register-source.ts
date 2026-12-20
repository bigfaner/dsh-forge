import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { forgeDiagEmit } from '../rpc.js'
import type { WorkspaceRegisterSource } from './flow-actions.js'

export type OfficialWorkspacesFace = Pick<IWorkspaces, 'create'>

type WorkspacesResolver = () => OfficialWorkspacesFace | undefined

let resolver: WorkspacesResolver | undefined

export function installOfficialWorkspacesFace(next: WorkspacesResolver): void {
  resolver = next
}

export function officialWorkspacesFaceOf(): OfficialWorkspacesFace | undefined {
  const current = resolver
  if (current === undefined) return undefined
  try {
    return current()
  } catch {
    return undefined
  }
}

export function rpcWorkspaceRegisterSource(): WorkspaceRegisterSource {
  return async (path) => {
    const face = officialWorkspacesFaceOf()
    if (face === undefined) {
      const message =
        '官方 workspaces 服务缺席——工作区登记缝未走（forge 登记已完成，半成功呈报）'
      forgeDiagEmit(`[add-project] ${message}：path=${path}`)
      throw new Error(message)
    }
    try {
      await face.create({ path })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      forgeDiagEmit(
        `[add-project] 官方工作区登记失败（forge 登记已完成，半成功呈报）：path=${path}：${message}`,
      )
      throw cause
    }
  }
}
