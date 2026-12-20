import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForgeRemoteMethodFn } from './forge-remote-namespaces.js'
import {
  createForgeRpcCore,
  forgePageScopeOf,
  RpcClientError,
  type ForgeRemoteFaceAnchor,
} from './rpc-core.js'

const FACE_ANCHOR_KEY = 'test-forge-remote-face'
const MOUNT_SETTLED_KEY = 'test-forge-remote-mount-settled'
const WAITERS_KEY = 'test-forge-remote-mount-settled-waiters'

type NamespaceStub = {
  readonly [method in string]?: ForgeRemoteMethodFn | undefined
}
type TestRemoteFace = {
  readonly [ns in string]?: NamespaceStub | undefined
}

function namespaceStub(methods: NamespaceStub): NamespaceStub {
  return methods
}

function faceStub(namespaces: Record<string, NamespaceStub>): TestRemoteFace {
  return namespaces
}

function createCore() {
  return createForgeRpcCore({
    faceAnchorKey: FACE_ANCHOR_KEY,
    mountSettledAnchorKey: MOUNT_SETTLED_KEY,
  })
}

function installFace(
  face: TestRemoteFace | undefined,
  onDiag?: (line: string) => void,
): void {
  const anchor: ForgeRemoteFaceAnchor<TestRemoteFace> = {
    resolver: () => face,
    diag: onDiag,
  }
  forgePageScopeOf()[FACE_ANCHOR_KEY] = anchor
}

async function rpcErrorOf<T>(rejection: Promise<T>): Promise<RpcClientError> {
  try {
    await rejection
  } catch (e) {
    return e as RpcClientError
  }
  throw new Error('expected rejection but call resolved')
}

function cleanAnchors(): void {
  const scope = forgePageScopeOf()
  delete scope[FACE_ANCHOR_KEY]
  delete scope[MOUNT_SETTLED_KEY]
  delete scope[WAITERS_KEY]
}

describe('RpcClientError', () => {
  it('携带 code 与 data 原样保存，name 固定', () => {
    const error = new RpcClientError({
      code: 'ERR_AC_NOT_MET',
      message: 'boom',
      data: { items: ['a'] },
    })
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('RpcClientError')
    expect(error.message).toBe('boom')
    expect(error.code).toBe('ERR_AC_NOT_MET')
    expect(error.data).toEqual({ items: ['a'] })
  })

  it('data 缺席时保持 undefined', () => {
    const error = new RpcClientError({ code: 'internal', message: 'x' })
    expect(error.data).toBeUndefined()
  })
})

describe('页内锚机制', () => {
  beforeEach(cleanAnchors)
  afterEach(cleanAnchors)

  it('installForgeRemoteFace 发布页内 face 锚并生效本地缝', () => {
    const core = createCore()
    const face = faceStub({})
    core.installForgeRemoteFace(() => face)
    const anchor = forgePageScopeOf()[FACE_ANCHOR_KEY] as ForgeRemoteFaceAnchor
    expect(typeof anchor.resolver).toBe('function')
    expect(core.forgeRemoteFaceOf()).toBe(face)
  })

  it('本地缝缺席的副本回退读页内锚（跨实例单例）', () => {
    const face = faceStub({})
    installFace(face)
    expect(createCore().forgeRemoteFaceOf()).toBe(face)
  })

  it('锚缺席 = forgeRemoteFaceOf 返回 undefined 诚实降级', () => {
    expect(createCore().forgeRemoteFaceOf()).toBeUndefined()
  })

  it('劣形锚（对象但无 callable resolver）读取为 undefined', () => {
    forgePageScopeOf()[FACE_ANCHOR_KEY] = new Set<() => void>()
    expect(createCore().forgeRemoteFaceOf()).toBeUndefined()
  })

  it('mount 终态锚：发布后现查为真，face 锚在场同视为已落座', () => {
    const core = createCore()
    expect(core.forgeRemoteMountSettled()).toBe(false)
    core.publishForgeRemoteMountSettled()
    expect(core.forgeRemoteMountSettled()).toBe(true)
    cleanAnchors()
    installFace(faceStub({}))
    expect(core.forgeRemoteMountSettled()).toBe(true)
  })
})

