// dist bundle 功能等价探针（bug d00302ef 终局修——零运行时依赖 + host 半全 bundling）：
// dist 拷入裸目录（type:module）后经纯 node 子进程动态 import——三引擎
// （mammoth/pdfjs/mermaid）全自 dist 内联闭包解析，docx/pdf/mermaid 功能等价断言全绿。
// @deepseek-ai/dsh-tools 官方单例外置（bug 5bc6d3c9）：探针目录内以目录连接指向真实安装包。不经 vitest 运行器装载（vite interop 对内联 CJS default 形态失真——
// 纯 node 才是安装代装载语义）；子进程清空 NODE_OPTIONS 防运行器钩子串扰。
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildDocx, buildPdf } from './convert/fixtures.js'

const PKG_DIR = join(import.meta.dirname, '..', '..')
const DIST_INDEX = join(PKG_DIR, 'dist', 'host', 'index.js')

interface ProbeSteps {
  probe?: string
  docx?: { heading?: boolean; images?: number } | string
  'docx-invalid'?: string
  pdf?: { pages?: number; text?: boolean } | string
  mermaid?: boolean
}

// 按链接类型选摘除方式（bug 14599577）：目录符号链接（POSIX 探针分支）用 unlinkSync——
// rmdirSync 对目录符号链接抛 ENOTDIR；junction（win32 探针分支）保持 rmdirSync（判例 bug f5f5c953）。
// junction 在 lstat 下同样报 isSymbolicLink，无法运行时区分，故按创建分支的平台语义判定。
// 先摘链接再清裸目录——rmSync recursive 会穿透链接清到真实安装包，摘除方式不得改为递归穿链写法。
export function removeProbeDirLink(linkPath: string): void {
  if (process.platform === 'win32') rmdirSync(linkPath)
  else unlinkSync(linkPath)
}

