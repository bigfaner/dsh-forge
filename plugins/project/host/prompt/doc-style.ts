// forge:doc-style 文档风格段渲染（prompt-consolidation design 二/三/4.1——段归属自 lib/api
// 迁回 project 插件，正文以 prompts/doc-style.md 为正本，经构建期内联为字符串常量）。
// 渲染 = 占位符替换（<ADR 目录>——可查 = <文档根>adr<sep>，不可查退 .forge/adr/）+ lib/api
// wrapXmlBlock 标签包裹（doc-style 标签——XML_TAGS 封闭集单源；标签行独立成 HTML 块）。
// 注意：SystemPrompt 段文本默认 {{var}} 插值（未知引用会炸渲染）——文本禁用裸 {{。

import { DOC_STYLE_XML_TAG } from "@dsh-forge/lib-api/tools/doc-style";
import { replacePromptPlaceholders } from "@dsh-forge/lib-api/tools/prompt-placeholder";
import { wrapXmlBlock } from "@dsh-forge/lib-api/tools/wrap-xml-block";
import { DOC_STYLE_MD } from "./prompts.js";

/** 段名（prompt-consolidation 段序表：forge:doc-style） */
export const FORGE_DOC_STYLE_SECTION_NAME = "forge:doc-style";

/** 段序（prompt-consolidation 段序表：520——tenets 之后相邻） */
export const FORGE_DOC_STYLE_SECTION_ORDER = 520;

/** 段渲染入参（ADR 落点目录——行尾带分隔符；缺席 = 目录不可查退路） */
export interface DocStyleSectionVars {
  /** ADR 目录（<文档根>adr<sep>——缺席退相对根记法 .forge/adr/） */
  readonly adrDir?: string;
}

/** 目录不可查退路值（spec 占位符替换表逐字） */
const FALLBACK_ADR_DIR = ".forge/adr/";

/**
 * forge:doc-style 段全文（零条件句——纯占位符替换 + 标签包裹；常驻段主/子同一文本）。
 */
export function renderDocStyleSection(vars: DocStyleSectionVars = {}): string {
  const body = replacePromptPlaceholders(DOC_STYLE_MD, { "ADR 目录": vars.adrDir ?? FALLBACK_ADR_DIR });
  return wrapXmlBlock(DOC_STYLE_XML_TAG, body);
}
