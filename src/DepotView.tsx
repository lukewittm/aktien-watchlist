import { useMemo, useState, type ReactNode } from 'react'
import type { DepotAnalysis, DepotSignal, Position } from './depot'
import { shortName } from './names'
import type { Stock } from './types'

const eur = (v: number, d = 0) => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} %`
const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-red-400' : 'text-zinc-300')
const CARD = 'rounded-2xl bg-zinc-900/60 ring-1 ring-white/5'

export function LockScreen({ onUnlock, error, busy }: { onUnlock: (pin: string, remember: boolean) => void; error: string; busy: boolean }) {
  const [pin, setPin] = useState('')
  const [remember, setRemember] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (pin) onUnlock(pin, remember)
      }}
      className={`${CARD} mx-auto max-w-sm p-8 text-center`}
    >
      <div className="text-3xl" aria-hidden>
        🔒
      </div>
      <h2 className="mt-3 text-lg font-semibold">Persönlicher Bereich</h2>
      <p className="mt-1 text-sm text-zinc-400">Watchlist und Depot sind mit einem Code geschützt.</p>
      <input
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        value={pin}
        onChange={(e) => {
          const v = e.target.value
          setPin(v)
          if (v.length === 4) onUnlock(v, remember)
        }}
        placeholder="Code"
        aria-label="Code"
        className="mt-5 h-11 w-full rounded-lg bg-zinc-950 text-center text-lg tracking-[0.5em] text-zinc-100 ring-1 ring-zinc-800 placeholder:tracking-normal placeholder:text-zinc-600 focus:outline-none focus:ring-zinc-500"
      />
      <div className="mt-2 h-5 text-sm text-red-400" role="alert">
        {busy ? <span className="text-zinc-500">Prüfe …</span> : error}
      </div>
      <label className="mt-2 flex items-center justify-center gap-2 text-xs text-zinc-500">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Auf diesem Gerät merken
      </label>
      <button type="submit" disabled={!pin || busy} className="mt-4 w-full rounded-lg bg-zinc-700 py-2 text-sm font-medium text-white hover:bg-zinc-600 disabled:opacity-40">
        Öffnen
      </button>
    </form>
  )
}

export function DepotCard({ positions, stocks, onSelect, onLock }: { positions: Position[]; stocks: Stock[]; onSelect: (s: Stock) => void; onLock: () => void }) {
  const rows = useMemo(() => {
    const by = new Map(stocks.map((s) => [s.ticker, s]))
    return positions
      .map((p) => {
        const s = by.get(p.ticker)
        const cost = p.shares * p.buyPrice
        const value = s ? p.shares * s.price : null
        return { p, s, cost, value, gain: value != null ? value - cost : null, gainPct: value != null ? (value / cost - 1) * 100 : null }
      })
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  }, [positions, stocks])

  const priced = rows.filter((r) => r.value != null)
  const value = priced.reduce((a, r) => a + (r.value ?? 0), 0)
  const cost = priced.reduce((a, r) => a + r.cost, 0)
  const gain = value - cost
  const gainPct = cost ? (value / cost - 1) * 100 : 0

  return (
    <section className={`${CARD} mb-4 p-4`}>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Mein Depot</h2>
        <button onClick={onLock} className="text-xs text-zinc-500 hover:text-zinc-300">
          🔒 Sperren
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{eur(value)}</div>
          <div className="text-xs text-zinc-500">aktueller Wert</div>
        </div>
        <div>
          <div className={`text-lg font-medium tabular-nums ${tone(gain)}`}>
            {gain > 0 ? '+' : ''}
            {eur(gain)} <span className="text-sm">({pct(gainPct)})</span>
          </div>
          <div className="text-xs text-zinc-500">seit Kauf (Einsatz {eur(cost)})</div>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] text-zinc-500">
              <th className="py-1.5 pr-2 font-normal">Aktie</th>
              <th className="hidden px-2 py-1.5 text-right font-normal sm:table-cell">Stück</th>
              <th className="hidden px-2 py-1.5 text-right font-normal sm:table-cell">Kauf</th>
              <th className="hidden px-2 py-1.5 text-right font-normal sm:table-cell">Kurs</th>
              <th className="px-2 py-1.5 text-right font-normal">Wert</th>
              <th className="py-1.5 pl-2 text-right font-normal">
                <span className="sm:hidden">G/V</span>
                <span className="hidden sm:inline">Gewinn / Verlust</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {rows.map(({ p, s, value: v, gain: g, gainPct: gp }) => (
              <tr key={p.ticker} className={s && s.kind !== 'etc' ? 'cursor-pointer hover:bg-zinc-900/60' : ''} onClick={() => s && s.kind !== 'etc' && onSelect(s)}>
                <td className="py-2 pr-2">
                  <div className="font-medium text-zinc-100">{s ? shortName(s.name) : p.ticker}</div>
                  <div className="text-xs text-zinc-500">
                    {p.ticker}
                    <span className="sm:hidden"> · {p.shares} Stk</span>
                  </div>
                </td>
                <td className="hidden px-2 py-2 text-right tabular-nums text-zinc-300 sm:table-cell">{p.shares}</td>
                <td className="hidden px-2 py-2 text-right tabular-nums text-zinc-400 sm:table-cell">{eur(p.buyPrice, 2)}</td>
                <td className="hidden px-2 py-2 text-right tabular-nums text-zinc-300 sm:table-cell">{s ? eur(s.price, 2) : '–'}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-zinc-200">{v != null ? eur(v) : '–'}</td>
                <td className={`whitespace-nowrap py-2 pl-2 text-right tabular-nums ${g != null ? tone(g) : 'text-zinc-600'}`}>
                  {g != null && gp != null ? (
                    <>
                      <div className="font-medium">{pct(gp)}</div>
                      <div className="text-xs opacity-80">
                        {g > 0 ? '+' : ''}
                        {eur(g)}
                      </div>
                    </>
                  ) : (
                    '–'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-zinc-600">Kurse in Euro (Umrechnung zum jeweiligen Tageskurs), ohne Gebühren und Steuern.</p>
    </section>
  )
}

const CHIP: Record<DepotSignal['tone'], string> = {
  good: 'bg-emerald-500/10 text-emerald-300',
  warn: 'bg-amber-500/10 text-amber-300',
  bad: 'bg-red-500/10 text-red-300',
  neutral: 'bg-zinc-800 text-zinc-300',
}

function Chip({ s }: { s: DepotSignal }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] ${CHIP[s.tone]}`}>
      <span className="opacity-70">{s.label}</span>
      <span className="hidden sm:inline">{s.text}</span>
    </span>
  )
}

