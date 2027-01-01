# INKMEX

The Ink Mercantile Exchange: a parody commodities exchange for paper trading. Real prices, play money. No wallet, no deposit, no server. Part of [Berkshire HODLaway](https://berkshirehodlaway.ink).

## Install, preview, rebuild

Needs Node 20.19 or newer.

```sh
npm ci
npm run dev        # develop with reload
npm test           # trading engine, competition and share-link tests
npm run typecheck
npm run build      # typecheck, build to dist/, pack the source download
npm run preview    # serve dist/ locally
```

`dist/` is committed and ready for static hosting. All asset URLs are relative and navigation uses hashes, so it works at a gateway subpath or an ENS name. Serve it over HTTP; opening `index.html` as a file will not load the scripts.

## Settings

- **Repository link.** Put the public address in `dist/site.config.json` (and `public/site.config.json`, so a rebuild keeps it): `{ "repositoryUrl": "https://..." }`. Until then the footer offers the source as a download, `dist/source/inkmex-source.tar.gz`.
- **Share image.** `og:image` is relative because the final address is not known here. Some social sites only accept a full URL. Once the site has one, set it in `index.html` and `dist/index.html`.

## Where the numbers come from

All sources are public, need no key and allow browser requests.

| Data | Source |
| --- | --- |
| Prices, 24h change, volume, index price, candles, order book | Hyperliquid, XYZ perpetual markets (`wss://api.hyperliquid.xyz/ws`, with `https://api.hyperliquid.xyz/info` as backup) |
| Spot check for gold, silver, platinum and palladium | `api.gold-api.com`. Shown for comparison, never used to fill orders. Left out for copper, where it reads about 10% below the futures |
| $INKCU name, supply, pool price, block | Ink itself, through `rpc-gel.inkonchain.com` or `rpc-qnd.inkonchain.com` |
| $INKCU dollar price | DexScreener. While it lists no trades for the pair, the site multiplies the pool price on Ink by DexScreener's $STONKPAD price, and says so |

These perpetuals follow COMEX and NYMEX futures but are not official exchange prices. A price counts as live for 30 seconds after the feed last confirmed it. After that the site shows the last price with its time and pauses trading.

Corn, wheat and coffee are not listed: no free feed with browser access and real history was found for them. Brent is included instead.

## How trading works

- Orders fill at the live mid-market price, with no fee, spread or funding.
- Margin is notional value divided by leverage, held per position. Liquidation is the price where the loss equals the margin.
- A full contract follows the COMEX or NYMEX size (100 oz of gold, 1,000 barrels of WTI). Mini is one tenth, micro is one hundredth.
- When you return, `replay` in `src/lib/engine.ts` checks the price history since your last visit and applies any stop-loss, take-profit or liquidation that was reached. Live prices that arrive during that check are tested too, and whichever level was reached first closes the position.
- The account, board and settings are kept in `localStorage`. The leaderboard is local; shared results are self-reported.

## Code map

| Path | What it holds |
| --- | --- |
| `src/lib/engine.ts` | Orders, margin, P&L, liquidation. Pure functions, tested |
| `src/lib/feed.ts` | Prices, candles, order book, fallbacks |
| `src/lib/ink.ts` | $INKCU figures |
| `src/lib/account.ts` | Saved account, leaderboard, catch-up |
| `src/config/` | Markets, contracts, links |
| `src/components/`, `src/styles.css` | Interface, described in [DESIGN.md](DESIGN.md) |

What was checked, with results and limits, is in [VALIDATION.md](VALIDATION.md). Code is MIT licensed. Charts use TradingView Lightweight Charts (Apache 2.0); fonts are Geist and Geist Mono (OFL).
