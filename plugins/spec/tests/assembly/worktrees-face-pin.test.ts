// lazyWorktreesFace 组合根 pin 入口（spec 侧）——套件本体收敛到根 tests/support 模板
// （plugins-remediation-m2c 3.3 同型收敛；归一取法本身不测即「forgeFaceOf 漏网同型」
// 结构——形状漂移 RED 钉，与 plugins/task-loop 两侧 pin 对锁同型形状）。
import { lazyWorktreesFace } from '../../host/assembly/typert-remotes.js'
import type { SpecHostContext } from '../../host/faces.js'
import { worktreesFacePinSuite } from '../../../../tests/support/worktrees-face-pin.template.js'

worktreesFacePinSuite({
  plugin: 'spec',
  // 措辞归属：spec 侧原文标题措辞（task-loop 侧为「M2 project-ports 查询同径」）——M2 查询化后措辞随取法更新
  keyPinNote: 'f5 键族同径',
  // 模板面以劣形 ctx 桩驱动（劣形矩阵语义），按宿主 ctx 消费面投影装载
  lazyWorktreesFace: (ctx) => lazyWorktreesFace(ctx as SpecHostContext),
})
