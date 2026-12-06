// 裸目录装载探针（spec §2「裸目录装载探针」；AC：dist/host 无 node_modules 可装载、
// 不含 @deepseek-ai/dsh-tools 内联副本）：
// - 先自行构建（node ../../scripts/plugin-bundle.mjs host，run-once），dist/host 拷入裸目录
//   （type:module）后经纯 node 子进程动态 import——不经 vitest 运行器装载（vite interop
//   对内联 CJS default 形态失真，纯 node 才是安装代装载语义）；子进程清空 NODE_OPTIONS
//   防运行器钩子串扰。
// - 外置豁免面（INLINE_EXEMPT）：cordis / dsh-tools 探针目录内以目录链接指向真实安装包
//   （替代宿主解析面）；gray-matter 为真实外部依赖（bundle external），同样补链接。
//   dsh-tools 外置（bug 5bc6d3c9：位置敏感自引用，内联后模块加载即抛错）。
// - 清理序（bug f5f5c953）：先非递归摘掉链接本身（Windows junction 用 rmdirSync，非 Windows
//   用 unlinkSync——bug 14599577：对目录符号链接 rmdirSync 抛 ENOTDIR），再删临时目录；
//   禁止在含目录链接的目录上递归删除——会穿透链接清空真实安装包。
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const PKG_DIR = join(import.meta.dirname, '..')
const ROOT = join(PKG_DIR, '..', '..')
const DIST_HOST = join(PKG_DIR, 'dist', 'host')

// INLINE_EXEMPT（scripts/bundle.config.mjs）——裸目录解析面以目录链接补齐；
// gray-matter 是真实外部依赖（bundle.config external 面），一并补齐
const EXTERNAL_PACKAGES = ['cordis', 'dsh-tools']
const EXTERNAL_UNSCOPED = ['gray-matter']

/** 先非递归摘链接本身再删目录（bug f5f5c953 / 14599577——不照抄 markdown-kit 探针） */
function removeDirLink(link: string): void {
  if (process.platform === 'win32') rmdirSync(link)
  else unlinkSync(link)
}

/** 递归收集 dist/host 下全部 js 文件（内联副本断言的扫描面） */
function jsFilesOf(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) jsFilesOf(p, out)
    else if (ent.name.endsWith('.js')) out.push(p)
  }
  return out
}

describe('dist/host 裸目录装载（零 node_modules + 纯 node 子进程）', () => {
  it(
    'bundle 后裸目录动态 import 入口装载成功；dsh-tools 外置（无内联副本）',
    { timeout: 120_000 },
    () => {
      // 先自行构建（run-once）
      const build = spawnSync(
        process.execPath,
        [join(ROOT, 'scripts', 'plugin-bundle.mjs'), 'host'],
        {
          cwd: PKG_DIR,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 100_000,
          windowsHide: true,
        },
      )
      expect(
        build.status,
        `plugin-bundle host 失败：${build.stderr?.toString().slice(0, 400)}`,
      ).toBe(0)
      const entry = join(DIST_HOST, 'index.js')
      expect(existsSync(entry), 'dist/host/index.js 缺席').toBe(true)

      const bare = mkdtempSync(join(PKG_DIR, 'tests', '.tmp-dist-probe-'))
      // 链接落点提升到 try 外——finally 的清理序需要它（先摘链接再删目录）
      const scopedDir = join(bare, 'node_modules', '@deepseek-ai')
      const links: string[] = []
      try {
        cpSync(DIST_HOST, join(bare, 'dist', 'host'), { recursive: true })
        writeFileSync(
          join(bare, 'package.json'),
          JSON.stringify({ type: 'module' }),
          'utf8',
        )
        mkdirSync(scopedDir, { recursive: true })
        for (const name of EXTERNAL_PACKAGES) {
          const real = join(PKG_DIR, 'node_modules', '@deepseek-ai', name)
          expect(existsSync(real), `真实安装包缺席：@deepseek-ai/${name}`).toBe(
            true,
          )
          const link = join(scopedDir, name)
          symlinkSync(
            real,
            link,
            process.platform === 'win32' ? 'junction' : 'dir',
          )
          links.push(link)
        }
        for (const name of EXTERNAL_UNSCOPED) {
          const real = join(PKG_DIR, 'node_modules', name)
          expect(existsSync(real), `真实安装包缺席：${name}`).toBe(true)
          const link = join(bare, 'node_modules', name)
          symlinkSync(
            real,
            link,
            process.platform === 'win32' ? 'junction' : 'dir',
          )
          links.push(link)
        }

        // 断言一：dist/host 无 dsh-tools 内联副本——presentationMeta 是 dsh-tools 校验
        // 文案特有标识（knowledge 源码零出现）；内联即出现在 bundle 文本中。
        const distFiles = jsFilesOf(join(bare, 'dist', 'host'))
        expect(distFiles.length, 'dist/host 无 js 产物').toBeGreaterThan(0)
        const inlined = distFiles.filter((f) =>
          readFileSync(f, 'utf8').includes('presentationMeta'),
        )
        expect(
          inlined,
          `dsh-tools 内联副本泄漏：${inlined.join(', ')}`,
        ).toEqual([])

        // 断言二：纯 node 子进程动态 import 装载成功
        const probeUrl = `file://${join(bare, 'dist', 'host', 'index.js').replace(/\\/g, '/')}`
        const script = `
        const write = (data) => import('node:fs').then((fs) =>
          fs.writeFileSync(${JSON.stringify(join(bare, 'probe-result.json'))}, JSON.stringify(data)));
        import(${JSON.stringify(probeUrl)}).then((m) =>
          write({ ok: true, hasDefault: typeof m.default === "function" })
        ).catch((e) => write({ ok: false, error: String(e && e.stack ? e.stack : e) }));
      `
        const scriptPath = join(bare, 'probe.mjs')
        writeFileSync(scriptPath, script, 'utf8')
        spawnSync(process.execPath, [scriptPath], {
          cwd: bare,
          env: { ...process.env, NODE_OPTIONS: '' },
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 60_000,
          windowsHide: true,
        })
        const result = JSON.parse(
          readFileSync(join(bare, 'probe-result.json'), 'utf8'),
        ) as {
          ok?: boolean
          hasDefault?: boolean
          error?: string
        }
        expect(
          result.ok,
          `裸目录装载失败：${result.error?.slice(0, 400)}`,
        ).toBe(true)
        expect(
          result.hasDefault,
          '插件 default 导出缺席（cordis 插件工厂应为函数）',
        ).toBe(true)
      } finally {
        // 清理序（bug f5f5c953）：先非递归摘链接本身，再删临时目录——禁止对含目录链接的
        // 目录递归删除（穿透链接清空真实安装包）
        for (const link of links) {
          if (existsSync(link)) removeDirLink(link)
        }
        rmSync(bare, { recursive: true, force: true })
      }
    },
  )
})
