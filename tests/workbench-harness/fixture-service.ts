// 夹具替身：宿主工作台服务面（仅测试目录——正式装配零测试开关，替身不进 plugins/forge/dist）。
import type { ForgeWorkbenchServiceFace } from '../../plugins/forge/ui/workbench/skeleton/slots.js'

export const fixtureService: ForgeWorkbenchServiceFace = {
  register: () => () => {},
}
