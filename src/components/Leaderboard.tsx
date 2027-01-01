import { useEffect, useId, useState } from 'react'
import { addShared, board, currentResult, joinCompetition, removeRow, setName, type BoardRow } from '../lib/account'
import { drawCard } from '../lib/card'
import { competitionReturn, themeOf, weekEnd, weekOf, weekStart } from '../lib/competition'
import { dateTimeUtc, dayUtc, num, plural, signedPct } from '../lib/format'
import { codeFrom, encodeResult } from '../lib/share'
import { useStore } from '../lib/store'
import { toast, useNow } from '../lib/ui'
import { CopyButton, Icon, Signed } from './bits'
import { useAccount } from './Header'

const left = (ms: number) => {
  const h = Math.max(0, Math.floor(ms / 3_600_000))
  return h >= 48 ? `${Math.floor(h / 24)} days` : h >= 1 ? plural(h, 'hour') : 'less than an hour'
}

function Week() {
  const { a, prices } = useAccount()
  const now = useNow(60_000)
  const week = weekOf(now)
  const theme = themeOf(week)
  const mine = competitionReturn(a, prices, now)
  const joined = a.competition?.week === week
  const next = themeOf(week + 1)
  return (
    <section className="panel pad week" aria-labelledby="week-title">
      <div>
        <h2 id="week-title">This week: {theme.name}</h2>
        <p>{theme.rule} {dayUtc(weekStart(week))} to {dayUtc(weekEnd(week) - 1)}, ends in {left(weekEnd(week) - now)}.</p>
        <p className="muted small">Pretend only. No entry fee, no prize. Your score is the return on trades opened after you join, kept in this browser. Next week: {next.name}.</p>
      </div>
      {joined && mine ? (
        <dl className="figures figures-2">
          <div><dt>Your week so far</dt><dd><Signed value={mine.ret}>{signedPct(mine.ret)}</Signed></dd></div>
          <div><dt>Closed trades</dt><dd className="num">{mine.trades}</dd></div>
        </dl>
      ) : (
        <div className="week-join">
          {mine?.over ? <p className="small">Your last competition, {themeOf(a.competition!.week).name}: <Signed value={mine.ret}>{signedPct(mine.ret)}</Signed> on closed trades.</p> : null}
          <button type="button" className="btn btn-primary" onClick={() => { joinCompetition(); toast({ title: `Joined ${theme.name}`, body: 'Trades you open from now on count towards your week.' }) }}>Join this week</button>
        </div>
      )}
    </section>
  )
}

function ShareCard() {
  const { a, prices } = useAccount()
  const [name, set] = useState(a.name)
  const [made, setMade] = useState<{ url: string; link: string } | null>(null)
  const [error, setError] = useState('')
  const id = useId()
  useEffect(() => () => { if (made) URL.revokeObjectURL(made.url) }, [made])
  const make = async () => {
    setName(name)
    const r = currentResult({ ...a, name: name.trim() }, prices, Date.now())
    try {
      const blob = await drawCard(r)
      setMade({ url: URL.createObjectURL(blob), link: `${location.href.split('#')[0]}#leaderboard?r=${encodeResult(r)}` })
      setError('')
    } catch {
      setError('The card could not be drawn in this browser. Try another browser.')
    }
  }
  return (
    <section className="panel pad" aria-labelledby="share-title">
      <h2 id="share-title">Share your result</h2>
      <p>Make a card and a link with your return, trade count and dates. Friends can open the link to add you to their board.</p>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); make() }}>
        <div className="field"><label className="label" htmlFor={id}>Name on the card</label><input id={id} className="input" maxLength={24} autoComplete="nickname" name="nickname" placeholder="You" value={name} onChange={(e) => set(e.target.value)} onBlur={() => setName(name)} /></div>
        <button type="submit" className="btn">{made ? 'Update card' : 'Make card'}</button>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {made ? (
        <div className="card-out">
          <img src={made.url} width="1200" height="630" alt={`INKMEX result card for ${name || 'You'}`} />
          <div className="row"><a className="btn" href={made.url} download="inkmex-result.png"><Icon name="down" />Download card</a><CopyButton text={made.link} label="Copy result link" /></div>
        </div>
      ) : null}
    </section>
  )
}

