【任务循环·全部完成】dispatch-loop-hardening

- 进度：已完成 8 · 待处理 0 · 已阻塞 0
- 状态：循环已结束，待收口
- 规格：`Z:\project\dsh\dsh-forge\.forge\specs\dispatch-loop-hardening\spec.md`
- 修复轮次：已用 2
- 飞轮：一次通过率 60%（会话内自修不计返工，跨会话重新派发才计）· 返工增量比 20%（含排队与人工等待裁决时长，偏高）· 修正波次 3 · fix 密度 25% · 已超出阈值，阈值 6
- 超出阈值：复盘与沉淀照常完成，并登记卷宗
- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2

收口分三段，前一段完成才进下一段。点名专家按 forge:commander 派发，同时不超过 3 位。

① 评审与决断

- 评审：按评审组名单派 3 位
- 1. spec-reviewer：核查全部 Goal，逐个调 review_goal 提交结论（passed 则 Goal 进入 awaiting_confirmation；failed 须带 gap_note，Goal 回到 in_progress）；另用 list_tasks 查本容器内带源任务的 fix 与 disc 任务，逐个审是否偏离 spec 正文与 AC
- 2. architecture-reviewer：出书面的架构评审结论
- 3. code-reviewer：出书面的代码评审结论
- 决断：只分阻塞与非阻塞。review_goal 判 failed，或评审指出验收判据未满足、spec 目标未达成、架构分层被破坏、动态追加的改动超出 spec 正文或 AC，都算阻塞；其余是非阻塞
- 非阻塞项：用 record_bug 逐条登记，不建修复任务
- 阻塞项：用 add_tasks 建修复任务（brief 写评审结论与复现步骤，acceptance_criteria 写通过条件），再调 dispatch_task(resume=true) 重开循环；本轮到此为止，不做②③

② 复盘与沉淀（无阻塞项时）

- 复盘：派 retro-reviewer 一位，逐任务归因。输入：三份评审结论、本段各行、结算消息里的复盘材料、`C:\Users\panda\AppData\Roaming\dsh-desktop\harness\forge\projects\demo-project\injection-contract-demo\dispatch.jsonl`、`C:\Users\panda\AppData\Roaming\dsh-desktop\harness\forge\projects\demo-project\injection-contract-demo` 下各任务目录的执行日志、list_tasks 查到的带源任务及其处置记录、本次循环产出的探针与 Spike
- 沉淀：委派 knowledge-curator，以复盘结论为输入；回填本批 bug 台账的终态
- 收口：复盘、沉淀、台账回填齐备后，用 record_impl_checkpoint 记 retro-done

③ 呈报

- 读取：呈报前经 query_spec（include 取 goals 与 latestReviews）读各 Goal 的当前状态与最新复核结论
- 呈报：提交验收材料，含 AC 投影、提交清单、评审结论、复盘要点；逐 Goal 列明已自动确认（retro-done 自动确认为 completed）与未确认的 Goal；不以提问工具等待确认