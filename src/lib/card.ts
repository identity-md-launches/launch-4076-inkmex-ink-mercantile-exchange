import { dayUtc, num, signedPct } from './format'
import type { Result } from './share'

/** Draws the 1200 x 630 result card as a PNG. */
export async function drawCard(r: Result): Promise<Blob> {
  const sans = (w: number, px: number) => `${w} ${px}px "Geist Variable", system-ui, sans-serif`
  const mono = (w: number, px: number) => `${w} ${px}px "Geist Mono Variable", ui-monospace, monospace`
  await Promise.all([document.fonts.load(sans(600, 48)), document.fonts.load(mono(500, 48))]).catch(() => {})
  const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
  const c = document.createElement('canvas')
  c.width = 1200
  c.height = 630
  const g = c.getContext('2d')
  if (!g) throw new Error('No canvas')
  g.fillStyle = css('--bg')
  g.fillRect(0, 0, 1200, 630)
  g.fillStyle = css('--surface')
  g.strokeStyle = css('--line')
  g.lineWidth = 2
  g.beginPath()
  g.roundRect(40, 40, 1120, 550, 24)
  g.fill()
  g.stroke()

  g.fillStyle = css('--accent')
  g.beginPath()
  g.roundRect(88, 88, 48, 48, 11)
  g.fill()
  g.fillStyle = css('--on-accent')
  g.beginPath()
  g.roundRect(105, 102, 14, 20, 2.5)
  g.fill()
  g.fillRect(110.2, 95, 3.6, 34)
  g.fillStyle = css('--text')
  g.font = sans(600, 32)
  g.fillText('INKMEX', 152, 124)
  g.textAlign = 'right'
  g.fillStyle = css('--text-2')
  g.font = sans(400, 24)
  g.fillText('Paper trading, play money', 1112, 121)

  g.textAlign = 'left'
  g.fillStyle = css('--text')
  g.font = sans(600, 44)
  g.fillText(r.name, 88, 250, 1024)
  g.fillStyle = css(r.ret > 0 ? '--gain' : r.ret < 0 ? '--loss' : '--text')
  g.font = mono(500, 136)
  g.fillText(signedPct(r.ret), 80, 396, 1040)

  const facts = [
    ['Trades', num(r.trades)],
    ['Win rate', r.winRate === null ? 'No trades' : `${num(r.winRate * 100)}%`],
    ['Dates', dayUtc(r.startedAt) === dayUtc(r.at) ? dayUtc(r.at) : `${dayUtc(r.startedAt)} to ${dayUtc(r.at)}`],
  ]
  facts.forEach(([k, v], i) => {
    const x = 88 + i * 300
    g.fillStyle = css('--text-2')
    g.font = sans(400, 24)
    g.fillText(k, x, 484)
    g.fillStyle = css('--text')
    g.font = mono(500, 32)
    g.fillText(v, x, 526)
  })
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No image'))), 'image/png'))
}
