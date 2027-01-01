import { LEVERAGES, MARKET, contractUnits, isMarketId, isTicker, type Leverage, type MarketId, type SizeId } from '../config/markets'

export const START_BALANCE = 100_000
export type Side = 'long' | 'short'
export type CloseReason = 'manual' | 'liquidation' | 'stop-loss' | 'take-profit'

export interface OrderInput {
  market: MarketId
  side: Side
  leverage: Leverage
  size: SizeId
  contracts: number
  stop: number | null
  take: number | null
}

export interface Position extends OrderInput {
  id: string
  /** Units of the commodity: contracts x units per contract. */
  units: number
  entry: number
  margin: number
  openedAt: number
  /** How a custom market was described when the position opened, so its history outlives the listing. */
  listed?: { name: string; unit: string; decimals: number }
}

export interface Trade extends Omit<Position, 'stop' | 'take'> {
  positionId: string
  exit: number
  pnl: number
  closedAt: number
  reason: CloseReason
  /** True when the close was worked out from price history after the tab had been shut. */
  replayed?: boolean
}

export interface Account {
  v: 1
  name: string
  startedAt: number
  /** Starting balance plus realized P&L. Margin stays inside the balance until a loss is realized. */
  balance: number
  positions: Position[]
  trades: Trade[]
  competition: { week: number; joinedAt: number; startEquity: number } | null
}

export const cents = (v: number) => Math.round(v * 100) / 100
const dir = (side: Side) => (side === 'long' ? 1 : -1)
const uid = (now: number) => `${now.toString(36)}-${Math.floor(Math.random() * 2 ** 40).toString(36)}`

export const newAccount = (now: number, name = ''): Account => ({ v: 1, name, startedAt: now, balance: START_BALANCE, positions: [], trades: [], competition: null })

/** Price at which the loss equals the margin. Null when that price is zero: a 1x long cannot be liquidated. */
export function liquidationPrice(side: Side, entry: number, leverage: number): number | null {
  const p = entry * (1 - dir(side) / leverage)
  return p > 0 ? p : null
}

export const pnlAt = (p: Pick<Position, 'side' | 'entry' | 'units'>, price: number) => (price - p.entry) * p.units * dir(p.side)
/** Isolated margin: a position can never lose more than the margin behind it. */
export const cappedPnl = (p: Position, price: number) => Math.max(-p.margin, pnlAt(p, price))

export type PriceMap = Partial<Record<MarketId, number>>
const marginUsed = (a: Account) => a.positions.reduce((s, p) => s + p.margin, 0)

export function summarize(a: Account, prices: PriceMap) {
  let unrealized = 0
  let missing = false
  for (const p of a.positions) {
    const px = prices[p.market]
    if (px === undefined) missing = true
    else unrealized += cappedPnl(p, px)
  }
  const margin = marginUsed(a)
  const equity = a.balance + unrealized
  return { equity, unrealized, margin, free: cents(a.balance - margin), realized: cents(a.balance - START_BALANCE), ret: equity / START_BALANCE - 1, missing }
}

export function quoteOrder(o: OrderInput, price: number) {
  const units = Math.round(contractUnits(MARKET[o.market], o.size) * o.contracts * 1e6) / 1e6
  const notional = units * price
  return { entry: price, units, notional, margin: cents(notional / o.leverage), liq: liquidationPrice(o.side, price, o.leverage) }
}

/** Largest whole number of contracts whose margin fits in the given amount. */
export function contractsFor(o: Pick<OrderInput, 'market' | 'size' | 'leverage'>, price: number, margin: number) {
  const per = (contractUnits(MARKET[o.market], o.size) * price) / o.leverage
  let n = Math.max(0, Math.floor(margin / per + 1e-9))
  while (n > 0 && cents(per * n) > margin) n--
  return n
}

export type OrderErrors = Partial<Record<'contracts' | 'stop' | 'take' | 'form', string>>

export function checkLevels(side: Side, price: number, liq: number | null, stop: number | null, take: number | null): OrderErrors {
  const e: OrderErrors = {}
  const long = side === 'long'
  if (stop !== null) {
    if (!(stop > 0)) e.stop = 'Enter a price above zero.'
    else if (long ? stop >= price : stop <= price) e.stop = `Set the stop-loss ${long ? 'below' : 'above'} the current price.`
    else if (liq !== null && (long ? stop <= liq : stop >= liq)) e.stop = `Set the stop-loss ${long ? 'above' : 'below'} the liquidation price.`
  }
  if (take !== null) {
    if (!(take > 0)) e.take = 'Enter a price above zero.'
    else if (long ? take <= price : take >= price) e.take = `Set the take-profit ${long ? 'above' : 'below'} the current price.`
  }
  return e
}

