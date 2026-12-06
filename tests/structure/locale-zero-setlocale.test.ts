// zh-CN 语言包结构 pin（spec sidebar-official-workspace-browser 任务 9 结构半——Goal 3
// 「零 setLocale」）：`plugins/project/` 源码零 `.setLocale(` 调用引用——语言切换由用户
// 手动完成，插件零代写、零偏好写入（行为半由 plugins/project/ui/locale/zh-cn-behavior.test.ts
// 的 setLocale spy 承载）。读文件法（d36/d42/d43 先例——结构项目零 DOM/零模块装配）。
// 排除项：
// - node_modules（官方 @deepseek-ai/* 包源码自带 setLocale 实现——扫描只及插件自有源码）；
// - *.test.ts / *.test.tsx / fake-client-context.ts（测试树内的 vi.spyOn(setLocale)
//   是断言面本身，非源码引用；「零代写」语义只约束正式源码）。
// 断言形态用 `.setLocale(` 调用点匹配而非裸词 `setLocale`：源码注释中的「零 setLocale」
// 说明文字（ui/index.ts:392、locale/face.ts:4）是纪律留痕，不是引用——裸词匹配会误红。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../')
const PLUGIN_DIR = join(ROOT, 'plugins/project')

/** 递归收集 plugins/project/ 下全部源码文件（排除 node_modules 与测试树内文件）。 */
function collectSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      if (name === 'node_modules') continue
      out.push(...collectSourceFiles(full))
      continue
    }
    if (!/\.(ts|tsx)$/.test(name)) continue
    if (
      /\.(test|spec)\.(ts|tsx)$/.test(name) ||
      name === 'fake-client-context.ts'
    )
      continue
    out.push(full)
  }
  return out
}

describe('plugins/project/ 源码零 setLocale 引用（Goal 3 结构半——零代写）', () => {
  it('全部正式源码文件零 `.setLocale(` 调用点', () => {
    const files = collectSourceFiles(PLUGIN_DIR)
    expect(files.length, '源码文件收集非空（守卫自证在守）').toBeGreaterThan(0)
    const offenders = files.filter((f) =>
      /\.setLocale\s*\(/.test(readFileSync(f, 'utf8')),
    )
    expect(offenders, `发现 setLocale 调用点：${offenders.join(', ')}`).toEqual(
      [],
    )
  })
})

describe('plugins/project/ 源码零 addLanguage/register zh-CN 注册引用（spec sidebar-official-followups 任务 3——注册退役）', () => {
  it('全部正式源码文件零 `.addLanguage(` 调用点（zh-CN 语言注册退役——zh 系激活走内建 zh，文案经 translate wrap 覆盖）', () => {
    const files = collectSourceFiles(PLUGIN_DIR)
    expect(files.length, '源码文件收集非空（守卫自证在守）').toBeGreaterThan(0)
    // 断言形态用 `.addLanguage(` 调用点匹配而非裸词：源码注释中的「addLanguage 注册退役」
    // 说明文字（ui/index.ts locale 正门注、face.ts 头注）是纪律留痕，不是引用——裸词匹配会误红。
    const offenders = files.filter((f) =>
      /\.addLanguage\s*\(/.test(readFileSync(f, 'utf8')),
    )
    expect(
      offenders,
      `发现 addLanguage 调用点：${offenders.join(', ')}`,
    ).toEqual([])
  })
})
