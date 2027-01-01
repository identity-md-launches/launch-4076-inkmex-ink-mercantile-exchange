import { useEffect, useRef, useState } from 'react'
import { Board } from './components/Board'
import { Header, Tape } from './components/Header'
import { Hero } from './components/Hero'
import { Inkcu, Verify } from './components/Inkcu'
import { Leaderboard } from './components/Leaderboard'
import { Overlays, Toasts } from './components/Overlays'
import { Positions } from './components/Positions'
import { Faq, Footer, How, ListPage, Risks } from './components/Sections'
import { NARROW, Terminal } from './components/Terminal'
import { useStore } from './lib/store'
import { RANGES, dialog, patchTicket, range, reviewAsked, scrollToTrade, sheet, shortcutsOn, stepMarket, takeJump, ticket } from './lib/ui'

type Page = 'home' | 'leaderboard' | 'list'
function readHash() {
  const [anchor = '', query = ''] = location.hash.slice(1).split('?')
  const page: Page = anchor === 'leaderboard' || anchor === 'list' ? anchor : 'home'
  return { page, anchor, code: new URLSearchParams(query).get('r') ?? '' }
}
const TITLES: Record<Page, string> = {
  home: 'INKMEX: paper trade commodities with play money',
  leaderboard: 'Leaderboard | INKMEX',
  list: 'List a commodity | INKMEX',
}

/** Sections that light up a header link while they are on screen. */
const SPY: Record<string, string> = { trade: 'trade', positions: 'trade', markets: 'markets', inkcu: 'inkcu', how: 'how', verify: '', faq: '', risks: '' }

const typing = (el: Element | null) => !!el && (el.matches('textarea, select, [contenteditable="true"]') || (el.matches('input') && !el.matches('[type="radio"], [type="checkbox"]')))

function useShortcuts(page: Page) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!shortcutsOn.get() || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(document.activeElement)) return
      if (dialog.get()) return
      if (e.key === '?') return dialog.set({ kind: 'help' })
      if (page !== 'home') return
      const t = ticket.get()
      const step = (by: number) => patchTicket({ contracts: String(Math.max(1, Math.floor(Number(t.contracts) || 0) + by)) })
      const act: Record<string, () => void> = {
        '/': () => dialog.set({ kind: 'search' }),
        ',': () => stepMarket(-1),
        '.': () => stepMarket(1),
        l: () => patchTicket({ side: 'long' }),
        s: () => patchTicket({ side: 'short' }),
        '1': () => patchTicket({ leverage: 1 }),
        '2': () => patchTicket({ leverage: 2 }),
        '5': () => patchTicket({ leverage: 5 }),
        '0': () => patchTicket({ leverage: 10 }),
        '+': () => step(1),
        '=': () => step(1),
        '-': () => step(-1),
        t: () => range.set(RANGES[(RANGES.indexOf(range.get()) + 1) % RANGES.length]),
        p: () => document.getElementById('positions')?.scrollIntoView(),
      }
      if (e.key === 'Enter') {
        // Enter belongs to whatever control has focus. Without one, it reviews the order.
        if (e.repeat || document.activeElement?.closest('a, button, input, summary')) return
        e.preventDefault()
        if (matchMedia(NARROW).matches && !sheet.get()) sheet.set(true)
        else reviewAsked.set((n) => n + 1)
        return
      }
      const fn = act[e.key.toLowerCase()]
      if (fn) {
        e.preventDefault()
        fn()
      }
    }
    document.addEventListener('keydown', on)
    return () => document.removeEventListener('keydown', on)
  }, [page])
}

export function App() {
  const [route, setRoute] = useState(readHash)
  const [spied, setSpied] = useState('trade')
  const first = useRef(true)
  const page = route.page
  const any = useStore(dialog, (d) => d !== null)
  useShortcuts(page)

  useEffect(() => {
    const on = () => setRoute(readHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])

  // Changing page moves focus to its title; anchors on the home page scroll once it has rendered.
  useEffect(() => {
    document.title = TITLES[page]
    const initial = first.current
    first.current = false
    if (page === 'home') {
      if (takeJump()) scrollToTrade('instant')
      else if (route.anchor && route.anchor !== 'trade') document.getElementById(route.anchor)?.scrollIntoView({ behavior: 'instant' })
      else if (!initial) scrollTo({ top: 0, behavior: 'instant' })
    } else {
      scrollTo({ top: 0, behavior: 'instant' })
      if (!initial) document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
    }
  }, [page])
  useEffect(() => {
    sheet.set(false)
  }, [route])

  useEffect(() => {
    if (page !== 'home') return
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setSpied(SPY[e.target.id] ?? 'trade')
    }, { rootMargin: '-35% 0px -60% 0px' })
    Object.keys(SPY).forEach((id) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [page])

  const active = page === 'home' ? spied : page
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <Header active={active} />
      <Tape />
      <main id="main" tabIndex={-1} data-dialog={any || undefined}>
        {page === 'home' ? <><Hero /><Terminal /><Positions /><Board /><Inkcu /><How /><Verify /><Faq /><Risks /></> : page === 'leaderboard' ? <Leaderboard code={route.code} /> : <ListPage />}
      </main>
      <Footer />
      <Overlays active={active} />
      <Toasts />
    </>
  )
}
