import { useEffect, useMemo, useState } from 'react'
import { countryCodeOf } from './country'
import { shortName } from './names'
import { loadFundamentals, type Fundamentals } from './fundamentals'
import {
  bySector,
  byCountry,
  byIndustry,
  groupBy,
  loadBrief,
  loadMarket,
  notableDays,
  computeSignals,
  correlations,
  periodChange,
  PERIOD_BRIEF_TITLE,
  PERIOD_NAME,
  periodWindow,
  stockMoves,
  type GroupStat,
  type BriefContent,
  type CorrPair,
  type MarketBrief,
  type Signal,
  type MarketFile,
  type MarketPeriod,
  type MarketSeries,
} from './market'
import type { Stock } from './types'

const PERIODS: MarketPeriod[] = ['1T', '1W', '1M', '3M']
type Section = 'overview' | 'markets' | 'stocks' | 'news'
const SECTIONS: [Section, string][] = [
  ['overview', 'Überblick'],
  ['markets', 'Märkte'],
  ['stocks', 'Aktien'],
  ['news', 'News'],
]
/** Die sechs Kennzahlen der Übersicht: deutsche und US-Aktien, Euro- und US-Zins, Gold in Euro, Bitcoin. */
const OVERVIEW = ['^GDAXI', '^GSPC', 'ECB:YC10', '^TNX', 'GC-EUR', 'BTC-USD']
/** Alle Reihen der Seite "Märkte", nach Themen gruppiert. */
const LIST_GROUPS: { title: string; symbols: string[] }[] = [
  { title: 'Aktienindizes', symbols: ['^GDAXI', '^STOXX50E', '^GSPC', '^IXIC', '^SOX', '^N225'] },
  { title: 'Zinsen & Schwankungsangst', symbols: ['ECB:YC10', '^TNX', '^FVX', '^IRX', 'ECB:MRR', '^VIX'] },
  { title: 'Währungen', symbols: ['EURUSD=X', 'DX-Y.NYB'] },
  { title: 'Edelmetalle & Rohstoffe', symbols: ['GC=F', 'GC-EUR', 'SI=F', 'PL=F', 'PA=F', 'HG=F', 'CL=F'] },
  { title: 'Krypto', symbols: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD'] },
]
const SHORT_NAME: Record<string, string> = {
  '^GSPC': 'S&P 500',
  '^IXIC': 'Nasdaq',
  '^GDAXI': 'DAX',
  '^SOX': 'Halbleiter',
  '^VIX': 'VIX',
  '^TNX': 'US-Zins 10 J.',
  '^FVX': 'US-Zins 5 J.',
  '^IRX': 'US-Zins 3 Mo.',
  'ECB:YC10': 'Euro-Zins 10 J.',
  'ECB:MRR': 'EZB-Leitzins',
  'EURUSD=X': 'Euro / Dollar',
  'DX-Y.NYB': 'Dollar-Index',
  'GC=F': 'Gold (USD)',
  'GC-EUR': 'Gold in €',
  'SI=F': 'Silber',
  'PL=F': 'Platin',
  'PA=F': 'Palladium',
  'HG=F': 'Kupfer',
  'CL=F': 'Öl (WTI)',
  'BTC-USD': 'Bitcoin',
  'ETH-USD': 'Ethereum',
  'SOL-USD': 'Solana',
  'XRP-USD': 'XRP',
  '^STOXX50E': 'Euro Stoxx 50',
  '^N225': 'Nikkei 225',
}
const NEWS_VISIBLE = 8
const SIDE_ROWS = 5
const CARD = 'rounded-2xl bg-zinc-900/60 ring-1 ring-white/5'
const LABEL = 'text-[11px] font-semibold uppercase tracking-wider text-zinc-500'

const nf = (v: number, d: number) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${nf(v, d)}`
const pctClass = (v: number) => (v >= 0 ? 'text-emerald-400' : 'text-red-400')
const nameOf = (s: MarketSeries) => SHORT_NAME[s.symbol] ?? s.name

function formatLevel(s: MarketSeries, v: number): string {
  if (s.kind === 'pts') return s.unit === '%' ? `${nf(v, 2)} %` : nf(v, 1)
  if (s.symbol === 'EURUSD=X') return nf(v, 4)
  return nf(v, Math.abs(v) >= 1000 ? 0 : 2)
}

/**
 * Werte für den Mini-Chart passend zum gewählten Zeitraum. Beim Tag wären das nur zwei Punkte,
 * deshalb dort die letzten 5 Handelstage, wobei nur der letzte Tag farbig hervorgehoben wird.
 */
function sparkValues(s: MarketSeries, period: MarketPeriod): { values: number[]; tail: boolean } {
  const h = s.history
  if (period === '1T') return { values: h.slice(-6).map(([, c]) => c), tail: true }
  const w = periodWindow(h, period)
  return { values: (w ? h.filter(([d]) => d >= w.from) : h.slice(-65)).map(([, c]) => c), tail: false }
}

function MiniLine({ values, tone, tail = false, w = 64, h = 24 }: { values: number[]; tone: string; tail?: boolean; w?: number; h?: number }) {
  if (values.length < 2) return null
  const pad = 2.5
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const xy = (v: number, i: number): [number, number] => [pad + (i / (values.length - 1)) * (w - 2 * pad), h - pad - ((v - min) / span) * (h - 2 * pad)]
  const pts = values.map(xy)
  const path = (p: [number, number][]) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
  const last = pts[pts.length - 1]
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block shrink-0" aria-hidden>
      {tail ? (
        <>
          <path d={path(pts)} {...line} className="text-zinc-600" />
          <path d={path(pts.slice(-2))} {...line} className={tone} />
        </>
      ) : (
        <path d={path(pts)} {...line} className={tone} />
      )}
      <circle cx={last[0]} cy={last[1]} r={2} fill="currentColor" className={tone} />
    </svg>
  )
}

function Delta({ s, period }: { s: MarketSeries; period: MarketPeriod }) {
  const ch = periodChange(s.history, period)
  if (!ch) return <span className="text-xs text-zinc-600">–</span>
  const base = 'inline-block rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums'
  if (s.kind === 'pts') {
    return <span className={`${base} bg-zinc-800 text-zinc-300`}>{signed(ch.abs, s.unit === '%' ? 2 : 1)} Pkt.</span>
  }
  return (
    <span className={`${base} ${ch.pct >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
      {signed(ch.pct)} %
    </span>
  )
}

