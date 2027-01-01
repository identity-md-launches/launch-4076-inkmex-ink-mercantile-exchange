import { useEffect, useRef, useState } from 'react'
import { MARKETS, type Group, type Market } from '../config/markets'
import type { Candle } from '../lib/engine'
import { fetchCandles } from '../lib/feed'
import { compactUsd, num, qty, signedPct } from '../lib/format'
import { selectMarket } from '../lib/ui'
import { Freshness, MarketPrice, Signed, Skeleton, StaleNote, Tile, changeOf, useQuote } from './bits'

/** 24 hours of real hourly closes. */
function Spark({ rows }: { rows: Candle[] | null | undefined }) {
  if (rows === undefined) return <Skeleton w="96px" />
  if (!rows || rows.length < 2) return <span className="muted">No history</span>
  const c = rows.map((r) => r.c)
  const lo = Math.min(...c)
  const span = Math.max(...c) - lo || 1
  const d = c.map((v, i) => `${i ? 'L' : 'M'}${((i / (c.length - 1)) * 94 + 1).toFixed(1)} ${(23 - ((v - lo) / span) * 22).toFixed(1)}`).join('')
  return <svg className="spark" width="96" height="24" viewBox="0 0 96 24" aria-hidden="true"><path d={d} /></svg>
}

function Row({ m, rows }: { m: Market; rows: Candle[] | null | undefined }) {
  const q = useQuote(m.id)
  const ch = changeOf(q)
  return (
    <tr>
      <th scope="row">
        <a className="rowlink rowlink-all" href="#trade" onClick={() => selectMarket(m.id)}>
          <Tile market={m} />
          <span><b>{m.name}</b><small>{m.id}, $ per {m.unit}</small></span>
        </a>
      </th>
      <td className="board-last"><MarketPrice id={m.id} /><small className="only-small">{ch ? <Signed value={ch.pct}>{signedPct(ch.pct)}</Signed> : null}</small><StaleNote id={m.id} className="board-time" /></td>
      <td className="hide-s">{ch ? <Signed value={ch.abs}>{ch.abs > 0 ? '+' : ''}{num(ch.abs, m.decimals)}</Signed> : <Skeleton w="6ch" />}</td>
      <td className="hide-s">{ch ? <Signed value={ch.pct}>{signedPct(ch.pct)}</Signed> : <Skeleton w="6ch" />}</td>
      <td className="num hide-m">{rows === undefined ? <Skeleton w="14ch" /> : rows?.length ? `${num(Math.min(...rows.map((r) => r.l)), m.decimals)} to ${num(Math.max(...rows.map((r) => r.h)), m.decimals)}` : 'Unavailable'}</td>
      <td className="num hide-m">{q?.volume ? compactUsd(q.volume) : <span className="muted">Unavailable</span>}</td>
      <td className="num hide-l">{qty(m.units)} {m.unit}</td>
      <td className="board-spark"><Spark rows={rows} /></td>
      <td className="hide-m"><Freshness id={m.id} /></td>
    </tr>
  )
}

export function Board() {
  const ref = useRef<HTMLElement>(null)
  const [hist, set] = useState<Record<string, Candle[] | null>>({})
  useEffect(() => {
    let off = false
    const load = () => MARKETS.forEach((m) => fetchCandles(m.coin, '1h', Date.now() - 86_400_000).catch(() => null).then((rows) => !off && set((h) => ({ ...h, [m.id]: rows ?? h[m.id] ?? null }))))
    let timer = 0
    const io = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return
      io.disconnect()
      load()
      timer = window.setInterval(load, 600_000)
    }, { rootMargin: '400px' })
    io.observe(ref.current!)
    return () => {
      off = true
      io.disconnect()
      clearInterval(timer)
    }
  }, [])
  return (
    <section id="markets" ref={ref} className="wrap section" aria-labelledby="markets-title">
      <div className="head">
        <h2 id="markets-title">The quote board</h2>
        <p>Eight COMEX and NYMEX style contracts. Prices come from Hyperliquid’s XYZ markets, which follow the futures and trade day and night.</p>
      </div>
      <div className="panel">
        <table className="data board">
          <caption className="sr">Live quotes. Choose a market to trade it.</caption>
          <thead>
            <tr><th scope="col">Contract</th><th scope="col">Last</th><th scope="col" className="hide-s">Change</th><th scope="col" className="hide-s">Change %</th><th scope="col" className="hide-m">24h range</th><th scope="col" className="hide-m">24h volume</th><th scope="col" className="hide-l">Full contract</th><th scope="col" className="board-spark">Past 24h</th><th scope="col" className="hide-m">Feed</th></tr>
          </thead>
          {(['Metals', 'Energy'] as Group[]).map((g) => (
            <tbody key={g}>
              <tr className="group"><th scope="rowgroup" colSpan={9}>{g}</th></tr>
              {MARKETS.filter((m) => m.group === g).map((m) => <Row key={m.id} m={m} rows={hist[m.id]} />)}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  )
}
