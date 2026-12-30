/**
 * Pinia 探针采集单测：fake pinia（_s Map + reactive store 形态）+ fake getApp。
 * 覆盖：store 枚举、state/getters 快照、深路径编辑、错误路径。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { computed, reactive, ref } from 'vue'
import {
  getPiniaState,
  getPiniaStores,
  updatePiniaState,
} from '../src/runtime/pinia'

function setupStores(stores: Record<string, any>) {
  ;(globalThis as any).getApp = () => ({
    $vm: {
      $: {
        appContext: {
          config: {
            globalProperties: {
              $pinia: { _s: new Map(Object.entries(stores)) },
            },
          },
        },
      },
    },
  })
  return () => delete (globalThis as any).getApp
}

afterEach(() => {
  delete (globalThis as any).getApp
})

describe('getPiniaStores / getPiniaState', () => {
  it('枚举 _s 全部 store（无 pinia 时安全空列表）', () => {
    expect(getPiniaStores()).toEqual({ stores: [] })
    const cleanup = setupStores({
      counter: reactive({ count: 1, double: computed(() => 2) }),
    })
    expect(getPiniaStores()).toEqual({ stores: [{ id: 'counter' }] })
    cleanup()
    expect(getPiniaStores()).toEqual({ stores: [] })
  })

  it('state 快照：$state 键 + getters 求值（ref 解包、函数排除）', () => {
    const counter = {
      count: 1,
      title: ref('hello'),
      $state: { count: 1, title: ref('hello') },
      double: computed(() => 2),
      $id: 'counter',
      doSomething: () => {},
      _custom: 'skip',
    }
    setupStores({ counter })

    const res = getPiniaState('counter')
    expect(res.id).toBe('counter')
    expect(res.state.count).toBe(1)
    expect(res.state.title).toBe('hello')
    expect(res.getters.double).toBe(2)
    expect(res.getters).not.toHaveProperty('doSomething')
    expect(res.getters).not.toHaveProperty('_custom')
    expect(res.getters).not.toHaveProperty('$id')
  })

  it('单个 getter 抛错只隔离该项，其余 state/getters 正常返回且每个 getter 只求值一次', () => {
    let evalCount = 0
    const store: Record<string, unknown> = {
      $state: { count: 3 },
      count: 3,
      actionFn: () => 42,
    }
    Object.defineProperty(store, 'brokenGetter', {
      enumerable: true,
      get() {
        throw new Error('user is null')
      },
    })
    Object.defineProperty(store, 'countedGetter', {
      enumerable: true,
      get() {
        evalCount++
        return 6
      },
    })
    setupStores({ auth: store })

    const res = getPiniaState('auth')
    expect(res.state).toEqual({ count: 3 })
    expect(res.getters).toEqual({
      brokenGetter: '<unserializable>',
      countedGetter: 6,
    })
    expect(evalCount).toBe(1)
  })

  it('store 不存在如实报错', () => {
    setupStores({})
    expect(() => getPiniaState('ghost')).toThrow(/not found/)
  })
})

describe('updatePiniaState', () => {
  it('顶层 ref 赋值落 .value', () => {
    const title = ref('a')
    setupStores({ s: { $state: { title } } })
    expect(updatePiniaState({ id: 's', key: 'title', value: 'b' }).ok).toBe(
      true,
    )
    expect(title.value).toBe('b')
  })

  it('深路径：reactive 对象嵌套赋值 + 数组索引 + remove', () => {
    const store = { $state: reactive({ obj: { k: 1 }, list: ['x', 'y'] }) }
    setupStores({ s: store })

    updatePiniaState({ id: 's', path: ['obj', 'k'], value: 2 })
    expect(store.$state.obj.k).toBe(2)

    updatePiniaState({ id: 's', path: ['list', '0'], value: 'z' })
    expect(store.$state.list).toEqual(['z', 'y'])

    updatePiniaState({ id: 's', path: ['list', '0'], remove: true })
    expect(store.$state.list).toEqual(['y'])
  })

  it('store 里的 reactive Map：按条目改值与删除，不挂普通属性', () => {
    const store = { $state: reactive({ lookup: new Map([['key', 'value']]) }) }
    setupStores({ s: store })

    updatePiniaState({ id: 's', path: ['lookup', 'key'], value: 'changed' })
    expect(store.$state.lookup.get('key')).toBe('changed')
    expect(Object.keys(store.$state.lookup)).toEqual([])

    updatePiniaState({ id: 's', path: ['lookup', 'key'], remove: true })
    expect(store.$state.lookup.size).toBe(0)
  })

  it('键不存在 / 不可导航路径如实报错', () => {
    setupStores({ s: { $state: { n: 1 } } })
    expect(() => updatePiniaState({ id: 's', key: 'ghost', value: 1 })).toThrow(
      /not found/,
    )
    expect(() =>
      updatePiniaState({ id: 's', path: ['n', 'x'], value: 1 }),
    ).toThrow(/not navigable/)
  })
})
