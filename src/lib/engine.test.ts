import { describe, expect, it } from 'vitest'
import { applyPrices, closePosition, contractsFor, firstHit, liquidationPrice, newAccount, openPosition, parseAccount, pnlAt, quoteOrder, replay, soundLevels, summarize, validateOrder, type Candle, type OrderInput } from './engine'
import { competitionReturn, themeOf, weekEnd, weekOf, weekStart } from './competition'
import { codeFrom, decodeResult, encodeResult } from './share'
import { num, signedPct, signedUsd, tokenUsd } from './format'

const NOW = Date.UTC(2027, 0, 1, 2)
const order = (o: Partial<OrderInput> = {}): OrderInput => ({ market: 'GC', side: 'long', leverage: 5, size: 'mini', contracts: 1, stop: null, take: null, ...o })
const candle = (t: number, o: number, h: number, l: number, c: number): Candle => ({ t, o, h, l, c, v: 1 })

describe('order maths', () => {
  it('prices a mini gold contract', () => {
    expect(quoteOrder(order(), 3500)).toEqual({ entry: 3500, units: 10, notional: 35000, margin: 7000, liq: 2800 })
  })
  it('puts liquidation where the loss equals the margin', () => {
    for (const side of ['long', 'short'] as const) for (const leverage of [2, 5, 10] as const) {
      const q = quoteOrder(order({ side, leverage }), 3500)
      expect(pnlAt({ side, entry: 3500, units: q.units }, q.liq!)).toBeCloseTo(-q.margin, 2)
    }
  })
  it('has no liquidation for a 1x long, and doubles for a 1x short', () => {
    expect(liquidationPrice('long', 100, 1)).toBeNull()
    expect(liquidationPrice('short', 100, 1)).toBe(200)
  })
  it('never sizes beyond the free balance', () => {
    const n = contractsFor(order({ size: 'micro', leverage: 10 }), 3577.95, 100000)
    expect(quoteOrder(order({ size: 'micro', leverage: 10, contracts: n }), 3577.95).margin).toBeLessThanOrEqual(100000)
    expect(quoteOrder(order({ size: 'micro', leverage: 10, contracts: n + 1 }), 3577.95).margin).toBeGreaterThan(100000)
  })
})

describe('validation', () => {
  const a = newAccount(NOW)
  it('rejects bad sizes and missing prices', () => {
    expect(validateOrder(a, order({ contracts: 0 }), 3500).contracts).toBeTruthy()
    expect(validateOrder(a, order({ contracts: 1.5 }), 3500).contracts).toBeTruthy()
    expect(validateOrder(a, order({ contracts: 15 }), 3500).contracts).toMatch(/14/)
    expect(validateOrder(a, order(), NaN).form).toBeTruthy()
  })
  it('keeps stop and target on the right sides', () => {
    expect(validateOrder(a, order({ stop: 3600 }), 3500).stop).toMatch(/below/)
    expect(validateOrder(a, order({ stop: 2700 }), 3500).stop).toMatch(/liquidation/)
    expect(validateOrder(a, order({ take: 3400 }), 3500).take).toMatch(/above/)
    expect(validateOrder(a, order({ side: 'short', stop: 3600, take: 3400 }), 3500)).toEqual({})
  })
})

describe('levels for the ladder and chart', () => {
  it('blanks a stop on the winning side and keeps valid and empty levels', () => {
    expect(soundLevels('short', 3578.05, 3935.86, 3220.25, 3500)).toEqual({ stop: NaN, take: 3500 })
    expect(soundLevels('long', 3500, 3150, 3400, 3400)).toEqual({ stop: 3400, take: NaN })
    expect(soundLevels('long', 3500, null, null, null)).toEqual({ stop: null, take: null })
  })
})

describe('account', () => {
  it('opens, marks and closes a long and a short', () => {
    let a = openPosition(newAccount(NOW), order(), 3500, NOW).account
    a = openPosition(a, order({ side: 'short', market: 'CL', size: 'mini', contracts: 2 }), 80, NOW).account
    const s = summarize(a, { GC: 3510, CL: 79 })
    expect(s.unrealized).toBeCloseTo(100 + 200)
    expect(s.margin).toBe(7000 + 3200)
    expect(s.free).toBe(100000 - 10200)
    expect(s.equity).toBeCloseTo(100300)
    const gold = a.positions.find((p) => p.market === 'GC')!
    const r = closePosition(a, gold.id, 3490, NOW + 1, 'manual')!
    expect(r.trade.pnl).toBe(-100)
    expect(r.account.balance).toBe(99900)
  })
  it('closes part of a position without losing margin or units', () => {
    const { account, position } = openPosition(newAccount(NOW), order({ contracts: 3 }), 3500, NOW)
    const r = closePosition(account, position.id, 3600, NOW + 1, 'manual', 1)!
    expect(r.trade.pnl).toBe(1000)
    expect(r.account.positions[0]).toMatchObject({ contracts: 2, units: 20, margin: 14000 })
  })
  it('liquidates at the liquidation price and loses exactly the margin', () => {
    const { account } = openPosition(newAccount(NOW), order({ leverage: 10 }), 3500, NOW)
    expect(applyPrices(account, { GC: 3151 }, NOW).closed).toHaveLength(0)
    const r = applyPrices(account, { GC: 2900 }, NOW)
    expect(r.closed[0]).toMatchObject({ reason: 'liquidation', exit: 3150, pnl: -3500 })
    expect(r.account.balance).toBe(96500)
    expect(r.account.positions).toHaveLength(0)
  })
  it('fires stop-loss and take-profit for both sides', () => {
    const a = openPosition(newAccount(NOW), order({ stop: 3450, take: 3600 }), 3500, NOW).account
    expect(applyPrices(a, { GC: 3449 }, NOW).closed[0].reason).toBe('stop-loss')
    expect(applyPrices(a, { GC: 3601 }, NOW).closed[0].reason).toBe('take-profit')
    const b = openPosition(newAccount(NOW), order({ side: 'short', stop: 3550, take: 3400 }), 3500, NOW).account
    expect(applyPrices(b, { GC: 3551 }, NOW).closed[0]).toMatchObject({ reason: 'stop-loss', pnl: -510 })
    expect(applyPrices(b, { GC: 3399 }, NOW).closed[0].reason).toBe('take-profit')
  })
})

