// pdfjs-dist legacy 子路径无类型声明（包 manifest 仅 "." 有 types）——bundle 后字面量
// 动态 import 需要 ambient 形态收口；声明覆盖 host/convert/pdf.ts 消费的全部成员
// （GlobalWorkerOptions / getDocument 及返回的 loading task / 文档 / 页面 / 文本内容形状），
// 与 pdfjs-dist 4.10 运行期形状核销一致，零逃逸类型。
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  /** 文本内容项（getTextContent 产物消费子集：str + hasEOL） */
  export interface TextContentItem {
    readonly str?: string
    readonly hasEOL?: boolean
  }

  /** 页面文本内容 */
  export interface TextContent {
    readonly items: readonly TextContentItem[]
  }

  /** 单页代理（文本提取消费面） */
  export interface PDFPageProxy {
    getTextContent(): Promise<TextContent>
  }

  /** 文档代理（页数 / 取页 / 销毁） */
  export interface PDFDocumentProxy {
    readonly numPages: number
    getPage(n: number): Promise<PDFPageProxy>
    destroy(): Promise<void>
  }

  /** getDocument 返回的装载任务（promise 承载文档代理） */
  export interface PDFDocumentLoadingTask {
    readonly promise: Promise<PDFDocumentProxy>
  }

  /** worker 配置槽（legacy build Node 直用恒不触达，声明占位保持面完整） */
  export interface GlobalWorkerOptions {
    readonly workerSrc: string
  }

  export const GlobalWorkerOptions: GlobalWorkerOptions

  export function getDocument(src: {
    readonly data: Uint8Array
    readonly useWorkerFetch: boolean
    readonly isEvalSupported: boolean
    readonly disableFontFace: boolean
  }): PDFDocumentLoadingTask
}
