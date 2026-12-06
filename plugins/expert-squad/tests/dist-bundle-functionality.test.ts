// 裸目录装载探针（spec §2「裸目录装载探针」；AC：expert-squad 的 dist/host 产物在
// 无 node_modules 的目录可装载）：
// - 先自行构建（node ../../scripts/plugin-bundle.mjs host，run-once），dist/host 拷入裸目录
//   （type:module）后经纯 node 子进程动态 import——不经 vitest 运行器装载（vite interop
//   对内联 CJS default 形态失真，纯 node 才是安装代装载语义）；子进程清空 NODE_OPTIONS
//   防运行器钩子串扰。
// - 外置面（bundle.config host external：@deepseek-ai/* 整体 + chokidar/gray-matter）：
//   探针目录内以目录链接指向真实安装包（替代宿主解析面）。链接集按 dist/host 产物实扫
//   收集（@deepseek-ai/* 通配外置，无固定名单），dsh-tools 在列即随之外置（bug 5bc6d3c9：
//   位置敏感自引用，内联后模块加载即抛错）。
// - 清理序（bug f5f5c953）：先非递归摘掉链接本身（Windows junction 用 rmdirSync，非
//   Windows 用 unlinkSync——bug 14599577：对目录符号链接 rmdirSync 抛 ENOTDIR），再删
//   临时目录；禁止在含目录链接的目录上递归删除——会穿透链接清空真实安装包。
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

/** 递归收集 dir 下全部 js 文件（外置 import 名实扫的扫描面） */
function jsFilesOf(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) jsFilesOf(p, out)
    else if (ent.name.endsWith('.js')) out.push(p)
  }
  return out
}

/** 从 bundle 文本实扫外置 import 的裸包名（@deepseek-ai/* 通配外置 → 无固定名单可抄） */
function externalPackagesOf(files: string[]): string[] {
  const names = new Set<string>()
  for (const f of files) {
    const text = readFileSync(f, 'utf8')
    // 只认 import 语句的指定符（from "x" / import("x")）——普通字符串字面量不算解析面
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)"([^"]+)"/g)) {
      const spec = m[1]
      if (spec === undefined) continue
      if (
        spec.startsWith('@deepseek-ai/') ||
        spec === 'chokidar' ||
        spec === 'gray-matter'
      ) {
        names.add(spec)
      }
    }
  }
  return [...names].sort()
}

/** 先非递归摘链接本身再删目录（bug f5f5c953 / 14599577） */
function removeDirLink(link: string): void {
  if (process.platform === 'win32') rmdirSync(link)
  else unlinkSync(link)
}

describe('dist/host 裸目录装载（零 node_modules + 纯 node 子进程）', () => {
  it(
    'bundle 后裸目录动态 import 入口装载成功；@deepseek-ai/* 外置（以目录链接补齐解析面）',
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
      const distFiles = jsFilesOf(DIST_HOST)
      expect(distFiles.length, 'dist/host 无 js 产物').toBeGreaterThan(0)

      const bare = mkdtempSync(join(PKG_DIR, 'tests', '.tmp-dist-probe-'))
      // 链接落点提升到 try 外——finally 的清理序需要它（先摘链接再删目录）
      const links: string[] = []
      try {
        cpSync(DIST_HOST, join(bare, 'dist', 'host'), { recursive: true })
        writeFileSync(
          join(bare, 'package.json'),
          JSON.stringify({ type: 'module' }),
          'utf8',
        )

        const externalNames = externalPackagesOf(distFiles)
        expect(
          externalNames.length,
          'dist/host 未检出外置 import（外置面漂移？）',
        ).toBeGreaterThan(0)
        const scopedDir = join(bare, 'node_modules', '@deepseek-ai')
        mkdirSync(scopedDir, { recursive: true })
        for (const spec of externalNames) {
          const real = join(PKG_DIR, 'node_modules', ...spec.split('/'))
          expect(existsSync(real), `真实安装包缺席：${spec}`).toBe(true)
          const link = join(bare, 'node_modules', spec)
          mkdirSync(join(link, '..'), { recursive: true })
          symlinkSync(
            real,
            link,
            process.platform === 'win32' ? 'junction' : 'dir',
          )
          links.push(link)
        }
        // dsh-tools 外置保续：依赖声明在位后，bundle 对它的 import 保持外置指向官方包名
        // （bug 5bc6d3c9：该包位置敏感自引用，内联后模块加载即抛错）
        expect(
          externalNames.includes('@deepseek-ai/dsh-tools') ||
            distFiles.every(
              (f) => !readFileSync(f, 'utf8').includes('presentationMeta'),
            ),
          'dsh-tools 内联副本泄漏（presentationMeta 为其校验文案特有标识）',
        ).toBe(true)

        // 纯 node 子进程动态 import 装载成功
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
