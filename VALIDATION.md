# Validation

Worker-side checks of the production export in `dist/`, run on 1 January 2027. They are this build's own results, not an independent certification.

## Scope and assumptions

Reviewed: the home page (terminal, account, quote board, $INKCU, how it works, check it yourself, questions, risks), the leaderboard, the listing page, and every dialog. The export was served over HTTP under `/preview/` and opened in headless Chromium with the real feeds.

Choices made where the brief left room:

- Prices come from Hyperliquid's XYZ perpetuals because they are the only free, browser-callable source found that has live prices, real candles and a real order book. Copper read 6.00 there while the last COMEX price shown elsewhere was 6.03.
- Brent takes the optional eighth slot. Corn, wheat and coffee were left out: the Hyperliquid versions are delisted, and Pyth lists them but its history endpoint answered 404.
- There is no shared backend, so the leaderboard is local with shareable result links, labeled self-reported.

## Commands and results

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 20 of 20 passed |
| `npm run build` | Passed. `dist/` is about 0.8 MB |
| Interaction script, this revision | 38 of 38 passed |
| Horizontal overflow at 320, 360, 390, 768, 1024, 1440, feed up and feed down | None |
| Text at 200% (browser font size 32 px, 640, 720 and 1440 wide), feed up and feed down | No overflow. The previous export overflowed at 640 with the feed down |
| Layout shift on load, first visit | 0.005 at 1440, 0.005 at 390, 0.016 at 360 |
| Layout shift on load, returning with five-hour-old prices | 0.013 at 1440, 0.012 at 390, 0.023 at 360 (before this revision: 0.022, 0.073, 0.052) |
| Reduced motion | No running animations |
| 390 wide, 1.6 Mbps, 150 ms latency, 4x CPU slowdown | First round only, not repeated: first paint 0.95 s, live prices about 4.6 s |
| Design probe `taste@1` | 13 of 16 |

This revision's script covered: search and market stepping by keyboard, direction, leverage and size keys, no shortcuts while typing, a level that is not valid, review, cancel and confirm, the liquidation note and Levels, free balance, reload, partial and full close, history, reset, the help panel, the leaderboard and listing pages, orders refused while prices are old, and the state with no prices at all.

The first round's longer script (39 of 39 then, not repeated in full) also covered: search, market stepping, direction, leverage and size from the keyboard; no shortcuts while typing; a rejected stop-loss with focus moved to it; review, cancel and confirm; margin and balance figures; crosshair tooltip; partial and full close; trade history; reload; joining the week; the result card and link, opened in a second browser profile; a bad link; reset; section highlighting; the phone ticket sheet; a live liquidation; a stop-loss applied from history after time away; cached prices with their time; refused orders while prices are old; and the state with no prices at all.

### Probe checks that did not pass

| Check | Why it stands |
| --- | --- |
| casing | The brief asks for "small uppercase labels" in data tables. They appear only inside panels, never above headings. |
| repetition | The brief asks for a scrolling ticker tape. It pauses on hover, on focus and with a button, and is still under reduced motion. |
| eyebrows | False positive: it reads ticker prices and percentage changes as labels above the headline and the next number. |

## Revision after independent review

Each report was reproduced on the previous export in Chromium before anything changed, then measured again on the new one.

| Report | Before | After |
| --- | --- | --- |
| Feed down on phones | Price at 358 to 457 in a panel ending at 374; page 386 wide at 360 and 320 | Price whole and inside the panel, no sideways scroll at any tested width |
| Old prices without a time | 8 of 8 board rows below 1080, search and tape | Time on every board row, every search result and the start of the tape |
| $INKCU age | "just now" over a 6-minute-old dollar price | "read from Ink 6 min ago" in the hero, and the same age on the value cell and tape |
| Review button on laptops | y 837 to 877, and 52 px lower after typing levels | Inside the window at 1366×768, 1280×720, 1440×900 and 1100×768; typing levels moves nothing |
| Chart lines | Drafts unnamed, liquidation out of view without a word | Drafts named, and a note gives the liquidation price and points to Levels |
| Copper spot check | 5.4147 beside 6.0520 | Removed for copper only |
| How it works diagrams | Gray bars | Labeled |
| Stop-loss on the wrong side | Shown as +$3,578.20 in green | "Not valid", in the ticket, review and manage dialogs; not drawn on the chart |
| Percentages without a period | "+7.92% Live" | "+7.92% 24h Live"; the tape says "in 24h" to screen readers |
| Keyboard hints on phones | Menu button and step 1 | Button hidden on touch screens, sentence rewritten |
| Chart buttons on phones | 36 px tall | 44 px tall, still 34 to 58 px wide |

