// KI-Depotcheck (public/data/depot-analysis.enc.json): entschlüsselt das Depot (public/data/depot.enc.json)
// mit dem Code aus DEPOT_PIN, berechnet je Position und fürs Gesamtdepot Kennzahlen (Trend, Bewertung
// gegenüber der Branche, Geschäftsentwicklung, Termine, Gewichte, Korrelationen, Währung, Lücken) und
// lässt Claude daraus verständliche Einordnungen formulieren. Das Ergebnis wird mit demselben Code
// wieder verschlüsselt – im öffentlichen Datenstrom steht nie, welche Aktien du hältst.
//
// Das ist ausdrücklich KEINE Anlageberatung: Es gibt kein Kauf-/Verkaufsurteil, sondern je Aktie
// Argumente in beide Richtungen, Beobachtungspunkte und eine Frage an dich selbst. Empfehlende
// Formulierungen werden automatisch gestrichen. Zahlen im Text werden gegen die Eingabedaten geprüft
// (scripts/brief-check.mjs). Ampeln und "Ideen zum Anschauen" kommen aus festen Regeln, nicht aus der KI.
//
// Datenschutz in CI: Das Skript gibt nie Depotinhalte oder Modelltexte im Log aus, nur Anzahlen.
//
// Aufruf: DEPOT_PIN=… npm run depot:brief
//   DEPOT_DRY=1       Prompt ausgeben (enthält Depotdaten, nur lokal verwenden), kein Modellaufruf
//   DEPOT_STUB=datei  Modellantwort aus Datei lesen (zum Testen der Prüfung)
import { readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { collectNumbers, headlineNumbers, splitSentences, unmatchedNumbers } from './brief-check.mjs'
import { decryptJson, encryptJson } from './depot-crypto.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const dataDir = path.join(root, 'public/data')
const read = async (f) => JSON.parse(await readFile(path.join(dataDir, f), 'utf8'))
const tryRead = async (f) => {
  try {
    return await read(f)
  } catch {
    return null
  }
}

// Leerzeichen/Zeilenumbrüche am Rand (z. B. beim Setzen des Secrets) ignorieren
const pin = process.env.DEPOT_PIN?.trim()
if (!pin) {
  console.log('Kein DEPOT_PIN gesetzt – Depotcheck übersprungen.')
  process.exit(0)
}
if (!process.env.DEPOT_DRY && !process.env.DEPOT_STUB && !process.env.CLAUDE_CODE_OAUTH_TOKEN && !process.env.DEPOT_LOCAL) {
  console.log('Kein CLAUDE_CODE_OAUTH_TOKEN gesetzt – Depotcheck übersprungen.')
  process.exit(0)
}

let positions
const depotFile = await tryRead('depot.enc.json')
if (!depotFile) {
  console.error('Depot-Datei public/data/depot.enc.json fehlt.')
  process.exit(1)
}
try {
  positions = (await decryptJson(pin, depotFile)).positions
} catch {
  console.error(`Depot konnte nicht entschlüsselt werden: Der Code im Secret DEPOT_PIN passt nicht (Länge ${pin.length} Zeichen).`)
  process.exit(1)
}

const prices = await read('prices.json')
const market = await read('market.json')
const funds = (await tryRead('fundamentals.json'))?.stocks ?? {}
const marketBrief = await tryRead('market-brief.json')

// --- Hilfsfunktionen ----------------------------------------------------------------------------
const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d)
const median = (v) => {
  const x = v.filter((n) => Number.isFinite(n)).sort((p, q) => p - q)
  if (!x.length) return null
  const m = Math.floor(x.length / 2)
  return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2
}
const dates = prices.dates
const lastIdx = dates.length - 1
const lastDate = dates[lastIdx]
const shiftMonths = (iso, months) => {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCMonth(d.getUTCMonth() - months)
  return d.toISOString().slice(0, 10)
}
const idxMonthsAgo = (months) => {
  const cut = shiftMonths(lastDate, months)
  let i = -1
  dates.forEach((d, k) => d <= cut && (i = k))
  return i
}
const perfOver = (closes, months) => {
  const i = idxMonthsAgo(months)
  const a = closes[i]
  const b = closes[lastIdx]
  return i >= 0 && a && b ? round((b / a - 1) * 100) : null
}
/** Wöchentliche Renditen (jeder 5. Handelstag) der letzten ~52 Wochen */
function weeklyReturns(closes) {
  const out = []
  for (let i = lastIdx; i - 5 >= 0 && out.length < 52; i -= 5) {
    const a = closes[i - 5]
    const b = closes[i]
    out.push(a && b ? b / a - 1 : NaN)
  }
  return out.reverse()
}
function corr(a, b) {
  const pts = a.map((x, i) => [x, b[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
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
const positiveWeeksPct = (closes, weeks = 26) => {
  const r = weeklyReturns(closes).slice(-weeks).filter(Number.isFinite)
  return r.length ? Math.round((r.filter((x) => x > 0).length / r.length) * 100) : null
}
const cleanName = (n) =>
  n
    .replace(/\s*-?\s*(Class [A-Z]\s+)?(Common|Ordinary) (Stock|Shares).*$/i, '')
    .replace(/,?\s+(Inc|Corp|Corporation|Company|Incorporated|Ltd|Limited|plc|PLC|N\.V|S\.A|AG|SE|Holding|Holdings|Group)\.?$/i, '')
    .trim()

const byTicker = new Map([...prices.stocks, ...(prices.extras ?? [])].map((s) => [s.ticker, s]))
const big = prices.stocks.filter((s) => s.marketCapEUR == null || s.marketCapEUR >= 2e9)

// --- Positionen --------------------------------------------------------------------------------
const held = positions
  .map((p) => ({ p, s: byTicker.get(p.ticker) }))
  .filter((x) => x.s)
  .map(({ p, s }) => ({ p, s, value: p.shares * s.price }))
const totalValue = held.reduce((a, h) => a + h.value, 0)
if (!held.length || !totalValue) {
  console.error('Keine bewertbaren Positionen im Depot.')
  process.exit(1)
}

const sourceName = Object.fromEntries(market.feeds.map((f) => [f.id, f.name]))
const headlines = market.news.slice(0, 60)
const mentionsOf = (stock) => {
  const name = cleanName(stock.name)
  if (name.length < 4) return []
  const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
  return headlines.map((h, i) => ({ h, i })).filter(({ h }) => re.test(h.t)).map(({ i }) => i)
}

function peersOf(s) {
  const ind = funds[s.ticker]?.i
  let peers = ind ? big.filter((x) => funds[x.ticker]?.i === ind) : []
  let scope = `Branche „${ind}“`
  if (peers.length < 5) {
    peers = big.filter((x) => x.sector === s.sector)
    scope = `Sektor ${s.sector}`
  }
  return { peers, scope }
}

const daysUntil = (iso) => (iso ? Math.round((new Date(iso + 'T00:00:00Z') - new Date(lastDate + 'T00:00:00Z')) / 864e5) : null)

const positionFacts = held.map(({ p, s, value }) => {
  if (s.kind === 'etc') {
    // Rohstoff-ETC: keine Firma, daher nur Kurs-/Trenddaten (keine Bilanz-/Bewertungskennzahlen)
    return {
      s,
      fund: {},
      peMed: null,
      gMed: null,
      tage: null,
      facts: {
        ticker: s.ticker,
        name: s.name,
        art: 'Rohstoff-ETC: börsengehandeltes Wertpapier, das physisch hinterlegtes Edelmetall abbildet. Keine Firma, keine Gewinne, kein KGV, keine Dividende. Der Preis folgt dem Metallpreis (in US-Dollar notiert), der Euro-Kurs hängt daher auch vom Dollar ab.',
        depot: { gewichtProzent: round((value / totalValue) * 100), gewinnVerlustSeitKaufProzent: round((s.price / p.buyPrice - 1) * 100) },
        kurs: { '1M': perfOver(s.closes, 1), '3M': round(s.perf3m), '6M': round(s.perf6m), '12M': round(s.perf12m), abstandVon200TageLinieProzent: round(s.pctVs200d), abstandVon50TageLinieProzent: round(s.pctVs50d), positiveWochenProzent26: positiveWeeksPct(s.closes) },
        passendeSchlagzeilen: [],
      },
    }
  }
  const f = funds[s.ticker] ?? {}
  const { peers, scope } = peersOf(s)
  const peMed = median(peers.map((x) => x.peTrailing).filter((v) => v > 0))
  const omMed = median(peers.map((x) => funds[x.ticker]?.om).filter((v) => v != null))
  const gMed = median(peers.map((x) => funds[x.ticker]?.g).filter((v) => v != null))
  const sectorMed3m = median(big.filter((x) => x.sector === s.sector).map((x) => x.perf3m))
  const fcfMargin = f.f != null && f.r ? (f.f / f.r) * 100 : null
  const tage = daysUntil(f.n)
  return {
    s,
    fund: f,
    facts: {
      ticker: s.ticker,
      name: cleanName(s.name),
      sektor: s.sector,
      branche: f.i ?? null,
      land: s.region,
      beschreibungEnglisch: f.d ? f.d.slice(0, 320) : null,
      marktkapMrdEuro: round(s.marketCapEUR / 1e9, 1),
      depot: { gewichtProzent: round((value / totalValue) * 100), gewinnVerlustSeitKaufProzent: round((s.price / p.buyPrice - 1) * 100) },
      kurs: {
        '1M': perfOver(s.closes, 1),
        '3M': round(s.perf3m),
        '6M': round(s.perf6m),
        '12M': round(s.perf12m),
        abstandVon200TageLinieProzent: round(s.pctVs200d),
        abstandVon50TageLinieProzent: round(s.pctVs50d),
        abstandVom52WochenHochProzent: s.high52w ? round((s.price / s.high52w - 1) * 100) : null,
        sektorMedian3M: round(sectorMed3m),
        positiveWochenProzent26: positiveWeeksPct(s.closes),
      },
      bewertung: {
        kgvAktuell: round(s.peTrailing),
        kgvGeschaetzt: round(s.peForward),
        dividendenrenditeProzent: round(s.divYieldPct),
        vergleichsgruppe: scope,
        vergleichswerte: peers.length,
        kgvMedianVergleichsgruppe: round(peMed),
      },
      geschaeft: {
        umsatzwachstumProzent: f.g != null ? round(f.g * 100) : null,
        operativeMargeProzent: f.om != null ? round(f.om * 100) : null,
        gewinnmargeProzent: f.pm != null ? round(f.pm * 100) : null,
        freeCashflowMargeProzent: round(fcfMargin),
        verschuldungDebtToEquityProzent: round(f.de),
        medianWachstumVergleichsgruppeProzent: gMed != null ? round(gMed * 100) : null,
        medianOperativeMargeVergleichsgruppeProzent: omMed != null ? round(omMed * 100) : null,
      },
      naechsterBerichtstermin: tage != null && tage >= 0 ? { datum: f.n.split('-').reverse().join('.'), inTagen: tage } : null,
      passendeSchlagzeilen: mentionsOf(s),
    },
    peMed,
    gMed,
    tage,
  }
})

// --- Ampeln nach festen Regeln (keine KI, keine Empfehlung) --------------------------------------
const pctTxt = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} %`
function signalsFor({ s, fund: f, peMed, gMed, tage }) {
  const out = []
  const etc = s.kind === 'etc'
  // Trend: Kurs gegenüber der 200-Tage-Linie und dem 6-Monats-Verlauf
  const v200 = s.pctVs200d
  if (v200 != null) {
    const good = v200 > 0 && (s.perf6m ?? 0) > 0
    const bad = v200 < 0 && (s.perf3m ?? 0) < 0
    out.push({ label: 'Trend', tone: good ? 'good' : bad ? 'bad' : 'warn', text: `${v200 >= 0 ? 'über' : 'unter'} der 200-Tage-Linie (${pctTxt(v200)})` })
  }
  if (etc) return out
  // Bewertung: KGV gegenüber dem Median der Vergleichsgruppe (Beschreibung, kein Urteil "günstig/teuer")
  if (s.peTrailing != null && s.peTrailing > 0 && peMed) {
    const ratio = s.peTrailing / peMed
    out.push({
      label: 'Bewertung',
      tone: ratio < 0.8 ? 'good' : ratio > 1.25 ? 'warn' : 'neutral',
      text: `KGV ${s.peTrailing.toFixed(1).replace('.', ',')} vs. Branche ${peMed.toFixed(1).replace('.', ',')}`,
    })
  } else {
    out.push({ label: 'Bewertung', tone: 'neutral', text: s.peTrailing != null && s.peTrailing <= 0 ? 'kein KGV (Verlust)' : 'kein KGV verfügbar' })
  }
  // Geschäft: Wachstum und operative Marge
  if (f.g != null || f.om != null) {
    const g = f.g != null ? f.g * 100 : null
    const om = f.om != null ? f.om * 100 : null
    const bad = (g != null && g < 0) || (om != null && om < 0)
    const good = g != null && g > Math.max(5, (gMed ?? 0) * 100) && (om ?? 1) > 0
    const parts = []
    if (g != null) parts.push(`Umsatz ${pctTxt(g)}`)
    if (om != null) parts.push(`Marge ${om.toFixed(0)} %`)
    out.push({ label: 'Geschäft', tone: bad ? 'bad' : good ? 'good' : 'neutral', text: parts.join(' · ') })
  }
  if (tage != null && tage >= 0 && tage <= 30) out.push({ label: 'Termin', tone: 'neutral', text: `Quartalszahlen in ${tage} Tagen` })
  return out
}

// --- Depot als Ganzes --------------------------------------------------------------------------
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0)
const groupWeights = (keyOf) => {
  const m = new Map()
  for (const h of held) {
    const k = keyOf(h.s)
    const e = m.get(k) ?? { name: k, gewichtProzent: 0, positionen: 0 }
    e.gewichtProzent += (h.value / totalValue) * 100
    e.positionen++
    m.set(k, e)
  }
  return [...m.values()].map((e) => ({ ...e, gewichtProzent: round(e.gewichtProzent) })).sort((a, b) => b.gewichtProzent - a.gewichtProzent)
}
const sortedByWeight = [...held].sort((a, b) => b.value - a.value)

const wk = new Map(held.map((h) => [h.s.ticker, weeklyReturns(h.s.closes)]))
const pairs = []
for (let i = 0; i < held.length; i++)
  for (let j = i + 1; j < held.length; j++) {
    const c = corr(wk.get(held[i].s.ticker), wk.get(held[j].s.ticker))
    if (c != null) pairs.push({ a: cleanName(held[i].s.name), b: cleanName(held[j].s.name), korrelation: round(c, 2) })
  }
pairs.sort((x, y) => y.korrelation - x.korrelation)

// Depotwert mit heutigen Stückzahlen rückwirkend (Entwicklung des heutigen Depots, nicht deiner echten Käufe)
// Tagesrenditen verkettet: eine Position zählt erst ab ihrem ersten Kurs mit (frisch gelistete Aktien kürzen den Verlauf nicht)
const depotSeries = (() => {
  const out = [100]
  for (let i = 1; i < dates.length; i++) {
    let num = 0
    let den = 0
    for (const h of held) {
      const a = h.s.closes[i - 1]
      const b = h.s.closes[i]
      if (a && b) {
        den += h.p.shares * a
        num += h.p.shares * b
      }
    }
    out.push(out[i - 1] * (den > 0 ? num / den : 1))
  }
  return out
})()
const depotPerf = (m) => {
  const i = idxMonthsAgo(m)
  return i >= 0 && depotSeries[i] && depotSeries[lastIdx] ? round((depotSeries[lastIdx] / depotSeries[i] - 1) * 100) : null
}
const world = prices.benchmarks.find((b) => b.ticker === 'IWDA.L')

const heldSectors = new Set(held.map((h) => h.s.sector))
const sectorCaps = new Map()
for (const s of prices.stocks) {
  if (heldSectors.has(s.sector) || s.sector === 'Sonstige' || (s.marketCapEUR ?? 0) < 20e9) continue
  sectorCaps.set(s.sector, (sectorCaps.get(s.sector) ?? 0) + s.marketCapEUR)
}
const gapSectors = [...sectorCaps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)
const candidates = []
for (const sec of gapSectors) {
  const pool = prices.stocks
    .filter((s) => s.sector === sec && (s.marketCapEUR ?? 0) >= 20e9 && (s.perf6m ?? 0) > 0 && (s.perf12m ?? 0) > 0 && (s.pctVs200d ?? 0) > 0)
    .map((s) => ({ s, pw: positiveWeeksPct(s.closes) ?? 0 }))
    .sort((a, b) => b.pw - a.pw || b.s.perf12m - a.s.perf12m)
  const top = pool[0]
  if (!top) continue
  const f = funds[top.s.ticker] ?? {}
  candidates.push({
    ticker: top.s.ticker,
    name: cleanName(top.s.name),
    sektor: sec,
    beschreibungEnglisch: f.d ? f.d.slice(0, 260) : null,
    marktkapMrdEuro: round(top.s.marketCapEUR / 1e9, 1),
    kurs: { '6M': round(top.s.perf6m), '12M': round(top.s.perf12m), positiveWochenProzent26: top.pw, abstandVon200TageLinieProzent: round(top.s.pctVs200d) },
    kgvAktuell: round(top.s.peTrailing),
    umsatzwachstumProzent: f.g != null ? round(f.g * 100) : null,
    sektorMedian3MImUniversum: round(median(big.filter((x) => x.sector === sec).map((x) => x.perf3m))),
    auswahlRegel: 'größter Wert der Lücke mit stabilstem Aufwärtstrend (Anteil positiver Wochen), über 200-Tage-Linie, 6M und 12M im Plus',
  })
}

// --- Marktlage -----------------------------------------------------------------------------------
const seriesChange = (history, months) => {
  const [d, last] = history.at(-1)
  const cut = shiftMonths(d, months)
  const base = [...history].reverse().find(([x]) => x <= cut)?.[1]
  return base ? { last, pct: (last / base - 1) * 100, abs: last - base } : null
}
const macro = market.series
  .filter((s) => ['^GSPC', '^IXIC', '^GDAXI', '^VIX', '^TNX', 'ECB:YC10', 'EURUSD=X', 'GC-EUR', 'SI=F', 'BTC-USD'].includes(s.symbol))
  .map((s) => {
    const c = seriesChange(s.history, 1)
    return { name: s.name, stand: round(s.history.at(-1)[1], 2), einheit: s.kind === 'pts' ? 'Punkte' : 'Prozent', aenderungImMonat: c ? round(s.kind === 'pts' ? c.abs : c.pct, 2) : null }
  })

const depotFacts = {
  stand: lastDate,
  anzahlPositionen: held.length,
  groessterWertAnteilProzent: round((sortedByWeight[0].value / totalValue) * 100),
  groessterWert: cleanName(sortedByWeight[0].s.name),
  top3AnteilProzent: round((sum(sortedByWeight.slice(0, 3), (h) => h.value) / totalValue) * 100),
  sektoren: groupWeights((s) => s.sector),
  laender: groupWeights((s) => (s.kind === 'etc' ? 'Rohstoff-ETC' : s.region)),
  waehrungDerBoerse: groupWeights((s) => s.localCcy ?? s.currency),
  durchschnittlicheKorrelationDerAktienUntereinander: round(median(pairs.map((p) => p.korrelation)), 2),
  staerkstGekoppeltePaare: pairs.slice(0, 3),
  schwaechstGekoppeltePaare: pairs.slice(-2),
  entwicklungHeutigesDepotProzent: { '1M': depotPerf(1), '3M': depotPerf(3), '6M': depotPerf(6), '12M': depotPerf(12) },
  msciWorldProzent: { '3M': world?.perf3m != null ? round(world.perf3m) : null, '6M': world?.perf6m != null ? round(world.perf6m) : null, '12M': world?.perf12m != null ? round(world.perf12m) : null },
  hinweisKorrelation: 'Korrelation der wöchentlichen Renditen der letzten ~12 Monate: 1 = bewegen sich gleich, 0 = unabhängig, negativ = gegenläufig',
}

const input = {
  depot: depotFacts,
  positionen: positionFacts.map((p) => p.facts),
  luecken: { sektorenOhneAktieImDepot: gapSectors, kandidaten: candidates },
  marktlage: { maerkteUndMakro: macro, wochenueberblickText: marketBrief?.briefs?.['1W']?.summary ?? null, monatsueberblickText: marketBrief?.briefs?.['1M']?.summary ?? null },
  schlagzeilen: headlines.map((h, i) => ({ nr: i, datum: h.d.slice(0, 10), titel: h.t })),
}

const allowed = [...collectNumbers(input), ...headlineNumbers(headlines.map((h) => h.t)), ...headlineNumbers([...positionFacts.map((p) => p.facts.beschreibungEnglisch ?? ''), ...candidates.map((c) => c.beschreibungEnglisch ?? '')])]

const prompt = `Du schreibst für einen privaten Aktien-Beobachter einen sachlichen "Depotcheck" auf Deutsch. Er soll dem Leser helfen, SELBST gute Entscheidungen zu treffen. Es ist ausdrücklich KEINE Anlageberatung.

LESER: Privatanleger in Deutschland (rechnet in Euro), kein Finanzprofi. Verständlich schreiben, Fachbegriffe kurz in Klammern erklären. Das Depot gehört dem Leser; die Daten zeigen Gewichte und Gewinn/Verlust seit seinem Kauf.

REGELN
- Nutze AUSSCHLIESSLICH die Daten im Block DATEN. Erfinde nichts. Rechne nicht selbst (keine Summen, Differenzen, Verhältnisse): Jede Zahl im Text muss genau so (gerundet) in DATEN vorkommen; sie werden automatisch geprüft und Sätze mit nicht auffindbaren Zahlen gelöscht.
- KEINE Empfehlung und kein Urteil über Kaufen, Verkaufen, Halten, Nachkaufen, Aufstocken, Reduzieren oder Kursziele; keine Wörter wie "überbewertet", "günstig", "unterbewertet". Stattdessen: Argumente in beide Richtungen und Fragen. Entsprechende Sätze werden automatisch gelöscht.
- "dafuer" = Was bei dieser Position für ein Weiterverfolgen spricht (1 bis 2 kurze Punkte). "dagegen" = Was zur Vorsicht mahnt oder Risiko ist (1 bis 2 kurze Punkte). Beides immer mit Zahlen aus DATEN belegt und ehrlich: Gibt es zu einer Seite nichts Belegbares, lass die Liste leer statt etwas zu erfinden.
- Positionen mit "art" (Rohstoff-ETC) sind keine Firmen: erkläre in einfachen Worten, was ein ETC auf Gold/Silber ist, wovon der Preis abhängt (Metallpreis in US-Dollar, Euro/Dollar, Zinsen, Stimmung am Markt laut marktlage) und nutze nur die Kurs-/Trenddaten; keine Bewertung, keine Geschäftszahlen erfinden.
- "einordnung": 2 Sätze: Was macht die Firma (aus beschreibungEnglisch, auf Deutsch, ohne Fachjargon) und wo steht sie gerade (Kurs, Trend, Geschäft). "beobachten": 1 Satz, worauf in den nächsten Wochen zu achten ist (Berichtstermin, Kennzahl, Marktthema aus DATEN). "frage": 1 Satz, eine Frage an den Leser, die ihm beim eigenen Entscheiden hilft (z. B. ob die ursprüngliche Idee noch gilt, was ihn umstimmen würde, ob die Positionsgröße passt).
- Ordne die Daten in die Marktlage ein (Zinsen, Dollar, Stimmung) und erkläre kurz, wie das normalerweise auf diese Art Aktien wirkt ("normalerweise", "in der Regel"; das ist Hintergrundwissen, keine Aussage über die Ursache). Schlagzeilen nur nennen, wenn sie zur Aktie passen (Nummern in "news"); sonst keine erfinden.
- "depot": "summary" = 2 bis 3 Sätze Gesamtbild (Entwicklung des Depots im Vergleich zum MSCI World, wo es herkommt). "klumpen" = 2 bis 3 Beobachtungen zur Aufstellung (Sektorgewichte, Anzahl Werte pro Sektor, größte Positionen, Dollar-Anteil, wie stark die Aktien gemeinsam schwanken laut Korrelation), jeweils mit Erklärung, warum das für Risiko und Schwankung relevant ist. "zusammenhaenge" = 2 Beobachtungen, wie Marktlage und Zinsen auf dieses Depot wirken könnten.
- "ideen": Zu jedem Kandidaten in luecken.kandidaten 2 Sätze (höchstens 320 Zeichen): Welche Lücke im Depot (Sektor ohne Aktie) deckt er ab und was zeigt der Kursverlauf, was macht die Firma. Ausdrücklich nur "zum Anschauen", keine Empfehlung. Wähle nichts anderes als diese Kandidaten.
- Nenne Schlagzeilen im Text NIE mit ihrer Nummer, sondern nur über "news".

DATEN (JSON):
${JSON.stringify(input)}

ANTWORT: Ausschließlich ein JSON-Objekt, kein weiterer Text, im Format:
{"depot": {"summary": "...", "klumpen": ["..."], "zusammenhaenge": ["..."]}, "positionen": [{"ticker": "...", "einordnung": "...", "dafuer": ["..."], "dagegen": ["..."], "beobachten": "...", "frage": "...", "news": [Nummern, kann leer sein]}], "ideen": [{"ticker": "...", "warum": "..."}]}
Gib für JEDE Position in DATEN genau einen Eintrag mit demselben "ticker" aus.`

if (process.env.DEPOT_DRY) {
  console.log(prompt)
  console.log(`\n[Prompt: ${prompt.length} Zeichen]`)
  process.exit(0)
}

// --- Modell aufrufen ----------------------------------------------------------------------------
async function askModel(text) {
  if (process.env.DEPOT_STUB) return await readFile(process.env.DEPOT_STUB, 'utf8')
  const run = spawnSync(
    'claude',
    ['-p', '--output-format', 'json', '--model', 'sonnet', '--max-turns', '1', '--disallowedTools', 'Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task,NotebookEdit'],
    { input: text, encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024 }
  )
  // Keine Ausgabe der Modellantwort/Eingabe in Fehlern (CI-Logs sind öffentlich)
  if (run.status !== 0) throw new Error(`claude beendete mit Status ${run.status}`)
  const out = JSON.parse(run.stdout)
  if (out.is_error) throw new Error('claude meldete einen Fehler')
  return String(out.result ?? '')
}

// --- Antwort prüfen -----------------------------------------------------------------------------
const FORBIDDEN =
  /kaufempfehlung|verkaufsempfehlung|(?:sollte[n]?|könnte[n]?|würde[n]?|rate[n]?|empfehle[n]?)\b[^.]{0,40}\b(?:kaufen|verkaufen|halten|nachkaufen|aufstocken|abstoßen|reduzieren|ausbauen|abbauen)|\b(?:jetzt|unbedingt)\s+(?:kaufen|verkaufen)|nachkaufen|aufstocken|abstoßen|gewinne? mitnehmen|kursziel|ich empfehle|günstig|überbewertet|unterbewertet|kaufgelegenheit|einstiegschance|(?:kaufen|verkaufen|halten) sie\b/i
const NUM_REF = /Schlagzeilen?\s+(?:Nr\.\s*)?\d+(?:\s*(?:,|und|\/)\s*\d+)*/g
// Kürzt auf höchstens n Zeichen, aber nur am Satzende (kein Abbruch mitten im Satz)
const clip = (s, n) => {
  if (typeof s !== 'string') return ''
  const t = s.replace(NUM_REF, 'Schlagzeile').replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const cut = t.slice(0, n + 1)
  const k = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return k > 0 ? cut.slice(0, k + 1) : t.slice(0, n)
}
let removed = 0
/** Faktencheck + Empfehlungssperre je Satz */
function clean(text, max) {
  const kept = []
  for (const sentence of splitSentences(clip(text, max))) {
    if (FORBIDDEN.test(sentence) || unmatchedNumbers(sentence, allowed).length > 0) removed++
    else kept.push(sentence)
  }
  return kept.join(' ')
}
const cleanList = (arr, n, max) => (Array.isArray(arr) ? arr.slice(0, n).map((t) => clean(t, max)).filter((t) => t.length >= 15) : [])
const resolveNews = (arr) =>
  (Array.isArray(arr) ? arr : [])
    .filter((i) => Number.isInteger(i) && i >= 0 && i < headlines.length)
    .slice(0, 2)
    .map((i) => ({ t: headlines[i].t, u: headlines[i].u, s: sourceName[headlines[i].s] ?? headlines[i].s }))

function validate(text) {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) throw new Error('kein JSON gefunden')
  const j = JSON.parse(m[0])
  const depot = {
    summary: clean(j.depot?.summary, 560),
    klumpen: cleanList(j.depot?.klumpen, 3, 400),
    zusammenhaenge: cleanList(j.depot?.zusammenhaenge, 2, 420),
  }
  if (depot.summary.length < 40) throw new Error('Depot-Zusammenfassung fehlt oder nach Faktencheck zu kurz')

  const modelPos = new Map((Array.isArray(j.positionen) ? j.positionen : []).map((p) => [p?.ticker, p]))
  const out = {}
  for (const pf of positionFacts) {
    const t = pf.facts.ticker
    const mp = modelPos.get(t) ?? {}
    out[t] = {
      signale: signalsFor(pf),
      einordnung: clean(mp.einordnung, 480),
      dafuer: cleanList(mp.dafuer, 2, 240),
      dagegen: cleanList(mp.dagegen, 2, 240),
      beobachten: clean(mp.beobachten, 240),
      frage: clean(mp.frage, 220),
      news: resolveNews((Array.isArray(mp.news) ? mp.news : []).filter((i) => pf.facts.passendeSchlagzeilen.includes(i))),
    }
  }
  const candByTicker = new Map(candidates.map((c) => [c.ticker, c]))
  const ideen = (Array.isArray(j.ideen) ? j.ideen : [])
    .filter((i) => candByTicker.has(i?.ticker))
    .map((i) => {
      const c = candByTicker.get(i.ticker)
      return {
        ticker: c.ticker,
        name: c.name,
        sektor: c.sektor,
        perf12m: c.kurs['12M'],
        perf6m: c.kurs['6M'],
        warum: clean(i.warum, 360),
      }
    })
    .filter((i) => i.warum.length >= 30)
  return { depot, positionen: out, ideen }
}

let content
try {
  content = validate(await askModel(prompt))
} catch (e) {
  // JSON.parse-Fehler zitieren Teile der Modellantwort: nie ins (öffentliche) CI-Log schreiben
  console.error(`Depotcheck fehlgeschlagen: ${e instanceof SyntaxError ? 'Antwort war kein gültiges JSON' : e.message}`)
  process.exit(1)
}

const file = await encryptJson(pin, { generatedAt: new Date().toISOString(), dataDate: lastDate, ...content })
await writeFile(path.join(dataDir, 'depot-analysis.enc.json'), JSON.stringify(file) + '\n')
console.log(`Depotcheck geschrieben (${Object.keys(content.positionen).length} Positionen, ${content.ideen.length} Ideen${removed ? `, Faktencheck/Filter entfernte ${removed} Satz/Sätze` : ''}).`)
