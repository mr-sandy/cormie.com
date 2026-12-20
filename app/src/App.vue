<template>
  <div
    class="relative h-dvh bg-white touch-none select-none"
    @touchstart="onTouchStart"
    @touchmove="onTouchMove"
    @touchend="onTouchEnd"
    @touchcancel="onTouchEnd"
  >
    <p class="hidden [@media(pointer:fine)]:block absolute top-2 left-3 font-sans text-xs text-gray-500">
      Use arrow keys or press other buttons
    </p>
    <img
      :src="faceUrl(face)"
      :alt="face"
      draggable="false"
      class="block h-full mx-auto object-contain"
    />
    <button
      v-if="cameraAvailable"
      type="button"
      class="absolute bottom-3 right-3 rounded-full bg-white/80 px-3 py-1.5 font-sans text-xs text-gray-600 shadow disabled:opacity-60"
      :disabled="mirror === 'starting'"
      @touchstart.stop
      @touchend.stop
      @click="toggleMirror"
    >
      {{ mirrorLabel }}
    </button>
    <DebugPanel v-if="debug" :readings="readings" :status="mirror" />
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { allFaces, centre, faceUrl, nextFace, randomExpression } from './faces'
import type { MirrorReadings } from './mirror'

// ?debug in the URL shows how the camera is reading the face, with settings to tune it
const debug = new URLSearchParams(location.search).has('debug')
const DebugPanel = defineAsyncComponent(() => import('./DebugPanel.vue'))
const readings = shallowRef<MirrorReadings>()

// Finger travel, in pixels, that moves the head one step
const SWIPE_STEP = 20
// Two taps within this many ms count as a double tap
const DOUBLE_TAP_MS = 300

const face = ref(centre)

const show = (key: string) => {
  const next = nextFace(face.value, key)
  if (next) face.value = next
  return next
}

const onKeyDown = (e: KeyboardEvent) => {
  // Leave browser shortcuts like Cmd+R, and keys meant for the debug sliders, alone
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target instanceof HTMLInputElement) return
  if (show(e.key)) e.preventDefault()
}

// Dragging acts like holding the arrow keys: every SWIPE_STEP pixels moves one face,
// so one long drag sweeps the head round. Drag right turns it right, drag up tilts it up.
// The axis is fixed by the first step of each drag; dragging back reverses along it.
let drag: { x: number, y: number, axis: 'x' | 'y' | null } | null = null

const onTouchStart = (e: TouchEvent) => {
  const t = e.changedTouches[0]
  drag = { x: t.clientX, y: t.clientY, axis: null }
}

const onTouchMove = (e: TouchEvent) => {
  if (!drag) return
  const t = e.changedTouches[0]
  const dx = t.clientX - drag.x
  const dy = t.clientY - drag.y

  if (!drag.axis) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_STEP) return
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
  }

  const delta = drag.axis === 'x' ? dx : dy
  const steps = Math.trunc(delta / SWIPE_STEP)
  for (let i = 0; i < Math.abs(steps); i++) {
    if (drag.axis === 'x') show(steps > 0 ? 'ArrowRight' : 'ArrowLeft')
    else show(steps > 0 ? 'ArrowDown' : 'ArrowUp')
  }

  // Move the reference point by the distance used, keeping any remainder
  if (drag.axis === 'x') drag.x += steps * SWIPE_STEP
  else drag.y += steps * SWIPE_STEP
}

// Phones have no letter keys, so a double tap shows a random expression instead
let lastTap = 0

const onTouchEnd = () => {
  const wasTap = drag !== null && drag.axis === null
  drag = null
  if (!wasTap) return

  const now = Date.now()
  if (now - lastTap < DOUBLE_TAP_MS) {
    face.value = randomExpression(face.value)
    lastTap = 0
  } else {
    lastTap = now
  }
}

// Copying the visitor's head through their camera. Off until they ask for it, and the
// face tracking code is only downloaded then.
const cameraAvailable = !!navigator.mediaDevices?.getUserMedia
const mirror = ref<'off' | 'starting' | 'calibrating' | 'on' | 'failed'>('off')
let stopMirror: (() => void) | undefined

const mirrorLabel = computed(() => ({
  off: '📷 Copy me',
  starting: 'Starting camera…',
  calibrating: 'Look at the screen…',
  on: '📷 Stop copying',
  failed: 'Camera unavailable',
})[mirror.value])

const toggleMirror = async () => {
  if (mirror.value === 'calibrating' || mirror.value === 'on') {
    stopMirror?.()
    stopMirror = undefined
    mirror.value = 'off'
    readings.value = undefined
    face.value = centre
    return
  }

  mirror.value = 'starting'
  try {
    const { startMirror } = await import('./mirror')
    stopMirror = await startMirror({
      onFace: f => { face.value = f },
      onCalibrated: () => { mirror.value = 'on' },
      onReadings: debug ? r => { readings.value = r } : undefined,
    })
    if (mirror.value === 'starting') mirror.value = 'calibrating'
  } catch (e) {
    console.error(e)
    mirror.value = 'failed'
  }
}

onMounted(() => {
  // Preload every photo so switching faces doesn't flicker
  allFaces.forEach(f => { new Image().src = faceUrl(f) })
  window.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
  stopMirror?.()
})
</script>
