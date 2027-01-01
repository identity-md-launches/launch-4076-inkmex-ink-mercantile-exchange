import { useEffect, useRef, useState } from 'react'
import { allMarkets, type Group, type Market } from '../config/markets'
import type { Candle } from '../lib/engine'
import { fetchCandles } from '../lib/feed'
import { amount, capUsd, compactUsd, num } from '../lib/format'
import { useStore } from '../lib/store'
import { openOnClick } from '../lib/ui'
import { Change, Freshness, MarketPrice, Skeleton, SourceNote, Tile, useQuote } from './bits'

/** At most 96 closes, so a full day of minutes stays a light drawing. */
const thin = (rows: Candle[]) => {
  const step = Math.ceil(rows.length / 96)
  return step > 1 ? rows.filter((_, i) => (rows.length - 1 - i) % step === 0) : rows
}

/** Closes of the past 24 hours: hourly from Hyperliquid, or as recorded in this browser. */
function Spark({ rows }: { rows: Candle[] | null | undefined }) {
  if (rows === undefined) return <Skeleton w="96px" />
  if (!rows || rows.length < 2) return <span className="muted">No history</span>
  const c = thin(rows).map((r) => r.c)
  const lo = Math.min(...c)
  const span = Math.max(...c) - lo || 1
  const d = c.map((v, i) => `${i ? 'L' : 'M'}${((i / (c.length - 1)) * 94 + 1).toFixed(1)} ${(23 - ((v - lo) / span) * 22).toFixed(1)}`).join('')
  return <svg className="spark" width="96" height="24" viewBox="0 0 96 24" aria-hidden="true"><path d={d} /></svg>
}

function Row({ m, rows }: { m: Market; rows: Candle[] | null | undefined }) {
  const q = useQuote(m.id)
  const cap = m.listing && q ? capUsd(q.price * m.listing.supply) : null
  // A simulated price moves between two readings of its candles, so it counts towards its own range.
  const now = m.listing && q ? [q.price] : []
  return (
    <tr>
      <th scope="row">
        <a className="rowlink rowlink-all" href="#trade" onClick={openOnClick(m.id)}>
          <Tile market={m} />
          <span><b>{m.name}</b><small>{m.id}, $ per {m.unit}</small>{cap ? <small className="board-cap">Implied cap {cap}</small> : null}</span>
        </a>
      </th>
      <td className="board-last"><MarketPrice id={m.id} /><small className="only-small"><Change id={m.id} short /></small><SourceNote id={m.id} className="board-time" /></td>
      <td className="hide-s"><Change id={m.id} abs /></td>
      <td className="hide-s"><Change id={m.id} /></td>
      <td className="num hide-m">{rows === undefined ? <Skeleton w="14ch" /> : rows?.length ? `${num(Math.min(...now, ...rows.map((r) => r.l)), m.decimals)} to ${num(Math.max(...now, ...rows.map((r) => r.h)), m.decimals)}` : 'Unavailable'}</td>
      <td className="num hide-m">{cap ? <>{cap} <span className="muted">cap</span></> : q?.volume ? compactUsd(q.volume) : <span className="muted">Unavailable</span>}</td>
      <td className="num hide-l">{amount(m.units)} {m.unit}</td>
      <td className="board-spark"><Spark rows={rows} /></td>
      <td className="hide-m"><Freshness id={m.id} /></td>
    </tr>
  )
}

const GROUPS: [Group, string][] = [['Metals', 'Metals'], ['Energy', 'Energy'], ['Custom', 'Custom paper listings (local)']]

export function Board() {
  const markets = useStore(allMarkets, (v) => v)
  const ref = useRef<HTMLElement>(null)
  const [hist, set] = useState<Record<string, Candle[] | null>>({})
  useEffect(() => {
    let off = false
    const load = (custom: boolean) => markets.filter((m) => !!m.listing === custom).forEach((m) => fetchCandles(m.coin, custom ? '1m' : '1h', Date.now() - 86_400_000).catch(() => null).then((rows) => !off && set((h) => ({ ...h, [m.id]: rows ?? h[m.id] ?? null }))))
    let timer = 0
    let own = 0
    const io = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return
      io.disconnect()
      load(false)
      load(true)
      timer = window.setInterval(load, 600_000, false)
      own = window.setInterval(load, 6_000, true)
    }, { rootMargin: '400px' })
    io.observe(ref.current!)
    return () => {
      off = true
      io.disconnect()
      clearInterval(timer)
      clearInterval(own)
    }
  }, [markets])
  return (
    <section id="markets" ref={ref} className="wrap section" aria-labelledby="markets-title">
      <div className="head">
        <h2 id="markets-title">The quote board</h2>
        <p>Eight COMEX and NYMEX style contracts. Prices come from Hyperliquid’s XYZ markets, which follow the futures and trade day and night. Commodities you list yourself have simulated prices and stay in this browser.</p>
      </div>
      <div className="panel">
        <table className="data board">
          <caption className="sr">Live quotes. Choose a market to trade it.</caption>
          <thead>
            <tr><th scope="col">Contract</th><th scope="col">Last</th><th scope="col" className="hide-s">Change</th><th scope="col" className="hide-s">Change %</th><th scope="col" className="hide-m">24h range</th><th scope="col" className="hide-m">24h vol / cap</th><th scope="col" className="hide-l">Full contract</th><th scope="col" className="board-spark">Past 24h</th><th scope="col" className="hide-m">Feed</th></tr>
          </thead>
          {GROUPS.map(([g, label]) => {
            const rows = markets.filter((m) => m.group === g)
            return rows.length ? (
              <tbody key={g}>
                <tr className="group"><th scope="rowgroup" colSpan={9}>{label}</th></tr>
                {rows.map((m) => <Row key={m.id} m={m} rows={hist[m.id]} />)}
              </tbody>
            ) : null
          })}
        </table>
      </div>
    </section>
  )
}
