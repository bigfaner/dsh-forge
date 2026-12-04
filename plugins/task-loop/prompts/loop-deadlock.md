【任务循环·挂起】<slug>

- 进度：已完成 <completed> · 待处理 <pending> · 已阻塞 <blocked>
<状态行>
- 处置：用 rescue-task-loop 技能逐个处置，处置完后重开循环
- 取证：逐个任务用 query_task 查执行记录与前置任务；归类指向的前驱缺陷用 get_bug 读；再读材料目录
- 续跑：dispatch_task(slug="<slug>", resume=true)
<遗留行>

<任务级组>
