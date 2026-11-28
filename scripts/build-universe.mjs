// Baut data/universe.json regelbasiert aus echten Index-Bestandslisten und
// validiert JEDEN Ticker gegen Yahoo Finance. Statt Ticker aus dem Gedächtnis
// zu tippen, werden pro Firma mehrere Kandidaten gesammelt (Heimatbörse,
// pytickersymbols, Yahoo-Suche), alle per Batch-Quote geprüft und der beste
// (richtige Börse/Währung, höchste Liquidität) ausgewählt. Nicht handelbare
// oder doppelte Werte fallen raus.
//
// Aufruf: npm run build:universe
// Quellen:
//   - S&P 500: datahub constituents.csv (Symbol + GICS-Sektor)
//   - Europa:  pytickersymbols stocks.yaml (nationale Indizes mit Yahoo-Tickern)
//   - Japan/EM/Ergänzungen/Must-haves: kuratierte, validierte Liste (curated.mjs)
import { writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createRequire } from 'node:module'
import YahooFinance from 'yahoo-finance2'

const require = createRequire(import.meta.url)
const yaml = require('js-yaml')
import { CURATED, MUST_HAVE, DELISTED, SECTOR_MAP, INDUSTRY_TO_SECTOR } from './curated.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const yf = new YahooFinance({ suppressNotices: ['yahooSurvey', 'ripHistorical'] })

const SP500_CSV = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv'
const PTS_YAML = 'https://raw.githubusercontent.com/portfolioplus/pytickersymbols/master/stocks.yaml'

// US-Erweiterung über den S&P 500 hinaus: komplette Nasdaq-/NYSE-Verzeichnisse (öffentliche
// "SymDir"-Dateien von Nasdaq Trader), grob gefiltert und dann per Marktkap-Schwelle auf
// Standardwerte eingegrenzt (siehe US_EXPANSION_MIN_MARKETCAP unten).
const NASDAQ_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt'
const OTHER_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt'
// 5 Mrd $ Schwelle: liefert ~750 zusätzliche solide Mid-/Large-Caps statt Kleinstwerte-Rauschen.
const US_EXPANSION_MIN_MARKETCAP = 5_000_000_000
const EXCLUDE_NAME_RE = /warrant|units?\b|rights?\b|preferred|depositary shares|acquisition corp|\betf\b|\betn\b|notes due|debentures|when issued|test stock/i

// Yahoo-eigene Sektor-Taxonomie (aus quoteSummary/assetProfile) -> unser Label. Nur für die
// US-Erweiterung nötig, weil die Batch-Quote (anders als die S&P-500-CSV) kein Sektorfeld liefert.
const YAHOO_SECTOR_MAP = {
  Technology: 'Technologie',
  'Financial Services': 'Finanzen',
  Healthcare: 'Gesundheit',
  'Consumer Cyclical': 'Konsum',
  'Consumer Defensive': 'Konsum',
  'Communication Services': 'Kommunikation',
  Industrials: 'Industrie',
  Energy: 'Energie',
  'Basic Materials': 'Rohstoffe',
  Utilities: 'Versorger',
  'Real Estate': 'Immobilien',
}

// STOXX Europe 600 (breiter europäischer Standardwerte-Index, ~600 Titel über 17 Länder) –
// öffentlich abrufbare Fondsbestände des iShares-ETF (DE0002635307), der den Index 1:1
// abbildet. Liefert für Europa deutlich mehr Tiefe als pytickersymbols (das dort komplett
// ausgeschöpft ist – DAX/MDAX/SDAX/TECDAX/FTSE100/CAC40+MidCC60/IBEX35/AEX/BEL20/
// OMX Stockholm+Helsinki/Switzerland20/EuroStoxx50 sind bereits alle eingebunden).
// Kein offizielles Datenset, sondern ein Fonds-Holdings-Export – kann sich ändern; bei
// Fehlschlag wird die Erweiterung übersprungen statt den ganzen Build abzubrechen.
const STOXX600_CSV = 'https://www.ishares.com/de/privatanleger/de/produkte/251931/ishares-stoxx-europe-600-ucits-etf-de-fund/1478358465952.ajax?fileType=csv&fileName=EXSA_holdings&dataType=fund'
// FTSE 250: UK-Mid-Caps unterhalb der FTSE-100-Titel (die schon über pytickersymbols drin
// sind) – explizit KEIN Small-Cap-Index, siehe minMarketCapByCcy weiter unten.
const FTSE250_CSV = 'https://www.ishares.com/de/privatanleger/de/produkte/251796/ishares-ftse-250-ucits-etf-fund/1478358465952.ajax?fileType=csv&fileName=MIDD_holdings&dataType=fund'

