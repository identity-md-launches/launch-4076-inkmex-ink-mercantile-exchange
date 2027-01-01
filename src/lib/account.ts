/** The paper account: saved in this browser, marked against live prices, shared between open tabs. */
import { MARKET, isMarketId, type MarketId } from '../config/markets'
import { weekOf } from './competition'
import * as engine from './engine'
import type { Account, OrderInput, Trade } from './engine'
import { fetchCandles, isLive, onTick, quotes, type Interval } from './feed'
import { num, signedUsd } from './format'
import { decodeResult, type Result } from './share'
import { createStore, readJson, writeJson } from './store'
import { toast } from './ui'

const KEY = 'inkmex.account.v1'
const SEEN_KEY = 'inkmex.seen.v1'
const BOARD_KEY = 'inkmex.board.v1'

export const account = createStore<Account>(engine.parseAccount(readJson(KEY)) ?? engine.newAccount(Date.now()))
/** False when the browser refuses to save (private mode, storage full or blocked). */
export const saved = createStore(writeJson(KEY, account.get()))

function commit(next: Account) {
  if (next === account.get()) return
  account.set(next)
  saved.set(writeJson(KEY, next))
}
/** Another tab may have traded since this one last looked, so start from what is on disk. */
function latest(): Account {
  const disk = saved.get() ? engine.parseAccount(readJson(KEY)) : null
  return disk ?? account.get()
}

export const livePrice = (id: MarketId) => {
  const q = quotes.get()[id]
  return q && isLive(q) ? q.price : null
}
const NO_PRICE = 'Prices are not live right now. Try again when the feed reconnects.'

