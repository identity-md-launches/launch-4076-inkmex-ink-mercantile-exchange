import { useEffect, useId, useRef, useState } from 'react'
import { MARKET, marketOf, sizeName } from '../config/markets'
import { account, closeAtMarket, livePrice, updateLevels } from '../lib/account'
import { cappedPnl, checkLevels, liquidationPrice, soundLevels, type CloseReason, type Position, type Trade } from '../lib/engine'
import { dateTimeUtc, num, plural, signedPct, signedUsd, usd } from '../lib/format'
import { useStore } from '../lib/store'
import { isLive, quotes } from '../lib/feed'
import { dialog, parseLevel, selectMarket, toast, useNow } from '../lib/ui'
import { Flash, Freshness, Modal, Segmented, Signed, Tile, useLive, useQuote } from './bits'
import { useAccount } from './Header'
import { Ladder, opened } from './Ticket'

const REASON: Record<CloseReason, string> = { manual: 'Closed by you', liquidation: 'Liquidated', 'stop-loss': 'Stop-loss', 'take-profit': 'Take-profit' }
const sideWord = (p: { side: string; leverage: number }) => `${p.side === 'long' ? 'Long' : 'Short'} ${p.leverage}x`
const sizeWords = (p: Position | Trade) => `${num(p.contracts)} ${sizeName(p.size).toLowerCase()}`

function PositionRow({ p }: { p: Position }) {
  const m = MARKET[p.market]
  const q = useQuote(p.market)
  const live = useLive(q)
  const pnl = q ? cappedPnl(p, q.price) : null
  const liq = liquidationPrice(p.side, p.entry, p.leverage)
  return (
    <tr data-new={opened.id === p.id || undefined}>
      <th scope="row"><button type="button" className="rowlink" onClick={() => selectMarket(p.market)} title={`Show ${m.name} on the chart`}><Tile market={m} /><span><b>{m.name}</b><small>{sideWord(p)}</small></span></button></th>
      <td data-label="Size" className="num">{sizeWords(p)}</td>
      <td data-label="Entry" className="num">{num(p.entry, m.decimals)}</td>
      <td data-label={live ? 'Price' : 'Last price'}>{q ? <Flash value={q.price}>{num(q.price, m.decimals)}</Flash> : 'Unavailable'}</td>
      <td data-label="Liquidation" className="num">{liq ? num(liq, m.decimals) : 'None'}</td>
      <td data-label="Stop / target" className="num">{p.stop ? num(p.stop, m.decimals) : 'None'} / {p.take ? num(p.take, m.decimals) : 'None'}</td>
      <td data-label="Margin" className="num">{usd(p.margin)}</td>
      <td data-label="Unrealized P&L">{pnl === null ? 'Unavailable' : <Signed value={pnl}>{signedUsd(pnl)} <small>{signedPct(pnl / p.margin)}</small></Signed>}</td>
      <td className="act"><button type="button" className="btn btn-small" aria-haspopup="dialog" onClick={() => dialog.set({ kind: 'manage', id: p.id })}>Manage<span className="sr"> {m.name} {p.side}</span></button></td>
    </tr>
  )
}

