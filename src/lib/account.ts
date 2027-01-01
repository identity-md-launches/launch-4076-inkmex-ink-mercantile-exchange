/** The paper account: saved in this browser, marked against live prices, shared between open tabs. */
import { LISTINGS_KEY, MARKET, addListing, dropListing, getMarket, isLocal, isMarketId, marketOf, syncListings, type ListingDraft, type MarketId } from '../config/markets'
import { weekOf } from './competition'
import * as engine from './engine'
import type { Account, OrderInput, Trade } from './engine'
import { INTERVAL_MS, fetchCandles, forgetLocal, isLive, onTick, quotes, startLocal, type Interval } from './feed'
import { num, signedUsd } from './format'
import { decodeResult, type Result } from './share'
import { createStore, readJson, writeJson } from './store'
import { toast } from './ui'

const KEY = 'inkmex.account.v1'
const SEEN_KEY = 'inkmex.seen.v1'
const BOARD_KEY = 'inkmex.board.v1'
const PENDING_KEY = 'inkmex.catchup.v1'

export const account = createStore<Account>(engine.parseAccount(readJson(KEY)) ?? engine.newAccount(Date.now()))
/** False when the browser refuses to save (private mode, storage full or blocked). */
export const saved = createStore(writeJson(KEY, account.get()))

/** Saves, and says whether the account is now on disk. */
function commit(next: Account): boolean {
  if (next === account.get() && saved.get()) return true
  account.set(next)
  saved.set(writeJson(KEY, next))
  return saved.get()
}
/** Another tab may have traded since this one last looked, so start from what is on disk. */
function latest(): Account {
  // Listings first: a position in a market this tab has not heard of yet would read as damaged.
  syncListings()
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
    const a = latest()
    if (!isMarketId(o.market)) return { error: 'This market was removed in another tab.' }
    const r = engine.openPosition(a, o, price, Date.now())
    commit(r.account)
    if (!checking.has(o.market)) {
      seen[o.market] = Date.now()
      saveSeen()
    }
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
  // The hit may have been received by another tab, or by this one before a reload.
  const due = checking.get(p.market)?.hits.get(id) ?? readPending(a)[p.market]?.hits.get(id)
  if (due) return { error: `The price already reached this position’s ${{ liquidation: 'liquidation price', 'stop-loss': 'stop-loss', 'take-profit': 'take-profit', manual: '' }[due.reason]}. It closes as soon as the price history is checked.` }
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
  const done = commit(engine.newAccount(now, a.name))
  // Checks belong to the account that was just dropped. Any still waiting for history finds itself replaced.
  checking.clear()
  if (done) clearPending()
}

// Custom markets, where they meet the account.

export function launchListing(d: ListingDraft) {
  const r = addListing(d)
  if ('market' in r) {
    delete seen[r.market.id]
    startLocal()
  }
  return r
}

export function removeListing(id: MarketId): { error: string } | { name: string } {
  const a = latest()
  const m = getMarket(id)
  if (!m?.listing) return { error: 'This market is already removed.' }
  const open = a.positions.filter((p) => p.market === id).length
  if (open) return { error: `${m.name} has ${open === 1 ? 'an open position' : `${open} open positions`}. Close ${open === 1 ? 'it' : 'them'} first, then remove the market.` }
  if (!dropListing(id)) return { error: 'This browser did not save the change. Free up storage, then remove it again.' }
  forgetLocal([id])
  delete seen[id]
  checking.delete(id)
  clearPending([id])
  saveSeen([id])
  return { name: m.name }
}

// Marking: liquidation, stop-loss and take-profit.

const seen: Partial<Record<MarketId, number>> = {}
const rawSeen = readJson(SEEN_KEY) as Record<string, unknown> | null
if (rawSeen && typeof rawSeen === 'object') for (const [k, v] of Object.entries(rawSeen)) if (isMarketId(k) && typeof v === 'number' && v <= Date.now() + 60_000) seen[k] = v
/**
 * Markets whose history is being read after a gap. Live quotes keep arriving meanwhile, so each one is tested
 * as it comes and the first level it hits is kept until the history is in, since that may hold an earlier hit.
 */
interface Check { from: number; tries: number; held: engine.Position[]; hits: Map<string, engine.Hit> }
const checking = new Map<MarketId, Check>()
const GAP_MS = 90_000