export function placeOrder(o: OrderInput): { error: string } | { position: engine.Position } {
  const price = livePrice(o.market)
  if (price === null) return { error: NO_PRICE }
  try {
    const r = engine.openPosition(latest(), o, price, Date.now())
    seen[o.market] = Date.now()
    commit(r.account)
    return { position: r.position }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export function closeAtMarket(id: string, contracts?: number): { error: string } | { trade: Trade } {
  const a = latest()
  const p = a.positions.find((x) => x.id === id)
  if (!p) return { error: 'This position is already closed.' }
  const price = livePrice(p.market)
  if (price === null) return { error: NO_PRICE }
  const r = engine.closePosition(a, id, price, Date.now(), 'manual', contracts)!
  commit(r.account)
  return { trade: r.trade }
}

export const updateLevels = (id: string, stop: number | null, take: number | null) => commit(engine.setLevels(latest(), id, stop, take))
export const setName = (name: string) => commit({ ...latest(), name: engine.cleanName(name) })

export const priceMap = (): engine.PriceMap => Object.fromEntries(Object.entries(quotes.get()).map(([id, q]) => [id, q!.price]))

export function joinCompetition() {
  const now = Date.now()
  const a = latest()
  commit({ ...a, competition: { week: weekOf(now), joinedAt: now, startEquity: engine.summarize(a, priceMap()).equity } })
}

// Leaderboard rows kept in this browser: earlier runs of this account, and results other people shared.

export interface BoardRow extends Result { id: string; from: 'run' | 'shared' }
function loadBoard(): BoardRow[] {
  const raw = readJson(BOARD_KEY)
  if (!Array.isArray(raw)) return []
  return raw.filter((r) => r && typeof r.id === 'string' && (r.from === 'run' || r.from === 'shared') && typeof r.name === 'string' && Number.isFinite(r.ret) && Number.isFinite(r.trades) && Number.isFinite(r.startedAt) && Number.isFinite(r.at))
}
export const board = createStore<BoardRow[]>(loadBoard())
const saveBoard = (rows: BoardRow[]) => {
  board.set(rows)
  writeJson(BOARD_KEY, rows)
}
export const removeRow = (id: string) => saveBoard(board.get().filter((r) => r.id !== id))

export function currentResult(a: Account, prices: engine.PriceMap, now: number): Result {
  const s = engine.stats(a.trades)
  return { name: a.name || 'You', ret: engine.summarize(a, prices).ret, trades: s.count, winRate: s.winRate, startedAt: a.startedAt, at: now }
}

export function addShared(code: string): { error: string } | { row: BoardRow; known: boolean } {
  const r = decodeResult(code, Date.now())
  if (!r) return { error: 'That is not an INKMEX result link. Copy the whole link and paste it again.' }
  const rows = loadBoard()
  const known = rows.find((x) => x.from === 'shared' && x.name === r.name && x.startedAt === r.startedAt && x.at === r.at)
  if (known) return { row: known, known: true }
  const row: BoardRow = { ...r, id: `s-${r.at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, from: 'shared' }
  saveBoard([...rows.filter((x) => !(x.from === 'shared' && x.name === r.name && x.startedAt === r.startedAt)), row].slice(-200))
  return { row, known: false }
}

/** Starts again from $100,000. A run with trades is kept on the leaderboard. */
export function resetAccount() {
  const a = latest()
  const now = Date.now()
  if (a.trades.length || a.positions.length) saveBoard([...loadBoard(), { ...currentResult(a, priceMap(), now), id: `r-${now.toString(36)}`, from: 'run' as const }].slice(-200))
  commit(engine.newAccount(now, a.name))
}

// Marking: liquidation, stop-loss and take-profit.

const seen: Partial<Record<MarketId, number>> = {}
const rawSeen = readJson(SEEN_KEY) as Record<string, unknown> | null
if (rawSeen && typeof rawSeen === 'object') for (const [k, v] of Object.entries(rawSeen)) if (isMarketId(k) && typeof v === 'number') seen[k] = v
const replaying = new Map<MarketId, number>()
const GAP_MS = 90_000

function announce(t: Trade) {
  const m = MARKET[t.market]
  const what = { liquidation: 'Liquidated', 'stop-loss': 'Stop-loss hit', 'take-profit': 'Take-profit hit', manual: 'Closed' }[t.reason]
  toast({
    title: `${what}: ${m.name} ${t.side}`,
    body: `Closed at ${num(t.exit, m.decimals)} for ${signedUsd(t.pnl)}.${t.replayed ? ' This happened while the site was closed.' : ''}`,
    sticky: true,
  })
}

async function catchUp(id: MarketId, from: number) {
  const gap = Date.now() - from
  const interval: Interval = gap < 3 * 86_400_000 ? '1m' : gap < 16 * 86_400_000 ? '5m' : '1h'
  try {
    const candles = await fetchCandles(MARKET[id].coin, interval, from)
    let a = latest()
    for (const p of a.positions.filter((x) => x.market === id)) {
      const hit = engine.replay(p, candles, from)
      const r = hit && engine.closePosition(a, p.id, hit.exit, hit.at, hit.reason, undefined, true)
      if (r) {
        a = r.account
        announce(r.trade)
      }
    }
    commit(a)
    seen[id] = Date.now()
    replaying.delete(id)
  } catch {
    const tries = (replaying.get(id) ?? 0) + 1
    if (tries < 4) {
      replaying.set(id, tries)
      setTimeout(() => catchUp(id, from), 4000 * tries)
      return
    }
    toast({ title: `Could not check ${MARKET[id].name} history`, body: 'Prices while the site was closed could not be loaded, so stops and liquidations from that time were not applied.', sticky: true })
    seen[id] = Date.now()
    replaying.delete(id)
  }
}

let started = false
export function startAccount() {
  if (started) return
  started = true
  onTick((ids, now) => {
    const held = new Set(account.get().positions.map((p) => p.market))
    const ready: engine.PriceMap = {}
    for (const id of ids) {
      if (!held.has(id)) {
        seen[id] = now
        continue
      }
      if (replaying.has(id)) continue
      const last = seen[id] ?? Math.min(...account.get().positions.filter((p) => p.market === id).map((p) => p.openedAt))
      if (now - last > GAP_MS) {
        replaying.set(id, 0)
        catchUp(id, last)
        continue
      }
      seen[id] = now
      ready[id] = quotes.get()[id]!.price
    }
    if (!Object.keys(ready).length) return
    if (!engine.applyPrices(account.get(), ready, now).closed.length) return
    const r = engine.applyPrices(latest(), ready, now)
    commit(r.account)
    r.closed.forEach(announce)
  })
  const saveSeen = () => account.get().positions.length && writeJson(SEEN_KEY, seen)
  setInterval(saveSeen, 5_000)
  addEventListener('pagehide', saveSeen)
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) account.set(engine.parseAccount(readJson(KEY)) ?? engine.newAccount(Date.now(), account.get().name))
    if (e.key === BOARD_KEY || e.key === null) board.set(loadBoard())
  })
}
