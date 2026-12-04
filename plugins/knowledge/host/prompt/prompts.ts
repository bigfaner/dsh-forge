// 提示词正本常量集中导出点——prompts/<kebab>.md 经构建期内联（md-inline 读取器）
// 生成的字符串常量，命名 <KEBAB 转 UPPER_SNAKE>_MD。仅本插件内消费，不入 package
// exports（提示词是插件内部事实）；渲染函数设计为「md 文本 + 运行期事实」纯函数，
// 本模块常量只做薄接线。
import knowledge from "../../prompts/knowledge.md";

export const KNOWLEDGE_MD = knowledge;
