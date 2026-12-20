// Reads each expression photo with MediaPipe and saves its fingerprint (how its blendshape
// scores differ from the centre photo) to src/face-fingerprints.json, for matching the
// visitor's expressions. Re-run with `npm run fingerprints` after changing the photos.
// MediaPipe only runs in a browser, so this serves the app with Vite and reads the photos
// in headless Chrome. It reads them in VIDEO mode, as the live camera is, since that scores
// faces noticeably differently from IMAGE mode.

import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome' })

try {
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0])

  const fingerprints = await page.evaluate(async () => {
    const { createLandmarker } = await import('/src/mirror.ts')
    const { centre, expressionFaces, faceUrl } = await import('/src/faces.ts')
    const { isExpressive } = await import('/src/expressions.ts')
    const landmarker = await createLandmarker('VIDEO')

    // Each photo is shown as a run of video frames, so the tracking settles on it
    const FRAMES = 30
    let time = 0
    const read = async face => {
      const img = new Image()
      img.src = faceUrl(face)
      await img.decode()
      let result
      for (let i = 0; i < FRAMES; i++) result = landmarker.detectForVideo(img, time += 33)
      const categories = result.faceBlendshapes[0]?.categories
      if (!categories) throw new Error(`No face found in ${face}`)
      return Object.fromEntries(categories.filter(c => isExpressive(c.categoryName)).map(c => [c.categoryName, c.score]))
    }

    const resting = await read(centre)
    const result = {}
    for (const face of expressionFaces) {
      const scores = await read(face)
      result[face] = Object.fromEntries(Object.keys(scores).map(k => [k, +(scores[k] - resting[k]).toFixed(3)]))
    }
    return result
  })

  const out = new URL('../src/face-fingerprints.json', import.meta.url)
  await writeFile(out, JSON.stringify(fingerprints, null, 2) + '\n')
  console.log(`Fingerprinted ${Object.keys(fingerprints).length} photos`)
} finally {
  await browser.close()
  await server.close()
}
