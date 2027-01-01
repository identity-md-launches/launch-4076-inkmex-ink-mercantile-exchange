export const EXPLORER = 'https://explorer.inkonchain.com'
export const DEXSCREENER = 'https://dexscreener.com/ink/0x6da45c438f8c093ca9445ea2f86cc6d06bce296528466a862863d6a025df2fef'
export const ECOSYSTEM = 'https://berkshirehodlaway.ink'

export const INKCU = {
  name: 'Tokenized Copper',
  symbol: '$INKCU',
  address: '0xd46B5066922017c3bb8546b6D15c6Bcf07DD56Aa',
  poolId: '0x6da45c438f8c093ca9445ea2f86cc6d06bce296528466a862863d6a025df2fef',
  /** sqrtPriceX96 from the pool's Initialize event in the launch transaction. */
  launchSqrtPrice: 0x275a14be5c5693af42f7c4f07n,
  launchTx: '0x59d11ab1b2b338ba7412b801bfc8762f579dfc0918cfb8047f93ff26f30aef9b',
  launchDate: '30 Dec 2026',
}
export const STONKPAD = '0x3bBB2ab796a263E75090aB22509340f740dC3f7a'

export interface Proof {
  name: string
  role: string
  value: string
  kind: 'address' | 'tx'
}

/** Every entry was read from Ink: the launch transaction, its logs, or the pool it created. */
export const PROOFS: Proof[] = [
  { name: 'Launch transaction', role: `Created the token and its pool on ${INKCU.launchDate}, block 65,169,237`, value: INKCU.launchTx, kind: 'tx' },
  { name: 'StonkPad ($STONKPAD)', role: 'The token $INKCU is paired with', value: STONKPAD, kind: 'address' },
  { name: 'Launch contract', role: 'Called by the launch transaction', value: '0xec8ec4d2cba65f8f4f3a21be616c1ca4978d640f', kind: 'address' },
  { name: 'Pool hook', role: 'Received the supply at launch and added it to the pool', value: '0x0bb6050ab444a1045ce00c3cd82009c9d2f4a8cc', kind: 'address' },
  { name: 'Uniswap v4 PoolManager', role: 'Holds the tokens in the pool', value: '0x360e68faccca8ca495c1b759fd9eee466db9fb32', kind: 'address' },
  { name: 'Launch wallet', role: 'Sent the launch transaction', value: '0xbd081f1b95d62c9a30efab2bb862eea6dcd7450a', kind: 'address' },
]
export const proofUrl = (p: Pick<Proof, 'kind' | 'value'>) => `${EXPLORER}/${p.kind}/${p.value}`

/** Reads dist/site.config.json, which can be edited after the build. */
export async function loadRepositoryUrl(): Promise<string> {
  try {
    const j = await (await fetch('./site.config.json')).json()
    return typeof j.repositoryUrl === 'string' && /^https:\/\//.test(j.repositoryUrl) ? j.repositoryUrl : ''
  } catch {
    return ''
  }
}
