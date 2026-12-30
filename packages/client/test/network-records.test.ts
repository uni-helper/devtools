import type { UniNetworkApi } from '@uni-helper/devtools-adapter'
import type { NetworkRecord } from '@uni-helper/devtools-shared'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { useNetworkRecords } from '../src/composables/network-records'

function createRecord(overrides: Partial<NetworkRecord> = {}): NetworkRecord {
  return {
    id: 1,
    type: 'request',
    method: 'GET',
    url: 'https://example.com/api/items',
    status: 0,
    startTime: 1000,
    ok: false,
    ...overrides,
  }
}

describe('useNetworkRecords', () => {
  it('selectedRecord 在 pending → 200 合并刷新后实时更新而非持有旧快照', () => {
    let emit: ((records: NetworkRecord[]) => void) | undefined
    const api: UniNetworkApi = {
      getRecords: () => [],
      clear: vi.fn(async () => {}),
      subscribe: vi.fn((cb) => {
        emit = cb
        cb([])
        return vi.fn()
      }),
    }

    const networkApi = shallowRef<UniNetworkApi | undefined>(api)
    const state = useNetworkRecords(networkApi)

    emit?.([createRecord({ id: 7, status: 0, duration: undefined, ok: false })])
    state.selectRecord(state.records.value[0]!)
    expect(state.selectedRecord.value?.status).toBe(0)
    expect(state.selectedRecord.value?.duration).toBeUndefined()

    emit?.([
      createRecord({
        id: 7,
        status: 200,
        duration: 48,
        ok: true,
        responseBody: { count: 3 },
      }),
    ])
    expect(state.selectedRecord.value?.status).toBe(200)
    expect(state.selectedRecord.value?.duration).toBe(48)
    expect(state.selectedRecord.value?.responseBody).toEqual({ count: 3 })

    state.dispose()
  })

  it('重连切换 uniNetwork 实例时退订旧实例并订阅新实例', async () => {
    const unsubFirst = vi.fn()
    const unsubSecond = vi.fn()
    const firstRecord = createRecord({
      id: 1,
      status: 200,
      duration: 12,
      ok: true,
    })
    const secondRecord = createRecord({
      id: 2,
      status: 201,
      duration: 25,
      ok: true,
    })

    const firstApi: UniNetworkApi = {
      getRecords: () => [firstRecord],
      clear: vi.fn(async () => {}),
      subscribe: vi.fn((cb) => {
        cb([firstRecord])
        return unsubFirst
      }),
    }
    const secondApi: UniNetworkApi = {
      getRecords: () => [secondRecord],
      clear: vi.fn(async () => {}),
      subscribe: vi.fn((cb) => {
        cb([secondRecord])
        return unsubSecond
      }),
    }

    const networkApi = shallowRef<UniNetworkApi | undefined>(undefined)
    const state = useNetworkRecords(networkApi)
    expect(state.records.value).toEqual([])

    networkApi.value = firstApi
    await nextTick()
    expect(firstApi.subscribe).toHaveBeenCalledTimes(1)
    expect(state.records.value).toEqual([firstRecord])

    state.selectRecord(firstRecord)
    expect(state.selectedRecord.value?.id).toBe(1)

    networkApi.value = secondApi
    await nextTick()
    expect(unsubFirst).toHaveBeenCalledTimes(1)
    expect(secondApi.subscribe).toHaveBeenCalledTimes(1)
    expect(state.records.value).toEqual([secondRecord])
    expect(state.selectedRecord.value).toBeUndefined()

    networkApi.value = undefined
    await nextTick()
    expect(unsubSecond).toHaveBeenCalledTimes(1)
    expect(state.records.value).toEqual([])

    state.dispose()
  })
})