describe('dist bundle 功能等价（零 node_modules 裸目录 + 纯 node 子进程）', () => {
  it(
    '三引擎自 dist 内联闭包解析：convertDocument docx/pdf + validateMermaid 全绿',
    { timeout: 60_000 },
    () => {
      expect(
        existsSync(DIST_INDEX),
        'dist 缺席——先 pnpm --filter @dsh-forge/markdown-kit build',
      ).toBe(true)
      const bare = mkdtempSync(join(import.meta.dirname, '.tmp-dist-probe-'))
      // 探针 junction 落点提升到 try 外——finally 的清理序需要它（见下方清理注释）
      const scopedDir = join(bare, 'node_modules', '@deepseek-ai')
      try {
        cpSync(join(PKG_DIR, 'dist'), join(bare, 'dist'), { recursive: true })
        writeFileSync(
          join(bare, 'package.json'),
          JSON.stringify({ type: 'module' }),
          'utf8',
        )
        // 官方单例外置（bug 5bc6d3c9）：dist/host 对 @deepseek-ai/dsh-tools 保持 import，解析路径
        // 由宿主提供——探针以目录连接把 @deepseek-ai/dsh-tools 指向真实安装包（替代宿主解析面）。
        mkdirSync(scopedDir, { recursive: true })
        symlinkSync(
          join(PKG_DIR, 'node_modules', '@deepseek-ai', 'dsh-tools'),
          join(scopedDir, 'dsh-tools'),
          process.platform === 'win32' ? 'junction' : 'dir',
        )
        const docxPath = join(bare, 'sample.docx')
        const pdfPath = join(bare, 'sample.pdf')
        writeFileSync(docxPath, buildDocx())
        writeFileSync(pdfPath, buildPdf(['Alpha page', 'Beta page']))
        const entryUrl = `file://${join(bare, 'dist', 'host', 'index.js').replace(/\\/g, '/')}`
        const script = `
        const { readFileSync, writeFileSync } = require('node:fs');
        const envSnapshot = { NODE_OPTIONS: process.env.NODE_OPTIONS ?? null, node: process.version };
        import(${JSON.stringify(entryUrl)}).then(async (m) => {
          const steps = {};
          const step = async (name, fn) => {
            try { steps[name] = await fn(); } catch (e) { steps[name] = 'ERR: ' + String(e && e.stack ? e.stack.split('\\n').slice(0, 2).join(' | ') : e); }
          };
          await step('probe', () => typeof m.convertDocxToMarkdown);
          await step('docx', async () => {
            const outcome = await m.convertDocxToMarkdown(readFileSync(${JSON.stringify(docxPath)}), { images: 'discard' });
            return { heading: outcome.markdown.includes('Quarterly Report'), images: outcome.imagesHandled };
          });
          await step('docx-invalid', async () => { try { await m.convertDocxToMarkdown(Buffer.from('x'), { images: 'discard' }); return 'no-error'; } catch (e) { return 'threw: ' + String(e.message).slice(0, 80); } });
          await step('pdf', async () => {
            const outcome = await m.convertPdfToMarkdown(readFileSync(${JSON.stringify(pdfPath)}));
            return { pages: outcome.pages, text: outcome.markdown.includes('Alpha page') };
          });
          await step('mermaid', async () => (await m.createValidateMermaidTool().execute({ source: 'flowchart TD\\n  A --> B', format: 'mermaid' })).ok);
          writeFileSync(${JSON.stringify(join(bare, 'probe-result.json'))}, JSON.stringify({ envSnapshot, steps }));
        }).catch((e) => {
          writeFileSync(${JSON.stringify(join(bare, 'probe-result.json'))}, JSON.stringify({ envSnapshot, error: String(e) }));
        });
      `
        const scriptPath = join(bare, 'probe.cjs')
        writeFileSync(scriptPath, script, 'utf8')
        const env = { ...process.env, NODE_OPTIONS: '' }
        spawnSync(process.execPath, [scriptPath], {
          cwd: bare,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 50_000,
        })
        const result = JSON.parse(
          readFileSync(join(bare, 'probe-result.json'), 'utf8'),
        ) as {
          envSnapshot?: { NODE_OPTIONS?: string | null; node?: string }
          steps?: ProbeSteps
          error?: string
        }
        const steps: ProbeSteps = result.steps ?? {}
        expect(
          steps.probe,
          `裸目录装载（convertDocx 导出函数）[${JSON.stringify(result.envSnapshot)}]`,
        ).toBe('function')
        expect(
          steps['docx-invalid'],
          'docx 非法输入应抛 zip 错误（mammoth 内联运行）',
        ).toMatch(/^threw: /)
        const docx: { heading?: boolean; images?: number } =
          typeof steps.docx === 'object' ? (steps.docx ?? {}) : {}
        expect(
          docx.heading,
          `docx 引擎（mammoth 内联）功能等价：${JSON.stringify(steps.docx)}`,
        ).toBe(true)
        expect(docx.images, 'docx 内嵌图片 discard 策略处理').toBeGreaterThan(0)
        const pdf: { pages?: number; text?: boolean } =
          typeof steps.pdf === 'object' ? (steps.pdf ?? {}) : {}
        expect(
          pdf.pages,
          `pdf 引擎（pdfjs 内联 + fake worker 随包）页数：${JSON.stringify(steps.pdf)}`,
        ).toBe(2)
        expect(pdf.text, 'pdf 文本提取功能等价').toBe(true)
        expect(
          steps.mermaid,
          `mermaid 引擎（内联）判决 ok：${steps.mermaid}`,
        ).toBe(true)
      } finally {
        // junction（win32）/ 目录符号链接（POSIX）摘除按链接类型选路（见 removeProbeDirLink）：
        // rmSync recursive 会穿透目录连接链，把真实安装包 node_modules/@deepseek-ai/dsh-tools
        // 的内容一并清空（判例：同 gate 内 index.test / validate-mermaid.schema.test 的
        // dsh-tools import 随机 Cannot find package）
        removeProbeDirLink(join(scopedDir, 'dsh-tools'))
        rmSync(bare, { recursive: true, force: true })
      }
    },
  )

  it('目录符号链接摘除用 unlink：链接移除且目标内容完好（POSIX 分支；win32 无权限建 dir symlink 时跳过）', () => {
    const canSymlink = (() => {
      try {
        const t = mkdtempSync(join(import.meta.dirname, '.tmp-symlink-probe-'))
        symlinkSync(t, join(t, 'self'), 'dir')
        rmSync(t, { recursive: true, force: true })
        return true
      } catch {
        return false
      }
    })()
    if (!canSymlink) return // Windows 无开发者权限/特权：无法构造目录符号链接，如实跳过
    const target = mkdtempSync(join(import.meta.dirname, '.tmp-symlink-probe-'))
    const linkPath = mkdtempSync(
      join(import.meta.dirname, '.tmp-symlink-probe-'),
    )
    try {
      writeFileSync(join(target, 'canary.txt'), 'payload', 'utf8')
      symlinkSync(target, join(linkPath, 'dsh-tools'), 'dir')
      // 旧行为（rmdirSync）在此处抛 ENOTDIR——新行为摘链接后目标完好
      removeProbeDirLink(join(linkPath, 'dsh-tools'))
      expect(existsSync(join(linkPath, 'dsh-tools'))).toBe(false)
      expect(readFileSync(join(target, 'canary.txt'), 'utf8')).toBe('payload')
    } finally {
      rmSync(linkPath, { recursive: true, force: true })
      rmSync(target, { recursive: true, force: true })
    }
  })
})
