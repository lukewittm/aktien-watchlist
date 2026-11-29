import { useEffect, useMemo, useState } from 'react'
import type { Position } from './depot'
import { correlation, depotHistory, weeklyReturns } from './depotMath'
import { loadFundamentals, type Fundamentals } from './fundamentals'
import { shortName } from './names'
import { buildContext, DEFAULT_THRESHOLDS, evaluateSignals, loadThresholds, saveThresholds, tally, THRESHOLD_FIELDS, type Signal, type Thresholds } from './signals'
import type { Benchmark, Stock } from './types'

const CARD = 'rounded-2xl bg-zinc-900/60 ring-1 ring-white/5'
const FIELD = 'mt-1 h-9 w-full rounded-lg bg-zinc-950 px-2.5 text-sm text-zinc-100 ring-1 ring-zinc-800 focus:outline-none focus:ring-zinc-600'
const GROUPS: Signal['group'][] = ['Trend', 'Relative Stärke', 'Geschäft', 'Bewertung', 'Depot']

const ICON: Record<Signal['tone'], { char: string; cls: string }> = {
  pos: { char: '▲', cls: 'text-emerald-400' },
  neg: { char: '▼', cls: 'text-red-400' },
  neutral: { char: '●', cls: 'text-zinc-600' },
}

function Balance({ signals }: { signals: Signal[] }) {
  const { pos, neg } = tally(signals)
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
      <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">▲ {pos}</span>
      <span className="rounded-md bg-red-500/10 px-1.5 py-0.5 text-red-300">▼ {neg}</span>
    </span>
  )
}

