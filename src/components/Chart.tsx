import { AreaSeries, CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { MARKET, isLocal } from '../config/markets'
import { liquidationPrice, quoteOrder, soundLevels, type Candle } from '../lib/engine'
import { INTERVAL_MS, connection, fetchCandles, quotes, watchCandles, type Interval } from '../lib/feed'
import { dateTimeUtc, dayUtc, num, signedPct, tone } from '../lib/format'
import { useStore } from '../lib/store'
import { RANGES, range, reducedMotion, ticket, toOrder, type Range } from '../lib/ui'
import { ChartSkeleton } from './bits'
import { useAccount } from './Header'

const PLAN: Record<Range, { interval: Interval; span: number; words: string; candle: string }> = {
  '1H': { interval: '1m', span: 3_600_000, words: 'the last hour', candle: '1-minute' },
  '1D': { interval: '15m', span: 86_400_000, words: 'the last day', candle: '15-minute' },
  '1W': { interval: '1h', span: 7 * 86_400_000, words: 'the last week', candle: '1-hour' },
  '1M': { interval: '4h', span: 30 * 86_400_000, words: 'the last month', candle: '4-hour' },
  '1Y': { interval: '1d', span: 365 * 86_400_000, words: 'the last year', candle: '1-day' },
}
type Mode = 'candles' | 'area'
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const sec = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp

interface Level { price: number; title: string; color: string; style: LineStyle }

export default function Chart() {
  const market = MARKET[useStore(ticket, (t) => t.market)]
  const r = useStore(range, (v) => v)
  const [mode, setMode] = useState<Mode>('candles')
  const [fit, setFit] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [hover, setHover] = useState<{ c: Candle; x: number; y: number; w: number } | null>(null)
  const [summary, setSummary] = useState('')

  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<IChartApi | null>(null)
  const series = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Area'> | null>(null)
  const data = useRef<Candle[]>([])
  const levels = useRef<number[]>([])
  const fitRef = useRef(fit)
  fitRef.current = fit
  const nowLine = useRef<IPriceLine | null>(null)

  // Position and draft-order levels.
  const { a } = useAccount()
  const t = useStore(ticket, (v) => v)
  const lines: { price: number | null; title: string; kind: 'entry' | 'liq' | 'stop' | 'take'; draft?: boolean }[] = []
  for (const p of a.positions.filter((x) => x.market === market.id)) {
    const side = p.side === 'long' ? 'Long' : 'Short'
    lines.push({ price: p.entry, title: `${side} entry`, kind: 'entry' }, { price: liquidationPrice(p.side, p.entry, p.leverage), title: 'Liquidation', kind: 'liq' }, { price: p.stop, title: 'Stop-loss', kind: 'stop' }, { price: p.take, title: 'Take-profit', kind: 'take' })
  }
  const order = toOrder(t)
  const mid = quotes.get()[market.id]?.price
  if (mid) {
    const { liq } = quoteOrder({ ...order, contracts: 1 }, mid)
    const draft = soundLevels(t.side, mid, liq, order.stop, order.take)
    lines.push({ price: liq, title: 'Draft liquidation', kind: 'liq', draft: true }, { price: draft.stop, title: 'Draft stop', kind: 'stop', draft: true }, { price: draft.take, title: 'Draft target', kind: 'take', draft: true })
  }
  const valid = lines.filter((l): l is typeof l & { price: number } => l.price !== null && Number.isFinite(l.price) && l.price > 0)
  const linesKey = JSON.stringify(valid.map((l) => [+l.price.toFixed(market.decimals), l.title, l.kind, l.draft]))

  // One chart instance for the life of the component.
  useEffect(() => {
    const text = css('--text-3')
    const c = createChart(box.current!, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: css('--surface') }, textColor: text, fontFamily: "'Geist Mono Variable', monospace", fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css('--line-soft') } },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.12, bottom: 0.1 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 2, fixLeftEdge: true },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: css('--line-strong'), labelBackgroundColor: css('--raised-2') }, horzLine: { color: css('--line-strong'), labelBackgroundColor: css('--raised-2') } },
      // The page keeps its own scrolling: no wheel zoom, no vertical drag.
      handleScroll: { mouseWheel: false, vertTouchDrag: false, horzTouchDrag: true, pressedMouseMove: true },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    })
    chart.current = c
    c.subscribeCrosshairMove((e) => {
      const at = e.time === undefined || !e.point ? null : data.current.find((k) => sec(k.t) === e.time)
      setHover(at && e.point ? { c: at, x: e.point.x, y: e.point.y, w: box.current?.clientWidth ?? 0 } : null)
    })
    return () => {
      c.remove()
      chart.current = null
      series.current = null
    }
  }, [])

  // History, then live updates for the last candle.
  useEffect(() => {
    const c = chart.current!
    const plan = PLAN[r]
    const abort = new AbortController()
    let stop = () => {}
    let frame = 0
    setState('loading')
    setHover(null)
    const point = (k: Candle) => (mode === 'candles' ? { time: sec(k.t), open: k.o, high: k.h, low: k.l, close: k.c } : { time: sec(k.t), value: k.c })

    fetchCandles(market.coin, plan.interval, Date.now() - plan.span, abort.signal).then((rows) => {
      if (abort.signal.aborted) return
      if (!rows.length) throw new Error('No candles')
      if (series.current) c.removeSeries(series.current)
      nowLine.current = null
      const common = {
        priceFormat: { type: 'custom' as const, formatter: (v: number) => num(v, market.decimals), minMove: 10 ** -market.decimals },
        lastValueVisible: false,
        priceLineVisible: false,
        autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
          const info = base()
          if (!fitRef.current || !info?.priceRange || !levels.current.length) return info
          return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, ...levels.current), maxValue: Math.max(info.priceRange.maxValue, ...levels.current) } }
        },
      }
      const s = mode === 'candles'
        ? c.addSeries(CandlestickSeries, { ...common, upColor: css('--gain-solid'), downColor: css('--loss-solid'), wickUpColor: css('--gain-solid'), wickDownColor: css('--loss-solid'), borderVisible: false })
        : c.addSeries(AreaSeries, { ...common, lineColor: css('--accent-line'), lineWidth: 2, topColor: css('--accent-fade'), bottomColor: 'transparent' })
      series.current = s as ISeriesApi<'Candlestick'>
      data.current = rows
      // An area needs two points to be seen, so a market's first bar is drawn from its open to its close.
      const first = mode === 'area' && rows.length === 1 ? [{ ...rows[0], t: rows[0].t - INTERVAL_MS[plan.interval], c: rows[0].o }] : []
      ;(s as ISeriesApi<'Candlestick'>).setData([...first, ...rows].map(point) as never)
      // A young local market has few bars. Keep them at a normal width on the right instead of stretching them.
      const few = isLocal(market.coin) && rows.length < 40
      c.timeScale().applyOptions({ timeVisible: r !== '1Y' && r !== '1M', fixLeftEdge: !few })
      c.priceScale('right').applyOptions({ autoScale: true })
      c.timeScale().fitContent()
      if (few) c.timeScale().setVisibleLogicalRange({ from: rows.length - 40, to: rows.length + 2 })
      const px = quotes.get()[market.id]?.price ?? rows.at(-1)!.c
      nowLine.current = s.createPriceLine({ price: px, color: css('--accent-line'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, axisLabelColor: css('--accent'), axisLabelTextColor: css('--on-accent'), title: '' })
      const lo = Math.min(...rows.map((k) => k.l))
      const hi = Math.max(...rows.map((k) => k.h))
      setSummary(`${market.name}, ${plan.words}: low ${num(lo, market.decimals)}, high ${num(hi, market.decimals)}, latest ${num(rows.at(-1)!.c, market.decimals)}.`)
      setState('ready')

      // Ease the last close and the price line to each new value over 200 ms.
      let shown = rows.at(-1)!.c
      const draw = (k: Candle) => {
        cancelAnimationFrame(frame)
        const from = shown
        const t0 = performance.now()
        const dur = reducedMotion() || document.hidden ? 0 : 200
        const step = (now: number) => {
          const p = dur ? Math.min(1, Math.max(0, (now - t0) / dur)) : 1
          shown = from + (k.c - from) * (1 - (1 - p) ** 3)
          ;(s as ISeriesApi<'Candlestick'>).update(point({ ...k, c: shown, h: Math.max(k.h, shown), l: Math.min(k.l, shown) }) as never)
          if (p < 1) frame = requestAnimationFrame(step)
        }
        step(t0)
      }
      const unwatch = watchCandles(market.coin, plan.interval, (k) => {
        const tail = data.current.at(-1)!
        if (k.t < tail.t) return
        if (k.t === tail.t) data.current[data.current.length - 1] = k
        else {
          data.current.push(k)
          shown = k.o
        }
        draw(k)
      })
      const unquote = quotes.subscribe(() => {
        const q = quotes.get()[market.id]
        if (q) nowLine.current?.applyOptions({ price: q.price })
      })
      stop = () => {
        unwatch()
        unquote()
        cancelAnimationFrame(frame)
      }
    }).catch(() => {
      if (!abort.signal.aborted) setState('error')
    })
    return () => {
      abort.abort()
      stop()
    }
  }, [market, r, mode, attempt])

  // History that failed because Hyperliquid was away loads by itself once it is back.
  const conn = useStore(connection, (v) => v)
  const up = conn === 'stream' || conn === 'polling'
  useEffect(() => {
    if (up && state === 'error') setAttempt((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [up])

  // The chart pins overlapping axis labels to its edge, which would put an off-view price beside the wrong scale value.
  const drawn = useRef<{ line: IPriceLine; price: number }[]>([])
  const inView = (price: number) => {
    const y = series.current?.priceToCoordinate(price) ?? null
    return y === null || !chart.current || (y >= 0 && y <= chart.current.paneSize().height)
  }

  // Level lines follow positions and the order being written.
  useEffect(() => {
    const s = series.current
    if (!s || state !== 'ready') return
    const colors = { entry: css('--accent-text'), liq: css('--text'), stop: css('--loss'), take: css('--gain') }
    const made: IPriceLine[] = valid.map((l) => {
      const line: Level = { price: l.price, title: l.title, color: colors[l.kind], style: l.draft ? LineStyle.SparseDotted : l.kind === 'entry' ? LineStyle.Solid : LineStyle.Dashed }
      return s.createPriceLine({ price: line.price, title: line.title, color: line.color, lineStyle: line.style, lineWidth: 1, axisLabelVisible: inView(line.price), axisLabelColor: css('--raised-2'), axisLabelTextColor: line.color })
    })
    drawn.current = made.map((line, i) => ({ line, price: valid[i].price }))
    levels.current = valid.map((l) => l.price)
    chart.current?.priceScale('right').applyOptions({ autoScale: true })
    return () => {
      drawn.current = []
      if (series.current === s) made.forEach((l) => s.removePriceLine(l))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linesKey, state, mode, fit])

  // Liquidation is often far outside the candles. Name the first one that is, open positions before the draft.
  const [hidden, setHidden] = useState<{ price: number; draft?: boolean } | null>(null)
  const liqs = useRef<typeof valid>([])
  liqs.current = valid.filter((l) => l.kind === 'liq')
  const look = useRef(() => {})
  look.current = () => {
    for (const { line, price } of drawn.current) {
      const show = inView(price)
      if (line.options().axisLabelVisible !== show) line.applyOptions({ axisLabelVisible: show })
    }
    if (state !== 'ready' || fit) return setHidden(null)
    const out = liqs.current.find((l) => !inView(l.price))
    setHidden((h) => (h?.price === out?.price && h?.draft === out?.draft ? h : out ? { price: out.price, draft: out.draft } : null))
  }
  // The chart settles its price scale while drawing, so look one frame later.
  useEffect(() => {
    const f = requestAnimationFrame(() => look.current())
    return () => cancelAnimationFrame(f)
  })
  useEffect(() => {
    const scale = chart.current!.timeScale()
    let f = 0
    const on = () => {
      cancelAnimationFrame(f)
      f = requestAnimationFrame(() => look.current())
    }
    scale.subscribeVisibleLogicalRangeChange(on)
    return () => {
      cancelAnimationFrame(f)
      if (chart.current) scale.unsubscribeVisibleLogicalRangeChange(on)
    }
  }, [])

  return (
    <div className="chart">
      <div className="chart-bar">
        <div className="chips" role="group" aria-label="Time range">
          {RANGES.map((x) => <button key={x} type="button" aria-pressed={x === r} onClick={() => range.set(x)}>{x}</button>)}
        </div>
        <div className="chips" role="group" aria-label="Chart style">
          <button type="button" aria-pressed={mode === 'candles'} onClick={() => setMode('candles')}>Candles</button>
          <button type="button" aria-pressed={mode === 'area'} onClick={() => setMode('area')}>Area</button>
        </div>
        <div className="chips chips-end">
          <button type="button" aria-pressed={fit} title="Zoom out until entry, liquidation, stop-loss and take-profit lines are in view" onClick={() => setFit(!fit)}>Levels</button>
        </div>
      </div>
      <div className="chart-box">
        <div ref={box} className="chart-canvas" role="img" aria-label={state === 'ready' ? `Price chart. ${summary}` : 'Price chart, loading'} />
        {state === 'loading' ? <ChartSkeleton /> : null}
        {state === 'error' ? (
          <div className="chart-over" role="alert">
            <p className="strong">Price history did not load</p>
            <p className="muted">{up || conn === 'connecting' ? 'Check your connection, then load it again.' : 'Hyperliquid cannot be reached. The chart loads when it is back.'}</p>
            <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>Load history again</button>
          </div>
        ) : null}
        {hover && state === 'ready' ? (
          <div className="chart-tip" style={{ transform: `translate(${hover.x > hover.w / 2 ? Math.max(4, hover.x - 172) : hover.x + 16}px, ${Math.max(4, hover.y - 110)}px)` }}>
            <p>{r === '1Y' ? dayUtc(hover.c.t) : dateTimeUtc(hover.c.t)}</p>
            <dl>
              <dt>Open</dt><dd>{num(hover.c.o, market.decimals)}</dd>
              <dt>High</dt><dd>{num(hover.c.h, market.decimals)}</dd>
              <dt>Low</dt><dd>{num(hover.c.l, market.decimals)}</dd>
              <dt>Close</dt><dd>{num(hover.c.c, market.decimals)}</dd>
              <dt>Change</dt><dd className={tone(hover.c.c - hover.c.o)}>{signedPct(hover.c.c / hover.c.o - 1)}</dd>
            </dl>
          </div>
        ) : null}
      </div>
      <p className="chart-note">{hidden ? <><span className="chart-far">{hidden.draft ? 'Draft liquidation' : 'Liquidation'} <span className="num">{num(hidden.price, market.decimals)}</span> is outside this view. Choose Levels to show it.</span> </> : null}{isLocal(market.coin) ? `${PLAN[r].candle} candles. Simulated local paper market, recorded in this browser.` : `${PLAN[r].candle} candles from Hyperliquid, ${market.coin}.`} Times in UTC.</p>
    </div>
  )
}
