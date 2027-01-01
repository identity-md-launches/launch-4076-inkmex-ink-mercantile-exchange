# INKMEX design

How the site looks and behaves, taken from the source. Tokens and every shared style live in `src/styles.css`; components live in `src/components/`.

## Overview

INKMEX is a paper trading terminal for people who want the feel of a futures desk without the money. It looks like an exchange, not a game: near-black background, layered flat panels, hairline borders, and dense, aligned numbers. One idea carries it: every commodity is a stamped tile (`Au`, `Cu`, `CL`), used the same way in the picker, board, search, positions and $INKCU listing. A listed commodity gets the first two characters of its ticker.

Rules that apply everywhere:

- Ink purple means "interactive" or "selected". It never decorates static text, apart from the second half of the main headline.
- Green and red appear only for gains, losses and price direction. Long and short buttons use purple, not green and red.
- Every number is live, carries its time, or says "Unavailable". A price that is not from Hyperliquid also carries its source: "Spot fallback" or "Simulated (local)".
- Panels are dense (4 and 8 px steps). Sections are far apart (96 px, 72 px on phones).

The hero and the terminal grid belong to the home page only. The page head, panels, tables and forms are for any page.

## Colors

All in `:root`, hex notation. Ratios are computed from the declared token pair.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0f0e12` | Page, header, wells inside fields |
| `--surface` | `#15141a` | Panels, ticker, dialogs |
| `--raised` / `--raised-2` | `#1c1a23` / `#282531` | Buttons, tooltips / hover, toasts, skeletons |
| `--line-soft` / `--line` | `#1f1d26` / `#292633` | Row rules / panel borders and dividers |
| `--line-strong` | `#4a4559` | Button, tile and dialog borders |
| `--line-control` | `#716a86` | Borders of text fields (3.5:1 on surface) |
| `--text` | `#f2f0f7` | Primary text (17.0:1 on bg) |
| `--text-2` | `#b6b1c3` | Supporting text (8.8:1 on surface) |
| `--text-3` | `#948ea4` | Labels and captions (5.8:1 on surface, 4.8:1 on raised-2) |
| `--accent` / `--accent-hover` | `#7132f5` / `#7f47f7` | The one filled action (white text 6.0:1 / 5.1:1) |
| `--accent-text` | `#bda6ff` | Links, focus ring, headline tint (9.2:1 on bg) |
| `--accent-line` | `#9469fa` | Selected borders, active underlines, sparklines, live dot |
| `--accent-soft` | `#231a3c` | Selected background |
| `--accent-fade` | accent at 28% | Area chart fill |
| `--gain` / `--loss` | `#63bd92` / `#e5848a` | Gain and loss text (8.0:1 / 7.0:1 on surface) |
| `--gain-solid` / `--loss-solid` | `#4a9f78` / `#c8626a` | Candles, ladder marks |
| `--gain-soft` / `--loss-soft` | `#1c3b30` / `#45262c` | The brief tint behind a price that changed |

There is no light theme.

## Typography

- **Geist** (variable, `--sans`) for interface and prose. **Geist Mono** (variable, `--mono`) for prices, P&L, sizes and addresses, always through `.num` (tabular figures, no wrapping). Both are bundled from `@fontsource-variable/*`, latin subset.
- Weights: 400 body, 500 controls and emphasis, 600 headings.

| Token | Size | Use |
| --- | --- | --- |
| `--fs-label` | 12 px | Labels, captions, table heads |
| `--fs-ui` | 14 px | Controls, tables, panel text |
| `--fs-body` | 16 px | Prose, subheads, all inputs on phones |
| `--fs-lead` | 20 px | Hero sentence, main prices, dialog titles |
| `--fs-title` | 28 px | Page and section headings, tracking -0.03em |
| `--fs-display` | 52 px, 40 px on phones | The one headline, tracking -0.04em |

Small uppercase labels (`.label`, `.data thead th`, `.figures dt`, `.depth th`) track at 0.03em and are used only inside data panels, never above a heading. Prose is capped at 68 to 75 characters. Headings use `text-wrap: balance`, paragraphs `pretty`.

