// host/types.ts —— typert 边界类型公共面（wire DTO 单一出口，spec/task-loop 同型正本）：
// 官方 typert 生成器边界要求 @Remote 方法签名内的 workspace 类型自「public 非 root 子路径」
// 导出（exports['./types']；根出口 '.' 不在 PUBLIC_REMOTE_TYPE_ROOTS 白名单）。本文件仅
// 类型声明零实现（生成器 staging 以 ./src/types.ts 为取材面，tsc 间 emitDeclarationOnly
// 产 dist/host/types.d.ts）。
import type {
  EntryActionFailureCode,
  EntryActionReceipt,
} from '@dsh-forge/lib-api/dto/knowledge'

/** createDomain 回执（树级——无 entryId 维度；类型直投 dto 码族，零内部类型过 wire） */
export type KnowledgeCreateDomainReceipt =
  | { readonly outcome: 'success' }
  | {
      readonly outcome: 'failure'
      readonly code: EntryActionFailureCode
      readonly message: string
    }

/** entryAction 出参显式联合（结果列表 = confirm/reject/move/editMeta 逐条回执包；
 *  拒绝体 = createDomain 树级直投——成功或带码拒绝分支，零信封自包） */
export type KnowledgeEntryActionReceipt =
  | EntryActionReceipt
  | KnowledgeCreateDomainReceipt
