/** A browser small enough for tests: storage that survives a reload, a network under control, and a clock moved by hand. */
import { vi } from 'vitest'

export const MINUTE = 60_000
export interface World {
  disk: Map<string, string>
  /** Mid prices by Hyperliquid coin, or null while Hyperliquid is down. */
  hyper: Record<string, number> | null
  /** Spot prices by gold-api.com symbol, or null while that is down too. */
  spot: Record<string, number> | null
  /** Price history: rows, 'hang' for a request that never ends, 'fail' for an error. */
  history: 'hang' | 'fail' | { t: number; o: number; h: number; l: number; c: number }[]
  /** Every address asked, with the body sent. */
  asked: string[]
  /** Makes saving the given key fail. */
  full: (key: string) => boolean
  emit: (type: string, event: object) => void
}

export function world(now: number): World {
  const disk = new Map<string, string>()
  const handlers = new Map<string, ((e: object) => void)[]>()
  const on = (type: string, fn: (e: object) => void) => void handlers.set(type, [...(handlers.get(type) ?? []), fn])
  const w: World = { disk, hyper: {}, spot: null, history: [], asked: [], full: () => false, emit: (type, e) => handlers.get(type)?.forEach((fn) => fn(e)) }
  vi.useFakeTimers({ now })
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (w.full(k)) throw new Error('QuotaExceededError')
      disk.set(k, v)
    },
    removeItem: (k: string) => void disk.delete(k),
  })
  vi.stubGlobal('addEventListener', on)
  vi.stubGlobal('document', { hidden: false, addEventListener: on, getElementById: () => null })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('WebSocket', class {
    static OPEN = 1
    constructor() {
      throw new Error('No sockets here')
    }
  })
  vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
    w.asked.push(`${url} ${init?.body ?? ''}`)
    const ok = (body: unknown) => ({ ok: true, json: async () => body })
    if (url.includes('gold-api')) {
      const price = w.spot?.[url.split('/').at(-1)!]
      if (price === undefined) throw new TypeError('Failed to fetch')
      return ok({ price, updatedAt: new Date().toISOString() })
    }
    if (JSON.parse(init!.body!).type === 'candleSnapshot') {
      if (w.history === 'hang') return new Promise(() => {})
      if (w.history === 'fail') throw new TypeError('Failed to fetch')
      return ok(w.history.map((c) => ({ ...c, v: 1 })))
    }
    if (!w.hyper) throw new TypeError('Failed to fetch')
    const coins = Object.entries(w.hyper)
    return ok([{ universe: coins.map(([name]) => ({ name })) }, coins.map(([, midPx]) => ({ midPx: String(midPx), prevDayPx: String(midPx), dayNtlVlm: '1', oraclePx: String(midPx) }))])
  })
  return w
}

/** Ends everything the page was doing, without moving the clock (clearing timers alone would reset it). */
export function shut() {
  const now = Date.now()
  vi.clearAllTimers()
  vi.setSystemTime(now)
}

/** Loads the site's data layer as a page load would: everything in memory starts again, the disk stays. */
export async function load(start = true) {
  shut()
  vi.resetModules()
  const feed = await import('./feed')
  const account = await import('./account')
  const markets = await import('../config/markets')
  const ui = await import('./ui')
  if (start) {
    account.startAccount()
    feed.startFeed()
    await vi.advanceTimersByTimeAsync(0)
  }
  return { ...feed, ...account, ...markets, ...ui }
}
