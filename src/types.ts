export type Region = 'EU' | 'US' | 'JP' | 'EM'

export interface Stock {
  ticker: string
  name: string
  region: Region
  sector: string
  /** geprüfter deutscher Handelsplatz-Ticker (Kauf-Hinweis), wo vorhanden */
  deTicker?: string
  /** 'etc': Zusatzwert nur fürs Depot (Rohstoff-ETC), keine Firma – ohne Marktkap/Kennzahlen */
  kind?: 'etc'
  /** immer 'EUR' – alle Kurse/Performance sind nach EUR umgerechnet */
  currency: string | null
  /** Notierungswährung der Heimatbörse (Referenz) */
  localCcy: string
  /** Kurs in Heimatwährung (Referenz) */
  localPrice: number
  price: number
  marketCapEUR: number | null
  perf3m: number | null
  perf6m: number | null
  perf12m: number | null
  high52w: number | null
  low52w: number | null
  peTrailing: number | null
  peForward: number | null
  divYieldPct: number | null
  avgVolume3m: number | null
  /** Abstand zur 200-/50-Tage-Linie in % */
  pctVs200d: number | null
  pctVs50d: number | null
  /** [ISO-Datum, Schlusskurs] pro Handelstag, ca. 13 Monate */
  history: [string, number][]
}

export interface Benchmark {
  ticker: string
  name: string
  /** 'world': globale Vergleichsindizes (MSCI World/EM, S&P 500), standardmäßig ausgeblendet
   *  (siehe "Welt-Indizes anzeigen"-Filter). 'country': für künftige Länder-Indizes reserviert,
   *  aktuell liefert fetch-prices.mjs nur 'world'. */
  group: 'world' | 'country'
  perf3m: number | null
  perf6m: number | null
  history: [string, number][]
}

export interface PricesFile {
  fetchedAt: string
  stockCount: number
  failedTickers: string[]
  benchmarks: Benchmark[]
  stocks: Stock[]
  /** Zusatzwerte nur fürs Depot (siehe data/extras.json), nie in Listen/Rankings verwenden */
  extras: Stock[]
}