// "Standort" (Land, deutsche Bezeichnung wie im iShares-Export) -> Heimatbörsen-Suffix/Währung
const STOXX_COUNTRY_SUFFIX = {
  'Vereinigtes Königreich': { suffix: '.L', ccy: 'GBP' },
  Frankreich: { suffix: '.PA', ccy: 'EUR' },
  Deutschland: { suffix: '.DE', ccy: 'EUR' },
  Schweiz: { suffix: '.SW', ccy: 'CHF' },
  Schweden: { suffix: '.ST', ccy: 'SEK' },
  Italien: { suffix: '.MI', ccy: 'EUR' },
  Niederlande: { suffix: '.AS', ccy: 'EUR' },
  Spanien: { suffix: '.MC', ccy: 'EUR' },
  Norwegen: { suffix: '.OL', ccy: 'NOK' },
  Dänemark: { suffix: '.CO', ccy: 'DKK' },
  Finnland: { suffix: '.HE', ccy: 'EUR' },
  Polen: { suffix: '.WA', ccy: 'PLN' },
  Belgien: { suffix: '.BR', ccy: 'EUR' },
  Österreich: { suffix: '.VI', ccy: 'EUR' },
  Irland: { suffix: '.IR', ccy: 'EUR' },
  Portugal: { suffix: '.LS', ccy: 'EUR' },
}

// Mindest-Marktkap (in Landeswährung, grobe FX-Näherung) für STOXX-600-Kandidaten – der
// Index mischt laut Konstruktionsmethodik bewusst Large/Mid/Small Caps (je ~200 Titel);
// ohne diese Schwelle würden auch die ~200 kleinsten (echte Small Caps) durchrutschen.
const STOXX_MIN_MARKETCAP_LOCAL = {
  EUR: 2e9, GBP: 1.7e9, CHF: 1.9e9, SEK: 20e9, NOK: 20e9, DKK: 14e9, PLN: 8e9,
}

// "Sektor" aus dem iShares-Export (deutsch, grobe GICS-ähnliche Klassifikation) -> unser Label
const STOXX_SECTOR_MAP = {
  Industrie: 'Industrie',
  Finanzwesen: 'Finanzen',
  'Zyklische Konsumgüter': 'Konsum',
  Materialien: 'Rohstoffe',
  Gesundheitsversorgung: 'Gesundheit',
  'Nichtzyklische Konsumgüter': 'Konsum',
  IT: 'Technologie',
  Versorger: 'Versorger',
  Kommunikation: 'Kommunikation',
  Immobilien: 'Immobilien',
  Energie: 'Energie',
}

// Grobe Title-Case-Aufbereitung der Fonds-Namen (im Export komplett großgeschrieben, z.B.
// "SIEMENS AG"), mit Rückausnahmen für bekannte Akronyme/Rechtsformen. Kein Anspruch auf
// Perfektion – bei Dubletten mit besser geschriebenen pytickersymbols-/curated-Namen
// gewinnt ohnehin meist der andere Kandidat über den Score.
const NAME_CASE_EXCEPTIONS = [
  'AG', 'SE', 'NV', 'PLC', 'SA', 'ASA', 'AB', 'OYJ', 'ASML', 'BASF', 'UBS', 'BBVA', 'ABN',
  'ING', 'DSM', 'HSBC', 'BP', 'AXA', 'BNP', 'BMW', 'RWE', 'EON', 'SAP', 'STMicroelectronics',
  'DHL', 'LVMH', 'SGS', 'DNB', 'KBC', 'CRH', 'GSK', 'BAE', 'ITV', 'WPP', 'NN',
]
function titleCaseName(raw) {
  const cased = raw
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
  return NAME_CASE_EXCEPTIONS.reduce(
    (s, up) => s.replace(new RegExp(`\\b${up}\\b`, 'gi'), up),
    cased
  )
}

