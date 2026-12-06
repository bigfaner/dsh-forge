// profile 模板存活符号（自 apps/host/src/profile/template.ts 原样迁入——host-and-packages-retirement 1.2）：
// apps/ 退役后仍有消费者的两个构建批准面符号落 lib/api 单源。
// template.ts 其余符号随 apps/ 退役，不迁。

/**
 * 构建脚本批准面（fix-20 单源）：pnpm 11 默认拦截依赖安装脚本（ERR_PNPM_IGNORED_BUILDS）
 * ——dsh profile 的 pnpm-workspace.yaml `allowBuilds` 键为消费侧批准面（dsh CLI 转译给
 * pnpm；占位值 `set this to true or false` = 未批准，安装 exit 1）。本表为唯一事实源：
 * 产品 profile 模板（yaml 逐键派生）与 e2e 校准 profile 批准面固化
 * （e2e/support/forge-combo.ts ensureProfileBuildApprovals——dsh CLI 初始化的新 profile
 * 只落占位值，不经过本模板）同源引用；上游运行时闭包换代新增原生包时只翻本表。
 */
export const PROFILE_ALLOW_BUILDS: Readonly<Record<string, boolean>> = {
  '@deepseek-ai/dsh-subprocess-local': true,
  '@google/genai': true,
  koffi: true,
  'node-pty': true,
  protobufjs: true,
}

/** allowBuilds yaml 行形制：简单键裸写、含 / @ 等特殊字符的 scope 键加引号（历史字节形状保持） */
export function allowBuildsYamlLine(pkg: string, allowed: boolean): string {
  return /^[\w-]+$/.test(pkg) ? `  ${pkg}: ${String(allowed)}` : `  '${pkg}': ${String(allowed)}`
}
