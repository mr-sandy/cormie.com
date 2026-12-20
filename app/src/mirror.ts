// Copies the visitor's head movements using their camera. Face tracking runs on the
// device with MediaPipe; no video leaves the browser. This module is loaded on demand,
// so visitors who never press the camera button don't download any of it.

import { FaceLandmarker, FilesetResolver, type Category } from '@mediapipe/tasks-vision'
import { matchExpression, isExpressive, type Scores } from './expressions'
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

// How much each new frame counts towards the smoothed readings (0..1); lower is steadier
// but laggier. Expressions are lighter so they show quickly; settling (below) stops flicker.
const SMOOTHING = 0.35
const EXPRESSION_SMOOTHING = 0.6

// The first moments after the camera starts are taken as the visitor's resting face, and
// the way their head is pointing then as straight ahead, since they've just pressed the
// button and are probably looking at the screen. Restarting the camera recalibrates.
const RESTING_MS = 1000

// An expression has to be seen in this many frames running before it shows, and gone for
// this many before it ends; ending is slower so a held face doesn't blink out
const SETTLE_FRAMES = 2
const CLEAR_FRAMES = 6

// Expressions only start with the head near straight ahead and nearly still: turning skews
// the expression readings, and the expression photos all face forwards anyway. Turning the
// head away ends any expression showing, so the head direction takes over. Speed alone
// doesn't end one, as pulling a face can make the head seem to move.
const EXPRESSION_MAX_ANGLE = 12  // degrees from straight ahead
const EXPRESSION_MAX_SPEED = 25  // degrees per second

// Also used by scripts/fingerprint-faces.mjs, in IMAGE mode, to read the photos
export async function createLandmarker(runningMode: 'VIDEO' | 'IMAGE' = 'VIDEO'): Promise<FaceLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL)
  const create = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode,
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
// onCalibrated is called once the resting face and straight-ahead angle have been taken.
// Resolves to a function that stops the camera again.
export async function startMirror(onFace: (face: string) => void, onCalibrated: () => void): Promise<() => void> {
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
  let speed = 0
  let previous: { turn: number, tilt: number, time: number } | undefined
  let resting: { scores: Scores, yaw: number, pitch: number } | undefined
  let restingFrames: { scores: Scores, yaw: number, pitch: number }[] = []
  let restingStart: number | undefined
  // The expression showing (all its takes, and the one shown), and the one waiting to settle
  let showing: string[] | undefined
  let expression: string | undefined
  let smoothed: Scores = {}
  let candidate: string[] | undefined
  let candidateFrames = 0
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

    const scores: Scores = Object.fromEntries(
      (result.faceBlendshapes[0]?.categories ?? [])
        .filter((c: Category) => isExpressive(c.categoryName))
        .map((c: Category) => [c.categoryName, c.score]),
    )

    if (!resting) {
      restingStart ??= performance.now()
      restingFrames.push({ scores, yaw, pitch })
      if (performance.now() - restingStart >= RESTING_MS) {
        const average = (value: (f: typeof restingFrames[number]) => number) =>
          restingFrames.reduce((sum, f) => sum + value(f), 0) / restingFrames.length
        resting = {
          scores: Object.fromEntries(Object.keys(scores).map(k => [k, average(f => f.scores[k] ?? 0)])),
          yaw: average(f => f.yaw),
          pitch: average(f => f.pitch),
        }
        restingFrames = []
        onCalibrated()
      }
    } else {
      turn += (TURN_SIGN * (yaw - resting.yaw) / TURN_STEP - turn) * SMOOTHING
      tilt += (TILT_SIGN * (pitch - resting.pitch) / TILT_STEP - tilt) * SMOOTHING

      // Measured on the smoothed pose, so tracking jitter doesn't read as movement
      const time = performance.now()
      if (previous && time > previous.time) {
        const moved = Math.hypot((turn - previous.turn) * TURN_STEP, (tilt - previous.tilt) * TILT_STEP)
        speed = moved / ((time - previous.time) / 1000)
      }
      previous = { turn, tilt, time }
      const headAhead = Math.hypot(turn * TURN_STEP, tilt * TILT_STEP) < EXPRESSION_MAX_ANGLE
      const headStill = speed < EXPRESSION_MAX_SPEED

      const rest = resting.scores
      smoothed = Object.fromEntries(Object.keys(scores).map(k => {
        const last = smoothed[k] ?? rest[k]
        return [k, last + (scores[k] - last) * EXPRESSION_SMOOTHING]
      }))
      let match = headAhead ? matchExpression(smoothed, rest, showing) : undefined
      // While the head moves, keep what's showing but don't start anything new
      if (!headStill && match !== showing) match = match && showing

      if (match === candidate) candidateFrames++
      else {
        candidate = match
        candidateFrames = 1
      }
      if (candidate !== showing && candidateFrames === (candidate ? SETTLE_FRAMES : CLEAR_FRAMES)) {
        showing = candidate
        expression = showing?.[Math.floor(Math.random() * showing.length)]
      }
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