/** Einklappbarer Abschnitt: auf großen Bildschirmen offen, auf dem Handy zu (weniger Scrollen) */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 768)
  return (
    <details open={open} className="group mt-3 rounded-xl ring-1 ring-white/5">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-900/60">
        {title}
        <span className="text-xs text-zinc-600 transition-transform group-open:rotate-90">▸</span>
      </summary>
      <div className="px-3 pb-3 pt-1">{children}</div>
    </details>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-sm leading-relaxed text-zinc-300">
          <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-600" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

/** KI-Depotcheck: Einordnung je Aktie und fürs Gesamtdepot (Entscheidungshilfe, keine Anlageberatung) */
export function DepotAnalysisCard({ analysis, positions, stocks, onSelect }: { analysis: DepotAnalysis | null; positions: Position[]; stocks: Stock[]; onSelect: (s: Stock) => void }) {
  if (!analysis) {
    return (
      <section className={`${CARD} mb-4 p-4 text-sm text-zinc-500`}>
        Der KI-Depotcheck ist noch nicht erstellt. Er wird beim nächsten automatischen Lauf angelegt.
      </section>
    )
  }
  const by = new Map(stocks.map((s) => [s.ticker, s]))
  const shown = positions.filter((p) => analysis.positionen[p.ticker])
  return (
    <section className={`${CARD} mb-4 p-4`}>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Depotcheck</h2>
        <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">KI</span>
      </div>
      <p className="mt-3 text-[15px] leading-relaxed text-zinc-100">{analysis.depot.summary}</p>

      {analysis.depot.klumpen.length > 0 && (
        <Fold title="Aufstellung">
          <Bullets items={analysis.depot.klumpen} />
        </Fold>
      )}
      {analysis.depot.zusammenhaenge.length > 0 && (
        <Fold title="Marktlage und Zinsen">
          <Bullets items={analysis.depot.zusammenhaenge} />
        </Fold>
      )}

      <h3 className="mb-2 mt-5 text-xs font-medium text-zinc-500">Je Aktie</h3>
      <div className="divide-y divide-zinc-800/70 rounded-xl ring-1 ring-white/5">
        {shown.map((p) => {
          const a = analysis.positionen[p.ticker]
          const s = by.get(p.ticker)
          return (
            <details key={p.ticker} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 hover:bg-zinc-900/60">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-zinc-100">{s ? shortName(s.name) : p.ticker}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {a.signale.map((g) => (
                      <Chip key={g.label} s={g} />
                    ))}
                  </div>
                </div>
                <span className="shrink-0 text-xs text-zinc-600 transition-transform group-open:rotate-90">▸</span>
              </summary>
              <div className="space-y-3 px-3 pb-3 pt-1 text-sm">
                {a.einordnung && <p className="leading-relaxed text-zinc-300">{a.einordnung}</p>}
                <div className="flex flex-wrap gap-1 sm:hidden">
                  {a.signale.map((g) => (
                    <span key={g.label} className={`rounded-md px-1.5 py-0.5 text-[11px] ${CHIP[g.tone]}`}>
                      {g.label}: {g.text}
                    </span>
                  ))}
                </div>
                {(a.dafuer.length > 0 || a.dagegen.length > 0) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 text-xs font-medium text-emerald-400/90">Was dafür spricht</div>
                      {a.dafuer.length ? <Bullets items={a.dafuer} /> : <p className="text-xs text-zinc-600">nichts Belegbares</p>}
                    </div>
                    <div>
                      <div className="mb-1 text-xs font-medium text-amber-400/90">Was zur Vorsicht mahnt</div>
                      {a.dagegen.length ? <Bullets items={a.dagegen} /> : <p className="text-xs text-zinc-600">nichts Belegbares</p>}
                    </div>
                  </div>
                )}
                {a.beobachten && (
                  <p className="text-zinc-400">
                    <span className="text-zinc-500">Worauf achten: </span>
                    {a.beobachten}
                  </p>
                )}
                {a.frage && <p className="rounded-lg bg-zinc-950/60 px-3 py-2 italic text-zinc-300">{a.frage}</p>}
                {a.news.map((n) => (
                  <a key={n.u} href={n.u} target="_blank" rel="noreferrer" className="block truncate text-xs text-zinc-500 underline hover:text-zinc-300">
                    {n.s}: {n.t}
                  </a>
                ))}
                {s && s.kind !== 'etc' && (
                  <button onClick={() => onSelect(s)} className="text-xs text-zinc-500 underline hover:text-zinc-300">
                    Details und Branchenvergleich öffnen
                  </button>
                )}
              </div>
            </details>
          )
        })}
      </div>

      {analysis.ideen.length > 0 && (
        <>
          <h3 className="mb-1 mt-5 text-xs font-medium text-zinc-500">Zum Anschauen: Lücken im Depot</h3>
          <p className="mb-2 text-xs text-zinc-600">Sektoren ohne Aktie im Depot, je ein Wert mit stabilem Aufwärtstrend nach fester Regel. Keine Empfehlung.</p>
          <div className="divide-y divide-zinc-800/70 rounded-xl ring-1 ring-white/5">
            {analysis.ideen.map((i) => {
              const s = by.get(i.ticker)
              return (
                <div key={i.ticker} className={`px-3 py-2.5 ${s ? 'cursor-pointer hover:bg-zinc-900/60' : ''}`} onClick={() => s && onSelect(s)}>
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="text-sm font-medium text-zinc-100">
                      {i.name} <span className="text-xs font-normal text-zinc-500">{i.ticker} · {i.sektor}</span>
                    </div>
                    <div className="whitespace-nowrap text-xs tabular-nums text-zinc-500">
                      {i.perf6m != null && <span className={tone(i.perf6m)}>{pct(i.perf6m)}</span>} <span className="text-zinc-600">6M</span>
                    </div>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-400">{i.warum}</p>
                </div>
              )
            })}
          </div>
        </>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-zinc-600">
        Keine Anlageberatung. Automatisch aus Kennzahlen und Schlagzeilen erzeugt (Stand {analysis.dataDate.split('-').reverse().join('.')}); Zahlen werden geprüft, Fehler sind trotzdem möglich. Die Ampeln beschreiben nur Kennzahlen im Vergleich zur Branche, sie bewerten nicht, ob eine Aktie gut oder schlecht ist.
      </p>
    </section>
  )
}
