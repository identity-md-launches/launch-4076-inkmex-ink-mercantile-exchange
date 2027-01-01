/**
 * Market data. One public source, no key: Hyperliquid's XYZ perpetual markets, which track the
 * front-month futures and trade around the clock. WebSocket first, REST polling when it drops,
 * and the last price saved in this browser (shown with its time) when both fail.
 */
import { MARKETS, type Market, type MarketId } from '../config/markets'
import type { Candle } from './engine'
import { createStore, readJson, writeJson } from './store'

const REST = 'https://api.hyperliquid.xyz/info'
const SOCKET = 'wss://api.hyperliquid.xyz/ws'
const CACHE_KEY = 'inkmex.prices.v1'
/** A price counts as live only if the feed confirmed it within this window. */
export const LIVE_MS = 30_000

export interface Quote {
  price: number
  /** Price 24 hours ago, from the same market. */
  prev: number | null
  /** 24-hour volume in US dollars. */
  volume: number | null
  /** The futures-tracking reference price the market settles towards. */
  oracle: number | null
  at: number
}
export type Connection = 'connecting' | 'stream' | 'polling' | 'offline'
export interface Book { coin: string; at: number; bids: [number, number][]; asks: [number, number][] }

const byCoin = new Map(MARKETS.map((m) => [m.coin, m]))
const pos = (v: unknown) => {
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

function loadCache(): Partial<Record<MarketId, Quote>> {
  const raw = readJson(CACHE_KEY) as Record<string, Quote> | null
  const out: Partial<Record<MarketId, Quote>> = {}
  if (raw && typeof raw === 'object') {
    for (const m of MARKETS) {
      const q = raw[m.id]
      if (q && pos(q.price) && pos(q.at) && q.at <= Date.now() + 60_000) out[m.id] = { price: q.price, prev: pos(q.prev), volume: pos(q.volume), oracle: pos(q.oracle), at: q.at }
    }
  }
  return out
}

export const quotes = createStore<Partial<Record<MarketId, Quote>>>(loadCache())
export const connection = createStore<Connection>('connecting')
export const book = createStore<Book | null>(null)
export const isLive = (q: Quote | undefined, now = Date.now()) => !!q && now - q.at < LIVE_MS

type Tick = (ids: MarketId[], now: number) => void
const tickers = new Set<Tick>()
export const onTick = (fn: Tick) => {
  tickers.add(fn)
  return () => void tickers.delete(fn)
}

type Ctx = Record<string, unknown>
function accept(rows: [Market, Ctx][]) {
  const now = Date.now()
  const next = { ...quotes.get() }
  const ids: MarketId[] = []
  for (const [m, c] of rows) {
    const price = pos(c.midPx) ?? pos(c.markPx)
    if (!price) continue
    next[m.id] = { price, prev: pos(c.prevDayPx), volume: pos(c.dayNtlVlm), oracle: pos(c.oraclePx), at: now }
    ids.push(m.id)
  }
  if (!ids.length) return
  quotes.set(next)
  tickers.forEach((fn) => fn(ids, now))
}

async function info<T>(body: unknown, signal?: AbortSignal): Promise<T> {
  // AbortSignal.any is missing in Safari before 17.4, so the two signals are joined by hand.
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 12_000)
  const cancel = () => stop.abort()
  signal?.addEventListener('abort', cancel)
  try {
    const r = await fetch(REST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: stop.signal,
    })
    if (!r.ok) throw new Error(`Hyperliquid answered ${r.status}`)
    return (await r.json()) as T
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

async function poll() {
  const [meta, ctxs] = await info<[{ universe: { name: string }[] }, Ctx[]]>({ type: 'metaAndAssetCtxs', dex: 'xyz' })
  accept(meta.universe.flatMap((u, i) => {
    const m = byCoin.get(u.name)
    return m && ctxs[i] ? [[m, ctxs[i]] as [Market, Ctx]] : []
  }))
}

export type Interval = '1m' | '15m' | '1h' | '4h' | '1d' | '5m'
export const INTERVAL_MS: Record<Interval, number> = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 }

interface RawCandle { t: number; s: string; i: string; o: string; h: string; l: string; c: string; v: string }
const toCandle = (k: RawCandle): Candle => ({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v })

export async function fetchCandles(coin: string, interval: Interval, startTime: number, signal?: AbortSignal): Promise<Candle[]> {
  const rows = await info<RawCandle[]>({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime: Date.now() } }, signal)
  return rows.map(toCandle).filter((c) => c.o > 0 && c.h > 0 && c.l > 0 && c.c > 0)
}

// WebSocket