describe('等待者唤醒闭环', () => {
  beforeEach(cleanAnchors)
  afterEach(cleanAnchors)

  function createCoreWithWaiters(logPrefix?: string) {
    return createForgeRpcCore({
      faceAnchorKey: FACE_ANCHOR_KEY,
      mountSettledAnchorKey: MOUNT_SETTLED_KEY,
      waitersAnchorKey: WAITERS_KEY,
      ...(logPrefix === undefined ? {} : { logPrefix }),
    })
  }

  it('发布同步置锚、唤醒全部已挂起等待者并清空集合', async () => {
    const core = createCoreWithWaiters()
    const p = core.waitForNextForgeRemoteMountSettled()
    let woken = false
    void p.then(() => {
      woken = true
    })
    expect(woken).toBe(false)
    core.publishForgeRemoteMountSettled()
    await Promise.resolve()
    expect(woken).toBe(true)
    expect(core.forgeRemoteMountSettled()).toBe(true)
    const waiters = forgePageScopeOf()[WAITERS_KEY] as Set<() => void>
    expect(waiters.size).toBe(0)
  })

  it('已落座时 waitForForgeRemoteMountSettled 即刻 resolve', async () => {
    const core = createCoreWithWaiters()
    core.publishForgeRemoteMountSettled()
    await core.waitForForgeRemoteMountSettled()
  })

  it('未落座时 waitForForgeRemoteMountSettled 挂起至下一次发布', async () => {
    const core = createCoreWithWaiters()
    const p = core.waitForForgeRemoteMountSettled()
    let woken = false
    void p.then(() => {
      woken = true
    })
    await Promise.resolve()
    expect(woken).toBe(false)
    core.publishForgeRemoteMountSettled()
    await p
    expect(woken).toBe(true)
  })

  it('重载复位后下一代发布唤醒 waitForNextForgeRemoteMountSettled 常驻等待者', async () => {
    const core = createCoreWithWaiters()
    core.publishForgeRemoteMountSettled()
    core.resetForgeRemoteMountSettled()
    expect(core.forgeRemoteMountSettled()).toBe(false)
    expect(forgePageScopeOf()[FACE_ANCHOR_KEY]).toBeUndefined()
    const p = core.waitForNextForgeRemoteMountSettled()
    let woken = false
    void p.then(() => {
      woken = true
    })
    core.publishForgeRemoteMountSettled()
    await p
    expect(woken).toBe(true)
    expect(core.forgeRemoteMountSettled()).toBe(true)
  })

  it('未配置 waitersAnchorKey 时发布零副作用、等待面诚实拒绝', async () => {
    const core = createCore()
    core.publishForgeRemoteMountSettled()
    expect(forgePageScopeOf()[WAITERS_KEY]).toBeUndefined()
    await expect(core.waitForNextForgeRemoteMountSettled()).rejects.toThrow(
      'waitersAnchorKey',
    )
  })
})

describe('logPrefix 参数化', () => {
  beforeEach(cleanAnchors)
  afterEach(cleanAnchors)

  it('自定义 logPrefix 出现在降级诊断文案中', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      createForgeRpcCore({
        faceAnchorKey: FACE_ANCHOR_KEY,
        mountSettledAnchorKey: MOUNT_SETTLED_KEY,
        logPrefix: 'dsh-forge knowledge client',
      }).publishForgeRemoteMountSettled()
      const error = await rpcErrorOf(
        createForgeRpcCore({
          faceAnchorKey: FACE_ANCHOR_KEY,
          mountSettledAnchorKey: MOUNT_SETTLED_KEY,
          logPrefix: 'dsh-forge knowledge client',
        }).invokeRemote('forgeBugs', 'list', [{}]),
      )
      expect(error.message).toContain('dsh-forge knowledge client:')
      expect(error.message).not.toContain('dsh-forge project client:')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain(
        'dsh-forge knowledge client:',
      )
    } finally {
      warn.mockRestore()
    }
  })

  it('缺省 logPrefix 使用中性默认 dsh-forge client', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      createCore().publishForgeRemoteMountSettled()
      const error = await rpcErrorOf(
        createCore().invokeRemote('forgeBugs', 'list', [{}]),
      )
      expect(error.message).toContain('dsh-forge client:')
      expect(error.message).not.toContain('dsh-forge project client:')
      expect(String(warn.mock.calls[0]?.[0])).toContain('dsh-forge client:')
    } finally {
      warn.mockRestore()
    }
  })

  it('响应形状非法文案同样携带 logPrefix', async () => {
    const face = faceStub({
      forgeBugs: { list: () => null },
    })
    installFace(face)
    const error = await rpcErrorOf(
      createForgeRpcCore({
        faceAnchorKey: FACE_ANCHOR_KEY,
        mountSettledAnchorKey: MOUNT_SETTLED_KEY,
        logPrefix: 'dsh-forge task-loop client',
      }).invokeRemote('forgeBugs', 'list', [{}]),
    )
    expect(error.message).toContain('dsh-forge task-loop client:')
  })
})

