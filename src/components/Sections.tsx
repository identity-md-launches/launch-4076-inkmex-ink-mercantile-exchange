import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { MAX_LISTINGS, allMarkets, decimalsFor, fullContract, parseAmount, type ListingDraft, type ListingErrors, type Market } from '../config/markets'
import { DEXSCREENER, ECOSYSTEM, EXPLORER, INKCU, loadRepositoryUrl } from '../config/site'
import { account, launchListing } from '../lib/account'
import { amount, capUsd, compact, num, usd } from '../lib/format'
import { useStore } from '../lib/store'
import { dialog, openOnClick, toast } from '../lib/ui'
import { Mark, MarketPrice, Out, SOURCE, Tile, useQuote } from './bits'

const DIAGRAMS = [
  <svg key="1" width="208" height="104" viewBox="0 0 208 104" aria-hidden="true"><g className="d-line"><rect x="0.500" y="0.500" width="207" height="29" rx="6" /><rect x="0.500" y="74.500" width="207" height="29" rx="6" /></g><rect className="d-pick" x="0.500" y="37.500" width="207" height="29" rx="6" /><path className="d-accent" d="m186 52 4 4 7-8" /><text className="d-label" x="12" y="19">Gold</text><text className="d-label d-on" x="12" y="56">Copper</text><text className="d-label" x="12" y="93">WTI crude</text></svg>,
  <svg key="2" width="208" height="104" viewBox="0 0 208 104" aria-hidden="true"><g className="d-line"><path d="M0 22.500h208M0 99.500h208" strokeDasharray="4 4" /></g><path className="d-accent" d="M0 61h208" /><path className="d-text" d="M184 53V31m0 0-5 5m5-5 5 5M184 69v22m0 0-5-5m5 5 5-5" /><text className="d-label" x="0" y="15">Take-profit</text><text className="d-label d-on" x="0" y="53">Entry</text><text className="d-label" x="0" y="92">Liquidation</text></svg>,
  <svg key="3" width="208" height="104" viewBox="0 0 208 104" aria-hidden="true"><path className="d-line" d="M0 99.500h208" /><path className="d-accent" d="m0 82 28-10 20 8 24-24 20 10 26-28 24 8 26-22 24 6" /><g className="d-line"><path d="M28 80v19M168 32v67" strokeDasharray="3 3" /></g><circle className="d-dot" cx="28" cy="72" r="4.500" /><circle className="d-dot" cx="168" cy="24" r="4.500" /><text className="d-label d-on" x="14" y="60">Open</text><text className="d-label d-on" x="152" y="12">Close</text></svg>,
]
const STEPS = [
  ['Choose a market', 'Pick gold, oil or another contract from the board, or search for it by name. The chart and price update as the market moves.'],
  ['Review the order', 'Choose long or short, leverage and size. The ticket shows the margin you put up and the price where you would be liquidated before you confirm.'],
  ['Manage and close', 'Watch your profit or loss change with the price. Add a stop-loss or take-profit, close part of the position, or close it all at the market price.'],
]

export function How() {
  return (
    <section id="how" className="wrap section" aria-labelledby="how-title">
      <div className="head"><h2 id="how-title">How paper trading works</h2><p>You trade real prices with pretend dollars. There is no wallet to connect and nothing to deposit.</p></div>
      <ol className="steps">
        {STEPS.map(([title, body], i) => (
          <li key={title} className="panel">{DIAGRAMS[i]}<h3><span className="num">{i + 1}</span>{title}</h3><p>{body}</p></li>
        ))}
      </ol>
    </section>
  )
}

