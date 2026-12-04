// *.md 提示词正本模块声明——构建期由 md-inline 读取器内联为字符串常量（TS 官方
// wildcard 模块机制）。随 host 编译单元收录（tsconfig include "host"）。
declare module "*.md" {
  const content: string;
  export default content;
}