describe('a live quote that lands while history is being read', () => {
  const liq = { reason: 'liquidation', exit: 3150, at: NOW + 90_000 } as const
  const take = { reason: 'take-profit', exit: 3600, at: NOW + 60_000 } as const
  it('stands when history shows nothing', () => {
    expect(firstHit(null, liq, 60_000)).toBe(liq)
    expect(firstHit(take, null, 60_000)).toBe(take)
    expect(firstHit(null, null, 60_000)).toBeNull()
  })
  it('gives way to an earlier hit in history, and beats a later one', () => {
    const early = { ...take, at: NOW }
    const late = { ...take, at: NOW + 120_000 }
    expect(firstHit(early, liq, 60_000)).toBe(early)
    expect(firstHit(late, liq, 60_000)).toBe(liq)
  })
  it('takes the losing level when both fall in one candle', () => {
    expect(firstHit(take, liq, 60_000)).toBe(liq)
    const stop = { reason: 'stop-loss', exit: 3450, at: NOW + 60_000 } as const
    expect(firstHit(stop, { ...take, at: NOW + 90_000 }, 60_000)).toBe(stop)
  })
})

describe('replay after the tab was shut', () => {
  const p = openPosition(newAccount(NOW), order({ stop: 3450, take: 3600 }), 3500, NOW).position
  it('ignores candles from before the position', () => {
    expect(replay(p, [candle(NOW - 60000, 3500, 3700, 3000, 3500)], 0)).toBeNull()
  })
  it('assumes the losing level came first in a candle that hit both', () => {
    expect(replay(p, [candle(NOW + 60000, 3500, 3700, 3400, 3500)], NOW)).toMatchObject({ reason: 'stop-loss', exit: 3450 })
  })
  it('uses the open when the market gapped past the stop', () => {
    expect(replay(p, [candle(NOW + 60000, 3440, 3445, 3430, 3440)], NOW)).toMatchObject({ reason: 'stop-loss', exit: 3440 })
  })
  it('finds a take-profit in a later candle', () => {
    expect(replay(p, [candle(NOW + 60000, 3500, 3550, 3490, 3540), candle(NOW + 120000, 3540, 3605, 3535, 3590)], NOW)).toMatchObject({ reason: 'take-profit', at: NOW + 120000 })
  })
})

describe('saved data and sharing', () => {
  it('survives a round trip and drops damaged rows', () => {
    const a = openPosition(newAccount(NOW, 'Ana'), order(), 3500, NOW).account
    expect(parseAccount(JSON.parse(JSON.stringify(a)))).toEqual(a)
    expect(parseAccount({ ...a, positions: [...a.positions, { id: 'x' }] })!.positions).toHaveLength(1)
    expect(parseAccount({ v: 9 })).toBeNull()
  })
  it('encodes a result link and rejects nonsense', () => {
    const r = { name: 'Zoë', ret: 0.1234, trades: 7, winRate: 0.571, startedAt: NOW - 864e5, at: NOW }
    expect(decodeResult(encodeResult(r), NOW)).toEqual(r)
    expect(decodeResult(codeFrom(`https://x.test/site/#leaderboard?r=${encodeResult(r)}`), NOW)).toEqual(r)
    expect(decodeResult(codeFrom(encodeResult(r)), NOW)).toEqual(r)
    expect(decodeResult('notacodeatall', NOW)).toBeNull()
  })
})

describe('weekly competition', () => {
  it('runs Monday to Monday in UTC', () => {
    const w = weekOf(NOW)
    expect(new Date(weekStart(w)).getUTCDay()).toBe(1)
    expect(weekEnd(w)).toBe(weekStart(w + 1))
  })
  it('counts only qualifying trades opened after joining', () => {
    const w = [0, 1, 2, 3].map((i) => weekOf(NOW) + i).find((x) => themeOf(x).name === 'Metals week')!
    const t0 = weekStart(w)
    let a = openPosition(newAccount(t0), order(), 3500, t0 + 1).account
    a = { ...a, competition: { week: w, joinedAt: t0 + 10, startEquity: 100000 } }
    a = openPosition(a, order(), 3500, t0 + 20).account
    a = openPosition(a, order({ market: 'CL' }), 80, t0 + 21).account
    expect(competitionReturn(a, { GC: 3600, CL: 90 }, t0 + 30)!.ret).toBeCloseTo(0.01)
  })
})

describe('formatting', () => {
  it('uses a real minus and no signed zero', () => {
    expect(num(-1234.5, 1)).toBe('\u22121,234.5')
    expect(signedUsd(-0.001)).toBe('$0.00')
    expect(signedPct(0.0123)).toBe('+1.23%')
    expect(tokenUsd(0.00000314789)).toBe('$0.00000315')
  })
})