const FAQ: [string, ReactNode][] = [
  ['How much do I start with?', 'Every account starts with $100,000 in play money. It cannot be bought, sold, withdrawn or exchanged for anything.'],
  ['How does leverage work?', 'Leverage multiplies your exposure. At 5x, a $1,000 margin controls a $5,000 position, so a 1% price move changes your result by 5% of the margin. You can choose 1x, 2x, 5x or 10x.'],
  ['When is a position liquidated?', 'When its loss equals its margin. At 10x that is a 10% move against you, at 5x it is 20%, at 2x it is 50%. A 1x long is never liquidated. Each position has its own margin, so one liquidation does not touch the others.'],
  ['Where do the prices come from?', <>Prices, candles and the order book come from Hyperliquid’s XYZ perpetual markets, a free public feed. They follow COMEX and NYMEX futures but are not official exchange or settlement prices. For gold, silver, platinum and palladium, the terminal also shows a spot price from gold-api.com so you can compare. $INKCU figures are read from Ink and DexScreener.</>],
  ['What happens if the feed stops?', 'If Hyperliquid cannot be reached, gold, silver, platinum and palladium switch to spot prices from gold-api.com, labeled “Spot fallback”. You can keep trading them, and stops and liquidations still run. A spot price can differ from the one before it, so a level close to the market may be reached by the switch itself. Other markets show the last price and its time, and pause until Hyperliquid returns.'],
  ['Can I list my own commodity?', <>Yes. <a className="link" href="#list">List a commodity</a> with a name, ticker, price and supply, and trade it at once. Its price is simulated: every 3 seconds it moves up to 0.15% in either direction, at random. It exists in this browser only.</>],
  ['What happens while the site is closed?', 'When you come back, the site checks the price history since your last visit and applies any stop-loss, take-profit or liquidation that was reached. If one candle touched two levels, the less favorable one is used.'],
  ['Are there fees?', 'No. Paper orders fill at the live mid-market price with no fee, spread or funding. Real markets charge all three, so real results would be worse.'],
  ['Where is my account saved?', 'In this browser only. There is no server and no sign-in. Another device or browser starts a new account.'],
  ['How do I reset my account?', 'Choose “Reset” beside your positions. You start again with $100,000, and a run with trades stays on your leaderboard.'],
]

export function Faq() {
  return (
    <section id="faq" className="wrap section split" aria-labelledby="faq-title">
      <div className="head"><h2 id="faq-title">Questions</h2><p>Practical answers about the paper account.</p></div>
      <div className="faq">
        {FAQ.map(([q, a]) => <details key={q}><summary>{q}<i aria-hidden="true" /></summary><p>{a}</p></details>)}
      </div>
    </section>
  )
}

const RISKS = [
  ['You cannot win or lose money', 'Balances, profits and weekly competitions are pretend. Good results here do not mean real trades would do well.'],
  ['Leverage can wipe out a position', 'At 10x, a 10% move against you ends the position and the margin behind it. This can happen within minutes, or while you are away.'],
  ['Price feeds can lag or fail', 'Public feeds go down and can differ from exchange prices. Precious metals then use spot prices and other markets pause, but a short delay can still change your fill.'],
  ['Clearing your browser deletes the account', 'Your balance, trades and leaderboard live in browser storage. Clearing site data or using a private window removes them for good.'],
  ['Tokens are a separate matter', '$INKCU is a real token on a public network and its price can go to zero. INKMEX has not verified any claim on physical copper.'],
]

export function Risks() {
  return (
    <section id="risks" className="wrap section split" aria-labelledby="risks-title">
      <div className="head"><h2 id="risks-title">What can go wrong?</h2><p>Read this before you rely on anything here.</p></div>
      <dl className="risks">{RISKS.map(([t, b]) => <div key={t}><dt>{t}</dt><dd>{b}</dd></div>)}</dl>
    </section>
  )
}

export function Footer() {
  const [repo, set] = useState('')
  useEffect(() => void loadRepositoryUrl().then(set), [])
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div>
          <p className="brand"><Mark />INKMEX</p>
          <p>A parody exchange. Play money only.</p>
          <p>Nothing here is financial advice.</p>
        </div>
        <ul>
          <li><Out href={`${EXPLORER}/address/${INKCU.address}`}>$INKCU on the Ink explorer</Out></li>
          <li><Out href={DEXSCREENER}>$INKCU on DexScreener</Out></li>
          <li>{repo ? <Out href={repo}>Open-source repository</Out> : <a className="link" href="./source/inkmex-source.tar.gz" download>Download the open-source code</a>}</li>
        </ul>
        <ul>
          <li><Out href={ECOSYSTEM}>Berkshire HODLaway</Out></li>
          <li><Out href="https://app.hyperliquid.xyz/trade/xyz:GOLD">Price source: Hyperliquid</Out></li>
          <li><Out href="https://www.tradingview.com/">Charts by TradingView</Out></li>
        </ul>
      </div>
    </footer>
  )
}

