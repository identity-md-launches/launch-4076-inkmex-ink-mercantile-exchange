import { createStore, readJson, writeJson } from '../lib/store'

/** A built-in contract code, or the ticker of a commodity listed in this browser. */
export type MarketId = string
export type Group = 'Metals' | 'Energy' | 'Custom'

export interface Market {
  id: MarketId
  name: string
  /** Mark on the tile: element symbol for metals, contract code for energy. */
  tile: string
  atomic?: number
  group: Group
  venue: 'COMEX' | 'NYMEX' | 'INKMEX'
  /** Perpetual market on Hyperliquid (XYZ dex) that supplies price, candles and order book. `local:<ticker>` for custom markets. */
  coin: string
  unit: string
  /** Units in one full-size contract. */
  units: number
  decimals: number
  /** gold-api.com symbol: a second opinion, and the price orders fill at while Hyperliquid is down. Copper has none: its spot quote is about 10% away from the futures. */
  spot?: string
  aliases: string
  /** Set on custom markets only. */
  listing?: Listing
}

export const MARKETS: Market[] = [
  { id: 'GC', name: 'Gold', tile: 'Au', atomic: 79, group: 'Metals', venue: 'COMEX', coin: 'xyz:GOLD', unit: 'oz', units: 100, decimals: 2, spot: 'XAU', aliases: 'gold xau au metal' },
  { id: 'SI', name: 'Silver', tile: 'Ag', atomic: 47, group: 'Metals', venue: 'COMEX', coin: 'xyz:SILVER', unit: 'oz', units: 5000, decimals: 3, spot: 'XAG', aliases: 'silver xag ag metal' },
  { id: 'HG', name: 'Copper', tile: 'Cu', atomic: 29, group: 'Metals', venue: 'COMEX', coin: 'xyz:COPPER', unit: 'lb', units: 25000, decimals: 4, aliases: 'copper xcu cu metal' },
  { id: 'PL', name: 'Platinum', tile: 'Pt', atomic: 78, group: 'Metals', venue: 'NYMEX', coin: 'xyz:PLATINUM', unit: 'oz', units: 50, decimals: 2, spot: 'XPT', aliases: 'platinum xpt pt metal' },
  { id: 'PA', name: 'Palladium', tile: 'Pd', atomic: 46, group: 'Metals', venue: 'NYMEX', coin: 'xyz:PALLADIUM', unit: 'oz', units: 100, decimals: 2, spot: 'XPD', aliases: 'palladium xpd pd metal' },
  { id: 'CL', name: 'WTI crude', tile: 'CL', group: 'Energy', venue: 'NYMEX', coin: 'xyz:CL', unit: 'bbl', units: 1000, decimals: 3, aliases: 'wti crude oil west texas light sweet energy' },
  { id: 'NG', name: 'Natural gas', tile: 'NG', group: 'Energy', venue: 'NYMEX', coin: 'xyz:NATGAS', unit: 'MMBtu', units: 10000, decimals: 4, aliases: 'natural gas natgas henry hub energy' },
  { id: 'BZ', name: 'Brent crude', tile: 'BZ', group: 'Energy', venue: 'NYMEX', coin: 'xyz:BRENTOIL', unit: 'bbl', units: 1000, decimals: 3, aliases: 'brent crude oil energy' },
]

/** Every market by id, built-in and custom. Custom ones join and leave through `addListing` and `dropListing`. */
export const MARKET: Record<MarketId, Market> = Object.fromEntries(MARKETS.map((m) => [m.id, m]))
export const isMarketId = (v: unknown): v is MarketId => typeof v === 'string' && Object.hasOwn(MARKET, v)
export const getMarket = (id: MarketId): Market | undefined => (isMarketId(id) ? MARKET[id] : undefined)

// Custom markets: paper commodities listed by the person using this browser, saved in this browser.

export interface Listing { ticker: string; name: string; price: number; supply: number; unit: string; listedAt: number }
export interface ListingDraft { name: string; ticker: string; price: string; supply: string; unit: string }
export type ListingErrors = Partial<Record<keyof ListingDraft | 'form', string>>

