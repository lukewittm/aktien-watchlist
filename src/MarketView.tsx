import { useEffect, useMemo, useState } from 'react'
import { countryCodeOf } from './country'
import { loadFundamentals, type Fundamentals } from './fundamentals'
import {
  bySector,
  byCountry,
  byIndustry,
  groupBy,
  loadBrief,
  loadMarket,
  notableDays,
  periodChange,
  PERIOD_LABEL,
  stockMoves,
  type GroupStat,
  type MarketBrief,
  type MarketFile,
  type MarketPeriod,
  type MarketSeries,
} from './market'
import type { Stock } from './types'

const PERIODS: MarketPeriod[] = ['1T', '1W', '1M', '3M']
const GROUP_TITLE: Record<MarketSeries['group'], string> = {
  indices: 'Aktienindizes',
  rates: 'Zinsen & Schwankungsangst',
  fx: 'Währungen, Rohstoffe & Krypto',
}
const NEWS_VISIBLE = 20

const nf = (v: number, d: number) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${nf(v, d)}`
const pctClass = (v: number) => (v >= 0 ? 'text-emerald-400' : 'text-red-400')

function formatLevel(s: MarketSeries, v: number): string {
  if (s.kind === 'pts') return s.unit === '%' ? `${nf(v, 2)} %` : nf(v, 1)
  if (s.symbol === 'EURUSD=X') return nf(v, 4)
  return nf(v, Math.abs(v) >= 1000 ? 0 : 2)
}

function MiniLine({ history }: { history: [string, number][] }) {
  const pts = history.slice(-65).map(([, c]) => c)
  if (pts.length < 2) return null
  const min = Math.min(...pts)
  const span = Math.max(...pts) - min || 1
  const W = 88
  const H = 26
  const d = pts
    .map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - min) / span) * (H - 4)).toFixed(1)}`)
    .join('')
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block shrink-0" aria-hidden>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" className="text-zinc-500" />
    </svg>
  )
}

function SeriesCard({ s, period }: { s: MarketSeries; period: MarketPeriod }) {
  const ch = periodChange(s.history, period)
  const last = s.history[s.history.length - 1][1]
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/60 ring-1 ring-zinc-800 px-3 py-2">
      <div className="min-w-0">
        <div className="truncate text-xs text-zinc-500" title={s.name}>
          {s.name}
        </div>
        <div className="text-sm font-medium tabular-nums text-zinc-100">{formatLevel(s, last)}</div>
        <div className="text-xs tabular-nums">
          {ch == null ? (
            <span className="text-zinc-600">–</span>
          ) : s.kind === 'pct' ? (
            <span className={pctClass(ch.pct)}>{signed(ch.pct)} %</span>
          ) : (
            <span className="text-zinc-300">
              {signed(ch.abs, s.unit === '%' ? 2 : 1)} {s.unit === '%' ? '%-Pkt.' : 'Pkt.'}
            </span>
          )}
        </div>
      </div>
      <MiniLine history={s.history} />
    </div>
  )
}

