// 提示词正本常量集中导出点——prompts/<kebab>.md 经构建期内联（md-inline 读取器）
// 生成的字符串常量，命名 <KEBAB 转 UPPER_SNAKE>_MD。仅本插件内消费，不入 package
// exports（提示词是插件内部事实）；渲染函数设计为「md 文本 + 运行期事实」纯函数，
// 本模块常量只做薄接线。
import tenetsCommunication from "../../prompts/tenets-communication.md";
import tenetsDocLocations from "../../prompts/tenets-doc-locations.md";
import docStyle from "../../prompts/doc-style.md";

export const TENETS_COMMUNICATION_MD = tenetsCommunication;
export const TENETS_DOC_LOCATIONS_MD = tenetsDocLocations;
export const DOC_STYLE_MD = docStyle;
