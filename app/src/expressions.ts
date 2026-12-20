// Matches a live face to the closest expression photo. Each photo has a fingerprint: how
// MediaPipe's blendshape scores for it differ from the resting centre photo. Live scores are
// compared the same way, against the visitor's own resting face, so it doesn't matter that
// people's faces score differently at rest. Fingerprints are made by `npm run fingerprints`.

import fingerprints from './face-fingerprints.json'
import { expressionFaces, expressionTakes } from './faces'

export type Scores = Record<string, number>

// Tunable live from the ?debug panel, so they're kept in one object
export const expressionSettings = {
  // To start, the face has to have changed this much from rest overall, so a slight
  // expression in a photo (like eh) isn't matched by a twitch...
  minChange: 0.2,
  // ...point the same way as a photo's fingerprint (cosine similarity)...
  minSimilarity: 0.5,
  // ...and be at least this much of that photo's strength
  minStrength: 0.2,

  // Once showing, an expression stays while it still roughly matches, so it doesn't drop out
  // as the face relaxes a little or flick between photos that read alike (sad, hmph, grr2)...
  keepChange: 0.1,
  keepSimilarity: 0.35,
  keepStrength: 0.1,
  // ...unless another expression matches better by this much
  switchLead: 0.03,
}

// Only readings that change by at least this much in some photo are compared. The rest
// (mouth frown, nose sneer, cheek puff...) don't show in any photo, so a live face using
// them would only be pushed away from every match.
const RELEVANT = 0.1

// Gaze direction isn't an expression, and _neutral is a summary rather than a muscle
export const isExpressive = (name: string) => name !== '_neutral' && !name.startsWith('eyeLook')

const allPrints = fingerprints as Record<string, Scores>
const relevant = [...new Set(Object.values(allPrints).flatMap(p => Object.keys(p)))]
  .filter(k => Object.values(allPrints).some(p => Math.abs(p[k]) >= RELEVANT))
const prints: Record<string, Scores> = Object.fromEntries(Object.entries(allPrints)
  .map(([face, p]) => [face, Object.fromEntries(relevant.map(k => [k, p[k]]))]))

// Each expression is one or more takes; photos without a fingerprint are left out
const targets = [
  ...expressionTakes,
  ...expressionFaces.filter(f => !expressionTakes.flat().includes(f)).map(f => [f]),
].map(takes => takes.filter(f => prints[f])).filter(takes => takes.length)

const dot = (a: Scores, b: Scores) => Object.keys(b).reduce((sum, k) => sum + (a[k] ?? 0) * b[k], 0)

export type Ranking = {
  // How the face differs from rest in the readings that matter, and by how much overall
  change: Scores
  changeSize: number
  // Every expression, closest first
  ranked: { takes: string[], similarity: number, strength: number }[]
}

// How close the live face is to each expression
export function rankExpressions(live: Scores, resting: Scores): Ranking {
  const change = Object.fromEntries(relevant.map(k => [k, (live[k] ?? 0) - (resting[k] ?? 0)]))
  const changeSize = Math.sqrt(dot(change, change))

  const ranked = targets.map(takes => {
    // An expression with several takes counts as close as its closest take
    const closest = takes.map(face => {
      const p = prints[face]
      const printSize = dot(p, p)
      return {
        similarity: changeSize ? dot(change, p) / (changeSize * Math.sqrt(printSize)) : 0,
        strength: dot(change, p) / printSize,
      }
    }).sort((a, b) => b.similarity - a.similarity)[0]
    return { takes, ...closest }
  }).sort((a, b) => b.similarity - a.similarity)

  return { change, changeSize, ranked }
}

// The takes of the expression the face is pulling, or undefined for none in particular.
// showing is the expression currently shown, as returned by an earlier call.
export function matchExpression({ changeSize, ranked }: Ranking, showing?: string[]): string[] | undefined {
  const s = expressionSettings
  const starters = ranked.filter(r => changeSize >= s.minChange && r.strength >= s.minStrength && r.similarity >= s.minSimilarity)

  const kept = ranked.find(r => r.takes === showing)
  if (kept && changeSize >= s.keepChange && kept.strength >= s.keepStrength && kept.similarity >= s.keepSimilarity) {
    const rival = starters.find(r => r !== kept)
    if (!rival || rival.similarity - kept.similarity < s.switchLead) return kept.takes
  }

  return starters[0]?.takes
}
