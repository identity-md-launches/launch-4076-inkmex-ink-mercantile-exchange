import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTE, load, shut, world, type World } from './testing'

const NOW = Date.UTC(2027, 0, 4, 12)
const LIST = 'inkmex.custom-markets.v1'
const CANDLES = 'inkmex.custom-candles.v1'
const PRICES = 'inkmex.prices.v1'
let w: World
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const maple = { name: 'Maple syrup', ticker: 'MAPLE', price: '12.50', supply: '1,000,000', unit: 'barrel' }
const read = (key: string) => JSON.parse(w.disk.get(key) ?? 'null')

beforeEach(() => {
  w = world(NOW)
  w.hyper = { 'xyz:GOLD': 3500 }
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('listing a commodity', () => {
  it('sizes the full contract near $50,000 and picks decimals', async () => {
    const { fullContract, decimalsFor } = await load(false)
    expect([12.5, 1, 20, 22, 3500, 49_999, 50_000, 60_000, 1e9, 0.05, 0.000001].map(fullContract)).toEqual([2500, 50_000, 2500, 2000, 10, 1, 1, 1, 1, 1_000_000, 50_000_000_000])
    expect([0.0099, 0.01, 0.99, 1, 99.9, 100].map(decimalsFor)).toEqual([6, 4, 4, 3, 3, 2])
  })

  it('rejects bad values and tickers already in use', async () => {
    const app = await load(false)
    const errors = (d: object) => Object.keys((app.launchListing({ ...maple, ...d }) as { errors?: object }).errors ?? {})
    expect(errors({ name: 'M' })).toEqual(['name'])
    expect(errors({ name: 'x'.repeat(41) })).toEqual(['name'])
    for (const ticker of ['M', 'maple', 'TOOLONG99', 'A-B', '', 'GC', 'INKCU']) expect(errors({ ticker })).toEqual(['ticker'])
    for (const price of ['0', '-1', '', 'abc', '1,5', '0x10', 'Infinity', '.', ',']) expect(errors({ price })).toEqual(['price'])
    expect(errors({ supply: '0' })).toEqual(['supply'])
    expect(errors({ unit: 'thirteen-char' })).toEqual(['unit'])
    expect(w.disk.has(LIST)).toBe(false)
    expect(errors({})).toEqual([])
    expect(errors({ name: 'Another' })).toEqual(['ticker'])
  })

  it('registers the market everywhere, at once and after a reload', async () => {
    let app = await load()
    app.launchListing(maple)
    const check = () => {
      expect(app.getMarket('MAPLE')).toMatchObject({ name: 'Maple syrup', group: 'Custom', venue: 'INKMEX', coin: 'local:MAPLE', unit: 'barrel', units: 2500, decimals: 3 })
      expect(app.allMarkets.get()).toHaveLength(9)
      expect(app.quotes.get().MAPLE).toMatchObject({ source: 'local', volume: null, oracle: null })
      expect(app.livePrice('MAPLE')).toBeGreaterThan(0)
    }
    check()
    expect(app.livePrice('MAPLE')).toBe(12.5)
    app.selectMarket('BZ')
    app.stepMarket(1)
    expect(app.ticket.get().market).toBe('MAPLE')
    app.stepMarket(1)
    expect(app.ticket.get().market).toBe('GC')
    app.selectMarket('MAPLE')
    app = await load()
    check()
    expect(app.ticket.get().market).toBe('MAPLE')
  })

  it('drops damaged saved listings and keeps the good ones', async () => {
    w.disk.set(LIST, JSON.stringify([null, 3, { ...maple }, { name: 'Ok', ticker: 'OK1', price: 2, supply: 10, unit: 'kg', listedAt: NOW - 5 }, { name: 'Gold 2', ticker: 'GC', price: 2, supply: 10 }, { name: 'Twice', ticker: 'OK1', price: 2, supply: 10 }]))
    const app = await load(false)
    expect(app.allMarkets.get().slice(8).map((m) => m.id)).toEqual(['OK1'])
    w.disk.set(LIST, '{broken')
    expect((await load(false)).allMarkets.get()).toHaveLength(8)
  })

  it('says so when the browser does not save', async () => {
    const app = await load()
    w.full = (k) => k === LIST
    expect(app.launchListing(maple)).toMatchObject({ errors: { form: expect.stringMatching(/did not save/) } })
    expect(app.getMarket('MAPLE')).toBeUndefined()
  })
})

describe('simulated prices', () => {
  it('moves at most 0.15% a step and stays above zero', async () => {
    const { nextPrice } = await load(false)
    expect(nextPrice(100, 0)).toBe(99.85)
    expect(nextPrice(100, 1)).toBe(100.15)
    let p = 0.000001
    for (let i = 0; i < 20_000; i++) p = nextPrice(p, 0)
    expect(p).toBeGreaterThan(0)
  })

  it('steps every 3 seconds, records candles and never asks the network about it', async () => {
    const app = await load()
    app.launchListing(maple)
    const seen = new Set<number>()
    const stop = app.quotes.subscribe(() => seen.add(app.quotes.get().MAPLE!.price))
    await wait(30_000)
    stop()
    expect(seen.size).toBeGreaterThanOrEqual(9)
    expect(seen.size).toBeLessThanOrEqual(11)
    expect(read(CANDLES).MAPLE.slice(0, 2).map((c: number[]) => c[1])).toEqual([12.5, 12.5])
    expect(read(CANDLES).MAPLE[1][0] - read(CANDLES).MAPLE[0][0]).toBe(MINUTE)
    await wait(40 * MINUTE)
    const one = await app.fetchCandles('local:MAPLE', '1m', NOW - 3_600_000)
    const quarter = await app.fetchCandles('local:MAPLE', '15m', NOW - 86_400_000)
    expect(one.length).toBeGreaterThanOrEqual(41)
    expect(quarter.every((c) => c.t % (15 * MINUTE) === 0)).toBe(true)
    expect(Math.max(...quarter.map((c) => c.h))).toBe(Math.max(...one.map((c) => c.h)))
    expect(quarter.at(-1)!.c).toBe(app.quotes.get().MAPLE!.price)
    app.watchCandles('local:MAPLE', '1m', () => {})
    app.watchBook('local:MAPLE')
    expect(w.asked.some((x) => x.includes('local:') || x.includes('MAPLE'))).toBe(false)
  })

  it('keeps the latest 1,440 candles', async () => {
    const start = NOW - 2000 * MINUTE
    w.disk.set(LIST, JSON.stringify([{ name: 'Honey', ticker: 'HONEY', price: 3, supply: 10, unit: 'jar', listedAt: start }]))
    w.disk.set(CANDLES, JSON.stringify({ HONEY: Array.from({ length: 1999 }, (_, i) => [start + i * MINUTE, 3, 3, 3, 3]) }))
    await load()
    await wait(6 * MINUTE)
    const rows = read(CANDLES).HONEY
    expect(rows).toHaveLength(1440)
    expect(rows.at(-1)[0]).toBeGreaterThanOrEqual(NOW + 5 * MINUTE)
  })

  it('follows the price another tab already moved', async () => {
    const app = await load()
    app.launchListing(maple)
    const disk = read(PRICES)
    w.disk.set(PRICES, JSON.stringify({ ...disk, MAPLE: { ...disk.MAPLE, price: 13, at: Date.now() + 2_900 } }))
    await wait(3_000)
    expect(app.quotes.get().MAPLE!.price).toBe(13)
    w.disk.set(PRICES, JSON.stringify({ ...disk, MAPLE: { ...disk.MAPLE, price: 14, at: Date.now() + 1 } }))
    w.emit('storage', { key: PRICES })
    expect(app.quotes.get().MAPLE!.price).toBe(14)
  })
})

describe('trading a custom market', () => {
  const order = { market: 'MAPLE', side: 'long', leverage: 10, size: 'mini', contracts: 1, stop: null, take: null } as const

  it('opens and closes long and short, with Hyperliquid down', async () => {
    w.hyper = null
    const app = await load()
    app.launchListing(maple)
    for (const side of ['long', 'short'] as const) {
      const r = app.placeOrder({ ...order, side })
      if (!('position' in r)) throw new Error(r.error)
      expect(r.position).toMatchObject({ units: 250, listed: { name: 'Maple syrup', unit: 'barrel', decimals: 3 } })
      await wait(6_000)
      const t = app.closeAtMarket(r.position.id)
      if (!('trade' in t)) throw new Error(t.error)
      expect(t.trade.pnl).toBeCloseTo((t.trade.exit - t.trade.entry) * 250 * (side === 'long' ? 1 : -1), 1)
    }
  })

  it('liquidates and triggers stops from simulated prices', async () => {
    const app = await load()
    app.launchListing(maple)
    app.placeOrder(order)
    app.placeOrder({ ...order, side: 'short', take: 12 })
    // Only now: position ids are random too.
    vi.spyOn(Math, 'random').mockReturnValue(0)
    await wait(5 * MINUTE)
    expect(app.account.get().positions).toHaveLength(0)
    const [liq, take] = app.account.get().trades
    expect(liq).toMatchObject({ side: 'long', reason: 'liquidation' })
    expect(liq.exit).toBeCloseTo(11.25)
    expect(take).toMatchObject({ side: 'short', reason: 'take-profit' })
    vi.restoreAllMocks()
  })

  it('catches up from local quotes, without asking for history', async () => {
    let app = await load()
    app.launchListing(maple)
    app.placeOrder(order)
    shut()
    vi.setSystemTime(Date.now() + 3_600_000)
    w.asked = []
    app = await load()
    expect(app.account.get().positions).toHaveLength(1)
    expect(w.asked.some((x) => x.includes('candleSnapshot'))).toBe(false)
    expect(app.toasts.get()).toEqual([])
    expect('trade' in app.closeAtMarket(app.account.get().positions[0].id)).toBe(true)
  })

  it('removes a market only without open positions, and keeps its closed trades', async () => {
    let app = await load()
    app.launchListing(maple)
    app.selectMarket('MAPLE')
    const r = app.placeOrder(order)
    if (!('position' in r)) throw new Error(r.error)
    expect(app.removeListing('MAPLE')).toMatchObject({ error: expect.stringMatching(/Close it first/) })
    expect(app.getMarket('MAPLE')).toBeDefined()
    app.closeAtMarket(r.position.id)
    await wait(6_000)
    expect(app.removeListing('MAPLE')).toEqual({ name: 'Maple syrup' })
    expect(app.ticket.get().market).toBe('GC')
    await wait(10_000)
    for (const key of [LIST, CANDLES, PRICES, 'inkmex.seen.v1', 'inkmex.market.v1']) expect(w.disk.get(key) ?? '').not.toContain('MAPLE')
    app = await load()
    expect(app.allMarkets.get()).toHaveLength(8)
    expect(app.account.get().trades).toHaveLength(1)
    expect(app.marketOf(app.account.get().trades[0])).toMatchObject({ name: 'Maple syrup', decimals: 3 })
    // A new listing may take the ticker. It starts clean, and old trades keep their own name.
    app.launchListing({ ...maple, name: 'Map lettering', price: '900' })
    expect(app.livePrice('MAPLE')).toBe(900)
    expect(app.marketOf(app.account.get().trades[0]).name).toBe('Maple syrup')
  })

  it('follows listings changed in another tab', async () => {
    const app = await load()
    app.launchListing(maple)
    app.selectMarket('MAPLE')
    w.disk.set(LIST, JSON.stringify([{ name: 'Honey', ticker: 'HONEY', price: 3, supply: 10, unit: 'jar', listedAt: Date.now() }]))
    w.emit('storage', { key: LIST })
    expect(app.allMarkets.get().slice(8).map((m) => m.id)).toEqual(['HONEY'])
    expect(app.ticket.get().market).toBe('GC')
    expect(app.livePrice('HONEY')).toBe(3)
  })
})

describe('spot fallback', () => {
  const SPOT = { XAU: 3400, XAG: 60, XPT: 1500, XPD: 1300 }

  it('uses spot prices from the first failed request on, and returns to Hyperliquid', async () => {
    w.hyper = null
    w.spot = SPOT
    const app = await load()
    expect(app.connection.get()).toBe('fallback')
    expect(w.asked.filter((x) => x.includes('gold-api'))).toHaveLength(4)
    expect(app.quotes.get().GC).toMatchObject({ price: 3400, source: 'spot', prev: null, volume: null })
    expect(app.quotes.get().CL).toBeUndefined()
    expect('position' in app.placeOrder({ market: 'GC', side: 'long', leverage: 10, size: 'mini', contracts: 1, stop: 3350, take: null })).toBe(true)
    await wait(60_000)
    expect(app.livePrice('GC')).toBe(3400)
    expect(read(PRICES).GC.source).toBe('spot')
    w.spot = { ...SPOT, XAU: 3340 }
    await wait(15_000)
    expect(app.account.get().trades[0]).toMatchObject({ reason: 'stop-loss', exit: 3340 })
    w.hyper = { 'xyz:GOLD': 3500 }
    await wait(6_000)
    expect(app.connection.get()).toBe('polling')
    expect(app.quotes.get().GC).toMatchObject({ price: 3500, source: 'hyperliquid' })
  })

  it('takes the symbols that answer and skips bad prices', async () => {
    w.hyper = null
    w.spot = { XAU: 3400, XAG: 0, XPT: NaN }
    const app = await load()
    expect(Object.keys(app.quotes.get())).toEqual(['GC'])
  })

  it('is offline when both fail, and keeps the source of a saved price', async () => {
    w.disk.set(PRICES, JSON.stringify({ GC: { price: 3400, source: 'spot', prev: null, volume: null, oracle: null, at: NOW - 3_600_000 } }))
    w.hyper = null
    const app = await load()
    expect(app.connection.get()).toBe('offline')
    expect(app.quotes.get().GC!.source).toBe('spot')
    expect(app.livePrice('GC')).toBeNull()
  })
})
