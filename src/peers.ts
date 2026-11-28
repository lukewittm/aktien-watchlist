// Branchenvergleich: relative Einordnung einer Aktie gegenüber Wettbewerbern derselben
// Yahoo-Branche (Fallback: Sektor). Reine Vergleichsrechnung über offen sichtbare Kennzahlen,
// keine Bewertung im Sinne einer Kauf-/Verkaufsempfehlung.
import type { Fundamentals } from './fundamentals'
import type { Stock } from './types'

export type PeerScope = 'global' | 'region'
type Funds = Record<string, Fundamentals> | null

export type MetricFormat = 'pct' | 'pctPoints' | 'multiple'

interface MetricDef {
  key: string
  label: string
  higherBetter: boolean
  format: MetricFormat
  get: (s: Stock, f: Fundamentals | undefined) => number | null
}

// Bei Banken/Versicherern/Immobilien ist "Verschuldung" strukturell und nicht vergleichbar
const NO_DEBT_COMPARE_SECTORS = new Set(['Finanzen', 'Immobilien'])

export const METRICS: MetricDef[] = [
  {
    key: 'pe',
    label: 'KGV',
    higherBetter: false,
    format: 'multiple',
    get: (s) => (s.peTrailing != null && s.peTrailing > 0 ? s.peTrailing : null),
  },
  {
    key: 'om',
    label: 'Operative Marge',
    higherBetter: true,
    format: 'pct',
    get: (_s, f) => f?.om ?? null,
  },
  {
    key: 'g',
    label: 'Umsatz-Wachstum',
    higherBetter: true,
    format: 'pct',
    get: (_s, f) => f?.g ?? null,
  },
  {
    key: 'fcf',
    label: 'FCF-Marge',
    higherBetter: true,
    format: 'pct',
    get: (_s, f) => (f?.f != null && f.r != null && f.r > 0 ? f.f / f.r : null),
  },
  {
    key: 'de',
    label: 'Verschuldung (D/E)',
    higherBetter: false,
    format: 'pctPoints',
    get: (s, f) => (f?.de != null && !NO_DEBT_COMPARE_SECTORS.has(s.sector) ? f.de : null),
  },
  {
    key: 'perf6m',
    label: 'Kursentwicklung 6M',
    higherBetter: true,
    format: 'pctPoints',
    get: (s) => s.perf6m,
  },
]

const MIN_GROUP = 5
const MIN_METRIC_N = 3
const MIN_METRICS_FOR_COMPOSITE = 3

export interface MetricResult {
  key: string
  label: string
  format: MetricFormat
  higherBetter: boolean
  value: number
  median: number
  /** 0–100: Anteil der Vergleichswerte, die bei dieser Kennzahl schlechter abschneiden */
  percentile: number
  rank: number
  n: number
}

export interface PeerComparison {
  basis: 'industry' | 'sector'
  basisLabel: string
  groupSize: number
  metrics: MetricResult[]
  composite: { rank: number; n: number; percentile: number } | null
  peers: Stock[]
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function percentile(v: number, all: number[], higherBetter: boolean): number {
  const worse = all.filter((x) => (higherBetter ? x < v : x > v)).length
  const equal = all.filter((x) => x === v).length
  return all.length <= 1 ? 50 : ((worse + 0.5 * (equal - 1)) / (all.length - 1)) * 100
}

function pickGroup(
  stock: Stock,
  all: Stock[],
  funds: Funds,
  scope: PeerScope
): { members: Stock[]; basis: 'industry' | 'sector'; basisLabel: string } | null {
  const inScope = (s: Stock) => scope === 'global' || s.region === stock.region
  const industry = funds?.[stock.ticker]?.i
  if (industry) {
    const members = all.filter((s) => inScope(s) && funds?.[s.ticker]?.i === industry)
    if (members.length >= MIN_GROUP) return { members, basis: 'industry', basisLabel: industry }
  }
  const members = all.filter((s) => inScope(s) && s.sector === stock.sector)
  return members.length >= MIN_GROUP ? { members, basis: 'sector', basisLabel: stock.sector } : null
}

export function comparePeers(stock: Stock, all: Stock[], funds: Funds, scope: PeerScope): PeerComparison | null {
  const group = pickGroup(stock, all, funds, scope)
  if (!group) return null
  const { members } = group

  // Kennzahlenwerte je Mitglied (null = fehlt)
  const values = members.map((s) => METRICS.map((m) => m.get(s, funds?.[s.ticker])))
  // Prozentrang je Mitglied und Kennzahl; Kennzahlen mit zu wenig Datenpunkten werden ignoriert
  const percentiles: (number | null)[][] = members.map(() => METRICS.map(() => null))
  const usable = METRICS.map((_, mi) => values.map((row) => row[mi]).filter((v): v is number => v != null))
  METRICS.forEach((m, mi) => {
    if (usable[mi].length < MIN_METRIC_N) return
    members.forEach((_, si) => {
      const v = values[si][mi]
      if (v != null) percentiles[si][mi] = percentile(v, usable[mi], m.higherBetter)
    })
  })

  const composites = percentiles.map((row) => {
    const have = row.filter((p): p is number => p != null)
    return have.length >= MIN_METRICS_FOR_COMPOSITE ? have.reduce((a, b) => a + b, 0) / have.length : null
  })

  const selfIdx = members.findIndex((s) => s.ticker === stock.ticker)
  const metrics: MetricResult[] = []
  METRICS.forEach((m, mi) => {
    const v = values[selfIdx]?.[mi]
    const p = percentiles[selfIdx]?.[mi]
    if (v == null || p == null) return
    const better = usable[mi].filter((x) => (m.higherBetter ? x > v : x < v)).length
    metrics.push({
      key: m.key,
      label: m.label,
      format: m.format,
      higherBetter: m.higherBetter,
      value: v,
      median: median(usable[mi]),
      percentile: p,
      rank: better + 1,
      n: usable[mi].length,
    })
  })

  const selfComposite = composites[selfIdx]
  const ranked = composites.filter((c): c is number => c != null)
  const composite =
    selfComposite == null
      ? null
      : {
          rank: ranked.filter((c) => c > selfComposite).length + 1,
          n: ranked.length,
          percentile: ranked.length > 1 ? percentile(selfComposite, ranked, true) : 50,
        }

  const peers = members
    .filter((s) => s.ticker !== stock.ticker)
    .sort((a, b) => (b.marketCapEUR ?? 0) - (a.marketCapEUR ?? 0))

  return { basis: group.basis, basisLabel: group.basisLabel, groupSize: members.length, metrics, composite, peers }
}
