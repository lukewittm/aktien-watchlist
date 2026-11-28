// Daten und Berechnungen für den "Markt"-Tab (public/data/market.json, erzeugt von
// scripts/fetch-market.mjs; Aggregationen über die Aktien kommen aus prices.json).
import { countryOf } from './country'
import type { Fundamentals } from './fundamentals'
import type { Stock } from './types'

export type MarketPeriod = '1T' | '1W' | '1M' | '3M'
/** Beschriftung der Zeitraum-Knöpfe */
export const PERIOD_NAME: Record<MarketPeriod, string> = { '1T': 'Tag', '1W': 'Woche', '1M': 'Monat', '3M': '3 Mon.' }
/** Überschrift des KI-Überblicks je Zeitraum */
export const PERIOD_BRIEF_TITLE: Record<MarketPeriod, string> = {
  '1T': 'Tagesüberblick',
  '1W': 'Wochenüberblick',
  '1M': 'Monatsüberblick',
  '3M': 'Quartalsüberblick',
}

export interface MarketSeries {
  symbol: string
  name: string
  group: 'indices' | 'rates' | 'fx' | 'commodities' | 'crypto'
  /** pct: Veränderung in %, pts: in Punkten/Prozentpunkten (Zinsen, VIX) */
  kind: 'pct' | 'pts'
  unit?: string
  currency: string | null
  history: [string, number][]
}

export interface NewsItem {
  /** Titel */
  t: string
  /** Link */
  u: string
  /** Zeitpunkt (ISO) */
  d: string
  /** Quellen-ID */
  s: string
}

export interface MarketFile {
  fetchedAt: string
  series: MarketSeries[]
  feeds: { id: string; name: string }[]
  news: NewsItem[]
}

let cache: Promise<MarketFile | null> | null = null

export function loadMarket(): Promise<MarketFile | null> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/market.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<MarketFile>) : null))
    .catch(() => null)
  return cache
}

/** Kurs zum Stichtag bzw. davor (history ist aufsteigend nach Datum sortiert). */
function closeOnOrBefore(history: [string, number][], iso: string): number | null {
  let found: number | null = null
  for (const [d, c] of history) {
    if (d <= iso) found = c
    else break
  }
  return found
}

function shiftDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

function shiftMonths(iso: string, months: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() - months)
  return d.toISOString().slice(0, 10)
}

/** Datum des letzten Kurses am oder vor dem Stichtag. */
function dateOnOrBefore(history: [string, number][], iso: string): string | null {
  let found: string | null = null
  for (const [d] of history) {
    if (d <= iso) found = d
    else break
  }
  return found
}

/** Konkreter Zeitraum (von -> bis) einer Reihe, passend zu periodChange. */
export function periodWindow(history: [string, number][], period: MarketPeriod): { from: string; to: string } | null {
  if (history.length < 2) return null
  const to = history[history.length - 1][0]
  const from =
    period === '1T'
      ? history[history.length - 2][0]
      : dateOnOrBefore(history, period === '1W' ? shiftDays(to, 7) : shiftMonths(to, period === '1M' ? 1 : 3))
  return from ? { from, to } : null
}

/** Veränderung über den Zeitraum: abs (Punkte) und pct. null, wenn nicht berechenbar. */
export function periodChange(
  history: [string, number][],
  period: MarketPeriod
): { abs: number; pct: number; last: number } | null {
  if (history.length < 2) return null
  const [lastDate, last] = history[history.length - 1]
  let base: number | null
  if (period === '1T') {
    base = history[history.length - 2][1]
    // Identischer Kurs an zwei Tagen = fast immer Forward-Fill (Börse an dem Tag zu) -> keine Aussage
    if (base === last) return null
  } else if (period === '1W') {
    base = closeOnOrBefore(history, shiftDays(lastDate, 7))
  } else {
    base = closeOnOrBefore(history, shiftMonths(lastDate, period === '1M' ? 1 : 3))
  }
  if (base == null || base === 0) return null
  return { abs: last - base, pct: (last / base - 1) * 100, last }
}

