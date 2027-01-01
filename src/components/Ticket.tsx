import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { LEVERAGES, MARKET, SIZES, contractUnits, sizeName, type Market } from '../config/markets'
import { livePrice, placeOrder } from '../lib/account'
import { contractsFor, pnlAt, quoteOrder, soundLevels, validateOrder, type OrderErrors, type OrderInput, type Side } from '../lib/engine'
import { amount, num, plural, signedPct, signedUsd, usd } from '../lib/format'
import { useStore } from '../lib/store'
import { dialog, patchTicket, reviewAsked, sheet, ticket, toOrder, toast } from '../lib/ui'
import { Flash, Freshness, Icon, Modal, Segmented, Signed, useLive, useQuote } from './bits'
import { useAccount } from './Header'

export const opened = { id: '' }

interface LadderProps { market: Market; side: Side; entry: number; units: number; margin: number; liq: number | null; stop: number | null; take: number | null; entryLabel?: string; of?: string }

/**
 * Every level of one order, highest price first. Derived from the order, not from an order book.
 * All four rows are always there, so writing a level never moves the page. Pass NaN for a level that is not valid.
 */
export function Ladder({ market, side, entry, units, margin, liq, stop, take, entryLabel = 'Entry, market price', of = 'order' }: LadderProps) {
  const at = (p: number) => Math.max(-margin, pnlAt({ side, entry, units }, p))
  // `slot` is where a row without a price sits.
  const dir = side === 'long' ? 1 : -1
  const rows = [
    { key: 'take', label: 'Take-profit', price: take, slot: dir * Infinity },
    { key: 'entry', label: entryLabel, price: entry, slot: entry },
    { key: 'stop', label: 'Stop-loss', price: stop, slot: entry * (1 - dir * 1e-9) },
    { key: 'liq', label: 'Liquidation', price: liq, slot: 0 },
  ].map((r) => ({ ...r, set: r.price !== null && r.price > 0 && Number.isFinite(r.price) ? r.price : null })).sort((a, b) => (b.set ?? b.slot) - (a.set ?? a.slot))
  return (
    <table className="ladder">
      <caption>Price ladder from this {of}</caption>
      <thead className="sr"><tr><th scope="col">Level</th><th scope="col">Price</th><th scope="col">P&amp;L there</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} data-level={r.key}>
            <th scope="row">{r.label}</th>
            {r.set === null
              ? <><td className={r.key === 'liq' ? 'num' : 'num muted'}>{r.price === null ? 'None' : 'Not valid'}</td><td className="muted">{r.key === 'liq' ? '1x long' : ''}</td></>
              : <><td className="num">{num(r.set, market.decimals)}</td><td className="num">{r.key === 'entry' ? <span className="muted">{usd(0)}</span> : <Signed value={at(r.set)}>{signedUsd(at(r.set))}</Signed>}</td></>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Beside the chart, the submit row sticks to the bottom of the window. This gives back the same height from the
 * fields above it, which then scroll in their own box, so the row never covers them. The margin makes up for the
 * height taken, so nothing else on the page moves.
 */
function useTicketFit() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = ref.current!
    if (!box.closest('.ticket-side')) return
    const fields = box.firstElementChild as HTMLElement
    const end = box.nextElementSibling as HTMLElement
    const fit = () => {
      const full = fields.getBoundingClientRect().height
      const over = Math.min(full, Math.max(0, box.getBoundingClientRect().top + full + end.offsetHeight - innerHeight))
      box.style.maxHeight = over ? `${full - over}px` : ''
      box.style.marginBottom = over ? `${over}px` : ''
    }
    fit()
    const sizes = new ResizeObserver(fit)
    for (const el of [fields, end, document.body]) sizes.observe(el)
    addEventListener('scroll', fit, { passive: true })
    addEventListener('resize', fit)
    return () => {
      sizes.disconnect()
      removeEventListener('scroll', fit)
      removeEventListener('resize', fit)
    }
  }, [])
  return ref
}

const PRESETS = [0.1, 0.25, 0.5, 1]

