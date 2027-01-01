/**
 * Market data. Built-in markets use one public source, no key: Hyperliquid's XYZ perpetual markets, which
 * track the front-month futures and trade around the clock. WebSocket first, REST polling when it drops,
 * then gold-api.com spot prices for the four precious metals, and the last price saved in this browser
 * (shown with its time) when all of them fail. Every quote carries its source.
 *
 * Custom markets never touch the network: their prices are simulated here, and so are their candles.
 */
import { LISTINGS_KEY, MARKET, MARKETS, allMarkets, isLocal, onDelist, syncListings, type Market, type MarketId } from '../config/markets'
import type { Candle } from './engine'
import { createStore, readJson, writeJson } from './store'

const REST = 'https://api.hyperliquid.xyz/info'
const SOCKET = 'wss://api.hyperliquid.xyz/ws'
const SPOT = 'https://api.gold-api.com/price/'
const CACHE_KEY = 'inkmex.prices.v1'
const CANDLES_KEY = 'inkmex.custom-candles.v1'
/** A price counts as live only if the feed confirmed it within this window. */
export const LIVE_MS = 30_000

/** Where a price came from. It is saved with the price and never changes for that price. */
export type Source = 'hyperliquid' | 'spot' | 'local'
export interface Quote {
  price: number
  source: Source
  /** Price 24 hours ago, from the same market. */
  prev: number | null
  /** 24-hour volume in US dollars. */
  volume: number | null
  /** The futures-tracking reference price the market settles towards. */
  oracle: number | null
  at: number
}
export type Connection = 'connecting' | 'stream' | 'polling' | 'fallback' | 'offline'
export interface Book { coin: string; at: number; bids: [number, number][]; asks: [number, number][] }

