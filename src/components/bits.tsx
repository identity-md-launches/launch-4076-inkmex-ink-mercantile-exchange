import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MARKET, type Market, type MarketId } from '../config/markets'
import { connection, isLive, quotes, type Connection, type Quote, type Source } from '../lib/feed'
import { dateTimeUtc, num, signedPct, tone } from '../lib/format'
import { useStore } from '../lib/store'
import { copyText, reducedMotion, useNow } from '../lib/ui'

const PATHS = {
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10Zm3.6-1.4L14 14',
  close: 'm3.5 3.5 9 9m0-9-9 9',
  menu: 'M2 5h12M2 11h12',
  chevron: 'm4 6 4 4 4-4',
  right: 'm6 4 4 4-4 4',
  up: 'M8 13V3m0 0L4 7m4-4 4 4',
  down: 'M8 3v10m0 0 4-4m-4 4L4 9',
  copy: 'M5.5 5.5V3a1 1 0 0 1 1-1H13a1 1 0 0 1 1 1v6.500a1 1 0 0 1-1 1h-2.500M3 5.500h6.500a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6.500a1 1 0 0 1 1-1Z',
  check: 'm3 8.500 3.500 3.500L13 4.500',
  out: 'M6 3H3v10h10v-3M9.500 2.500h4v4m0-4L7.500 8.500',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  pause: 'M5.500 3v10M10.500 3v10',
  play: 'M5 3.200v9.600L12.500 8 5 3.200Z',
  keyboard: 'M2 4h12v8H2zM5 9.700h6M4.700 6.800h.01M7 6.800h.01M9.200 6.800h.01M11.400 6.800h.01',
}
export function Icon({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#7132F5" />
      <path d="M16 5v5m0 12v5" stroke="#fff" strokeWidth="2.500" strokeLinecap="round" />
      <rect x="11.500" y="9.500" width="9" height="13" rx="1.500" fill="#fff" />
    </svg>
  )
}

export const Tile = ({ market, large }: { market: Market; large?: boolean }) => (
  <span className={large ? 'tile tile-lg' : 'tile'} aria-hidden="true">
    {large && market.atomic ? <small>{market.atomic}</small> : null}
    {market.tile}
  </span>
)

export const useQuote = (id: MarketId) => useStore(quotes, (q) => q[id])
export const useLive = (q: Quote | undefined) => isLive(q, useNow())