export const LISTINGS_KEY = 'inkmex.custom-markets.v1'
/** Each listing keeps up to a day of one-minute candles, so the number is capped to leave room for the account. */
export const MAX_LISTINGS = 40
const MIN_PRICE = 0.000001
const MAX_PRICE = 1e9
const MAX_SUPPLY = 1e15
const LOCAL = 'local:'

export const isLocal = (coin: string) => coin.startsWith(LOCAL)
export const isTicker = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9]{2,8}$/.test(v)
const tidy = (v: string) => v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()
/** Accepts 1234.5, .5, 1,234.5 and $1,234.5. Anything else, such as 1,5 or 0x10, is NaN. */
export function parseAmount(v: string): number {
  const s = v.trim().replace(/^\$\s*/, '')
  return /^(\d+|\d{1,3}(,\d{3})+)?(\.\d*)?(e[+-]?\d+)?$/i.test(s) && /^[\d,]*\.?\d/.test(s) ? Number(s.replace(/,/g, '')) : NaN
}

/** Full contract near $50,000 notional: 50,000 / price rounded down to 1, 2, 2.5 or 5 times a power of ten, 1 unit at least. */
export function fullContract(price: number): number {
  const raw = 50_000 / price
  if (!(raw > 1)) return 1
  const power = Math.floor(Math.log10(raw) + 1e-9)
  const step = [5, 2.5, 2, 1].find((x) => Number(`${x}e${power}`) <= raw * (1 + 1e-9)) ?? 1
  return Number(`${step}e${power}`)
}
export const decimalsFor = (price: number) => (price < 0.01 ? 6 : price < 1 ? 4 : price < 100 ? 3 : 2)

const toMarket = (l: Listing): Market => ({
  id: l.ticker, name: l.name, tile: l.ticker.slice(0, 2), group: 'Custom', venue: 'INKMEX', coin: LOCAL + l.ticker,
  unit: l.unit, units: fullContract(l.price), decimals: decimalsFor(l.price), aliases: `custom local paper listing ${l.unit}`, listing: l,
})

/** A market as its trades saw it, for history rows whose listing has since been removed or replaced. */
export function marketOf(t: { market: MarketId; listed?: { name: string; unit: string; decimals: number } }): Market {
  const m = getMarket(t.market)
  if (m && !t.listed) return m
  const l = t.listed ?? { name: t.market, unit: 'unit', decimals: 2 }
  return { id: t.market, tile: t.market.slice(0, 2), group: 'Custom', venue: 'INKMEX', coin: LOCAL + t.market, units: 1, aliases: '', ...l }
}

/** Checks a form draft, or a saved listing turned back into one. */
export function checkListing(d: ListingDraft, taken: (ticker: string) => string | undefined): { errors: ListingErrors } | { listing: Omit<Listing, 'listedAt'> } {
  const errors: ListingErrors = {}
  const name = tidy(d.name)
  const ticker = d.ticker.trim()
  const unit = tidy(d.unit) || 'unit'
  const price = parseAmount(d.price)
  const supply = parseAmount(d.supply)
  if (name.length < 2 || name.length > 40) errors.name = 'Enter a name of 2 to 40 characters.'
  const other = isTicker(ticker) ? taken(ticker) : undefined
  if (!isTicker(ticker)) errors.ticker = 'Use 2 to 8 uppercase letters or numbers.'
  else if (other) errors.ticker = `${ticker} is already the ticker of ${other}. Choose another.`
  if (!(price > 0)) errors.price = 'Enter a price above zero, such as 12.50.'
  else if (price < MIN_PRICE || price > MAX_PRICE) errors.price = 'Enter a price from $0.000001 to $1,000,000,000.'
  if (!(supply > 0)) errors.supply = 'Enter a supply above zero, such as 1,000,000.'
  else if (supply > MAX_SUPPLY) errors.supply = 'Enter a supply of 1,000,000,000,000,000 or less.'
  if (unit.length > 12) errors.unit = 'Use 12 characters or fewer.'
  return Object.keys(errors).length ? { errors } : { listing: { name, ticker, price, supply, unit } }
}

/** Who already uses a ticker. $INKCU is a real token shown across the site, so its ticker is taken too. */
export const tickerOwner = (ticker: string) => getMarket(ticker)?.name ?? (ticker === 'INKCU' ? 'the $INKCU token' : undefined)