## Layout

- `.wrap` sets the column: 1408 px maximum, 24 px gutters, 16 px on phones, plus safe areas.
- `.section` adds the space above a section. `.head` holds a heading and one or two sentences.
- `.strip` sits directly above the terminal and scrolls inside itself. On phones it runs to the screen edges, so the next market is cut off and shows there is more.
- `#trade` has a negative `scroll-margin-top`, so choosing a market brings the strip and the whole terminal into view under the header.
- `.terminal` is a CSS grid: chart, order book (232 px), ticket (336 px).

Breakpoints are in `rem`, so they also respond to a larger browser font size:

| Below | What changes |
| --- | --- |
| 1240 px | The order book moves under the chart as two columns of five levels. Live numbers wrap to two rows. |
| 1080 px | The nav becomes a menu sheet. Index price and volume leave the terminal bar; a listed commodity keeps its supply, cap and feed on a row of their own (`.bar[data-custom]`), and its cap moves under its name on the board. The board's Feed column is hidden, so an old price carries its time in its own cell. `.data.stack` tables become cards with labeled values. |
| 860 px | One column. Controls grow to 44 px. The ticket becomes a bottom sheet opened by the sticky "Go short / Go long" dock, which stays while the terminal is on screen. |
| 600 px | Board and leaderboard drop secondary columns; the 24h change moves under the price. |
| 390 px | Sparklines are hidden. |
| 380 px | The chart toolbar wraps to two rows. |

Beside the chart, the ticket's submit row (`.ticket-side .ticket-end`) sticks to the bottom of the window, so the order can be placed from any laptop height. The fields, totals and ladder above it are their own box (`.ticket-body`). `useTicketFit` in `Ticket.tsx` shortens that box by whatever part of the ticket is below the window, and it scrolls, so the submit row never covers a field or a figure. It grows back as the page scrolls. At the top of the page the strip pushes part of the ticket below the window, so the totals and ladder take a short scroll; once a market is chosen the terminal moves up and the whole ticket fits a 900 px tall window. Windows 800 px tall or less (`max-height: 50rem`) use a tighter hero and 32 px ticket controls. In the phone sheet the submit row sticks to the bottom of the dialog. The chart bar, chart note and ladder reserve their full height, so loading or typing a level moves nothing.

On touch screens (`hover: none`) the menu does not offer keyboard shortcuts.

The page never scrolls sideways. Checked in Chromium at 320, 360, 390, 768, 1024 and 1440, with the price feed up and down.

## Elevation & Depth

Flat. Depth comes from `--bg`, `--surface`, `--raised` and hairline borders. Only toasts have a shadow. Dialogs are native `<dialog>` elements over a dark backdrop. Stacking: dock 10, header 20, toasts 40, skip link 50.

## Shapes

`--r-panel` 12 px for panels and dialogs, `--r-control` 8 px for buttons and fields, `--r-small` 6 px for chips, tiles and segments. Phone sheets use 16 px on their top corners.

## Motion

State changes take 150 to 250 ms with `--ease`. Changed prices tint for 250 ms (`Flash`). The last candle eases to each new price over 200 ms. The ticker pauses on hover, on keyboard focus and with its own button. All keyframes sit inside `prefers-reduced-motion: no-preference`; with reduced motion the ticker is a still row that can be scrolled by hand.

## Components