// Europäische Indizes aus pytickersymbols, deren Union wir als EU-Universum nehmen
const EU_INDICES = new Set([
  'DAX', 'MDAX', 'SDAX', 'TECDAX',
  'FTSE 100', 'CAC 40', 'CAC Mid 60', 'IBEX 35', 'AEX', 'BEL 20',
  'OMX Stockholm 30', 'OMX Helsinki 25', 'Switzerland 20', 'EURO STOXX 50',
])

// Land -> { suffix der Heimatbörse, erwartete Notierungswährung }
const COUNTRY = {
  Germany: { suffix: '.DE', ccy: 'EUR' },
  France: { suffix: '.PA', ccy: 'EUR' },
  'United Kingdom': { suffix: '.L', ccy: 'GBP' },
  Netherlands: { suffix: '.AS', ccy: 'EUR' },
  Spain: { suffix: '.MC', ccy: 'EUR' },
  Italy: { suffix: '.MI', ccy: 'EUR' },
  Belgium: { suffix: '.BR', ccy: 'EUR' },
  Finland: { suffix: '.HE', ccy: 'EUR' },
  Sweden: { suffix: '.ST', ccy: 'SEK' },
  Switzerland: { suffix: '.SW', ccy: 'CHF' },
  Denmark: { suffix: '.CO', ccy: 'DKK' },
  Norway: { suffix: '.OL', ccy: 'NOK' },
  Austria: { suffix: '.VI', ccy: 'EUR' },
  Ireland: { suffix: '.L', ccy: 'EUR' },
  Portugal: { suffix: '.LS', ccy: 'EUR' },
}

async function getText(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return res.text()
}

// Minimaler CSV-Parser (RFC-4180-genug für die datahub-Datei)
function parseCsv(text) {
  const rows = []
  let row = [], field = '', inQ = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') inQ = false
      else field += c
    } else if (c === '"') inQ = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (field !== '' || row.length) { row.push(field); rows.push(row); row = []; field = '' }
      if (c === '\r' && text[i + 1] === '\n') i++
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

function mapSector(industries) {
  for (const ind of industries ?? []) {
    for (const [needle, sector] of Object.entries(INDUSTRY_TO_SECTOR)) {
      if (ind.toLowerCase().includes(needle)) return sector
    }
  }
  return 'Sonstige'
}

async function batchQuote(symbols) {
  const bySymbol = {}
  const uniq = [...new Set(symbols)].filter(Boolean)
  for (let i = 0; i < uniq.length; i += 50) {
    const chunk = uniq.slice(i, i + 50)
    try {
      const quotes = await yf.quote(chunk)
      for (const q of quotes) bySymbol[q.symbol] = q
    } catch {
      // einzeln nachfassen, falls ein Symbol im Batch den ganzen Call kippt
      for (const s of chunk) {
        try { const q = await yf.quote(s); if (q) bySymbol[q.symbol] = q } catch { /* ignore */ }
      }
    }
  }
  return bySymbol
}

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function searchCandidates(name) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await yf.search(name, { quotesCount: 8, newsCount: 0 })
      return (r.quotes ?? []).filter((q) => q.quoteType === 'EQUITY' && q.symbol).map((q) => q.symbol)
    } catch {
      await sleep(1200 * (attempt + 1)) // gegen Yahoo-Rate-Limit
    }
  }
  return []
}

// Sekundär-/Regionalbörsen und OTC, die wir gegenüber der Heimatbörse abwerten
const SECONDARY_SUFFIX = new Set(['.F', '.MU', '.SG', '.DU', '.HM', '.BE', '.HA'])
const suffixOf = (sym) => (sym.match(/\.[A-Z]+$/) || [''])[0]

// Erlaubte Börsen je Region – verhindert Fehltreffer (z. B. "Atlas Copco" -> US-Ticker ATLC)
const EU_EXCHANGES = new Set(['.DE', '.PA', '.L', '.AS', '.MC', '.MI', '.BR', '.HE', '.ST', '.SW', '.CO', '.OL', '.VI', '.LS', '.IR', '.AT', '.F', '.MU', '.SG', '.DU', '.HM', '.BE', '.HA'])
const EM_EXCHANGES = new Set(['.KS', '.KQ', '.TW', '.TWO', '.HK', '.NS', '.BO', '.SA', '.WA', '.AT', '.BK', '.IS'])
function acceptForRegion(region, sym) {
  const suf = suffixOf(sym)
  if (region === 'US') return suf === '' // bare Symbol (inkl. BRK-B)
  if (region === 'JP') return suf === '.T'
  if (region === 'EM') return EM_EXCHANGES.has(suf)
  if (region === 'EU') return EU_EXCHANGES.has(suf)
  return false
}

