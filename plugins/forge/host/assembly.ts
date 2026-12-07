// forge 防双激活守卫薄 host 配置面（forge-deep-pack 1.4 遗形收敛——patch 直写化后
// 本文件只剩在场守卫消费的具名服务键与 forge config 类型；派发映射原 derivePluginConfigs
// 面已随生成器退役，cordis.patch.yml 即手写正本）。

/** forge 统一 schema（最终形：home 唯一键——不设 db/tasksHome 覆写键） */
export interface ForgeConfig {
  home?: string
}

/**
 * 五件在场标记服务键（各件 provide 的具名服务正源）：project = forge.projects 五缝
 * （点分缝，PROJECT_SEAM_KEYS.projects 同值——camelCase forgeProjects 恒 miss 判例钉死）；
 * spec = forgeSpecs；task-loop = forgeTasks；expert-squad = experts；knowledge = knowledge。
 * 值与 lib 单源常量（FORGE_TASKS/SPECS_SERVICE_KEY、EXPERTS_SERVICE_KEY）同值；守卫
 * 已改逐键直读（lib 常量/字面量直接作 reflect.get 实参——接线锚可命中），本表不再参与
 * 守卫拼键，保留导出供测试对账 pin（tests/install-mutex.test.ts）。
 */
export const PRESENCE_SERVICE_KEYS = {
  project: 'forge.projects',
  spec: 'forgeSpecs',
  'task-loop': 'forgeTasks',
  'expert-squad': 'experts',
  knowledge: 'knowledge',
} as const

export type ComposedKey = keyof typeof PRESENCE_SERVICE_KEYS

// ── INV-3 安装互斥守卫判据单源（bug ef3e92ea——forge-aggregate-bundle 1.32）──
/**
 * forge 组合标记服务键（forge apply 激活期 provide——成员 apply 守卫消费点现查）：
 * bundle 正常装载路径成员行先经 forge apply（六插行序 = forge-bundle 首）拿到标记；
 * solo 越装行（无 comboMark）现查到标记即 loud-fail。成员包零 import 本常量
 * （no-cross-plugin-imports 红线）——同值字面量对账 pin 归 tests/install-mutex.test.ts。
 */
export const FORGE_COMBO_SERVICE_KEY = 'forgeCombo'

// ── skills 自锚（P0 核销 #5 处方 C——forge-deep-pack 1.6；1.14 返工落点 dist）──
/** forge 包说明符（skills 自锚 resolve 锚——只依赖 forge 自己，三档通吃） */
export const FORGE_PKG_SPECIFIER = '@dsh-forge/forge'