describe('invokeRemote 调用链', () => {
  beforeEach(cleanAnchors)
  afterEach(cleanAnchors)

  it('ok 信封投影：data 原样返回，位置参直透远端方法', async () => {
    let received: readonly never[] = []
    const face = faceStub({
      forgeWorktree: {
        list: (...args: never[]) => {
          received = args
          return { ok: true, value: { items: ['w1'] } }
        },
      },
    })
    installFace(face)
    const result = await createCore().invokeRemoteExplicit<{ items: string[] }>(
      'forgeWorktree',
      'list',
      [{ projectId: 'p1' }],
    )
    expect(result).toEqual({ items: ['w1'] })
    expect(received.length).toBe(1)
    expect(received[0]).toEqual({ projectId: 'p1' })
  })

  it('failure 信封投影：抛 RpcClientError，code/message/data 保真', async () => {
    const face = faceStub({
      forgeBugs: {
        list: () => ({
          ok: false,
          error: { code: 'ERR_AC_NOT_MET', message: 'bad', details: { n: 1 } },
        }),
      },
    })
    installFace(face)
    const error = await rpcErrorOf(
      createCore().invokeRemote('forgeBugs', 'list', [{}]),
    )
    expect(error).toBeInstanceOf(RpcClientError)
    expect(error.code).toBe('ERR_AC_NOT_MET')
    expect(error.message).toBe('bad')
    expect(error.data).toEqual({ n: 1 })
  })

  it('failure 信封字段劣形：code 缺省 internal、message 缺省固定文案', async () => {
    const face = faceStub({
      forgeBugs: { list: () => ({ ok: false, error: {} }) },
    })
    installFace(face)
    const error = await rpcErrorOf(
      createCore().invokeRemote('forgeBugs', 'list', [{}]),
    )
    expect(error.code).toBe('internal')
    expect(error.message).toBe('forge remote failure')
  })

  it('响应形状非法 fail-loud：channel 写进错误文案', async () => {
    const face = faceStub({
      forgeBugs: { list: () => null },
    })
    installFace(face)
    const error = await rpcErrorOf(
      createCore().invokeRemote('forgeBugs', 'list', [{}]),
    )
    expect(error).not.toBeInstanceOf(RpcClientError)
    expect(error.message).toContain('响应形状非法（channel=forgeBugs/list）')
  })

  it('面缺席抛 Error；mount 未落座窗口 console 静默', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const error = await rpcErrorOf(
        createCore().invokeRemote('forgeBugs', 'list', [{}]),
      )
      expect(error).not.toBeInstanceOf(RpcClientError)
      expect(error.message).toContain(
        '官方 forge remote 面缺席（forgeBugs.list）',
      )
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('mount 终态后的面缺席保持诚实 warn（diag 缺席走 console 兜底）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      createCore().publishForgeRemoteMountSettled()
      const error = await rpcErrorOf(
        createCore().invokeRemote('forgeBugs', 'list', [{}]),
      )
      expect(error).not.toBeInstanceOf(RpcClientError)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('[forge-rpc-transport]')
    } finally {
      warn.mockRestore()
    }
  })

  it('面缺席的诊断优先走安装的诊断钩，console 静默', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const diagLines: string[] = []
    try {
      installFace(undefined, (line) => diagLines.push(line))
      createCore().publishForgeRemoteMountSettled()
      const error = await rpcErrorOf(
        createCore().invokeRemote('forgeBugs', 'list', [{}]),
      )
      expect(error).not.toBeInstanceOf(RpcClientError)
      expect(diagLines).toHaveLength(1)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('typedNamespaceFaceOf 三形态回退：namespaces Map 形态容器同源解析', async () => {
    installFace({
      namespaces: new Map([
        [
          'forgeDirs',
          {
            service: namespaceStub({ facts: () => ({ ok: true, value: 'v' }) }),
          },
        ],
      ]),
    } as TestRemoteFace)
    const result = await createCore().invokeRemoteExplicit<string>(
      'forgeDirs',
      'facts',
      [],
    )
    expect(result).toBe('v')
  })

  it('forgeRemoteDiagOf：生效缝 diag 优先，缺退 undefined', () => {
    const core = createCore()
    expect(core.forgeRemoteDiagOf()).toBeUndefined()
    const seamDiag = (line: string): void => {
      void line
    }
    installFace(faceStub({}), seamDiag)
    expect(core.forgeRemoteDiagOf()).toBe(seamDiag)
  })
})

describe('streamRemote 调用链', () => {
  beforeEach(cleanAnchors)
  afterEach(cleanAnchors)

  it('AsyncIterable 帧直透', async () => {
    async function* frames(): AsyncGenerator<number> {
      yield 1
      yield 2
    }
    const face = faceStub({
      forgeWorktree: { followSeal: () => frames() },
    })
    installFace(face)
    const collected: number[] = []
    for await (const frame of createCore().streamRemoteExplicit<number>(
      'forgeWorktree',
      'followSeal',
      [{}],
    )) {
      collected.push(frame)
    }
    expect(collected).toEqual([1, 2])
  })

  it('面缺席 = 诚实降级 throw', () => {
    expect(() =>
      createCore().streamRemote('forgeWorktree', 'followSeal', [{}]),
    ).toThrow('官方 forge remote 面缺席')
  })
})
