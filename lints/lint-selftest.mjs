#!/usr/bin/env node
// 负样例自证（G0 组成部分）—— AC2/AC3/AC4 的机械自证：
//   种植违规样例文件（`_lintneg_*` 前缀，落在真实目录树上以命中 override 文件域）
//   → 分别断言被 oxlint（依赖铁律）/ lint-imports（plugins 只依赖 lib + lib-api 裸根）/ lint-shell-spawn（禁包 cmd 壳 + shell 包装须隐藏窗口）/
//     lint-weak-assertions（测试禁 toBeTruthy / toBeFalsy / toBeDefined 弱断言）/
//     lint-tool-schema（工具须 defineTool + 嵌套 object 开放）
//     拦截（含预期 message）
//   → 清理（finally；下次运行前还会先清扫残留）。
// 对应任务 AC「违规样例文件被 lint 拦截（负样例自证后删除）」的自动化常驻版。
// 令牌 lint（lint-tokens）已随 apps/web 退役（1.8 整件删除），令牌面样例随之移除。
import { spawnSync } from 'node:child_process'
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 由 lint-all 拉起时环境变量已声明锁由父进程持有；单独运行时取锁，超时即抛错退出
const releaseChainLock = acquireChainLock(ROOT, 'lint-selftest')
process.on('exit', releaseChainLock)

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
    // platform-lint 正样例（bug 0213a160）：shebang + 其后字符串含斜杠 + win32 分支内大小写归一。
    // 扫描器曾把 shebang 行当普通代码、首个 `/` 误作正则起点，漂移后把分支内调用误报为分支外。
    // 夹具内的大小写归一调用经插值拼出（本文件自身也受 platform-lint 扫描，且不得靠行尾豁免放行——
    // 那样样例就证明不了扫描器已修）。
    path: 'scripts/_lintpos_platform_shebang_slash_string.mjs',
    code: `#!/usr/bin/env node\nimport { sep } from 'node:path'\nconst posix = '/'\nexport const norm = (p) => {\n  const unified = p.split(sep).join(posix)\n  if (process.platform === 'win32') {\n    return unified.to${''}LowerCase()\n  }\n  return unified\n}\n`,
    platformClean: true,
  },
  {
    // platform-lint 负样例（bug 0213a160 对照）：同 shebang + 含斜杠字符串形态，但大小写归一在分支外——仍须报红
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
]

function sweep() {
  // 清扫可能的历史残留（前缀约定；.gitignore 亦兜底——含正样例 _lintpos_ 前缀）
  // 遍历根 = scripts/ + plugins/（样例只种在这两棵树下；apps/packages 已随退役删除，不扫）
  for (const base of ['scripts', 'plugins']) {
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

  // —— import 边界面（plugins 只依赖 lib + lib-api 裸根）：单次扫描，逐样例断言 ——
  const impFixtures = FIXTURES.filter((f) => f.imp)
  if (impFixtures.length > 0) {
    const res = runNode('lints/lint-imports.mjs')
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
    for (const f of impFixtures) {
      const rel2 = relative(ROOT, join(ROOT, f.path)).split('\\').join('/')
      for (const msg of f.imp) {
        const lineHit = out
          .split('\n')
          .filter((l) => l.includes(rel2) && l.includes(msg))
        if (res.status === 0 || lineHit.length === 0) {
          failed = true
          console.error(
            `[selftest] FAIL ${f.path} 未被 import-lint 拦截（期望「${msg}」，exit=${res.status}）`,
          )
        } else {
          verified++
          console.log(`[selftest] ok ${f.path} → import-lint 拦截「${msg}」`)
        }
      }
    }
  }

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
  // —— 基线路径面（bug fcc6e0ed）：缺席容忍只留给缺省路径；显式传不存在的路径须报错非零退出 ——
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
  // 缺省路径缺席 → 容忍（缩空即删终态）：临时挪走真实基线，lint 不得报「基线路径不存在」而须正常跑完
  const baselineAbs = join(ROOT, 'lints', 'lint-tool-schema.baseline.json')
  const stashAbs = baselineAbs + '.selftest-stash'
  renameSync(baselineAbs, stashAbs)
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
    renameSync(stashAbs, baselineAbs)
  }
  // —— 计数级基线面（bug d295721c）：基线为「文件 → 违规条数」，基线内文件新增违规须逐条报出 ——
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
  //     （只查当前工作区拦不住的情形——判例 bug 36c1827e：游离 worktree 上的提交不属于任何分支）。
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
