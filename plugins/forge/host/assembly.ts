// forge 防双激活守卫薄 host 配置面（forge-deep-pack 1.4 遗形收敛——patch 直写化后
// 本文件只剩 forge config 与包说明符常量；派发映射原 derivePluginConfigs 面已随生成
// 器退役，cordis.patch.yml 即手写正本；在场守卫具名服务键已随 M2 在场问询事件退役）。

/** forge 统一 schema（最终形：home 唯一键——不设 db/tasksHome 覆写键） */
export interface ForgeConfig {
  home?: string
}

// ── skills 自锚（P0 核销 #5 处方 C——forge-deep-pack 1.6；1.14 返工落点 dist）──
/** forge 包说明符（skills 自锚 resolve 锚——只依赖 forge 自己，三档通刷） */
export const FORGE_PKG_SPECIFIER = '@dsh-forge/forge'
