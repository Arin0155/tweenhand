/** Works out what is typed into a number field, such as "300/2", "1,5 s" or "50 %". Null when it is not a number. */
export function sum(text: string): number | null {
  const parts = text.trim().replace(/\s*(px|%|°|s)$/, '').replaceAll(',', '.').match(/\d+\.?\d*|\.\d+|[-+*/()]|\S/g) ?? []
  let i = 0
  const one = (): number => {
    const p = parts[i++]
    if (p === '-') return -one()
    if (p === '+') return one()
    if (p === '(') {
      const v = plus()
      return parts[i++] === ')' ? v : NaN
    }
    return /^[\d.]+$/.test(p ?? '') ? Number(p) : NaN
  }
  const times = (): number => {
    let v = one()
    while (parts[i] === '*' || parts[i] === '/') v = parts[i++] === '*' ? v * one() : v / one()
    return v
  }
  const plus = (): number => {
    let v = times()
    while (parts[i] === '+' || parts[i] === '-') v = parts[i++] === '+' ? v + times() : v - times()
    return v
  }
  const v = plus()
  return i >= parts.length && Number.isFinite(v) ? v : null
}
