// Branchenvergleich: relative Einordnung einer Aktie gegenüber Wettbewerbern derselben
// Yahoo-Branche (Fallback: Sektor). Reine Vergleichsrechnung über offen sichtbare Kennzahlen,
// keine Bewertung im Sinne einer Kauf-/Verkaufsempfehlung.
import type { Fundamentals } from './fundamentals'
import type { Stock } from './types'

export type PeerScope = 'global' | 'region'
/** direct: ähnlichste Wettbewerber (Branche + Geschäftsbeschreibung + Größe), industry: gesamte Branche */
export type PeerMode = 'direct' | 'industry'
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
/** Anzahl direkter Wettbewerber neben der betrachteten Aktie */
const DIRECT_PEERS = 12
/** Größenband (Marktkap-Verhältnis), außerhalb davon gelten Werte nicht als direkt vergleichbar */
const SIZE_BAND = 30

// --- Dubletten: gleiche Website = gleiche Firma (Heimatnotiz + US-ADR, Aktiengattungen) -------------
function hostOf(f: Fundamentals | undefined): string | null {
  if (!f?.w) return null
  try {
    return new URL(f.w).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}

let canonCache: { all: Stock[]; funds: Funds; canon: Map<string, string> } | null = null

/** ticker -> bevorzugter Ticker derselben Firma (Heimatnotiz vor US, dann größere Marktkap) */
function canonicalMap(all: Stock[], funds: Funds): Map<string, string> {
  if (canonCache?.all === all && canonCache.funds === funds) return canonCache.canon
  const best = new Map<string, Stock>()
  const prefer = (a: Stock, b: Stock) =>
    Number(a.region === 'US') - Number(b.region === 'US') || (b.marketCapEUR ?? 0) - (a.marketCapEUR ?? 0)
  for (const s of all) {
    const h = hostOf(funds?.[s.ticker])
    if (!h) continue
    const cur = best.get(h)
    if (!cur || prefer(s, cur) < 0) best.set(h, s)
  }
  const canon = new Map<string, string>()
  for (const s of all) {
    const h = hostOf(funds?.[s.ticker])
    canon.set(s.ticker, h ? best.get(h)!.ticker : s.ticker)
  }
  canonCache = { all, funds, canon }
  return canon
}

// --- Textähnlichkeit der Geschäftsbeschreibungen (TF-IDF, Kosinus) ---------------------------------
const STOPWORDS = new Set(
  ('the and of in for to an is are its it on with as by from that this which into other such including also more than ' +
    'their across has have been services products company companies provides provide offers offer business businesses ' +
    'segment segments operates operate through well under both various related primarily include includes inc ltd plc ' +
    'group holdings corporation world worldwide global international customers customer solutions').split(' ')
)

interface Doc {
  tf: Record<string, number>
  norm: number
}
let docCache: { funds: Funds; docs: Map<string, Doc> } | null = null

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
}

function getDocs(funds: Funds): Map<string, Doc> {
  if (docCache?.funds === funds) return docCache.docs
  const docs = new Map<string, Doc>()
  const df = new Map<string, number>()
  for (const [ticker, f] of Object.entries(funds ?? {})) {
    if (!f.d) continue
    const tf: Record<string, number> = Object.create(null)
    for (const w of tokenize(f.d)) tf[w] = (tf[w] ?? 0) + 1
    for (const w of Object.keys(tf)) df.set(w, (df.get(w) ?? 0) + 1)
    docs.set(ticker, { tf, norm: 0 })
  }
  const n = docs.size
  for (const d of docs.values()) {
    let sq = 0
    for (const w of Object.keys(d.tf)) {
      d.tf[w] = (1 + Math.log(d.tf[w])) * Math.log(n / df.get(w)!)
      sq += d.tf[w] ** 2
    }
    d.norm = Math.sqrt(sq)
  }
  docCache = { funds, docs }
  return docs
}

function similarity(a: Doc | undefined, b: Doc | undefined): number {
  if (!a || !b || !a.norm || !b.norm) return 0
  let dot = 0
  for (const w of Object.keys(a.tf)) if (b.tf[w]) dot += a.tf[w] * b.tf[w]
  return dot / (a.norm * b.norm)
}

// --- Ergebnisstrukturen -------------------------------------------------------------------------------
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

export interface RankRow {
  stock: Stock
  /** Gesamtrang in der Vergleichsgruppe (null = zu wenige Kennzahlen) */
  rank: number | null
  isSelf: boolean
}

