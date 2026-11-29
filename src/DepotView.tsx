import { useMemo, useState } from 'react'
import type { Position } from './depot'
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
              <th className="py-1.5 pl-2 text-right font-normal">Gewinn / Verlust</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {rows.map(({ p, s, value: v, gain: g, gainPct: gp }) => (
              <tr key={p.ticker} className={s ? 'cursor-pointer hover:bg-zinc-900/60' : ''} onClick={() => s && onSelect(s)}>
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
