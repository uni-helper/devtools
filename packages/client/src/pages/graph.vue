<script setup lang="ts">
import AppList from '@components/components/AppList.vue'
import ReactivityGraph from '@components/components/ReactivityGraph.vue'
import InspectorTree from '@components/common/InspectorTree.vue'
import { Pane, Splitpanes } from 'splitpanes'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { buildComponentTree } from '../composables/component-tree'
import { useDevtoolsClient } from '../composables/devtools-client'
import { REACTIVITY_GRAPH_MIN_VUE_VERSION } from '../utils/vue-version'

const {
  apps,
  components,
  componentState,
  componentStateLoading,
  error,
  reactivityGraphEnabled,
  selectComponent: setSelectedComponent,
  selectedApp,
  selectedComponent,
  selectedComponentId,
} = useDevtoolsClient()

const container = ref<HTMLElement>()
const horizontal = ref(false)
const filterComponentName = ref('')

let observer: ResizeObserver | undefined

const componentTreeNodes = computed(() =>
  buildComponentTree(components.value, filterComponentName.value),
)
const graph = computed(() => componentState.value?.reactivityGraph)
const graphEmptyText = computed(() => {
  // 运行时 Vue < 3.5 时采集不到数据（3.5 起才有双向链表），此 Tab 不做隐藏而是说明原因——
  // 静默隐藏会让用户以为工具坏了。
  if (!reactivityGraphEnabled.value) {
    const runtime = selectedApp.value?.version
    return `Reactivity Graph requires Vue ${REACTIVITY_GRAPH_MIN_VUE_VERSION} or later${
      runtime ? ` — this runtime is Vue ${runtime}` : ''
    }.`
  }
  if (!selectedComponent.value)
    return 'Select a component to inspect its reactivity graph.'
  if (componentStateLoading.value) return 'Loading reactivity graph...'
  return 'No data'
})
async function selectComponent(componentId: string) {
  setSelectedComponent(componentId)
  await nextTick()
}

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    horizontal.value = entry.contentRect.width < 760
  })
  if (container.value) observer.observe(container.value)
})

onUnmounted(() => {
  observer?.disconnect()
})
</script>

<template>
  <section ref="container" class="h-full min-h-0">
    <Splitpanes class="h-full min-h-0 overflow-hidden" :horizontal="horizontal">
      <Pane class="h-full min-h-0" min-size="16" :size="horizontal ? 34 : 18">
        <div class="h-full min-h-0 flex flex-col">
          <div
            v-if="apps.length > 1"
            class="max-h-38 shrink-0 border-b border-base"
          >
            <AppList />
          </div>

          <div class="min-h-0 flex-1">
            <InspectorTree
              v-model:filter="filterComponentName"
              component-labels
              :default-expand-depth="99"
              :empty-text="error ?? 'No components'"
              :nodes="componentTreeNodes"
              no-matching-text="No matching components"
              placeholder="Find components..."
              :selected-node-id="selectedComponentId"
              state-key="reactivity-graph-components"
              :refresh-visible="false"
              @select="(componentId) => void selectComponent(componentId)"
            />
          </div>
        </div>
      </Pane>

      <Pane class="h-full min-h-0" min-size="32">
        <ReactivityGraph
          v-if="reactivityGraphEnabled && graph?.nodes.length"
          :graph="graph"
        />
        <div
          v-else
          class="h-full min-h-0 flex items-center justify-center bg-subtle p-6"
        >
          <p class="m-0 max-w-78 text-center color-muted text-3.5 leading-5">
            {{ graphEmptyText }}
          </p>
        </div>
      </Pane>
    </Splitpanes>
  </section>
</template>