// Wählt aus mehreren Quote-Treffern den besten Primärlisting-Ticker.
// Rückgabe { q, score } – score dient auch dem späteren Dedup über den Firmennamen.
function pickBest(cands, quotes, region, expectCcy, expectSuffix) {
  // marketCap ist bei genau einem Kandidaten (kuratierte Einträge mit fixem Ticker) nur
  // "nice to have" fürs Scoring, keine Voraussetzung – ohne Konkurrenz gibt es nichts zu
  // disambiguieren. Bei mehreren Kandidaten (S&P 500 / pytickersymbols-Suche) bleibt
  // marketCap Pflicht, weil es dort das Primärlisting von Zweitnotizen unterscheidet.
  // Grund: einzelne Ticker (z.B. RBI.VI, S92.DE) liefern bei Yahoo dauerhaft kein
  // marketCap-Feld, obwohl Kurs/Währung valide sind – ohne diese Lockerung fallen sie
  // trotz echter Handelbarkeit komplett aus dem Universum.
  const requireMarketCap = cands.length > 1
  const scored = cands
    .map((sym) => quotes[sym])
    .filter((q) => q && q.regularMarketPrice != null && (q.marketCap || !requireMarketCap) && acceptForRegion(region, q.symbol))
    .map((q) => {
      const suf = suffixOf(q.symbol)
      const ccy = q.currency === 'GBp' ? 'GBP' : q.currency
      let score = q.marketCap ? Math.log10(q.marketCap) * 10 : 0 // Primärlisting hat i.d.R. höchste Marktkap
      if (expectSuffix && suf === expectSuffix) score += 5000 // exakte Heimatbörse
      else if (!expectSuffix && !suf) score += 5000 // US-Primärlisting (kein Suffix)
      if (expectCcy && ccy === expectCcy) score += 1000
      if (SECONDARY_SUFFIX.has(suf)) score -= 4000 // Frankfurt-Zweitnotiz etc.
      return { q, score }
    })
    .sort((a, b) => b.score - a.score)
  return scored[0] ?? null
}

