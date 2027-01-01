import { useState } from 'react'
import { MARKET, allMarkets, type MarketId } from '../config/markets'
import { account } from '../lib/account'
import { summarize } from '../lib/engine'
import { quotes } from '../lib/feed'
import { ago, num, signedPct, tokenUsd, usd } from '../lib/format'
import { USD_OLD_MS, ink, usdReadAt } from '../lib/ink'
import { useStore } from '../lib/store'
import { dialog, openOnClick, useNow } from '../lib/ui'
import { Flash, Icon, Mark, MarketPrice, Modal, Signed, SourceNote, changeOf, useLive, useQuote } from './bits'

export const NAV = [
  { id: 'trade', label: 'Trade' },
  { id: 'markets', label: 'Markets' },
  { id: 'inkcu', label: '$INKCU' },
  { id: 'how', label: 'How it works' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'list', label: 'List a commodity' },
]

export function useAccount() {
  const a = useStore(account, (s) => s)
  const q = useStore(quotes, (s) => s)
  const prices = Object.fromEntries(Object.entries(q).map(([id, v]) => [id, v!.price]))
  return { a, prices, sum: summarize(a, prices) }
}

function Equity() {
  const { sum } = useAccount()
  return (
    <a className="equity" href="#positions" title="Go to your positions">
      <span className="equity-label">Paper equity</span>
      <Flash value={Math.round(sum.equity)}>{usd(sum.equity)}</Flash>
    </a>
  )
}

export function Header({ active }: { active: string }) {
  return (
    <header className="top">
      <div className="top-in wrap">
        <a className="brand" href="#trade" aria-label="INKMEX, go to trading"><Mark />INKMEX</a>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => <a key={n.id} href={`#${n.id}`} aria-current={active === n.id ? (n.id === 'leaderboard' || n.id === 'list' ? 'page' : 'location') : undefined}>{n.label}</a>)}
        </nav>
        <Equity />
        <button type="button" className="btn btn-icon btn-quiet only-wide" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => dialog.set({ kind: 'help' })}><Icon name="keyboard" /></button>
        <button type="button" className="btn btn-icon btn-quiet only-narrow" aria-label="Open menu" aria-haspopup="dialog" onClick={() => dialog.set({ kind: 'menu' })}><Icon name="menu" /></button>
      </div>
    </header>
  )
}

export function Menu({ active }: { active: string }) {
  const close = () => dialog.set(null)
  return (
    <Modal title="Menu" onClose={close} className="modal-menu">
      <nav aria-label="Menu">
        <ul className="menu-list">
          {[...NAV, { id: 'verify', label: 'Check it yourself' }, { id: 'faq', label: 'Questions' }, { id: 'risks', label: 'What can go wrong' }].map((n) => (
            <li key={n.id}><a href={`#${n.id}`} aria-current={active === n.id ? 'true' : undefined} onClick={close}>{n.label}<Icon name="right" /></a></li>
          ))}
        </ul>
      </nav>
      <button type="button" className="btn btn-wide menu-keys" onClick={() => dialog.set({ kind: 'help' })}>Show keyboard shortcuts</button>
    </Modal>
  )
}

/** One market on the tape: its 24h change while live, the time of its price once it is not, and any source but the usual. */
function TapeItem({ id, copy }: { id: MarketId; copy?: boolean }) {
  const q = useQuote(id)
  const live = useLive(q)
  const ch = changeOf(q)
  return (
    <a href="#trade" tabIndex={copy ? -1 : undefined} onClick={openOnClick(id)}>
      <span>{MARKET[id].name}</span>
      <MarketPrice id={id} />
      {live && ch ? <Signed value={ch.pct}>{signedPct(ch.pct)}<span className="sr"> in 24h</span></Signed> : null}<SourceNote id={id} />
    </a>
  )
}

function TapeRow({ copy }: { copy?: boolean }) {
  const s = useStore(ink, (v) => v)
  const markets = useStore(allMarkets, (v) => v)
  const now = useNow(5000)
  const usdAt = usdReadAt(s)
  return (
    <div className="tape-row" aria-hidden={copy || undefined}>
      {markets.map((m) => <TapeItem key={m.id} id={m.id} copy={copy} />)}
      <a href="#inkcu" tabIndex={copy ? -1 : undefined}>
        <span>$INKCU</span>
        <span className="num">{s.usd ? tokenUsd(s.usd) : !s.usdTried ? 'Loading' : 'Unavailable'}</span>
        {s.usd !== null && now - usdAt > USD_OLD_MS ? <span className="muted">read {ago(usdAt, now)}</span> : s.block && now - s.at <= USD_OLD_MS ? <span className="muted num">Ink block {num(s.block)}</span> : null}
      </a>
    </div>
  )
}

/** The ticker tape. It stops on hover, on keyboard focus, on request, and under reduced motion. */
export function Tape() {
  const [paused, set] = useState(false)
  return (
    <section className="tape" data-paused={paused} aria-label="Ticker tape">
      <div className="tape-view">
        <div className="tape-move"><TapeRow /><TapeRow copy /></div>
      </div>
      <button type="button" className="tape-stop" aria-label={paused ? 'Play the ticker tape' : 'Pause the ticker tape'} onClick={() => set(!paused)}><Icon name={paused ? 'play' : 'pause'} size={12} /></button>
    </section>
  )
}
