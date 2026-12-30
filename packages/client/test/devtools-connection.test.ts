import type { UniNetworkApi } from '@uni-helper/devtools-adapter'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { connectUniRpcClient } = vi.hoisted(() => ({
  connectUniRpcClient: vi.fn(),
}))

vi.mock('@uni-helper/devtools-adapter', () => ({
  connectUniRpcClient,
}))

import { createDevtoolsConnection } from '../src/composables/devtools-connection'

function createFakeNetworkApi(): UniNetworkApi {
  return {
    getRecords: () => [],
    clear: vi.fn(async () => {}),
    subscribe: vi.fn(() => () => {}),
  }
}

function createFakeRpcClient(uniNetwork: UniNetworkApi) {
  return {
    uniNetwork,
    query: vi.fn(),
    command: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    onConnectionChanged: vi.fn(() => () => {}),
    dispose: vi.fn(),
  }
}

describe('createDevtoolsConnection uniNetwork 响应式切换', () => {
  beforeEach(() => {
    connectUniRpcClient.mockReset()
  })

  it('建连、断连与重连时同步更新 uniNetwork ref', () => {
    const firstNetwork = createFakeNetworkApi()
    const secondNetwork = createFakeNetworkApi()
    const firstClient = createFakeRpcClient(firstNetwork)
    const secondClient = createFakeRpcClient(secondNetwork)

    connectUniRpcClient
      .mockReturnValueOnce(firstClient)
      .mockReturnValueOnce(secondClient)

    const connection = createDevtoolsConnection({
      refresh: async () => {},
      onRuntimeChanged: () => {},
      onDisconnect: () => {},
    })

    expect(connection.uniNetwork.value).toBeUndefined()

    connection.getRpcClient()
    expect(connection.uniNetwork.value).toBe(firstNetwork)

    connection.disconnectRpcClient()
    expect(firstClient.dispose).toHaveBeenCalledTimes(1)
    expect(connection.uniNetwork.value).toBeUndefined()

    connection.getRpcClient()
    expect(connection.uniNetwork.value).toBe(secondNetwork)

    connection.stop()
    expect(secondClient.dispose).toHaveBeenCalledTimes(1)
    expect(connection.uniNetwork.value).toBeUndefined()
  })
})
