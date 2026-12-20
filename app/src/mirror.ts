// Copies the visitor's head movements using their camera. Face tracking runs on the
// device with MediaPipe; no video leaves the browser. This module is loaded on demand,
// so visitors who never press the camera button don't download any of it.

import { FaceLandmarker, FilesetResolver, type Category } from '@mediapipe/tasks-vision'
import { faceForHead } from './faces'

// Keep in step with the @mediapipe/tasks-vision version in package.json
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm'
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

// Degrees of head rotation per photo along each line
const TURN_STEP = 5
const TILT_STEP = 5

// Turning your head to your left should turn the photo to its right, like a mirror.
// Flip these if a direction comes out backwards.
const TURN_SIGN = -1
const TILT_SIGN = -1

// How much each new frame counts towards the smoothed pose (0..1); lower is steadier but laggier
const SMOOTHING = 0.35

// Expressions take over from head direction while held. Each switches on above its
// first threshold and off below its second, so it doesn't flicker on the edge.
const expressions: { face: string, score: (s: Record<string, number>) => number, on: number, off: number }[] = [
  { face: 'gasp', score: s => s.jawOpen, on: 0.5, off: 0.3 },
  { face: 'smile', score: s => (s.mouthSmileLeft + s.mouthSmileRight) / 2, on: 0.6, off: 0.4 },
  { face: 'grr', score: s => (s.browDownLeft + s.browDownRight) / 2, on: 0.6, off: 0.4 },
]

async function createLandmarker(): Promise<FaceLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL)
  const create = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  })
  try {
    return await create('GPU')
  } catch {
    return await create('CPU')
  }
}

// Starts the camera and calls onFace whenever the head moves to a different photo or
// expression. In between, the keyboard and touch controls still work: a face chosen by
// hand stays until the head moves enough to change what the camera picks.
// Resolves to a function that stops the camera again.
export async function startMirror(onFace: (face: string) => void): Promise<() => void> {
  // Ask for the camera first so the permission prompt doesn't wait on the model download
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  })

  // Safari only delivers frames to a video that is in the page, so keep it there but invisible
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.appendChild(video)

  let landmarker: FaceLandmarker | undefined
  let stopped = false
  let frame = 0
  const stop = () => {
    stopped = true
    cancelAnimationFrame(frame)
    stream.getTracks().forEach(t => t.stop())
    video.remove()
    landmarker?.close()
  }

  try {
    await video.play()
    landmarker = await createLandmarker()
  } catch (e) {
    stop()
    throw e
  }
  if (stopped) return stop

  let turn = 0
  let tilt = 0
  let expression: string | undefined
  let tracked: string | undefined
  let lastTime = -1

  const tick = () => {
    frame = requestAnimationFrame(tick)
    if (video.currentTime === lastTime) return
    lastTime = video.currentTime

    const result = landmarker!.detectForVideo(video, performance.now())
    const matrix = result.facialTransformationMatrixes[0]
    if (!matrix) return

    // The matrix is column-major; its third column is the direction the face points
    const [fx, fy, fz] = matrix.data.slice(8, 11)
    const yaw = Math.atan2(fx, fz) * 180 / Math.PI
    const pitch = Math.atan2(fy, Math.hypot(fx, fz)) * 180 / Math.PI
    turn += (TURN_SIGN * yaw / TURN_STEP - turn) * SMOOTHING
    tilt += (TILT_SIGN * pitch / TILT_STEP - tilt) * SMOOTHING

    const scores = Object.fromEntries(
      (result.faceBlendshapes[0]?.categories ?? []).map((c: Category) => [c.categoryName, c.score]),
    )
    const held = expressions.find(x => x.face === expression)
    if (!held || held.score(scores) < held.off) {
      expression = expressions.find(x => x.score(scores) > x.on)?.face
    }

    const next = expression ?? faceForHead(turn, tilt, tracked ?? '')
    if (next !== tracked) {
      tracked = next
      onFace(next)
    }
  }
  tick()

  return stop
}
