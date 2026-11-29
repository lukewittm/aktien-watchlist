// Signal-Radar: bewertet eine Aktie (oder einen Rohstoff-ETC) mit gängigen Profi-Kriterien und liefert je
// Kriterium ein positives, negatives oder neutrales Signal. Reine Kennzahlen-Einordnung nach Schwellen, die
// der Nutzer selbst einstellt – keine Empfehlung. Dieselbe Logik gilt für Depotwerte und für Kandidaten.
import type { Fundamentals } from './fundamentals'
import type { Benchmark, Stock } from './types'

export type Tone = 'pos' | 'neg' | 'neutral'

export interface Signal {
  id: string
  group: 'Trend' | 'Relative Stärke' | 'Geschäft' | 'Bewertung' | 'Depot'
  label: string
  tone: Tone
  detail: string
}

export interface Thresholds {
  /** Rückgang vom 52-Wochen-Hoch ab dem das Signal negativ ist (%) */
  drawdownNeg: number
  /** Abstand zum Hoch bis zu dem das Signal positiv ist (%) */
  nearHigh: number
  /** Vorsprung/Rückstand gegenüber dem Markt in Prozentpunkten */
  relStrength: number
  /** Umsatzwachstum ab dem positiv (%) */
  growthPos: number
  /** operative Marge ab der positiv (%) */
  marginPos: number
  /** KGV im Vielfachen des Branchenmedians: ab hier negativ */
  peNegX: number
  /** KGV im Vielfachen des Branchenmedians: bis hier positiv */
  pePosX: number
  /** Positionsgröße ab der negativ (% des Depots) */
  maxWeight: number
  /** Verschuldung (Debt/Equity, %) ab der negativ */
  deMax: number
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  drawdownNeg: 20,
  nearHigh: 8,
  relStrength: 10,
  growthPos: 10,
  marginPos: 15,
  peNegX: 1.5,
  pePosX: 0.8,
  maxWeight: 15,
  deMax: 200,
}

export const THRESHOLD_FIELDS: { key: keyof Thresholds; label: string; unit: string; step: number }[] = [
  { key: 'drawdownNeg', label: 'Rückgang vom Hoch, ab dem negativ', unit: '%', step: 1 },
  { key: 'nearHigh', label: 'Nähe zum Hoch, bis zu der positiv', unit: '%', step: 1 },
  { key: 'relStrength', label: 'Abstand zum Markt (6 Monate)', unit: 'Pkt', step: 1 },
  { key: 'growthPos', label: 'Umsatzwachstum, ab dem positiv', unit: '%', step: 1 },
  { key: 'marginPos', label: 'Operative Marge, ab der positiv', unit: '%', step: 1 },
  { key: 'pePosX', label: 'KGV im Vielfachen der Branche, positiv bis', unit: '×', step: 0.1 },
  { key: 'peNegX', label: 'KGV im Vielfachen der Branche, negativ ab', unit: '×', step: 0.1 },
  { key: 'deMax', label: 'Verschuldung (Debt/Equity), negativ ab', unit: '%', step: 10 },
  { key: 'maxWeight', label: 'Positionsgröße im Depot, negativ ab', unit: '%', step: 1 },
]

const STORAGE_KEY = 'signal-thresholds'

export function loadThresholds(): Thresholds {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    const out = { ...DEFAULT_THRESHOLDS }
    for (const k of Object.keys(out) as (keyof Thresholds)[]) if (typeof p[k] === 'number' && Number.isFinite(p[k])) out[k] = p[k]
    return out
  } catch {
    return { ...DEFAULT_THRESHOLDS }
  }
}

export function saveThresholds(t: Thresholds) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(t))
  } catch {
    // Speicher nicht verfügbar: Einstellungen gelten nur für diese Sitzung
  }
}

// --- Kontext (Vergleichswerte aus dem Universum) --------------------------------------------------
const median = (v: number[]): number | null => {
  const x = v.filter(Number.isFinite).sort((a, b) => a - b)
  if (!x.length) return null
  const m = Math.floor(x.length / 2)
  return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2
}

function perfOver(history: [string, number][], months: number): number | null {
  if (history.length < 2) return null
  const d = new Date(history[history.length - 1][0] + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() - months)
  const cut = d.toISOString().slice(0, 10)
  let base: number | null = null
  for (const [date, c] of history) if (date <= cut) base = c
  return base ? (history[history.length - 1][1] / base - 1) * 100 : null
}

