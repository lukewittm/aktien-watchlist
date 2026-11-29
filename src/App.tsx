import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Sparkline from './Sparkline'
import StockDetail from './StockDetail'
import { loadWatchlist, saveWatchlist, type WatchlistEntry } from './watchlist'
import { getFmpKey, setFmpKey } from './isin'
import { hydrate, type RawPricesFile } from './hydrate'
import { computeConsistency, percentileRank, type Consistency } from './consistency'
import { getNewcomers, rememberTop } from './newInTop'
import { countryCodeOf, countryOf, HIGH_INFLATION_COUNTRY_CODES } from './country'
import MarketView from './MarketView'
import { shortName } from './names'
import { DepotAnalysisCard, DepotCard, LockScreen } from './DepotView'
import { useDepot } from './useDepot'
import DepotChart from './DepotChart'
import DepotRadar from './DepotRadar'
import type { Benchmark, PricesFile, Region, Stock } from './types'

type PerfKey = 'perf3m' | 'perf6m' | 'perf12m'
type SortKey =
  | 'name'
  | 'sector'
  | 'price'
  | 'marketCapEUR'
  | 'perf3m'
  | 'perf6m'
  | 'perf12m'
  | 'diff1d'
  | 'consistency3m'
  | 'consistency6m'
  | 'consistency12m'
  | 'combined'
  | `o:${string}`
type RankMode = 'perf' | 'combined'
type RegionFilter = Region | 'ALL'
type View = 'top' | 'watch' | 'market'
type WatchTab = 'depot' | 'signals' | 'analysis' | 'watched'
const WATCH_TABS: [WatchTab, string][] = [
  ['depot', 'Depot'],
  ['signals', 'Signale'],
  ['analysis', 'Analyse'],
  ['watched', 'Beobachtet'],
]

const FIELD = 'mt-1 h-9 w-full rounded-lg bg-zinc-950 px-2.5 text-sm text-zinc-100 ring-1 ring-zinc-800 focus:outline-none focus:ring-zinc-600'
const SEG = 'flex rounded-lg bg-zinc-950 p-0.5 ring-1 ring-zinc-800'
const segBtn = (on: boolean) =>
  `whitespace-nowrap rounded-md px-2.5 py-1 text-sm transition-colors sm:px-3 ${on ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`
/** Spalten-Sichtbarkeit: Spalte des gewählten Zeitraums immer (leicht hinterlegt), die übrigen erst ab md */
const colVis = (active: boolean) => (active ? 'bg-white/[0.03]' : 'hidden md:table-cell')

const REGION_LABELS: Record<RegionFilter, string> = {
  ALL: 'Alle',
  EU: 'Europa',
  US: 'USA',
  JP: 'Japan',
  EM: 'Emerging Markets',
}

const REGION_BADGE: Record<Region, string> = {
  EU: 'bg-blue-500/15 text-blue-300',
  US: 'bg-emerald-500/15 text-emerald-300',
  JP: 'bg-rose-500/15 text-rose-300',
  EM: 'bg-amber-500/15 text-amber-300',
}

const PERIOD_LABEL: Record<PerfKey, string> = { perf3m: '3 Monate', perf6m: '6 Monate', perf12m: '1 Jahr' }
const PERIOD_MONTHS: Record<PerfKey, number> = { perf3m: 3, perf6m: 6, perf12m: 12 }

const BENCH_SHORT: Record<string, string> = {
  'IWDA.L': 'vs World',
  'EIMI.L': 'vs EM',
  '^GSPC': 'vs S&P',
}

function formatMarketCap(v: number | null): string {
  if (v == null) return '–'
  if (v >= 1e12) return `${(v / 1e12).toFixed(2).replace('.', ',')} Bio €`
  return `${Math.round(v / 1e9)} Mrd €`
}

function formatPerf(v: number | null): string {
  if (v == null) return '–'
  const s = v.toFixed(1).replace('.', ',')
  return v > 0 ? `+${s} %` : `${s} %`
}

function perfClass(v: number | null): string {
  if (v == null) return 'text-zinc-500'
  return v >= 0 ? 'text-emerald-400' : 'text-red-400'
}

// Tagesveränderung aus den letzten beiden Historien-Punkten (bereits EUR-normiert)
function dailyDiff(history: [string, number][]): { abs: number; pct: number } | null {
  if (!history || history.length < 2) return null
  const last = history[history.length - 1][1]
  const prev = history[history.length - 2][1]
  if (!prev) return null
  // Identischer Kurs an zwei aufeinanderfolgenden Tagen ist bei aktiv gehandelten Aktien
  // praktisch nie echt – das ist fast immer der Forward-Fill der gemeinsamen Datums-Achse
  // (Heimatbörse an diesem Datum noch geschlossen/ungehandelt). Lieber "keine frischen
  // Daten" (–) zeigen als eine falsche "0,0 %"-Bewegung vortäuschen.
  if (last === prev) return null
  return { abs: last - prev, pct: (last / prev - 1) * 100 }
}


interface RefreshStatus {
  running: boolean
  log: string
  exitCode: number | null
  startedAt: number | null
  finishedAt: number | null
}

// Größten "NNN/MMM"-Treffer im Log finden (Ticker-Fortschritt, nicht die kleinere Benchmark-Zählung)
function parseProgress(log: string): string | null {
  const matches = [...log.matchAll(/(\d+)\/(\d+)/g)]
  if (!matches.length) return null
  const best = matches.reduce((a, b) => (Number(b[2]) > Number(a[2]) ? b : a))
  return `${best[1]}/${best[2]} Ticker`
}

function lastLogLine(log: string): string {
  const lines = log.trim().split('\n').filter(Boolean)
  return lines[lines.length - 1] ?? ''
}

