import type { Position } from './depot'
import type { Stock } from './types'

export type Point = [string, number]

/**
 * Depotwert über die Zeit mit den heutigen Stückzahlen, rückwirkend gerechnet (echte Kaufzeitpunkte sind nicht
 * hinterlegt). Tagesrenditen werden verkettet: eine Position zählt erst ab ihrem ersten Kurs mit (z. B. frisch
 * gelistete Aktien), ohne dass der Verlauf der anderen abgeschnitten wird oder springt. Der Verlauf endet beim
 * heutigen Depotwert.
 */
export function depotHistory(positions: Position[], stocks: Stock[]): Point[] {
  const by = new Map(stocks.map((s) => [s.ticker, s]))
  const items = positions.flatMap((p) => {
    const s = by.get(p.ticker)
    return s ? [{ shares: p.shares, m: new Map(s.history), last: s.price }] : []
  })
  if (!items.length) return []
  const dates = [...new Set(items.flatMap((i) => [...i.m.keys()]))].sort()
  const idx: number[] = [100]
  for (let k = 1; k < dates.length; k++) {
    let num = 0
    let den = 0
    for (const { shares, m } of items) {
      const a = m.get(dates[k - 1])
      const b = m.get(dates[k])
      if (a != null && b != null) {
        den += shares * a
        num += shares * b
      }
    }
    idx.push(idx[k - 1] * (den > 0 ? num / den : 1))
  }
  const today = items.reduce((sum, i) => sum + i.shares * i.last, 0)
  const scale = today / idx[idx.length - 1]
  return dates.map((d, k) => [d, idx[k] * scale] as Point)
}

/** Wöchentliche Renditen (jeder 5. Handelstag, höchstens 52 Wochen) einer Datum->Kurs-Reihe, ausgerichtet auf die Datumsliste. */
export function weeklyReturns(dates: string[], close: (date: string) => number | undefined): number[] {
  const out: number[] = []
  for (let i = dates.length - 1; i - 5 >= 0 && out.length < 52; i -= 5) {
    const a = close(dates[i - 5])
    const b = close(dates[i])
    out.push(a && b ? b / a - 1 : NaN)
  }
  return out.reverse()
}

/** Pearson-Korrelation; null bei zu wenig gemeinsamen Punkten. */
export function correlation(a: number[], b: number[]): number | null {
  const pts = a.map((x, i) => [x, b[i]] as const).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
  if (pts.length < 20) return null
  const mx = pts.reduce((s, [x]) => s + x, 0) / pts.length
  const my = pts.reduce((s, [, y]) => s + y, 0) / pts.length
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const [x, y] of pts) {
    sxy += (x - mx) * (y - my)
    sxx += (x - mx) ** 2
    syy += (y - my) ** 2
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null
}
