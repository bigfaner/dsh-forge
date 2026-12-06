---
title: Windows ParentProcessId 保留创建值：父亡仍可按其 pid 检索后代
summary: >-
  Win32_Process.ParentProcessId 保留进程创建时的父 pid，父进程退出后仍可按该 pid 过滤查到全部后代——Electron
  启动器拉起宿主后自退的形态下靠它定位长命宿主。
keywords:
  - win32_process
  - parentprocessid
  - 进程树
  - wmi
  - electron
  - windows
id: windows-parentprocessid-pid
status: unconfirmed
version_ts: '2026-12-06T04:49:13.428Z'
updated: '2026-12-06T04:49:13.428Z'
type: facts
candidate_of: windows
slug_hint: windows-parentprocessid-survives-parent-exit
---
# Windows ParentProcessId 保留创建值：已亡父进程的后代仍可按其 pid 检索

- **事实**：`Win32_Process` 的 `ParentProcessId` 是进程创建那一刻的父 pid 快照，父进程此后退出不清除。父已亡时仍可 `Get-CimInstance Win32_Process -Filter "ParentProcessId=<pid>"` 按该 pid 查到全部后代。
- **用法**：Electron 启动器「拉起宿主后自退」形态下，state 只留了启动器 pid——直接按该 pid 过滤即可定位长命宿主进程，不需要逐层爬活树。
- **适用条件**：Windows WMI/CIM；需要的是「创建时的父子关系」而非「当前存活父进程」。
- **反例边界**：pid 复用窗口内可能误配对（低风险但存在）；该字段不提供祖孙递归，多级树需逐层查询。依赖「进程挂到已亡父下」以外的重组机制（如服务托管）时不成立。
- **来源锚点**：test-host-toolchain 容器 fix-7（提交 bff19761，state 须记长命宿主 pid 而非已亡启动器）；该事实是架构评审阻塞 2「父已亡则后代不可达」被真机证据证伪的依据。
