// Unternehmens-Hintergrund + Kennzahlen für die Detailansicht (public/data/fundamentals.json,
// wöchentlich erzeugt von scripts/fetch-fundamentals.mjs). Wird erst beim ersten Öffnen einer
// Detailansicht geladen, damit die Haupttabelle nicht langsamer wird.
export interface Fundamentals {
  /** Beschreibung (englisch, auf ~700 Zeichen gekürzt) */
  d?: string
  /** Branche (Yahoo, englisch) */
  i?: string
  /** Mitarbeiter */
  e?: number
  /** Website */
  w?: string
  /** Umsatz (TTM, in c) */
  r?: number
  /** Umsatzwachstum (Anteil, 0.12 = 12 %) */
  g?: number
  /** operative Marge */
  om?: number
  /** Gewinnmarge */
  pm?: number
  /** Verschuldung: Debt/Equity in % */
  de?: number
  /** Free Cashflow (in c) */
  f?: number
  /** Währung der Geschäftszahlen */
  c?: string
  /** nächster Berichtstermin (ISO-Datum) */
  n?: string
}

interface FundamentalsFile {
  fetchedAt: string
  stocks: Record<string, Fundamentals>
}

let cache: Promise<FundamentalsFile | null> | null = null

/** Lädt die Datei einmal pro Seitenaufruf; fehlt sie (z. B. lokal nie erzeugt), gibt es null. */
export function loadFundamentals(): Promise<FundamentalsFile | null> {
  cache ??= fetch(`${import.meta.env.BASE_URL}data/fundamentals.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<FundamentalsFile>) : null))
    .catch(() => null)
  return cache
}