function SignalList({ signals }: { signals: Signal[] }) {
  return (
    <div className="space-y-3 text-sm">
      {GROUPS.map((g) => {
        const items = signals.filter((s) => s.group === g)
        if (!items.length) return null
        return (
          <div key={g}>
            <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-zinc-600">{g}</div>
            <ul className="space-y-1">
              {items.map((s) => (
                <li key={s.id} className="flex gap-2">
                  <span className={`mt-0.5 w-3 shrink-0 text-[10px] ${ICON[s.tone].cls}`} aria-hidden>
                    {ICON[s.tone].char}
                  </span>
                  <span className="text-zinc-300">
                    <span className="text-zinc-100">{s.label}: </span>
                    {s.detail}
                    <span className="sr-only"> ({s.tone === 'pos' ? 'positiv' : s.tone === 'neg' ? 'negativ' : 'neutral'})</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

interface CandidateFilter {
  minCapBn: number
  minPos: number
  maxNeg: number
  maxCorr: number
  newSectorsOnly: boolean
}
const DEFAULT_CANDIDATE_FILTER: CandidateFilter = { minCapBn: 10, minPos: 5, maxNeg: 1, maxCorr: 0.7, newSectorsOnly: true }

/** Signal-Radar: positive und negative Signale je Depotposition (nach eigenen Schwellen) und Kandidaten nach demselben Maßstab. */
export default function DepotRadar({
  positions,
  stocks,
  universe,
  benchmarks,
  onSelect,
}: {
  positions: Position[]
  /** Universum plus Zusatzwerte (für die Depotpositionen) */
  stocks: Stock[]
  /** nur echte Aktien (Vergleichswerte und Kandidaten) */
  universe: Stock[]
  benchmarks: Benchmark[]
  onSelect: (s: Stock) => void
}) {
  const [t, setT] = useState<Thresholds>(loadThresholds)
  const [showSettings, setShowSettings] = useState(false)
  const [funds, setFunds] = useState<Record<string, Fundamentals> | null>(null)
  const [showCand, setShowCand] = useState(false)
  const [cf, setCf] = useState<CandidateFilter>(DEFAULT_CANDIDATE_FILTER)

  useEffect(() => {
    let cancelled = false
    void loadFundamentals().then((f) => !cancelled && setFunds(f?.stocks ?? null))
    return () => {
      cancelled = true
    }
  }, [])

  function update(key: keyof Thresholds, value: number) {
    if (!Number.isFinite(value)) return
    const next = { ...t, [key]: value }
    setT(next)
    saveThresholds(next)
  }
  function reset() {
    setT({ ...DEFAULT_THRESHOLDS })
    saveThresholds({ ...DEFAULT_THRESHOLDS })
  }

  const ctx = useMemo(() => buildContext(universe, funds, benchmarks), [universe, funds, benchmarks])
  const byTicker = useMemo(() => new Map(stocks.map((s) => [s.ticker, s])), [stocks])

  const rows = useMemo(() => {
    const priced = positions.flatMap((p) => {
      const s = byTicker.get(p.ticker)
      return s ? [{ p, s, value: p.shares * s.price }] : []
    })
    const total = priced.reduce((a, r) => a + r.value, 0)
    return priced
      .map((r) => {
        const weight = total ? (r.value / total) * 100 : 0
        const signals = evaluateSignals(r.s, ctx, t, weight)
        return { ...r, weight, signals, ...tally(signals) }
      })
      .sort((a, b) => b.neg - a.neg || b.weight - a.weight)
  }, [positions, byTicker, ctx, t])

  // Depot-Verlauf für die Korrelation der Kandidaten
  const depot = useMemo(() => (showCand ? depotHistory(positions, stocks) : []), [showCand, positions, stocks])
  const depotDates = useMemo(() => depot.map(([d]) => d), [depot])
  const depotReturns = useMemo(() => {
    const m = new Map(depot)
    return weeklyReturns(depotDates, (d) => m.get(d))
  }, [depot, depotDates])

  const candidates = useMemo(() => {
    if (!showCand || !depot.length) return []
    const held = new Set(positions.map((p) => p.ticker))
    const heldSectors = new Set(positions.flatMap((p) => {
      const s = byTicker.get(p.ticker)
      return s && s.kind !== 'etc' ? [s.sector] : []
    }))
    const out: { s: Stock; signals: Signal[]; pos: number; neg: number; corr: number | null }[] = []
    for (const s of universe) {
      if (held.has(s.ticker) || s.marketCapEUR == null || s.marketCapEUR < cf.minCapBn * 1e9 || s.history.length < 200) continue
      if (cf.newSectorsOnly && heldSectors.has(s.sector)) continue
      const signals = evaluateSignals(s, ctx, t)
      const { pos, neg } = tally(signals)
      if (neg > cf.maxNeg || pos < cf.minPos) continue
      const m = new Map(s.history)
      const corr = correlation(weeklyReturns(depotDates, (d) => m.get(d)), depotReturns)
      if (corr != null && corr > cf.maxCorr) continue
      out.push({ s, signals, pos, neg, corr })
    }
    return out.sort((a, b) => b.pos - b.neg - (a.pos - a.neg) || (b.s.perf6m ?? -1e9) - (a.s.perf6m ?? -1e9)).slice(0, 15)
  }, [showCand, depot, positions, byTicker, universe, ctx, t, cf, depotDates, depotReturns])

  const totalPos = rows.reduce((a, r) => a + r.pos, 0)
  const totalNeg = rows.reduce((a, r) => a + r.neg, 0)

  return (
    <section className={`${CARD} mb-4 p-4`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Signal-Radar</h2>
        <button onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings} className="text-xs text-zinc-500 hover:text-zinc-300">
          Schwellen {showSettings ? '▴' : '▾'}
        </button>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-zinc-400">
        Gängige Profi-Kriterien je Position, positiv wie negativ, nach deinen Schwellen. Ein Signal ist ein Anlass, die eigene These zu prüfen, keine Handlungsempfehlung.
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded-md bg-emerald-500/10 px-2 py-1 text-emerald-300">▲ {totalPos} positive Signale</span>
        <span className="rounded-md bg-red-500/10 px-2 py-1 text-red-300">▼ {totalNeg} negative Signale</span>
        <span className="rounded-md bg-zinc-800 px-2 py-1 text-zinc-400">sortiert nach den meisten negativen</span>
      </div>

      {showSettings && (
        <div className="mt-3 rounded-xl bg-zinc-950/50 p-3 ring-1 ring-white/5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {THRESHOLD_FIELDS.map((f) => (
              <label key={f.key} className="block text-[11px] text-zinc-500">
                {f.label} ({f.unit})
                <input type="number" step={f.step} value={t[f.key]} onChange={(e) => update(f.key, Number(e.target.value))} className={FIELD} />
              </label>
            ))}
          </div>
          <button onClick={reset} className="mt-3 text-xs text-zinc-500 underline hover:text-zinc-300">
            Auf Standard zurücksetzen
          </button>
        </div>
      )}

      <div className="mt-4 divide-y divide-zinc-800/70 rounded-xl ring-1 ring-white/5">
        {rows.map(({ p, s, weight, signals }) => (
          <details key={p.ticker} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 hover:bg-zinc-900/60">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-zinc-100">{shortName(s.name)}</div>
                <div className="text-xs text-zinc-500">{weight.toFixed(1).replace('.', ',')} % des Depots</div>
              </div>
              <div className="flex items-center gap-3">
                <Balance signals={signals} />
                <span className="text-xs text-zinc-600 transition-transform group-open:rotate-90">▸</span>
              </div>
            </summary>
            <div className="px-3 pb-3 pt-1">
              <SignalList signals={signals} />
              {s.kind !== 'etc' && (
                <button onClick={() => onSelect(s)} className="mt-3 text-xs text-zinc-500 underline hover:text-zinc-300">
                  Details und Branchenvergleich öffnen
                </button>
              )}
            </div>
          </details>
        ))}
      </div>
      {funds == null && <p className="mt-2 text-xs text-zinc-600">Firmenkennzahlen (Wachstum, Marge, Verschuldung) werden geladen oder sind nicht verfügbar.</p>}

      <div className="mt-6 border-t border-zinc-800/70 pt-4">
        <button onClick={() => setShowCand((v) => !v)} aria-expanded={showCand} className="flex w-full items-center justify-between text-left">
          <span>
            <span className="text-sm font-medium text-zinc-100">Neue Werte nach demselben Maßstab</span>
            <span className="block text-xs text-zinc-500">Kandidaten mit wenigen negativen Signalen, die nicht zu deinen Klumpen passen</span>
          </span>
          <span className="text-xs text-zinc-500">{showCand ? '▴' : '▾'}</span>
        </button>

        {showCand && (
          <div className="mt-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block text-[11px] text-zinc-500">
                Marktkap ≥ (Mrd €)
                <input type="number" min={0} value={cf.minCapBn} onChange={(e) => setCf({ ...cf, minCapBn: Number(e.target.value) })} className={FIELD} />
              </label>
              <label className="block text-[11px] text-zinc-500">
                Mind. positive Signale
                <input type="number" min={0} value={cf.minPos} onChange={(e) => setCf({ ...cf, minPos: Number(e.target.value) })} className={FIELD} />
              </label>
              <label className="block text-[11px] text-zinc-500">
                Höchstens negative
                <input type="number" min={0} value={cf.maxNeg} onChange={(e) => setCf({ ...cf, maxNeg: Number(e.target.value) })} className={FIELD} />
              </label>
              <label className="block text-[11px] text-zinc-500" title="Korrelation der Wochenrenditen mit deinem Depot: 1 = bewegt sich gleich, 0 = unabhängig">
                Korrelation zum Depot ≤
                <input type="number" min={-1} max={1} step={0.1} value={cf.maxCorr} onChange={(e) => setCf({ ...cf, maxCorr: Number(e.target.value) })} className={FIELD} />
              </label>
            </div>
            <button
              onClick={() => setCf({ ...cf, newSectorsOnly: !cf.newSectorsOnly })}
              aria-pressed={cf.newSectorsOnly}
              className={`mt-3 rounded-full px-3 py-1 text-xs ring-1 transition-colors ${cf.newSectorsOnly ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40' : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200'}`}
            >
              {cf.newSectorsOnly ? '✓ ' : ''}nur Sektoren, in denen ich noch nichts halte
            </button>

            {candidates.length === 0 ? (
              <p className="mt-4 text-sm text-zinc-500">Keine Treffer. Die Filter sind streng, lockere zum Beispiel „Höchstens negative" oder die Korrelation.</p>
            ) : (
              <div className="mt-4 divide-y divide-zinc-800/70 rounded-xl ring-1 ring-white/5">
                {candidates.map(({ s, signals, corr }) => (
                  <details key={s.ticker} className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 hover:bg-zinc-900/60">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-100">{shortName(s.name)}</div>
                        <div className="text-xs text-zinc-500">
                          {s.ticker} · {s.sector}
                          {s.perf6m != null && ` · 6M ${s.perf6m > 0 ? '+' : ''}${s.perf6m.toFixed(0)} %`}
                          {corr != null && ` · Korrelation ${corr.toFixed(2).replace('.', ',')}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Balance signals={signals} />
                        <span className="text-xs text-zinc-600 transition-transform group-open:rotate-90">▸</span>
                      </div>
                    </summary>
                    <div className="px-3 pb-3 pt-1">
                      <SignalList signals={signals} />
                      <button onClick={() => onSelect(s)} className="mt-3 text-xs text-zinc-500 underline hover:text-zinc-300">
                        Details und Branchenvergleich öffnen
                      </button>
                    </div>
                  </details>
                ))}
              </div>
            )}
            <p className="mt-3 text-[11px] leading-relaxed text-zinc-600">
              Kein Kaufvorschlag: Die Liste zeigt nur, welche Aktien nach deinen Schwellen wenige Warnzeichen haben. Sie ersetzt weder die Prüfung des Geschäfts noch eine Beratung.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