/** A number that is briefly tinted when it changes. The sign next to it carries the same news. */
export function Flash({ value, children, className = '' }: { value: number | undefined; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(value)
  useEffect(() => {
    const from = prev.current
    prev.current = value
    if (from === undefined || value === undefined || from === value || reducedMotion()) return
    const css = getComputedStyle(document.documentElement)
    ref.current?.animate([{ backgroundColor: css.getPropertyValue(value > from ? '--gain-soft' : '--loss-soft') }, { backgroundColor: 'transparent' }], { duration: 250, easing: 'ease-out', delay: 80, fill: 'backwards' })
  }, [value])
  return <span ref={ref} className={`flash num ${className}`}>{children}</span>
}

/** Hyperliquid is out of reach, so a market without a price will not get one soon. */
const isDown = (c: Connection) => c === 'offline' || c === 'fallback'
/** What a price from each source is called. Only Hyperliquid's own prices are ever called live. */
export const SOURCE: Record<Source, string> = { hyperliquid: 'Live', spot: 'Spot fallback', local: 'Simulated (local)' }

export function MarketPrice({ id, className }: { id: MarketId; className?: string }) {
  const q = useQuote(id)
  const conn = useStore(connection, (c) => c)
  if (!q) return isDown(conn) ? <span className={`muted ${className ?? ''}`}>Unavailable</span> : <Skeleton w="9ch" className={className} />
  return <Flash value={q.price} className={className}>{num(q.price, MARKET[id].decimals)}</Flash>
}

export const changeOf = (q: Quote | undefined) => (q?.prev ? { abs: q.price - q.prev, pct: q.price / q.prev - 1 } : null)
export const Signed = ({ value, children, className = '' }: { value: number; children: ReactNode; className?: string }) => (
  <span className={`num ${tone(value)} ${className}`}>{children}</span>
)

/** One honest line about where a price comes from and how old it is. */
export function Freshness({ id }: { id: MarketId }) {
  const q = useQuote(id)
  const live = useLive(q)
  const conn = useStore(connection, (c) => c)
  if (!q) return <span className="fresh">{isDown(conn) ? 'Feed unavailable' : 'Connecting'}</span>
  return live || q.source === 'local'
    ? <span className="fresh"><i className="dot" />{SOURCE[q.source]}</span>
    : <span className="fresh fresh-old">{q.source === 'spot' ? 'Last spot price' : 'Last price'} <span>{dateTimeUtc(q.at)}</span></span>
}

/**
 * The line under a main price: its 24h change and its source, or, once the price is old, its time alone.
 * Both fit one line from 360 px, so nothing moves when the feed connects or drops.
 */
export function PriceLine({ id }: { id: MarketId }) {
  const q = useQuote(id)
  const live = useLive(q)
  const ch = changeOf(q)
  if (q && !live && q.source !== 'local') return <span className="fresh fresh-old">{q.source === 'spot' ? 'Last spot' : 'Last'} <span>{dateTimeUtc(q.at)}</span></span>
  return <>{ch ? <Signed value={ch.pct}>{signedPct(ch.pct)} <span className="bar-24">24h</span></Signed> : null}<Freshness id={id} /></>
}

/** For lists: the time of an old price, or the source of one that is not from Hyperliquid. Live ones need no note. */
export function SourceNote({ id, className = '' }: { id: MarketId; className?: string }) {
  const q = useQuote(id)
  const live = useLive(q)
  return q && (!live || q.source !== 'hyperliquid') ? <small className={className}><Freshness id={id} /></small> : null
}

/** A market's 24h change, a placeholder while its first price loads, or a plain word when its source has none. */
export function Change({ id, abs, short }: { id: MarketId; abs?: boolean; short?: boolean }) {
  const q = useQuote(id)
  const ch = changeOf(q)
  const conn = useStore(connection, (c) => c)
  if (ch) return <Signed value={ch.pct}>{abs ? `${ch.abs > 0 ? '+' : ''}${num(ch.abs, MARKET[id].decimals)}` : signedPct(ch.pct)}</Signed>
  if (short) return null
  return q || isDown(conn) ? <span className="muted">Unavailable</span> : <Skeleton w="6ch" />
}

export const Skeleton = ({ w, className = '' }: { w: string; className?: string }) => (
  <span className={`skeleton ${className}`} style={{ width: w }}><span className="sr">Loading</span></span>
)

export function CopyButton({ text, label, compact }: { text: string; label: string; compact?: boolean }) {
  const [state, set] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const t = setTimeout(() => set('idle'), 2000)
    return () => clearTimeout(t)
  }, [state])
  const words = state === 'done' ? 'Copied' : state === 'failed' ? 'Select and copy it by hand' : label
  return (
    <button type="button" className={compact ? 'btn btn-icon' : 'btn'} aria-label={compact ? words : undefined} title={compact ? words : undefined} onClick={async () => set((await copyText(text)) ? 'done' : 'failed')}>
      <span className="swap" data-on={state === 'done'}><Icon name="copy" /><Icon name="check" /></span>
      {compact ? null : <span aria-live="polite">{words}</span>}
    </button>
  )
}

export function Segmented<T extends string | number>({ legend, hideLegend, name, value, options, onChange, className = '' }: {
  legend: string; hideLegend?: boolean; name: string; value: T
  options: { value: T; label: ReactNode; hint?: string }[]
  onChange: (v: T) => void; className?: string
}) {
  const id = useId()
  return (
    <fieldset className={`field ${className}`}>
      <legend className={hideLegend ? 'sr' : 'label'}>{legend}</legend>
      <div className="seg">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={`${name}-${id}`} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span>{o.label}{o.hint ? <small>{o.hint}</small> : null}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Native modal: the browser supplies the focus trap, inert background and Esc. */
export function Modal({ title, onClose, children, className = '', hideTitle }: { title: string; onClose: () => void; children: ReactNode; className?: string; hideTitle?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const el = ref.current!
    const back = document.activeElement as HTMLElement | null
    if (!el.open) el.showModal()
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      el.close()
      if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        close.current()
      }}
      onMouseDown={(e) => e.target === ref.current && close.current()}
    >
      <div className="modal-in">
        <header className={hideTitle ? 'sr' : 'modal-head'}>
          <h2 id={id}>{title}</h2>
          {hideTitle ? null : <button type="button" className="btn btn-icon btn-quiet" aria-label="Close" onClick={() => close.current()}><Icon name="close" /></button>}
        </header>
        {children}
      </div>
    </dialog>
  )
}

export const Out = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
  <a className={className ?? 'link'} href={href} target="_blank" rel="noopener noreferrer">{children}<Icon name="out" size={12} /><span className="sr"> (opens in a new tab)</span></a>
)

export const ChartSkeleton = () => (
  <div className="chart-over chart-skeleton" role="status"><span className="sr">Loading price history</span>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ height: `${28 + ((i * 37) % 41)}%` }} />)}</div>
)