let ws: WebSocket | null = null
let retry = 0
let lastMessage = 0
let started = false
type Sub = Record<string, string>
const wanted = new Map<string, Sub>()
const candleListeners = new Map<string, Set<(c: Candle) => void>>()
const key = (s: Sub) => JSON.stringify(s)
const send = (method: string, subscription: Sub) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ method, subscription }))

function want(s: Sub) {
  if (wanted.has(key(s))) return
  wanted.set(key(s), s)
  send('subscribe', s)
}
function drop(s: Sub) {
  if (wanted.delete(key(s))) send('unsubscribe', s)
}

function onMessage(raw: string) {
  lastMessage = Date.now()
  let m: { channel?: string; data?: any }
  try {
    m = JSON.parse(raw)
  } catch {
    return
  }
  if (m.channel === 'activeAssetCtx') {
    const market = byCoin.get(m.data?.coin)
    if (market && m.data.ctx) accept([[market, m.data.ctx]])
    if (connection.get() !== 'stream') connection.set('stream')
  } else if (m.channel === 'l2Book' && Array.isArray(m.data?.levels)) {
    const side = (i: number) => (m.data.levels[i] as { px: string; sz: string }[]).slice(0, 8).map((l) => [+l.px, +l.sz] as [number, number])
    if (wanted.has(key({ type: 'l2Book', coin: m.data.coin }))) book.set({ coin: m.data.coin, at: Date.now(), bids: side(0), asks: side(1) })
  } else if (m.channel === 'candle' && m.data?.s) {
    candleListeners.get(`${m.data.s}|${m.data.i}`)?.forEach((fn) => fn(toCandle(m.data)))
  }
}

function connect() {
  if (ws && ws.readyState <= WebSocket.OPEN) return
  let socket: WebSocket
  try {
    socket = new WebSocket(SOCKET)
  } catch {
    return
  }
  ws = socket
  socket.onopen = () => {
    retry = 0
    lastMessage = Date.now()
    wanted.forEach((s) => send('subscribe', s))
  }
  socket.onmessage = (e) => onMessage(String(e.data))
  socket.onclose = () => {
    if (ws !== socket) return
    ws = null
    setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry++) + Math.random() * 500)
  }
  socket.onerror = () => socket.close()
}

export function watchBook(coin: string) {
  const s = { type: 'l2Book', coin }
  if (book.get()?.coin !== coin) book.set(null)
  want(s)
  return () => drop(s)
}

export function watchCandles(coin: string, interval: Interval, fn: (c: Candle) => void) {
  const id = `${coin}|${interval}`
  const s = { type: 'candle', coin, interval }
  const set = candleListeners.get(id) ?? new Set()
  candleListeners.set(id, set)
  set.add(fn)
  want(s)
  return () => {
    set.delete(fn)
    if (!set.size) drop(s)
  }
}

const saveCache = () => writeJson(CACHE_KEY, quotes.get())

export function startFeed() {
  if (started) return
  started = true
  for (const m of MARKETS) want({ type: 'activeAssetCtx', coin: m.coin })
  connect()
  // The first REST answer usually beats the socket handshake, so ask for both.
  poll().catch(() => {})
  let busy = false
  setInterval(() => {
    const quiet = Date.now() - lastMessage
    if (ws?.readyState === WebSocket.OPEN && quiet > 20_000) ws.close()
    if (quiet < 8_000 || busy) return
    busy = true
    poll()
      .then(() => connection.get() !== 'stream' || Date.now() - lastMessage > 8_000 ? connection.set('polling') : undefined)
      .catch(() => connection.set('offline'))
      .finally(() => (busy = false))
  }, 5_000)
  setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"method":"ping"}'), 30_000)
  setInterval(saveCache, 5_000)
  addEventListener('pagehide', saveCache)
  addEventListener('online', connect)
}

// Second opinion on metals: spot prices from gold-api.com. Shown for comparison, never used for fills.
export const spot = createStore<Partial<Record<MarketId, { price: number; at: number }>>>({})
export async function fetchSpot(m: Market) {
  if (!m.spot) return
  const have = spot.get()[m.id]
  if (have && Date.now() - have.at < 60_000) return
  try {
    const j = await (await fetch(`https://api.gold-api.com/price/${m.spot}`, { signal: AbortSignal.timeout(10_000) })).json()
    const price = pos(j.price)
    const at = Date.parse(j.updatedAt)
    if (price && Number.isFinite(at)) spot.set((s) => ({ ...s, [m.id]: { price, at } }))
  } catch {
    // Left as it was: the panel says "Unavailable" or shows the older time.
  }
}