// Periodenperformance einer Benchmark direkt aus ihrer Historie (für jeden Zeitraum)
function histPerf(history: [string, number][], months: number): number | null {
  if (!history?.length) return null
  const ref = new Date()
  ref.setMonth(ref.getMonth() - months)
  const refIso = ref.toISOString().slice(0, 10)
  let start: number | null = null
  for (const [date, close] of history) {
    if (date <= refIso) start = close
    else break
  }
  const end = history[history.length - 1][1]
  if (!start || !end) return null
  return (end / start - 1) * 100
}

export default function App() {
  const [data, setData] = useState<PricesFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>('top')
  const [region, setRegion] = useState<RegionFilter>('ALL')
  const [period, setPeriod] = useState<PerfKey>('perf3m')
  const [rankMode, setRankMode] = useState<RankMode>('combined')
  const [sortKey, setSortKey] = useState<SortKey | null>(null)
  const [sortAsc, setSortAsc] = useState(false)
  const [selected, setSelected] = useState<Stock | null>(null)
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(loadWatchlist)
  const depot = useDepot()
  const [watchTab, setWatchTab] = useState<WatchTab>('depot')
  const locked = view === 'watch' && !depot.unlocked
  const depotStocks = useMemo(() => (data ? [...data.stocks, ...(data.extras ?? [])] : []), [data])
  const [fmpKey, setFmpKeyState] = useState(getFmpKey)
  const [showKeyInput, setShowKeyInput] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  // Info-Banner statt reinem title-Tooltip: title zeigt auf Touch-Geräten (iPad etc.)
  // gar nichts an, weil es keinen Hover gibt. Klick/Tap funktioniert überall.
  const [showConsistencyInfo, setShowConsistencyInfo] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')

  const [refreshing, setRefreshing] = useState(false)
  const [refreshLog, setRefreshLog] = useState('')
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [refreshDoneAt, setRefreshDoneAt] = useState<number | null>(null)

  function saveKey() {
    setFmpKey(keyDraft)
    setFmpKeyState(keyDraft.trim())
    setShowKeyInput(false)
  }

  // Filter
  const [search, setSearch] = useState('')
  const [minCapBn, setMinCapBn] = useState(2)
  const [sector, setSector] = useState('ALL')
  const [country, setCountry] = useState('ALL')
  const [minPerf, setMinPerf] = useState('')
  const [maxPE, setMaxPE] = useState('')
  const [minDiv, setMinDiv] = useState('')
  const [above200, setAbove200] = useState(false)
  const [showWorldIndices, setShowWorldIndices] = useState(false)

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/prices.json`, { cache: 'no-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json() as Promise<RawPricesFile>
      })
      .then((raw) => setData(hydrate(raw)))
      .catch((e) => setError(String(e)))
  }, [])

  // Falls die Seite mitten in einem laufenden Fetch neu geladen wurde: Polling wieder aufnehmen
  useEffect(() => {
    fetch('/api/refresh')
      .then((r) => (r.ok ? (r.json() as Promise<RefreshStatus>) : null))
      .then((status) => {
        if (status?.running) setRefreshing(true)
      })
      .catch(() => {})
  }, [])

  async function startRefresh() {
    setRefreshError(null)
    setRefreshDoneAt(null)
    try {
      const res = await fetch('/api/refresh', { method: 'POST' })
      // Statischer Host ohne Dev-Server antwortet je nach Anbieter unterschiedlich
      // (GitHub Pages: 405, andere ggf. 404) – beides heißt "Endpoint gibt es hier nicht".
      if (res.status === 404 || res.status === 405) {
        setRefreshError('Nur im lokalen Dev-Server verfügbar (npm run dev). Die deployte Seite aktualisiert sich automatisch per täglichem Cron.')
        return
      }
      if (!res.ok && res.status !== 409) {
        setRefreshError(`Start fehlgeschlagen (HTTP ${res.status})`)
        return
      }
      setRefreshing(true)
    } catch (e) {
      setRefreshError(`Start fehlgeschlagen: ${String(e)}`)
    }
  }

  useEffect(() => {
    if (!refreshing) return
    let cancelled = false
    async function poll() {
      try {
        const res = await fetch('/api/refresh')
        if (!res.ok || cancelled) return
        const status: RefreshStatus = await res.json()
        if (cancelled) return
        setRefreshLog(status.log)
        if (!status.running) {
          setRefreshing(false)
          if (status.exitCode === 0) {
            setRefreshDoneAt(Date.now())
            fetch(`${import.meta.env.BASE_URL}data/prices.json?t=${Date.now()}`, { cache: 'no-store' })
              .then((r) => r.json() as Promise<RawPricesFile>)
              .then((raw) => setData(hydrate(raw)))
              .catch((e) => setError(String(e)))
          } else if (status.exitCode !== null) {
            setRefreshError(status.log.trim().split('\n').slice(-6).join('\n') || `Exit-Code ${status.exitCode}`)
          }
        }
      } catch {
        // Netzwerk-Hänger beim Pollen ignorieren, nächster Tick versucht es erneut
      }
    }
    poll()
    const id = setInterval(poll, 1500)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [refreshing])

  useEffect(() => saveWatchlist(watchlist), [watchlist])

  const watchedTickers = useMemo(() => new Set(watchlist.map((e) => e.ticker)), [watchlist])
  const benchmarks: Benchmark[] = useMemo(() => data?.benchmarks ?? [], [data])
  // Welt-Indizes (MSCI World/EM, S&P 500) standardmäßig ausgeblendet – Länder-Indizes
  // (ATX, KOSPI, ...) bleiben immer sichtbar, siehe Th-Spalten unten.
  const tableBenchmarks = useMemo(
    () => benchmarks.filter((b) => b.group === 'country' || showWorldIndices),
    [benchmarks, showWorldIndices]
  )
  const months = PERIOD_MONTHS[period]

  const sectors = useMemo(() => {
    const set = new Set<string>()
    for (const s of data?.stocks ?? []) set.add(s.sector)
    return [...set].sort((a, b) => a.localeCompare(b, 'de'))
  }, [data])

  const countries = useMemo(() => {
    const set = new Set<string>()
    for (const s of data?.stocks ?? []) set.add(countryOf(s.ticker))
    return [...set].sort((a, b) => a.localeCompare(b, 'de'))
  }, [data])

  // Benchmark-Performance für den aktiven Zeitraum, aus der Historie
  const benchPerf = useMemo(() => {
    const m: Record<string, number | null> = {}
    for (const b of benchmarks) m[b.ticker] = histPerf(b.history, months)
    return m
  }, [benchmarks, months])

  function outperf(stock: Stock, benchTicker: string): number | null {
    const sp = stock[period]
    const bp = benchPerf[benchTicker]
    if (sp == null || bp == null) return null
    return sp - bp
  }

  function toggleWatch(ticker: string) {
    setWatchlist((prev) =>
      prev.some((e) => e.ticker === ticker)
        ? prev.filter((e) => e.ticker !== ticker)
        : [...prev, { ticker, addedAt: new Date().toISOString(), note: '' }]
    )
  }

  function setNote(ticker: string, note: string) {
    setWatchlist((prev) => prev.map((e) => (e.ticker === ticker ? { ...e, note } : e)))
  }

  const activeFilters = [sector !== 'ALL', country !== 'ALL', !!minPerf, !!maxPE, !!minDiv, above200, minCapBn !== 2, showWorldIndices].filter(Boolean).length

  const effectiveSortKey: SortKey = sortKey ?? (rankMode === 'combined' ? 'combined' : period)

  // Stufe 1: nur filtern (noch nicht sortieren) – Basis für Konsistenz-Perzentile weiter unten
  const filteredStocks = useMemo(() => {
    if (!data) return []
    const minPerfNum = minPerf === '' ? null : Number(minPerf)
    const maxPENum = maxPE === '' ? null : Number(maxPE)
    const minDivNum = minDiv === '' ? null : Number(minDiv)
    const searchLower = search.trim().toLowerCase()
    return data.stocks.filter((s) => {
      if (searchLower && !s.name.toLowerCase().includes(searchLower) && !s.ticker.toLowerCase().includes(searchLower)) {
        return false
      }
      if (view === 'watch') return watchedTickers.has(s.ticker)
      if (region !== 'ALL' && s.region !== region) return false
      if (s.marketCapEUR != null && s.marketCapEUR < minCapBn * 1e9) return false
      if (sector !== 'ALL' && s.sector !== sector) return false
      if (country !== 'ALL' && countryOf(s.ticker) !== country) return false
      if (minPerfNum != null && (s[period] == null || (s[period] as number) < minPerfNum)) return false
      if (maxPENum != null && (s.peTrailing == null || s.peTrailing > maxPENum)) return false
      if (minDivNum != null && (s.divYieldPct == null || s.divYieldPct < minDivNum)) return false
      if (above200 && !(s.pctVs200d != null && s.pctVs200d > 0)) return false
      return true
    })
  }, [data, view, watchedTickers, region, search, minCapBn, sector, country, minPerf, maxPE, minDiv, above200, period])

  // Stufe 2: Konsistenz-Score (R², pos. Wochen, Max Drawdown) für alle drei Zeiträume
  // gleichzeitig (3M/6M/1J als eigene Spalten) + kombinierter "Performance × Konsistenz"-
  // Score als Perzentil-Produkt – relativ zur gefilterten Menge, nicht zum ganzen
  // Universum, damit "Top" innerhalb deiner Auswahl gilt.
  const consistencyByPeriod = useMemo(() => {
    const build = (m: number) => {
      const map = new Map<string, Consistency>()
      for (const s of filteredStocks) map.set(s.ticker, computeConsistency(s.history, m))
      return map
    }
    return { perf3m: build(3), perf6m: build(6), perf12m: build(12) } as Record<PerfKey, Map<string, Consistency>>
  }, [filteredStocks])

  const combinedByTicker = useMemo(() => {
    const consistencyByTicker = consistencyByPeriod[period]
    const perfValues = filteredStocks.map((s) => s[period])
    const scoreValues = filteredStocks.map((s) => consistencyByTicker.get(s.ticker)?.score ?? null)
    const combinedByTicker = new Map<string, number | null>()
    for (const s of filteredStocks) {
      const perfP = percentileRank(s[period], perfValues)
      const scoreP = percentileRank(consistencyByTicker.get(s.ticker)?.score ?? null, scoreValues)
      combinedByTicker.set(s.ticker, perfP * scoreP * 100)
    }
    return combinedByTicker
  }, [filteredStocks, period, consistencyByPeriod])

  function sortValue(stock: Stock, key: SortKey): string | number | null {
    if (key.startsWith('o:')) return outperf(stock, key.slice(2))
    if (key === 'diff1d') return dailyDiff(stock.history)?.pct ?? null
    if (key === 'consistency3m') return consistencyByPeriod.perf3m.get(stock.ticker)?.score ?? null
    if (key === 'consistency6m') return consistencyByPeriod.perf6m.get(stock.ticker)?.score ?? null
    if (key === 'consistency12m') return consistencyByPeriod.perf12m.get(stock.ticker)?.score ?? null
    if (key === 'combined') return combinedByTicker.get(stock.ticker) ?? null
    return stock[
      key as Exclude<SortKey, `o:${string}` | 'diff1d' | 'consistency3m' | 'consistency6m' | 'consistency12m' | 'combined'>
    ]
  }

  // Stufe 3: sortieren
  const rows = useMemo(() => {
    const dir = sortAsc ? 1 : -1
    return [...filteredStocks].sort((a, b) => {
      const va = sortValue(a, effectiveSortKey)
      const vb = sortValue(b, effectiveSortKey)
      if (typeof va === 'string' && typeof vb === 'string') return dir * va.localeCompare(vb, 'de')
      const na = (va as number | null) ?? -Infinity
      const nb = (vb as number | null) ?? -Infinity
      return dir * (na - nb)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredStocks, consistencyByPeriod, combinedByTicker, effectiveSortKey, sortAsc, benchPerf])

  // "Neu in den Top-Performern": nur in der unveränderten Standardansicht sinnvoll
  // (sonst würde ein Filterwechsel fälschlich als Marktbewegung erscheinen).
  const isDefaultFilters =
    region === 'ALL' &&
    sector === 'ALL' &&
    country === 'ALL' &&
    minCapBn === 2 &&
    !minPerf &&
    !maxPE &&
    !minDiv &&
    !above200 &&
    !search
  // data != null verhindert, dass der Effekt vor dem ersten Laden mit einer leeren
  // Top-20-Liste feuert und dadurch den echten Vergleichs-Snapshot überschreibt.
  const showNewBadge = view === 'top' && sortKey === null && isDefaultFilters && data != null
  const newBadgeKey = `${period}-${rankMode}`
  const currentTop20 = useMemo(() => rows.slice(0, 20).map((s) => s.ticker), [rows])
  const newcomers = useMemo(
    () => (showNewBadge ? getNewcomers(newBadgeKey, currentTop20) : new Set<string>()),
    [showNewBadge, newBadgeKey, currentTop20]
  )
  useEffect(() => {
    if (showNewBadge) rememberTop(newBadgeKey, currentTop20)
  }, [showNewBadge, newBadgeKey, currentTop20])

  const missingWatched = useMemo(() => {
    if (!data) return []
    const known = new Set(data.stocks.map((s) => s.ticker))
    return watchlist.filter((e) => !known.has(e.ticker))
  }, [data, watchlist])

  function toggleSort(key: SortKey) {
    if (effectiveSortKey === key) {
      setSortAsc(!sortAsc)
    } else {
      setSortKey(key)
      setSortAsc(key === 'name' || key === 'sector')
    }
  }

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-3">
          <h1 className="text-xl font-semibold">Keine Kursdaten gefunden</h1>
          <p className="text-zinc-400 text-sm">
            <code className="text-zinc-300">public/data/prices.json</code> fehlt oder ist nicht ladbar ({error}).
            Einmal <code className="text-zinc-300">npm run fetch</code> ausführen.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <header className="mb-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {view === 'top' ? 'Top-Performer' : view === 'watch' ? (depot.unlocked ? 'Meine Watchlist' : 'Watchlist') : 'Markt'}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex max-w-full flex-wrap rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800">
                <button
                  onClick={() => setView('top')}
                  className={`px-2.5 sm:px-3 py-1.5 text-sm rounded-md whitespace-nowrap transition-colors ${
                    view === 'top' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Top-Performer
                </button>
                <button
                  onClick={() => setView('watch')}
                  className={`px-2.5 sm:px-3 py-1.5 text-sm rounded-md whitespace-nowrap transition-colors ${
                    view === 'watch' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {depot.unlocked ? '★ Watchlist' : '🔒 Watchlist'}
                </button>
                <button
                  onClick={() => setView('market')}
                  className={`px-2.5 sm:px-3 py-1.5 text-sm rounded-md whitespace-nowrap transition-colors ${
                    view === 'market' ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Markt
                </button>
              </div>
              <button
                onClick={() => setShowSettings((v) => !v)}
                className={`rounded-lg p-2 ring-1 ring-zinc-800 hover:bg-zinc-800 ${showSettings ? 'bg-zinc-800 text-zinc-100' : 'bg-zinc-900 text-zinc-400'}`}
                aria-label="Weitere Optionen (Kurse aktualisieren, ISIN, Benchmarks)"
                title="Weitere Optionen"
              >
                ⋯
              </button>
            </div>
          </div>
          <p className={`text-sm text-zinc-400 mt-1 ${view === 'market' || locked ? 'hidden' : ''}`}>
            {view === 'market'
              ? ''
              : data
              ? `${view === 'watch' ? (watchTab === 'watched' ? `${rows.length} Aktien beobachtet` : `${depot.positions?.length ?? 0} Positionen im Depot`) : `${rows.length} von ${data.stockCount} Aktien`} · Stand ${new Date(data.fetchedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`
              : 'Lade Kursdaten …'}
            {view !== 'market' && data && data.failedTickers.length > 0 && (
              <span className="text-amber-400"> · {data.failedTickers.length} Ticker ohne Daten</span>
            )}
          </p>

          {showSettings && (
            <div className="mt-2 rounded-lg ring-1 ring-zinc-800 bg-zinc-900/60 p-3 space-y-2.5 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={startRefresh}
                    disabled={refreshing}
                    className="rounded-md px-2.5 py-1 ring-1 ring-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {refreshing ? '⏳ Aktualisiert …' : '🔄 Kurse aktualisieren'}
                  </button>
                  {refreshing && (
                    <span className="text-zinc-500">
                      {parseProgress(refreshLog) ? `${parseProgress(refreshLog)} …` : lastLogLine(refreshLog) || 'Startet …'}
                    </span>
                  )}
                  {!refreshing && refreshDoneAt && !refreshError && <span className="text-emerald-400">aktualisiert ✓</span>}
                </div>
                {refreshError && <pre className="text-red-400 mt-1 whitespace-pre-wrap font-sans">Fehler: {refreshError}</pre>}
              </div>

              {benchmarks.length > 0 && (
                <p className="text-zinc-500">
                  Benchmarks ({PERIOD_LABEL[period]}):{' '}
                  {benchmarks.map((b, i) => (
                    <span key={b.ticker}>
                      {i > 0 && ' · '}
                      {b.name} <span className={perfClass(benchPerf[b.ticker])}>{formatPerf(benchPerf[b.ticker])}</span>
                    </span>
                  ))}
                </p>
              )}

              <div>
                <button
                  onClick={() => {
                    setKeyDraft(fmpKey)
                    setShowKeyInput((v) => !v)
                  }}
                  className="text-zinc-500 underline hover:text-zinc-300"
                >
                  {fmpKey ? 'ISIN-Abruf aktiv · Key ändern' : 'ISIN als Kauf-Identifier aktivieren (kostenloser FMP-Key)'}
                </button>
                {showKeyInput && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      placeholder="FMP API-Key"
                      className="w-56 rounded-md bg-zinc-900 ring-1 ring-zinc-800 px-2 py-1 text-zinc-100"
                    />
                    <button onClick={saveKey} className="rounded-md bg-zinc-700 px-2.5 py-1 text-zinc-100 hover:bg-zinc-600">
                      Speichern
                    </button>
                    <a
                      href="https://site.financialmodelingprep.com/developer/docs/pricing"
                      target="_blank"
                      rel="noreferrer"
                      className="text-zinc-500 underline hover:text-zinc-300"
                    >
                      kostenlosen Key holen ↗
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </header>

        {view === 'market' ? (
          <MarketView stocks={data?.stocks ?? []} onSelect={setSelected} />
        ) : (
          <>
        {view === 'watch' && depot.unlocked && (
          <div className="mb-4 flex rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800 sm:inline-flex" role="tablist" aria-label="Bereiche der Watchlist">
            {WATCH_TABS.map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={watchTab === k}
                onClick={() => setWatchTab(k)}
                className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors sm:flex-none sm:px-4 ${watchTab === k ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
              >
                {label}
                {k === 'watched' && watchlist.length > 0 && <span className="ml-1.5 text-xs text-zinc-500">{watchlist.length}</span>}
              </button>
            ))}
          </div>
        )}
        <div className={`mb-4 rounded-2xl bg-zinc-900/60 p-3 ring-1 ring-white/5 ${locked || (view === 'watch' && watchTab !== 'watched') ? 'hidden' : ''}`}>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Suche nach Name oder Ticker …"
                className="h-9 w-full rounded-lg bg-zinc-950 pl-2.5 pr-7 text-sm text-zinc-100 ring-1 ring-zinc-800 placeholder:text-zinc-600 focus:outline-none focus:ring-zinc-600"
              />
              {search && (
                <button
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                  aria-label="Suche löschen"
                >
                  ×
                </button>
              )}
            </div>
            {view === 'top' && (
              <button
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm ring-1 transition-colors ${
                  showFilters || activeFilters > 0 ? 'bg-zinc-800 text-zinc-100 ring-zinc-600' : 'bg-zinc-950 text-zinc-400 ring-zinc-800 hover:text-zinc-200'
                }`}
              >
                Filter
                {activeFilters > 0 && (
                  <span className="rounded-full bg-emerald-500/20 px-1.5 text-[11px] font-medium leading-5 text-emerald-300">{activeFilters}</span>
                )}
                <span className="text-xs text-zinc-500" aria-hidden>
                  {showFilters ? '▴' : '▾'}
                </span>
              </button>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {view === 'top' && (
              <div className={SEG}>
                {(Object.keys(REGION_LABELS) as RegionFilter[]).map((r) => (
                  <button key={r} onClick={() => setRegion(r)} className={segBtn(region === r)}>
                    {r === 'EM' ? (
                      <>
                        <span className="sm:hidden">EM</span>
                        <span className="hidden sm:inline">{REGION_LABELS[r]}</span>
                      </>
                    ) : (
                      REGION_LABELS[r]
                    )}
                  </button>
                ))}
              </div>
            )}
            <div className={SEG}>
              {(['perf3m', 'perf6m', 'perf12m'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    setPeriod(p)
                    if (sortKey === 'perf3m' || sortKey === 'perf6m' || sortKey === 'perf12m') setSortKey(null)
                  }}
                  className={segBtn(period === p)}
                >
                  {p === 'perf3m' ? '3M' : p === 'perf6m' ? '6M' : '1J'}
                </button>
              ))}
            </div>
          </div>

          {view === 'top' && showFilters && (
            <div className="mt-3 border-t border-zinc-800/70 pt-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="col-span-2 sm:col-span-4">
                  <div className="text-[11px] text-zinc-500">Ranking</div>
                  <div className={`${SEG} mt-1 w-fit`} title="Standard-Sortierung, wenn keine Spalte manuell angeklickt ist">
                    {(['perf', 'combined'] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => {
                          setRankMode(m)
                          if (sortKey === 'perf3m' || sortKey === 'perf6m' || sortKey === 'perf12m' || sortKey === 'combined') setSortKey(null)
                        }}
                        className={segBtn(rankMode === m)}
                      >
                        {m === 'perf' ? 'Performance' : 'Perf. × Konsistenz'}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block text-[11px] text-zinc-500">
                  Sektor
                  <select value={sector} onChange={(e) => setSector(e.target.value)} className={FIELD}>
                    <option value="ALL">Alle</option>
                    {sectors.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] text-zinc-500">
                  Land
                  <select value={country} onChange={(e) => setCountry(e.target.value)} className={FIELD}>
                    <option value="ALL">Alle</option>
                    {countries.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[11px] text-zinc-500">
                  Marktkap ≥ (Mrd €)
                  <input type="number" min={0} value={minCapBn} onChange={(e) => setMinCapBn(Number(e.target.value))} className={FIELD} />
                </label>
                <label className="block text-[11px] text-zinc-500">
                  Performance {period === 'perf3m' ? '3M' : period === 'perf6m' ? '6M' : '1J'} ≥ (%)
                  <input type="number" value={minPerf} onChange={(e) => setMinPerf(e.target.value)} placeholder="–" className={FIELD} />
                </label>
                <label className="block text-[11px] text-zinc-500">
                  KGV ≤
                  <input type="number" value={maxPE} onChange={(e) => setMaxPE(e.target.value)} placeholder="–" className={FIELD} />
                </label>
                <label className="block text-[11px] text-zinc-500">
                  Dividende ≥ (%)
                  <input type="number" value={minDiv} onChange={(e) => setMinDiv(e.target.value)} placeholder="–" className={FIELD} />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(
                  [
                    ['über 200-Tage-Linie', above200, setAbove200, 'Nur Aktien, deren Kurs über dem 200-Tage-Durchschnitt liegt'],
                    ['Welt-Indizes anzeigen', showWorldIndices, setShowWorldIndices, 'MSCI World, MSCI EM, S&P 500 als zusätzliche Vergleichsspalten einblenden'],
                  ] as const
                ).map(([label, on, set, hint]) => (
                  <button
                    key={label}
                    onClick={() => set(!on)}
                    aria-pressed={on}
                    title={hint}
                    className={`rounded-full px-3 py-1 text-xs ring-1 transition-colors ${
                      on ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40' : 'text-zinc-400 ring-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    {on ? '✓ ' : ''}
                    {label}
                  </button>
                ))}
                {activeFilters > 0 && (
                  <button
                    onClick={() => {
                      setSector('ALL'); setCountry('ALL'); setMinPerf(''); setMaxPE(''); setMinDiv(''); setAbove200(false); setMinCapBn(2); setShowWorldIndices(false)
                    }}
                    className="ml-auto text-xs text-zinc-500 underline hover:text-zinc-300"
                  >
                    Filter zurücksetzen
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {view === 'watch' && depot.positions && data && watchTab === 'depot' && (
          <div className="grid items-start gap-4 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <DepotCard positions={depot.positions} stocks={depotStocks} onSelect={setSelected} onLock={depot.lock} />
            </div>
            <div className="lg:col-span-2">
              <DepotChart positions={depot.positions} stocks={depotStocks} benchmarks={data.benchmarks} />
            </div>
          </div>
        )}
        {view === 'watch' && depot.positions && data && watchTab === 'signals' && (
          <div className="max-w-3xl">
            <DepotRadar positions={depot.positions} stocks={depotStocks} universe={data.stocks} benchmarks={data.benchmarks} onSelect={setSelected} />
          </div>
        )}
        {view === 'watch' && depot.positions && data && watchTab === 'analysis' && (
          <div className="max-w-3xl">
            <DepotAnalysisCard analysis={depot.analysis} positions={depot.positions} stocks={depotStocks} onSelect={setSelected} />
          </div>
        )}
        {locked ? (
          <LockScreen onUnlock={depot.unlock} error={depot.error} busy={depot.busy} />
        ) : view === 'watch' && watchTab !== 'watched' ? null : view === 'watch' && rows.length === 0 && missingWatched.length === 0 ? (
          <div className="rounded-xl ring-1 ring-zinc-800 bg-zinc-900/40 p-10 text-center text-zinc-400">
            <p className="text-lg">Noch nichts beobachtet.</p>
            <p className="text-sm mt-2">
              In der Top-Performer-Liste auf den Stern (☆) tippen, um Aktien hier zu sammeln.
            </p>
          </div>
        ) : view === 'top' && rows.length === 0 ? (
          <div className="rounded-xl ring-1 ring-zinc-800 bg-zinc-900/40 p-10 text-center text-zinc-400">
            <p className="text-lg">Keine Treffer.</p>
            <p className="text-sm mt-2">Suche oder Filter anpassen.</p>
          </div>
        ) : (
          <>
            {showConsistencyInfo && (
              <div className="mb-3 flex items-start justify-between gap-3 rounded-lg ring-1 ring-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
                <span>{consistencyTooltip()}</span>
                <button
                  onClick={() => setShowConsistencyInfo(false)}
                  className="shrink-0 text-zinc-500 hover:text-zinc-300"
                  aria-label="Hinweis schließen"
                >
                  ✕
                </button>
              </div>
            )}
            <div className="overflow-x-auto rounded-2xl ring-1 ring-white/5 [overflow-anchor:none]">
            <table className="w-full text-sm">
              <thead>
                <tr className="hidden bg-zinc-900 text-[10px] uppercase tracking-wide text-zinc-600 md:table-row">
                  <th className="sticky left-0 z-20 bg-zinc-900 w-8"></th>
                  <th className="sticky left-8 z-20 bg-zinc-900 shadow-[6px_0_6px_-6px_rgba(0,0,0,0.5)]"></th>
                  <th colSpan={3}></th>
                  <th colSpan={3} className="px-2 pt-2 pb-0.5 text-center font-medium border-b border-zinc-800/60">
                    Performance
                  </th>
                  <th colSpan={3} className="px-2 pt-2 pb-0.5 text-center font-medium border-b border-zinc-800/60" title={consistencyTooltip()}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setShowConsistencyInfo((v) => !v)
                      }}
                      className="normal-case tracking-normal underline decoration-dotted underline-offset-2 hover:text-zinc-300"
                    >
                      Konsistenz ⓘ
                    </button>
                  </th>
                  {tableBenchmarks.length > 0 && (
                    <th colSpan={tableBenchmarks.length} className="px-2 pt-2 pb-0.5 text-center font-medium border-b border-zinc-800/60">
                      Vergleich
                    </th>
                  )}
                </tr>
                <tr className="bg-zinc-900 text-zinc-400 text-left">
                  <th className="sticky left-0 z-20 bg-zinc-900 px-2 py-2.5 w-8"></th>
                  <Th label="Aktie" k="name" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} sticky />
                  <th className="whitespace-nowrap px-2 py-2.5">Verlauf<span className="hidden sm:inline"> {period === 'perf3m' ? '3M' : period === 'perf6m' ? '6M' : '1J'}</span></th>
                  <Th label="Diff. 1T" k="diff1d" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right className="hidden md:table-cell" />
                  <Th label="Kurs" k="price" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right className="hidden sm:table-cell" />
                  <Th label="3M" k="perf3m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf3m'} className={colVis(period === 'perf3m')} />
                  <Th label="6M" k="perf6m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf6m'} className={colVis(period === 'perf6m')} />
                  <Th label="1J" k="perf12m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf12m'} className={colVis(period === 'perf12m')} />
                  <Th label={<><span className="md:hidden">K </span>3M</>} k="consistency3m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf3m'} title={consistencyTooltip('3 Monate')} className={colVis(period === 'perf3m')} />
                  <Th label={<><span className="md:hidden">K </span>6M</>} k="consistency6m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf6m'} title={consistencyTooltip('6 Monate')} className={colVis(period === 'perf6m')} />
                  <Th label={<><span className="md:hidden">K </span>1J</>} k="consistency12m" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right emphasize={period === 'perf12m'} title={consistencyTooltip('1 Jahr')} className={colVis(period === 'perf12m')} />
                  {tableBenchmarks.map((b) => (
                    <Th
                      key={b.ticker}
                      label={BENCH_SHORT[b.ticker] ?? b.name}
                      k={`o:${b.ticker}`}
                      sortKey={effectiveSortKey}
                      asc={sortAsc}
                      onSort={toggleSort}
                      right
                      className="hidden md:table-cell"
                    />
                  ))}
                  <th className="hidden px-2 py-2.5 lg:table-cell">Region</th>
                  <Th label="Sektor" k="sector" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} className="hidden lg:table-cell" />
                  <Th label="Marktkap" k="marketCapEUR" sortKey={effectiveSortKey} asc={sortAsc} onSort={toggleSort} right className="hidden md:table-cell" />
                  {view === 'watch' && <th className="px-2 py-2.5">Notiz</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {rows.map((s, i) => (
                  <Row
                    key={s.ticker}
                    stock={s}
                    rank={i + 1}
                    months={months}
                    onSelect={setSelected}
                    watched={watchedTickers.has(s.ticker)}
                    onToggleWatch={depot.unlocked ? toggleWatch : undefined}
                    entry={view === 'watch' ? watchlist.find((e) => e.ticker === s.ticker) : undefined}
                    onNote={setNote}
                    benchmarks={tableBenchmarks}
                    outperf={outperf}
                    consistency3m={consistencyByPeriod.perf3m.get(s.ticker) ?? null}
                    consistency6m={consistencyByPeriod.perf6m.get(s.ticker) ?? null}
                    consistency12m={consistencyByPeriod.perf12m.get(s.ticker) ?? null}
                    isNew={newcomers.has(s.ticker)}
                  />
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}

        {view === 'watch' && watchTab === 'watched' && missingWatched.length > 0 && (
          <p className="text-sm text-amber-400 mt-3">
            Ohne aktuelle Kursdaten (nicht mehr im Universum): {missingWatched.map((e) => e.ticker).join(', ')}
          </p>
        )}
          </>
        )}
      </div>

      {selected && (
        <StockDetail
          stock={selected}
          benchmarks={benchmarks}
          fmpKey={fmpKey}
          onClose={() => setSelected(null)}
          watched={watchedTickers.has(selected.ticker)}
          onToggleWatch={depot.unlocked ? () => toggleWatch(selected.ticker) : undefined}
          allStocks={data?.stocks ?? []}
          onSelectStock={setSelected}
        />
      )}
    </div>
  )
}

function Th({
  label,
  k,
  sortKey,
  asc,
  onSort,
  right = false,
  emphasize = false,
  sticky = false,
  title,
  className = '',
}: {
  label: ReactNode
  k: SortKey
  sortKey: SortKey
  asc: boolean
  onSort: (k: SortKey) => void
  right?: boolean
  emphasize?: boolean
  sticky?: boolean
  title?: string
  className?: string
}) {
  const active = sortKey === k
  return (
    <th
      className={`px-2 py-2.5 cursor-pointer select-none hover:text-zinc-200 whitespace-nowrap ${right ? 'text-right' : ''} ${
        emphasize ? 'text-zinc-100' : ''
      } ${sticky ? 'sticky left-8 z-20 bg-zinc-900 shadow-[6px_0_6px_-6px_rgba(0,0,0,0.5)]' : ''} ${className}`}
      onClick={() => onSort(k)}
      title={title}
    >
      {label}
      {active && <span className="ml-1 text-zinc-500">{asc ? '↑' : '↓'}</span>}
    </th>
  )
}

// Ausführliche Erklärung + Formel für den Tooltip der Konsistenz-Spalten
function consistencyTooltip(periodLabel?: string): string {
  return (
    `Konsistenz${periodLabel ? ` (${periodLabel})` : ''}: Durchschnitt aus bis zu drei Komponenten (je 0–100 Punkte): ` +
    `Trendgüte R² der linearen Regression über den Kursverlauf · Anteil positiver 5-Handelstage-Fenster · ` +
    `Drawdown-Bonus (0 % Max-Drawdown = 100 Punkte, −30 % oder schlechter = 0 Punkte). ` +
    `Bevorzugt stetige Trends gegenüber Aktien mit nur einem einzelnen Kurssprung.`
  )
}

function consistencyClass(score: number | null): string {
  if (score == null) return 'text-zinc-500'
  if (score >= 66) return 'text-emerald-400'
  if (score >= 33) return 'text-amber-400'
  return 'text-red-400'
}

function Row({
  stock,
  rank,
  months,
  onSelect,
  watched,
  onToggleWatch,
  entry,
  onNote,
  benchmarks,
  outperf,
  consistency3m,
  consistency6m,
  consistency12m,
  isNew,
}: {
  stock: Stock
  rank: number
  months: number
  onSelect: (s: Stock) => void
  watched: boolean
  onToggleWatch?: (ticker: string) => void
  entry?: WatchlistEntry
  onNote: (ticker: string, note: string) => void
  benchmarks: Benchmark[]
  outperf: (stock: Stock, benchTicker: string) => number | null
  consistency3m: Consistency | null
  consistency6m: Consistency | null
  consistency12m: Consistency | null
  isNew: boolean
}) {
  const diff = dailyDiff(stock.history)
  return (
    <tr className="group hover:bg-zinc-900/60 cursor-pointer" onClick={() => onSelect(stock)}>
      <td className="sticky left-0 z-10 w-8 bg-zinc-950 px-2 py-2 group-hover:bg-zinc-900">
        {onToggleWatch && <button
          onClick={(e) => {
            e.stopPropagation()
            onToggleWatch(stock.ticker)
          }}
          className={`text-lg leading-none ${watched ? 'text-amber-400' : 'text-zinc-600 hover:text-zinc-300'}`}
          aria-label={watched ? 'Von Watchlist entfernen' : 'Zur Watchlist hinzufügen'}
          title={watched ? 'Von Watchlist entfernen' : 'Zur Watchlist hinzufügen'}
        >
          {watched ? '★' : '☆'}
        </button>}
      </td>
      <td className="sticky left-8 z-10 max-w-[104px] border-r sm:max-w-[150px] border-zinc-800/70 bg-zinc-950 px-2 py-2 shadow-[6px_0_6px_-6px_rgba(0,0,0,0.5)] group-hover:bg-zinc-900">
        <div className="truncate font-medium text-zinc-100" title={stock.name}>
          <span className="mr-1 font-normal text-zinc-600">{rank}.</span>
          {shortName(stock.name)}
          {isNew && (
            <span className="ml-1.5 rounded bg-emerald-500/15 px-1 py-0.5 text-[10px] font-semibold text-emerald-300 align-middle" title="Neu in den Top 20 seit deinem letzten Besuch">
              NEU
            </span>
          )}
        </div>
        <div className="truncate text-xs text-zinc-500">
          {stock.ticker}
          <span className="ml-1 text-zinc-600" title={`Heimatbörse: ${countryOf(stock.ticker)}`}>
            · {countryCodeOf(stock.ticker)}
          </span>
          {HIGH_INFLATION_COUNTRY_CODES.has(countryCodeOf(stock.ticker)) && (
            <span
              className="ml-1 text-amber-500"
              title={`Hohe Inlandsinflation in ${countryOf(stock.ticker)}: Ein Teil der Kursgewinne in Landeswährung gleicht nur Kaufkraftverlust aus, statt echte fundamentale Wertsteigerung zu sein. In EUR (wie hier überall) bleibt die Rendite für dich als Investor aber real.`}
            >
              ⚠
            </span>
          )}
          {entry && (
            <span className="ml-2 text-zinc-600">
              seit {new Date(entry.addedAt).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })}
            </span>
          )}
        </div>
      </td>
      <td className="px-2 py-2">
        <Sparkline history={stock.history} months={months} />
      </td>
      <td className="hidden px-2 py-2 text-right tabular-nums md:table-cell">
        {diff ? (
          <>
            <div className={`font-medium ${perfClass(diff.pct)}`}>
              {diff.abs >= 0 ? '↑' : '↓'} {Math.abs(diff.abs).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className={`text-xs ${perfClass(diff.pct)}`}>{formatPerf(diff.pct)}</div>
          </>
        ) : (
          <span className="text-zinc-600">–</span>
        )}
      </td>
      <td className="hidden px-2 py-2 text-right tabular-nums text-zinc-300 sm:table-cell">
        {stock.price.toLocaleString('de-DE', { maximumFractionDigits: 2 })}
        <span className="text-zinc-500 text-xs ml-1">€</span>
      </td>
      <td className={`whitespace-nowrap px-2 py-2 text-right tabular-nums font-medium ${perfClass(stock.perf3m)} ${colVis(months === 3)}`}>
        {formatPerf(stock.perf3m)}
      </td>
      <td className={`whitespace-nowrap px-2 py-2 text-right tabular-nums font-medium ${perfClass(stock.perf6m)} ${colVis(months === 6)}`}>
        {formatPerf(stock.perf6m)}
      </td>
      <td className={`whitespace-nowrap px-2 py-2 text-right tabular-nums font-medium ${perfClass(stock.perf12m)} ${colVis(months === 12)}`}>
        {formatPerf(stock.perf12m)}
      </td>
      {[consistency3m, consistency6m, consistency12m].map((c, i) => (
        <td
          key={i}
          className={`px-2 py-2 text-right tabular-nums ${colVis(months === [3, 6, 12][i])}`}
          title={
            c
              ? `R² ${c.r2?.toFixed(2) ?? '–'} · Positive Wochen ${c.positiveWeeksPct?.toFixed(0) ?? '–'}% · Max Drawdown ${c.maxDrawdownPct?.toFixed(1) ?? '–'}%`
              : undefined
          }
        >
          {c?.score != null ? (
            <span className={`font-medium ${consistencyClass(c.score)}`}>{Math.round(c.score)}</span>
          ) : (
            <span className="text-zinc-600">–</span>
          )}
        </td>
      ))}
      {benchmarks.map((b) => {
        const o = outperf(stock, b.ticker)
        return (
          <td key={b.ticker} className={`hidden px-2 py-2 text-right tabular-nums md:table-cell ${perfClass(o)}`}>
            {formatPerf(o)}
          </td>
        )
      })}
      <td className="hidden px-2 py-2 lg:table-cell">
        <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${REGION_BADGE[stock.region]}`}>
          {stock.region}
        </span>
      </td>
      <td className="hidden max-w-[70px] truncate px-2 py-2 text-xs text-zinc-400 lg:table-cell" title={stock.sector}>
        {stock.sector}
      </td>
      <td className="hidden px-2 py-2 text-right tabular-nums text-zinc-300 md:table-cell">{formatMarketCap(stock.marketCapEUR)}</td>
      {entry && (
        <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            value={entry.note}
            placeholder="Notiz …"
            onChange={(e) => onNote(stock.ticker, e.target.value)}
            className="w-36 rounded-md bg-zinc-950/60 ring-1 ring-zinc-800 px-2 py-1 text-xs text-zinc-200 placeholder:text-zinc-600 focus:ring-zinc-600 focus:outline-none"
          />
        </td>
      )}
    </tr>
  )
}