export interface GroupStat {
  key: string
  n: number
  median: number
  /** Anteil der Aktien in der Gruppe mit Verlust, 0–100 */
  fallingPct: number
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Mindest-Marktkap, damit Mikrowerte die Gruppenwerte nicht verzerren (wie der Standardfilter der Tabelle). */
export const MIN_CAP_EUR = 2e9
const MIN_GROUP_N = 4

export interface StockMove {
  stock: Stock
  pct: number
}

export function stockMoves(stocks: Stock[], period: MarketPeriod): StockMove[] {
  const out: StockMove[] = []
  for (const s of stocks) {
    if (s.marketCapEUR != null && s.marketCapEUR < MIN_CAP_EUR) continue
    const ch = periodChange(s.history, period)
    if (ch) out.push({ stock: s, pct: ch.pct })
  }
  return out
}

export function groupBy(
  moves: StockMove[],
  keyOf: (s: Stock) => string | null
): GroupStat[] {
  const buckets = new Map<string, number[]>()
  for (const m of moves) {
    const k = keyOf(m.stock)
    if (!k) continue
    const arr = buckets.get(k)
    if (arr) arr.push(m.pct)
    else buckets.set(k, [m.pct])
  }
  return [...buckets.entries()]
    .filter(([, v]) => v.length >= MIN_GROUP_N)
    .map(([key, v]) => ({
      key,
      n: v.length,
      median: median(v),
      fallingPct: (v.filter((x) => x < 0).length / v.length) * 100,
    }))
    .sort((a, b) => a.median - b.median)
}

export const bySector = (s: Stock) => s.sector
export const byCountry = (s: Stock) => countryOf(s.ticker)
export const byIndustry = (funds: Record<string, Fundamentals> | null) => (s: Stock) => funds?.[s.ticker]?.i ?? null

export interface NotableDay {
  date: string
  moves: { name: string; pct: number }[]
}

/** Tage mit großen Indexbewegungen (S&P 500 / Nasdaq / Halbleiter), jüngste zuerst. */
export function notableDays(series: MarketSeries[], sinceIso: string, thresholdPct = 1.5, max = 10): NotableDay[] {
  const picks = series.filter((s) => ['^GSPC', '^IXIC', '^SOX'].includes(s.symbol))
  const byDate = new Map<string, { name: string; pct: number }[]>()
  for (const s of picks) {
    for (let i = 1; i < s.history.length; i++) {
      const [d, c] = s.history[i]
      if (d <= sinceIso) continue
      const pct = (c / s.history[i - 1][1] - 1) * 100
      const arr = byDate.get(d) ?? []
      arr.push({ name: s.name, pct })
      byDate.set(d, arr)
    }
  }
  return [...byDate.entries()]
    .filter(([, m]) => m.some((x) => Math.abs(x.pct) >= thresholdPct))
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, max)
    .map(([date, moves]) => ({ date, moves }))
}

export type BriefPeriod = '1T' | '1W' | '1M'

export interface BriefContent {
  summary: string
  /** Aktie im Spotlight: Auswahl per Regel, nur der Text kommt aus dem Modell */
  spotlight?: {
    ticker: string
    name: string
    pct: number
    text: string
    stuetzung: 'direkt' | 'indirekt' | 'keine'
    news: { t: string; u: string; s: string }[]
  }
  /** Konzept der Woche (nur in der Wochenausgabe) */
  lerntipp?: { thema: string; erklaerung: string }
  highlights: {
    title: string
    /** was zeigen die Zahlen */
    beobachtung: string
    /** was sagen die Schlagzeilen dazu */
    begruendung: string
    /** allgemeines Hintergrundwissen in einfachen Worten (keine Aussage über die Ursache des Zeitraums) */
    hintergrund?: string
    /** wie gut die Schlagzeilen die Begründung tragen */
    stuetzung: 'direkt' | 'indirekt' | 'keine'
    news: { t: string; u: string; s: string }[]
  }[]
}

export interface MarketBrief {
  generatedAt: string
  dataDate: string
  /** je Zeitraum ein eigener Überblick (3M gibt es nicht) */
  briefs: Partial<Record<BriefPeriod, BriefContent>>
}

let briefCache: Promise<MarketBrief | null> | null = null

