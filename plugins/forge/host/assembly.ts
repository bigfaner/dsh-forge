// forge 防双激活守卫薄 host 配置面——patch 直写化后本文件只剩 forge config 与包
// 说明符常量：cordis.patch.yml 即手写正本。

/** forge 统一 schema（最终形：home 唯一键——不设 db/tasksHome 覆写键） */
export interface ForgeConfig {
  home?: string
}

/** forge 包说明符（skills 自锚 resolve 锚——只依赖 forge 自己，三档通刷） */
export const FORGE_PKG_SPECIFIER = '@dsh-forge/forge'