/** Keeps the newest time of any tab. `drop` forgets markets that were removed. */
function saveSeen(drop: MarketId[] = []) {
  const disk = readJson(SEEN_KEY) as Record<string, unknown> | null
  const all: Record<string, number> = {}
  for (const from of [disk && typeof disk === 'object' ? disk : {}, seen]) for (const [k, v] of Object.entries(from)) if (isMarketId(k) && !drop.includes(k) && time(v)) all[k] = Math.max(all[k] ?? 0, v)
  writeJson(SEEN_KEY, all)
}

// Unfinished checks are also kept on disk, hit by hit, because a reload would otherwise forget what was received.
// A record leaves the disk only after the account it settled into has been saved.

type Pending = Record<MarketId, { from: number; held: engine.Position[]; hits: Map<string, engine.Hit> }>
const time = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= Date.now() + 60_000
const REACHED: unknown[] = ['liquidation', 'stop-loss', 'take-profit']

/** Reads the records that belong to this account. Hits on positions that are gone have nothing left to close. */
function readPending(a: Account): Pending {
  const raw = readJson(PENDING_KEY) as { account?: unknown; checks?: Record<string, any> } | null
  const out: Pending = {}
  if (!raw || typeof raw !== 'object' || raw.account !== a.startedAt || !raw.checks || typeof raw.checks !== 'object') return out
  for (const [id, c] of Object.entries(raw.checks)) {
    const open = new Set(a.positions.filter((p) => p.market === id).map((p) => p.id))
    if (!open.size || !c || !time(c.from)) continue
    const held = engine.parseAccount({ v: 1, balance: 0, startedAt: 0, positions: Array.isArray(c.held) ? c.held : [], trades: [] })!.positions.filter((p) => open.has(p.id))
    const hits = new Map<string, engine.Hit>()
    for (const [pid, h] of Object.entries<any>(c.hits && typeof c.hits === 'object' ? c.hits : {})) {
      if (open.has(pid) && h && REACHED.includes(h.reason) && typeof h.exit === 'number' && h.exit > 0 && Number.isFinite(h.exit) && time(h.at)) hits.set(pid, { reason: h.reason, exit: h.exit, at: h.at })
    }
    out[id] = { from: c.from, held, hits }
  }
  return out
}
const writePending = (a: Account, all: Pending) => Object.keys(all).length
  ? writeJson(PENDING_KEY, { account: a.startedAt, checks: Object.fromEntries(Object.entries(all).map(([id, c]) => [id, { from: c.from, held: c.held, hits: Object.fromEntries(c.hits) }])) })
  : clearPending()
/** Forgets the given markets, or everything. */
function clearPending(ids?: MarketId[]): boolean {
  const all = ids ? readPending(account.get()) : {}
  for (const id of ids ?? []) delete all[id]
  if (Object.keys(all).length) return writePending(account.get(), all)
  try {
    localStorage.removeItem(PENDING_KEY)
    return true
  } catch {
    return false
  }
}
/** Takes in what is already on disk for a market: the earlier start, and the earlier hit on each position. */
function merge(check: Check, disk: Pending[string] | undefined) {
  if (!disk) return
  check.from = Math.min(check.from, disk.from)
  // The record written first holds the levels as they were when the check began.
  check.held = [...disk.held, ...check.held.filter((p) => !disk.held.some((d) => d.id === p.id))]
  for (const [pid, h] of disk.hits) {
    const mine = check.hits.get(pid)
    if (!mine || h.at < mine.at) check.hits.set(pid, h)
  }
}
/** Writes one check now, in the same turn that changed it. Another tab's checks and earlier hits are kept. */
function persist(id: MarketId, check: Check) {
  const a = account.get()
  const all = readPending(a)
  merge(check, all[id])
  all[id] = { from: check.from, held: check.held, hits: check.hits }
  writePending(a, all)
}

function announce(t: Trade) {
  const m = marketOf(t)
  const what = { liquidation: 'Liquidated', 'stop-loss': 'Stop-loss hit', 'take-profit': 'Take-profit hit', manual: 'Closed' }[t.reason]
  toast({
    title: `${what}: ${m.name} ${t.side}`,
    body: `Closed at ${num(t.exit, m.decimals)} for ${signedUsd(t.pnl)}.${t.replayed ? ' This happened while the site was closed.' : ''}`,
    sticky: true,
  })
}

function noteQuote(id: MarketId, check: Check, price: number, at: number) {
  let found = false
  for (const p of account.get().positions) {
    const hit = p.market === id && !check.hits.has(p.id) && engine.trigger(p, price)
    if (!hit) continue
    check.hits.set(p.id, { ...hit, at })
    found = true
  }
  if (found) persist(id, check)
}

