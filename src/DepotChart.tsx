import { useEffect, useMemo, useRef, useState } from 'react'
import { AreaSeries, ColorType, createChart, LineSeries, type ISeriesApi, type Time } from 'lightweight-charts'
import type { Position } from './depot'
import { depotHistory } from './depotMath'
import { shortName } from './names'
import type { Benchmark, Stock } from './types'

type Frame = '1M' | '3M' | '6M' | '1J' | 'Max'
type Mode = 'value' | 'compare' | 'single'
type Point = [string, number]

const FRAMES: Record<Frame, number | null> = { '1M': 1, '3M': 3, '6M': 6, '1J': 12, Max: null }
const MODES: Record<Mode, string> = { value: 'Wert', compare: 'Vs. Markt', single: 'Einzelwerte' }
const DEPOT_COLOR = '#e4e4e7'
const BENCH: Record<string, { name: string; color: string }> = {
  'IWDA.L': { name: 'MSCI World', color: '#38bdf8' },
  '^GSPC': { name: 'S&P 500', color: '#fbbf24' },
}
const PALETTE = ['#34d399', '#60a5fa', '#fbbf24', '#c084fc', '#fb7185', '#2dd4bf', '#fb923c', '#a3e635']

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
/** Zeit-Achse eindeutig beschriften: Tagesmarker mit Monat (4. Nov), Monatsmarker mit Namen, Jahresmarker mit Jahr */
function parts(t: Time): { y: number; m: number; d: number } | null {
  if (typeof t === 'string') {
    const [y, m, d] = t.split('-').map(Number)
    return { y, m, d }
  }
  if (typeof t === 'object' && t && 'year' in t) return { y: t.year, m: t.month, d: t.day }
  return null
}
function tickLabel(t: Time, type: number): string {
  const p = parts(t)
  if (!p) return ''
  if (type === 0) return String(p.y)
  if (type === 1) return MONTHS[p.m - 1]
  return `${p.d}. ${MONTHS[p.m - 1]}`
}

const SEG = 'flex w-full rounded-lg bg-zinc-950 p-0.5 ring-1 ring-zinc-800 sm:w-auto'
const segBtn = (on: boolean) => `flex-1 whitespace-nowrap rounded-md px-2.5 py-1 text-sm transition-colors sm:flex-none ${on ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`

