import { useEffect, useState, type ReactNode } from 'react'
import { DEXSCREENER, ECOSYSTEM, EXPLORER, INKCU, loadRepositoryUrl } from '../config/site'
import { Mark, Out } from './bits'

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
  ['What happens if the feed stops?', 'The site shows the last price it received and the time it arrived. Opening and closing positions pause until live prices return.'],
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
  ['Price feeds can lag or fail', 'Public feeds go down and can differ from exchange prices. Trading pauses when prices are not live, but a short delay can still change your fill.'],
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

export function ListPage() {
  return (
    <div className="wrap page">
      <div className="head">
        <h1 tabIndex={-1}>List a commodity</h1>
        <p>Coming soon. Future INKMEX commodity tokens will launch on Ink, the same network as $INKCU.</p>
      </div>
      <div className="list-grid">
        <section className="panel pad" aria-labelledby="l1">
          <h2 id="l1">What a listing will be</h2>
          <ul className="ticks">
            <li>One token on Ink for one commodity, with its contract address shown on this site.</li>
            <li>Name, supply and pool price read from Ink, not typed in by hand.</li>
            <li>A matching paper contract, if the commodity has a free public price feed.</li>
            <li>An entry under “Check it yourself” with a link to the explorer for each claim.</li>
          </ul>
        </section>
        <section className="panel pad" aria-labelledby="l2">
          <h2 id="l2">What is not decided</h2>
          <p>There is no application form, opening date, listing fee or list of commodities yet. This page will change when there is. Until then, treat any offer to sell you an INKMEX listing as false.</p>
        </section>
        <section className="panel pad list-first" aria-labelledby="l3">
          <div><h2 id="l3">The first listing</h2><p>Tokenized Copper ($INKCU) launched on Ink on {INKCU.launchDate}.</p></div>
          <a className="btn" href="#inkcu">See $INKCU</a>
        </section>
      </div>
    </div>
  )
}
