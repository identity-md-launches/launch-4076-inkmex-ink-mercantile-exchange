import { MARKET } from '../config/markets'
import { DEXSCREENER, EXPLORER, INKCU, PROOFS, proofUrl } from '../config/site'
import { ago, compactUsd, num, shortHex, tokenUsd } from '../lib/format'
import { USD_OLD_MS, ink } from '../lib/ink'
import { useStore } from '../lib/store'
import { selectMarket, useNow } from '../lib/ui'
import { CopyButton, Out, Skeleton, Tile } from './bits'
import { InkAge } from './Hero'

const PRICE_NOTE = {
  pair: 'Dollar price from DexScreener.',
  pool: 'DexScreener lists no trades for this pair yet, so this is the pool price on Ink multiplied by DexScreener’s $STONKPAD price.',
}

export function Inkcu() {
  const s = useStore(ink, (v) => v)
  const now = useNow(5000)
  const val = (v: string | null, pending = s.status === 'loading') => v ?? (pending ? <Skeleton w="12ch" /> : 'Unavailable')
  return (
    <section id="inkcu" className="wrap section" aria-labelledby="inkcu-title">
      <div className="panel feature">
        <div className="feature-main">
          <Tile market={MARKET.HG} large />
          <div>
            <h2 id="inkcu-title">{INKCU.name} <span className="muted">{INKCU.symbol}</span></h2>
            <p>The first INKMEX commodity token. It lives on Ink and trades there, not on this site. The copper contract above is separate: paper only, priced from the futures market.</p>
          </div>
          <div className="feature-actions">
            <Out className="btn" href={DEXSCREENER}>View on DexScreener</Out>
            <a className="btn" href="#trade" onClick={() => selectMarket('HG')}>Paper trade copper</a>
          </div>
          <div className="address">
            <code>{INKCU.address}</code>
            <CopyButton text={INKCU.address} label="Copy contract address" compact />
          </div>
        </div>
        <div className="feature-data">
          <dl>
            <div><dt>Price</dt><dd className="num big">{val(s.usd ? tokenUsd(s.usd) : null, !s.usdTried)}</dd></div>
            <div><dt>Pool price</dt><dd className="num">{val(s.poolPrice ? `${num(s.poolPrice, 5)} $STONKPAD` : null)}</dd></div>
            <div><dt>Total supply</dt><dd className="num">{val(s.supply ? num(s.supply) : null)}</dd></div>
            <div><dt>Price × total supply</dt><dd className="num">{val(s.usd && s.supply ? compactUsd(s.usd * s.supply) : null, !s.usdTried)}</dd></div>
            {s.volume24h !== null ? <div><dt>24h volume</dt><dd className="num">{compactUsd(s.volume24h)}</dd></div> : null}
            <div><dt>Ink block</dt><dd className="num">{val(s.block ? num(s.block) : null)}</dd></div>
          </dl>
          <p className="small muted">
            <InkAge sentence />
            {s.usdFrom ? ` ${PRICE_NOTE[s.usdFrom]}${now - s.usdAt > USD_OLD_MS ? ` Checked ${ago(s.usdAt, now)}.` : ''}` : ''}
            {s.atLaunchPrice ? ' The pool still sits at its launch price.' : ''}
          </p>
        </div>
      </div>
    </section>
  )
}

export function Verify() {
  const s = useStore(ink, (v) => v)
  return (
    <section id="verify" className="wrap section" aria-labelledby="verify-title">
      <div className="head">
        <h2 id="verify-title">Check it yourself</h2>
        <p>Each address opens on the Ink explorer. INKMEX itself has no contract: paper trades never touch the chain.</p>
      </div>
      <div className="panel">
        <div className="official">
          <div>
            <h3>{INKCU.name} ({INKCU.symbol})</h3>
            <p>This is the only official Tokenized Copper contract.</p>
          </div>
          <div className="address">
            <code>{INKCU.address}</code>
            <CopyButton text={INKCU.address} label="Copy contract address" />
            <Out className="btn" href={`${EXPLORER}/address/${INKCU.address}`}>Open on explorer</Out>
          </div>
        </div>
        <ul className="proofs">
          {PROOFS.map((p) => (
            <li key={p.value}>
              <div><b>{p.name}</b><p>{p.role}</p></div>
              <div className="address">
                <Out className="link num" href={proofUrl(p)}>{shortHex(p.value)}</Out>
                <CopyButton text={p.value} label={`Copy ${p.name} ${p.kind === 'tx' ? 'hash' : 'address'}`} compact />
              </div>
            </li>
          ))}
          <li><div><b>Liquidity lock</b><p>None known. We have not confirmed any lock.</p></div></li>
          <li><div><b>Official project wallet</b><p>None published. The launch wallet above is only the address that sent the launch.</p></div></li>
        </ul>
      </div>
      <div className="facts">
        <h3>What the launch did</h3>
        <p>The launch transaction created 1,000,000,000 tokens and added nearly all of them to a Uniswap v4 pool against $STONKPAD. That is all we have confirmed on chain. We list no fees, buybacks or payouts because none have been verified. {s.name && s.name !== INKCU.name ? <>If you read the token’s name field yourself, it says <code className="num">{s.name}</code> with a stray mark at the end. It is the same contract.</> : null}</p>
      </div>
    </section>
  )
}
