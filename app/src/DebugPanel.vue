<template>
  <div
    class="absolute top-3 right-3 w-80 max-h-[calc(100dvh-4rem)] overflow-auto rounded-md bg-white/90 p-3 font-mono text-[11px] leading-tight text-gray-700 shadow"
    @touchstart.stop
    @touchmove.stop
    @touchend.stop
  >
    <p v-if="!readings" class="text-gray-500">
      {{ status === 'off' ? 'Press "Copy me" to start' : 'Calibrating…' }}
    </p>

    <template v-else>
      <section>
        <h2 class="font-bold">Head</h2>
        <p>
          turn {{ signed(readings.turn, 0) }}° · tilt {{ signed(readings.tilt, 0) }}° · {{ readings.speed.toFixed(0) }}°/s
        </p>
        <p>
          ahead <span :class="readings.headAhead ? 'text-green-700' : 'text-red-600'">{{ readings.headAhead ? '✓' : '✗' }}</span>
          · still <span :class="readings.headStill ? 'text-green-700' : 'text-red-600'">{{ readings.headStill ? '✓' : '✗' }}</span>
        </p>
      </section>

      <section class="mt-2">
        <h2 class="font-bold">Change from rest</h2>
        <div class="flex items-center gap-2">
          <Bar :value="readings.ranking.changeSize / CHANGE_SCALE" :start="es.minChange / CHANGE_SCALE" :keep="es.keepChange / CHANGE_SCALE" />
          <span class="w-8 text-right">{{ readings.ranking.changeSize.toFixed(2) }}</span>
        </div>
      </section>

      <section class="mt-2">
        <h2 class="font-bold">Closest expressions <span class="font-normal text-gray-500">similarity / strength</span></h2>
        <div v-for="r in readings.ranking.ranked.slice(0, 5)" :key="r.takes[0]" class="mt-1">
          <p :class="r.takes === readings.showing ? 'font-bold text-green-700' : r.takes === readings.candidate ? 'text-amber-600' : ''">
            {{ name(r.takes) }}
            <span v-if="r.takes === readings.showing">· showing</span>
            <span v-else-if="r.takes === readings.candidate">· settling</span>
          </p>
          <div class="flex items-center gap-2">
            <Bar :value="r.similarity" :start="es.minSimilarity" :keep="es.keepSimilarity" />
            <span class="w-8 text-right">{{ r.similarity.toFixed(2) }}</span>
          </div>
          <div class="flex items-center gap-2">
            <Bar :value="r.strength" :start="es.minStrength" :keep="es.keepStrength" />
            <span class="w-8 text-right">{{ r.strength.toFixed(2) }}</span>
          </div>
        </div>
        <p class="mt-1 text-gray-500">│ start threshold · ┊ keep threshold</p>
      </section>

      <section class="mt-2">
        <h2 class="font-bold">Biggest changes</h2>
        <p v-for="[k, v] in biggestChanges" :key="k">{{ signed(v, 2) }} {{ k }}</p>
      </section>
    </template>

    <section class="mt-3 border-t pt-2">
      <h2 class="font-bold">Settings</h2>
      <label v-for="s in sliders" :key="s.key" class="mt-1 flex items-center gap-2">
        <span class="w-36 shrink-0">{{ s.key }}</span>
        <input
          v-model.number="s.settings[s.key]"
          type="range"
          :min="s.min"
          :max="s.max"
          :step="s.step"
          class="min-w-0 flex-1"
        />
        <span class="w-8 text-right">{{ s.settings[s.key] }}</span>
      </label>
      <div class="mt-2 flex gap-2">
        <button type="button" class="rounded border px-2 py-0.5" @click="copySettings">{{ copied ? 'Copied' : 'Copy settings' }}</button>
        <button type="button" class="rounded border px-2 py-0.5" @click="resetSettings">Reset</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
// The ?debug panel: shows how the camera is reading the face, with sliders to tune the
// matching live. Settings changed here last until the page reloads; "Copy settings" puts
// them on the clipboard to paste into expressions.ts and mirror.ts.

import { computed, defineComponent, h, reactive, ref } from 'vue'
import { expressionSettings } from './expressions'
import { mirrorSettings, type MirrorReadings } from './mirror'

const props = defineProps<{ readings?: MirrorReadings, status: string }>()

// The overall change bar runs from 0 to this
const CHANGE_SCALE = 1

// Reactive views of the settings the camera code reads, so sliders and bars stay in step
const es = reactive(expressionSettings)
const ms = reactive(mirrorSettings)
const defaults = { expressions: { ...expressionSettings }, mirror: { ...mirrorSettings } }

type Slider = { settings: Record<string, number>, key: string, min: number, max: number, step: number }
const slider = (settings: Record<string, number>, key: string, min: number, max: number, step: number): Slider =>
  ({ settings, key, min, max, step })

const sliders: Slider[] = [
  slider(es, 'minChange', 0, 1, 0.01),
  slider(es, 'minSimilarity', 0, 1, 0.01),
  slider(es, 'minStrength', 0, 1, 0.01),
  slider(es, 'keepChange', 0, 1, 0.01),
  slider(es, 'keepSimilarity', 0, 1, 0.01),
  slider(es, 'keepStrength', 0, 1, 0.01),
  slider(es, 'switchLead', 0, 0.3, 0.01),
  slider(ms, 'expressionSmoothing', 0.05, 1, 0.05),
  slider(ms, 'settleFrames', 1, 15, 1),
  slider(ms, 'clearFrames', 1, 30, 1),
  slider(ms, 'expressionMaxAngle', 0, 45, 1),
  slider(ms, 'expressionMaxSpeed', 0, 150, 5),
  slider(ms, 'smoothing', 0.05, 1, 0.05),
  slider(ms, 'turnStep', 1, 15, 0.5),
  slider(ms, 'tiltStep', 1, 15, 0.5),
]

const copied = ref(false)

const copySettings = async () => {
  await navigator.clipboard.writeText(JSON.stringify({ expressionSettings: es, mirrorSettings: ms }, null, 2))
  copied.value = true
  setTimeout(() => { copied.value = false }, 1500)
}

const resetSettings = () => {
  Object.assign(es, defaults.expressions)
  Object.assign(ms, defaults.mirror)
}

const name = (takes: string[]) => takes.length > 2 ? `${takes[0]} +${takes.length - 1}` : takes.join('/')
const signed = (n: number, digits: number) => (n >= 0 ? '+' : '') + n.toFixed(digits)

const biggestChanges = computed(() => Object.entries(props.readings?.ranking.change ?? {})
  .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
  .slice(0, 6))

// A 0..1 bar with tick marks at the start (solid) and keep (dashed) thresholds
const Bar = defineComponent({
  props: { value: { type: Number, required: true }, start: Number, keep: Number },
  setup: p => () => h('div', { class: 'relative h-2 flex-1 rounded-sm bg-gray-200' }, [
    h('div', {
      class: 'h-full rounded-sm bg-gray-500',
      style: { width: `${Math.min(Math.max(p.value, 0), 1) * 100}%` },
    }),
    p.keep !== undefined && h('div', {
      class: 'absolute -top-0.5 h-3 border-l border-dashed border-gray-900',
      style: { left: `${p.keep * 100}%` },
    }),
    p.start !== undefined && h('div', {
      class: 'absolute -top-0.5 h-3 border-l border-gray-900',
      style: { left: `${p.start * 100}%` },
    }),
  ]),
})
</script>