/** Closes what the gap or the quotes since then reached. Without candles, only the quotes count. */
function settle(id: MarketId, check: Check, candles: engine.Candle[], candleMs: number) {
  // Replaced by a reset, or by a newer check.
  if (checking.get(id) !== check) return
  let a = latest()
  merge(check, readPending(a)[id])
  for (const p of a.positions.filter((x) => x.market === id)) {
    // Levels changed during the check do not apply to prices from before it.
    const past = engine.replay(check.held.find((x) => x.id === p.id) ?? p, candles, check.from)
    const hit = engine.firstHit(past, check.hits.get(p.id) ?? null, candleMs)
    const r = hit && engine.closePosition(a, p.id, hit.exit, hit.at, hit.reason, undefined, hit === past)
    if (r) {
      a = r.account
      announce(r.trade)
    }
  }
  const done = commit(a)
  seen[id] = Date.now()
  checking.delete(id)
  // Until the closed trade is on disk, the record of what closed it stays there.
  if (!done) return
  saveSeen()
  clearPending([id])
}

async function catchUp(id: MarketId, check: Check) {
  // A simulated price did not move while nobody was here to move it, so there is no history to ask for.
  if (isLocal(MARKET[id].coin)) return settle(id, check, [], 0)
  const gap = Date.now() - check.from
  const interval: Interval = gap < 3 * 86_400_000 ? '1m' : gap < 16 * 86_400_000 ? '5m' : '1h'
  try {
    const candles = await fetchCandles(MARKET[id].coin, interval, check.from)
    settle(id, check, candles, INTERVAL_MS[interval])
  } catch {
    if (checking.get(id) !== check) return
    if (++check.tries < 4) {
      setTimeout(() => checking.get(id) === check && catchUp(id, check), 4000 * check.tries)
      return
    }
    toast({ title: `Could not check ${MARKET[id].name} history`, body: 'Prices while the site was closed could not be loaded, so stops and liquidations from that time were not applied.', sticky: true })
    settle(id, check, [], 0)
  }
}

/** Starts a check, or takes over the one on disk. `first` is the quote that showed the gap. */
function begin(id: MarketId, from: number, first?: { price: number; at: number }) {
  const check: Check = { from, tries: 0, held: account.get().positions.filter((p) => p.market === id), hits: new Map() }
  checking.set(id, check)
  persist(id, check)
  if (first) noteQuote(id, check, first.price, first.at)
  catchUp(id, check)
}
/** Continues checks that a reload, or a tab that has since closed, left unfinished. */
function resume() {
  for (const [id, c] of Object.entries(readPending(account.get()))) if (!checking.has(id)) begin(id, c.from)
}

let started = false
export function startAccount() {
  if (started) return
  started = true
  // Before the feed starts, so no new price can be weighed against an unfinished check.
  resume()
  onTick((ids, now) => {
    const held = new Set(account.get().positions.map((p) => p.market))
    const ready: engine.PriceMap = {}
    for (const id of ids) {
      if (!held.has(id)) {
        seen[id] = now
        continue
      }
      const price = quotes.get()[id]!.price
      const busy = checking.get(id)
      if (busy) {
        noteQuote(id, busy, price, now)
        continue
      }
      const last = seen[id] ?? Math.min(...account.get().positions.filter((p) => p.market === id).map((p) => p.openedAt))
      if (now - last > GAP_MS) {
        begin(id, last, { price, at: now })
        continue
      }
      seen[id] = now
      ready[id] = price
    }
    if (!Object.keys(ready).length) return
    if (!engine.applyPrices(account.get(), ready, now).closed.length) return
    const r = engine.applyPrices(latest(), ready, now)
    commit(r.account)
    r.closed.forEach(announce)
  })
  const keepSeen = () => void (account.get().positions.length && saveSeen())
  setInterval(keepSeen, 5_000)
  addEventListener('pagehide', keepSeen)
  addEventListener('storage', (e) => {
    if (e.key === LISTINGS_KEY || e.key === null) syncListings()
    if (e.key === KEY || e.key === null) {
      syncListings()
      const before = account.get().startedAt
      account.set(engine.parseAccount(readJson(KEY)) ?? engine.newAccount(Date.now(), account.get().name))
      // Another tab reset the account: checks on the old one have nothing left to settle.
      if (account.get().startedAt !== before) checking.clear()
    }
    // Another tab left a check behind, or is running one. Settling is safe to do twice: a closed position is gone.
    if (e.key === PENDING_KEY && e.newValue) resume()
    if (e.key === BOARD_KEY || e.key === null) board.set(loadBoard())
  })
}
