import { useMemo, useState } from 'react'
import type { Fundamentals } from './fundamentals'
import { comparePeers, METRICS, type MetricFormat, type PeerMode, type PeerScope } from './peers'
import type { Stock } from './types'

const REGION_NAME: Record<Stock['region'], string> = { EU: 'Europa', US: 'USA', JP: 'Japan', EM: 'Emerging Markets' }
const RANK_ROWS = 10
const SHORT: Record<string, string> = { om: 'Op. Marge', g: 'Wachstum', perf6m: '6M' }

function fmt(v: number | null | undefined, format: MetricFormat): string {
  if (v == null) return '–'
  const n = (x: number, d: number) => x.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })
  if (format === 'pct') return `${n(v * 100, 1)} %`
  if (format === 'pctPoints') return `${n(v, 0)} %`
  return n(v, 1)
}

function barColor(p: number): string {
  if (p >= 66) return 'bg-emerald-500'
  if (p >= 33) return 'bg-amber-400'
  return 'bg-red-400'
}

export default function PeerComparison({
  stock,
  allStocks,
  fundamentals,
  onSelect,
}: {
  stock: Stock
  allStocks: Stock[]
  fundamentals: Record<string, Fundamentals> | null
  onSelect: (s: Stock) => void
}) {
  const [scope, setScope] = useState<PeerScope>('global')
  const [mode, setMode] = useState<PeerMode>('direct')
  const result = useMemo(
    () => comparePeers(stock, allStocks, fundamentals, scope, mode),
    [stock, allStocks, fundamentals, scope, mode]
  )
  const [showAll, setShowAll] = useState(false)

  const chips = <T extends string>(value: T, set: (v: T) => void, options: [T, string][]) => (
    <div className="flex rounded-lg bg-zinc-950 p-1 ring-1 ring-zinc-800 w-fit">
      {options.map(([key, label]) => (
        <button
          key={key}
          onClick={() => set(key)}
          className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
            value === key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {chips<PeerMode>(mode, setMode, [
        ['direct', 'Direkte Wettbewerber'],
        ['industry', 'Ganze Branche'],
      ])}
      {chips<PeerScope>(scope, setScope, [
        ['global', 'Weltweit'],
        ['region', `Nur ${REGION_NAME[stock.region]}`],
      ])}
    </div>
  )

  const ranking = result?.ranking ?? []
  const selfIdx = ranking.findIndex((r) => r.isSelf)
  const selfOutside = !showAll && selfIdx >= RANK_ROWS
  const shownRows = showAll ? ranking : selfOutside ? [...ranking.slice(0, RANK_ROWS), ranking[selfIdx]] : ranking.slice(0, RANK_ROWS)
  const table = METRICS.filter((m) => m.key !== 'fcf' && m.key !== 'de')

  return (
    <section className="mt-6 border-t border-zinc-800 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-200">Branchenvergleich</h3>
      </div>
      <div className="mt-2">{controls}
      </div>

      {!result ? (
        <p className="mt-3 text-sm text-zinc-500">Zu wenige vergleichbare Unternehmen für einen Vergleich.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-zinc-500">
            Vergleichsgruppe: {result.basis === 'industry' ? 'Branche' : 'Sektor'} „{result.basisLabel}“ ·{' '}
            {result.groupSize} Unternehmen inkl. dieser Aktie
            {result.basis === 'sector' && ' (Branche zu klein, Vergleich auf Sektor-Ebene)'}
          </p>
          <p className="text-xs text-zinc-600">
            {result.mode === 'direct'
              ? 'Auswahl: gleiche Branche, ähnliche Geschäftsbeschreibung und ähnliche Größe, ohne Doppelnotierungen.'
              : 'Alle Unternehmen der Branche, ohne Doppelnotierungen.'}
          </p>

          {result.composite && (
            <div className="mt-3 rounded-lg bg-zinc-950/60 ring-1 ring-zinc-800 px-3 py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="text-xs text-zinc-500">Gesamt über die Kennzahlen unten</span>
                <span className="text-sm font-semibold tabular-nums text-zinc-100">
                  Platz {result.composite.rank} von {result.composite.n}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-zinc-800">
                <div
                  className={`h-1.5 rounded-full ${barColor(result.composite.percentile)}`}
                  style={{ width: `${Math.max(4, result.composite.percentile)}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-zinc-500">
                Schneidet im Schnitt besser ab als {Math.round(result.composite.percentile)} % der Vergleichsgruppe.
              </p>
            </div>
          )}

          <ul className="mt-3 space-y-2.5">
            {result.metrics.map((m) => (
              <li key={m.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="text-zinc-300">
                    {m.label}
                    <span className="ml-1.5 text-xs text-zinc-600">{m.higherBetter ? 'höher = besser' : 'niedriger = besser'}</span>
                  </span>
                  <span className="tabular-nums text-zinc-200">
                    <span className="font-medium">{fmt(m.value, m.format)}</span>
                    <span className="ml-2 text-xs text-zinc-500">Median {fmt(m.median, m.format)}</span>
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-zinc-800">
                    <div
                      className={`h-1.5 rounded-full ${barColor(m.percentile)}`}
                      style={{ width: `${Math.max(4, m.percentile)}%` }}
                    />
                  </div>
                  <span className="w-28 shrink-0 text-right text-xs tabular-nums text-zinc-500">
                    Platz {m.rank} von {m.n}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Rangliste der Vergleichsgruppe</h4>
            <div className="mt-2 overflow-x-auto rounded-lg ring-1 ring-zinc-800">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-zinc-950/60 text-zinc-500">
                    <th className="px-2 py-1.5 text-right font-medium" title="Gesamtrang über die sechs Kennzahlen oben (gleich gewichtet)">
                      #
                    </th>
                    <th className="px-2 py-1.5 text-left font-medium">Unternehmen</th>
                    <th className="px-2 py-1.5 text-right font-medium">Marktkap</th>
                    {table.map((m) => (
                      <th key={m.key} className="px-2 py-1.5 text-right font-medium whitespace-nowrap">
                        {SHORT[m.key] ?? m.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {shownRows.map((row) => {
                    const p = row.stock
                    return (
                      <tr
                        key={p.ticker}
                        className={`${row.isSelf ? 'bg-zinc-800/70' : 'cursor-pointer hover:bg-zinc-800/50'}`}
                        onClick={row.isSelf ? undefined : () => onSelect(p)}
                      >
                        <td className="px-2 py-1.5 text-right tabular-nums text-zinc-500">{row.rank ?? '–'}</td>
                        <td className="max-w-[170px] px-2 py-1.5">
                          <div className="truncate text-zinc-200" title={p.name}>
                            {p.name}
                            {row.isSelf && <span className="ml-1.5 text-zinc-500">· diese Aktie</span>}
                          </div>
                          <div className="text-zinc-600">{p.ticker}</div>
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-zinc-300">
                          {p.marketCapEUR != null
                            ? `${(p.marketCapEUR / 1e9).toLocaleString('de-DE', { maximumFractionDigits: p.marketCapEUR >= 1e11 ? 0 : 1 })} Mrd €`
                            : '–'}
                        </td>
                        {table.map((m) => (
                          <td key={m.key} className="px-2 py-1.5 text-right tabular-nums text-zinc-300">
                            {fmt(m.get(p, fundamentals?.[p.ticker]), m.format)}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {ranking.length > RANK_ROWS + (selfOutside ? 1 : 0) && (
              <button onClick={() => setShowAll((v) => !v)} className="mt-1.5 text-xs text-zinc-500 underline hover:text-zinc-300">
                {showAll ? 'weniger anzeigen' : `alle ${ranking.length} anzeigen`}
              </button>
            )}
            <p className="mt-1 text-xs text-zinc-600">Sortiert nach Gesamtrang, Klick auf eine Zeile öffnet die Aktie.</p>
          </div>
          <p className="mt-3 text-xs text-zinc-600">
            Relativer Vergleich innerhalb der Gruppe auf Basis der gezeigten Kennzahlen – keine Anlageempfehlung.
            Einmalige Effekte, unterschiedliche Rechnungslegung und Währungen können einzelne Werte verzerren.
          </p>
        </>
      )}
    </section>
  )
}
