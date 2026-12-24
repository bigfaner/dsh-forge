#!/usr/bin/env node
// 负样例自证（G0 组成部分）—— AC2/AC3/AC4 的机械自证：
//   种植违规样例文件（`_lintneg_*` 前缀，落在真实目录树上以命中 override 文件域）
//   → 分别断言被 oxlint（依赖铁律）/ lint-imports（plugins 只依赖 lib + lib-api 裸根）/ lint-shell-spawn（禁包 cmd 壳 + shell 包装须隐藏窗口）/
//     lint-weak-assertions（测试禁 toBeTruthy / toBeFalsy / toBeDefined 弱断言）/
//     lint-tool-schema（工具须 defineTool + 嵌套 object 开放）/
//     lint-comment-density（注释密度基线三态 + 新路径阈值）/ lint-type-escape（类型逃逸计数）/
//     lint-long-function（超长函数 ≥120 行）/ lint-comment-task-id（注释内任务号与排查编号）
//     拦截（含预期 message）
//   → 清理（finally；下次运行前还会先清扫残留）。
// 对应任务 AC「违规样例文件被 lint 拦截（负样例自证后删除）」的自动化常驻版。
// 令牌 lint（lint-tokens）已随 apps/web 退役（1.8 整件删除），令牌面样例随之移除。
import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// lint-baseline 的负样例经纯函数在临时副本上构造（root 参数注入），真实树零触碰
import { hashFile, runCheck, updateBaseline } from './lint-baseline.mjs'
// lint-git-head 的正负样例在临时 git 仓库上构造（root 参数注入），真树零触碰
import { gitHeadFindings } from './lint-git-head.mjs'
// 样例种在真实工作树：单独运行时先取 lint 链互斥锁，与并发的 lint-all 互斥（bugs ae6f9b0a / d215d295 / 207c69b2）
import { acquireChainLock } from './lint-chain-lock.mjs'
import { scanImports } from './lint-imports.mjs'
import { expertArchiveViolations } from './lint-expert-archives.mjs'
import { scanOptionalServiceAccess } from './lint-optional-service-access.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 由 lint-all 拉起时环境变量已声明锁由父进程持有；单独运行时取锁，超时即抛错退出。
// 释放句柄保存在 let 绑定：链锁自证块临时释放自身锁后须重新取锁（exit 钩子经闭包取最新句柄）。
let releaseChainLock = acquireChainLock(ROOT, 'lint-selftest')
process.on('exit', () => releaseChainLock())

/** 递归清除只读位（临时 git 仓库的对象文件带只读位，Windows 上 rmSync 删只读文件报 EPERM） */
function clearReadOnly(dir) {
  let entries
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const name of entries) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) clearReadOnly(p)
    else {
      try {
        chmodSync(p, 0o666)
      } catch {
        // 已可写或不存在的文件——忽略
      }
    }
  }
}

/** 超长函数夹具程序化生成：函数体 lineCount-2 行赋值语句，声明行到结束行恰为 lineCount 行 */
function genLongFnSource(lineCount) {
  const body = []
  for (let i = 0; i < lineCount - 2; i++) body.push(`  const v${i} = ${i}`)
  return `export const gen = () => {\n${body.join('\n')}\n}\n`
}

