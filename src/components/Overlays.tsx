import { useEffect, useId, useState } from 'react'
import { allMarkets, getMarket, type Market, type MarketId } from '../config/markets'
import { removeListing, resetAccount, saved } from '../lib/account'
import { signedPct, usd } from '../lib/format'
import { useStore } from '../lib/store'
import { dialog, dismiss, selectMarket, setShortcuts, shortcutsOn, toast, toasts } from '../lib/ui'
import { Icon, MarketPrice, Modal, Signed, SourceNote, Tile, changeOf, useQuote } from './bits'
import { Menu, useAccount } from './Header'
import { Manage } from './Positions'
import { Review } from './Ticket'

const close = () => dialog.set(null)

function Option({ id, m, on, pick }: { id: string; m: Market; on: boolean; pick: () => void }) {
  const ch = changeOf(useQuote(m.id))
  return (
    <li id={id} role="option" aria-selected={on} onMouseDown={(e) => e.preventDefault()} onClick={pick}>
      <Tile market={m} /><span className="picker-name"><b>{m.name}</b><small>{m.id}, {m.group}</small></span>
      <span className="opt-num"><MarketPrice id={m.id} />{ch ? <Signed value={ch.pct}>{signedPct(ch.pct)}</Signed> : null}<SourceNote id={m.id} /></span>
    </li>
  )
}

function Search() {
  const [text, set] = useState('')
  const [at, move] = useState(0)
  const id = useId()
  const words = text.toLowerCase().trim().split(/\s+/)
  const markets = useStore(allMarkets, (v) => v)
  const hits = markets.filter((m) => words.every((w) => `${m.name} ${m.id} ${m.aliases}`.toLowerCase().includes(w)))
  useEffect(() => {
    document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [at, id])
  const pick = (i: number) => {
    if (!hits[i]) return
    selectMarket(hits[i].id)
    close()
  }
  return (
    <Modal title="Search markets" hideTitle onClose={close} className="modal-search">
      <div className="search">
        <Icon name="search" />
        <input data-autofocus role="combobox" aria-label="Search markets" aria-expanded="true" aria-controls={id} aria-activedescendant={hits[at] ? `${id}-${at}` : undefined} aria-autocomplete="list" autoComplete="off" placeholder="Gold, CL, natural gas" value={text}
          onChange={(e) => { set(e.target.value); move(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              move((at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              pick(at)
            }
          }} />
        <button type="button" className="btn btn-icon btn-quiet" aria-label="Close search" onClick={close}><Icon name="close" /></button>
      </div>
      <ul id={id} role="listbox" aria-label="Markets">
        {hits.map((m, i) => <Option key={m.id} id={`${id}-${i}`} m={m} on={i === at} pick={() => pick(i)} />)}
      </ul>
      {hits.length ? null : <div className="empty"><p className="strong">No market matches “{text}”</p><button type="button" className="btn" onClick={() => set('')}>Show all markets</button></div>}
    </Modal>
  )
}

const KEYS: [string, string[]][] = [
  ['Search markets', ['/']],
  ['Previous or next market', [',', '.']],
  ['Go long', ['L']],
  ['Go short', ['S']],
  ['Leverage 1x, 2x, 5x, 10x', ['1', '2', '5', '0']],
  ['More or fewer contracts', ['+', '−']],
  ['Next chart range', ['T']],
  ['Review the order, then confirm it', ['Enter']],
  ['Cancel or close a dialog', ['Esc']],
  ['Go to positions', ['P']],
  ['Show this panel', ['?']],
]

function Help() {
  const on = useStore(shortcutsOn, (v) => v)
  return (
    <Modal title="Keyboard shortcuts" onClose={close}>
      <dl className="keys">{KEYS.map(([what, keys]) => <div key={what}><dt>{what}</dt><dd>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>)}</dl>
      <label className="check"><input type="checkbox" checked={on} onChange={(e) => setShortcuts(e.target.checked)} /><span>Use keyboard shortcuts</span></label>
      <p className="muted small">Shortcuts never run while you type in a field. Esc always closes a dialog.</p>
    </Modal>
  )
}

function Reset() {
  const { a, sum } = useAccount()
  return (
    <Modal title="Reset your paper account?" onClose={close}>
      <p>Your equity of {usd(sum.equity)} returns to $100,000.{a.positions.length ? ' Open positions are dropped.' : ''} The trade history is deleted.{a.trades.length || a.positions.length ? ` Your return of ${signedPct(sum.ret)} stays on the leaderboard.` : ''} This cannot be undone.</p>
      <div className="modal-actions">
        <button type="button" className="btn" data-autofocus onClick={close}>Keep account</button>
        <button type="button" className="btn btn-danger" onClick={() => { resetAccount(); close(); toast({ title: 'Account reset', body: 'You have $100,000 in play money again.' }) }}>Reset account</button>
      </div>
    </Modal>
  )
}

function Delist({ id }: { id: MarketId }) {
  const [name] = useState(() => getMarket(id)?.name ?? id)
  const [error, setError] = useState('')
  const remove = () => {
    const r = removeListing(id)
    if ('error' in r) return setError(r.error)
    close()
    toast({ title: `Removed: ${r.name}`, body: 'The market and its price data are deleted from this browser.' })
  }
  return (
    <Modal title={`Remove ${name}?`} onClose={close}>
      <p>The market and its recorded prices are deleted from this browser. Trades you already closed stay in your history. This cannot be undone.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn" data-autofocus onClick={close}>Keep market</button>
        <button type="button" className="btn btn-danger" onClick={remove}>Remove market</button>
      </div>
    </Modal>
  )
}

export function Overlays({ active }: { active: string }) {
  const d = useStore(dialog, (v) => v)
  switch (d?.kind) {
    case 'search': return <Search />
    case 'help': return <Help />
    case 'review': return <Review />
    case 'reset': return <Reset />
    case 'menu': return <Menu active={active} />
    case 'manage': return <Manage id={d.id} />
    case 'delist': return <Delist id={d.id} />
    default: return null
  }
}

export function Toasts() {
  const all = useStore(toasts, (v) => v)
  const ok = useStore(saved, (v) => v)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {ok ? null : <div className="toast"><div><b>This browser is not saving your account</b><p>It will be gone when you close the tab. Turn off private browsing or free up storage.</p></div></div>}
      {all.map((t) => (
        <div key={t.id} className="toast">
          <div><b>{t.title}</b>{t.body ? <p>{t.body}</p> : null}</div>
          <button type="button" className="btn btn-icon btn-quiet" aria-label="Dismiss" onClick={() => dismiss(t.id)}><Icon name="close" /></button>
        </div>
      ))}
    </div>
  )
}