/** Automatisch erzeugter Überblick (optional; fehlt, wenn der Workflow ihn nicht erzeugen konnte). */
export function loadBrief(): Promise<MarketBrief | null> {
  briefCache ??= fetch(`${import.meta.env.BASE_URL}data/market-brief.json`, { cache: 'no-cache' })
    .then(async (r) => {
      if (!r.ok) return null
      const j = await r.json()
      // Älteres Format (ein einzelner Wochenüberblick) weiter lesbar halten
      if (!j.briefs && j.summary) return { generatedAt: j.generatedAt, dataDate: j.dataDate, briefs: { '1W': { summary: j.summary, highlights: j.highlights ?? [] } } } as MarketBrief
      return j as MarketBrief
    })
    .catch(() => null)
  return briefCache
}

export interface CorrPair {
  label: string
  note: string
  /** Korrelation der Wochenänderungen, -1 bis 1 */
  r: number
}

const CORR_PAIRS: { a: string; b: string; label: string; note: string }[] = [
  { a: '^GDAXI', b: '^GSPC', label: 'DAX ↔ S&P 500', note: 'Europas Börse folgt meist der Wall Street.' },
  { a: '^GSPC', b: '^VIX', label: 'S&P 500 ↔ VIX', note: 'Fällt die Börse, steigt meist die Angst (VIX).' },
  { a: '^GDAXI', b: 'ECB:YC10', label: 'DAX ↔ Euro-Zins', note: 'Wie Börse und Zinsen im Euroraum zusammenspielen.' },
  { a: '^GDAXI', b: '^TNX', label: 'DAX ↔ US-Zins', note: 'Reagiert der DAX auf US-Zinsen?' },
  { a: 'ECB:YC10', b: '^TNX', label: 'Euro-Zins ↔ US-Zins', note: 'Zinsen verschiedener Länder bewegen sich oft gemeinsam.' },
  { a: '^GDAXI', b: 'EURUSD=X', label: 'DAX ↔ Euro/Dollar', note: 'Ein starker Euro belastet oft Exporteure.' },
  { a: 'BTC-USD', b: '^IXIC', label: 'Bitcoin ↔ Nasdaq', note: 'Verhält sich Bitcoin eher wie eine Tech-Aktie?' },
  { a: 'GC=F', b: 'DX-Y.NYB', label: 'Gold ↔ US-Dollar', note: 'Gold wird in Dollar gehandelt: drückt ein starker Dollar den Preis?' },
  { a: 'GC=F', b: '^GSPC', label: 'Gold ↔ S&P 500', note: 'Läuft Gold gegen die Börse (Krisenschutz) oder mit ihr?' },
]

/**
 * Zusammenhang wichtiger Größen: Korrelation der Wochenänderungen der letzten ~12 Monate
 * (jeder 5. Handelstag des S&P 500 als Wochenraster). Kurse als Prozentänderung, Zinsen/VIX
 * als Punktänderung. Zeigt nur, ob zwei Größen gemeinsam schwanken, nicht warum.
 */
export function correlations(series: MarketSeries[]): CorrPair[] {
  const bySym = new Map(series.map((s) => [s.symbol, s]))
  const ref = bySym.get('^GSPC')
  if (!ref) return []
  const weeks = ref.history.map(([d]) => d).filter((_, i) => i % 5 === 0)
  const changes = (s: MarketSeries): (number | null)[] => {
    const out: (number | null)[] = []
    for (let i = 1; i < weeks.length; i++) {
      const a = closeOnOrBefore(s.history, weeks[i - 1])
      const b = closeOnOrBefore(s.history, weeks[i])
      out.push(a == null || b == null || (s.kind === 'pct' && a === 0) ? null : s.kind === 'pct' ? b / a - 1 : b - a)
    }
    return out
  }
  const result: CorrPair[] = []
  for (const p of CORR_PAIRS) {
    const sa = bySym.get(p.a)
    const sb = bySym.get(p.b)
    if (!sa || !sb) continue
    const x = changes(sa)
    const y = changes(sb)
    const pairs: [number, number][] = []
    x.forEach((v, i) => {
      const w = y[i]
      if (v != null && w != null) pairs.push([v, w])
    })
    if (pairs.length < 20) continue
    const n = pairs.length
    const mx = pairs.reduce((s, [v]) => s + v, 0) / n
    const my = pairs.reduce((s, [, w]) => s + w, 0) / n
    let num = 0
    let dx = 0
    let dy = 0
    for (const [v, w] of pairs) {
      num += (v - mx) * (w - my)
      dx += (v - mx) ** 2
      dy += (w - my) ** 2
    }
    if (dx && dy) result.push({ label: p.label, note: p.note, r: num / Math.sqrt(dx * dy) })
  }
  return result
}