/** Saved data may be old, edited or damaged, so each listing passes the same checks as the form. */
export function parseListings(raw: unknown): Listing[] {
  const out: Listing[] = []
  const builtIn = (t: string) => MARKETS.find((m) => m.id === t)?.name ?? out.find((l) => l.ticker === t)?.name ?? (t === 'INKCU' ? 'the $INKCU token' : undefined)
  for (const r of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_LISTINGS) break
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || typeof r.ticker !== 'string' || typeof r.price !== 'number' || typeof r.supply !== 'number') continue
    const c = checkListing({ name: r.name, ticker: r.ticker, price: String(r.price), supply: String(r.supply), unit: typeof r.unit === 'string' ? r.unit : '' }, builtIn)
    if ('listing' in c) out.push({ ...c.listing, listedAt: Number.isFinite(r.listedAt) && r.listedAt > 0 && r.listedAt <= Date.now() + 60_000 ? r.listedAt : Date.now() })
  }
  return out
}

/** Built-in markets, then custom ones in the order they were listed. */
export const allMarkets = createStore<Market[]>(MARKETS)
type Leaving = (ids: MarketId[]) => void
const leaving = new Set<Leaving>()
/** Runs just before custom markets leave, while they can still be looked up. */
export const onDelist = (fn: Leaving) => {
  leaving.add(fn)
  return () => void leaving.delete(fn)
}

const same = (a: Listing | undefined, b: Listing) => !!a && a.listedAt === b.listedAt && a.name === b.name && a.price === b.price && a.supply === b.supply && a.unit === b.unit
function register(listings: Listing[]) {
  const before = allMarkets.get().filter((m) => m.listing)
  const gone = before.filter((m) => !listings.some((l) => l.ticker === m.id && same(m.listing, l))).map((m) => m.id)
  if (!gone.length && listings.length === before.length) return
  if (gone.length) leaving.forEach((fn) => fn(gone))
  for (const id of gone) delete MARKET[id]
  // Markets that stay keep their object, so nothing that depends on one restarts.
  allMarkets.set([...MARKETS, ...listings.map((l) => (MARKET[l.ticker] ??= toMarket(l)))])
}

const raw = () => {
  try {
    return localStorage.getItem(LISTINGS_KEY)
  } catch {
    return null
  }
}
let lastRaw = raw()
/** Picks up listings another tab added or removed. Costs one string comparison when nothing changed. */
export function syncListings() {
  const now = raw()
  if (now === lastRaw) return
  lastRaw = now
  register(parseListings(readJson(LISTINGS_KEY)))
}
function save(listings: Listing[]): boolean {
  if (!writeJson(LISTINGS_KEY, listings)) return false
  lastRaw = raw()
  register(listings)
  return true
}
register(parseListings(readJson(LISTINGS_KEY)))

const listed = () => allMarkets.get().flatMap((m) => (m.listing ? [m.listing] : []))
export function addListing(d: ListingDraft): { errors: ListingErrors } | { market: Market } {
  syncListings()
  const c = checkListing(d, tickerOwner)
  if ('errors' in c) return c
  const all = listed()
  if (all.length >= MAX_LISTINGS) return { errors: { form: `This browser already holds ${MAX_LISTINGS} listings. Remove one to add another.` } }
  if (!save([...all, { ...c.listing, listedAt: Date.now() }])) return { errors: { form: 'This browser did not save the listing. Turn off private browsing or free up storage, then launch it again.' } }
  return { market: MARKET[c.listing.ticker] }
}
/** Removes the listing itself. `removeListing` in account.ts checks for open positions first. */
export const dropListing = (id: MarketId) => save(listed().filter((l) => l.ticker !== id))

export type SizeId = 'full' | 'mini' | 'micro'
export const SIZES: { id: SizeId; name: string; mult: number }[] = [
  { id: 'full', name: 'Full', mult: 1 },
  { id: 'mini', name: 'Mini', mult: 0.1 },
  { id: 'micro', name: 'Micro', mult: 0.01 },
]
export const sizeName = (id: SizeId) => SIZES.find((s) => s.id === id)!.name
export const contractUnits = (m: Market, size: SizeId) => Math.round(m.units * SIZES.find((s) => s.id === size)!.mult * 1e6) / 1e6

export const LEVERAGES = [1, 2, 5, 10] as const
export type Leverage = (typeof LEVERAGES)[number]
