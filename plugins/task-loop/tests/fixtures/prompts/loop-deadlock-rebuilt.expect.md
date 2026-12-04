【任务循环·挂起】dispatch-loop-hardening

- 进度：已完成 5 · 待处理 0 · 已阻塞 1
- 状态：循环受阻——进程重启后循环无法续跑
- 处置：用 rescue-task-loop 技能逐个处置，处置完后重开循环
- 取证：逐个任务用 query_task 查执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录
- 续跑：dispatch_task(slug="dispatch-loop-hardening", resume=true)
- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2

任务级：dispatch-loop-hardening/3.2