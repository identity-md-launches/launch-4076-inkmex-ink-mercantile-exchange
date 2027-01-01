import { cleanName } from './engine'

export interface Result {
  name: string
  /** Fraction: 0.05 is 5%. */
  ret: number
  trades: number
  winRate: number | null
  startedAt: number
  at: number
}

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)))

export const encodeResult = (r: Result) =>
  b64(JSON.stringify([1, r.name, Math.round(r.ret * 1e4), r.trades, r.winRate === null ? -1 : Math.round(r.winRate * 1000), Math.round(r.startedAt / 1000), Math.round(r.at / 1000)]))

export function decodeResult(code: string, now: number): Result | null {
  if (!/^[\w-]{8,400}$/.test(code)) return null
  try {
    const a = JSON.parse(unb64(code)) as unknown[]
    if (!Array.isArray(a) || a[0] !== 1 || typeof a[1] !== 'string') return null
    const nums = a.slice(2)
    if (nums.length !== 5 || !nums.every((n) => typeof n === 'number' && Number.isInteger(n))) return null
    const [ret, trades, win, start, at] = nums as number[]
    const name = cleanName(a[1])
    if (!name || ret < -10000 || ret > 1e8 || trades < 0 || trades > 1000 || win < -1 || win > 1000 || start > at || start < 1.7e9 || at * 1000 > now + 86_400_000) return null
    return { name, ret: ret / 1e4, trades, winRate: win < 0 ? null : win / 1000, startedAt: start * 1000, at: at * 1000 }
  } catch {
    return null
  }
}

/** Accepts a bare code or a whole result link. */
export const codeFrom = (text: string) => text.trim().match(/(?:^|[?&]r=)([\w-]{8,400})$/)?.[1] ?? ''
