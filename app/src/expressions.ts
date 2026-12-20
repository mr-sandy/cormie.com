// Matches a live face to the closest expression photo. Each photo has a fingerprint: how
// MediaPipe's blendshape scores for it differ from the resting centre photo. Live scores are
// compared the same way, against the visitor's own resting face, so it doesn't matter that
// people's faces score differently at rest. Fingerprints are made by `npm run fingerprints`.

import fingerprints from './face-fingerprints.json'
import { expressionFaces, expressionTakes } from './faces'

export type Scores = Record<string, number>

// To start, the face has to have changed this much from rest overall, so a slight
// expression in a photo (like eh) isn't matched by a twitch...
const MIN_CHANGE = 0.2
// ...point the same way as a photo's fingerprint (cosine similarity)...
const MIN_SIMILARITY = 0.5
// ...and be at least this much of that photo's strength
const MIN_STRENGTH = 0.2

// Once showing, an expression stays while it still roughly matches, so it doesn't drop out
// as the face relaxes a little or flick between photos that read alike (sad, hmph, grr2)...
const KEEP_CHANGE = 0.1
const KEEP_SIMILARITY = 0.35
const KEEP_STRENGTH = 0.1
// ...unless another expression matches better by this much
const SWITCH_LEAD = 0.03

// Gaze direction isn't an expression, and _neutral is a summary rather than a muscle
export const isExpressive = (name: string) => name !== '_neutral' && !name.startsWith('eyeLook')

const prints = fingerprints as Record<string, Scores>

// Each expression is one or more takes; photos without a fingerprint are left out
const targets = [
  ...expressionTakes,
  ...expressionFaces.filter(f => !expressionTakes.flat().includes(f)).map(f => [f]),
].map(takes => takes.filter(f => prints[f])).filter(takes => takes.length)

const dot = (a: Scores, b: Scores) => Object.keys(b).reduce((sum, k) => sum + (a[k] ?? 0) * b[k], 0)

// The takes of the expression the face is pulling, or undefined for none in particular.
// showing is the expression currently shown, as returned by an earlier call.
export function matchExpression(live: Scores, resting: Scores, showing?: string[]): string[] | undefined {
  const change = Object.fromEntries(Object.keys(live).map(k => [k, live[k] - (resting[k] ?? 0)]))
  const changeSize = Math.sqrt(dot(change, change))
  if (changeSize === 0) return undefined

  const ranked = targets.map(takes => {
    // An expression with several takes counts as close as its closest take
    const closest = takes.map(face => {
      const p = prints[face]
      const printSize = dot(p, p)
      return {
        similarity: dot(change, p) / (changeSize * Math.sqrt(printSize)),
        strength: dot(change, p) / printSize,
      }
    }).sort((a, b) => b.similarity - a.similarity)[0]
    return { takes, ...closest }
  }).sort((a, b) => b.similarity - a.similarity)

  const starters = ranked.filter(r => changeSize >= MIN_CHANGE && r.strength >= MIN_STRENGTH && r.similarity >= MIN_SIMILARITY)

  const kept = ranked.find(r => r.takes === showing)
  if (kept && changeSize >= KEEP_CHANGE && kept.strength >= KEEP_STRENGTH && kept.similarity >= KEEP_SIMILARITY) {
    const rival = starters.find(r => r !== kept)
    if (!rival || rival.similarity - kept.similarity < SWITCH_LEAD) return kept.takes
  }

  return starters[0]?.takes
}
