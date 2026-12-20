// Copies the visitor's head movements using their camera. Face tracking runs on the
// device with MediaPipe; no video leaves the browser. This module is loaded on demand,
// so visitors who never press the camera button don't download any of it.

import { FaceLandmarker, FilesetResolver, type Category } from '@mediapipe/tasks-vision'
import { isExpressive, matchExpression, rankExpressions, type Ranking, type Scores } from './expressions'
import { faceForHead } from './faces'

// Keep in step with the @mediapipe/tasks-vision version in package.json
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm'
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

// Turning your head to your left should turn the photo to its right, like a mirror.
// Flip these if a direction comes out backwards.
const TURN_SIGN = -1
const TILT_SIGN = -1

// The first moments after the camera starts are taken as the visitor's resting face, and
// the way their head is pointing then as straight ahead, since they've just pressed the
// button and are probably looking at the screen. Restarting the camera recalibrates.
const RESTING_MS = 1000

// How often the ?debug panel is sent fresh readings
const DEBUG_MS = 100

// Tunable live from the ?debug panel, so they're kept in one object
export const mirrorSettings = {
  // Degrees of head rotation per photo along each line
  turnStep: 5,
  tiltStep: 5,

  // How much each new frame counts towards the smoothed readings (0..1); lower is steadier
  // but laggier. Expressions are lighter so they show quickly; settling (below) stops flicker.
  smoothing: 0.35,
  expressionSmoothing: 0.6,

  // An expression has to be seen in this many frames running before it shows, and gone for
  // this many before it ends; ending is slower so a held face doesn't blink out
  settleFrames: 2,
  clearFrames: 6,

  // Expressions only start with the head near straight ahead and nearly still: turning skews
  // the expression readings, and the expression photos all face forwards anyway. Turning the
  // head away ends any expression showing, so the head direction takes over. Speed alone
  // doesn't end one, as pulling a face can make the head seem to move.
  expressionMaxAngle: 12,  // degrees from straight ahead
  expressionMaxSpeed: 25,  // degrees per second
}

// What the ?debug panel shows
export type MirrorReadings = {
  // Degrees from straight ahead (right and down are positive), and degrees per second
  turn: number
  tilt: number
  speed: number
  headAhead: boolean
  headStill: boolean
  ranking: Ranking
  showing?: string[]
  candidate?: string[]
}

// Also used by scripts/fingerprint-faces.mjs to read the photos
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
// Passing onReadings turns on debugging: it's sent the workings, and the camera picture shows.
// Resolves to a function that stops the camera again.
export async function startMirror({ onFace, onCalibrated, onReadings }: {
  onFace: (face: string) => void
  onCalibrated: () => void
  onReadings?: (readings: MirrorReadings) => void
}): Promise<() => void> {
  // Ask for the camera first so the permission prompt doesn't wait on the model download
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  })

  // Safari only delivers frames to a video that is in the page, so keep it there but invisible,
  // unless debugging, when it's a small mirrored picture in the corner
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  video.style.cssText = onReadings
    ? 'position:fixed;left:12px;bottom:12px;width:160px;transform:scaleX(-1);border-radius:6px;pointer-events:none'
    : 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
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
  let lastReadings = 0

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
      const s = mirrorSettings
      turn += (TURN_SIGN * (yaw - resting.yaw) / s.turnStep - turn) * s.smoothing
      tilt += (TILT_SIGN * (pitch - resting.pitch) / s.tiltStep - tilt) * s.smoothing

      // Measured on the smoothed pose, so tracking jitter doesn't read as movement
      const time = performance.now()
      if (previous && time > previous.time) {
        const moved = Math.hypot((turn - previous.turn) * s.turnStep, (tilt - previous.tilt) * s.tiltStep)
        speed = moved / ((time - previous.time) / 1000)
      }
      previous = { turn, tilt, time }
      const headAhead = Math.hypot(turn * s.turnStep, tilt * s.tiltStep) < s.expressionMaxAngle
      const headStill = speed < s.expressionMaxSpeed

      const rest = resting.scores
      smoothed = Object.fromEntries(Object.keys(scores).map(k => {
        const last = smoothed[k] ?? rest[k]
        return [k, last + (scores[k] - last) * s.expressionSmoothing]
      }))
      const ranking = rankExpressions(smoothed, rest)
      let match = headAhead ? matchExpression(ranking, showing) : undefined
      // While the head moves, keep what's showing but don't start anything new
      if (!headStill && match !== showing) match = match && showing

      if (match === candidate) candidateFrames++
      else {
        candidate = match
        candidateFrames = 1
      }
      if (candidate !== showing && candidateFrames >= (candidate ? s.settleFrames : s.clearFrames)) {
        showing = candidate
        expression = showing?.[Math.floor(Math.random() * showing.length)]
      }

      if (onReadings && time - lastReadings >= DEBUG_MS) {
        lastReadings = time
        onReadings({
          turn: turn * s.turnStep, tilt: tilt * s.tiltStep, speed, headAhead, headStill,
          ranking, showing, candidate,
        })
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
