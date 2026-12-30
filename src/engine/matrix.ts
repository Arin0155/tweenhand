/** 4x4 matrices as 16 numbers, row by row. */
export type Mat = number[]
export const identity: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export function multiply(...ms: Mat[]): Mat {
  return ms.reduce((a, b) => {
    const o = new Array<number>(16)
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + a[r * 4 + 3]! * b[12 + c]!
    return o
  })
}
export const translate = (x: number, y: number, z = 0): Mat => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1]
export const scale = (x: number, y: number, z = 1): Mat => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
export function rotate(axis: 'x' | 'y' | 'z', degrees: number): Mat {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  if (axis === 'x') return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]
  if (axis === 'y') return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}
/** The way back. Null when everything is squeezed flat, so that there is none. */
export function inverse(m: Mat): Mat | null {
  const a = [0, 1, 2, 3].map((r) => [...m.slice(r * 4, r * 4 + 4), ...identity.slice(r * 4, r * 4 + 4)])
  for (let c = 0; c < 4; c++) {
    const best = a.slice(c).reduce((x, y) => (Math.abs(y[c]!) > Math.abs(x[c]!) ? y : x)), by = best[c]!
    if (Math.abs(by) < 1e-9) return null
    a[a.indexOf(best)] = a[c]!
    a[c] = best.map((v) => v / by)
    a.forEach((row, r) => r !== c && (a[r] = row.map((v, i) => v - row[c]! * a[c]![i]!)))
  }
  return a.flatMap((row) => row.slice(4))
}
/** x, y, z, w before the perspective divide. */
export const project = (m: Mat, x: number, y: number, z = 0): [number, number, number, number] =>
  [0, 4, 8, 12].map((r) => m[r]! * x + m[r + 1]! * y + m[r + 2]! * z + m[r + 3]!) as [number, number, number, number]
/** The other way round: which point of a flat thing lands at a place on the frame. Null when it is seen exactly from its side. */
export function onPlane(m: Mat, [X, Y]: [number, number]): [number, number] | null {
  const a = m[0]! - X * m[12]!, b = m[1]! - X * m[13]!, c = m[4]! - Y * m[12]!, d = m[5]! - Y * m[13]!, e = X * m[15]! - m[3]!, f = Y * m[15]! - m[7]!, det = a * d - b * c
  return Math.abs(det) < 1e-9 ? null : [(e * d - b * f) / det, (a * f - e * c) / det]
}
