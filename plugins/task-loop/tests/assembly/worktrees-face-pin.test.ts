// lazyWorktreesFace 组合根 pin 入口（task-loop 侧）——套件本体收敛到根 tests/support 模板
// （plugins-remediation-m2c 3.3 同型收敛；归一取法本身不测即「forgeFaceOf 漏网同型」
// 结构——形状漂移 RED 钉，与 plugins/spec 两侧 pin 对锁同型形状）。
import { lazyWorktreesFace } from '../../host/assembly/typert-remotes.js'
import type { HostCtxFace } from '../../host/faces.js'
import { worktreesFacePinSuite } from '../../../../tests/support/worktrees-face-pin.template.js'

worktreesFacePinSuite({
  plugin: 'task-loop',
  // 措辞归属：task-loop 侧原文标题措辞（spec 侧为「f5 键族同径」）——M2 查询化后措辞随取法更新
  keyPinNote: 'M2 project-ports 查询同径',
  lazyWorktreesFace: (ctx) => lazyWorktreesFace(ctx as HostCtxFace),
})
