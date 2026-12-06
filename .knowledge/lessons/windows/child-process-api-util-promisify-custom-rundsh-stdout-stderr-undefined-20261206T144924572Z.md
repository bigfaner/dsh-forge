---
title: >-
  预载替换 child_process API 丢 util.promisify.custom：runDsh stdout/stderr 变
  undefined
summary: >-
  windows-hide-console 预载替换 execFile 后未透传 util.promisify.custom
  元数据，callback→promise 适配退化为仅解析 stdout 之外的默认形状，runDsh 消费侧解构 {stdout, stderr} 得
  undefined、TypeError 盖住真实报错。判例 bug 36064ba7（已修于 3ecf528c）；同族站点 4c16fa22
  仍欠修复。规避：预载保留 promisify.custom 透传 + 消费侧解构兜底。
keywords:
  - execfile
  - util.promisify
  - preload
  - windows-hide-console
  - child_process
  - rundsh
  - undefined
  - typeerror
id: child-process-api-util-promisify-custom-rundsh-stdout-stderr-undefined
status: unconfirmed
version_ts: '2026-12-06T14:49:24.572Z'
updated: '2026-12-06T14:49:24.572Z'
type: pitfalls
candidate_of: forge-pluginization-architecture
---
## 结论

Windows 宿主上为压「pnpm 弹黑窗」引入的 `windows-hide-console` 预载替换了 `child_process.execFile`，但替换函数没带原版的 `util.promisify.custom` 符号——`promisify(execFile)` 走默认适配，promise 结果形状与原版不同；`runDsh` 消费侧按 `{ stdout, stderr } = await runDsh(...)` 解构得 `undefined`，后续属性访问抛 TypeError，**把 15 例真实断言报错全部盖住**，归因被迫多走一轮探针定位。

两层教训：

1. 预载/monkey-patch `child_process` API 时必须透传 `util.promisify.custom`（及原函数的其它元数据），否则所有 promisify 消费点静默变形状。
2. `runDsh` 类消费侧对解构结果做兜底（undefined 时报原始 exit/code 而非二次 TypeError）——红因直出可省一轮探针。

## 适用条件

- 任何预载/monkey-patch `execFile`/`exec`/`spawn` 的场景（Electron 主进程隐藏控制台、Windows 无窗启动等）。
- promisify 包装的 child_process API 的所有消费侧。

## 反例边界

- 未被预载替换的原生 execFile 不受影响。
- 消费侧不用 promisify（纯 callback）路径不触发；但替换函数本身仍可能丢属性，勿以「我不用 promisify」为由省元数据透传。

## 来源锚点

- bug `36064ba7`：修复前 bundle 取证 15 例失败全是它；修复提交 `3ecf528c`（建模报告「已排除」节确证）。
- 同族站点 bug `4c16fa22`：同类预载站点仍欠修复，待治理。
- 预载由主会话早先引入——引入宿主级预载前应核对被替换 API 的元数据契约。