export function Ticket() {
  const t = useStore(ticket, (v) => v)
  const asked = useStore(reviewAsked, (v) => v)
  const { a, sum } = useAccount()
  const m = MARKET[t.market]
  const q = useQuote(m.id)
  const live = useLive(q)
  const [errors, setErrors] = useState<OrderErrors>({})
  const form = useRef<HTMLFormElement>(null)
  const body = useTicketFit()
  const id = useId()
  const order = toOrder(t)
  const price = q?.price
  const n = Number.isFinite(order.contracts) && order.contracts > 0 ? order.contracts : 0
  const quote = price ? quoteOrder({ ...order, contracts: n }, price) : null

  useEffect(() => setErrors({}), [t])

  const review = () => {
    const px = livePrice(m.id)
    const e = validateOrder(a, order, px ?? NaN)
    setErrors(e)
    const first = (['contracts', 'stop', 'take'] as const).find((k) => e[k])
    if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
    if (!Object.keys(e).length) dialog.set({ kind: 'review' })
  }
  const seen = useRef(asked)
  useEffect(() => {
    if (asked !== seen.current) {
      seen.current = asked
      review()
    }
  })

  const step = (by: number) => patchTicket({ contracts: String(Math.max(1, Math.floor(n || 0) + by)) })
  const maxFor = (share: number) => (price ? contractsFor(order, price, sum.free * share) : 0)
  const field = (name: 'stop' | 'take', label: string) => (
    <div className="field">
      <label className="label" htmlFor={id + name}>{label} <span className="opt">optional</span></label>
      <input id={id + name} name={name} className="input num" inputMode="decimal" autoComplete="off" placeholder={price ? num(price * ((name === 'take') === (t.side === 'long') ? 1.02 : 0.98), m.decimals) : ''} value={t[name]} aria-invalid={errors[name] ? true : undefined} aria-describedby={errors[name] ? id + name + 'e' : undefined} onChange={(e) => patchTicket({ [name]: e.target.value })} />
    </div>
  )

  return (
    <form ref={form} className="ticket" noValidate aria-label={`Order ticket, ${m.name}`} onSubmit={(e) => { e.preventDefault(); review() }}>
      <div className="ticket-body" ref={body}>
        <div className="ticket-fields">
          <Segmented<Side> legend="Direction" hideLegend name="side" className="seg-side" value={t.side} onChange={(side) => patchTicket({ side })} options={[
            { value: 'long', label: <><Icon name="up" />Long</> },
            { value: 'short', label: <><Icon name="down" />Short</> },
          ]} />
          <Segmented legend="Leverage" name="lev" value={t.leverage} onChange={(leverage) => patchTicket({ leverage })} options={LEVERAGES.map((l) => ({ value: l, label: `${l}x` }))} />
          <Segmented legend={`Contract size, ${m.unit}`} name="size" value={t.size} onChange={(size) => patchTicket({ size, contracts: '1' })} options={SIZES.map((s) => ({ value: s.id, label: s.name, hint: amount(contractUnits(m, s.id)) }))} />
          <div className="field">
            <div className="label-row"><label className="label" htmlFor={id + 'n'}>Contracts</label><span>Free balance <span className="num">{usd(sum.free)}</span></span></div>
            <div className="amount">
              <div className="stepper">
                <button type="button" aria-label="One contract less" disabled={n <= 1} onClick={() => step(-1)}><Icon name="minus" /></button>
                <input id={id + 'n'} name="contracts" className="num" inputMode="numeric" autoComplete="off" value={t.contracts} aria-invalid={errors.contracts ? true : undefined} aria-describedby={errors.contracts ? id + 'ne' : undefined} onChange={(e) => patchTicket({ contracts: e.target.value })} />
                <button type="button" aria-label="One contract more" onClick={() => step(1)}><Icon name="plus" /></button>
              </div>
              <div className="presets" role="group" aria-label="Share of free balance to use as margin">
                {PRESETS.map((p) => {
                  const k = maxFor(p)
                  return <button key={p} type="button" disabled={k < 1} aria-pressed={k > 0 && n === k} title={k < 1 ? 'One contract at this size needs more margin than this' : undefined} onClick={() => patchTicket({ contracts: String(k) })}>{p === 1 ? 'Max' : `${p * 100}%`}</button>
                })}
              </div>
            </div>
            {price && maxFor(1) < 1 ? <p className="hint" role="status">One {sizeName(t.size).toLowerCase()} contract needs more margin than your free balance. Switch to Mini or Micro, or raise leverage.</p> : null}
            {errors.contracts ? <p className="error" id={id + 'ne'} role="alert">{errors.contracts}</p> : null}
          </div>
          <div>
            <div className="pair">{field('stop', 'Stop-loss')}{field('take', 'Take-profit')}</div>
            {errors.stop ? <p className="error" id={id + 'stope'} role="alert">{errors.stop}</p> : null}
            {errors.take ? <p className="error" id={id + 'takee'} role="alert">{errors.take}</p> : null}
          </div>
          <dl className="sums">
            <div><dt>Notional value</dt><dd className="num">{quote ? usd(quote.notional) : 'Unavailable'}</dd></div>
            <div><dt>Margin needed</dt><dd className="num">{quote ? usd(quote.margin) : 'Unavailable'}</dd></div>
          </dl>
          {quote && price ? <Ladder market={m} side={t.side} entry={price} units={quote.units} margin={quote.margin} liq={quote.liq} {...soundLevels(t.side, price, quote.liq, order.stop, order.take)} /> : <div className="ladder-wait">{'Waiting for a price'}</div>}
        </div>
      </div>
      <div className="ticket-end">
        {!live && q && !errors.form ? <p className="notice">Prices are not live, so new orders are paused. They open again when the feed reconnects.</p> : null}
        {errors.form ? <p className="error" role="alert">{errors.form}</p> : null}
        <button type="submit" className="btn btn-primary btn-wide">Review {t.side} order</button>
      </div>
    </form>
  )
}

