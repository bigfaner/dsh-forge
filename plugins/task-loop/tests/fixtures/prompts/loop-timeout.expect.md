【任务循环·超时】dispatch-loop-hardening

- 进度：已完成 6 · 待处理 1 · 已阻塞 1
- 处置：用 rescue-task-loop 技能处置已阻塞任务；确认前置可满足后调 dispatch_task(resume=true) 重开循环
- 取证：用 query_task 查已阻塞任务的执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录
- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2

任务级：dispatch-loop-hardening/3.3

- 原因：样式令牌缺席，渲染回落默认值。
- 已做：提交 3f2a1c9
- 续跑说明：`C:\rt\d\3.3\resume.md`
- 修复轮次：第 2 次修复后仍阻塞
- 复发：同一处阻塞已复发 2 次
- 归类：同族复发（前驱 bug-a）
- 疑似同族候选：3 条
- 材料：`C:\rt\d\3.3\_incident\`