function sliceFrom(history: Point[], months: number | null): Point[] {
  if (months == null || history.length === 0) return history
  const d = new Date(history[history.length - 1][0] + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() - months)
  const cut = d.toISOString().slice(0, 10)
  // letzter Punkt am oder vor dem Stichtag als Start, damit die Veränderung den ganzen Zeitraum abdeckt
  let start = 0
  history.forEach(([date], i) => date <= cut && (start = i))
  return history.slice(start)
}
const indexed = (pts: Point[]) => (pts.length ? pts.map(([time, v]) => ({ time, value: (v / pts[0][1]) * 100 })) : [])
/** Datum (TT.MM.), ab dem eine Reihe erst Kurse hat, falls das deutlich nach dem Beginn des Zeitraums liegt (z. B. frisch gelistete Aktie) */
function startsLate(pts: Point[], frame: Point[]): string | null {
  if (!pts.length || !frame.length) return null
  const a = new Date(pts[0][0]).getTime()
  const b = new Date(frame[0][0]).getTime()
  if (a - b < 5 * 864e5) return null
  const [, m, d] = pts[0][0].split('-')
  return `${Number(d)}.${Number(m)}.`
}
const change = (pts: Point[]) => (pts.length >= 2 ? (pts[pts.length - 1][1] / pts[0][1] - 1) * 100 : null)
const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} %`
const tone = (v: number | null) => (v == null ? 'text-zinc-500' : v > 0 ? 'text-emerald-400' : v < 0 ? 'text-red-400' : 'text-zinc-300')

export default function DepotChart({ positions, stocks, benchmarks }: { positions: Position[]; stocks: Stock[]; benchmarks: Benchmark[] }) {
  const [frame, setFrame] = useState<Frame>('6M')
  const [mode, setMode] = useState<Mode>('compare')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const el = useRef<HTMLDivElement>(null)
  const seriesRef = useRef<Record<string, ISeriesApi<'Line'>>>({})

  const months = FRAMES[frame]
  const depot = useMemo(() => depotHistory(positions, stocks), [positions, stocks])
  const depotPts = useMemo(() => sliceFrom(depot, months), [depot, months])
  const benches = useMemo(() => benchmarks.filter((b) => BENCH[b.ticker]).map((b) => ({ b, pts: sliceFrom(b.history, months) })), [benchmarks, months])
  const singles = useMemo(() => {
    const by = new Map(stocks.map((s) => [s.ticker, s]))
    return positions.flatMap((p, i) => {
      const s = by.get(p.ticker)
      return s ? [{ key: p.ticker, name: shortName(s.name), color: PALETTE[i % PALETTE.length], pts: sliceFrom(s.history, months) }] : []
    })
  }, [positions, stocks, months])

  // Legende je Modus
  const legend = useMemo(() => {
    if (mode === 'compare')
      return [
        { key: 'depot', name: 'Mein Depot', color: DEPOT_COLOR, chg: change(depotPts), from: null as string | null },
        ...benches.map(({ b, pts }) => ({ key: b.ticker, name: BENCH[b.ticker].name, color: BENCH[b.ticker].color, chg: change(pts), from: null as string | null })),
      ]
    if (mode === 'single') return singles.map((s) => ({ key: s.key, name: s.name, color: s.color, chg: change(s.pts), from: startsLate(s.pts, depotPts) }))
    return []
  }, [mode, depotPts, benches, singles])

  useEffect(() => {
    const node = el.current
    if (!node || depotPts.length < 2) return
    const chart = createChart(node, {
      autoSize: true,
      height: 260,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#a1a1aa', attributionLogo: false },
      grid: { vertLines: { color: '#27272a' }, horzLines: { color: '#27272a' } },
      rightPriceScale: { borderColor: '#3f3f46' },
      timeScale: { borderColor: '#3f3f46', tickMarkFormatter: (t: Time, type: number) => tickLabel(t, type) },
      crosshair: { horzLine: { labelBackgroundColor: '#3f3f46' }, vertLine: { labelBackgroundColor: '#3f3f46' } },
      localization: { locale: 'de-DE' },
    })
    seriesRef.current = {}
    const line = (key: string, color: string, data: { time: string; value: number }[], width: 1 | 2 = 2) => {
      const s = chart.addSeries(LineSeries, { color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, visible: !hidden.has(key), priceFormat: { type: 'custom', formatter: (v: number) => Math.round(v).toLocaleString('de-DE') } })
      s.setData(data)
      seriesRef.current[key] = s
    }
    if (mode === 'value') {
      const up = (change(depotPts) ?? 0) >= 0
      const s = chart.addSeries(AreaSeries, {
        lineColor: up ? '#34d399' : '#f87171',
        topColor: up ? 'rgba(52, 211, 153, 0.25)' : 'rgba(248, 113, 113, 0.25)',
        bottomColor: 'rgba(0, 0, 0, 0)',
        lineWidth: 2,
        priceFormat: { type: 'custom', formatter: (v: number) => `${Math.round(v).toLocaleString('de-DE')} €` },
      })
      s.setData(depotPts.map(([time, value]) => ({ time, value })))
    } else if (mode === 'compare') {
      line('depot', DEPOT_COLOR, indexed(depotPts))
      for (const { b, pts } of benches) line(b.ticker, BENCH[b.ticker].color, indexed(pts))
    } else {
      for (const s of singles) line(s.key, s.color, indexed(s.pts), 1)
    }
    chart.timeScale().fitContent()
    // nach dem ersten Layout noch einmal einpassen (Container-Breite kann sich direkt nach dem Einblenden noch ändern)
    const raf = requestAnimationFrame(() => chart.timeScale().fitContent())
    return () => {
      cancelAnimationFrame(raf)
      chart.remove()
    }
    // hidden bewusst nicht in den Deps: Sichtbarkeit wird ohne Neuaufbau umgeschaltet
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, depotPts, benches, singles])

  useEffect(() => {
    for (const [key, s] of Object.entries(seriesRef.current)) s.applyOptions({ visible: !hidden.has(key) })
  }, [hidden])

  function toggle(key: string) {
    setHidden((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (depot.length < 2) return null
  const depotChg = change(depotPts)
  const first = depotPts[0]?.[1]
  const last = depotPts[depotPts.length - 1]?.[1]

  return (
    <section className="mb-4 rounded-2xl bg-zinc-900/60 p-4 ring-1 ring-white/5">
      <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Verlauf</h2>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="contents">
          <div className={SEG}>
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={segBtn(mode === m)}>
                {MODES[m]}
              </button>
            ))}
          </div>
          <div className={SEG}>
            {(Object.keys(FRAMES) as Frame[]).map((f) => (
              <button key={f} onClick={() => setFrame(f)} className={segBtn(frame === f)}>
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {depotChg != null && first != null && last != null && (
        <div className="mt-3 flex items-baseline gap-3">
          <span className="text-xl font-semibold tabular-nums">{Math.round(last).toLocaleString('de-DE')} €</span>
          <span className={`text-sm tabular-nums ${tone(depotChg)}`}>
            {pct(depotChg)} <span className="text-zinc-500">in {frame === 'Max' ? 'der Datenspanne' : frame}</span>
          </span>
        </div>
      )}

      <div ref={el} className="mt-3 h-[260px] w-full" />

      {legend.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {legend.map((l) => {
            const off = hidden.has(l.key)
            return (
              <button
                key={l.key}
                onClick={() => toggle(l.key)}
                aria-pressed={!off}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 transition-opacity ${off ? 'opacity-40 ring-zinc-800' : 'ring-zinc-700'}`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                <span className="text-zinc-300">{l.name}</span>
                {l.chg != null && <span className={`tabular-nums ${tone(l.chg)}`}>{pct(l.chg)}</span>}
                {l.from && <span className="text-zinc-600" title="Erst seit diesem Datum notiert, die Veränderung gilt ab dann">ab {l.from}</span>}
              </button>
            )
          })}
        </div>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-zinc-600">
        {mode === 'value' ? 'Wert des Depots in Euro' : 'Alles auf 100 gesetzt, damit die Linien vergleichbar sind'}, gerechnet mit den heutigen Stückzahlen rückwirkend (echte Kaufzeitpunkte sind nicht hinterlegt). Ohne Gebühren und Steuern.
      </p>
    </section>
  )
}