| Component | Source | Notes |
| --- | --- | --- |
| Button | `.btn` | Variants `.btn-primary` (one per view), `.btn-danger`, `.btn-quiet`, `.btn-small`, `.btn-icon`, `.btn-wide`. Presses to 0.96. |
| `Segmented` | `bits.tsx` | Radio group in a fieldset. Arrow keys come from the browser. |
| `Modal` | `bits.tsx` | Native modal dialog: focus trap, Esc, backdrop close, focus returns to the opener. Mark the first focus with `data-autofocus`. |
| `Tile` | `bits.tsx` | Commodity mark. `large` adds the atomic number. |
| `MarketPrice`, `Flash`, `Signed` | `bits.tsx` | Price with skeleton and "Unavailable" states; change tint; gain or loss color with a sign. |
| `Freshness`, `InkAge` | `bits.tsx`, `Hero.tsx` | "Live", "Spot fallback", "Simulated (local)" (the words are in `SOURCE`), "Last price 1 Jan, 01:36 UTC", "read from Ink just now". Give `InkAge` the older time when a figure has two sources. |
| `PriceLine` | `bits.tsx` | One line under a main price: 24h change and "Live", or "Last 1 Jan, 01:36 UTC" once the price is old. |
| `SourceNote` | `bits.tsx` | `Freshness` that appears only while a price is old or is not Hyperliquid's. For lists: strip, board on narrow screens, market search and ticker tape. |
| `Change` | `bits.tsx` | 24h change in percent or `abs`. Skeleton while loading, "Unavailable" when the source has none, nothing with `short`. |
| `Strip` | `Terminal.tsx` | One button per market (`aria-pressed`), then a dashed "+ List commodity" link. Keeps the chosen market in view without moving the page. |
| Market picker | `.picker` in `Terminal.tsx` | Filled and bordered, with the word "Switch". Opens the market search. |
| Listing form | `Launcher` in `Sections.tsx` | `.form-label` (sentence case) above the field, one line below it that is `.form-hint` or, after a failed submit, `.error`. Focus goes to the first error. A `.preview` block follows the typed values. After launch, "Trade now" becomes the one filled button and takes focus. |
| Inline hint | `.hint` | Advice beside a control that is not an error, such as a contract the balance cannot cover. |
| `TapeItem` | `Header.tsx` | Name, price, and the 24h change while live or the `SourceNote` once old, so each price carries its own time. The $INKCU item shows the Ink block while that read is fresh, and "read 6 min ago" once the dollar price is older than 3 minutes (`usdReadAt` in `ink.ts`). |
| `CopyButton`, `Out` | `bits.tsx` | Copy with confirmation; external link with a new-tab note. |
| `Ladder` | `Ticket.tsx` | Levels of one order or position, highest price first, with P&L at each. Always four rows: an empty level reads "None", a rejected one "Not valid". Run levels through `soundLevels` first. Always captioned as derived. |
| Tables | `.data` in `styles.css` | First column left, the rest right. Add `.stack` and `data-label` for cards on narrow screens. |
| Empty, error, notice | `.empty`, `.error`, `.notice` | Say what this is and what to do next. |
| Toasts | `Overlays.tsx` | Bottom left, or under the header on phones. Liquidations and triggered stops stay until dismissed. |
| Chart | `Chart.tsx` | TradingView Lightweight Charts, loaded on demand, colored from the tokens. Every level line is named on the axis, drafts as "Draft stop" and so on; a line outside the view has no label. If liquidation is outside the view, the note below says its price and points to Levels. |
| Step diagrams | `DIAGRAMS` in `Sections.tsx` | 208 × 104 drawings shown at natural size, with real 12 px labels (`.d-label`, `.d-on` for the main one). No prices in them. |

Focus is a 2 px `--accent-text` ring with a 2 px offset, on `:focus-visible` only.

## Do's and Don'ts

- Do link to a market with `href="#trade"` and `openOnClick(id)` from `ui.ts`. It selects, scrolls (instantly under reduced motion) and moves focus.
- Do read the market list from `allMarkets`, never from `MARKETS`, which holds only the built-in eight. Show past trades through `marketOf`, because their market may be gone.
- Don't call a simulated or spot price "live".
- Do start a new page with `.wrap.page`, then `.head` with an `h1 tabIndex={-1}`, then `.panel.pad` blocks. Add its hash to `readHash` and `TITLES` in `App.tsx`, and to `NAV` in `Header.tsx`.
- Do show a price through `MarketPrice` with `Freshness`, `PriceLine` or `SourceNote` beside it, at every width.
- Do keep one `.btn-primary` per view.
- Don't use green or red for buttons, warnings or decoration.
- Don't add a seventh type size or a second accent color.
- Don't put an uppercase label above a heading.
- Don't show a number without a source. Use "Unavailable".