// ox：期望 oxlint 拦截的 message 片段；imp：期望 lint-imports 拦截的 message 片段
const FIXTURES = [
  {
    // plugins 只依赖 lib 铁律：plugins/* import 非 lib-* 的 @dsh-forge/* 即违规
    path: 'plugins/forge/host/_lintneg_plugins_to_core.ts',
    code: `import { coreSvc } from '@dsh-forge/core'\nexport const v = coreSvc\n`,
    imp: ['plugins 只依赖 lib'],
  },
  {
    // 注释剥离盲区（stripComments bug）：行注释里出现 /* 不得误开块注释吞掉后面的违规 import
    path: 'plugins/forge/host/_lintneg_comment_fake_block_opener.ts',
    code: `// 说明（/* 这里是行注释里的字面星号，不是块注释开头）\nimport { coreSvc } from '@dsh-forge/core'\nexport const v = coreSvc\n`,
    imp: ['plugins 只依赖 lib'],
  },
  {
    // lib-api 裸根禁令：plugins/* import @dsh-forge/lib-api 裸根（无子路径）即违规，只许 lib-api/<域>
    path: 'plugins/forge/host/_lintneg_lib_api_bare_root.ts',
    code: `import { api } from '@dsh-forge/lib-api'\nexport const v = api\n`,
    imp: ['lib-api 裸根'],
  },
  {
    // lib-api 裸根禁令零空白形态：`export { x } from'@dsh-forge/lib-api'`（合法 JS，无空白）
    path: 'plugins/forge/host/_lintneg_lib_api_bare_root_zero_space.ts',
    code: `export { api } from'@dsh-forge/lib-api'\nexport const v = api\n`,
    imp: ['lib-api 裸根'],
  },
  {
    // 禁包 cmd 壳：spawn/exec 族首实参为 cmd.exe 并经 /c 执行即违规
    path: 'plugins/forge/host/_lintneg_cmd_shell_wrap.ts',
    code: `import { spawnSync } from 'node:child_process'\nexport const r = () => spawnSync('cmd.exe', ['/d', '/s', '/c', 'dir'], { stdio: 'ignore' })\n`, // shell-spawn-exempt: shell-spawn-lint 负样例夹具 // platform-exempt: shell-spawn 负样例夹具字面
    shell: ['禁包 cmd 壳'], // platform-exempt: shell-spawn 负样例断言文案
  },
  {
    // shell 包装须隐藏窗口：调用的 shell 选项取非 false 值而同一实参区无 windowsHide: true 即违规
    path: 'plugins/forge/host/_lintneg_shell_no_hide.ts',
    code: `import { spawnSync } from 'node:child_process'\nexport const r = () => spawnSync('pnpm', ['build'], { cwd: '.', stdio: 'inherit', shell: true })\n`,
    shell: ['shell 包装须隐藏窗口'],
  },
  {
    // 正样例：行尾 shell-spawn-exempt 豁免（无等价非壳形态时使用——理由就地写明）
    path: 'plugins/forge/host/_lintpos_shell_exempt.ts',
    code: `import { spawnSync } from 'node:child_process'\nexport const r = () => spawnSync('cmd.exe', ['/d', '/s', '/c', 'chcp 65001>nul'], { stdio: 'ignore', windowsHide: true }) // shell-spawn-exempt: chcp 设控制台代码页，无等价非壳形态\n`, // platform-exempt: shell-spawn 正样例夹具字面
    shellExempt: true,
  },
  {
    // 子进程启动须隐藏窗口：exec/execSync 自带 cmd 壳，实参区无 windowsHide: true 即违规（规则 1、2 均不覆盖的形态）
    path: 'plugins/forge/host/_lintneg_child_no_hide.ts',
    code: `import { execSync } from 'node:child_process'\nexport const r = () => execSync('git status', { encoding: 'utf8' })\n`,
    shell: ['子进程启动须隐藏窗口'],
  },
  {
    // 子进程启动须隐藏窗口：as 改名的导入同样受约束（无壳形态也不得裸启控制台程序）
    path: 'plugins/forge/host/_lintneg_child_alias_no_hide.ts',
    code: `import { execFile as run } from 'node:child_process'\nexport const r = () => run('git', ['--version'], { encoding: 'utf8' }, () => {})\n`,
    shell: ['子进程启动须隐藏窗口'],
  },
  {
    // 正样例：child_process 调用带 windowsHide: true 即放行（无需豁免注释）
    path: 'plugins/forge/host/_lintpos_child_hide.ts',
    code: `import { execFileSync } from 'node:child_process'\nexport const r = () => execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true })\n`,
    hidePass: true,
  },
  {
    // 子进程启动须隐藏窗口：默认导入后的成员调用同样受约束（规则 3 原先只认具名导入）
    path: 'plugins/forge/host/_lintneg_child_default_import_no_hide.ts',
    code: `import childProcess from 'node:child_process'\nexport const r = () => childProcess.spawn('git', ['--version'], { stdio: 'pipe' })\n`,
    shell: ['子进程启动须隐藏窗口'],
  },
  {
    // 禁 detached 子进程：即便带 windowsHide，detached 仍让子进程脱离父控制台
    path: 'plugins/forge/host/_lintneg_child_detached.ts',
    code: `import * as cp from 'node:child_process'\nexport const r = () => cp.spawn('node', ['x.mjs'], { windowsHide: true, detached: true, stdio: 'ignore' })\n`,
    shell: ['禁 detached 子进程'],
  },
  {
    // 正样例：命名空间导入的成员调用带 windowsHide: true、不带 detached 即放行
    path: 'plugins/forge/host/_lintpos_child_namespace_hide.ts',
    code: `import * as cp from 'node:child_process'\nexport const r = () => cp.execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true })\n`,
    hidePass: true,
  },
  {
    // platform-lint 规则 1 负样例：win32 判分支外字符串中的平台专有命令字面
    path: 'scripts/_lintneg_platform_cmd_literal.mjs',
    code: `export const tool = 'taskkill'\n`, // platform-exempt: lint-platform 负样例夹具字面
    platform: ['平台专有命令字面'],
  },
  {
    // platform-lint 规则 2 负样例：win32 判分支外的大小写归一调用
    path: 'scripts/_lintneg_platform_case_norm.mjs',
    code: `export const ext = name.toLowerCase()\n`, // platform-exempt: lint-platform 负样例夹具字面
    platform: ['路径大小写归一'],
  },
  {
    // platform-lint 规则 3 负样例：反斜杠分隔的路径字面（本规则不看分支）
    path: 'scripts/_lintneg_platform_backslash_path.mjs',
    code: `export const p = 'C:\\\\Users\\\\me'\n`, // platform-exempt: lint-platform 负样例夹具字面
    platform: ['反斜杠分隔的路径字面'],
  },
  {
    // platform-lint 正样例：win32 判分支内（if 块形态）的命令字面放行
    path: 'scripts/_lintpos_platform_if_block.mjs',
    code: `if (process.platform === 'win32') {\n  run('taskkill')\n}\n`, // platform-exempt: lint-platform 正样例夹具字面
    platformClean: true,
  },
  {
    // platform-lint 正样例：三元 win32 支内的命令字面放行
    path: 'scripts/_lintpos_platform_ternary.mjs',
    code: `const shell = process.platform === 'win32' ? 'powershell' : 'sh'\n`, // platform-exempt: lint-platform 正样例夹具字面
    platformClean: true,
  },
  {
    // platform-lint 正样例：shebang + 其后字符串含斜杠 + win32 分支内大小写归一。
    // 扫描器曾把 shebang 行当普通代码、首个 `/` 误作正则起点，漂移后把分支内调用误报为分支外。
    // 夹具内的大小写归一调用经插值拼出（本文件自身也受 platform-lint 扫描，且不得靠行尾豁免放行——
    // 那样样例就证明不了扫描器已修）。
    path: 'scripts/_lintpos_platform_shebang_slash_string.mjs',
    code: `#!/usr/bin/env node\nimport { sep } from 'node:path'\nconst posix = '/'\nexport const norm = (p) => {\n  const unified = p.split(sep).join(posix)\n  if (process.platform === 'win32') {\n    return unified.to${''}LowerCase()\n  }\n  return unified\n}\n`,
    platformClean: true,
  },
  {
    // platform-lint 负样例（对照）：同 shebang + 含斜杠字符串形态，但大小写归一在分支外——仍须报红
    path: 'scripts/_lintneg_platform_shebang_slash_string_outside.mjs',
    code: `#!/usr/bin/env node\nimport { sep } from 'node:path'\nconst posix = '/'\nexport const norm = (p) => p.split(sep).join(posix).to${''}LowerCase()\n`,
    platform: ['路径大小写归一'],
  },
  {
    // platform-lint 正样例：行尾豁免注释生效放行
    path: 'scripts/_lintpos_platform_exempt.mjs',
    code: `export const tool = 'icacls' // platform-exempt: 正样例——行尾豁免放行\n`, // platform-exempt: lint-platform 正样例夹具字面
    platformClean: true,
  },
  {
    // tool-schema 规则 1 负样例：name/output/execute 三件套工具对象字面量未经 defineTool 包裹
    // （schema 嵌套行开放，保证只有规则 1 命中——归因面单一）
    path: 'plugins/forge/host/_lintneg_tool_schema_r1.ts',
    code: `export const t = {\n  name: 'neg-tool-schema-r1',\n  output: { schema: { type: 'object', properties: { row: { type: 'object', additionalProperties: true, properties: {} } } }, render: () => '' },\n  execute: async () => ({}),\n}\n`,
    toolSchema: ['rule1:'],
  },
  {
    // tool-schema 规则 2 负样例：defineTool 包裹（带 import，不真实解析——lint 只走 AST）
    // 且嵌套行对象显式 additionalProperties: false（顶层严格、嵌套开放的方言约定：嵌套必须 true）
    path: 'plugins/forge/host/_lintneg_tool_schema_r2.ts',
    code: `import { defineTool } from '@deepseek-ai/dsh-tools'\nexport const t = defineTool({\n  name: 'neg-tool-schema-r2',\n  output: { schema: { type: 'object', additionalProperties: false, properties: { row: { type: 'object', additionalProperties: false, properties: {} } } }, render: () => '' },\n  execute: async () => ({}),\n})\n`,
    toolSchema: ['rule2:'],
  },
  {
    // tool-schema 负样例：嵌套 type:'object' 缺 additionalProperties: true 仍报（顶层豁免不外溢）
    path: 'plugins/forge/host/_lintneg_schema_nested_closed.ts',
    code: `export const t = defineTool({ name: 'neg', output: { schema: { type: 'object', properties: { row: { type: 'object' } } } }, execute: async () => ({}) })\n`,
    toolSchema: ['additionalProperties: true'],
  },
  {
    // tool-schema 正样例：顶层 oneOf 分支根 additionalProperties: false 合法（顶层严格、嵌套开放）不报
    path: 'plugins/forge/host/_lintpos_schema_top_closed.ts',
    code: `export const t = defineTool({ name: 'pos', output: { schema: { oneOf: [{ type: 'object', additionalProperties: false, properties: { row: { type: 'object', additionalProperties: true, properties: {} } } }] } }, execute: async () => ({}) })\n`,
    toolSchemaClean: true,
  },
  {
    // tool-schema 正样例的跨文件被调方：导出返回 schema 字面量的函数（供下一则样例导入调用）
    path: 'plugins/forge/host/_lintpos_schema_props_fn.ts',
    code: `export function posProps() {\n  return { id: { type: 'string', required: true }, row: { type: 'object', additionalProperties: true } } as const\n}\n`,
  },
  {
    // tool-schema 正样例：output.schema 的 properties 由「跨文件导入的函数调用」给出——
    // 调用点的符号是导入别名，须解析到别名指向的函数声明再跟随其 return（否则误报「无法跟随」）
    path: 'plugins/forge/host/_lintpos_schema_crossfile_call.ts',
    code: `import { defineTool } from '@deepseek-ai/dsh-tools'\nimport { posProps } from './_lintpos_schema_props_fn.js'\nexport const t = defineTool({ name: 'pos-crossfile', output: { schema: { type: 'object', additionalProperties: false, properties: posProps() } }, render: () => '', execute: async () => ({}) })\n`,
    toolSchemaClean: true,
  },
  // —— 测试弱断言面（lint-weak-assertions）——
  {
    // 负样例：多行 expect + .resolves 形态的 toBeTruthy（按 matcher 名匹配，不依赖 expect 形态）
    path: 'plugins/forge/tests/_lintneg_weak_truthy.test.ts',
    code: `import { expect, it } from 'vitest'
it('neg', async () => {
  expect(
    await Promise.resolve({ ok: true }),
  ).resolves.to${''}BeTruthy()
})
`,
    weak: 1,
  },
  {
    // 负样例：.not.toBeDefined() 与 toBeFalsy（.tsx 测试文件同受约束）
    path: 'plugins/forge/tests/_lintneg_weak_defined_falsy.test.tsx',
    code: `import { expect, it } from 'vitest'
it('neg', () => {
  const row = { id: 1 }
  expect(row.missing).not.to${''}BeDefined()
  expect(row.id).to${''}BeFalsy()
})
`,
    weak: 2,
  },
  {
    // 正样例：对值的精确断言放行
    path: 'plugins/forge/tests/_lintpos_weak_precise.test.ts',
    code: `import { expect, it } from 'vitest'
it('pos', () => {
  const row = { id: 1, tag: undefined, items: [1, 2] }
  expect(row.id === 1).toBe(true)
  expect(row.tag).toBe(undefined)
  expect(row.items).toHaveLength(2)
  expect(row).toStrictEqual({ id: 1, tag: undefined, items: [1, 2] })
})
`,
    weakClean: true,
  },
  {
    // 正样例：注释与字符串里提及弱 matcher 不算调用；行尾豁免放行（理由就地写明）
    path: 'plugins/forge/tests/_lintpos_weak_exempt.test.ts',
    code: `import { expect, it } from 'vitest'
it('pos', () => {
  // 文档性提及：expect(x).to${''}BeTruthy() 属弱断言
  const mentioned = ['to', 'BeDefined'].join('')
  expect(mentioned).toBe('toBeDefined')
  expect(Boolean(process.env.HOME)).to${''}BeTruthy() // weak-assertions-exempt: selftest 正样例——行尾豁免放行
})
`,
    weakClean: true,
  },
  // —— 注释密度面（lint-comment-density）夹具：注释行计数手工核定（基线登记见自证块）——
  {
    // 负样例：基线登记 2、实际 3 行 → 超基线报红
    path: 'plugins/forge/host/_lintneg_comment_over.ts',
    code: `// c1\n// c2\n// c3\nexport const a = 1\n`,
  },
  {
    // 正样例：基线登记与实际等值 → 放行
    path: 'plugins/forge/host/_lintpos_comment_equal.ts',
    code: `// e1\nexport const b = 2\n`,
  },
  {
    // 负样例：基线登记 2、实际 1 行 → 提示下调（只减不增）
    path: 'plugins/forge/host/_lintneg_comment_down.ts',
    code: `// d1\nexport const c = 3\n`,
  },
  {
    // 负样例：基线登记 1、实际 0 行 → 提示删条目（缩空即删）
    path: 'plugins/forge/host/_lintneg_comment_zero.ts',
    code: `export const d = 4\n`,
  },
  {
    // 负样例：不在基线的新路径，注释行超 max(1, 非空行的 5%) → 报红；
    // movedSplit 放行轮里对同文件断言不再报红
    path: 'plugins/forge/host/_lintneg_comment_newpath.ts',
    code: `// n1\n// n2\n// n3\nexport const e = 5\n`,
  },
  // —— 类型逃逸面（lint-type-escape）夹具 ——
  {
    // 负样例：any 系（: any / as any）与 unknown 系（: unknown / unknown[] / as unknown as X）
    // 各命中一处、as unknown as X 只计一次 → 共 5 处（基线登记 4）
    path: 'plugins/forge/host/_lintneg_type_escape_words.ts',
    code: `export const a: any = 1\nexport const b = x as any\nexport const c: unknown = 1\nexport const d: unknown[] = []\nexport const e = y as unknown as string\n`,
  },
  {
    // 正样例：测试文件带理由的 @ts-expect-error（单独成行写在代码上一行）放行
    path: 'plugins/forge/host/_lintpos_type_escape_test_reason.test.ts',
    code: `// @ts-expect-error 断言此处应当编译报错\nconst bad: string = 1\nexport {}\n`,
  },
  {
    // 负样例：测试文件无理由的 @ts-expect-error 计入
    path: 'plugins/forge/host/_lintneg_type_escape_test_noreason.test.ts',
    code: `// @ts-expect-error\nconst bad: string = 1\nexport {}\n`,
  },
  {
    // 负样例：源码文件的 @ts-expect-error（即便带理由）计入
    path: 'plugins/forge/host/_lintneg_type_escape_src_directive.ts',
    code: `// @ts-expect-error 源码文件禁止\nconst bad: string = 1\nexport {}\n`,
  },
  {
    // 正样例：同形词（many/company）/对象键（any:）/T extends object/字符串内提及/expect.any( 均不计
    path: 'plugins/forge/host/_lintpos_type_escape_shapes.ts',
    code: `export const many = 1\nexport const obj = { any: 1, company: 2 }\nexport function f<T extends object>(x: T) {\n  return x\n}\nconst s = 'any unknown here'\nexport const m = expect.any(Number)\n`,
  },
  {
    // 负样例（原正样例翻转，台账 97f11388）：stripForScan 曾把 /'/ 的引号当字符串起点
    // 吞掉其后文本致 any 不被计数；AST 掩码修复后其后 as any 计入
    path: 'plugins/forge/host/_lintneg_type_escape_regex_boundary.ts',
    code: `export const re = /'/
const swallowed = x as any
export const u = re
`,
  },
  {
    // 负样例：正则字面量之后的源码 @ts-expect-error 指令计入（directiveHits 改用真实注释区间）
    path: 'plugins/forge/host/_lintneg_type_escape_regex_directive.ts',
    code: `export const re = /'/
// @ts-expect-error 源码文件禁止
const bad: string = 1
export {}
`,
  },
  {
    // 负样例：模板插值内的逃逸（${v as any}）计入——AST 字面量掩码保留插值表达式代码
    path: 'plugins/forge/host/_lintneg_type_escape_template_interp.ts',
    code: `export const v = 1
export const s = \`\${v as any}\`
`,
  },
  // —— as never / <never> 面（M13b 2.2）夹具 ——
  {
    // 负样例：as never 五个体位各计一处——赋值位、实参位、返回位、泛型调用实参位、回调体位
    path: 'plugins/forge/host/_lintneg_type_escape_as_never_positions.ts',
    code: `export const take = (v: string) => v
export const wrap = <T,>(v: T) => v
export const a = v1 as never
export const b = take(v2 as never)
export function r() {
  return v3 as never
}
export const c = wrap<string>(v4 as never)
export const d = [v5].map((x) => x as never)
`,
  },
  {
    // 负样例：<never>x 尖括号断言与 as never 同罪
    path: 'plugins/forge/host/_lintneg_type_escape_angle_never.ts',
    code: `export const angle = <never>v1\n`,
  },
  {
    // 负样例：模板插值内的 as never 计入——AST 字面量掩码保留插值表达式代码
    path: 'plugins/forge/host/_lintneg_type_escape_template_as_never.ts',
    code: `export const v = 1
export const s = \`\${v as never}\`
`,
  },
  {
    // 负样例：源码文件带 @ts-expect-error 的 as never——指令不豁免同处 as never（指令与断言各计一处）
    path: 'plugins/forge/host/_lintneg_type_escape_src_directive_as_never.ts',
    code: `// @ts-expect-error 源码文件禁止\nconst bad = v as never\nexport {}\n`,
  },
  {
    // 负样例：tests/** 扫描根内的 as never（扩根后计入）
    path: 'tests/_lintneg_type_escape_as_never.test.ts',
    code: `const v = { x: 1 }\nexport const t = v.x as never\n`,
  },
  {
    // 负样例：e2e/support 扫描根内的 as never（非 tests 测试域，同样计入）
    path: 'e2e/support/_lintneg_type_escape_as_never.ts',
    code: `const v = { x: 1 }\nexport const t = v.x as never\n`,
  },
  {
    // 正样例：注释与字符串内提及、同形词（nevertype / as nevermind）、never 类型位合法用法
    // （: never 返回、never[]、assertNever 形参）均不计
    path: 'plugins/forge/host/_lintpos_type_escape_never_legal.ts',
    code: `// as never 与 <never>x 在注释里提及不计
export const mentioned = 'as never here'
export const nevertype = 1
export const w = x as nevermind
export function fatal(): never {
  throw new Error('x')
}
export const nothing: never[] = []
export function assertNever(v: never) {}
`,
  },
  {
    // 正样例（扩根不外溢）：tests/ 根下 150 行函数——超长函数 lint 不扫该根，零新增红
    path: 'tests/_lintpos_longfn_tests_root.ts',
    code: genLongFnSource(150),
  },
  {
    // 正样例（扩根不外溢）：e2e/support 下 150 行函数——超长函数 lint 不扫该根，零新增红
    path: 'e2e/support/_lintpos_longfn_e2e_root.ts',
    code: genLongFnSource(150),
  },
  {
    // 正样例（扩根不外溢）：tests/ 根下注释密集文件——注释密度 lint 不扫该根，零新增红
    path: 'tests/_lintpos_comment_heavy_tests_root.ts',
    code: `// c1\n// c2\n// c3\n// c4\n// c5\nexport const a = 1\n`,
  },
  {
    // 正样例（扩根不外溢）：e2e/support 下注释密集文件——注释密度 lint 不扫该根，零新增红
    path: 'e2e/support/_lintpos_comment_heavy_e2e_root.ts',
    code: `// c1\n// c2\n// c3\n// c4\n// c5\nexport const a = 1\n`,
  },
  // —— 注释任务号面（lint-comment-task-id）夹具 ——
  {
    // 负样例：注释含任务 local_id（code 经插值拼出编号——本文件自身也受该 lint 扫描，
    // 源文本里不得出现字面编号）
    path: 'plugins/forge/host/_lintneg_taskid_localid.ts',
    code: `// 处置见 disc-${''}5\nexport const a = 1\n`,
    taskId: ['[task-id-lint]'],
  },
  {
    // 负样例：排查编号 N-x 与台账编号（上下文词 + 8 位十六进制）
    path: 'plugins/forge/host/_lintneg_taskid_ledger.ts',
    code: `/* 方案 N-${''}1，台账 0f71bf6b */\nexport const b = 2\n`,
    taskId: ['[task-id-lint]'],
  },
  {
    // 正样例：字符串里的 local_id 数据字面量与无编号注释均不报
    path: 'plugins/forge/host/_lintpos_taskid_clean.ts',
    code: `// 处置按既有语义\nexport const localId = 'disc-${''}2'\n`,
    taskIdClean: true,
  },
  {
    // 负样例（R10 补面）：仓库根级受管文件里的编号注释同样被报——扫描面此前只列目录，
    // 根级 vitest.config.ts 两处编号漏检（样例编号经插值拼出）
    path: '_lintneg_taskid_root_level.ts',
    code: `// 处置见 disc-${''}9\nexport const a = 1\n`,
    taskId: ['[task-id-lint]'],
  },
  // —— 超长函数面（lint-long-function）夹具：函数体由 genLongFnSource 程序化生成 ——
  {
    // 正样例：119 行函数不报（阈值 ≥120 才计）
    path: 'plugins/forge/host/_lintpos_longfn_119.ts',
    code: genLongFnSource(119),
  },
  {
    // 负样例：120 行函数报红
    path: 'plugins/forge/host/_lintneg_longfn_120.ts',
    code: genLongFnSource(120),
  },
  {
    // 正样例：测试文件不在超长函数扫描面（130 行函数放行）
    path: 'plugins/forge/host/_lintpos_longfn_test.test.ts',
    code: genLongFnSource(130),
  },
  {
    // 正样例：上游复制子树（PROVENANCE.md 复制清单 skeleton/、input/）不在扫描面
    path: 'plugins/super-composer/ui/official-input/skeleton/_lintpos_longfn_excluded.ts',
    code: genLongFnSource(130),
  },
  // —— workbench 目录级 import 边界（lint-imports）夹具：全部只落临时根，真实树零触碰 ——
  // imp = 期望命中；impNot = 期望不含（正样例与目标件零违规）。
  {
    path: 'plugins/forge/ui/workbench/rpc.ts',
    code: `export const rpc = {}\n`,
    impNot: ['[import-lint]'],
  },
  {
    path: 'plugins/forge/ui/workbench/skeleton/slots.ts',
    code: `export interface WorkbenchSlots { main: string }\n`,
    impNot: ['[import-lint]'],
  },
  {
    path: 'plugins/forge/ui/workbench/page/WorkbenchPage.tsx',
    code: `export const WorkbenchPage = {}\n`,
    impNot: ['[import-lint]'],
  },
  {
    // W1 窗口宽度禁引：裸形态
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_window_bare.ts',
    code: `export const w = window.innerWidth\n`,
    imp: ['禁引窗口宽度'],
  },
  {
    // W2 窗口宽度禁引：可选链形态（pin-3 形态自证：可选链不得绕过整轮）
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_window_optional_chain.ts',
    code: `export const w = window?.innerWidth\n`,
    imp: ['禁引窗口宽度'],
  },
  {
    // W3 窗口尺寸监听：resize 监听
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_window_resize.ts',
    code: `window.addEventListener('resize', () => {})\n`,
    imp: ['禁引窗口宽度'],
  },
  {
    // W4 atomic 禁引数据通道
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_atomic_rpc.ts',
    code: `import { rpc } from '../rpc'\nexport const v = rpc\n`,
    imp: ['atomic/ 禁引'],
  },
  {
    // W5 atomic 禁引其他插件
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_atomic_plugin.ts',
    code: `import { svc } from '@dsh-forge/task-loop'\nexport const v = svc\n`,
    imp: ['atomic/ 禁引'],
  },
  {
    // W6 atomic 禁引 page（目标名先行生效）
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_atomic_page.ts',
    code: `import { Page } from '../page/Page'\nexport const v = Page\n`,
    imp: ['atomic/ 禁引'],
  },
  {
    // W7 layout 禁引业务目录（目标名先行生效）
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_business.ts',
    code: `import { Biz } from '../business/Biz'\nexport const v = Biz\n`,
    imp: ['layout/ 禁引'],
  },
  {
    // W8 layout 值导入 slots 即违规（仅 import type 放行）
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_slots_value.ts',
    code: `import { slots } from '../skeleton/slots'\nexport const v = slots\n`,
    imp: ['layout/ 禁引'],
  },
  {
    // W9 skeleton 禁引 layout
    path: 'plugins/forge/ui/workbench/skeleton/_lintneg_wb_skeleton_layout.ts',
    code: `import { Frame } from '../layout/Frame'\nexport const v = Frame\n`,
    imp: ['skeleton/ 禁引'],
  },
  {
    // W10 page/ 被 layout 引用即违规（page 不得被 atomic/layout/业务引用）
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_refs_page.ts',
    code: `import { Page } from '../page/WorkbenchPage'\nexport const v = Page\n`,
    imp: ['page/ 只可被', 'layout/ 禁引'],
  },
  {
    // W11 skeleton 非 entry 文件引 page 即违规（例外只给根组件 entry.tsx）
    path: 'plugins/forge/ui/workbench/skeleton/_lintneg_wb_skeleton_other_refs_page.tsx',
    code: `import { WorkbenchPage } from '../page/WorkbenchPage'\nexport const v = WorkbenchPage\n`,
    imp: ['skeleton/ 禁引'],
  },
  {
    // W12 layout 值导入 skeleton 非 slots 文件即违规（只放行 import type 引 slots）
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_skeleton_value.ts',
    code: `import { register } from '../skeleton/register'\nexport const v = register\n`,
    imp: ['layout/ 禁引'],
  },
  {
    // W12b 同上，带 .js 扩展名（真实源码形态）
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_slots_value_js.ts',
    code: `import { WORKBENCH_SLOT_KEYS } from '../skeleton/slots.js'\nexport const v = WORKBENCH_SLOT_KEYS\n`,
    imp: ['layout/ 禁引'],
  },
  {
    // W13 业务目录名先行入禁令：blocks / views / session 出现即受约束
    path: 'plugins/forge/ui/workbench/atomic/_lintneg_wb_atomic_blocks.ts',
    code: `import { Block } from '../blocks/Block'\nexport const v = Block\n`,
    imp: ['atomic/ 禁引'],
  },
  {
    path: 'plugins/forge/ui/workbench/skeleton/_lintneg_wb_skeleton_views.ts',
    code: `import { View } from '../views/View'\nexport const v = View\n`,
    imp: ['skeleton/ 禁引'],
  },
  {
    path: 'plugins/forge/ui/workbench/layout/_lintneg_wb_layout_session.ts',
    code: `import { Session } from '../session/Session'\nexport const v = Session\n`,
    imp: ['layout/ 禁引'],
  },
  {
    // W14 业务目录自身禁令：blocks 禁引 page
    path: 'plugins/forge/ui/workbench/blocks/_lintneg_wb_blocks_page.ts',
    code: `import { Page } from '../page/WorkbenchPage'\nexport const v = Page\n`,
    imp: ['业务目录（blocks/ views/ session/）禁引'],
  },
  {
    // W15 业务目录自身禁令：views 禁引 skeleton
    path: 'plugins/forge/ui/workbench/views/_lintneg_wb_views_skeleton.ts',
    code: `import { slots } from '../skeleton/slots'\nexport const v = slots\n`,
    imp: ['业务目录（blocks/ views/ session/）禁引'],
  },
  {
    // W16 业务目录自身禁令：session 禁引数据通道 rpc*
    path: 'plugins/forge/ui/workbench/session/_lintneg_wb_session_rpc.ts',
    code: `import { rpc } from '../rpc-core'\nexport const v = rpc\n`,
    imp: ['业务目录（blocks/ views/ session/）禁引'],
  },
  {
    // W17 业务目录自身禁令：blocks 禁引其他插件
    path: 'plugins/forge/ui/workbench/blocks/_lintneg_wb_blocks_plugin.ts',
    code: `import { svc } from '@dsh-forge/task-loop'\nexport const v = svc\n`,
    imp: ['业务目录（blocks/ views/ session/）禁引'],
  },
  {
    // W18 detail/ 自身禁令：禁引业务目录（只收属性与回调）
    path: 'plugins/forge/ui/workbench/detail/_lintneg_wb_detail_blocks.tsx',
    code: `import { Block } from '../blocks/Block'\nexport const v = Block\n`,
    imp: ['detail/ 禁引业务目录'],
  },
  {
    // P4 正样例：业务目录引 atomic 放行（原子件是业务组件的合法拼装件）
    path: 'plugins/forge/ui/workbench/blocks/_lintpos_wb_blocks_atomic.ts',
    code: `import { CardHeader } from '../atomic/CardHeader'\nexport const v = CardHeader\n`,
    impNot: ['[import-lint]'],
  },
  {
    // P5 正样例：业务目录引 detail 放行（禁令只单向：detail 禁引业务目录）
    path: 'plugins/forge/ui/workbench/blocks/_lintpos_wb_blocks_detail.ts',
    code: `import { RoadmapDetail } from '../detail/RoadmapDetail'\nexport const v = RoadmapDetail\n`,
    impNot: ['[import-lint]'],
  },
  {
    // P6 正样例：detail 引 atomic 与官方件放行
    path: 'plugins/forge/ui/workbench/detail/_lintpos_wb_detail_atomic.tsx',
    code: `import { CardHeader } from '../atomic/CardHeader'\nexport const v = CardHeader\n`,
    impNot: ['[import-lint]'],
  },
  {
    // P1 正样例：layout 的 import type 引 slots 放行
    path: 'plugins/forge/ui/workbench/layout/_lintpos_wb_layout_slots_type.ts',
    code: `import type { WorkbenchSlots } from '../skeleton/slots'\nexport type Use = (s: WorkbenchSlots) => void\n`,
    impNot: ['[import-lint]'],
  },
  {
    // P2 正样例：skeleton 根组件 entry.tsx 引 page 放行（真实路径钉死例外）
    path: 'plugins/forge/ui/workbench/skeleton/entry.tsx',
    code: `import { WorkbenchPage } from '../page/WorkbenchPage'\nexport const Root = WorkbenchPage\n`,
    impNot: ['[import-lint]'],
  },
  {
    // P3 正样例：注释提及窗口宽度/matchMedia 不命中（注释剥离生效）
    path: 'plugins/forge/ui/workbench/atomic/_lintpos_wb_window_mention.ts',
    code: `// 排布不读 window.innerWidth，也不调 matchMedia\nexport const ok = 1\n`,
    impNot: ['[import-lint]'],
  },
  // —— 可选 cordis 服务裸读禁令（lint-optional-service-access）夹具：只落临时根 ——
  // optsvc = 期望命中；optsvcNot = 期望不含（正样例）。
  {
    path: 'plugins/demo/host/_lintneg_optsvc_bare.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    desktopWorkbenches?: { register: unknown } | undefined\n  }\n}\nexport const read = (ctx: { desktopWorkbenches?: unknown }): unknown => ctx.desktopWorkbenches\n`,
    optsvc: ['禁止裸属性访问'],
  },
  {
    path: 'plugins/demo/host/_lintneg_optsvc_optional_chain.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    desktopWorkbenches?: { register: unknown } | undefined\n  }\n}\nexport const read = (ctx: { desktopWorkbenches?: { register: unknown } }): unknown => ctx.desktopWorkbenches?.register\n`,
    optsvc: ['禁止裸属性访问'],
  },
  {
    path: 'plugins/demo/host/_lintneg_optsvc_destructure.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    desktopWorkbenches?: { register: unknown } | undefined\n  }\n}\nexport const read = (ctx: { desktopWorkbenches?: unknown }): unknown => {\n  const { desktopWorkbenches } = ctx\n  return desktopWorkbenches\n}\n`,
    optsvc: ['禁止裸属性访问'],
  },
  {
    // 跨文件：声明在 types.ts，裸读在另一个文件
    path: 'plugins/demo/host/_lintneg_optsvc_cross_file.ts',
    code: `export const read = (ctx: { sessions?: unknown }): unknown => ctx.sessions\n`,
    optsvc: ['服务 sessions'],
  },
  {
    path: 'plugins/demo/host/types.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    readonly sessions?: unknown | undefined\n  }\n}\nexport {}\n`,
    optsvcNot: ['[optional-service-lint]'],
  },
  {
    // 正样例：reflect.get 现查放行
    path: 'plugins/demo/host/_lintpos_optsvc_reflect.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    desktopWorkbenches?: { register: unknown } | undefined\n  }\n}\nexport const read = (ctx: { reflect: { get: (name: string) => unknown } }): unknown => ctx.reflect.get('desktopWorkbenches')\n`,
    optsvcNot: ['[optional-service-lint]'],
  },
  {
    // 正样例：必需成员（无 ?）裸读放行——它走 inject 名单
    path: 'plugins/demo/host/_lintpos_optsvc_required.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    requiredThing: unknown\n  }\n}\nexport const read = (ctx: { requiredThing: unknown }): unknown => ctx.requiredThing\n`,
    optsvcNot: ['[optional-service-lint]'],
  },
  {
    // 正样例：测试文件不在扫描面
    path: 'plugins/demo/host/_lintpos_optsvc_in_test.test.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    desktopWorkbenches?: { register: unknown } | undefined\n  }\n}\nexport const read = (ctx: { desktopWorkbenches?: unknown }): unknown => ctx.desktopWorkbenches\n`,
    optsvcNot: ['[optional-service-lint]'],
  },
  {
    // 正样例：运行期 ctx.inject 声明了该服务的注入边，子 fiber 内裸读合法
    path: 'plugins/demo/host/_lintpos_optsvc_injected.ts',
    code: `declare module '@deepseek-ai/cordis' {\n  interface Context {\n    transport?: unknown | undefined\n  }\n}\nexport const plugin = {\n  inject: [] as string[],\n  apply: (ctx: { inject: (deps: string[], cb: (scoped: { transport?: unknown }) => void) => void }): void => {\n    ctx.inject(['transport'], (scoped) => scoped.transport)\n  },\n}\n`,
    optsvcNot: ['[optional-service-lint]'],
  },
]

