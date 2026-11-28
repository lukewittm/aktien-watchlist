// Holt allgemeine Marktdaten für den "Markt"-Tab und schreibt public/data/market.json:
//  - Kursverläufe wichtiger Indizes und Makro-Größen (Zinsen, VIX, Dollar, Gold, Öl, Bitcoin)
//  - aktuelle Schlagzeilen aus öffentlichen RSS-Feeds (nur Titel + Link + Datum, kein Artikeltext)
//
// Aufruf: npm run fetch:market
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import YahooFinance from 'yahoo-finance2'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })

const MONTHS_BACK = 13
// kind: 'pct' = Veränderung in %, 'pts' = Veränderung in Punkten bzw. Prozentpunkten (Zinsen, VIX)
const SERIES = [
  { symbol: '^GSPC', name: 'S&P 500', group: 'indices', kind: 'pct' },
  { symbol: '^IXIC', name: 'Nasdaq Composite', group: 'indices', kind: 'pct' },
  { symbol: '^SOX', name: 'Halbleiter-Index (SOX)', group: 'indices', kind: 'pct' },
  { symbol: '^GDAXI', name: 'DAX', group: 'indices', kind: 'pct' },
  { symbol: '^STOXX50E', name: 'Euro Stoxx 50', group: 'indices', kind: 'pct' },
  { symbol: '^N225', name: 'Nikkei 225', group: 'indices', kind: 'pct' },
  { symbol: '^VIX', name: 'VIX (Schwankungsangst)', group: 'rates', kind: 'pts', unit: '' },
  { symbol: '^IRX', name: 'US-Zins 3 Monate', group: 'rates', kind: 'pts', unit: '%' },
  { symbol: '^FVX', name: 'US-Rendite 5 Jahre', group: 'rates', kind: 'pts', unit: '%' },
  { symbol: '^TNX', name: 'US-Rendite 10 Jahre', group: 'rates', kind: 'pts', unit: '%' },
  { symbol: 'DX-Y.NYB', name: 'US-Dollar-Index', group: 'fx', kind: 'pct' },
  { symbol: 'EURUSD=X', name: 'Euro / US-Dollar', group: 'fx', kind: 'pct' },
  { symbol: 'GC=F', name: 'Gold (USD/Unze)', group: 'fx', kind: 'pct' },
  { symbol: 'CL=F', name: 'Rohöl WTI (USD/Barrel)', group: 'fx', kind: 'pct' },
  { symbol: 'BTC-USD', name: 'Bitcoin (USD)', group: 'fx', kind: 'pct' },
]

const FEEDS = [
  { id: 'cnbc', name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
  { id: 'cnbc-econ', name: 'CNBC Wirtschaft', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { id: 'tagesschau', name: 'Tagesschau Wirtschaft', url: 'https://www.tagesschau.de/wirtschaft/index~rss2.xml' },
  { id: 'fed', name: 'US-Notenbank (Fed)', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
  { id: 'ecb', name: 'EZB', url: 'https://www.ecb.europa.eu/rss/press.html' },
]
const PER_FEED = 15
const UA = 'Aktien-Watchlist/1.0 (personal project)'

async function fetchSeries(def) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const start = new Date()
      start.setMonth(start.getMonth() - MONTHS_BACK)
      const res = await yahooFinance.chart(def.symbol, { period1: start, interval: '1d' })
      const points = []
      for (const q of res.quotes) {
        if (q.close == null) continue
        points.push([q.date.toISOString().slice(0, 10), Math.round(q.close * 10000) / 10000])
      }
      if (points.length < 20) return null
      return { ...def, currency: res.meta.currency ?? null, history: points }
    } catch {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
    }
  }
  return null
}

function decode(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'))
  return m ? decode(m[1]) : ''
}

async function fetchFeed(feed) {
  try {
    const res = await fetch(feed.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const xml = await res.text()
    const items = []
    for (const block of xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []) {
      const title = tag(block, 'title')
      const link = tag(block, 'link') || tag(block, 'guid')
      const date = new Date(tag(block, 'pubDate') || tag(block, 'dc:date'))
      if (!title || !/^https?:\/\//.test(link) || Number.isNaN(date.getTime())) continue
      items.push({ t: title.slice(0, 240), u: link, d: date.toISOString(), s: feed.id })
    }
    return items.sort((a, b) => b.d.localeCompare(a.d)).slice(0, PER_FEED)
  } catch (e) {
    console.warn(`Feed ${feed.name} übersprungen (${e.message})`)
    return []
  }
}

console.log('Hole Indizes/Makro ...')
const results = await Promise.all(SERIES.map(fetchSeries))
const series = results.filter(Boolean)
for (const d of SERIES) if (!series.find((s) => s.symbol === d.symbol)) console.warn(`Keine Daten für ${d.symbol}`)
console.log(`  ${series.length}/${SERIES.length} Serien`)

console.log('Hole Schlagzeilen ...')
// Dieselbe Meldung kommt teils über mehrere Feeds (z. B. CNBC Top + CNBC Wirtschaft): nach Link entdoppeln
const seen = new Set()
const news = (await Promise.all(FEEDS.map(fetchFeed)))
  .flat()
  .sort((a, b) => b.d.localeCompare(a.d))
  .filter((n) => !seen.has(n.u) && seen.add(n.u))
console.log(`  ${news.length} Schlagzeilen aus ${new Set(news.map((n) => n.s)).size}/${FEEDS.length} Quellen`)

if (series.length < SERIES.length / 2) {
  console.error('Zu wenige Serien – market.json bleibt unverändert.')
  process.exit(1)
}

const outDir = path.join(root, 'public/data')
await mkdir(outDir, { recursive: true })
await writeFile(
  path.join(outDir, 'market.json'),
  JSON.stringify({
    fetchedAt: new Date().toISOString(),
    series,
    feeds: FEEDS.map(({ id, name }) => ({ id, name })),
    news,
  })
)