function History({ trades }: { trades: Trade[] }) {
  const [shown, show] = useState(10)
  if (!trades.length) return <Empty title="No closed trades yet" body="Trades appear here with their entry, exit and result once a position closes." />
  return (
    <>
      <table className="data stack">
        <caption className="sr">Trade history, newest first</caption>
        <thead><tr><th scope="col">Market</th><th scope="col">Size</th><th scope="col">Entry</th><th scope="col">Exit</th><th scope="col">Closed</th><th scope="col">How</th><th scope="col">Margin</th><th scope="col">Realized P&amp;L</th></tr></thead>
        <tbody>
          {trades.slice(0, shown).map((t) => {
            const m = marketOf(t)
            return (
              <tr key={t.id}>
                <th scope="row"><span className="rowlink"><Tile market={m} /><span><b>{m.name}</b><small>{sideWord(t)}</small></span></span></th>
                <td data-label="Size" className="num">{sizeWords(t)}</td>
                <td data-label="Entry" className="num">{num(t.entry, m.decimals)}</td>
                <td data-label="Exit" className="num">{num(t.exit, m.decimals)}</td>
                <td data-label="Closed" className="num">{dateTimeUtc(t.closedAt)}</td>
                <td data-label="How">{REASON[t.reason]}{t.replayed ? ', while away' : ''}</td>
                <td data-label="Margin" className="num">{usd(t.margin)}</td>
                <td data-label="Realized P&L"><Signed value={t.pnl}>{signedUsd(t.pnl)} <small>{t.margin ? signedPct(t.pnl / t.margin) : ''}</small></Signed></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {trades.length > shown ? <button type="button" className="btn btn-more" onClick={() => show(shown + 20)}>Show {num(Math.min(20, trades.length - shown))} more trades</button> : null}
    </>
  )
}

const Empty = ({ title, body }: { title: string; body: string }) => (
  <div className="empty"><p className="strong">{title}</p><p className="muted">{body}</p></div>
)

export function Positions() {
  const { a, sum } = useAccount()
  const now = useNow(5000)
  const held = a.positions.map((p) => quotes.get()[p.market])
  const old = held.some((q) => !isLive(q, now))
  const oldest = Math.min(...held.flatMap((q) => (q ? [q.at] : [])))
  const [tab, setTab] = useState<'open' | 'history'>('open')
  const tabs = useRef<HTMLDivElement>(null)
  const id = useId()
  const pick = (t: 'open' | 'history') => {
    setTab(t)
    tabs.current?.querySelector<HTMLElement>(`[data-tab="${t}"]`)?.focus()
  }
  return (
    <section id="positions" className="wrap" aria-labelledby="positions-title">
      <h2 id="positions-title" className="sr">Your account</h2>
      <div className="panel">
        <dl className="figures">
          <div><dt>Equity</dt><dd><Flash value={Math.round(sum.equity)}>{usd(sum.equity)}</Flash></dd></div>
          <div><dt>Return</dt><dd><Signed value={sum.ret}>{signedPct(sum.ret)}</Signed></dd></div>
          <div><dt>Unrealized P&amp;L</dt><dd><Signed value={sum.unrealized}>{signedUsd(sum.unrealized)}</Signed></dd></div>
          <div><dt>Realized P&amp;L</dt><dd><Signed value={sum.realized}>{signedUsd(sum.realized)}</Signed></dd></div>
          <div><dt>Margin used</dt><dd className="num">{usd(sum.margin)}</dd></div>
          <div><dt>Free balance</dt><dd className="num">{usd(sum.free)}</dd></div>
        </dl>
        {old ? <p className="notice stale" role="status">Some prices are not live. Equity and unrealized P&amp;L use the last price received{Number.isFinite(oldest) ? `, the oldest from ${dateTimeUtc(oldest)}` : ''}.</p> : null}
        <div className="tabs-row">
          <div className="tabs" role="tablist" aria-label="Account" ref={tabs} onKeyDown={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && pick(tab === 'open' ? 'history' : 'open')}>
            {([['open', 'Positions', a.positions.length], ['history', 'History', a.trades.length]] as const).map(([k, label, count]) => (
              <button key={k} id={`${id}-${k}`} data-tab={k} type="button" role="tab" aria-selected={tab === k} aria-controls={`${id}-panel`} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>{label} <span className="num">{count}</span></button>
            ))}
          </div>
          <button type="button" className="btn btn-small btn-quiet" aria-haspopup="dialog" onClick={() => dialog.set({ kind: 'reset' })}>Reset<span className="sr"> account</span></button>
        </div>
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
          {tab === 'history' ? <History trades={a.trades} /> : a.positions.length ? (
            <table className="data stack">
              <caption className="sr">Open positions</caption>
              <thead><tr><th scope="col">Market</th><th scope="col">Size</th><th scope="col">Entry</th><th scope="col">Price</th><th scope="col">Liquidation</th><th scope="col">Stop / target</th><th scope="col">Margin</th><th scope="col">Unrealized P&amp;L</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
              <tbody>{a.positions.map((p) => <PositionRow key={p.id} p={p} />)}</tbody>
            </table>
          ) : <Empty title="No open positions" body="Choose long or short, set a size, and review the order. Your position then shows here with its live P&L." />}
        </div>
      </div>
    </section>
  )
}

export function Manage({ id }: { id: string }) {
  const p = useStore(account, (a) => a.positions.find((x) => x.id === id))
  const close = () => dialog.set(null)
  useEffect(() => {
    if (!p) close()
  }, [p])
  return p ? <ManageOpen key={p.id} p={p} close={close} /> : null
}

function ManageOpen({ p, close }: { p: Position; close: () => void }) {
  const m = MARKET[p.market]
  const q = useQuote(p.market)
  const live = useLive(q)
  const fid = useId()
  const [stop, setStop] = useState(p.stop ? String(p.stop) : '')
  const [take, setTake] = useState(p.take ? String(p.take) : '')
  const [share, setShare] = useState(1)
  const [errors, setErrors] = useState<{ stop?: string; take?: string; form?: string }>({})
  const liq = liquidationPrice(p.side, p.entry, p.leverage)
  const n = Math.max(1, Math.round(p.contracts * share))
  const pnl = q ? cappedPnl(p, q.price) * (n / p.contracts) : null

  const save = () => {
    const px = livePrice(p.market)
    if (px === null) return setErrors({ form: 'Prices are not live right now. Save again when the feed reconnects.' })
    const s = parseLevel(stop)
    const t = parseLevel(take)
    const e = checkLevels(p.side, px, liq, s, t)
    setErrors(e)
    if (Object.keys(e).length) return
    updateLevels(p.id, s, t)
    toast({ title: `Levels saved: ${m.name} ${p.side}`, body: `Stop-loss ${s ? num(s, m.decimals) : 'none'}, take-profit ${t ? num(t, m.decimals) : 'none'}.` })
    close()
  }
  const shut = () => {
    const r = closeAtMarket(p.id, n)
    if ('error' in r) return setErrors({ form: r.error })
    toast({ title: `Closed: ${plural(r.trade.contracts, 'contract')} of ${m.name}`, body: `Exit ${num(r.trade.exit, m.decimals)}, result ${signedUsd(r.trade.pnl)}.` })
    close()
  }
  const levelField = (name: 'stop' | 'take', label: string, value: string, set: (v: string) => void) => (
    <div className="field">
      <label className="label" htmlFor={fid + name}>{label}</label>
      <input id={fid + name} className="input num" inputMode="decimal" autoComplete="off" placeholder="None" value={value} aria-invalid={errors[name] ? true : undefined} aria-describedby={errors[name] ? fid + name + 'e' : undefined} onChange={(e) => set(e.target.value)} />
      {errors[name] ? <p className="error" id={fid + name + 'e'} role="alert">{errors[name]}</p> : null}
    </div>
  )
  return (
    <Modal title={`Manage ${m.name} ${p.side}`} onClose={close}>
      <dl className="sums">
        <div><dt>Price <Freshness id={p.market} /></dt><dd>{q ? <Flash value={q.price}>{num(q.price, m.decimals)}</Flash> : 'Unavailable'}</dd></div>
        <div><dt>Size</dt><dd className="num">{sizeWords(p)} at {p.leverage}x</dd></div>
      </dl>
      <Ladder market={m} side={p.side} entry={p.entry} units={p.units} margin={p.margin} liq={liq} {...soundLevels(p.side, q?.price ?? p.entry, liq, parseLevel(stop), parseLevel(take))} entryLabel="Your entry" of="position" />
      <form className="modal-form" noValidate onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="pair">{levelField('stop', 'Stop-loss', stop, setStop)}{levelField('take', 'Take-profit', take, setTake)}</div>
        <button type="submit" className="btn btn-wide">Save stop-loss and take-profit</button>
      </form>
      <div className="modal-form">
        {p.contracts > 1 ? <Segmented legend="How much to close" name="close" value={share} onChange={setShare} options={[{ value: 0.25, label: '25%' }, { value: 0.5, label: '50%' }, { value: 1, label: 'All' }]} /> : null}
        {errors.form ? <p className="error" role="alert">{errors.form}</p> : null}
        {!live ? <p className="notice">Prices are not live, so closing is paused.</p> : null}
        <button type="button" className="btn btn-primary btn-wide" onClick={shut}>Close {plural(n, 'contract')}{pnl !== null ? ` for ${signedUsd(pnl)}` : ''}</button>
      </div>
    </Modal>
  )
}
