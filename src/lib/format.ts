const cache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number) {
  const key = `${min}|${max}`
  let f = cache.get(key)
  if (!f) cache.set(key, (f = new Intl.NumberFormat('en-US', { minimumFractionDigits: min, maximumFractionDigits: max })))
  return f
}

const MINUS = '\u2212'
const hasValue = (s: string) => /[1-9]/.test(s)

export const num = (v: number, decimals = 0) => nf(decimals, decimals).format(v).replace('-', MINUS)
export const qty = (v: number) => nf(0, 2).format(v)
export function usd(v: number, decimals = 2) {
  const r = nf(decimals, decimals).format(Math.abs(v))
  return `${v < 0 && hasValue(r) ? MINUS : ''}$${r}`
}
export function signedUsd(v: number, decimals = 2) {
  const s = usd(v, decimals)
  return v > 0 && hasValue(s) ? `+${s}` : s
}
/** v is a fraction: 0.01 is 1%. */
export function signedPct(v: number, decimals = 2) {
  const r = nf(decimals, decimals).format(Math.abs(v * 100))
  return `${!hasValue(r) ? '' : v > 0 ? '+' : MINUS}${r}%`
}
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export const compactUsd = (v: number) => '$' + compact.format(v)

/** Token prices far below a cent keep three significant digits. */
export function tokenUsd(v: number) {
  if (v >= 0.01) return usd(v, 4)
  if (!(v > 0)) return '$0'
  return `$${v.toFixed(Math.min(18, Math.max(2, -Math.floor(Math.log10(v)) + 2)))}`
}

export const timeUtc = (ms: number) => new Date(ms).toISOString().slice(11, 19) + ' UTC'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const dayUtc = (ms: number) => `${new Date(ms).getUTCDate()} ${MONTHS[new Date(ms).getUTCMonth()]}`
export const dateTimeUtc = (ms: number) => `${dayUtc(ms)}, ${new Date(ms).toISOString().slice(11, 16)} UTC`
export function ago(ms: number, now: number) {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return dateTimeUtc(ms)
}
export const shortHex = (v: string) => `${v.slice(0, 8)}…${v.slice(-6)}`
export const tone = (v: number) => (v > 1e-9 ? 'gain' : v < -1e-9 ? 'loss' : 'flat')
export const plural = (n: number, one: string, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`
