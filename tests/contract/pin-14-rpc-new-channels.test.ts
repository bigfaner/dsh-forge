// G1 pin ㉒（M3 pin 池扩池 #22，任务 5.1；host-and-packages-retirement 1.7 改锚）：RPC 新通道
// allowlist 两处一体一致性。
// 权威：tech-design Appendix「契约面 pin 扩池」第 22 项（RPC 新通道 allowlist——
// settings / features.listDocs）+ §Interface 4（contracts → 消费面两处一体，禁单侧私改）
// + docs/conventions/rpc-and-contracts.md（新增通道 = 常量面与消费面同批，禁单侧私改）。
// M2-α 增补：proposals 四通道 RPC 面整体退役（插件零消费，装配已于 4206f66e 拆除）——
// contracts 词汇面、host ipc 注册器、dto 负载映射随删，本 pin 的 proposals 行同步退役。
// 1.7 改锚注记：apps/host ipc 注册面（settings-rpc/features-rpc/m2-wiring）与 apps/web client
// 消费面随 apps/ 退役——消费面对账改锚 plugins/knowledge/ui/rpc-channels.ts（装配缝归插件域
// 后 forge:* channels 传输 client 的唯一正本，dock-tabs 与 knowledge 消费面一律经本件再导出）。
// 审计面（机械断言）：
//   1. contracts：族常量值精确 + 平铺视图键（族前缀）+ allowlist 全收 + dto 负载映射键 ↔ 族常量键；
//   2. 消费面：rpc-channels 唯一正本 settings/features 逐通道消费行（族常量引用非字面量）。
// 任一侧私改（加通道/改值/漏消费）即红。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  FEATURES_CHANNELS,
  FORGE_CHANNEL_ALLOWLIST,
  FORGE_CHANNELS,
  SETTINGS_CHANNELS,
} from '@dsh-forge/lib-api/channels'
import type {
  FeaturesChannelRequests,
  SettingsChannelRequests,
} from '@dsh-forge/lib-api/dto/forge'
import { ROOT } from './pins.js'

const rpcChannels = readFileSync(
  join(ROOT, 'plugins/knowledge/ui/rpc-channels.ts'),
  'utf8',
)

describe('pin ㉒-1 contracts 面（族常量 + 平铺视图 + allowlist + dto 键对账）', () => {
  it('forge:settings/* 族 = get/set 两通道（值精确）', () => {
    expect({ ...SETTINGS_CHANNELS }).toEqual({
      get: 'forge:settings/get',
      set: 'forge:settings/set',
    })
  })

  it('forge:features/* 族含 listDocs（fix-2 读面 + M3 UF-4 消费）', () => {
    expect(FEATURES_CHANNELS.listDocs).toBe('forge:features/listDocs')
  })

  it('平铺视图族前缀键收新三通道（跨族重名保全——M2 G1-13 键约定沿袭）', () => {
    expect(FORGE_CHANNELS.settingsGet).toBe(SETTINGS_CHANNELS.get)
    expect(FORGE_CHANNELS.settingsSet).toBe(SETTINGS_CHANNELS.set)
    expect(FORGE_CHANNELS.featuresListDocs).toBe(FEATURES_CHANNELS.listDocs)
  })

  it('invoke allowlist 全收新三通道（未知通道拒绝面）', () => {
    const allow = new Set<string>(FORGE_CHANNEL_ALLOWLIST)
    for (const channel of [
      ...Object.values(SETTINGS_CHANNELS),
      FEATURES_CHANNELS.listDocs,
    ]) {
      expect(
        allow.has(channel),
        `${channel} 不在 FORGE_CHANNEL_ALLOWLIST`,
      ).toBe(true)
    }
    // 平铺键唯一性沿袭（族前缀键全集 = allowlist 基数——P1/M2 键约定不回退）
    expect(new Set(Object.values(FORGE_CHANNELS)).size).toBe(
      Object.values(FORGE_CHANNELS).length,
    )
    expect(FORGE_CHANNEL_ALLOWLIST).toHaveLength(
      Object.values(FORGE_CHANNELS).length,
    )
  })

  it('dto 负载映射键 ↔ 族常量键全等（两处一体的类型面——增通道漏映射即编译红）', () => {
    expectTypeOf<keyof SettingsChannelRequests>().toEqualTypeOf<
      keyof typeof SETTINGS_CHANNELS
    >()
    expectTypeOf<keyof FeaturesChannelRequests>().toEqualTypeOf<
      keyof typeof FEATURES_CHANNELS
    >()
  })
})

describe('pin ㉒-2 消费面对账（plugins/knowledge/ui/rpc-channels.ts 唯一正本）', () => {
  it('settings get/set + features.listDocs 消费行逐通道在场（族常量引用非字面量）', () => {
    expect(rpcChannels).toContain('SETTINGS_CHANNELS.get')
    expect(rpcChannels).toContain('SETTINGS_CHANNELS.set')
    expect(rpcChannels).toContain('FEATURES_CHANNELS.listDocs')
  })

  it('通道常量消费零字面量私改（消费面禁硬编码通道名——族常量唯一源纪律）', () => {
    const literals =
      rpcChannels.match(/['"]forge:(settings|features)\/[\w/]+['"]/g) ?? []
    expect(
      literals,
      `rpc-channels.ts 硬编码通道名：${literals.join(', ')}`,
    ).toEqual([])
  })
})
