// plugin-bundle.mjs 运行期消费类型声明（self-containment 守卫等 JS 边界导入面——
// 脚本本体为 ESM 无类型，此处只声明被测试树消费的最小导出面）
export interface AuditDistOptions {
  requireDist?: boolean
  exportsPrefixes?: string[]
  allowMissing?: string[]
  allowPrivate?: string[]
}

export declare function walkJs(dir: string): string[]
export declare function auditDist(
  pkgDir: string,
  options?: AuditDistOptions,
): string[]
