// 根 scripts/ 下 .mjs 脚本的类型登记（脚本侧无 .d.ts——按导出形状登记，供 spec 测试面 import 取型）。
declare module '*scripts/plugin-bundle.mjs' {
  /** dist 自含审计（离手门单源——bundle 脚本末尾自跑同一实现）；违规清单逐条字符串 */
  export function auditDist(
    pkgDir: string,
    opts?: { requireDist?: boolean },
  ): string[]
}