function sweep() {
  // 清扫可能的历史残留（前缀约定；.gitignore 亦兜底——含正样例 _lintpos_ 前缀）
  // 遍历根 = 仓库根级文件 + scripts/ + plugins/ + tests/ + e2e/（M13b 2.2 扩根后样例也种在 tests/、e2e/ 下）
  for (const name of readdirSync(ROOT)) {
    const p = join(ROOT, name)
    if (
      statSync(p).isFile() &&
      (name.startsWith('_lintneg_') || name.startsWith('_lintpos_'))
    )
      rmSync(p, { force: true })
  }
  for (const base of ['scripts', 'plugins', 'tests', 'e2e']) {
    const root = join(ROOT, base)
    if (!existsSync(root)) continue
    const stack = [root]
    while (stack.length > 0) {
      const dir = stack.pop()
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) stack.push(p)
        else if (name.startsWith('_lintneg_') || name.startsWith('_lintpos_'))
          rmSync(p, { force: true })
      }
    }
  }
}

function runNode(script, args = []) {
  return spawnSync(process.execPath, [join(ROOT, script), ...args], {
    cwd: ROOT,
    // 自证进程自身持锁（或由 lint-all 父进程持锁），子步骤声明不重复取锁
    env: { ...process.env, LINT_CHAIN_LOCK_HELD: '1' },
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  })
}

