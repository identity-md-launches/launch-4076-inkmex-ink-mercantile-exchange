# INKMEX

The Ink Mercantile Exchange: a parody commodities exchange for paper trading. Real prices, play money, and commodities you can list yourself. No wallet, no deposit, no server. Part of [Berkshire HODLaway](https://berkshirehodlaway.ink).

## Install, preview, rebuild

Needs Node 20.19 or newer.

```sh
npm ci
npm run dev        # develop with reload
npm test           # engine, catch-up, local listings, feed fallback, share links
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
| Spot check for gold, silver, platinum and palladium | `api.gold-api.com`. Shown for comparison, and used as the tradable price of those four while Hyperliquid is down. Left out for copper, where it reads about 10% below the futures |
| Prices and candles of commodities you list | Simulated in the browser. Never sent anywhere |
| $INKCU name, supply, pool price, block | Ink itself, through `rpc-gel.inkonchain.com` or `rpc-qnd.inkonchain.com` |
| $INKCU dollar price | DexScreener. While it lists no trades for the pair, the site multiplies the pool price on Ink by DexScreener's $STONKPAD price, and says so |

These perpetuals follow COMEX and NYMEX futures but are not official exchange prices. A price counts as live for 30 seconds after the feed last confirmed it. After that the site shows the last price with its time and pauses trading.

When a Hyperliquid request fails, including the first, the four metals are fetched from gold-api.com in parallel (8 second limit). Those quotes read "Spot fallback", have no 24h change, volume or index, and run stops and liquidations like any other. The source is saved with the price. Hyperliquid takes over again as soon as it answers. If both fail, the site shows "Unavailable" or the last price with its time.

Corn, wheat and coffee are not listed: no free feed with browser access and real history was found for them. Brent is included instead.

## Listing a commodity

`#list` opens a paper market in this browser: name, ticker, starting price, supply and an optional unit.

- **Price.** Every 3 seconds it moves by up to 0.15% either way, at random, and stays above zero. It is labeled "Simulated (local)". It does not move while the site is closed. Open tabs share one price.
- **Contract.** Full is 50,000 / price rounded down to 1, 2, 2.5 or 5 times a power of ten, 1 unit at least. Mini and Micro are a tenth and a hundredth of it.
- **Candles.** One-minute candles are recorded while the site is open, 1,440 at most, and combined for longer ranges.
- **Limits.** Price $0.000001 to $1 billion, supply up to 1,000 trillion, 40 listings. The last one keeps candles from filling the storage the account needs. `INKCU` is refused as a ticker, because it is a real token shown on this site.
- **Removal.** Not while a position is open. Closed trades keep the market's name in the history.

## How trading works

- Orders fill at the live mid-market price, with no fee, spread or funding.
- Margin is notional value divided by leverage, held per position. Liquidation is the price where the loss equals the margin.
- A full contract follows the COMEX or NYMEX size (100 oz of gold, 1,000 barrels of WTI). Mini is one tenth, micro is one hundredth.
- When you return, `replay` in `src/lib/engine.ts` checks the price history since your last visit and applies any stop-loss, take-profit or liquidation that was reached. Live prices that arrive during that check are tested too, and whichever level was reached first closes the position. Each level reached during the check is written to storage at once, so a reload in the middle loses nothing.
- The account, board, settings and listings are kept in `localStorage`, under keys that start with `inkmex.`. `inkmex.catchup.v1` exists only while a check is unfinished. The leaderboard is local; shared results are self-reported.

## Code map

| Path | What it holds |
| --- | --- |
| `src/lib/engine.ts` | Orders, margin, P&L, liquidation. Pure functions, tested |
| `src/lib/feed.ts` | Prices, candles, order book, spot fallback, simulated markets |
| `src/lib/ink.ts` | $INKCU figures |
| `src/lib/account.ts` | Saved account, leaderboard, catch-up, adding and removing listings |
| `src/config/` | Markets (built-in and listed), contracts, links |
| `src/lib/testing.ts` | Fake browser for the tests: storage, network, clock |
| `src/components/`, `src/styles.css` | Interface, described in [DESIGN.md](DESIGN.md) |

What was checked, with results and limits, is in [VALIDATION.md](VALIDATION.md). Code is MIT licensed. Charts use TradingView Lightweight Charts (Apache 2.0); fonts are Geist and Geist Mono (OFL).