function tone(s: MarketSeries, period: MarketPeriod): string {
  const ch = periodChange(s.history, period)
  if (!ch || s.kind === 'pts') return 'text-zinc-400'
  return ch.pct >= 0 ? 'text-emerald-500' : 'text-red-400'
}

function KpiTile({ s, period }: { s: MarketSeries; period: MarketPeriod }) {
  const sp = sparkValues(s, period)
  return (
    <div className={`${CARD} p-3`}>
      <div className="truncate text-[11px] text-zinc-500" title={s.name}>
        {nameOf(s)}
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="text-lg font-semibold leading-none tabular-nums text-zinc-50">{formatLevel(s, s.history[s.history.length - 1][1])}</div>
        <MiniLine values={sp.values} tail={sp.tail} tone={tone(s, period)} />
      </div>
      <div className="mt-2">
        <Delta s={s} period={period} />
      </div>
    </div>
  )
}

function SeriesRow({ s, period }: { s: MarketSeries; period: MarketPeriod }) {
  const sp = sparkValues(s, period)
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_3.25rem_4.25rem_4.75rem] items-center gap-2 py-1.5 text-[13px]" title={s.name}>
      <span className="truncate text-zinc-300">{nameOf(s)}</span>
      <MiniLine values={sp.values} tail={sp.tail} tone={tone(s, period)} w={52} h={20} />
      <span className="text-right tabular-nums text-zinc-400">{formatLevel(s, s.history[s.history.length - 1][1])}</span>
      <span className="text-right">
        <Delta s={s} period={period} />
      </span>
    </li>
  )
}

type Row = GroupStat | null // null = "…"-Trenner

/** Alle Zeilen, wenn wenige; sonst die schwächsten und stärksten k mit Trenner (Liste ist schwächste zuerst). */
function condense(rows: GroupStat[], k: number): Row[] {
  return rows.length <= 2 * k + 1 ? rows : [...rows.slice(0, k), null, ...rows.slice(-k)]
}