function runOxlint(paths) {
  // 经 oxlint 包 JS bin 直启（免 shell 拼接，Windows 下亦稳）
  const oxlintBin = join(ROOT, 'node_modules/oxlint/bin/oxlint')
  return spawnSync(
    process.execPath,
    [oxlintBin, '-c', 'oxlint.config.ts', ...paths],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    },
  )
}

let verified = 0
let failed = false

/** 只落临时根、不写真实树的夹具（imp/impNot = lint-imports；optsvc/optsvcNot = lint-optional-service-access） */
function isTempRootFixture(f) {
  return (
    f.imp !== undefined ||
    f.impNot !== undefined ||
    f.optsvc !== undefined ||
    f.optsvcNot !== undefined
  )
}

/** selftest 断言助手：ok 计 verified，否则记 failed 并打印细节（detail 可省） */
function assertHit(ok, msg, detail) {
  if (ok) {
    verified++
    console.log(`[selftest] ok ${msg}`)
  } else {
    failed = true
    console.error(`[selftest] FAIL ${msg}`)
    if (detail !== undefined) console.error(detail)
  }
}

/** 真树 lints/*.mjs 哈希快照：基线面负样例全程在临时副本上构造，快照兜底证明真树零触碰 */
function snapshotLintsHashes() {
  const out = {}
  for (const name of readdirSync(join(ROOT, 'lints')))
    if (name.endsWith('.mjs')) out[name] = hashFile(join(ROOT, 'lints', name))
  return out
}
const lintsHashesBefore = snapshotLintsHashes()