const byCoin = new Map(MARKETS.map((m) => [m.coin, m]))
const pos = (v: unknown) => {
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

const sourceOf = (m: Market, v: unknown): Source => (m.listing ? 'local' : v === 'spot' ? 'spot' : 'hyperliquid')
type Quotes = Partial<Record<MarketId, Quote>>
function loadCache(): Quotes {
  const raw = readJson(CACHE_KEY) as Record<string, Quote> | null
  const out: Quotes = {}
  if (raw && typeof raw === 'object') {
    for (const m of allMarkets.get()) {
      const q = raw[m.id]
      if (!q || !pos(q.price) || !pos(q.at) || q.at > Date.now() + 60_000) continue
      // A price left by an earlier listing with the same ticker is not this market's price.
      if (m.listing && q.at < m.listing.listedAt) continue
      out[m.id] = { price: q.price, source: sourceOf(m, q.source), prev: pos(q.prev), volume: pos(q.volume), oracle: pos(q.oracle), at: q.at }
    }
  }
  return out
}

export const quotes = createStore<Quotes>(loadCache())
export const connection = createStore<Connection>('connecting')
export const book = createStore<Book | null>(null)
export const isLive = (q: Quote | undefined, now = Date.now()) => !!q && now - q.at < LIVE_MS

type Tick = (ids: MarketId[], now: number) => void
const tickers = new Set<Tick>()
export const onTick = (fn: Tick) => {
  tickers.add(fn)
  return () => void tickers.delete(fn)
}

/** Publishes new quotes and hands them to the account, whatever their source. */
function publish(rows: [MarketId, Quote][], now: number) {
  if (!rows.length) return
  quotes.set({ ...quotes.get(), ...Object.fromEntries(rows) })
  tickers.forEach((fn) => fn(rows.map((r) => r[0]), now))
}

type Ctx = Record<string, unknown>
function accept(rows: [Market, Ctx][]) {
  const now = Date.now()
  publish(rows.flatMap(([m, c]): [MarketId, Quote][] => {
    const price = pos(c.midPx) ?? pos(c.markPx)
    return price ? [[m.id, { price, source: 'hyperliquid', prev: pos(c.prevDayPx), volume: pos(c.dayNtlVlm), oracle: pos(c.oraclePx), at: now }]] : []
  }), now)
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
  if (isLocal(coin)) return localCandles(coin, interval, startTime)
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
  if (isLocal(coin)) {
    book.set(null)
    return () => {}
  }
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
  // A local market has no remote candles: `stepLocal` calls these listeners itself.
  if (!isLocal(coin)) want(s)
  return () => {
    set.delete(fn)
    if (!set.size) drop(s)
  }
}

// Custom markets: a random walk in this browser, recorded as one-minute candles.

const LOCAL_MS = 3_000
const LOCAL_SWING = 0.0015
const MINUTE = 60_000
export const KEEP_CANDLES = 1440
type Saved = Record<string, [t: number, o: number, h: number, l: number, c: number][]>
const local = new Map<MarketId, Candle[]>()
const minute = (ms: number) => Math.floor(ms / MINUTE) * MINUTE
const short = (v: number) => Number(v.toPrecision(10))

const readRaw = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
let lastCandles: string | null = null
/** Joins the candles on disk with the ones in memory. Another tab may have recorded minutes this one missed. */
function loadCandles() {
  const raw = readRaw(CANDLES_KEY)
  if (raw === null || raw === lastCandles) return
  lastCandles = raw
  const all = readJson(CANDLES_KEY) as Saved | null
  if (!all || typeof all !== 'object') return
  for (const m of allMarkets.get()) {
    const rows = m.listing && Object.hasOwn(all, m.id) ? all[m.id] : null
    if (!Array.isArray(rows)) continue
    const byTime = new Map<number, Candle>()
    const from = minute(m.listing!.listedAt) - MINUTE
    for (const r of rows) {
      if (!Array.isArray(r) || r.length < 5 || !r.slice(0, 5).every(pos) || r[0] < from || r[0] > Date.now() + MINUTE) continue
      const [t, o, h, l, c] = r
      byTime.set(t, { t, o, h: Math.max(o, h, c), l: Math.min(o, l, c), c, v: 0 })
    }
    for (const k of local.get(m.id) ?? []) {
      const d = byTime.get(k.t)
      byTime.set(k.t, d ? { ...k, o: d.o, h: Math.max(k.h, d.h), l: Math.min(k.l, d.l) } : k)
    }
    local.set(m.id, [...byTime.values()].sort((a, b) => a.t - b.t).slice(-KEEP_CANDLES))
  }
}

function aggregate(rows: Candle[], ms: number): Candle[] {
  const out: Candle[] = []
  for (const k of rows) {
    const t = Math.floor(k.t / ms) * ms
    const last = out.at(-1)
    if (last?.t === t) Object.assign(last, { h: Math.max(last.h, k.h), l: Math.min(last.l, k.l), c: k.c })
    else out.push({ ...k, t })
  }
  return out
}
function localCandles(coin: string, interval: Interval, startTime: number): Candle[] {
  const rows = local.get(coin.slice(coin.indexOf(':') + 1)) ?? []
  const ms = INTERVAL_MS[interval]
  const first = Math.floor(startTime / ms) * ms
  const recent = rows.filter((k) => k.t >= first)
  return aggregate(recent.length ? recent : rows.slice(-1), ms)
}

/** Adds a price to the current minute. A new market starts with two flat candles at its starting price. */
function record(m: Market, price: number, at: number) {
  const t = minute(at)
  let rows = local.get(m.id)
  if (!rows?.length) {
    const p = m.listing!.price
    const flat = (time: number): Candle => ({ t: time, o: p, h: p, l: p, c: p, v: 0 })
    rows = [flat(t - MINUTE), flat(t)]
  }
  const last = rows.at(-1)!
  if (t <= last.t) rows = [...rows.slice(0, -1), { ...last, h: Math.max(last.h, price), l: Math.min(last.l, price), c: price }]
  else rows = [...rows, { t, o: last.c, h: Math.max(last.c, price), l: Math.min(last.c, price), c: price, v: 0 }]
  local.set(m.id, rows.slice(-KEEP_CANDLES))
  for (const [id, fns] of candleListeners) {
    const cut = id.lastIndexOf('|')
    if (id.slice(0, cut) !== m.coin || !fns.size) continue
    const ms = INTERVAL_MS[id.slice(cut + 1) as Interval]
    const bar = aggregate(local.get(m.id)!.filter((k) => k.t >= Math.floor(t / ms) * ms), ms).at(-1)
    if (bar) fns.forEach((fn) => fn(bar))
  }
}

/** The price a day ago, or the starting price of a market younger than that. */
const dayAgo = (m: Market, now: number) => local.get(m.id)?.find((k) => k.t >= now - 86_400_000)?.o ?? m.listing!.price

/** One step of the walk: up to 0.15% either way, and never to zero. */
export function nextPrice(price: number, random = Math.random()): number {
  const next = short(price * (1 + (random * 2 - 1) * LOCAL_SWING))
  return next > 0 && Number.isFinite(next) ? next : price
}

/**
 * Moves every custom market. Several open tabs share one walk: the newest price on disk wins, and a tab only
 * takes a step when nobody else has in this interval. A market without a price yet gets its starting price.
 * With `follow`, this tab takes over newer prices but no step of its own.
 */
function stepLocal(follow = false) {
  syncListings()
  const markets = allMarkets.get().filter((m) => m.listing)
  if (!markets.length) return
  const now = Date.now()
  const disk = loadCache()
  const rows: [MarketId, Quote][] = []
  let moved = false
  for (const m of markets) {
    const mine = quotes.get()[m.id]
    const theirs = disk[m.id]
    const last = theirs && (!mine || theirs.at > mine.at) ? theirs : mine
    if (last && now - last.at < LOCAL_MS - 500) {
      if (last === mine) continue
      record(m, last.price, last.at)
      rows.push([m.id, last])
      continue
    }
    if (follow) continue
    const price = last ? nextPrice(last.price) : m.listing!.price
    record(m, price, now)
    rows.push([m.id, { price, source: 'local', prev: dayAgo(m, now), volume: null, oracle: null, at: now }])
    moved = true
  }
  // Quotes go to disk at once, so other tabs follow this step instead of taking their own.
  if (moved) saveQuotes({ ...quotes.get(), ...Object.fromEntries(rows) })
  publish(rows, now)
}
/** Prices a market the moment it is listed, so it can be traded straight away. */
export function startLocal() {
  stepLocal()
  saveCache()
}

onDelist((ids) => {
  const next = { ...quotes.get() }
  for (const id of ids) {
    local.delete(id)
    delete next[id]
  }
  quotes.set(next)
})
/** Deletes what was saved for a removed market. The listing must already be gone from disk. */
export function forgetLocal(ids: MarketId[]) {
  for (const key of [CACHE_KEY, CANDLES_KEY]) {
    const all = readJson(key) as Record<string, unknown> | null
    if (!all || typeof all !== 'object') continue
    for (const id of ids) delete all[id]
    writeJson(key, all)
  }
}

// Saving. Each tab writes the newest price it knows of for each market, so an idle tab cannot put an old one back.

function saveQuotes(mine: Quotes) {
  const all = loadCache()
  for (const [id, q] of Object.entries(mine)) if (q && MARKET[id] && !(all[id] && all[id].at > q.at)) all[id] = q
  writeJson(CACHE_KEY, all)
}
function saveCache() {
  syncListings()
  saveQuotes(quotes.get())
  loadCandles()
  const ids = [...local.keys()].filter((id) => MARKET[id]?.listing)
  if (!ids.length) return
  const pack = (keep: number): Saved => Object.fromEntries(ids.map((id) => [id, local.get(id)!.slice(-keep).map((k) => [k.t, k.o, k.h, k.l, k.c] as Saved[string][number])]))
  // When storage is full the candles give way: the account needs the room more.
  if (!writeJson(CANDLES_KEY, pack(KEEP_CANDLES)) && !writeJson(CANDLES_KEY, pack(240))) {
    try {
      localStorage.removeItem(CANDLES_KEY)
    } catch {
      // Storage is blocked altogether. The account already says so.
    }
  }
  lastCandles = readRaw(CANDLES_KEY)
}

// Fallback: spot prices for the precious metals while Hyperliquid cannot be reached.

const spotPrice = async (m: Market, ms: number) => {
  const r = await fetch(SPOT + m.spot, { signal: AbortSignal.timeout(ms) })
  if (!r.ok) throw new Error(`gold-api.com answered ${r.status}`)
  const j = await r.json()
  return { price: pos(j?.price), at: Date.parse(j?.updatedAt) }
}
const streaming = () => connection.get() === 'stream' && Date.now() - lastMessage < 8_000
let lastFallback = 0
async function fallback() {
  // The last answer still counts as live. Asking every 10 seconds is enough and easier on a free service.
  if (connection.get() === 'fallback' && Date.now() - lastFallback < 9_000) return
  const metals = MARKETS.filter((m) => m.spot)
  const got = await Promise.allSettled(metals.map((m) => spotPrice(m, 8_000)))
  // Hyperliquid came back while these were on their way.
  if (streaming()) return
  const now = Date.now()
  const rows = metals.flatMap((m, i): [MarketId, Quote][] => {
    const g = got[i]
    const price = g.status === 'fulfilled' ? g.value.price : null
    // No 24h change, volume or index: those belong to Hyperliquid's price, not to this one.
    return price ? [[m.id, { price, source: 'spot', prev: null, volume: null, oracle: null, at: now }]] : []
  })
  if (!rows.length) return connection.set('offline')
  lastFallback = now
  connection.set('fallback')
  publish(rows, now)
}

let busy = false
async function refresh(first = false) {
  if (busy) return
  busy = true
  try {
    await poll()
    // On load the socket is still shaking hands, which is not the same as having lost it.
    if (!streaming() && !(first && connection.get() === 'connecting')) connection.set('polling')
  } catch {
    if (!streaming()) await fallback()
  } finally {
    busy = false
  }
}

export function startFeed() {
  if (started) return
  started = true
  for (const m of MARKETS) want({ type: 'activeAssetCtx', coin: m.coin })
  loadCandles()
  stepLocal()
  connect()
  // The first REST answer usually beats the socket handshake, so ask for both.
  refresh(true)
  setInterval(() => {
    const quiet = Date.now() - lastMessage
    if (ws?.readyState === WebSocket.OPEN && quiet > 20_000) ws.close()
    if (quiet >= 8_000) refresh()
  }, 5_000)
  setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"method":"ping"}'), 30_000)
  setInterval(() => stepLocal(), LOCAL_MS)
  setInterval(saveCache, 5_000)
  addEventListener('pagehide', saveCache)
  addEventListener('online', connect)
  // Hidden tabs run their timers rarely, so catch up the moment this one is seen again.
  document.addEventListener('visibilitychange', () => document.hidden || stepLocal())
  addEventListener('storage', (e) => {
    if (e.key === LISTINGS_KEY || e.key === null) {
      syncListings()
      stepLocal()
    } else if (e.key === CACHE_KEY) stepLocal(true)
  })
}

// Second opinion on metals: the same spot prices, shown beside Hyperliquid's for comparison.
export const spot = createStore<Partial<Record<MarketId, { price: number; at: number }>>>({})
export async function fetchSpot(m: Market) {
  if (!m.spot) return
  const have = spot.get()[m.id]
  if (have && Date.now() - have.at < 60_000) return
  try {
    const { price, at } = await spotPrice(m, 10_000)
    if (price && Number.isFinite(at)) spot.set((s) => ({ ...s, [m.id]: { price, at } }))
  } catch {
    // Left as it was: the panel says "Unavailable" or shows the older time.
  }
}
