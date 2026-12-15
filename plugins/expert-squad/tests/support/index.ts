// expert-squad 测试共享夹具库（service-fixture / dialect / handshake 单一入口）。
export { makeService, baseExpertEntry } from './service-fixture.js'
export { pinDialect } from './dialect.js'
export {
  fakeSquadCtx,
  fakeContext,
  stubCtx,
  makeEventBus,
  makeSubagentsStartFace,
  type Dispose,
  type EffectCallback,
  type SquadCtx,
  type SquadCtxMembers,
  type PluginEventEmit,
  type PluginEventOn,
} from './handshake.js'