// Firmenname für Dedup normalisieren (Rechtsformen/Sonderzeichen entfernen)
function normName(name) {
  return name
    .toLowerCase()
    // Punktierte Rechtsformen ("S.A.", "N.V.", "S.p.A.") vorab zusammenziehen, damit sie unten greifen
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
    .replace(/\.(?=\s|$)/g, '')
    .replace(/\b(inc|corp|corporation|co|ltd|plc|ag|se|sa|nv|spa|oyj|asa|group|holding|holdings|the|class [a-z]|reg|shs)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
}

async function main() {
  console.log('Lade Quellen ...')
  const [sp500Csv, ptsYaml] = await Promise.all([getText(SP500_CSV), getText(PTS_YAML)])

  // --- Kandidaten sammeln -------------------------------------------------
  // Jeder Kandidat: { key(dedup), name, region, sector, candidateTickers[], expectCcy }
  const candidates = []
  const seenKey = new Set()
  function addCandidate(cand) {
    if (seenKey.has(cand.key)) return
    seenKey.add(cand.key)
    candidates.push(cand)
  }

  // US: S&P 500
  const rows = parseCsv(sp500Csv)
  const header = rows[0].map((h) => h.trim())
  const iSym = header.indexOf('Symbol')
  const iName = header.indexOf('Security')
  const iSec = header.findIndex((h) => /GICS Sector/i.test(h))
  for (const r of rows.slice(1)) {
    const sym = (r[iSym] || '').trim().replace(/\./g, '-') // BRK.B -> BRK-B
    if (!sym) continue
    addCandidate({
      key: 'US:' + sym,
      name: (r[iName] || sym).trim(),
      region: 'US',
      sector: SECTOR_MAP[(r[iSec] || '').trim()] ?? 'Sonstige',
      candidateTickers: [sym],
      expectCcy: 'USD',
      expectSuffix: '',
    })
  }

  // US-Erweiterung über den S&P 500 hinaus: komplette Nasdaq-/NYSE-Verzeichnisse, grob auf
  // Standardaktien gefiltert (keine ETFs/SPACs/Warrants/Rechte/Vorzugsaktien), dann per
  // Marktkap-Schwelle eingegrenzt. Sektor kommt hier NICHT aus der Batch-Quote (liefert kein
  // sector-Feld), sondern per einzelnem quoteSummary-Call nur für die Überlebenden – hält die
  // Laufzeit im Rahmen (~750 statt ~4750 Einzelabfragen). Fehlschlag bricht den Build nicht ab.
  try {
    const sp500Set = new Set(rows.slice(1).map((r) => (r[iSym] || '').trim().replace(/\./g, '-')))
    const [nasdaqTxt, otherTxt] = await Promise.all([getText(NASDAQ_LISTED_URL), getText(OTHER_LISTED_URL)])
    const usCandidates = new Map() // symbol -> name
    for (const line of nasdaqTxt.trim().split('\n').slice(1)) {
      const [symbol, name, , testIssue, , , etf] = line.split('|')
      if (!symbol || testIssue === 'Y' || etf === 'Y') continue
      if (!/^[A-Z]{1,5}$/.test(symbol) || EXCLUDE_NAME_RE.test(name)) continue
      if (sp500Set.has(symbol)) continue
      usCandidates.set(symbol, name.trim())
    }
    for (const line of otherTxt.trim().split('\n').slice(1)) {
      const [symbol, name, , , etf, , testIssue] = line.split('|')
      if (!symbol || testIssue === 'Y' || etf === 'Y') continue
      if (!/^[A-Z]{1,5}$/.test(symbol) || EXCLUDE_NAME_RE.test(name)) continue
      if (sp500Set.has(symbol)) continue
      usCandidates.set(symbol, name.trim())
    }
    console.log(`US-Erweiterung: ${usCandidates.size} Kandidaten (ohne S&P 500), prüfe Marktkap ...`)

    const symbols = [...usCandidates.keys()]
    const usQuotes = await batchQuote(symbols)
    const survivors = symbols.filter((s) => {
      const q = usQuotes[s]
      return q && q.quoteType === 'EQUITY' && q.marketCap >= US_EXPANSION_MIN_MARKETCAP && q.regularMarketPrice != null
    })
    console.log(`  ${survivors.length} Aktien >= $${US_EXPANSION_MIN_MARKETCAP / 1e9} Mrd Marktkap. Hole Sektoren ...`)

    const sectors = {}
    await mapLimit(survivors, 8, async (sym) => {
      try {
        const r = await yf.quoteSummary(sym, { modules: ['assetProfile'] })
        sectors[sym] = YAHOO_SECTOR_MAP[r.assetProfile?.sector] ?? 'Sonstige'
      } catch {
        sectors[sym] = 'Sonstige'
      }
    })

    for (const sym of survivors) {
      addCandidate({
        key: 'US:' + sym,
        name: usCandidates.get(sym) ?? sym,
        region: 'US',
        sector: sectors[sym] ?? 'Sonstige',
        candidateTickers: [sym],
        expectCcy: 'USD',
        expectSuffix: '',
      })
    }
    console.log(`US-Erweiterung: ${survivors.length} Kandidaten hinzugefügt.`)
  } catch (e) {
    console.warn(`US-Erweiterung übersprungen (${e.message})`)
  }

  // Europa: pytickersymbols
  const pts = yaml.load(ptsYaml)
  for (const c of pts.companies) {
    if (!(c.indices ?? []).some((i) => EU_INDICES.has(i))) continue
    const country = COUNTRY[c.country]
    if (!country) continue
    const ptsYahoo = (c.symbols ?? []).map((s) => s.yahoo).filter(Boolean)
    const constructed = c.symbol ? c.symbol + country.suffix : null
    addCandidate({
      key: 'EU:' + (c.metadata?.isin || c.name),
      name: c.name,
      region: 'EU',
      sector: mapSector(c.industries),
      candidateTickers: [constructed, ...ptsYahoo].filter(Boolean),
      expectCcy: country.ccy,
      expectSuffix: country.suffix,
      searchName: c.name,
      searchCountry: c.country,
    })
  }

  // Europa: iShares-Fondsbestände als zusätzliche Quellen für Tiefe, die pytickersymbols
  // nicht bietet (das ist mit den dort genutzten Indizes bereits komplett ausgeschöpft).
  // Fehlschlag einer einzelnen Quelle (Format-/URL-Änderung bei iShares) bricht den Build
  // nicht ab, sondern überspringt nur diese Erweiterung.
  async function addIsharesHoldings({ label, url, keyPrefix, minMarketCapByCcy }) {
    try {
      const csv = await getText(url)
      const rows = parseCsv(csv)
      const header = rows[2].map((h) => h.trim())
      const iTicker = header.indexOf('Emittententicker')
      const iName = header.indexOf('Name')
      const iSector = header.indexOf('Sektor')
      const iAssetClass = header.indexOf('Anlageklasse')
      const iCountry = header.indexOf('Standort')
      let added = 0
      for (const r of rows.slice(3)) {
        if ((r[iAssetClass] || '').trim() !== 'Aktien') continue
        const country = STOXX_COUNTRY_SUFFIX[(r[iCountry] || '').trim()]
        if (!country) continue
        const rawTicker = (r[iTicker] || '').trim().replace(/\s+/g, '')
        const name = (r[iName] || '').trim()
        if (!rawTicker || !name) continue
        const sector = STOXX_SECTOR_MAP[(r[iSector] || '').replace(/\s+$/, '').trim()] ?? 'Sonstige'
        addCandidate({
          key: `EU:${keyPrefix}:` + rawTicker,
          name: titleCaseName(name),
          region: 'EU',
          sector,
          candidateTickers: [rawTicker + country.suffix],
          expectCcy: country.ccy,
          expectSuffix: country.suffix,
          minMarketCap: minMarketCapByCcy[country.ccy],
          searchName: name,
          searchCountry: (r[iCountry] || '').trim(),
        })
        added++
      }
      console.log(`${label}: ${added} Kandidaten hinzugefügt.`)
    } catch (e) {
      console.warn(`${label} übersprungen (${e.message})`)
    }
  }

  await addIsharesHoldings({
    label: 'STOXX Europe 600',
    url: STOXX600_CSV,
    keyPrefix: 'stoxx600',
    minMarketCapByCcy: STOXX_MIN_MARKETCAP_LOCAL,
  })
  await addIsharesHoldings({
    label: 'FTSE 250 (UK Mid Caps)',
    url: FTSE250_CSV,
    keyPrefix: 'ftse250',
    // Eigene, niedrigere Schwelle als STOXX 600: FTSE 250 ist per Konstruktion ein
    // Mid-Cap-Index (Titel unterhalb der FTSE-100-Großkonzerne, keine Small Caps) –
    // 500 Mio GBP schließt trotzdem den untersten Rand des Index sicher aus.
    minMarketCapByCcy: { GBP: 500e6 },
  })

  // Kuratiert: Japan, EM, EU-Lücken (Italien/Dänemark/Norwegen etc.), Must-haves
  for (const c of [...CURATED, ...MUST_HAVE]) {
    addCandidate({
      key: c.region + ':' + c.ticker,
      name: c.name,
      region: c.region,
      sector: c.sector,
      candidateTickers: [c.ticker],
      expectCcy: c.ccy ?? null,
      expectSuffix: suffixOf(c.ticker),
      fixedTicker: c.ticker,
      de: c.de ?? null, // geprüfter deutscher Handelsplatz-Ticker (Kauf-Hinweis)
    })
  }

  console.log(`Kandidaten: ${candidates.length} Firmen. Validiere gegen Yahoo ...`)

  // --- Runde 1: alle bekannten Kandidaten-Ticker batch-quoten -------------
  const allTickers = candidates.flatMap((c) => c.candidateTickers)
  const quotes = await batchQuote(allTickers)

  // --- Auflösen + Runde 2 (Yahoo-Suche für Ungelöste) --------------------
  // Small-Cap-Sperre für Kandidaten mit minMarketCap (aktuell: STOXX-600-Erweiterung)
  const passesMinMarketCap = (c, q) => !c.minMarketCap || (q.marketCap ?? 0) >= c.minMarketCap

  const resolved = []
  const improveEU = [] // EU: ungelöst ODER nur auf Zweitnotiz gelöst -> Suche nachschieben
  for (const c of candidates) {
    const best = pickBest(c.candidateTickers, quotes, c.region, c.expectCcy, c.expectSuffix)
    const isHome = best && suffixOf(best.q.symbol) === c.expectSuffix
    if (best && passesMinMarketCap(c, best.q)) resolved.push({ c, q: best.q, score: best.score })
    // Wenn keine echte Heimatnotiz gefunden wurde, per Suche versuchen zu verbessern
    if (c.searchName && !isHome) improveEU.push({ c, current: best })
  }

  console.log(`Runde 1: ${resolved.length} gelöst, ${improveEU.length} EU per Suche nachbessern ...`)
  let searched = 0
  for (const { c, current } of improveEU) {
    const found = await searchCandidates(c.searchName)
    await sleep(120) // Suche etwas entzerren, um Rate-Limits zu vermeiden
    if (found.length) {
      const q2 = await batchQuote(found)
      const best = pickBest([...found, ...c.candidateTickers], { ...quotes, ...q2 }, c.region, c.expectCcy, c.expectSuffix)
      if (best && (!current || best.score > current.score) && passesMinMarketCap(c, best.q)) {
        if (current) {
          // vorherige (schwache) Auflösung ersetzen
          const idx = resolved.findIndex((r) => r.c === c)
          if (idx >= 0) resolved.splice(idx, 1)
        }
        resolved.push({ c, q: best.q, score: best.score })
      }
    }
    if (++searched % 40 === 0) console.log(`  Suche ${searched}/${improveEU.length}`)
  }

  // --- Dedup: pro Ticker und pro Firmenname den bestbewerteten behalten ---
  const bestByTicker = new Map()
  const bestByName = new Map()
  for (const r of resolved) {
    const t = r.q.symbol
    if (!bestByTicker.has(t) || r.score > bestByTicker.get(t).score) bestByTicker.set(t, r)
  }
  for (const r of bestByTicker.values()) {
    const nk = r.c.region + '|' + normName(r.c.name)
    if (!bestByName.has(nk) || r.score > bestByName.get(nk).score) bestByName.set(nk, r)
  }

  // EM stammen ausschließlich aus der kuratierten, in DE handelbaren Liste (curated.mjs);
  // exotische Titel sind dort bereits weggelassen. deTicker = geprüfter dt. Kauf-Ticker.
  const delistedTickers = new Set(DELISTED.map((d) => d.ticker))
  const stocks = [...bestByName.values()]
    .filter((r) => !delistedTickers.has(r.q.symbol))
    .map(({ c, q }) => ({
      ticker: q.symbol,
      name: c.name,
      region: c.region,
      sector: c.sector,
      ...(c.de ? { deTicker: c.de } : {}),
    }))
    .sort((a, b) => (a.region + a.name).localeCompare(b.region + b.name, 'de'))

  const byRegion = {}
  for (const s of stocks) byRegion[s.region] = (byRegion[s.region] || 0) + 1

  await mkdir(path.join(root, 'data'), { recursive: true })
  await writeFile(
    path.join(root, 'data/universe.json'),
    JSON.stringify(
      {
        comment:
          'Regelbasiert aus S&P 500 (datahub) + europäischen Indizes (pytickersymbols) + kuratierten JP/EM/Must-haves. Jeder Ticker gegen Yahoo validiert. Neu erzeugen: npm run build:universe',
        builtAt: new Date().toISOString(),
        stocks,
      },
      null,
      1
    )
  )

  console.log(`\nFertig: ${stocks.length} Ticker -> data/universe.json`)
  console.log('Nach Region:', byRegion)
  // Must-have-Kontrolle
  const finalTickers = new Set(stocks.map((s) => s.ticker))
  const missing = MUST_HAVE.filter((m) => !finalTickers.has(m.ticker)).map((m) => `${m.name} (${m.ticker})`)
  console.log(missing.length ? `Fehlende Must-haves: ${missing.join(', ')}` : 'Alle Must-haves enthalten. ✓')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
