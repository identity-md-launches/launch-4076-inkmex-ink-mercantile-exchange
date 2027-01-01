import { Suspense, lazy, useEffect } from 'react'
import { MARKET } from '../config/markets'
import { book, connection, fetchSpot, spot, watchBook } from '../lib/feed'
import { compactUsd, num, qty, signedPct, timeUtc } from '../lib/format'
import { useStore } from '../lib/store'
import { dialog, patchTicket, sheet, ticket, useMedia, useNow } from '../lib/ui'
import { ChartSkeleton, Freshness, Icon, MarketPrice, Modal, Signed, Skeleton, Tile, changeOf, useQuote } from './bits'
import { Ticket } from './Ticket'

const Chart = lazy(() => import('./Chart'))

function Toolbar() {
  const m = MARKET[useStore(ticket, (t) => t.market)]
  const q = useQuote(m.id)
  const ch = changeOf(q)
  const s = useStore(spot, (v) => v[m.id])
  const now = useNow()
  useEffect(() => {
    fetchSpot(m)
    const t = setInterval(() => fetchSpot(m), 60_000)
    return () => clearInterval(t)
  }, [m])
  return (
    <div className="bar">
      <button type="button" className="picker" aria-haspopup="dialog" title="Search markets (/)" onClick={() => dialog.set({ kind: 'search' })}>
        <Tile market={m} />
        <span className="picker-name"><b>{m.name}</b><small>{m.id}, {m.venue} style</small></span>
        <Icon name="chevron" />
        <span className="sr">Change market</span>
      </button>
      <div className="bar-price">
        <MarketPrice id={m.id} className="bar-num" />
        <span className="bar-sub">{ch ? <Signed value={ch.pct}>{signedPct(ch.pct)} <span className="bar-24">24h</span></Signed> : null}<Freshness id={m.id} /></span>
      </div>
      <dl className="bar-stats">
        <div><dt>Index price</dt><dd className="num">{q?.oracle ? num(q.oracle, m.decimals) : 'Unavailable'}</dd></div>
        <div><dt>24h volume</dt><dd className="num">{q?.volume ? compactUsd(q.volume) : 'Unavailable'}</dd></div>
        {m.spot ? <div><dt>Spot check, gold-api.com</dt><dd className="num">{s ? <>{num(s.price, m.decimals)}{now - s.at > 180_000 ? <span className="muted"> {timeUtc(s.at)}</span> : null}</> : 'Unavailable'}</dd></div> : null}
      </dl>
    </div>
  )
}

function Depth() {
  const m = MARKET[useStore(ticket, (t) => t.market)]
  const raw = useStore(book, (v) => v)
  const conn = useStore(connection, (v) => v)
  const now = useNow()
  useEffect(() => watchBook(m.coin), [m.coin])
  const b = raw && raw.coin === m.coin && now - raw.at < 30_000 ? raw : null
  const max = b ? Math.max(...b.bids.map((l) => l[1]), ...b.asks.map((l) => l[1])) : 1
  const rows = (side: 'bids' | 'asks') => Array.from({ length: 8 }, (_, i) => {
    const l = b?.[side][i]
    return (
      <tr key={i} data-row={i}>
        <td className="num">{l ? num(l[0], m.decimals) : b ? '' : <Skeleton w="7ch" />}</td>
        <td className="num">{l ? qty(l[1]) : ''}{l ? <i style={{ transform: `scaleX(${l[1] / max})` }} /> : null}</td>
      </tr>
    )
  })
  const spread = b?.bids[0] && b.asks[0] ? b.asks[0][0] - b.bids[0][0] : null
  return (
    <section className="depth" aria-label={`Order book, ${m.name}`}>
      <header><h3>Order book</h3><span className="muted">{b ? 'Hyperliquid, live' : 'Hyperliquid'}</span></header>
      {!b && conn !== 'connecting' && conn !== 'stream' ? <p className="empty-line">The order book needs the live stream. It returns when the stream reconnects.</p> : (
        <div className="depth-in">
          <table className="asks"><caption className="sr">Asks</caption><thead><tr><th scope="col">Ask</th><th scope="col">Size, {m.unit}</th></tr></thead><tbody>{rows('asks')}</tbody></table>
          <p className="spread"><span>Spread</span><span className="num">{spread !== null ? num(spread, m.decimals) : ''}</span></p>
          <table className="bids"><caption className="sr">Bids</caption><thead><tr><th scope="col">Bid</th><th scope="col">Size, {m.unit}</th></tr></thead><tbody>{rows('bids')}</tbody></table>
        </div>
      )}
    </section>
  )
}

export const NARROW = '(max-width: 53.6875rem)'

export function Terminal() {
  const narrow = useMedia(NARROW)
  const open = useStore(sheet, (v) => v)
  const m = MARKET[useStore(ticket, (t) => t.market)]
  const go = (side: 'long' | 'short') => {
    patchTicket({ side })
    sheet.set(true)
  }
  return (
    <section id="trade" className="wrap" aria-labelledby="trade-title">
      <h2 id="trade-title" className="sr">Trading terminal</h2>
      <div className="terminal panel">
        <Toolbar />
        <Suspense fallback={<div className="chart"><div className="chart-bar" /><div className="chart-box"><ChartSkeleton /></div><p className="chart-note" /></div>}><Chart /></Suspense>
        <Depth />
        {narrow ? null : <aside className="ticket-side" aria-label="Order ticket"><Ticket /></aside>}
      </div>
      {narrow ? (
        <div className="dock">
          <button type="button" className="btn" aria-haspopup="dialog" onClick={() => go('short')}><Icon name="down" />Go short</button>
          <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={() => go('long')}><Icon name="up" />Go long</button>
        </div>
      ) : null}
      {narrow && open ? (
        <Modal title={m.name} className="modal-sheet" onClose={() => sheet.set(false)}>
          <p className="sheet-price"><MarketPrice id={m.id} /><Freshness id={m.id} /></p>
          <Ticket />
        </Modal>
      ) : null}
    </section>
  )
}
