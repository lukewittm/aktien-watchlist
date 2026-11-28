// Holt Unternehmens-Hintergrund + Kennzahlen (Yahoo quoteSummary) für die Detailansicht und
// schreibt public/data/fundamentals.json. Geschäftszahlen ändern sich nur quartalsweise,
// deshalb läuft das separat und selten (wöchentlich, siehe Workflow) – nicht mit dem
// täglichen Kurs-Fetch. Einzelne Ticker ohne Daten sind normal (v. a. exotische Börsen).
//
// Aufruf: npm run fetch:fundamentals   (optional: LIMIT=30 für einen Testlauf)
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import YahooFinance from 'yahoo-finance2'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const universe = JSON.parse(await readFile(path.join(root, 'data/universe.json'), 'utf8')).stocks
const tickers = universe.map((s) => s.ticker).slice(0, Number(process.env.LIMIT) || undefined)

const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })
const CONCURRENCY = 6
const RETRIES = 2
const MAX_DESC = 700
// Weniger als dieser Anteil mit Daten = Yahoo-Ausfall -> nichts überschreiben, Exit 1
const MIN_SUCCESS_RATIO = 0.5

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// Beschreibung auf ~MAX_DESC Zeichen kürzen, möglichst an einer Satzgrenze
function shorten(text) {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= MAX_DESC) return t
  const cut = t.slice(0, MAX_DESC)
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'))
  return lastStop > MAX_DESC * 0.5 ? cut.slice(0, lastStop + 1) : cut.replace(/\s+\S*$/, '') + ' …'
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const round = (v, d) => (v == null ? undefined : Math.round(v * 10 ** d) / 10 ** d)

async function fetchOne(ticker) {
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const r = await yahooFinance.quoteSummary(ticker, { modules: ['assetProfile', 'financialData', 'calendarEvents'] })
      const a = r.assetProfile ?? {}
      const f = r.financialData ?? {}
      const earn = (r.calendarEvents?.earnings?.earningsDate ?? [])
        .map((d) => new Date(d))
        .filter((d) => d.getTime() > Date.now())
        .sort((x, y) => x - y)[0]
      const entry = {
        d: a.longBusinessSummary ? shorten(a.longBusinessSummary) : undefined,
        i: a.industry || undefined,
        e: num(a.fullTimeEmployees),
        w: a.website || undefined,
        r: num(f.totalRevenue),
        g: round(num(f.revenueGrowth), 4),
        om: round(num(f.operatingMargins), 4),
        pm: round(num(f.profitMargins), 4),
        de: round(num(f.debtToEquity), 1),
        f: num(f.freeCashflow),
        c: f.financialCurrency || undefined,
        n: earn ? earn.toISOString().slice(0, 10) : undefined,
      }
      return Object.values(entry).some((v) => v !== undefined) ? entry : null
    } catch {
      if (attempt === RETRIES) return null
      await new Promise((res) => setTimeout(res, 1500 * 2 ** attempt))
    }
  }
  return null
}

console.log(`Hole Fundamentaldaten für ${tickers.length} Ticker ...`)
let done = 0
const entries = await mapLimit(tickers, CONCURRENCY, async (t) => {
  const e = await fetchOne(t)
  if (++done % 200 === 0) console.log(`  ${done}/${tickers.length}`)
  return e
})

const out = {}
tickers.forEach((t, i) => {
  if (entries[i]) out[t] = entries[i]
})
const ok = Object.keys(out).length
console.log(`Fertig: ${ok}/${tickers.length} Ticker mit Daten.`)
if (ok < tickers.length * MIN_SUCCESS_RATIO) {
  console.error(`Nur ${ok}/${tickers.length} – sieht nach Yahoo-Ausfall aus, fundamentals.json bleibt unverändert.`)
  process.exit(1)
}

const outDir = path.join(root, 'public/data')
await mkdir(outDir, { recursive: true })
await writeFile(path.join(outDir, 'fundamentals.json'), JSON.stringify({ fetchedAt: new Date().toISOString(), stocks: out }))