try {
  sweep()
  for (const f of FIXTURES) {
    // imp / impNot 夹具只落临时根（见下「import 边界面」），不写真实树
    if (isTempRootFixture(f)) continue
    const abs = join(ROOT, f.path)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, f.code, 'utf8')
  }

  // —— oxlint 三铁律面：逐样例断言拦截与 message ——
  for (const f of FIXTURES) {
    if (!f.ox) continue
    const res = runOxlint([f.path])
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
    for (const msg of f.ox) {
      if (res.status === 0 || !out.includes(msg)) {
        failed = true
        console.error(
          `[selftest] FAIL ${f.path} 未被 oxlint 拦截（期望「${msg}」，exit=${res.status}）`,
        )
        console.error(out.split('\n').slice(0, 12).join('\n'))
      } else {
        verified++
        console.log(`[selftest] ok ${f.path} → oxlint 拦截「${msg}」`)
      }
    }
  }

  // —— import 边界面（plugins 只依赖 lib + lib-api 裸根 + workbench 目录边界 + 窗口宽度禁引）——
  // 夹具只落临时根、经 scanImports 纯函数扫描：真实源码树零触碰。
  // 夹具落真实树时，清扫会连带删除与夹具同名的真实源文件（如 skeleton/entry.tsx），
  // 且与并发的 tsc / 其它 lint 面竞争真树——这一族问题逐夹具修补无法根治，故整面迁出。
  const importFixtures = FIXTURES.filter(
    (f) => f.imp !== undefined || f.impNot !== undefined,
  )
  if (importFixtures.length > 0) {
    const importRoot = mkdtempSync(join(tmpdir(), 'lint-imports-selftest-'))
    try {
      for (const f of importFixtures) {
        const abs = join(importRoot, f.path)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, f.code, 'utf8')
      }
      const { errors: importErrors } = scanImports(importRoot)
      for (const f of importFixtures) {
        const fileLines = importErrors.filter((l) => l.startsWith(f.path + ' '))
        for (const msg of f.imp ?? []) {
          assertHit(
            fileLines.some((l) => l.includes(msg)),
            `${f.path} → import-lint 拦截「${msg}」`,
            `[selftest] FAIL ${f.path} 未被 import-lint 拦截（期望「${msg}」）；该文件命中：${fileLines.join(' | ') || '无'}`,
          )
        }
        for (const msg of f.impNot ?? []) {
          assertHit(
            !fileLines.some((l) => l.includes(msg)),
            `${f.path} → import-lint 放行（不含「${msg}」）`,
            `[selftest] FAIL ${f.path} 应被 import-lint 放行却命中：${fileLines.join(' | ')}`,
          )
        }
      }
    } finally {
      rmSync(importRoot, { recursive: true, force: true })
    }
  }

  // —— 可选 cordis 服务裸读面：同样只落临时根、经 scanOptionalServiceAccess 纯函数断言 ——
  const optsvcFixtures = FIXTURES.filter(
    (f) => f.optsvc !== undefined || f.optsvcNot !== undefined,
  )
  if (optsvcFixtures.length > 0) {
    const optsvcRoot = mkdtempSync(join(tmpdir(), 'lint-optsvc-selftest-'))
    try {
      for (const f of FIXTURES) {
        if (!f.path.startsWith('plugins/demo/host/')) continue
        const abs = join(optsvcRoot, f.path)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, f.code, 'utf8')
      }
      const { errors: optsvcErrors } = scanOptionalServiceAccess(optsvcRoot)
      for (const f of optsvcFixtures) {
        const fileLines = optsvcErrors.filter((l) => l.startsWith(f.path + ':'))
        for (const msg of f.optsvc ?? []) {
          assertHit(
            fileLines.some((l) => l.includes(msg)),
            `${f.path} → optional-service-lint 拦截「${msg}」`,
            `[selftest] FAIL ${f.path} 未被 optional-service-lint 拦截（期望「${msg}」）；该文件命中：${fileLines.join(' | ') || '无'}`,
          )
        }
        for (const msg of f.optsvcNot ?? []) {
          assertHit(
            !fileLines.some((l) => l.includes(msg)),
            `${f.path} → optional-service-lint 放行（不含「${msg}」）`,
            `[selftest] FAIL ${f.path} 应被 optional-service-lint 放行却命中：${fileLines.join(' | ')}`,
          )
        }
      }
    } finally {
      rmSync(optsvcRoot, { recursive: true, force: true })
    }
  }
  // 真树安全网：demo 包只应存在于临时根，真实树出现即说明有夹具漏了临时根标记
  assertHit(
    !existsSync(join(ROOT, 'plugins', 'demo')),
    '真实树无 plugins/demo 夹具残留',
    '[selftest] FAIL 真实树出现 plugins/demo——检查 isTempRootFixture 是否漏标某条夹具',
  )

  // —— 令牌 lint 面：已随 apps/web 退役（lint-tokens.mjs 整件删除），无对应样例 ——
  // —— 子进程壳包装面（禁包 cmd 壳 + shell 包装须隐藏窗口）：负样例断言拦截 + 豁免正样例断言放行 ——
  const shellFixtures = FIXTURES.filter((f) => f.shell)
  if (shellFixtures.length > 0) {
    const sh = runNode('lints/lint-shell-spawn.mjs')
    const shOut = `${sh.stdout ?? ''}${sh.stderr ?? ''}`
    for (const f of shellFixtures) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      for (const msg of f.shell) {
        const lineHit = shOut
          .split('\n')
          .filter((l) => l.includes(rel2) && l.includes(msg))
        if (sh.status === 0 || lineHit.length === 0) {
          failed = true
          console.error(
            `[selftest] FAIL ${f.path} 未被 shell-spawn-lint 拦截（期望「${msg}」，exit=${sh.status}）`,
          )
        } else {
          verified++
          console.log(
            `[selftest] ok ${f.path} → shell-spawn-lint 拦截「${msg}」`,
          )
        }
      }
    }
    for (const fx of FIXTURES.filter((f) => f.shellExempt)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (shOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} 行尾 shell-spawn-exempt 豁免未生效（被 shell-spawn-lint 误拦）`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${rel2} → shell-spawn-exempt 豁免放行`)
      }
    }
    for (const fx of FIXTURES.filter((f) => f.hidePass)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (shOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} 带 windowsHide: true 的 child_process 调用被 shell-spawn-lint 误拦`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${rel2} → 子进程启动带 windowsHide 放行`)
      }
    }
  }
  // —— platform-lint 面：三条规则负样例逐条断言拦截 + win32 分支/豁免正样例断言放行 ——
  {
    const plat = runNode('lints/lint-platform.mjs')
    const platOut = `${plat.stdout ?? ''}${plat.stderr ?? ''}`
    for (const f of FIXTURES.filter((x) => x.platform)) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      for (const msg of f.platform) {
        const lineHit = platOut
          .split('\n')
          .filter((l) => l.includes(rel2) && l.includes(msg))
        if (plat.status === 0 || lineHit.length === 0) {
          failed = true
          console.error(
            `[selftest] FAIL ${f.path} 未被 platform-lint 拦截（期望「${msg}」，exit=${plat.status}）`,
          )
        } else {
          verified++
          console.log(`[selftest] ok ${f.path} → platform-lint 拦截「${msg}」`)
        }
      }
    }
    for (const fx of FIXTURES.filter((x) => x.platformClean)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (platOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} win32 分支内/行尾豁免被 platform-lint 误拦`,
        )
      } else {
        verified++
        console.log(
          `[selftest] ok ${rel2} → platform-lint 放行（分支内形态或豁免生效）`,
        )
      }
    }
  }
  // —— 工具 schema 面：负样例断言拦截（逐样例逐规则行命中）+ 顶层豁免正样例断言放行 ——
  const toolSchemaFixtures = FIXTURES.filter((f) => f.toolSchema)
  if (toolSchemaFixtures.length > 0) {
    const sch = runNode('lints/lint-tool-schema.mjs')
    const schOut = `${sch.stdout ?? ''}${sch.stderr ?? ''}`
    for (const f of toolSchemaFixtures) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      for (const msg of f.toolSchema) {
        const lineHit = schOut
          .split('\n')
          .filter((l) => l.includes(rel2) && l.includes(msg))
        if (sch.status === 0 || lineHit.length === 0) {
          failed = true
          console.error(
            `[selftest] FAIL ${f.path} 未被 tool-schema-lint 拦截（期望「${msg}」，exit=${sch.status}）`,
          )
        } else {
          verified++
          console.log(
            `[selftest] ok ${f.path} → tool-schema-lint 拦截「${msg}」`,
          )
        }
      }
    }
    for (const fx of FIXTURES.filter((f) => f.toolSchemaClean)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (schOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} 顶层 additionalProperties: false 被 tool-schema-lint 误拦`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${rel2} → 顶层豁免放行`)
      }
    }
  }
  // —— 测试弱断言面（lint-weak-assertions）：负样例逐处断言拦截 + 精确断言/豁免正样例断言放行 ——
  {
    const weak = runNode('lints/lint-weak-assertions.mjs')
    const weakOut = `${weak.stdout ?? ''}${weak.stderr ?? ''}`
    for (const f of FIXTURES.filter((x) => x.weak !== undefined)) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      const lineHit = weakOut
        .split('\n')
        .filter((l) => l.includes(rel2) && l.includes('测试弱断言'))
      if (weak.status === 0 || lineHit.length !== f.weak) {
        failed = true
        console.error(
          `[selftest] FAIL ${f.path} 未被 weak-assertions-lint 逐处拦截（期望 ${f.weak} 处，实得 ${lineHit.length}，exit=${weak.status}）`,
        )
        console.error(weakOut.split('\n').slice(0, 12).join('\n'))
      } else {
        verified++
        console.log(
          `[selftest] ok ${f.path} → weak-assertions-lint 拦截 ${f.weak} 处`,
        )
      }
    }
    for (const fx of FIXTURES.filter((x) => x.weakClean)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (weakOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} 精确断言/行尾豁免被 weak-assertions-lint 误拦`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${rel2} → weak-assertions-lint 放行`)
      }
    }
  }
  // —— 随包专家档案面（lint-expert-archives）：字符串夹具经纯函数断言拦截 + 规范形放行 ——
  {
    const REL = 'plugins/x/experts/sample-reviewer.md'
    const DUTY = '## 职责\n\n逐条核验。\n\n'
    const BOUND = '## 边界\n\n不改码。\n\n'
    const CREED = '## 信条\n\n证据先行。\n'
    const HEAD = [
      '---',
      'name: sample-reviewer',
      'title: 样例评审',
      'description: 只评审不改码。何时用：样例。',
      'tools: [read, read_image, grep]',
      'skills: [fix-bug]',
      '---',
      '',
      '你是样例评审。',
      '',
    ].join('\n')
    const good = HEAD + DUTY + BOUND + CREED
    const archiveViolationsOf = (text) =>
      expertArchiveViolations(REL, text, 'sample-reviewer')
    const plain = good.replace(
      'skills: [fix-bug]\n',
      'skills: [fix-bug]\nmodel: m\nprovider: p\nreasoning: high\n',
    )
    assertHit(
      archiveViolationsOf(good).length === 0 &&
        archiveViolationsOf(plain).length === 0,
      'expert-archives-lint 放行规范形档案',
      `${archiveViolationsOf(good).join(' | ')}；${archiveViolationsOf(plain).join(' | ')}`,
    )
    const NEGATIVES = [
      [
        '列表式 tools',
        good.replace(
          'tools: [read, read_image, grep]',
          'tools:\n  - read\n  - read, read_image',
        ),
        '须逐键单行',
      ],
      [
        '带空格的工具名',
        good.replace('tools: [read, read_image, grep]', 'tools: [read image]'),
        '工具名「read image」不是单个名称',
      ],
      [
        '重复工具名',
        good.replace('tools: [read, read_image, grep]', 'tools: [read, read]'),
        '工具名「read」重复',
      ],
      [
        '空 tools',
        good.replace('tools: [read, read_image, grep]', 'tools: []'),
        'tools 不得为空',
      ],
      [
        '连字符工具名',
        good.replace('tools: [read, read_image, grep]', 'tools: [job-list]'),
        '工具名「job-list」不是单个名称',
      ],
      [
        '键序颠倒',
        good.replace(
          'title: 样例评审\ndescription: 只评审不改码。何时用：样例。',
          'description: 只评审不改码。何时用：样例。\ntitle: 样例评审',
        ),
        '键「title」序不符',
      ],
      [
        '缺 skills',
        good.replace('skills: [fix-bug]\n', ''),
        '缺必需键「skills」',
      ],
      [
        '未知键',
        good.replace('skills: [fix-bug]\n', 'skills: [fix-bug]\nfoo: bar\n'),
        '未知键「foo」',
      ],
      [
        'name 与文件名不一致',
        good.replace('name: sample-reviewer', 'name: other-name'),
        '与文件名「sample-reviewer」不一致',
      ],
      [
        'description 超长',
        good.replace(
          'description: 只评审不改码。何时用：样例。',
          `description: ${'长'.repeat(121)}`,
        ),
        '超过 120 字上限',
      ],
      [
        '块标量 description',
        good.replace(
          'description: 只评审不改码。何时用：样例。',
          'description: >-\n  折叠标量',
        ),
        '不得用块/引号标量',
      ],
      [
        '含结构符的 description',
        good.replace(
          'description: 只评审不改码。何时用：样例。',
          'description: a: b',
        ),
        '不得用块/引号标量',
      ],
      ['缺信条小节', good.replace(CREED, ''), '缺「## 信条」小节'],
      ['小节失序', HEAD + DUTY + CREED + BOUND, '小节「信条」序不符'],
      [
        'CR 行尾',
        good.replace('你是样例评审。\n', '你是样例评审。\r\n'),
        '含 CR',
      ],
      ['行尾空白', good.replace('逐条核验。\n', '逐条核验。 \n'), '行尾空白'],
      ['缺文件尾换行', good.slice(0, -1), '文件尾须恰一个换行'],
      ['多余文件尾空行', `${good}\n`, '文件尾须恰一个换行'],
      ['BOM', `\uFEFF${good}`, 'UTF-8 BOM'],
      [
        'frontmatter 未闭合',
        good.replace('\n---\n\n你是', '\n你是'),
        '以「---」行闭合',
      ],
    ]
    for (const [label, text, message] of NEGATIVES) {
      const hits = archiveViolationsOf(text)
      assertHit(
        hits.some((h) => h.includes(message)),
        `expert-archives-lint 拦截「${label}」`,
        hits.join(' | ') || '（零违规）',
      )
    }
  }
  // —— 注释任务号面（lint-comment-task-id）：负样例断言拦截 + 数据字面量正样例放行 ——
  {
    const tid = runNode('lints/lint-comment-task-id.mjs')
    const tidOut = `${tid.stdout ?? ''}${tid.stderr ?? ''}`
    for (const f of FIXTURES.filter((x) => x.taskId)) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      const lineHit = tidOut
        .split('\n')
        .filter((l) => l.includes(rel2) && l.includes('[task-id-lint]'))
      if (tid.status === 0 || lineHit.length === 0) {
        failed = true
        console.error(
          `[selftest] FAIL ${f.path} 未被 task-id-lint 拦截（exit=${tid.status}）`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${f.path} → task-id-lint 拦截`)
      }
    }
    for (const fx of FIXTURES.filter((x) => x.taskIdClean)) {
      const rel2 = relative(ROOT, join(ROOT, fx.path)).split('\\').join('/')
      if (tidOut.includes(rel2)) {
        failed = true
        console.error(
          `[selftest] FAIL ${rel2} 数据字面量/无编号注释被 task-id-lint 误拦`,
        )
      } else {
        verified++
        console.log(`[selftest] ok ${rel2} → task-id-lint 放行`)
      }
    }
  }
  // —— 注释密度面（lint-comment-density）：计数级基线三态矩阵 + 新路径两条规则。
  //     真实基线临时挪走（.selftest-stash），夹具基线写回正位；清理放 finally（BUG_LESSON a158ecbf）。
  {
    const realBase = join(ROOT, 'lints', 'lint-comment-density.baseline.json')
    const stashAbs = realBase + '.selftest-stash'
    const hadReal = existsSync(realBase)
    renameSync(realBase, stashAbs)
    try {
      // 基线缺席 fail-closed：非零退出并指名缺失的基线路径
      const absent = runNode('lints/lint-comment-density.mjs')
      const absentOut = `${absent.stdout ?? ''}${absent.stderr ?? ''}`
      assertHit(
        absent.status !== 0 &&
          absentOut.includes('基线文件缺席') &&
          absentOut.includes('lint-comment-density.baseline.json'),
        '基线缺席 → comment-density-lint 非零拦截并指名缺失路径',
        `exit=${absent.status}\n${absentOut.split('\n').slice(0, 12).join('\n')}`,
      )
      // 空对象基线 → 报错要求删除基线文件（缩空即删基线），非零退出
      writeFileSync(realBase, '{}', 'utf8')
      const empty = runNode('lints/lint-comment-density.mjs')
      const emptyOut = `${empty.stdout ?? ''}${empty.stderr ?? ''}`
      assertHit(
        empty.status !== 0 && emptyOut.includes('删除基线文件'),
        '空对象基线 → comment-density-lint 报错要求删除',
        `exit=${empty.status}\n${emptyOut.split('\n').slice(0, 12).join('\n')}`,
      )
      // 三态矩阵轮：登记 over=2 / equal=1 / down=2 / zero=1（新路径阈值规则同时在位）
      const writeFixtureBase = (files) =>
        writeFileSync(
          realBase,
          `${JSON.stringify({ comment: 'selftest', files })}\n`,
          'utf8',
        )
      writeFixtureBase({
        'plugins/forge/host/_lintneg_comment_over.ts': 2,
        'plugins/forge/host/_lintpos_comment_equal.ts': 1,
        'plugins/forge/host/_lintneg_comment_down.ts': 2,
        'plugins/forge/host/_lintneg_comment_zero.ts': 1,
      })
      const matrix = runNode('lints/lint-comment-density.mjs')
      const matrixOut = `${matrix.stdout ?? ''}${matrix.stderr ?? ''}`
      const matrixLines = matrixOut.split('\n')
      const matrixHits = (rel, frag) =>
        matrixLines.filter((l) => l.includes(rel) && l.includes(frag)).length
      assertHit(
        matrix.status !== 0 &&
          matrixHits(
            'plugins/forge/host/_lintneg_comment_over.ts',
            '注释行 3 > 基线 2',
          ) === 1,
        '基线内文件注释行高于登记 → 逐条报红',
      )
      assertHit(
        matrixHits(
          'plugins/forge/host/_lintneg_comment_over.ts',
          '下调该条',
        ) === 0,
        '基线内文件注释行高于登记 → 只报超出，不报下调',
      )
      assertHit(
        matrixHits(
          'plugins/forge/host/_lintneg_comment_down.ts',
          '基线 2 > 现状 1，下调该条',
        ) === 1,
        '基线内文件注释行低于登记 → 提示下调（只减不增）',
      )
      assertHit(
        matrixHits(
          'plugins/forge/host/_lintneg_comment_zero.ts',
          '删去基线条目',
        ) === 1,
        '基线内文件注释行归零 → 提示删除条目',
      )
      assertHit(
        !matrixOut.includes('plugins/forge/host/_lintpos_comment_equal.ts'),
        '基线内文件注释行与登记等值 → 放行',
      )
      assertHit(
        matrixHits(
          'plugins/forge/host/_lintneg_comment_newpath.ts',
          '超新路径阈值',
        ) === 1,
        '不在基线的新路径注释行超 max(1, 非空行的 5%) → 报红',
      )
      // 新路径总量不增轮：基线只留一条消失条目（巨量）→ movedSplit 生效，全部新路径放行
      writeFixtureBase({
        'plugins/forge/host/_lintpos_comment_moved_ghost.ts': 1000000000,
      })
      const moved = runNode('lints/lint-comment-density.mjs')
      const movedOut = `${moved.stdout ?? ''}${moved.stderr ?? ''}`
      assertHit(
        movedOut.includes('视为移动或拆分放行') &&
          !movedOut.includes('超新路径阈值'),
        '旧条目消失且新路径注释行合计不超消失合计 → 新路径全部放行',
      )
    } finally {
      rmSync(realBase, { force: true })
      if (hadReal) renameSync(stashAbs, realBase)
    }
  }
  // —— 类型逃逸面（lint-type-escape）：夹具基线只登记负样例（正样例不在基线、0 命中不报）——
  {
    const realBase = join(ROOT, 'lints', 'lint-type-escape.baseline.json')
    const stashAbs = realBase + '.selftest-stash'
    const hadReal = existsSync(realBase)
    renameSync(realBase, stashAbs)
    try {
      // 基线缺席 fail-closed：非零退出并指名缺失的基线路径
      const absent = runNode('lints/lint-type-escape.mjs')
      const absentOut = `${absent.stdout ?? ''}${absent.stderr ?? ''}`
      assertHit(
        absent.status !== 0 &&
          absentOut.includes('基线文件缺席') &&
          absentOut.includes('lint-type-escape.baseline.json'),
        '基线缺席 → type-escape-lint 非零拦截并指名缺失路径',
        `exit=${absent.status}\n${absentOut.split('\n').slice(0, 12).join('\n')}`,
      )
      writeFileSync(
        realBase,
        `${JSON.stringify({
          comment: 'selftest',
          files: {
            'plugins/forge/host/_lintneg_type_escape_words.ts': 4,
            'plugins/forge/host/_lintneg_type_escape_test_noreason.test.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_src_directive.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_template_interp.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_regex_boundary.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_regex_directive.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_as_never_positions.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_angle_never.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_template_as_never.ts': 0,
            'plugins/forge/host/_lintneg_type_escape_src_directive_as_never.ts': 0,
            'tests/_lintneg_type_escape_as_never.test.ts': 0,
            'e2e/support/_lintneg_type_escape_as_never.ts': 0,
          },
        })}\n`,
        'utf8',
      )
      const res = runNode('lints/lint-type-escape.mjs')
      const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
      const lines = out.split('\n')
      const hits = (rel, frag) =>
        lines.filter((l) => l.includes(rel) && l.includes(frag)).length
      assertHit(
        res.status !== 0 &&
          hits(
            'plugins/forge/host/_lintneg_type_escape_words.ts',
            '5 > 基线 4',
          ) === 1,
        'any 系与 unknown 系各形态命中 5 处（as unknown as X 只计一次）',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_test_noreason.test.ts',
          '1 > 基线 0',
        ) === 1,
        '测试文件无理由的 @ts-expect-error 计入',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_src_directive.ts',
          '1 > 基线 0',
        ) === 1,
        '源码文件的 @ts-expect-error（即便带理由）计入',
      )
      assertHit(
        !out.includes(
          'plugins/forge/host/_lintpos_type_escape_test_reason.test.ts',
        ),
        '测试文件带理由的 @ts-expect-error 放行',
      )
      assertHit(
        !out.includes('plugins/forge/host/_lintpos_type_escape_shapes.ts'),
        '同形词 / 对象键 / T extends object / 字符串内提及 / expect.any( 不计',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_template_interp.ts',
          '1 > 基线 0',
        ) === 1,
        '模板插值内 ${v as any} 计入逃逸',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_regex_boundary.ts',
          '1 > 基线 0',
        ) === 1,
        "含 /'/ 正则字面量之后的 as any 计入（原盲区正样例翻转）",
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_regex_directive.ts',
          '1 > 基线 0',
        ) === 1,
        "含 /'/ 正则字面量之后的源码 @ts-expect-error 指令计入",
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_as_never_positions.ts',
          '5 > 基线 0',
        ) === 1,
        'as never 赋值/实参/返回/泛型调用实参/回调体位五体位各计一处',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_angle_never.ts',
          '1 > 基线 0',
        ) === 1,
        '<never>x 尖括号断言与 as never 同罪计入',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_template_as_never.ts',
          '1 > 基线 0',
        ) === 1,
        '模板插值内 ${v as never} 计入逃逸',
      )
      assertHit(
        hits(
          'plugins/forge/host/_lintneg_type_escape_src_directive_as_never.ts',
          '2 > 基线 0',
        ) === 1,
        '@ts-expect-error 不豁免同处 as never（指令与断言各计一处）',
      )
      assertHit(
        hits('tests/_lintneg_type_escape_as_never.test.ts', '1 > 基线 0') === 1,
        'tests/** 扫描根内的 as never 计入（扩根生效）',
      )
      assertHit(
        hits('e2e/support/_lintneg_type_escape_as_never.ts', '1 > 基线 0') ===
          1,
        'e2e/support 扫描根内的 as never 计入（非 tests 测试域）',
      )
      assertHit(
        !out.includes('plugins/forge/host/_lintpos_type_escape_never_legal.ts'),
        '注释/字符串提及、nevertype、as nevermind、never 类型位合法用法不计',
      )
    } finally {
      rmSync(realBase, { force: true })
      if (hadReal) renameSync(stashAbs, realBase)
    }
  }
  // —— 超长函数面（lint-long-function）：阈值 120 边界 + 测试文件不在扫描面；函数体程序化生成 ——
  {
    const realBase = join(ROOT, 'lints', 'lint-long-function.baseline.json')
    const stashAbs = realBase + '.selftest-stash'
    const hadReal = existsSync(realBase)
    renameSync(realBase, stashAbs)
    try {
      // 基线缺席 fail-closed：非零退出并指名缺失的基线路径
      const absent = runNode('lints/lint-long-function.mjs')
      const absentOut = `${absent.stdout ?? ''}${absent.stderr ?? ''}`
      assertHit(
        absent.status !== 0 &&
          absentOut.includes('基线文件缺席') &&
          absentOut.includes('lint-long-function.baseline.json'),
        '基线缺席 → long-function-lint 非零拦截并指名缺失路径',
        `exit=${absent.status}\n${absentOut.split('\n').slice(0, 12).join('\n')}`,
      )
      writeFileSync(
        realBase,
        `${JSON.stringify({
          comment: 'selftest',
          files: { 'plugins/forge/host/_lintneg_longfn_120.ts': 0 },
        })}\n`,
        'utf8',
      )
      const res = runNode('lints/lint-long-function.mjs')
      const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
      const longfnHits = out
        .split('\n')
        .filter(
          (l) =>
            l.includes('plugins/forge/host/_lintneg_longfn_120.ts') &&
            l.includes('1 > 基线 0'),
        ).length
      assertHit(
        res.status !== 0 && longfnHits === 1,
        '120 行函数报红（阈值 <120 不计）',
      )
      assertHit(
        !out.includes('plugins/forge/host/_lintpos_longfn_119.ts'),
        '119 行函数不报',
      )
      assertHit(
        !out.includes('plugins/forge/host/_lintpos_longfn_test.test.ts'),
        '测试文件不在超长函数扫描面',
      )
      assertHit(
        !out.includes(
          'plugins/super-composer/ui/official-input/skeleton/_lintpos_longfn_excluded.ts',
        ),
        '上游复制子树 skeleton/ 不在超长函数扫描面',
      )
    } finally {
      rmSync(realBase, { force: true })
      if (hadReal) renameSync(stashAbs, realBase)
    }
  }
  // —— 扩根不外溢面（M13b 2.2）：type-escape 调用时追加 tests、e2e 扫描根，超长函数 lint 与
  //     注释密度 lint 仍单参调用共享默认根——对种在 tests/、e2e/ 下的违规形态夹具零新增红 ——
  {
    const longfn = runNode('lints/lint-long-function.mjs')
    const longfnOut = `${longfn.stdout ?? ''}${longfn.stderr ?? ''}`
    const density = runNode('lints/lint-comment-density.mjs')
    const densityOut = `${density.stdout ?? ''}${density.stderr ?? ''}`
    for (const rel of [
      'tests/_lintpos_longfn_tests_root.ts',
      'e2e/support/_lintpos_longfn_e2e_root.ts',
      'tests/_lintpos_comment_heavy_tests_root.ts',
      'e2e/support/_lintpos_comment_heavy_e2e_root.ts',
    ]) {
      assertHit(
        !longfnOut.includes(rel) && !densityOut.includes(rel),
        `${rel} 不在超长函数/注释密度扫描面（扩根不外溢）`,
        `longfn exit=${longfn.status}\n${longfnOut.split('\n').slice(0, 8).join('\n')}\ndensity exit=${density.status}\n${densityOut.split('\n').slice(0, 8).join('\n')}`,
      )
    }
  }
  // —— lint 链互斥锁面（lint-chain-lock）：临时根上构造——
  //     正样例 1：取锁后文件记录持有者 PID，释放后锁文件消失；
  //     正样例 2：残锁（持有者进程已退出）自动清除后取锁成功；
  //     正样例 3：环境变量声明父进程已持锁时不取锁（lint-all 子步骤形态，防死锁）；
  //     负样例：锁被存活进程持有，等待上限到即抛错且不越权清锁。
  {
    const tmp = mkdtempSync(join(tmpdir(), 'lint-chain-lock-selftest-'))
    const prevHeld = process.env.LINT_CHAIN_LOCK_HELD
    // 由 lint-all 拉起时本进程带 LINT_CHAIN_LOCK_HELD=1（锁在父进程）；本自证块要在临时根上真取锁，
    // 先清掉该声明，否则 acquire 成空操作、锁文件不落盘（bugs edb8151e / 1fc67d1a）。块末恢复。
    delete process.env.LINT_CHAIN_LOCK_HELD
    try {
      const lockFile = join(tmp, '.forge', 'tmp', 'lint-chain.lock')
      const release = acquireChainLock(tmp, 'selftest-a')
      const ownerText = readFileSync(lockFile, 'utf8')
      if (ownerText.startsWith(`${process.pid} `)) {
        verified++
        console.log('[selftest] ok 取锁后锁文件记录持有者 PID')
      } else {
        failed = true
        console.error(
          `[selftest] FAIL 锁文件未记录持有者 PID（内容：${JSON.stringify(ownerText)}）`,
        )
      }
      let denied = false
      try {
        acquireChainLock(tmp, 'selftest-b', { waitMs: 300 })
      } catch (e) {
        denied = e.message.includes('lint 链锁被占用超时')
      }
      release()
      if (denied && existsSync(lockFile) === false) {
        verified++
        console.log(
          '[selftest] ok 锁被存活进程持有时等待超时报错，且未越权清锁；释放后锁文件消失',
        )
      } else {
        failed = true
        console.error(
          `[selftest] FAIL 锁被占用未报超时或被越权清除（denied=${denied}，锁文件残留=${existsSync(lockFile)}）`,
        )
      }
      const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)'], {
        windowsHide: true,
      })
      writeFileSync(
        lockFile,
        `${exited.pid} selftest-stale ${new Date().toISOString()}\n`,
        'utf8',
      )
      const releaseStale = acquireChainLock(tmp, 'selftest-stale', {
        waitMs: 300,
      })
      releaseStale()
      if (existsSync(lockFile) === false) {
        verified++
        console.log('[selftest] ok 残锁（持有者已退出）自动清除后取锁成功')
      } else {
        failed = true
        console.error('[selftest] FAIL 残锁未被清除')
      }
      process.env.LINT_CHAIN_LOCK_HELD = '1'
      const noop = acquireChainLock(tmp, 'selftest-child')
      noop()
      if (existsSync(lockFile) === false) {
        verified++
        console.log(
          '[selftest] ok 父进程已持锁声明下不取锁（lint-all 子步骤形态）',
        )
      } else {
        failed = true
        console.error('[selftest] FAIL 已持锁声明下仍创建了锁文件')
      }
    } finally {
      if (prevHeld === undefined) delete process.env.LINT_CHAIN_LOCK_HELD
      else process.env.LINT_CHAIN_LOCK_HELD = prevHeld
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  // —— 基线路径面：缺席容忍只留给缺省路径；显式传不存在的路径须报错非零退出 ——
  const missBase = runNode('lints/lint-tool-schema.mjs', [
    'lints/_lintneg_missing_baseline.json',
  ])
  const missOut = `${missBase.stdout ?? ''}${missBase.stderr ?? ''}`
  if (missBase.status === 0 || !missOut.includes('基线路径不存在')) {
    failed = true
    console.error(
      `[selftest] FAIL 显式传入不存在的基线路径未被 tool-schema-lint 报错拦截（期望「基线路径不存在」，exit=${missBase.status}）`,
    )
    console.error(missOut.split('\n').slice(0, 12).join('\n'))
  } else {
    verified++
    console.log(
      '[selftest] ok 显式传入不存在的基线路径 → tool-schema-lint 报错非零退出',
    )
  }
  // 缺省路径缺席 → 容忍（缩空即删终态）：若真实基线尚在则临时挪走，基线已删时直接运行，lint 不得报「基线路径不存在」而须正常跑完
  const baselineAbs = join(ROOT, 'lints', 'lint-tool-schema.baseline.json')
  const stashAbs = baselineAbs + '.selftest-stash'
  const hadBaseline = existsSync(baselineAbs)
  if (hadBaseline) renameSync(baselineAbs, stashAbs)
  try {
    const defBase = runNode('lints/lint-tool-schema.mjs')
    const defOut = `${defBase.stdout ?? ''}${defBase.stderr ?? ''}`
    if (defOut.includes('基线路径不存在') || !defOut.includes('个 host 文件')) {
      failed = true
      console.error(
        `[selftest] FAIL 缺省基线路径缺席未获容忍（exit=${defBase.status}）`,
      )
      console.error(defOut.split('\n').slice(0, 12).join('\n'))
    } else {
      verified++
      console.log(
        '[selftest] ok 缺省基线路径缺席 → tool-schema-lint 容忍并正常运行',
      )
    }
  } finally {
    if (hadBaseline) renameSync(stashAbs, baselineAbs)
  }
  // —— 计数级基线面：基线为「文件 → 违规条数」，基线内文件新增违规须逐条报出 ——
  // 负样例：基线内文件记录条数低于实际（少记 1 处）→ 多出的违规须报出并指明该条，非零退出
  const negBaseAbs = join(ROOT, 'lints', '_lintneg_count_baseline.json')
  writeFileSync(
    negBaseAbs,
    JSON.stringify({
      comment: 'selftest',
      files: { 'plugins/forge/host/_lintneg_tool_schema_r1.ts': 0 },
    }),
    'utf8',
  )
  try {
    const negBase = runNode('lints/lint-tool-schema.mjs', [
      'lints/_lintneg_count_baseline.json',
    ])
    const negOut = `${negBase.stdout ?? ''}${negBase.stderr ?? ''}`
    const negHit = negOut
      .split('\n')
      .filter(
        (l) => l.includes('_lintneg_tool_schema_r1.ts') && l.includes('rule1:'),
      )
    if (negBase.status === 0 || negHit.length === 0) {
      failed = true
      console.error(
        `[selftest] FAIL 基线内文件新增违规未被计数级基线拦截（期望报出该条，exit=${negBase.status}）`,
      )
      console.error(negOut.split('\n').slice(0, 12).join('\n'))
    } else {
      verified++
      console.log(
        '[selftest] ok 基线内文件新增违规 → 计数级基线报出该条并非零退出',
      )
    }
    // 下调面：基线记录条数高于实际 → 提示下调该条（只减不增），非零退出
    const downBase = (() => {
      writeFileSync(
        negBaseAbs,
        JSON.stringify({
          comment: 'selftest',
          files: { 'plugins/forge/host/_lintneg_tool_schema_r1.ts': 2 },
        }),
        'utf8',
      )
      return runNode('lints/lint-tool-schema.mjs', [
        'lints/_lintneg_count_baseline.json',
      ])
    })()
    const downOut = `${downBase.stdout ?? ''}${downBase.stderr ?? ''}`
    if (downBase.status === 0 || !downOut.includes('下调该条')) {
      failed = true
      console.error(
        `[selftest] FAIL 基线记录条数高于实际未提示下调（期望「下调该条」，exit=${downBase.status}）`,
      )
    } else {
      verified++
      console.log(
        '[selftest] ok 基线记录条数高于实际 → 提示下调该条（只减不增）',
      )
    }
    // 正样例：基线内文件违规条数等于记录值 → 放行（干净文件记 0，整体零违规退出）
    // 正样例：基线内文件违规条数等于记录值 → 放行。基线从负样例轮的输出动态构建
    // （负样例轮 recorded=0 使全部违规逐条打印，逐文件计数即为实测条数——夹具组合动态变化也不失真）
    const posCounts = {}
    for (const line of negOut.split('\n')) {
      const m = line.match(/^  (\S+\.ts):\d+: /)
      if (m) posCounts[m[1]] = (posCounts[m[1]] ?? 0) + 1
    }
    const posBaseAbs = join(ROOT, 'lints', '_lintpos_count_baseline.json')
    writeFileSync(
      posBaseAbs,
      JSON.stringify({ comment: 'selftest', files: posCounts }),
      'utf8',
    )
    try {
      const posBase = runNode('lints/lint-tool-schema.mjs', [
        'lints/_lintpos_count_baseline.json',
      ])
      const posOut = `${posBase.stdout ?? ''}${posBase.stderr ?? ''}`
      if (posBase.status !== 0 || posOut.includes('基线缩空')) {
        failed = true
        console.error(
          `[selftest] FAIL 基线内文件违规条数等于记录值未获放行（exit=${posBase.status}）`,
        )
        console.error(posOut.split('\n').slice(0, 12).join('\n'))
      } else {
        verified++
        console.log('[selftest] ok 基线内文件违规条数等于记录值 → 放行')
      }
    } finally {
      rmSync(posBaseAbs, { force: true })
    }
  } finally {
    rmSync(negBaseAbs, { force: true })
  }
  // —— HEAD 归属面（lint-git-head）：临时 git 仓库上构造——
  //     正样例：HEAD 挂在分支上 → 放行；
  //     负样例 1：检出提交（当前工作区游离）→ 红且点名当前工作区；
  //     负样例 2：当前工作区挂回分支、同仓另一 worktree 游离 → 红且点名其它 worktree
  //     （只查当前工作区拦不住的情形——游离 worktree 上的提交不属于任何分支）。
  {
    const tmp = mkdtempSync(join(tmpdir(), 'lint-git-head-selftest-'))
    const git = (...args) =>
      spawnSync('git', args, {
        cwd: tmp,
        encoding: 'utf8',
        windowsHide: true,
      })
    const other = join(
      tmpdir(),
      `lint-git-head-other-${process.pid}-${Date.now()}`,
    )
    try {
      git('init', '-q')
      git(
        '-c',
        'user.email=selftest@example.com',
        '-c',
        'user.name=selftest',
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        'init',
      )
      const attached = gitHeadFindings(tmp)
      if (attached.ok && attached.kind === 'ok') {
        verified++
        console.log('[selftest] ok HEAD 挂在分支上 → lint-git-head 放行')
      } else {
        failed = true
        console.error(
          `[selftest] FAIL HEAD 挂在分支上却被 lint-git-head 判违规（kind=${attached.kind}）`,
        )
      }
      git('checkout', '-q', '--detach')
      const detached = gitHeadFindings(tmp)
      if (
        !detached.ok &&
        detached.kind === 'detached' &&
        detached.findings.some((f) => f.current)
      ) {
        verified++
        console.log(
          '[selftest] ok 检出提交致当前工作区 HEAD 游离 → lint-git-head 报红并点名当前工作区',
        )
      } else {
        failed = true
        console.error(
          '[selftest] FAIL 当前工作区 HEAD 游离未被 lint-git-head 判红（或未点名当前工作区）',
        )
      }
      git('checkout', '-q', '-B', 'selftest')
      const added = git('worktree', 'add', '-q', '--detach', other, 'HEAD')
      const otherRes = added.status === 0 ? gitHeadFindings(tmp) : { ok: true }
      if (
        !otherRes.ok &&
        otherRes.kind === 'detached' &&
        otherRes.findings.some((f) => !f.current)
      ) {
        verified++
        console.log(
          '[selftest] ok 同仓另一 worktree 游离 → lint-git-head 报红并点名其它 worktree',
        )
      } else {
        failed = true
        console.error(
          '[selftest] FAIL 同仓其它 worktree 游离未被 lint-git-head 判红（worktree add exit=${added.status}）',
        )
      }
    } finally {
      git('worktree', 'remove', '--force', other)
      rmSync(other, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
      // git 生成的对象文件带只读位，Windows 上 rmSync 删只读文件报 EPERM——先清只读位再删
      clearReadOnly(tmp)
      rmSync(tmp, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      })
    }
  }
  // —— 哈希基线面（lint-baseline）：篡改受保护文件、基线条目缺批准复述两个负样例，
  // 全部在 mkdtemp 临时副本上构造（「挪走基线文件」的位移做法只适用于基线缺失一类，
  // 不得用于篡改类）；运行前后真树 lints/*.mjs 哈希快照整体比对（文件末尾）。 ——
  {
    const tmp = mkdtempSync(join(tmpdir(), 'lint-baseline-selftest-'))
    try {
      const sentinels = {
        'lints/sentinel.mjs': 'export const sentinel = 1\n',
        'tests/structure/lint-baseline-sentinel.test.ts':
          'it("sentinel", () => {})\n',
        'prettier.config.mjs': 'export default {}\n',
      }
      for (const [rel, content] of Object.entries(sentinels)) {
        mkdirSync(dirname(join(tmp, rel)), { recursive: true })
        writeFileSync(join(tmp, rel), content, 'utf8')
      }
      // 先经 --update 本体建立带齐全复述的基线，正样例：一致 → ok
      const built = updateBaseline(
        tmp,
        Object.keys(sentinels).map((file) => ({
          file,
          question: `selftest：为何登记 ${file}？`,
          answer: 'selftest 批准（临时副本）',
        })),
      )
      const clean = built.ok ? runCheck(tmp) : { ok: false }
      if (built.ok && clean.ok) {
        verified++
        console.log('[selftest] ok 临时副本基线齐全一致 → lint-baseline 放行')
      } else {
        failed = true
        console.error(
          `[selftest] FAIL 临时副本上基线齐全却未放行（built.ok=${built.ok}，clean.ok=${clean.ok}）`,
        )
      }
      // 负样例 1：篡改受保护文件（临时副本）→ 哈希不符红
      writeFileSync(
        join(tmp, 'lints', 'sentinel.mjs'),
        'export const sentinel = 2\n',
        'utf8',
      )
      const tampered = runCheck(tmp)
      if (
        tampered.ok === false &&
        tampered.mismatched?.includes('lints/sentinel.mjs')
      ) {
        verified++
        console.log(
          '[selftest] ok 篡改受保护文件 → lint-baseline 报哈希不符并非零红',
        )
      } else {
        failed = true
        console.error(
          '[selftest] FAIL 篡改受保护文件未被 lint-baseline 判哈希不符',
        )
      }
      // 负样例 2：基线条目缺批准复述（抹掉 answer）→ 缺复述红
      const baselineFile = join(tmp, 'lints', 'lint-baseline.json')
      const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'))
      delete baseline.files['prettier.config.mjs'].approved.answer
      writeFileSync(baselineFile, JSON.stringify(baseline), 'utf8')
      const unapproved = runCheck(tmp)
      if (
        unapproved.ok === false &&
        unapproved.unapproved?.includes('prettier.config.mjs')
      ) {
        verified++
        console.log(
          '[selftest] ok 基线条目无批准复述 → lint-baseline 报缺复述红',
        )
      } else {
        failed = true
        console.error(
          '[selftest] FAIL 基线条目无批准复述未被 lint-baseline 判缺复述',
        )
      }
      // --update 拒绝面：新增文件无复述 → 拒绝且基线未写入
      writeFileSync(
        join(tmp, 'lints', 'new.mjs'),
        'export const n = 1\n',
        'utf8',
      )
      const before = readFileSync(baselineFile, 'utf8')
      const denied = updateBaseline(tmp, [])
      if (
        denied.ok === false &&
        denied.reason.includes('lints/new.mjs') &&
        readFileSync(baselineFile, 'utf8') === before
      ) {
        verified++
        console.log(
          '[selftest] ok 新增条目无批准复述 → --update 拒绝且未写任何文件',
        )
      } else {
        failed = true
        console.error(
          '[selftest] FAIL --update 未拒绝缺复述写入（或基线被意外改写）',
        )
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  // —— 三条新 lint 单独运行取链锁面：自证进程先持锁，子进程单独运行目标 lint——
  //     子进程未声明父进程持锁（无 LINT_CHAIN_LOCK_HELD），须等自证进程的锁；释放后，
  //     锁文件须被子进程的 tag 占有（证明其单独运行时真实取锁）。随后杀掉子进程、重取锁
  //     （子进程被强杀留下的残锁由「持有者已死自动清除」路径回收——该机制已在前块自证）。
  //     lint-all 拉起形态（锁在父进程、子步骤不取锁）无法观察此行为，跳过——
  //     单独运行 lint-selftest 时必然覆盖。
  if (process.env.LINT_CHAIN_LOCK_HELD !== '1') {
    const chainLockFile = join(ROOT, '.forge', 'tmp', 'lint-chain.lock')
    const sleepTick = (ms) =>
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    for (const [script, tag] of [
      ['lint-comment-density.mjs', 'lint-comment-density'],
      ['lint-type-escape.mjs', 'lint-type-escape'],
      ['lint-long-function.mjs', 'lint-long-function'],
    ]) {
      const child = spawn(process.execPath, [join(ROOT, 'lints', script)], {
        cwd: ROOT,
        stdio: 'ignore',
        windowsHide: true,
      })
      sleepTick(2000)
      releaseChainLock()
      const deadline = Date.now() + 15000
      let sawTag = false
      while (Date.now() < deadline) {
        if (
          existsSync(chainLockFile) &&
          readFileSync(chainLockFile, 'utf8').includes(tag)
        ) {
          sawTag = true
          break
        }
        sleepTick(200)
      }
      child.kill()
      const killDeadline = Date.now() + 10000
      while (child.exitCode === null && Date.now() < killDeadline)
        sleepTick(100)
      releaseChainLock = acquireChainLock(ROOT, 'lint-selftest')
      assertHit(
        sawTag,
        `${script} 单独运行时取 lint 链锁`,
        `释放自证进程锁后 15 秒内锁文件未被子进程占有（pid=${child.pid}）`,
      )
    }
  }
} finally {
  sweep()
}
// 真树安全网：运行前后 lints/*.mjs 哈希逐字节不变（任一变化即失败）
const lintsHashesAfter = snapshotLintsHashes()
for (const [name, sha] of Object.entries(lintsHashesBefore)) {
  if (lintsHashesAfter[name] !== sha) {
    failed = true
    console.error(`[selftest] FAIL 真树 lints/${name} 哈希在运行前后发生变化`)
  }
}

if (failed) {
  console.error('[selftest] 负样例自证失败——G0 规则面存在漏洞')
  process.exit(1)
}
console.log(
  `[selftest] 负样例自证通过：${verified} 条规则拦截全部命中，样例已清理`,
)
