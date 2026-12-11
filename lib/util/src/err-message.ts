// 跨域零语义小件（定位：基础）——forge 业务域消费的最小助手单源。
// errMessage/errorMessage/内联三元 收编单 util。

/** 错误值的消息面（Error 取 message，其余 String 化——记账/包装/降级日志统一口径） */
export function errMessage<E>(e: E): string {
  return e instanceof Error ? e.message : String(e)
}
