// Matches a live face to the closest expression photo. Each photo has a fingerprint: how
// MediaPipe's blendshape scores for it differ from the resting centre photo. Live scores are
// compared the same way, against the visitor's own resting face, so it doesn't matter that
// people's faces score differently at rest. Fingerprints are made by `npm run fingerprints`.

import fingerprints from './face-fingerprints.json'
import { expressionFaces, expressionTakes } from './faces'

export type Scores = Record<string, number>

// The face has to have changed this much from rest overall, so a slight expression
// in a photo (like eh) isn't matched by a twitch...
const MIN_CHANGE = 0.4
// ...point the same way as a photo's fingerprint (cosine similarity)...
const MIN_SIMILARITY = 0.6
// ...be at least this much of that photo's strength...
const MIN_STRENGTH = 0.35
// ...and beat the next closest expression by this much
const MIN_LEAD = 0.05

// Gaze direction isn't an expression, and _neutral is a summary rather than a muscle
export const isExpressive = (name: string) => name !== '_neutral' && !name.startsWith('eyeLook')

const prints = fingerprints as Record<string, Scores>

// Each expression is one or more takes; photos without a fingerprint are left out
const targets = [
  ...expressionTakes,
  ...expressionFaces.filter(f => !expressionTakes.flat().includes(f)).map(f => [f]),
].map(takes => takes.filter(f => prints[f])).filter(takes => takes.length)

const dot = (a: Scores, b: Scores) => Object.keys(b).reduce((sum, k) => sum + (a[k] ?? 0) * b[k], 0)

// The takes of the expression the face is pulling, or undefined for none in particular
export function matchExpression(live: Scores, resting: Scores): string[] | undefined {
  const change = Object.fromEntries(Object.keys(live).map(k => [k, live[k] - (resting[k] ?? 0)]))
  const changeSize = Math.sqrt(dot(change, change))
  if (changeSize < MIN_CHANGE) return undefined

  const ranked = targets.map(takes => {
    // An expression with several takes counts as close as its closest take
    const best = Math.max(...takes.map(face => {
      const p = prints[face]
      const printSize = dot(p, p)
      const strength = dot(change, p) / printSize
      return strength < MIN_STRENGTH ? -1 : dot(change, p) / (changeSize * Math.sqrt(printSize))
    }))
    return { takes, similarity: best }
  }).sort((a, b) => b.similarity - a.similarity)

  const [first, second] = ranked
  if (!first || first.similarity < MIN_SIMILARITY) return undefined
  if (second && first.similarity - second.similarity < MIN_LEAD) return undefined
  return first.takes
}