export function Review() {
  const t = useStore(ticket, (v) => v)
  const m = MARKET[t.market]
  const q = useQuote(m.id)
  const live = useLive(q)
  const [error, setError] = useState('')
  const order: OrderInput = toOrder(t)
  const close = () => dialog.set(null)
  const quote = q ? quoteOrder(order, q.price) : null
  const confirm = () => {
    const r = placeOrder(order)
    if ('error' in r) return setError(r.error)
    opened.id = r.position.id
    dialog.set(null)
    sheet.set(false)
    patchTicket({ stop: '', take: '' })
    toast({ title: `Opened: ${m.name} ${r.position.side}, ${r.position.leverage}x`, body: `${plural(r.position.contracts, 'contract')} at ${num(r.position.entry, m.decimals)}. Margin ${usd(r.position.margin)}.` })
  }
  const away = quote?.liq ? Math.abs(quote.liq / quote.entry - 1) : null
  return (
    <Modal title={`Review ${t.side} order`} onClose={close} className="modal-review">
      <p className="review-what">{t.side === 'long' ? 'Long' : 'Short'} {plural(order.contracts, `${sizeName(t.size).toLowerCase()} contract`)} of {m.name}, {quote ? `${amount(quote.units)} ${m.unit}` : ''}, at {t.leverage}x</p>
      <div className="review-liq">
        <span>Liquidation price</span>
        <strong className="num">{quote?.liq ? num(quote.liq, m.decimals) : 'None'}</strong>
        <p>{away !== null && quote ? `If ${m.name} ${t.side === 'long' ? 'falls' : 'rises'} ${num(away * 100)}% to this price, the position closes and the ${usd(quote.margin)} margin is gone.` : 'A 1x long loses its whole margin only if the price reaches zero.'}</p>
      </div>
      {quote ? (
        <>
          <dl className="sums">
            <div><dt>Market price <Freshness id={m.id} /></dt><dd><Flash value={q!.price}>{num(q!.price, m.decimals)}</Flash></dd></div>
            <div><dt>Notional value</dt><dd className="num">{usd(quote.notional)}</dd></div>
            <div><dt>Margin</dt><dd className="num">{usd(quote.margin)}</dd></div>
            <div><dt>Each 1% move</dt><dd className="num">{usd(quote.notional / 100)} <span className="muted">({signedPct(t.leverage / 100, 0).replace('+', '±')} of margin)</span></dd></div>
          </dl>
          {order.stop !== null || order.take !== null ? <Ladder market={m} side={t.side} entry={quote.entry} units={quote.units} margin={quote.margin} liq={quote.liq} {...soundLevels(t.side, quote.entry, quote.liq, order.stop, order.take)} /> : null}
        </>
      ) : null}
      <p className="muted small">{q?.source === 'local' ? 'Fills at the simulated local price when you confirm.' : q?.source === 'spot' ? 'Hyperliquid is out of reach, so this fills at the gold-api.com spot price when you confirm.' : 'Fills at the live mid-market price when you confirm.'} No fee, no spread, play money.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {!live ? <p className="notice">Waiting for a live price.</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={close}>Cancel</button>
        <button type="button" className="btn btn-primary" data-autofocus onKeyDown={(e) => e.repeat && e.preventDefault()} onClick={confirm}>Open {t.side} position</button>
      </div>
    </Modal>
  )
}