export interface Signal {
  label: string
  valueText: string
  /** Veränderung im gewählten Zeitraum, null wenn nicht berechenbar */
  changeText: string | null
  note: string
}

const CYCLICAL = new Set(['Technologie', 'Industrie', 'Rohstoffe', 'Auto', 'Chemie', 'Finanzen', 'Energie'])
const DEFENSIVE = new Set(['Versorger', 'Gesundheit', 'Kommunikation'])

const fmt = (v: number, d: number) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })
const sgn = (v: number, d: number) => `${v > 0 ? '+' : ''}${fmt(v, d)}`

/**
 * Selbst berechnete Frühindikatoren, die Profis beobachten: Zinskurve (10 Jahre minus 3 Monate),
 * Kupfer-Gold-Verhältnis und zyklisch minus defensiv. Identisch zur Rechnung in scripts/market-brief.mjs.
 */
export function computeSignals(series: MarketSeries[], moves: StockMove[], baseDate: string | null): Signal[] {
  const by = new Map(series.map((s) => [s.symbol, s]))
  const out: Signal[] = []
  const tnx = by.get('^TNX')
  const irx = by.get('^IRX')
  if (tnx && irx) {
    const now = tnx.history[tnx.history.length - 1][1] - irx.history[irx.history.length - 1][1]
    const b10 = baseDate ? closeOnOrBefore(tnx.history, baseDate) : null
    const b3 = baseDate ? closeOnOrBefore(irx.history, baseDate) : null
    out.push({
      label: 'Zinskurve USA',
      valueText: `${sgn(now, 2)} Pkt.`,
      changeText: b10 != null && b3 != null ? `${sgn(now - (b10 - b3), 2)} im Zeitraum` : null,
      note: 'Langer (10 J.) minus kurzer (3 Mon.) US-Zins. Positiv ist normal; negativ (invers) galt historisch oft als Warnsignal für schwächere Konjunktur, ist aber kein sicherer Indikator.',
    })
  }
  const cu = by.get('HG=F')
  const au = by.get('GC=F')
  if (cu && au) {
    const ratio = (c: number, g: number) => (c / g) * 1000
    const now = ratio(cu.history[cu.history.length - 1][1], au.history[au.history.length - 1][1])
    const bc = baseDate ? closeOnOrBefore(cu.history, baseDate) : null
    const bg = baseDate ? closeOnOrBefore(au.history, baseDate) : null
    out.push({
      label: 'Kupfer / Gold',
      valueText: fmt(now, 3),
      changeText: bc != null && bg != null ? `${sgn((now / ratio(bc, bg) - 1) * 100, 1)} % im Zeitraum` : null,
      note: 'Kupfer steht für die Industrie, Gold für Vorsicht. Steigt das Verhältnis, deutet das eher auf Konjunkturoptimismus, fällt es, auf Vorsicht.',
    })
  }
  const med = (v: number[]) => {
    const s = [...v].sort((a, b) => a - b)
    const m = Math.floor(s.length / 2)
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
  }
  const cyc = moves.filter((m) => CYCLICAL.has(m.stock.sector)).map((m) => m.pct)
  const def = moves.filter((m) => DEFENSIVE.has(m.stock.sector)).map((m) => m.pct)
  if (cyc.length >= 10 && def.length >= 10) {
    const d = med(cyc) - med(def)
    out.push({
      label: 'Zyklisch − defensiv',
      valueText: `${sgn(d, 1)} Pkt.`,
      changeText: null,
      note: 'Median der Aktien konjunkturabhängiger Branchen (Technik, Industrie, Rohstoffe, Auto, Chemie, Finanzen, Energie) minus krisenfester (Versorger, Gesundheit, Kommunikation). Positiv: Anleger greifen eher zu Konjunkturwerten, negativ: eher zu Krisenfesten.',
    })
  }
  return out
}
