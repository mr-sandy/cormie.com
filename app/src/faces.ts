// Photo set and keyboard behaviour recreated from the 2020 Next.js version of the site.

export const centre = 'centre-1'

// Head turning left/right; centre sits in the middle of both lines.
const horizontal = [
  'left-6', 'left-5', 'left-4', 'left-3', 'left-2', 'left-1',
  centre,
  'right-0', 'right-1', 'right-2', 'right-3', 'right-4', 'right-5', 'right-6',
]

// Head tilting up/down, top to bottom.
const vertical = [
  'up-5', 'up-4', 'up-3', 'up-2', 'up-1',
  centre,
  'down-1', 'down-2', 'down-3', 'down-4', 'down-5', 'down-6',
]

const expressions: Record<string, string> = {
  q: 'smile', w: 'aargh1', e: 'aargh2', r: 'aargh3', t: 'cry', y: 'cry2',
  u: 'cry3', i: 'eh', o: 'gasp', p: 'grr', a: 'grr2', s: 'smile2',
  d: 'hmph', f: 'ooh', g: 'sad', h: 'scream', j: 'smile3', k: 'youwhat',
}

const arrows: Record<string, [string[], number]> = {
  ArrowLeft: [horizontal, -1],
  ArrowRight: [horizontal, 1],
  ArrowUp: [vertical, -1],
  ArrowDown: [vertical, 1],
}

export const expressionFaces = Object.values(expressions)

// Photos that are takes of the same expression, as far as face tracking can tell (their
// fingerprints are 93% or more alike). Copying the visitor's face treats each set as a
// single expression and shows any one of them.
export const expressionTakes = [
  ['aargh1', 'aargh2', 'aargh3', 'gasp', 'scream'],
  ['cry', 'cry2', 'cry3'],
  ['smile2', 'smile3'],
  ['ooh', 'youwhat'],
]

export const allFaces = [...new Set([...horizontal, ...vertical, ...expressionFaces])]

// A random letter-key expression, never the one already showing
export function randomExpression(current: string): string {
  const choices = expressionFaces.filter(face => face !== current)
  return choices[Math.floor(Math.random() * choices.length)]
}

export const faceUrl =(face: string) => `/img/${face}.jpg`

// How far past the halfway point between two photos the head has to go before the face
// moves, so it doesn't flicker when the head sits right on a boundary
const HYSTERESIS = 0.2

// The face to show for a head pose, measured in photos along each line (fractional):
// turn > 0 is towards the right-* photos, tilt > 0 towards the down-* photos.
// There are no diagonal photos, so only the stronger of the two is used.
export function faceForHead(turn: number, tilt: number, current: string): string {
  const [line, offset] = Math.abs(turn) >= Math.abs(tilt) ? [horizontal, turn] : [vertical, tilt]
  const target = line.indexOf(centre) + offset

  const index = line.indexOf(current)
  if (index !== -1 && Math.abs(target - index) < 0.5 + HYSTERESIS) return current
  return line[Math.min(Math.max(Math.round(target), 0), line.length - 1)]
}

// Returns the face to show after a key press, or undefined if the key isn't handled.
// An arrow on the wrong axis (or from an expression) snaps back to centre;
// at the end of a line the face stays put.
export function nextFace(current: string, key: string): string | undefined {
  const expression = expressions[key.toLowerCase()]
  if (expression) return expression

  const arrow = arrows[key]
  if (!arrow) return undefined

  const [line, step] = arrow
  const index = line.indexOf(current)
  if (index === -1) return centre
  return line[Math.min(Math.max(index + step, 0), line.length - 1)]
}