export interface Context {
  funds: Record<string, Fundamentals> | null
  peMedian: (s: Stock) => number | null
  sector3m: (sector: string) => number | null
  market6m: number | null
}

export function buildContext(universe: Stock[], funds: Record<string, Fundamentals> | null, benchmarks: Benchmark[]): Context {
  const big = universe.filter((s) => s.marketCapEUR == null || s.marketCapEUR >= 2e9)
  const byIndustry = new Map<string, number[]>()
  const bySector = new Map<string, number[]>()
  const sectorPerf = new Map<string, number[]>()
  for (const s of big) {
    const ind = funds?.[s.ticker]?.i
    if (s.peTrailing != null && s.peTrailing > 0) {
      if (ind) (byIndustry.get(ind) ?? byIndustry.set(ind, []).get(ind)!).push(s.peTrailing)
      ;(bySector.get(s.sector) ?? bySector.set(s.sector, []).get(s.sector)!).push(s.peTrailing)
    }
    if (s.perf3m != null) (sectorPerf.get(s.sector) ?? sectorPerf.set(s.sector, []).get(s.sector)!).push(s.perf3m)
  }
  const peCache = new Map<string, number | null>()
  const sectorCache = new Map<string, number | null>()
  const world = benchmarks.find((b) => b.ticker === 'IWDA.L')
  return {
    funds,
    peMedian: (s) => {
      const ind = funds?.[s.ticker]?.i
      const key = ind && (byIndustry.get(ind)?.length ?? 0) >= 5 ? `i:${ind}` : `s:${s.sector}`
      if (!peCache.has(key)) peCache.set(key, median(key.startsWith('i:') ? byIndustry.get(ind!)! : (bySector.get(s.sector) ?? [])))
      return peCache.get(key) ?? null
    },
    sector3m: (sector) => {
      if (!sectorCache.has(sector)) sectorCache.set(sector, median(sectorPerf.get(sector) ?? []))
      return sectorCache.get(sector) ?? null
    },
    market6m: world ? perfOver(world.history, 6) : null,
  }
}