const BLANK: ListingDraft = { name: '', ticker: '', price: '', supply: '', unit: '' }
const ORDER = ['name', 'ticker', 'price', 'supply', 'unit'] as const

function Launcher() {
  const [d, set] = useState(BLANK)
  const [errors, setErrors] = useState<ListingErrors>({})
  const [made, setMade] = useState<Market | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const go = useRef<HTMLAnchorElement>(null)
  const id = useId()
  const price = parseAmount(d.price)
  const supply = parseAmount(d.supply)
  const unit = d.unit.trim() || 'unit'
  useEffect(() => {
    // In the middle of the window, clear of the toast at either end.
    go.current?.focus({ preventScroll: true })
    go.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [made])

  const launch = () => {
    const r = launchListing(d)
    if ('errors' in r) {
      setMade(null)
      setErrors(r.errors)
      const first = ORDER.find((k) => r.errors[k])
      if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus()
      return
    }
    setErrors({})
    set(BLANK)
    setMade(r.market)
    toast({ title: `Launched: ${r.market.name}`, body: `${r.market.id} is open for paper trading in this browser.` })
  }
  const field = (name: keyof ListingDraft, label: string, hint: string, example: string, more: { inputMode?: 'decimal'; optional?: boolean; spellCheck?: boolean } = {}) => (
    <div className="field">
      <label className="form-label" htmlFor={id + name}>{label}{more.optional ? <span className="muted"> (optional)</span> : null}</label>
      <input id={id + name} name={name} className={more.inputMode || name === 'ticker' ? 'input num' : 'input'} autoComplete="off" inputMode={more.inputMode} spellCheck={more.spellCheck} required={!more.optional} placeholder={example} value={d[name]}
        aria-invalid={errors[name] ? true : undefined} aria-describedby={id + name + 'h'}
        onChange={(e) => {
          const v = name === 'ticker' ? e.target.value.toUpperCase() : e.target.value
          set((x) => ({ ...x, [name]: v }))
          setErrors((x) => ({ ...x, [name]: undefined, form: undefined }))
        }} />
      <p id={id + name + 'h'} className={errors[name] ? 'error' : 'form-hint'} role={errors[name] ? 'alert' : undefined}>{errors[name] ?? hint}</p>
    </div>
  )
  const none = <span className="muted">Not set</span>
  return (
    <section className="panel pad" aria-labelledby={id + 't'}>
      <h2 id={id + 't'}>New paper market</h2>
      <form ref={form} className="launch" noValidate onSubmit={(e) => { e.preventDefault(); launch() }}>
        {field('name', 'Commodity name', '2 to 40 characters.', 'Maple syrup')}
        <div className="launch-pair">
          {field('ticker', 'Ticker', '2 to 8 letters or numbers.', 'MAPLE', { spellCheck: false })}
          {field('unit', 'Unit', 'Up to 12 characters. “unit” if left empty.', 'barrel', { optional: true })}
        </div>
        <div className="launch-pair">
          {field('price', 'Starting price, USD', `Per ${unit.slice(0, 12)}.`, '12.50', { inputMode: 'decimal' })}
          {field('supply', 'Total supply', 'Sets the implied market cap.', '1,000,000', { inputMode: 'decimal' })}
        </div>
        <div className="preview" aria-labelledby={id + 'p'} role="group">
          <h3 id={id + 'p'}>Preview</h3>
          <dl>
            <div><dt>Ticker</dt><dd className="num">{d.ticker.trim() || none}</dd></div>
            <div><dt>Price</dt><dd className="num">{price > 0 ? `$${num(price, decimalsFor(price))}` : none}</dd></div>
            <div><dt>Supply</dt><dd className="num">{supply > 0 ? amount(supply) : none}</dd></div>
            <div><dt>Implied market cap</dt><dd className="num">{price > 0 && supply > 0 ? price * supply < 1e15 && price * supply >= 1 ? usd(price * supply) : capUsd(price * supply) : none}</dd></div>
            <div><dt>Full contract</dt><dd className="num">{price > 0 ? `${amount(fullContract(price))} ${unit.slice(0, 12)}` : none}</dd></div>
          </dl>
        </div>
        {errors.form ? <p className="error" role="alert">{errors.form}</p> : null}
        <button type="submit" className={made ? 'btn btn-wide' : 'btn btn-primary btn-wide'}>Launch paper market</button>
      </form>
      {made ? (
        <div className="launched">
          <p><b>{made.name}</b> is open for paper trading at ${num(made.listing!.price, made.decimals)}.</p>
          <a ref={go} className="btn btn-primary" href="#trade" onClick={openOnClick(made.id)}>Trade now<span className="sr">, {made.name}</span></a>
        </div>
      ) : null}
    </section>
  )
}

function ListedRow({ m }: { m: Market }) {
  const q = useQuote(m.id)
  const open = useStore(account, (a) => a.positions.filter((p) => p.market === m.id).length)
  const [refused, refuse] = useState(false)
  useEffect(() => {
    if (!open) refuse(false)
  }, [open])
  return (
    <tr>
      <th scope="row"><span className="rowlink"><Tile market={m} /><span><b>{m.name}</b><small>{m.id}, $ per {m.unit}</small></span></span></th>
      <td data-label="Price"><MarketPrice id={m.id} /><small className="listed-feed">{SOURCE.local}</small></td>
      <td data-label="Supply" className="num">{compact(m.listing!.supply)}</td>
      <td data-label="Implied cap" className="num">{q ? capUsd(q.price * m.listing!.supply) : 'Unavailable'}</td>
      <td data-label="Full contract" className="num">{amount(m.units)} {m.unit}</td>
      <td className="act">
        <div className="listed-act">
          <a className="btn btn-small" href="#trade" onClick={openOnClick(m.id)}>Trade<span className="sr"> {m.name}</span></a>
          <button type="button" className="btn btn-small" onClick={() => (open ? refuse(true) : dialog.set({ kind: 'delist', id: m.id }))}>Remove<span className="sr"> {m.name}</span></button>
        </div>
        {refused ? <p className="error" role="alert">Close your open {open === 1 ? 'position' : 'positions'} in {m.name} first, then remove it.</p> : null}
      </td>
    </tr>
  )
}

export function ListPage() {
  const markets = useStore(allMarkets, (v) => v).filter((m) => m.listing)
  return (
    <div className="wrap page">
      <div className="head">
        <h1 tabIndex={-1}>List a commodity</h1>
        <p>Name it, price it, and trade it with play money right away.</p>
      </div>
      <div className="list-grid">
        <Launcher />
        <aside className="panel pad" aria-labelledby="l1">
          <h2 id="l1">How local listings work</h2>
          <ul className="ticks">
            <li>A listing exists in this browser only. Nobody else can see or trade it.</li>
            <li>Prices are simulated. Every 3 seconds the price moves up to 0.15% in either direction, at random.</li>
            <li>No wallet and no fees. Nothing is sent to Ink or any other network, and no token is created.</li>
            <li>Play money only. Profit and loss count towards your $100,000 paper account.</li>
            <li>Clearing your browser data deletes your listings. You can keep up to {MAX_LISTINGS}.</li>
          </ul>
          <div className="list-token">
            <h3>A real token on Ink</h3>
            <p>Tokenized Copper ($INKCU) launched on Ink on {INKCU.launchDate}. Local listings have no connection to it.</p>
            <a className="btn" href="#inkcu">See $INKCU</a>
          </div>
        </aside>
      </div>
      <section className="panel" aria-labelledby="l2">
        <div className="listed-head"><h2 id="l2">Your listed paper commodities</h2></div>
        {markets.length ? (
          <table className="data stack listed">
            <thead><tr><th scope="col">Commodity</th><th scope="col">Price</th><th scope="col">Supply</th><th scope="col">Implied cap</th><th scope="col">Full contract</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
            <tbody>{markets.map((m) => <ListedRow key={m.id} m={m} />)}</tbody>
          </table>
        ) : <div className="empty"><p className="strong">No listings yet</p><p className="muted">Fill in the form above and choose “Launch paper market”. Your commodity then appears here and on the quote board.</p></div>}
      </section>
    </div>
  )
}