/** Levels safe to draw or price: one that `checkLevels` rejects becomes NaN, so it is never shown as a gain. */
export function soundLevels(side: Side, price: number, liq: number | null, stop: number | null, take: number | null) {
  const e = checkLevels(side, price, liq, stop, take)
  return { stop: e.stop ? NaN : stop, take: e.take ? NaN : take }
}

export function validateOrder(a: Account, o: OrderInput, price: number): OrderErrors {
  if (!(price > 0) || !Number.isFinite(price)) return { form: 'There is no live price for this market. Try again when the feed reconnects.' }
  const e: OrderErrors = {}
  const q = quoteOrder(o, price)
  const free = cents(a.balance - marginUsed(a))
  if (!Number.isInteger(o.contracts) || o.contracts < 1) e.contracts = 'Enter a whole number of contracts, 1 or more.'
  else if (q.margin > free) {
    const max = contractsFor(o, price, free)
    e.contracts = max > 0
      ? `Not enough free balance. The most you can open at this size and leverage is ${max.toLocaleString('en-US')}.`
      : 'Not enough free balance for one contract. Choose a smaller contract size or higher leverage.'
  }
  return { ...e, ...checkLevels(o.side, price, q.liq, o.stop, o.take) }
}

export function openPosition(a: Account, o: OrderInput, price: number, now: number): { account: Account; position: Position } {
  const first = Object.values(validateOrder(a, o, price))[0]
  if (first) throw new Error(first)
  const q = quoteOrder(o, price)
  const m = MARKET[o.market]
  const position: Position = { ...o, id: uid(now), units: q.units, entry: price, margin: q.margin, openedAt: now, ...(m.listing ? { listed: { name: m.name, unit: m.unit, decimals: m.decimals } } : {}) }
  return { account: { ...a, positions: [position, ...a.positions] }, position }
}

export function closePosition(a: Account, id: string, price: number, now: number, reason: CloseReason, contracts?: number, replayed?: boolean): { account: Account; trade: Trade } | null {
  const p = a.positions.find((x) => x.id === id)
  if (!p) return null
  const n = Math.min(p.contracts, Math.max(1, Math.floor(contracts ?? p.contracts)))
  const whole = n === p.contracts
  const share = n / p.contracts
  const part: Position = whole ? p : { ...p, contracts: n, units: p.units * share, margin: cents(p.margin * share) }
  const pnl = cents(reason === 'liquidation' ? -part.margin : cappedPnl(part, price))
  const { stop: _s, take: _t, ...kept } = part
  const trade: Trade = { ...kept, id: uid(now), positionId: p.id, exit: price, pnl, closedAt: now, reason, ...(replayed ? { replayed: true } : {}) }
  const positions = whole
    ? a.positions.filter((x) => x.id !== id)
    : a.positions.map((x) => (x.id === id ? { ...x, contracts: x.contracts - n, units: x.units - part.units, margin: cents(x.margin - part.margin) } : x))
  return { account: { ...a, balance: cents(a.balance + pnl), positions, trades: [trade, ...a.trades].slice(0, 1000) }, trade }
}

export const setLevels = (a: Account, id: string, stop: number | null, take: number | null): Account => ({
  ...a,
  positions: a.positions.map((p) => (p.id === id ? { ...p, stop, take } : p)),
})

/** What, if anything, a single price triggers. */
export function trigger(p: Position, price: number): { reason: CloseReason; exit: number } | null {
  const long = p.side === 'long'
  const liq = liquidationPrice(p.side, p.entry, p.leverage)
  if (liq !== null && (long ? price <= liq : price >= liq)) return { reason: 'liquidation', exit: liq }
  if (p.stop !== null && (long ? price <= p.stop : price >= p.stop)) return { reason: 'stop-loss', exit: price }
  if (p.take !== null && (long ? price >= p.take : price <= p.take)) return { reason: 'take-profit', exit: price }
  return null
}

export function applyPrices(a: Account, prices: PriceMap, now: number): { account: Account; closed: Trade[] } {
  let account = a
  const closed: Trade[] = []
  for (const p of a.positions) {
    const px = prices[p.market]
    const t = px === undefined ? null : trigger(p, px)
    const r = t && closePosition(account, p.id, t.exit, now, t.reason)
    if (r) {
      account = r.account
      closed.push(r.trade)
    }
  }
  return { account, closed }
}

