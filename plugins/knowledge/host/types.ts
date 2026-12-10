// host/types.ts —— typert 权界类型公共面（wire DTO 单一出口，spec/task-loop 同型正本）：
// 官方 typert 生成器边界要求 @Remote 方法签名内的 workspace 类型自「public 非 root 子路径」
// 导出（exports['./types']；根出口 '.' 不在 PUBLIC_REMOTE_TYPE_ROOTS 白名单）。本文件仅
// 类型再导出零实现（生成器 staging 以 ./src/types.ts 为取材面，tsc 间 emitDeclarationOnly
// 产 dist/host/types.d.ts）。
export type { KnowledgeCreateDomainReceipt } from './assembly/typert-remotes.js'
