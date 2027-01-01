import { useEffect, useState } from 'react'
import { MARKETS, isMarketId, type Leverage, type MarketId, type SizeId } from '../config/markets'
import type { OrderInput, Side } from './engine'
import { createStore, readJson, useStore, writeJson } from './store'

// The order being written. Stop and take stay as typed text until they are checked.

export interface Ticket { market: MarketId; side: Side; leverage: Leverage; size: SizeId; contracts: string; stop: string; take: string }
const TICKET_KEY = 'inkmex.market.v1'
const last = readJson(TICKET_KEY)
export const ticket = createStore<Ticket>({ market: isMarketId(last) ? last : 'GC', side: 'long', leverage: 5, size: 'mini', contracts: '1', stop: '', take: '' })
export const patchTicket = (p: Partial<Ticket>) => ticket.set((t) => ({ ...t, ...p }))

export function selectMarket(id: MarketId) {
  if (ticket.get().market === id) return
  patchTicket({ market: id, contracts: '1', stop: '', take: '' })
  writeJson(TICKET_KEY, id)
}
export function stepMarket(by: number) {
  const i = MARKETS.findIndex((m) => m.id === ticket.get().market)
  selectMarket(MARKETS[(i + by + MARKETS.length) % MARKETS.length].id)
}

export const parseLevel = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[,$\s]/g, '')))
export const toOrder = (t: Ticket): OrderInput => ({
  market: t.market, side: t.side, leverage: t.leverage, size: t.size,
  contracts: t.contracts.trim() === '' ? NaN : Number(t.contracts.replace(/[,\s]/g, '')), stop: parseLevel(t.stop), take: parseLevel(t.take),
})

// Dialogs: one primary at a time, plus the mobile ticket that can sit beneath the review.

export type Dialog =
  | { kind: 'search' } | { kind: 'help' } | { kind: 'review' } | { kind: 'reset' } | { kind: 'menu' }
  | { kind: 'manage'; id: string } | null
export const dialog = createStore<Dialog>(null)
export const sheet = createStore(false)
/** Raised when a shortcut or button asks the ticket to check itself and open the review. */
export const reviewAsked = createStore(0)

export type Range = '1H' | '1D' | '1W' | '1M' | '1Y'
export const RANGES: Range[] = ['1H', '1D', '1W', '1M', '1Y']
export const range = createStore<Range>('1D')

const KEYS_KEY = 'inkmex.shortcuts.v1'
export const shortcutsOn = createStore(readJson(KEYS_KEY) !== false)
export const setShortcuts = (on: boolean) => {
  shortcutsOn.set(on)
  writeJson(KEYS_KEY, on)
}

// Toasts

export interface Toast { id: number; title: string; body?: string; sticky?: boolean }
export const toasts = createStore<Toast[]>([])
let nextToast = 1
export const dismiss = (id: number) => toasts.set((t) => t.filter((x) => x.id !== id))
export function toast(t: Omit<Toast, 'id'>) {
  const id = nextToast++
  toasts.set((all) => [...all, { ...t, id }].slice(-4))
  if (!t.sticky) setTimeout(() => dismiss(id), 6000)
}

// One clock for every "just now" and every live check.

const clock = createStore(Date.now())
setInterval(() => clock.set(Date.now()), 1000)
export const useNow = (stepMs = 1000) => useStore(clock, (t) => Math.floor(t / stepMs) * stepMs)

export function useMedia(query: string) {
  const [match, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => set(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    el.style.opacity = '0'
    const host = document.querySelector('dialog[open]') ?? document.body
    host.append(el)
    el.select()
    const ok = document.execCommand('copy')
    el.remove()
    return ok
  }
}