function DivergingList({ rows }: { rows: Row[] }) {
  const max = Math.max(...rows.map((r) => (r ? Math.abs(r.median) : 0)), 0.1)
  return (
    <ul className="space-y-1.5">
      {rows.map((r, i) =>
        r === null ? (
          <li key={`gap${i}`} className="text-center text-xs leading-none text-zinc-700" aria-hidden>
            ···
          </li>
        ) : (
          <li
            key={r.key}
            className="grid grid-cols-[minmax(0,8.5rem)_1fr_3.75rem] items-center gap-2 text-xs"
            title={`${r.n} Aktien, ${Math.round(r.fallingPct)} % davon im Minus`}
          >
            <span className="truncate text-zinc-300">{r.key}</span>
            <span className="relative h-1.5 rounded-full bg-zinc-800/80">
              <span className="absolute inset-y-0 left-1/2 w-px bg-zinc-600" />
              <span
                className={`absolute inset-y-0 rounded-full ${r.median >= 0 ? 'left-1/2 bg-emerald-500/80' : 'right-1/2 bg-red-400/80'}`}
                style={{ width: `${Math.max(1, (Math.abs(r.median) / max) * 50)}%` }}
              />
            </span>
            <span className={`text-right tabular-nums ${pctClass(r.median)}`}>{signed(r.median)} %</span>
          </li>
        )
      )}
    </ul>
  )
}

/** Schutz für bereits erzeugte Überblicke: interne Schlagzeilen-Nummern ("Schlagzeile 13") ausblenden */
const tidy = (t: string) => t.replace(/Schlagzeilen?\s+(?:Nr\.\s*)?\d+(?:\s*(?:,|und|\/)\s*\d+)*/g, 'Schlagzeile')

const SUPPORT: Record<BriefContent['highlights'][number]['stuetzung'], { label: string; cls: string; hint: string }> = {
  direkt: { label: 'laut News', cls: 'bg-emerald-500/15 text-emerald-300', hint: 'Eine Schlagzeile nennt die Bewegung oder ihren Auslöser ausdrücklich' },
  indirekt: { label: 'thematisch', cls: 'bg-amber-400/15 text-amber-300', hint: 'Eine Schlagzeile passt zum Thema, nennt aber keinen Zusammenhang' },
  keine: { label: 'unklar', cls: 'bg-zinc-800 text-zinc-400', hint: 'Keine passende Schlagzeile, Ursache aus den Daten nicht erkennbar' },
}

const LERN = -1