export interface Hit { reason: CloseReason; exit: number; at: number }
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

/**
 * Walks candles that printed while the tab was shut and returns the first level that was hit.
 * Inside one candle the order of high and low is unknown, so the losing level is assumed to come first.
 */
export function replay(p: Position, candles: Candle[], from: number): Hit | null {
  const long = p.side === 'long'
  const liq = liquidationPrice(p.side, p.entry, p.leverage)
  const start = Math.max(from, p.openedAt)
  for (const c of candles) {
    if (c.t < start) continue
    const gap = trigger(p, c.o)
    if (gap) return { ...gap, at: c.t }
    const worst = long ? c.l : c.h
    const best = long ? c.h : c.l
    if (p.stop !== null && (long ? worst <= p.stop : worst >= p.stop)) return { reason: 'stop-loss', exit: p.stop, at: c.t }
    if (liq !== null && (long ? worst <= liq : worst >= liq)) return { reason: 'liquidation', exit: liq, at: c.t }
    if (p.take !== null && (long ? best >= p.take : best <= p.take)) return { reason: 'take-profit', exit: p.take, at: c.t }
  }
  return null
}

/**
 * Which came first: a hit found in price history, or one seen on a live quote. A candle only dates its hit
 * to the candle's start, so when both fall inside one candle a take-profit gives way to the losing level.
 */
export function firstHit(past: Hit | null, live: Hit | null, candleMs: number): Hit | null {
  if (!past || !live) return past ?? live
  if (live.at < past.at) return live
  return past.reason === 'take-profit' && live.reason !== 'take-profit' && live.at < past.at + candleMs ? live : past
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const level = (v: unknown) => (finite(v) && v > 0 ? v : null)
const SIDES: unknown[] = ['long', 'short']
const SIZE_IDS: unknown[] = ['full', 'mini', 'micro']
const REASONS: unknown[] = ['manual', 'liquidation', 'stop-loss', 'take-profit']
const listed = (v: unknown) => {
  const l = v as Record<string, unknown> | null
  return !!l && typeof l === 'object' && typeof l.name === 'string' && typeof l.unit === 'string' && Number.isInteger(l.decimals) && (l.decimals as number) >= 0 && (l.decimals as number) <= 6
}
const row = (p: Record<string, unknown>) =>
  !!p && typeof p.id === 'string' && (p.listed === undefined || listed(p.listed)) && SIDES.includes(p.side) && SIZE_IDS.includes(p.size) &&
  (LEVERAGES as readonly unknown[]).includes(p.leverage) && finite(p.contracts) && p.contracts >= 1 && finite(p.units) && p.units > 0 &&
  finite(p.entry) && p.entry > 0 && finite(p.margin) && p.margin >= 0 && finite(p.openedAt)

/** Saved data may be old, edited or damaged. Anything unreadable is dropped rather than trusted. */
export function parseAccount(raw: unknown): Account | null {
  const a = raw as Record<string, unknown> | null
  if (!a || typeof a !== 'object' || a.v !== 1 || !finite(a.balance) || !finite(a.startedAt) || !Array.isArray(a.positions) || !Array.isArray(a.trades)) return null
  const c = a.competition as Record<string, unknown> | null
  return {
    v: 1,
    name: typeof a.name === 'string' ? cleanName(a.name) : '',
    startedAt: a.startedAt,
    balance: Math.max(0, a.balance),
    positions: a.positions.filter((p) => row(p) && isMarketId(p.market)).map((p) => ({ ...p, stop: level(p.stop), take: level(p.take) }) as Position),
    trades: a.trades.filter((t) => row(t) && (isMarketId(t.market) || (isTicker(t.market) && t.listed !== undefined)) && finite(t.exit) && finite(t.pnl) && finite(t.closedAt) && REASONS.includes(t.reason)) as Trade[],
    competition: c && finite(c.week) && finite(c.joinedAt) && finite(c.startEquity) && c.startEquity > 0 ? { week: c.week, joinedAt: c.joinedAt, startEquity: c.startEquity } : null,
  }
}

export const cleanName = (v: string) => v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24)

export function stats(trades: Trade[]) {
  const wins = trades.filter((t) => t.pnl > 0).length
  return { count: trades.length, wins, winRate: trades.length ? wins / trades.length : null }
}
