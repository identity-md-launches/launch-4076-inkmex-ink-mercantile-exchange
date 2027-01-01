import { MARKET } from '../config/markets'
import { cappedPnl, type Account, type Position, type PriceMap, type Trade } from './engine'

const WEEK = 7 * 86_400_000
const FIRST_MONDAY = Date.UTC(1970, 0, 5)
export const weekOf = (ms: number) => Math.floor((ms - FIRST_MONDAY) / WEEK)
export const weekStart = (week: number) => FIRST_MONDAY + week * WEEK
export const weekEnd = (week: number) => weekStart(week + 1)

export interface Theme { name: string; rule: string; ok: (t: Pick<Trade | Position, 'market' | 'leverage'>) => boolean }
const THEMES: Theme[] = [
  { name: 'Open floor week', rule: 'Every market and every leverage counts.', ok: () => true },
  { name: 'Metals week', rule: 'Only trades in metals count.', ok: (t) => MARKET[t.market].group === 'Metals' },
  { name: 'Energy week', rule: 'Only trades in energy count.', ok: (t) => MARKET[t.market].group === 'Energy' },
  { name: 'Low leverage week', rule: 'Only trades at 1x or 2x count.', ok: (t) => t.leverage <= 2 },
]
export const themeOf = (week: number) => THEMES[((week % THEMES.length) + THEMES.length) % THEMES.length]

/** Return on the equity held when joining. Only qualifying trades opened after joining count. */
export function competitionReturn(a: Account, prices: PriceMap, now: number) {
  const c = a.competition
  if (!c) return null
  const theme = themeOf(c.week)
  const end = weekEnd(c.week)
  const counts = (t: Trade | Position) => t.openedAt >= c.joinedAt && t.openedAt < end && theme.ok(t)
  const closed = a.trades.filter((t) => counts(t) && t.closedAt < end)
  let pnl = closed.reduce((s, t) => s + t.pnl, 0)
  if (now < end) for (const p of a.positions) if (counts(p) && prices[p.market] !== undefined) pnl += cappedPnl(p, prices[p.market]!)
  return { ret: pnl / c.startEquity, trades: closed.length, over: now >= end }
}
