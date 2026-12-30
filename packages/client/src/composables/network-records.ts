import type { UniNetworkApi } from '@uni-helper/devtools-adapter'
import type { NetworkRecord } from '@uni-helper/devtools-shared'
import type { MaybeRefOrGetter } from 'vue'
import { computed, ref, shallowRef, toValue, watch } from 'vue'

export function useNetworkRecords(
  networkApi: MaybeRefOrGetter<UniNetworkApi | undefined>,
) {
  const records = shallowRef<NetworkRecord[]>([])
  const selectedRecordId = ref<number>()
  const selectedRecord = computed(() =>
    selectedRecordId.value == null
      ? undefined
      : records.value.find((record) => record.id === selectedRecordId.value),
  )

  let unsub: (() => void) | undefined

  watch(
    () => toValue(networkApi),
    (api) => {
      unsub?.()
      unsub = undefined
      if (api) {
        unsub = api.subscribe((updated) => {
          records.value = updated
        })
      } else {
        records.value = []
      }
    },
    { immediate: true },
  )

  function selectRecord(record: NetworkRecord): void {
    selectedRecordId.value = record.id
  }

  function clearSelection(): void {
    selectedRecordId.value = undefined
  }

  function dispose(): void {
    unsub?.()
    unsub = undefined
  }

  return {
    records,
    selectedRecord,
    selectRecord,
    clearSelection,
    dispose,
  }
}
