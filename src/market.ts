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
  group: 'indices' | 'rates' | 'fx'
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
  highlights: {
    title: string
    /** was zeigen die Zahlen */
    beobachtung: string
    /** was sagen die Schlagzeilen dazu */
    begruendung: string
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
