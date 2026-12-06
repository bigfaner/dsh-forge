【任务循环·连续失败】dispatch-loop-hardening

- 事件：启动子代理连续失败 3 次
- 阶段：启动子代理
- 错误：ENOSPC: no space left on device
- 处置：先查环境（进程、内存、磁盘）；排除后调 dispatch_task(resume=true) 重开循环。当前实例不会自动恢复
- 遗留：重启前遗留的已挂起任务：dispatch-loop-hardening/3.3、dispatch-loop-hardening/4.2