import { MARKET, type MarketId } from '../config/markets'
import { ago, compactUsd, num, tokenUsd } from '../lib/format'
import { ink } from '../lib/ink'
import { useStore } from '../lib/store'
import { selectMarket, useNow } from '../lib/ui'
import { MarketPrice, PriceLine, Skeleton } from './bits'

function LiveCell({ id }: { id: MarketId }) {
  return (
    <li>
      <a href="#trade" onClick={() => selectMarket(id)}>
        <span className="live-name">{MARKET[id].name}</span>
        <MarketPrice id={id} className="live-num" />
        <span className="live-sub"><PriceLine id={id} /></span>
      </a>
    </li>
  )
}

/** "read from Ink just now", or the real age of the reading. Pass `at` when a figure also depends on an older one. */
export function InkAge({ sentence, at }: { sentence?: boolean; at?: number }) {
  const s = useStore(ink, (v) => v)
  const now = useNow(5000)
  if (s.status === 'loading') return <span className="fresh">Reading from Ink</span>
  if (!s.at) return <span className="fresh">Ink could not be read</span>
  return <span className="fresh"><i className="dot" />{sentence ? 'Read' : 'read'} from Ink {ago(at ?? s.at, now)}{sentence ? '.' : ''}</span>
}

function InkCells() {
  const s = useStore(ink, (v) => v)
  const now = useNow(5000)
  // The dollar figures are only as fresh as the older of the two reads behind them.
  const usdAt = s.usd ? Math.min(s.at, s.usdAt) : s.at
  const value = (v: string | null, pending = s.status === 'loading') => (v ? <span className="live-num num">{v}</span> : pending ? <Skeleton w="9ch" className="live-num" /> : <span className="live-num muted">Unavailable</span>)
  return (
    <>
      <li>
        <a href="#inkcu">
          <span className="live-name">$INKCU</span>
          {value(s.usd ? tokenUsd(s.usd) : null, !s.usdTried)}
          <span className="live-sub"><InkAge at={usdAt} /></span>
        </a>
      </li>
      <li className="live-extra">
        <a href="#inkcu">
          <span className="live-name">$INKCU value</span>
          {value(s.usd && s.supply ? compactUsd(s.usd * s.supply) : null, !s.usdTried)}
          <span className="live-sub">price × supply{s.usd && s.supply ? `, read ${ago(usdAt, now)}` : ''}</span>
        </a>
      </li>
      <li className="live-extra">
        <a href="#verify">
          <span className="live-name">Ink block</span>
          {value(s.block ? num(s.block) : null)}
          <span className="live-sub">{s.at ? <span className="fresh">read {ago(s.at, now)}</span> : null}</span>
        </a>
      </li>
    </>
  )
}

export function Hero() {
  return (
    <section className="hero wrap" aria-labelledby="hero-title">
      <h1 id="hero-title">Real prices. <em>Play money.</em></h1>
      <p>Go long or short on commodities with $100,000 in play money.</p>
      <ul className="live" aria-label="Live numbers">
        <LiveCell id="GC" />
        <LiveCell id="HG" />
        <LiveCell id="CL" />
        <InkCells />
      </ul>
    </section>
  )
}