function DivergingList({ rows, title, hint }: { rows: GroupStat[]; title: string; hint?: string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.median)), 0.1)
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      {hint && <p className="text-xs text-zinc-600">{hint}</p>}
      <ul className="mt-2 space-y-1">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(0,9.5rem)_1fr_4.5rem] items-center gap-2 text-xs" title={`${r.n} Aktien, ${Math.round(r.fallingPct)} % davon im Minus`}>
            <span className="truncate text-zinc-300">
              {r.key}
              <span className="ml-1 text-zinc-600">{r.n}</span>
            </span>
            <span className="relative h-2 rounded-full bg-zinc-800/70">
              <span className="absolute inset-y-0 left-1/2 w-px bg-zinc-600" />
              <span
                className={`absolute inset-y-0 rounded-full ${r.median >= 0 ? 'left-1/2 bg-emerald-500/80' : 'right-1/2 bg-red-400/80'}`}
                style={{ width: `${Math.max(1, (Math.abs(r.median) / max) * 50)}%` }}
              />
            </span>
            <span className={`text-right tabular-nums ${pctClass(r.median)}`}>{signed(r.median)} %</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function MarketView({ stocks, onSelect }: { stocks: Stock[]; onSelect: (s: Stock) => void }) {
  const [market, setMarket] = useState<MarketFile | null | undefined>(undefined)
  const [funds, setFunds] = useState<Record<string, Fundamentals> | null>(null)
  const [period, setPeriod] = useState<MarketPeriod>('1W')
  const [feed, setFeed] = useState('all')
  const [newsAll, setNewsAll] = useState(false)
  const [brief, setBrief] = useState<MarketBrief | null>(null)

  useEffect(() => {
    let cancelled = false
    loadMarket().then((m) => !cancelled && setMarket(m))
    loadFundamentals().then((f) => !cancelled && setFunds(f?.stocks ?? null))
    loadBrief().then((b) => !cancelled && setBrief(b))
    return () => {
      cancelled = true
    }
  }, [])

  const moves = useMemo(() => stockMoves(stocks, period), [stocks, period])
  const breadth = useMemo(() => {
    if (!moves.length) return null
    const falling = moves.filter((m) => m.pct < 0).length
    const sorted = moves.map((m) => m.pct).sort((a, b) => a - b)
    return { n: moves.length, fallingPct: (falling / moves.length) * 100, median: sorted[Math.floor(sorted.length / 2)] }
  }, [moves])
  const sectors = useMemo(() => groupBy(moves, bySector), [moves])
  const countries = useMemo(() => groupBy(moves, byCountry), [moves])
  const industries = useMemo(() => groupBy(moves, byIndustry(funds)), [moves, funds])
  const ranked = useMemo(() => [...moves].sort((a, b) => a.pct - b.pct), [moves])
  const losers = ranked.slice(0, 8)
  const winners = ranked.slice(-8).reverse()
  // Nur anzeigen, wenn nicht älter als 5 Tage (sonst würde ein veralteter Text neue Zahlen kommentieren)
  const briefFresh = useMemo(() => !!brief && Date.now() - new Date(brief.generatedAt).getTime() < 5 * 864e5, [brief])
  const days = useMemo(() => (market ? notableDays(market.series) : []), [market])

  const news = useMemo(
    () => (market?.news ?? []).filter((n) => feed === 'all' || n.s === feed),
    [market, feed]
  )
  const feedName = (id: string) => market?.feeds.find((f) => f.id === id)?.name ?? id

  const stockRow = (m: { stock: Stock; pct: number }) => (
    <li key={m.stock.ticker}>
      <button onClick={() => onSelect(m.stock)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-zinc-800/60">
        <span className="min-w-0 truncate text-zinc-200">
          {m.stock.name}
          <span className="ml-1.5 text-zinc-600">
            {m.stock.ticker} · {countryCodeOf(m.stock.ticker)}
          </span>
        </span>
        <span className={`shrink-0 tabular-nums ${pctClass(m.pct)}`}>{signed(m.pct)} %</span>
      </button>
    </li>
  )

  if (market === undefined) return <p className="text-sm text-zinc-500">Lade Marktdaten …</p>

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800">
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                period === p ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-500">
          Zeitraum: {PERIOD_LABEL[period]}
          {market && ` · Marktdaten Stand ${new Date(market.fetchedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`}
        </p>
      </div>

      {briefFresh && brief && (
        <section className="rounded-xl bg-zinc-900/60 ring-1 ring-zinc-800 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-200">Wochenüberblick</h2>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">automatisch erzeugt</span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">{brief.summary}</p>
          {brief.highlights.length > 0 && (
            <ul className="mt-3 space-y-2.5">
              {brief.highlights.map((h) => (
                <li key={h.title} className="rounded-lg bg-zinc-950/50 ring-1 ring-zinc-800 px-3 py-2.5">
                  <div className="text-sm font-medium text-zinc-200">{h.title}</div>
                  <p className="mt-1 text-sm text-zinc-300">
                    <span className="mr-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500">Zahlen</span>
                    {h.beobachtung}
                  </p>
                  <p className="mt-1.5 text-sm text-zinc-400">
                    <span
                      className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        h.stuetzung === 'direkt'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : h.stuetzung === 'indirekt'
                            ? 'bg-amber-400/15 text-amber-300'
                            : 'bg-zinc-800 text-zinc-400'
                      }`}
                      title="Wie gut die Schlagzeilen diese Begründung tragen"
                    >
                      {h.stuetzung === 'direkt' ? 'laut Schlagzeile' : h.stuetzung === 'indirekt' ? 'nur thematisch passend' : 'Ursache nicht erkennbar'}
                    </span>
                    {h.begruendung}
                  </p>
                  {h.news.length > 0 && (
                    <p className="mt-1 text-xs text-zinc-500">
                      Quelle:{' '}
                      {h.news.map((n, i) => (
                        <span key={n.u}>
                          {i > 0 && ' · '}
                          <a href={n.u} target="_blank" rel="noreferrer noopener" className="underline hover:text-zinc-300" title={n.t}>
                            {n.s}: {n.t.length > 70 ? n.t.slice(0, 70) + ' …' : n.t}
                          </a>
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-zinc-600">
            Von Claude aus den hier gezeigten Zahlen und Schlagzeilen formuliert (Stand {new Date(brief.dataDate + 'T00:00:00').toLocaleDateString('de-DE')}).
            Ursachen sind Vermutungen und können falsch sein, keine Anlageberatung.
          </p>
        </section>
      )}

      {market ? (
        <section>
          <h2 className="text-sm font-semibold text-zinc-200">Märkte & Makro</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Indizes in Landeswährung. Bei Zinsen und VIX ist die Veränderung in Punkten bzw. Prozentpunkten angegeben.
          </p>
          <div className="mt-3 space-y-4">
            {(Object.keys(GROUP_TITLE) as MarketSeries['group'][]).map((g) => (
              <div key={g}>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{GROUP_TITLE[g]}</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {market.series
                    .filter((s) => s.group === g)
                    .map((s) => (
                      <SeriesCard key={s.symbol} s={s} period={period} />
                    ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <p className="rounded-lg ring-1 ring-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-400">
          Marktdaten nicht verfügbar. Lokal mit <code className="text-zinc-300">npm run fetch:market</code> erzeugen; auf der
          Live-Seite werden sie bei jedem Deploy geholt.
        </p>
      )}

      <section>
        <h2 className="text-sm font-semibold text-zinc-200">Wie breit war die Bewegung?</h2>
        {breadth ? (
          <>
            <p className="mt-1 text-sm text-zinc-300">
              Von <span className="tabular-nums">{breadth.n}</span> Aktien (Marktkap ≥ 2 Mrd €) waren{' '}
              <span className={`font-medium tabular-nums ${breadth.fallingPct >= 50 ? 'text-red-400' : 'text-emerald-400'}`}>
                {Math.round(breadth.fallingPct)} %
              </span>{' '}
              im Minus, die mittlere Aktie bewegte sich um{' '}
              <span className={`tabular-nums ${pctClass(breadth.median)}`}>{signed(breadth.median)} %</span>.
            </p>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-emerald-500/70">
              <div className="bg-red-400/80" style={{ width: `${breadth.fallingPct}%` }} />
            </div>
            <p className="mt-1 text-xs text-zinc-600">
              Alle Aktien im Universum, in Euro gerechnet. Beim letzten Handelstag fehlen Börsen, die an dem Tag nicht gehandelt haben.
            </p>
          </>
        ) : (
          <p className="mt-1 text-sm text-zinc-500">Für diesen Zeitraum liegen keine Daten vor.</p>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold text-zinc-200">Wer war betroffen?</h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          Mittlere Kursveränderung je Gruppe (Median, in Euro), schwächste zuerst. Die Zahl hinter dem Namen ist die Anzahl Aktien.
        </p>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <DivergingList rows={sectors} title="Sektoren" />
          <DivergingList rows={countries} title="Länder" />
          {industries.length > 0 && (
            <>
              <DivergingList rows={industries.slice(0, 10)} title="Schwächste Branchen" hint="Branchen mit mindestens 4 Aktien" />
              <DivergingList rows={industries.slice(-10).reverse()} title="Stärkste Branchen" hint="Branchen mit mindestens 4 Aktien" />
            </>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold text-zinc-200">Größte Verlierer und Gewinner</h2>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <ul>{losers.map(stockRow)}</ul>
          <ul>{winners.map(stockRow)}</ul>
        </div>
      </section>

      {days.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-zinc-200">Auffällige Handelstage</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Tage der letzten 3 Monate, an denen S&P 500, Nasdaq oder der Halbleiter-Index um mindestens 1,5 % bewegt haben.
          </p>
          <ul className="mt-2 divide-y divide-zinc-800/70 rounded-lg ring-1 ring-zinc-800">
            {days.map((d) => (
              <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2 text-xs">
                <span className="text-zinc-300">
                  {new Date(d.date + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}
                </span>
                <span className="flex flex-wrap gap-x-3 tabular-nums">
                  {d.moves.map((m) => (
                    <span key={m.name} className="text-zinc-500">
                      {m.name.replace(' Composite', '').replace(' (SOX)', '')}{' '}
                      <span className={pctClass(m.pct)}>{signed(m.pct)} %</span>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {market && market.news.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-zinc-200">Schlagzeilen</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Nur Titel mit Link zur Quelle. Eine Schlagzeile ist keine gesicherte Erklärung für eine Kursbewegung.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[{ id: 'all', name: 'Alle' }, ...market.feeds.filter((f) => market.news.some((n) => n.s === f.id))].map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  setFeed(f.id)
                  setNewsAll(false)
                }}
                className={`rounded-md px-2.5 py-1 text-xs ring-1 transition-colors ${
                  feed === f.id ? 'bg-zinc-700 text-white ring-zinc-600' : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-zinc-800/70 rounded-lg ring-1 ring-zinc-800">
            {news.slice(0, newsAll ? undefined : NEWS_VISIBLE).map((n) => (
              <li key={n.u} className="px-3 py-2">
                <a href={n.u} target="_blank" rel="noreferrer noopener" className="text-sm text-zinc-200 hover:text-white hover:underline">
                  {n.t}
                </a>
                <div className="mt-0.5 text-xs text-zinc-600">
                  {feedName(n.s)} ·{' '}
                  {new Date(n.d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </div>
              </li>
            ))}
          </ul>
          {news.length > NEWS_VISIBLE && (
            <button onClick={() => setNewsAll((v) => !v)} className="mt-2 text-xs text-zinc-500 underline hover:text-zinc-300">
              {newsAll ? 'weniger anzeigen' : `alle ${news.length} anzeigen`}
            </button>
          )}
        </section>
      )}

      <p className="text-xs text-zinc-600">
        Zahlen von Yahoo Finance, Schlagzeilen aus öffentlichen RSS-Feeds (CNBC, Tagesschau, Fed, EZB). Reine Information, keine Anlageberatung.
      </p>
    </div>
  )
}
