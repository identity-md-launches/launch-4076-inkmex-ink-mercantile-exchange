/**
 * $INKCU figures. Name, supply and pool price are read from Ink itself through public RPC nodes.
 * DexScreener supplies the dollar price: directly when it lists the pair, otherwise through
 * $STONKPAD, the token $INKCU is paired with.
 */
import { INKCU, STONKPAD } from '../config/site'
import { createStore } from './store'

const RPCS = ['https://rpc-gel.inkonchain.com', 'https://rpc-qnd.inkonchain.com']
/** Uniswap v4 StateView on Ink. */
const STATE_VIEW = '0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990'

/** A dollar price older than this is shown with its own age. */
export const USD_OLD_MS = 180_000

export interface InkState {
  status: 'loading' | 'ready' | 'error'
  at: number
  block: number | null
  name: string | null
  supply: number | null
  /** $STONKPAD for one $INKCU, from the pool on Ink. */
  poolPrice: number | null
  /** True when the pool price is exactly the one set at launch. */
  atLaunchPrice: boolean
  usd: number | null
  usdAt: number
  usdFrom: 'pair' | 'pool' | null
  /** False until the first dollar lookup has finished, so a pending price is not called unavailable. */
  usdTried: boolean
  volume24h: number | null
}

/** When the dollar price was last true. One worked out from the pool is only as fresh as the older of its two reads. */
export const usdReadAt = (s: InkState) => (s.usdFrom === 'pool' ? Math.min(s.at, s.usdAt) : s.usdAt)

export const ink = createStore<InkState>({
  status: 'loading', at: 0, block: null, name: null, supply: null, poolPrice: null, atLaunchPrice: false, usd: null, usdAt: 0, usdFrom: null, usdTried: false, volume24h: null,
})

async function rpc(url: string, method: string, params: unknown[]): Promise<string> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = await r.json()
  if (!r.ok || typeof j.result !== 'string' || j.result === '0x') throw new Error(j.error?.message ?? `Ink RPC answered ${r.status}`)
  return j.result
}

const call = (url: string, to: string, data: string) => rpc(url, 'eth_call', [{ to, data }, 'latest'])

export function decodeString(hex: string) {
  const body = hex.slice(2)
  const len = parseInt(body.slice(64, 128), 16)
  const bytes = body.slice(128, 128 + len * 2).match(/../g) ?? []
  return new TextDecoder().decode(Uint8Array.from(bytes, (b) => parseInt(b, 16)))
}

/** Pool price as token1 per token0. Both tokens use 18 decimals, so no scaling is needed. */
export const ratioFromSqrt = (sqrtPriceX96: bigint) => (Number(sqrtPriceX96) / 2 ** 96) ** 2

async function readChain() {
  let last: unknown
  for (const url of RPCS) {
    try {
      const [block, name, supply, slot0] = await Promise.all([
        rpc(url, 'eth_blockNumber', []),
        call(url, INKCU.address, '0x06fdde03'),
        call(url, INKCU.address, '0x18160ddd'),
        call(url, STATE_VIEW, '0xc815641c' + INKCU.poolId.slice(2)),
      ])
      const sqrt = BigInt(slot0.slice(0, 66))
      if (sqrt <= 0n) throw new Error('The pool has no price')
      return {
        block: parseInt(block, 16),
        name: decodeString(name),
        supply: Number(BigInt(supply) / 10n ** 18n),
        // $STONKPAD is token0 and $INKCU is token1, so the pool quotes $INKCU per $STONKPAD.
        poolPrice: 1 / ratioFromSqrt(sqrt),
        atLaunchPrice: sqrt === INKCU.launchSqrtPrice,
      }
    } catch (e) {
      last = e
    }
  }
  throw last
}

interface Pair { baseToken?: { address?: string }; priceUsd?: string; liquidity?: { usd?: number }; volume?: { h24?: number } }
const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()
const getJson = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(10_000) })).json()

async function readUsd(poolPrice: number | null) {
  const own = await getJson(`https://api.dexscreener.com/latest/dex/pairs/ink/${INKCU.poolId}`).catch(() => null)
  const pair = (own?.pairs ?? []).find((p: Pair) => same(p.baseToken?.address, INKCU.address)) as Pair | undefined
  if (pair && Number(pair.priceUsd) > 0) return { usd: Number(pair.priceUsd), usdFrom: 'pair' as const, volume24h: pair.volume?.h24 ?? null }
  if (!poolPrice) return null
  const pairs = (await getJson(`https://api.dexscreener.com/token-pairs/v1/ink/${STONKPAD}`)) as Pair[]
  const best = pairs
    .filter((p) => same(p.baseToken?.address, STONKPAD) && Number(p.priceUsd) > 0)
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0]
  return best ? { usd: Number(best.priceUsd) * poolPrice, usdFrom: 'pool' as const, volume24h: null } : null
}

export async function refreshInk() {
  try {
    const chain = await readChain()
    ink.set((s) => ({ ...s, ...chain, status: 'ready', at: Date.now() }))
  } catch {
    ink.set((s) => ({ ...s, status: s.at ? 'ready' : 'error' }))
  }
  try {
    const u = await readUsd(ink.get().poolPrice)
    if (u) ink.set((s) => ({ ...s, ...u, usdAt: Date.now() }))
  } catch {
    // The older dollar figure keeps its own time.
  }
  ink.set((s) => (s.usdTried ? s : { ...s, usdTried: true }))
}

let started = false
export function startInk() {
  if (started) return
  started = true
  refreshInk()
  setInterval(() => document.visibilityState === 'visible' && refreshInk(), 45_000)
}
