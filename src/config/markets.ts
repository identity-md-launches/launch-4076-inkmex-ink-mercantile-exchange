export type MarketId = 'GC' | 'SI' | 'HG' | 'PL' | 'PA' | 'CL' | 'NG' | 'BZ'
export type Group = 'Metals' | 'Energy'

export interface Market {
  id: MarketId
  name: string
  /** Mark on the tile: element symbol for metals, contract code for energy. */
  tile: string
  atomic?: number
  group: Group
  venue: 'COMEX' | 'NYMEX'
  /** Perpetual market on Hyperliquid (XYZ dex) that supplies price, candles and order book. */
  coin: string
  unit: string
  /** Units in one full-size contract. */
  units: number
  decimals: number
  /** gold-api.com symbol used as a second opinion. Never used to fill orders. Copper has none: its spot quote is about 10% away from the futures. */
  spot?: string
  aliases: string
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

export const MARKET: Record<MarketId, Market> = Object.fromEntries(MARKETS.map((m) => [m.id, m])) as Record<MarketId, Market>
export const isMarketId = (v: unknown): v is MarketId => typeof v === 'string' && Object.hasOwn(MARKET, v)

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
