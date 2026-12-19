# workbench-harness 夹具开关

独立壳（`e2e/playwright.workbench-harness.config.ts`）夹具页 URL 查询开关。全部只落本测试目录（`harness.tsx` / `page-faces.ts`），正式装配零触达——非产品能力，不得在正式代码或其它套件消费。

| 开关               | 用途                                                                                                                                                                                            | 取值                                   | 对应场景                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------- |
| `?delayed=1`       | 夹具数据挂载后异步到达（约 400ms 延迟），复现「数据异步到达后连线不出现」的真机时序；到货状态经 `data-dswf-fx-delay-loaded` 锚暴露                                                              | `1` = 开启延迟；缺省 = 数据同步在位    | `async-wires.spec.ts`（挂载时无数据、随后到达，连线出现且窗口尺寸变化重画） |
| `?wire-shape=real` | 夹具改用宿主真实 wire 形态数据：`forgeTasks.detail` 的 records 不带 acceptanceCriteria，判据在 detail 出参顶层；键集须与 `wire-captures/` 捕获对账（expert/priority/sourceTask 等恒出键不可删） | `real` = 真实形态；缺省 = 简化夹具形态 | `async-wires.spec.ts` 等 wire 形态用例（可与 `?delayed=1` 叠加）            |
| `?bugs-fail=1`     | 夹具 bugs 读面自挂载起持续失败，供请求风暴取证：调用次数有界、失败落「暂不可用 + 重试」态；`window.__fixturePerf.setBugsFailure(false)` 可运行期翻转                                            | `1` = 持续失败；缺省 = 正常返回        | `bugs-storm.spec.ts`（回归钉：不随帧/重渲染增长、重试恰好再读一次）         |

真机形态回归锚（`milestone-detail-realshape.spec.ts` / `roadmap-detail-realshape.spec.ts`）不依赖查询开关，走页面内固定锚进入。
