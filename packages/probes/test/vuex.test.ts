import { afterEach, describe, expect, it, vi } from 'vitest'
import { reviveTaggedValues } from '@uni-helper/devtools-shared/utils/tagged-value'
import {
  getVuexStores,
  setValueByPath,
  updateVuexState,
} from '../src/runtime/vuex'

const g = globalThis as Record<string, unknown>

afterEach(() => {
  delete g.getApp
  delete g.Vue
})

describe('vuex: getVuexStores 安全序列化', () => {
  it('root/module 的循环引用、BigInt 与 Map/Set 均安全编码且可通过 JSON.stringify', () => {
    const cycle: Record<string, unknown> = { label: 'root' }
    cycle.self = cycle

    const moduleState: Record<string, unknown> = {
      big: 9007199254740993n,
      tags: new Set(['a', 'b']),
    }
    moduleState.loop = moduleState

    const store = {
      state: {
        cycle,
        lookup: new Map<unknown, unknown>([['k', 'v']]),
        user: moduleState,
      },
      getters: {
        badCycle: cycle,
        bigCount: 42n,
        'user/tagSet': new Set(['vip']),
      },
      _modules: {
        root: {
          _children: {
            user: { namespaced: true, _children: {} },
          },
        },
      },
    }

    g.getApp = () => ({ $vm: { $store: store } })

    const stores = getVuexStores()
    expect(() => JSON.stringify(stores)).not.toThrow()

    const root = stores.find((s) => s.id === '_root')!
    expect((root.state.cycle as Record<string, unknown>).self).toBe(
      '<circular-reference>',
    )
    const revivedRoot = reviveTaggedValues(root.state) as {
      lookup: Map<string, string>
    }
    expect(revivedRoot.lookup.get('k')).toBe('v')
    expect((root.getters.badCycle as Record<string, unknown>).self).toBe(
      '<circular-reference>',
    )
    expect(root.getters.bigCount).toBe('42')

    const userMod = stores.find((s) => s.id === 'user')!
    expect(userMod.state.big).toBe('9007199254740993')
    expect(userMod.state.loop).toBe('<circular-reference>')
    const revivedMod = reviveTaggedValues(userMod.state) as {
      tags: Set<string>
    }
    expect([...revivedMod.tags]).toEqual(['a', 'b'])
    const revivedGetter = reviveTaggedValues(
      userMod.getters.tagSet,
    ) as Set<string>
    expect([...revivedGetter]).toEqual(['vip'])
  })
})

describe('vuex: updateVuexState Vue 2 响应式写删与路径校验', () => {
  it('无全局 Vue 时通过 store._vm.$options._base 调用 Vue.set / Vue.delete，数组删除不留空洞', () => {
    const vueSet = vi.fn(
      (target: Record<string, unknown>, key: string, val: unknown) => {
        target[key] = val
      },
    )
    const vueDelete = vi.fn((target: unknown, key: string) => {
      if (Array.isArray(target)) target.splice(Number(key), 1)
      else delete (target as Record<string, unknown>)[key]
    })
    const FakeVue = { set: vueSet, delete: vueDelete }

    const store = {
      state: {
        profile: { name: 'a' } as Record<string, unknown>,
        items: ['x', 'y', 'z'],
      },
      _vm: { $options: { _base: FakeVue } },
      _withCommit(fn: () => void) {
        fn()
      },
    }
    g.getApp = () => ({ $vm: { $store: store } })

    // 新增键走 Vue.set
    updateVuexState({ id: '_root', path: ['profile', 'age'], value: 18 })
    expect(vueSet).toHaveBeenCalledWith(store.state.profile, 'age', 18)
    expect(store.state.profile.age).toBe(18)

    // 数组删除走 Vue.delete → splice，长度缩短且无稀疏空洞
    updateVuexState({
      id: '_root',
      path: ['items', '1'],
      value: undefined,
      remove: true,
    })
    expect(vueDelete).toHaveBeenCalledWith(store.state.items, '1')
    expect(store.state.items).toEqual(['x', 'z'])
    expect(store.state.items).toHaveLength(2)
  })

  it('经过 Map 取到原始值继续下钻时抛出明确路径错误', () => {
    const state = { lookup: new Map<string, unknown>([['k', 'primitive']]) }
    expect(() => setValueByPath(state, ['lookup', 'k', 'nested'], 1)).toThrow(
      /not navigable/,
    )
  })
})
