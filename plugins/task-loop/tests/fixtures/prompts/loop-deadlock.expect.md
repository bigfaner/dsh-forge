【任务循环·挂起】dispatch-loop-hardening

- 进度：已完成 5 · 待处理 0 · 已阻塞 3
- 状态：循环受阻——没有可执行的任务，已阻塞 3 个
- 处置：用 rescue-task-loop 技能逐个处置，处置完后重开循环
- 取证：逐个任务用 query_task 查执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录
- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)

任务级：dispatch-loop-hardening/3.2

- 原因：前置任务 3.1 未收口，接口形状未定。
- 已做：提交 3f2a1c9
- 续跑说明：`C:\rt\d\3.2\resume.md`
- 修复轮次：第 2 次修复后仍阻塞
- 复发：同一处阻塞已复发 2 次
- 归类：同族复发（前驱 bug-a）
- 疑似同族候选：3 条
- 材料：`C:\rt\d\3.2\_incident\`

任务级：dispatch-loop-hardening/3.3

- 原因：依赖 3.2 的接口形状。

任务级：dispatch-loop-hardening/4.1