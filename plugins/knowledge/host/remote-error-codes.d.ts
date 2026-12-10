// 官方 RemoteErrorDetailsMap 增量（host 半 typed 失败抛出——RemoteError code 保真类型化，
// spec/task-loop host/remote-error-codes.d.ts 同径）：knowledge 端点面的失败码族进官方
// 码表（gateway rpcFailure 对 RemoteError 保真折叠 code 过 wire，client failure 分支承接；
// 码集封闭与码值口径正本 = spec.md 四码封闭裁决 + @dsh-forge/lib-api/errors ERROR_CODES）。
// export {} 使本文件为 module——declare module 即 augmentation（并入官方类型面，非整面覆写）。
export {}

declare module '@deepseek-ai/dsh-typert-protocol' {
  export interface RemoteErrorDetailsMap {
    /** entryId 未命中（域层 EntryNotFoundError 直透） */
    ERR_ENTRY_NOT_FOUND: object
    /** 命名空间未命中（multi-checkout 数据源缝 owner 码直透） */
    ERR_WORKSPACE_NOT_REGISTERED: object
    /** 未分类兜底（旧信封 internal 口径沿承） */
    internal: object
    /** 入参校验拒收（后继任务落 zod 校验时抛出——码位先锚定） */
    'invalid-request': object
  }
}