// --- Auswertung -------------------------------------------------------------------------------------
const num = (v: number, d = 1) => v.toFixed(d).replace('.', ',')
const sgn = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), d)}`
const NO_DEBT_SECTORS = new Set(['Finanzen', 'Immobilien'])

function sma(history: [string, number][], n: number): number | null {
  if (history.length < n) return null
  let sum = 0
  for (let i = history.length - n; i < history.length; i++) sum += history[i][1]
  return sum / n
}

/** Signale einer Aktie. weightPct nur für Depotpositionen (Positionsgröße). */
export function evaluateSignals(s: Stock, ctx: Context, t: Thresholds, weightPct?: number): Signal[] {
  const out: Signal[] = []
  const add = (id: string, group: Signal['group'], label: string, tone: Tone, detail: string) => out.push({ id, group, label, tone, detail })
  const etc = s.kind === 'etc'
  const f = ctx.funds?.[s.ticker]

  // Trend
  if (s.pctVs200d != null) {
    add('t200', 'Trend', '200-Tage-Linie', s.pctVs200d >= 0 ? 'pos' : 'neg', `Kurs ${s.pctVs200d >= 0 ? 'über' : 'unter'} der Linie (${sgn(s.pctVs200d)} %)`)
  }
  const s50 = sma(s.history, 50)
  const s200 = sma(s.history, 200)
  if (s50 != null && s200 != null) {
    add('t50', 'Trend', 'Trendrichtung', s50 >= s200 ? 'pos' : 'neg', s50 >= s200 ? '50-Tage-Linie über 200-Tage-Linie (Aufwärtstrend)' : '50-Tage-Linie unter 200-Tage-Linie (Trendwende nach unten)')
  }
  if (s.high52w) {
    const dd = (s.price / s.high52w - 1) * 100
    add('hi', 'Trend', 'Abstand zum Hoch', dd <= -t.drawdownNeg ? 'neg' : dd >= -t.nearHigh ? 'pos' : 'neutral', `${num(Math.abs(dd), 0)} % unter dem 52-Wochen-Hoch`)
  }

  // Relative Stärke
  if (s.perf6m != null && ctx.market6m != null) {
    const rel = s.perf6m - ctx.market6m
    add('rel', 'Relative Stärke', 'Gegen den Markt', rel >= t.relStrength ? 'pos' : rel <= -t.relStrength ? 'neg' : 'neutral', `6 Monate ${sgn(s.perf6m, 0)} % vs. MSCI World ${sgn(ctx.market6m, 0)} %`)
  }
  const sec3 = ctx.sector3m(s.sector)
  if (!etc && s.perf3m != null && sec3 != null) {
    const rel = s.perf3m - sec3
    const lim = t.relStrength / 2
    add('sec', 'Relative Stärke', 'Gegen den Sektor', rel >= lim ? 'pos' : rel <= -lim ? 'neg' : 'neutral', `3 Monate ${sgn(s.perf3m, 0)} % vs. Sektor ${sgn(sec3, 0)} %`)
  }

  if (!etc) {
    // Geschäft
    if (f?.g != null) {
      const g = f.g * 100
      add('g', 'Geschäft', 'Umsatzwachstum', g >= t.growthPos ? 'pos' : g < 0 ? 'neg' : 'neutral', `Umsatz ${sgn(g, 0)} % zum Vorjahr`)
    }
    if (f?.om != null) {
      const om = f.om * 100
      add('om', 'Geschäft', 'Operative Marge', om >= t.marginPos ? 'pos' : om < 0 ? 'neg' : 'neutral', om < 0 ? `Operativer Verlust: ${num(-om, 0)} % des Umsatzes` : `${num(om, 0)} % vom Umsatz bleiben operativ übrig`)
    }
    if (f?.f != null) {
      add('fcf', 'Geschäft', 'Free Cashflow', f.f > 0 ? 'pos' : 'neg', f.f > 0 ? 'Das Geschäft erzeugt freies Geld' : 'Das Geschäft verbrennt Geld')
    }
    if (f?.de != null && !NO_DEBT_SECTORS.has(s.sector)) {
      add('de', 'Geschäft', 'Verschuldung', f.de >= t.deMax ? 'neg' : f.de <= 50 ? 'pos' : 'neutral', `Schulden ${num(f.de, 0)} % des Eigenkapitals`)
    }

    // Bewertung
    const med = ctx.peMedian(s)
    if (s.peTrailing != null && s.peTrailing > 0 && med) {
      const x = s.peTrailing / med
      add('pe', 'Bewertung', 'KGV zur Branche', x <= t.pePosX ? 'pos' : x >= t.peNegX ? 'neg' : 'neutral', `KGV ${num(s.peTrailing, 0)} vs. Branche ${num(med, 0)}`)
    } else if (s.peTrailing == null || s.peTrailing <= 0) {
      add('pe', 'Bewertung', 'KGV zur Branche', 'neg', 'Kein Gewinn, deshalb kein KGV')
    }
    if (s.peTrailing != null && s.peTrailing > 0 && s.peForward != null && s.peForward > 0) {
      const r = s.peForward / s.peTrailing
      add('fwd', 'Bewertung', 'Gewinnerwartung', r <= 0.85 ? 'pos' : r >= 1.05 ? 'neg' : 'neutral', `KGV heute ${num(s.peTrailing, 0)}, erwartet ${num(s.peForward, 0)} (${r < 1 ? 'Gewinn soll steigen' : 'Gewinn soll nicht steigen'})`)
    }
    if (f?.n) {
      const days = Math.round((new Date(f.n + 'T00:00:00Z').getTime() - new Date(s.history[s.history.length - 1]?.[0] + 'T00:00:00Z').getTime()) / 864e5)
      if (days >= 0 && days <= 21) add('ev', 'Bewertung', 'Termin', 'neutral', `Quartalszahlen in ${days} Tagen`)
    }
  }

  if (weightPct != null) {
    add('w', 'Depot', 'Positionsgröße', weightPct > t.maxWeight ? 'neg' : weightPct <= t.maxWeight * 0.67 ? 'pos' : 'neutral', `${num(weightPct)} % des Depots`)
  }
  return out
}

export const tally = (signals: Signal[]) => ({ pos: signals.filter((s) => s.tone === 'pos').length, neg: signals.filter((s) => s.tone === 'neg').length })
