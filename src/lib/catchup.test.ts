import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTE, load, shut, world, type World } from './testing'

const NOW = Date.UTC(2027, 0, 4, 12)
const PENDING = 'inkmex.catchup.v1'
const SEEN = 'inkmex.seen.v1'
const ACCOUNT = 'inkmex.account.v1'
let w: World
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const pending = () => JSON.parse(w.disk.get(PENDING) ?? 'null')

beforeEach(() => {
  w = world(NOW)
  w.hyper = { 'xyz:GOLD': 3500 }
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** A 10x gold long from 3,500, liquidated at 3,150. Then the page is shut for `away`. */
async function holdAndLeave(levels: { stop?: number; take?: number } = {}, away = 2 * MINUTE) {
  const app = await load()
  const r = app.placeOrder({ market: 'GC', side: 'long', leverage: 10, size: 'mini', contracts: 1, stop: levels.stop ?? null, take: levels.take ?? null })
  expect('position' in r).toBe(true)
  const left = Date.now()
  shut()
  vi.setSystemTime(left + away)
  return left
}

describe('reload during price catch-up', () => {
  it('keeps a liquidation received before the reload and applies it once', async () => {
    const left = await holdAndLeave()
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    await load()
    const hitAt = Date.now()
    // Written in the same turn as the quote: nothing has to run before the page goes away.
    expect(Object.values(pending().checks.GC.hits)).toEqual([{ reason: 'liquidation', exit: 3150, at: hitAt }])
    expect(pending().checks.GC.from).toBe(left)
    expect(pending().checks.GC.held).toHaveLength(1)

    // The price has recovered by the time the page is back, and history does not show the breach.
    w.hyper = { 'xyz:GOLD': 3560 }
    w.asked = []
    w.history = [{ t: left + MINUTE, o: 3500, h: 3510, l: 3490, c: 3500 }]
    vi.setSystemTime(hitAt + 5_000)
    const app = await load()
    const asked = w.asked.find((x) => x.includes('candleSnapshot'))!
    expect(JSON.parse(asked.slice(asked.indexOf('{'))).req.startTime).toBe(left)
    const a = app.account.get()
    expect(a.positions).toHaveLength(0)
    expect(a.trades).toHaveLength(1)
    expect(a.trades[0]).toMatchObject({ reason: 'liquidation', exit: 3150, pnl: -3500, closedAt: hitAt })
    expect(a.balance).toBe(96_500)
    expect(w.disk.has(PENDING)).toBe(false)

    const again = await load()
    await wait(2 * MINUTE)
    expect(again.account.get().trades).toHaveLength(1)
    expect(again.account.get().balance).toBe(96_500)
  })

  it('lets an earlier level in history win over the saved hit', async () => {
    const left = await holdAndLeave({ stop: 3300 })
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    await load()
    w.hyper = { 'xyz:GOLD': 3500 }
    w.history = [{ t: left + MINUTE, o: 3400, h: 3400, l: 3290, c: 3350 }]
    const app = await load()
    expect(app.account.get().trades).toHaveLength(1)
    expect(app.account.get().trades[0]).toMatchObject({ reason: 'stop-loss', exit: 3300, replayed: true })
  })

  it.each([['stop-loss', { stop: 3300 }, 3290], ['take-profit', { take: 3700 }, 3710]] as const)('keeps a %s the same way, also when history never loads', async (reason, levels, price) => {
    await holdAndLeave(levels)
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': price }
    await load()
    w.hyper = { 'xyz:GOLD': 3500 }
    w.history = 'fail'
    const app = await load()
    expect(app.account.get().positions).toHaveLength(1)
    await wait(40_000)
    expect(app.account.get().trades).toHaveLength(1)
    expect(app.account.get().trades[0]).toMatchObject({ reason, exit: price })
    expect(w.disk.has(PENDING)).toBe(false)
  })

  it('resumes from the original start even when nothing was hit yet', async () => {
    const left = await holdAndLeave()
    w.history = 'hang'
    await load()
    expect(pending().checks.GC).toMatchObject({ from: left, hits: {} })
    // Another tab, or an old timer, moved the "last seen" time on. The unfinished check still knows better.
    w.disk.set(SEEN, JSON.stringify({ GC: Date.now() }))
    w.history = [{ t: left + MINUTE, o: 3400, h: 3400, l: 3100, c: 3350 }]
    const app = await load()
    expect(app.account.get().trades[0]).toMatchObject({ reason: 'liquidation', exit: 3150 })
  })

  it('refuses to close by hand what has already been reached', async () => {
    await holdAndLeave()
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    await load()
    w.hyper = { 'xyz:GOLD': 3500 }
    const app = await load()
    const r = app.closeAtMarket(app.account.get().positions[0].id)
    expect(r).toMatchObject({ error: expect.stringMatching(/liquidation price/) })
  })

  it('keeps the record until the settled account is on disk', async () => {
    const left = await holdAndLeave()
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    await load()
    w.hyper = { 'xyz:GOLD': 3500 }
    w.history = [{ t: left + MINUTE, o: 3500, h: 3510, l: 3490, c: 3500 }]
    const app = await load(false)
    w.full = (k) => k === ACCOUNT
    app.startAccount()
    app.startFeed()
    await wait(0)
    expect(app.account.get().trades).toHaveLength(1)
    expect(app.saved.get()).toBe(false)
    expect(Object.keys(pending().checks.GC.hits)).toHaveLength(1)
    w.full = () => false
    const next = await load()
    expect(next.account.get().trades).toHaveLength(1)
    expect(next.account.get().balance).toBe(96_500)
    expect(w.disk.has(PENDING)).toBe(false)
  })

  it('drops the record with the account it belonged to', async () => {
    await holdAndLeave()
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    const app = await load()
    const old = w.disk.get(PENDING)!
    await wait(10)
    app.resetAccount()
    expect(w.disk.has(PENDING)).toBe(false)
    // Even a record that survived the reset does not touch the new account.
    w.disk.set(PENDING, old)
    w.history = []
    const next = await load()
    expect(next.account.get()).toMatchObject({ balance: 100_000, positions: [], trades: [] })
  })

  it('shares one settlement between tabs', async () => {
    await holdAndLeave()
    w.history = 'hang'
    w.hyper = { 'xyz:GOLD': 3149 }
    const app = await load()
    expect(app.account.get().positions).toHaveLength(1)
    // Another tab finished first: its account and its cleared record arrive here.
    const mine = JSON.parse(w.disk.get(ACCOUNT)!)
    const [p] = mine.positions
    const { stop: _s, take: _t, ...kept } = p
    w.disk.set(ACCOUNT, JSON.stringify({ ...mine, balance: 96_500, positions: [], trades: [{ ...kept, id: 'other', positionId: p.id, exit: 3150, pnl: -3500, closedAt: Date.now(), reason: 'liquidation' }] }))
    w.disk.delete(PENDING)
    w.emit('storage', { key: ACCOUNT })
    w.emit('storage', { key: PENDING, newValue: null })
    w.history = []
    await wait(40_000)
    expect(app.account.get().trades).toHaveLength(1)
    expect(app.account.get().balance).toBe(96_500)
  })

  it('reads accounts saved before this version', async () => {
    const old = { v: 1, name: 'Ada', startedAt: NOW - 1e6, balance: 98_000, positions: [{ market: 'GC', side: 'long', leverage: 10, size: 'mini', contracts: 1, stop: null, take: null, id: 'p1', units: 10, entry: 3500, margin: 3500, openedAt: NOW - 1000 }], trades: [], competition: null }
    w.disk.set(ACCOUNT, JSON.stringify(old))
    w.disk.set('inkmex.prices.v1', JSON.stringify({ GC: { price: 3490, prev: 3480, volume: 1, oracle: 3490, at: NOW - 5000 } }))
    const app = await load(false)
    expect(app.account.get()).toEqual(old)
    expect(app.quotes.get().GC).toMatchObject({ price: 3490, source: 'hyperliquid' })
  })
})