export interface PeerComparison {
  basis: 'industry' | 'sector'
  basisLabel: string
  mode: PeerMode
  groupSize: number
  metrics: MetricResult[]
  composite: { rank: number; n: number; percentile: number } | null
  /** Vergleichsgruppe inkl. der betrachteten Aktie, sortiert nach Gesamtrang */
  ranking: RankRow[]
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
  scope: PeerScope,
  mode: PeerMode
): { members: Stock[]; basis: 'industry' | 'sector'; basisLabel: string } | null {
  const canon = canonicalMap(all, funds)
  const eligible = (s: Stock) =>
    s.ticker !== stock.ticker && canon.get(s.ticker) === s.ticker && (scope === 'global' || s.region === stock.region)
  // Dublette der betrachteten Aktie selbst (z. B. ADR zur Heimatnotiz) nie als Wettbewerber
  const sameCompany = (s: Stock) => canon.get(s.ticker) === canon.get(stock.ticker)

  const industry = funds?.[stock.ticker]?.i
  let basis: 'industry' | 'sector' = 'industry'
  let basisLabel = industry ?? ''
  let pool = industry ? all.filter((s) => eligible(s) && !sameCompany(s) && funds?.[s.ticker]?.i === industry) : []
  if (pool.length + 1 < MIN_GROUP) {
    basis = 'sector'
    basisLabel = stock.sector
    pool = all.filter((s) => eligible(s) && !sameCompany(s) && s.sector === stock.sector)
  }
  if (pool.length + 1 < MIN_GROUP) return null
  if (mode === 'industry') return { members: [stock, ...pool], basis, basisLabel }

  // Direkte Wettbewerber: Geschäftsbeschreibung (relativ zum besten Treffer) und Größennähe
  const docs = getDocs(funds)
  const me = docs.get(stock.ticker)
  const sims = pool.map((s) => similarity(me, docs.get(s.ticker)))
  const maxSim = Math.max(...sims, 1e-4)
  const scored = pool.map((s, i) => {
    const ratio = stock.marketCapEUR && s.marketCapEUR ? s.marketCapEUR / stock.marketCapEUR : null
    const size = ratio ? Math.exp(-Math.abs(Math.log(ratio)) / Math.log(5)) : 0.2
    const inBand = ratio == null || (ratio <= SIZE_BAND && ratio >= 1 / SIZE_BAND)
    return { s, inBand, score: 0.5 * (sims[i] / maxSim) + 0.5 * size }
  })
  scored.sort((a, b) => b.score - a.score)
  const inBand = scored.filter((x) => x.inBand)
  // Zu wenige im Größenband: mit den besten übrigen auffüllen
  const chosen = (inBand.length >= MIN_GROUP - 1 ? inBand : scored).slice(0, DIRECT_PEERS)
  return { members: [stock, ...chosen.map((x) => x.s)], basis, basisLabel }
}

export function comparePeers(
  stock: Stock,
  all: Stock[],
  funds: Funds,
  scope: PeerScope,
  mode: PeerMode
): PeerComparison | null {
  const group = pickGroup(stock, all, funds, scope, mode)
  if (!group) return null
  const { members } = group

  // Kennzahlenwerte je Mitglied (null = fehlt); Index 0 ist die betrachtete Aktie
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

  const metrics: MetricResult[] = []
  METRICS.forEach((m, mi) => {
    const v = values[0][mi]
    const p = percentiles[0][mi]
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

  const ranked = composites.filter((c): c is number => c != null)
  const selfComposite = composites[0]
  const composite =
    selfComposite == null
      ? null
      : {
          rank: ranked.filter((c) => c > selfComposite).length + 1,
          n: ranked.length,
          percentile: ranked.length > 1 ? percentile(selfComposite, ranked, true) : 50,
        }

  const ranking: RankRow[] = members
    .map((s, i) => ({
      stock: s,
      isSelf: i === 0,
      comp: composites[i],
      rank: composites[i] == null ? null : ranked.filter((c) => c > (composites[i] as number)).length + 1,
    }))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || (b.stock.marketCapEUR ?? 0) - (a.stock.marketCapEUR ?? 0))
    .map(({ stock: s, isSelf, rank }) => ({ stock: s, isSelf, rank }))

  return {
    basis: group.basis,
    basisLabel: group.basisLabel,
    mode,
    groupSize: members.length,
    metrics,
    composite,
    ranking,
  }
}