function BriefCard({ title, content, dataDate }: { title: string; content: BriefContent; dataDate: string }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <section className={`${CARD} bg-gradient-to-b from-zinc-900 to-zinc-900/40 p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={LABEL}>{title}</h2>
        <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-300" title="Von Claude aus den Zahlen und Schlagzeilen erzeugt, kann Fehler enthalten">
          KI
        </span>
      </div>
      <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-zinc-100">{tidy(content.summary)}</p>
      {(content.highlights.length > 0 || content.lerntipp) && (
        <ul className="mt-3 divide-y divide-zinc-800/80 border-t border-zinc-800/80">
          {content.highlights.map((h, i) => {
            const sup = SUPPORT[h.stuetzung]
            const isOpen = open === i
            return (
              <li key={h.title}>
                <button
                  onClick={() => setOpen(isOpen ? null : i)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left"
                >
                  <span className="text-sm text-zinc-200">{h.title}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${sup.cls}`} title={sup.hint}>
                      {sup.label}
                    </span>
                    <span className={`text-zinc-500 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden>
                      ›
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <div className="space-y-1.5 pb-3 text-sm">
                    <p className="text-zinc-300">{tidy(h.beobachtung)}</p>
                    <p className="text-zinc-400">{tidy(h.begruendung)}</p>
                    {h.hintergrund && (
                      <p className="text-xs leading-relaxed text-zinc-500">
                        <span className="mr-1 font-medium text-zinc-400">Einfach erklärt:</span>
                        {h.hintergrund}
                      </p>
                    )}
                    {h.news.length > 0 && (
                      <p className="text-xs text-zinc-500">
                        {h.news.map((n, j) => (
                          <span key={n.u}>
                            {j > 0 && ' · '}
                            <a href={n.u} target="_blank" rel="noreferrer noopener" className="underline hover:text-zinc-300" title={n.t}>
                              {n.s}: {n.t.length > 60 ? n.t.slice(0, 60) + ' …' : n.t}
                            </a>
                          </span>
                        ))}
                      </p>
                    )}
                  </div>
                )}
              </li>
            )
          })}
          {content.lerntipp && (
            <li>
              <button
                onClick={() => setOpen(open === LERN ? null : LERN)}
                aria-expanded={open === LERN}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left"
              >
                <span className="text-sm text-zinc-200">Zusammenhang der Woche: {content.lerntipp.thema}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded bg-sky-400/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300" title="Ein Konzept, das Profis beobachten, an den Zahlen der Woche erklärt">
                    erklärt
                  </span>
                  <span className={`text-zinc-500 transition-transform ${open === LERN ? 'rotate-90' : ''}`} aria-hidden>
                    ›
                  </span>
                </span>
              </button>
              {open === LERN && <p className="pb-3 text-sm leading-relaxed text-zinc-300">{tidy(content.lerntipp.erklaerung)}</p>}
            </li>
          )}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-zinc-600">
        Von Claude formuliert (Stand {new Date(dataDate + 'T00:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}), Ursachen sind Vermutungen. Keine Anlageberatung.
      </p>
    </section>
  )
}

function SpotlightCard({ sp, onOpen }: { sp: NonNullable<BriefContent['spotlight']>; onOpen: (() => void) | null }) {
  const sup = SUPPORT[sp.stuetzung]
  return (
    <section className={`${CARD} p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={LABEL}>Aktie im Spotlight</h2>
        <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-300" title="Text von Claude aus den Daten formuliert, kann Fehler enthalten">
          KI
        </span>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <div className="min-w-0 truncate">
          <span className="text-base font-semibold text-zinc-100">{sp.name}</span>
          <span className="ml-2 text-xs text-zinc-500">{sp.ticker}</span>
        </div>
        <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums ${sp.pct >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
          {signed(sp.pct)} %
        </span>
      </div>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-zinc-300">{tidy(sp.text)}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${sup.cls}`} title={sup.hint}>
          {sup.label}
        </span>
        {sp.news.map((n) => (
          <a key={n.u} href={n.u} target="_blank" rel="noreferrer noopener" className="text-zinc-500 underline hover:text-zinc-300" title={n.t}>
            {n.s}
          </a>
        ))}
        {onOpen && (
          <button onClick={onOpen} className="ml-auto text-zinc-300 hover:text-white">
            Zur Aktie ›
          </button>
        )}
      </div>
      <p className="mt-2 text-[11px] text-zinc-600">Auswahl nach fester Regel (größte Bewegung unter bekannten Großwerten, bevorzugt wenn in den News genannt), keine Empfehlung.</p>
    </section>
  )
}

function SignalsCard({ signals }: { signals: Signal[] }) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section className={`${CARD} p-4`}>
      <h2 className={LABEL} title="Selbst berechnete Kennzahlen, die Profis beobachten">
        Frühindikatoren
      </h2>
      <ul className="mt-2 divide-y divide-zinc-800/70">
        {signals.map((s) => (
          <li key={s.label}>
            <button
              onClick={() => setOpen(open === s.label ? null : s.label)}
              aria-expanded={open === s.label}
              className="flex w-full items-baseline justify-between gap-3 py-2 text-left"
            >
              <span className="text-sm text-zinc-200">{s.label}</span>
              <span className="flex shrink-0 items-baseline gap-2 text-xs tabular-nums">
                <span className="text-sm text-zinc-100">{s.valueText}</span>
                {s.changeText && <span className="text-zinc-500">{s.changeText}</span>}
                <span className={`text-zinc-500 transition-transform ${open === s.label ? 'rotate-90' : ''}`} aria-hidden>
                  ›
                </span>
              </span>
            </button>
            {open === s.label && <p className="pb-3 text-xs leading-relaxed text-zinc-500">{s.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const strengthWord = (r: number) => (Math.abs(r) >= 0.6 ? 'stark' : Math.abs(r) >= 0.3 ? 'mittel' : 'schwach')

function CorrelationCard({ pairs }: { pairs: CorrPair[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? pairs : pairs.slice(0, 6)
  return (
    <section className={`${CARD} p-4`}>
      <h2 className={LABEL}>Wie hängt das zusammen?</h2>
      <p className="mt-1 text-xs text-zinc-500">
        Wochenänderungen der letzten 12 Monate: +1 = bewegen sich gleich, 0 = kein Zusammenhang, −1 = gegenläufig. Zusammenhang ist keine Ursache.
      </p>
      <ul className="mt-3 space-y-3">
        {shown.map((p) => (
          <li key={p.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-zinc-200">{p.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                {signed(p.r, 2)} · {strengthWord(p.r)}
                {Math.abs(p.r) >= 0.3 && (p.r > 0 ? ', gleichläufig' : ', gegenläufig')}
              </span>
            </div>
            <div className="relative mt-1 h-1.5 rounded-full bg-zinc-800/80">
              <span className="absolute inset-y-0 left-1/2 w-px bg-zinc-600" />
              <span
                className={`absolute inset-y-0 rounded-full ${p.r >= 0 ? 'left-1/2 bg-sky-400/80' : 'right-1/2 bg-amber-400/80'}`}
                style={{ width: `${Math.max(1, Math.abs(p.r) * 50)}%` }}
              />
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-600">{p.note}</p>
          </li>
        ))}
      </ul>
      {pairs.length > 6 && (
        <button onClick={() => setAll((v) => !v)} className="mt-3 text-xs text-zinc-500 hover:text-zinc-300">
          {all ? 'Weniger ▴' : `Mehr Paare (${pairs.length - 6}) ▾`}
        </button>
      )}
    </section>
  )
}

const GLOSSARY: [string, string][] = [
  ['S&P 500', 'Index der 500 größten US-Unternehmen, gilt als Maßstab für die Weltbörse.'],
  ['Nasdaq', 'US-Technologiebörse mit vielen Tech- und Wachstumsfirmen.'],
  ['DAX', 'Index der 40 größten deutschen börsennotierten Unternehmen.'],
  ['Halbleiter (SOX)', 'Index der Chipbranche, oft ein Gradmesser für den KI-Boom.'],
  ['VIX', 'Angstbarometer der US-Börse: Je höher, desto nervöser die Anleger. Faustregel: unter 20 ruhig, über 30 sehr nervös.'],
  ['Zins 10 Jahre (Euro / US)', 'Rendite, die Staaten für zehnjährige Anleihen zahlen. Steigt sie, werden Kredite teurer und Anleihen für Anleger gegenüber Aktien attraktiver.'],
  ['EZB-Leitzins', 'Zins, zu dem sich Banken Geld bei der EZB leihen. Steuert die Zinsen für Sparer und Kredite im Euroraum.'],
  ['Zinskurve', 'Vergleich von langen und kurzen Zinsen. Normal: lange Zinsen höher als kurze. Wenn kurze höher sind (invers), galt das historisch oft als Warnsignal für eine schwächere Wirtschaft.'],
  ['Zyklisch / defensiv', 'Zyklische Branchen (z. B. Technik, Industrie) hängen stark an der Konjunktur, defensive (z. B. Versorger, Gesundheit) bleiben auch in schlechten Zeiten gefragt.'],
  ['Gold, Silber, Platin', 'Edelmetalle. Gold gilt als Wertspeicher in unsicheren Zeiten, wird aber in Dollar gehandelt. "Gold in €" zeigt den Preis für Anleger im Euroraum.'],
  ['Kupfer, Öl', 'Rohstoffe mit engem Bezug zur Konjunktur: Brauchen Firmen mehr davon, steigen die Preise meist.'],
  ['Bitcoin, Ethereum', 'Kryptowährungen: sehr stark schwankend, rund um die Uhr handelbar, ohne Zinsen oder Dividenden. Kurse in US-Dollar.'],
  ['Euro / Dollar', 'Wie viele US-Dollar ein Euro kostet. Steigt er, sind US-Anlagen in Euro gerechnet weniger wert (alle Aktienkurse hier sind in Euro).'],
  ['Breite, Median', 'Breite: Anteil der Aktien im Minus. Median: die mittlere Veränderung, einzelne Ausreißer verzerren sie nicht.'],
]

function Glossary() {
  const [open, setOpen] = useState(false)
  return (
    <section className={`${CARD} p-4`}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between text-left">
        <h2 className={LABEL}>Was bedeuten die Kennzahlen?</h2>
        <span className={`text-zinc-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden>
          ›
        </span>
      </button>
      {open && (
        <dl className="mt-3 space-y-2.5">
          {GLOSSARY.map(([term, text]) => (
            <div key={term}>
              <dt className="text-sm font-medium text-zinc-200">{term}</dt>
              <dd className="text-sm text-zinc-400">{text}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

const NO_MARKET = (
  <p className={`${CARD} p-4 text-sm text-zinc-400`}>
    Marktdaten nicht verfügbar. Lokal mit <code className="text-zinc-300">npm run fetch:market</code> erzeugen.
  </p>
)

export default function MarketView({ stocks, onSelect }: { stocks: Stock[]; onSelect: (s: Stock) => void }) {
  const [market, setMarket] = useState<MarketFile | null | undefined>(undefined)
  const [funds, setFunds] = useState<Record<string, Fundamentals> | null>(null)
  const [brief, setBrief] = useState<MarketBrief | null>(null)
  const [section, setSection] = useState<Section>('overview')
  const [period, setPeriod] = useState<MarketPeriod>('1W')
  const [groupView, setGroupView] = useState<'sector' | 'country' | 'industry'>('sector')
  const [feed, setFeed] = useState('all')
  const [newsAll, setNewsAll] = useState(false)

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
  const corr = useMemo(() => (market ? correlations(market.series) : []), [market])
  const ranked = useMemo(() => [...moves].sort((a, b) => a.pct - b.pct), [moves])
  const losers = ranked.slice(0, SIDE_ROWS)
  const winners = ranked.slice(-SIDE_ROWS).reverse()
  // Konkreter Zeitraum (von -> bis), orientiert am S&P 500 als Referenz für Handelstage
  const win = useMemo(() => {
    const ref = market?.series.find((s) => s.symbol === '^GSPC')
    return ref ? periodWindow(ref.history, period) : null
  }, [market, period])
  const rangeText = useMemo(() => {
    if (!win) return ''
    const f = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })
    return period === '1T' ? `${f(win.to)} gegenüber ${f(win.from)}` : `${f(win.from)} → ${f(win.to)}`
  }, [win, period])
  const signals = useMemo(() => (market ? computeSignals(market.series, moves, win?.from ?? null) : []), [market, moves, win])
  const days = useMemo(() => (market && win ? notableDays(market.series, win.from, 1.5, 4) : []), [market, win])
  // Veralteten Text nicht neben neuen Zahlen zeigen
  const briefFresh = useMemo(() => !!brief && Date.now() - new Date(brief.generatedAt).getTime() < 5 * 864e5, [brief])

  // Schlagzeilen des gewählten Zeitraums; gibt es dort keine (RSS reicht nur wenige Tage zurück), die neuesten
  const periodNews = useMemo(() => {
    const all = market?.news ?? []
    const inWindow = win ? all.filter((n) => n.d.slice(0, 10) >= win.from) : all
    return { items: inWindow.length > 0 ? inWindow : all, fallback: inWindow.length === 0 && all.length > 0 }
  }, [market, win])
  const news = useMemo(() => periodNews.items.filter((n) => feed === 'all' || n.s === feed), [periodNews, feed])
  const feedName = (id: string) => market?.feeds.find((f) => f.id === id)?.name ?? id

  const bySymbol = useMemo(() => new Map((market?.series ?? []).map((s) => [s.symbol, s])), [market])
  const overview = OVERVIEW.map((sym) => bySymbol.get(sym)).filter((s): s is MarketSeries => !!s)
  const spotlight = briefFresh && brief && period !== '3M' ? brief.briefs[period]?.spotlight : undefined
  const spotlightStock = spotlight ? stocks.find((s) => s.ticker === spotlight.ticker) : undefined
  const groupRows = condense(groupView === 'sector' ? sectors : groupView === 'country' ? countries : industries, 6)

  const stockRow = (m: { stock: Stock; pct: number }) => (
    <li key={m.stock.ticker}>
      <button onClick={() => onSelect(m.stock)} className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-zinc-800/60">
        <span className="min-w-0 truncate text-zinc-200">
          {shortName(m.stock.name)}
          <span className="ml-1.5 text-zinc-600">{countryCodeOf(m.stock.ticker)}</span>
        </span>
        <span className={`shrink-0 tabular-nums ${pctClass(m.pct)}`}>{signed(m.pct)} %</span>
      </button>
    </li>
  )

  if (market === undefined) return <p className="text-sm text-zinc-500">Lade Marktdaten …</p>

  return (
    <div className="space-y-4">
      <div role="tablist" className="-mx-4 flex gap-1 overflow-x-auto border-b border-zinc-800 px-4">
        {SECTIONS.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={section === k}
            onClick={() => setSection(k)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${
              section === k ? 'border-zinc-100 text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 bg-zinc-950/85 px-4 py-2 backdrop-blur">
        <div className="flex rounded-lg bg-zinc-900 p-1 ring-1 ring-zinc-800">
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm transition-colors sm:px-3 ${period === p ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
            >
              {PERIOD_NAME[p]}
            </button>
          ))}
        </div>
        <span className="text-right text-xs text-zinc-500" title={market ? `Marktdaten Stand ${new Date(market.fetchedAt).toLocaleString('de-DE')}` : undefined}>
          {rangeText}
        </span>
      </div>

      {section === 'overview' && (
        <>
          {market ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {overview.map((s) => (
                <KpiTile key={s.symbol} s={s} period={period} />
              ))}
            </div>
          ) : (
            NO_MARKET
          )}

          {briefFresh && brief && period !== '3M' && brief.briefs[period] && (
            <BriefCard key={period} title={PERIOD_BRIEF_TITLE[period]} content={brief.briefs[period]!} dataDate={brief.dataDate} />
          )}

          {spotlight && (
            <SpotlightCard sp={spotlight} onOpen={spotlightStock ? () => onSelect(spotlightStock) : null} />
          )}

          {breadth && (
            <section className={`${CARD} p-4`}>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className={LABEL}>Breite</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className={`text-2xl font-semibold tabular-nums ${breadth.fallingPct >= 50 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {Math.round(breadth.fallingPct)} %
                    </span>
                    <span className="text-sm text-zinc-400">der Aktien im Minus</span>
                  </div>
                </div>
                <div className="text-right text-xs text-zinc-500" title={`${breadth.n} Aktien ab 2 Mrd € Marktkap, in Euro`}>
                  Median <span className={`tabular-nums ${pctClass(breadth.median)}`}>{signed(breadth.median)} %</span>
                </div>
              </div>
              <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-emerald-500/60">
                <div className="bg-red-400/80" style={{ width: `${breadth.fallingPct}%` }} />
              </div>
            </section>
          )}
        </>
      )}

      {section === 'markets' && (
        <>
          {market ? (
            <section className={`${CARD} p-4`}>
              <p className="text-[11px] text-zinc-600">
                Mini-Chart = gewählter Zeitraum{period === '1T' ? ' (beim Tag die letzten 5 Handelstage, der Tag ist farbig)' : ''}.
              </p>
              {LIST_GROUPS.map((g) => {
                const rows = g.symbols.map((sym) => bySymbol.get(sym)).filter((s): s is MarketSeries => !!s)
                return rows.length > 0 ? (
                  <div key={g.title} className="mt-4 first:mt-2">
                    <h2 className={LABEL}>{g.title}</h2>
                    <ul className="mt-1 divide-y divide-zinc-800/60">
                      {rows.map((s) => (
                        <SeriesRow key={s.symbol} s={s} period={period} />
                      ))}
                    </ul>
                  </div>
                ) : null
              })}
            </section>
          ) : (
            NO_MARKET
          )}

          {days.length > 0 && (
            <section className={`${CARD} p-4`}>
              <h2 className={LABEL} title="Tage im gewählten Zeitraum mit mindestens 1,5 % Bewegung bei S&P 500, Nasdaq oder Halbleiter-Index">
                Auffällige Handelstage
              </h2>
              <ul className="mt-2 divide-y divide-zinc-800/70">
                {days.map((d) => (
                  <li key={d.date} className="flex flex-wrap items-baseline justify-between gap-x-4 py-1.5 text-xs">
                    <span className="text-zinc-300">
                      {new Date(d.date + 'T00:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}
                    </span>
                    <span className="flex flex-wrap gap-x-3 tabular-nums">
                      {d.moves.map((m) => (
                        <span key={m.name} className="text-zinc-500">
                          {m.name.replace(' Composite', '').replace('Halbleiter-Index (SOX)', 'Halbleiter')}{' '}
                          <span className={pctClass(m.pct)}>{signed(m.pct)} %</span>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {signals.length > 0 && <SignalsCard signals={signals} />}
          {corr.length > 0 && <CorrelationCard pairs={corr} />}
          <Glossary />
        </>
      )}

      {section === 'stocks' && (
        <>
          <section className={`${CARD} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className={LABEL} title="Mittlere Kursveränderung je Gruppe (Median, in Euro), schwächste zuerst">
                Wer war betroffen?
              </h2>
              <div className="flex rounded-lg bg-zinc-950 p-0.5 ring-1 ring-zinc-800">
                {(
                  [
                    ['sector', 'Sektoren'],
                    ['country', 'Länder'],
                    ['industry', 'Branchen'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setGroupView(k)}
                    className={`rounded-md px-2.5 py-1 text-xs transition-colors ${groupView === k ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3">
              {groupRows.length > 0 ? <DivergingList rows={groupRows} /> : <p className="text-sm text-zinc-500">Keine Daten.</p>}
            </div>
          </section>

          <section className={`${CARD} p-4`}>
            <h2 className={LABEL}>Größte Bewegungen</h2>
            <div className="mt-2 grid gap-x-4 gap-y-3 sm:grid-cols-2">
              <div>
                <div className="px-2 text-[11px] text-zinc-600">Verlierer</div>
                <ul>{losers.map(stockRow)}</ul>
              </div>
              <div>
                <div className="px-2 text-[11px] text-zinc-600">Gewinner</div>
                <ul>{winners.map(stockRow)}</ul>
              </div>
            </div>
          </section>
        </>
      )}

      {section === 'news' &&
        (market && periodNews.items.length > 0 ? (
          <section className={`${CARD} p-4`}>
            <h2 className={LABEL} title="Nur Titel mit Link zur Quelle. Eine Schlagzeile ist keine gesicherte Erklärung für eine Kursbewegung.">
              Schlagzeilen
            </h2>
            {periodNews.fallback && <p className="mt-1 text-[11px] text-zinc-600">Keine Schlagzeilen im Zeitraum, hier die neuesten.</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[{ id: 'all', name: 'Alle' }, ...market.feeds.filter((f) => periodNews.items.some((n) => n.s === f.id))].map((f) => (
                <button
                  key={f.id}
                  onClick={() => {
                    setFeed(f.id)
                    setNewsAll(false)
                  }}
                  className={`rounded-md px-2 py-0.5 text-xs ring-1 transition-colors ${
                    feed === f.id ? 'bg-zinc-700 text-white ring-zinc-600' : 'text-zinc-500 ring-zinc-800 hover:text-zinc-300'
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
            <ul className="mt-2 divide-y divide-zinc-800/70">
              {news.slice(0, newsAll ? undefined : NEWS_VISIBLE).map((n) => (
                <li key={n.u} className="py-2">
                  <a href={n.u} target="_blank" rel="noreferrer noopener" className="text-sm leading-snug text-zinc-200 hover:text-white hover:underline">
                    {n.t}
                  </a>
                  <div className="mt-0.5 text-[11px] text-zinc-600">
                    {feedName(n.s)} · {new Date(n.d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </li>
              ))}
            </ul>
            {news.length > NEWS_VISIBLE && (
              <button onClick={() => setNewsAll((v) => !v)} className="mt-1 text-xs text-zinc-500 hover:text-zinc-300">
                {newsAll ? 'Weniger anzeigen ▴' : `Alle ${news.length} anzeigen ▾`}
              </button>
            )}
          </section>
        ) : (
          NO_MARKET
        ))}

      <p className="pb-2 text-center text-[11px] text-zinc-700">Yahoo Finance, EZB, CNBC, Tagesschau, Fed · keine Anlageberatung</p>
    </div>
  )
}