function AddResult({ initial }: { initial: string }) {
  const [text, set] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const id = useId()
  const add = (code: string) => {
    const r = addShared(code)
    if ('error' in r) return setMsg({ ok: false, text: r.error })
    setMsg({ ok: true, text: r.known ? `${r.row.name} is already on your board with this result.` : `Added ${r.row.name} at ${signedPct(r.row.ret)}.` })
    set('')
  }
  useEffect(() => {
    if (!initial) return
    add(initial)
    history.replaceState(null, '', '#leaderboard')
  }, [initial])
  return (
    <section className="panel pad" aria-labelledby="add-title">
      <h2 id="add-title">Add a friend’s result</h2>
      <p>Paste a result link. Shared results are self-reported and cannot be checked.</p>
      <form className="inline" noValidate onSubmit={(e) => { e.preventDefault(); add(codeFrom(text)) }}>
        <div className="field"><label className="label" htmlFor={id}>Result link</label><input id={id} className="input" name="result" autoComplete="off" value={text} aria-invalid={msg && !msg.ok ? true : undefined} aria-describedby={id + 'm'} onChange={(e) => set(e.target.value)} /></div>
        <button type="submit" className="btn">Add result</button>
      </form>
      <p id={id + 'm'} role="status" className={msg && !msg.ok ? 'error' : 'small'}>{msg?.text}</p>
    </section>
  )
}

export function Leaderboard({ code }: { code: string }) {
  const { a, prices } = useAccount()
  const rows = useStore(board, (v) => v)
  const now = useNow(60_000)
  const all: (BoardRow | (ReturnType<typeof currentResult> & { id: string; from: 'now' }))[] = [...rows, { ...currentResult(a, prices, now), id: 'now', from: 'now' as const }].sort((x, y) => y.ret - x.ret)
  const from = { now: 'Trading now', run: 'Earlier run', shared: 'Shared link, self-reported' }
  return (
    <div className="wrap page">
      <div className="head">
        <h1 tabIndex={-1}>Leaderboard</h1>
        <p>Ranked by return, not dollars. This board lives in your browser: your runs, plus results friends share with you.</p>
      </div>
      <Week />
      <div className="panel">
        <table className="data leaders">
          <caption className="sr">Paper traders ranked by return</caption>
          <thead><tr><th scope="col">Rank</th><th scope="col">Trader</th><th scope="col" className="hide-s">Dates</th><th scope="col" className="hide-s">Win rate</th><th scope="col">Trades</th><th scope="col">Return</th><th scope="col"><span className="sr">Remove</span></th></tr></thead>
          <tbody>
            {all.map((r, i) => (
              <tr key={r.id} data-me={r.from === 'now' || undefined}>
                <td className="num">{i + 1}</td>
                <th scope="row"><b>{r.name}</b><small>{from[r.from]}</small></th>
                <td className="num hide-s">{dayUtc(r.startedAt)} to {r.from === 'now' ? 'today' : dayUtc(r.at)}</td>
                <td className="num hide-s">{r.winRate === null ? 'No trades' : `${num(r.winRate * 100)}%`}</td>
                <td className="num">{num(r.trades)}</td>
                <td><Signed value={r.ret}>{signedPct(r.ret)}</Signed></td>
                <td className="act">{r.from === 'now' ? null : <button type="button" className="btn btn-icon btn-quiet" aria-label={`Remove ${r.name}, ${dateTimeUtc(r.at)}`} title="Remove from board" onClick={() => removeRow(r.id)}><Icon name="close" /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {all.length === 1 ? <p className="table-note">Only you so far. Reset your account to start a second run, or add a friend’s result below.</p> : null}
      </div>
      <div className="two"><ShareCard /><AddResult initial={code} /></div>
    </div>
  )
}
