// maskComments 模板插值脱同步回归测试（bug c3acffd5）：含 `${...}` 插值的模板字面量
// 之后扫描器脱同步，注释区间漏收或误收。逐样本断言 maskComments 输出 = 源码中
// 注释区间逐字置空（长度保持），不在此处的 `//`（如字符串里的 URL）必须原样保留。
// 样本来源：任务 3.3 worker 探针 3.3-probe-template.mjs 的 8 个脱同步样本 + 行/块注释、
// 多行模板、嵌套模板、连续插值、JSDoc 中的 `}`。
import { describe, expect, it } from 'vitest'
import { loadTs, maskComments } from '../../lints/lint-comment-density.mjs'

const ts = loadTs()

/** 注释区间期望形态：把指定注释文本逐字符换成空格（换行保留） */
const withMasked = (src: string, comments: readonly string[]): string => {
  let out = src
  for (const c of comments) out = out.replace(c, c.replaceAll(/[^\n]/g, ' '))
  return out
}

describe('maskComments 模板插值不脱同步', () => {
  const cases: readonly {
    name: string
    src: string
    comments: readonly string[]
  }[] = [
    {
      name: '最简插值后跟行注释',
      src: 'const a = `x${b}y`;\n// tail comment\n',
      comments: ['// tail comment'],
    },
    {
      name: '插值后跟行注释与块注释',
      src: 'const a = `x${b}y`;\n// line note\n/* block\nnote */\nconst c = 1;\n',
      comments: ['// line note', '/* block\nnote */'],
    },
    {
      name: '插值后字符串含 // 与尾随注释',
      src: 'const a = `x${b}y`;\nconst u = "https://x.y/z"; // real comment\n',
      comments: ['// real comment'],
    },
    {
      name: '多行模板',
      src: 'const a = `x${b}\nmore ${c}\ntail`;\n// after\n',
      comments: ['// after'],
    },
    {
      name: '嵌套模板字面量作参数',
      src: 'const a = `x${f(`inner`) }y`;\n// after\n',
      comments: ['// after'],
    },
    {
      name: '嵌套插值模板（内层插值含自己的 }）',
      src: 'const a = `a${`b${c}d`}e`;\n// after\n',
      comments: ['// after'],
    },
    {
      name: '插值内对象字面量与代码 } 不被误当模板续体',
      src: 'const a = `x${f({ k: 1 })}y`;\nconst b = { k: 2 };\n// after\n',
      comments: ['// after'],
    },
    {
      name: '连续多个插值',
      src: 'const a = `${a}${b}${c}`;\n// after\n',
      comments: ['// after'],
    },
    {
      name: '三元与 instanceof 插值',
      src: 'const a = `x${c instanceof Error ? c.m : String(c)}y`;\n// after\n',
      comments: ['// after'],
    },
    {
      name: 'JSDoc 中的 } 后接插值模板',
      src: '/**\n * doc with }\n */\nconst a = `x${b}y`;\n// after\n',
      comments: ['/**\n * doc with }\n */', '// after'],
    },
  ]

  for (const c of cases) {
    it(c.name, () => {
      expect(maskComments(c.src, ts)).toBe(withMasked(c.src, c.comments))
    })
  }

  it('模板外 URL 字符串不受注释剥离影响（无插值对照）', () => {
    const src = 'const u = "https://x.y/z"; // real comment\n'
    expect(maskComments(src, ts)).toBe(withMasked(src, ['// real comment']))
  })
})
