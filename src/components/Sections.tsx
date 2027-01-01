import { useEffect, useState, type ReactNode } from 'react'
import { DEXSCREENER, ECOSYSTEM, EXPLORER, INKCU, loadRepositoryUrl } from '../config/site'
import { Mark, Out } from './bits'

const DIAGRAMS = [
  <svg key="1" viewBox="0 0 240 104" aria-hidden="true"><g className="d-line"><rect x="20.500" y="10.500" width="199" height="22" rx="4" /><rect x="20.500" y="70.500" width="199" height="22" rx="4" /></g><rect className="d-pick" x="20.500" y="40.500" width="199" height="22" rx="4" /><g className="d-soft"><rect x="30" y="18" width="42" height="7" rx="2" /><rect x="30" y="78" width="54" height="7" rx="2" /><rect x="180" y="18" width="30" height="7" rx="2" /><rect x="176" y="78" width="34" height="7" rx="2" /></g><g className="d-strong"><rect x="30" y="48" width="62" height="7" rx="2" /><rect x="172" y="48" width="38" height="7" rx="2" /></g></svg>,
  <svg key="2" viewBox="0 0 240 104" aria-hidden="true"><g className="d-line"><path d="M20 22.500h200M20 82.500h200" strokeDasharray="4 4" /></g><path className="d-accent" d="M20 52.500h200" /><path className="d-accent" d="M120 46V28m0 0-5 5m5-5 5 5" /><path className="d-text" d="M120 59v17m0 0-5-5m5 5 5-5" /><g className="d-soft"><rect x="20" y="10" width="44" height="6" rx="2" /><rect x="20" y="88" width="56" height="6" rx="2" /></g><rect className="d-strong" x="20" y="40" width="34" height="6" rx="2" /></svg>,
  <svg key="3" viewBox="0 0 240 104" aria-hidden="true"><path className="d-line" d="M20 88.500h200" /><path className="d-accent" d="M20 76 48 68l22 8 26-22 22 10 28-28 24 8 28-22" /><circle className="d-dot" cx="48" cy="68" r="4" /><circle className="d-dot" cx="198" cy="22" r="4" /><g className="d-line"><path d="M48 76v12M198 30v58" strokeDasharray="3 3" /></g></svg>,
]
const STEPS = [
  ['Choose a market', 'Pick gold, oil or another contract from the board, or press / and type its name. The chart and price update as the market moves.'],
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
  ['Where do the prices come from?', <>Prices, candles and the order book come from Hyperliquid’s XYZ perpetual markets, a free public feed. They follow COMEX and NYMEX futures but are not official exchange or settlement prices. For metals, the terminal also shows a spot price from gold-api.com so you can compare. $INKCU figures are read from Ink and DexScreener.</>],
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