Also fixed: the search dialog scrolled sideways by 6 px at 360 (`src/styles.css`, `.modal-in`), and the account notice about old prices now gives their time.

Two side effects of these fixes were found and repaired:

- `src/components/bits.tsx`, `PriceLine`: with both the 24h change and a full timestamp, the hero was two lines taller until the feed connected, and layout shift at 390 rose to 0.148. An old price now shows its time in place of the change, on one line.
- `src/styles.css`, `.ticket`: the sticky button covered the Stop-loss row at 1440×900 and the probe's layout check failed. Free balance moved beside the Contracts label and gaps went from 11 to 8 px, so the whole ticket fits. On shorter windows the button still covers the ladder until you scroll.

## Better Interface review

| Domain | Coverage |
| --- | --- |
| Accessibility | Checked: native controls, labels, focus order of the first 48 stops, visible rings, focus return, live regions, target sizes, reduced motion, text at 200% |
| Layout | Checked at five widths, with long, missing and old values |
| Writing | Checked from source: labels match actions, errors say what to do |
| Typography | Checked: six sizes, two families, three weights, tabular figures |
| Colors | Checked: token pairs computed (see `DESIGN.md`), rendered text contrast passed in the probe |
| UI | Checked: hover, focus, pressed, loading, empty, error, stale and confirmation states |

Findings, all fixed and rechecked:

| Severity | Where | Problem | Fix |
| --- | --- | --- | --- |
| High | `src/styles.css`, `.board .only-small`, `.spark` | At 390 wide the board overflowed, which also pushed the trade buttons off the first screen | Column hidden by a stronger rule, smaller sparkline |
| High | `src/styles.css`, `.depth td` | Order book bars covered the sizes, and the widest covered its price | Bars placed behind both columns |
| Medium | `src/lib/ink.ts`, `usdTried` | $INKCU read "Unavailable" while its dollar price was still loading | Skeleton until the first lookup ends |
| Medium | `src/styles.css`, `--line-control` | Field borders measured 1.99:1 against the panel | New token at 3.58:1 |
| Medium | `src/styles.css`, media queries | Text at 200% caused sideways scrolling | Breakpoints moved to `rem` |
| Medium | `src/styles.css`, `.toasts` | Confirmations covered the Review button | Moved to the bottom left |
| Medium | `src/lib/feed.ts`, `info` | `AbortSignal.any` is missing in Safari before 17.4, so charts would fail there | Signals joined by hand |
| Low | `src/styles.css`, `.head`, `.data.stack` | Stretched headings and misaligned card values | Alignment corrected |
| Low | `src/components/Terminal.tsx` | Blank chart area while its code loaded | Skeleton shown from the start |

## What was confirmed on Ink

Read through the public RPC: the token's name, symbol and supply; the launch transaction, its sender and the contracts in its logs; the pool and its price. The pool price equals the launch price, and a scan of pool events since launch (about 95% of blocks answered) found no trades. That matches DexScreener returning no data for the pair.

The token's own name field is `` Tokenized Copper` ``, with a stray backtick at the end. The site shows "Tokenized Copper", as the brief asks, and explains the difference under "What the launch did".

## Limitations

- Not run: Safari or Firefox (a WebKit build was present but could not start, because this machine lacks `libevent-2.1`), a physical phone, a screen reader, and browser-native zoom (a 720-wide window stood in for 200%).
- The Ink explorer answers automated requests with a bot check, so its links were built from verified addresses but not opened.
- The repository address was not supplied. The footer offers the source as a download until `site.config.json` has a link.
- `og:image` is relative, because the final address is not known.
- If the site is closed for a long time, catch-up uses coarser candles (1 minute up to 3 days, 5 minutes up to 16 days, then 1 hour). When a level and its opposite fall in one candle, the less favorable one is applied.

Completion: complete for the stated scope, with the limitations above.
