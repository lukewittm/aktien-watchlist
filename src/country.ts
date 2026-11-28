// Land direkt aus dem Yahoo-Börsenkürzel ableiten (kein eigenes Datenfeld nötig).
// Deckt nur Suffixe ab, die im Universum tatsächlich vorkommen (s. curated.mjs/build-universe.mjs).
export const COUNTRY_BY_SUFFIX: Record<string, string> = {
  '.DE': 'Deutschland',
  '.PA': 'Frankreich',
  '.L': 'Großbritannien',
  '.AS': 'Niederlande',
  '.MC': 'Spanien',
  '.MI': 'Italien',
  '.BR': 'Belgien',
  '.HE': 'Finnland',
  '.ST': 'Schweden',
  '.SW': 'Schweiz',
  '.CO': 'Dänemark',
  '.OL': 'Norwegen',
  '.VI': 'Österreich',
  '.LS': 'Portugal',
  '.IR': 'Irland',
  // Deutsche Börsenplätze (Frankfurt, Hamburg, ...): Notierungsort, nicht zwingend Firmensitz
  '.F': 'Deutschland',
  '.HM': 'Deutschland',
  '.MU': 'Deutschland',
  '.SG': 'Deutschland',
  '.DU': 'Deutschland',
  '.BE': 'Deutschland',
  '.HA': 'Deutschland',
  '.T': 'Japan',
  '.KS': 'Südkorea',
  '.TW': 'Taiwan',
  '.HK': 'Hongkong/China',
  '.NS': 'Indien',
  '.SA': 'Brasilien',
  '.WA': 'Polen',
  '.AT': 'Griechenland',
  '.BK': 'Thailand',
  '.IS': 'Türkei',
}

export function countryOf(ticker: string): string {
  const m = ticker.match(/\.[A-Z]+$/)
  return (m && COUNTRY_BY_SUFFIX[m[0]]) || 'USA'
}

// Kurzkürzel fürs Tabellen-Layout (Text statt Flaggen-Emoji, da Emoji-Flaggen z.B. auf
// Windows oft nur als Buchstaben-Code statt Grafik dargestellt werden).
export const COUNTRY_CODE_BY_SUFFIX: Record<string, string> = {
  '.DE': 'DE', '.PA': 'FR', '.L': 'GB', '.AS': 'NL', '.MC': 'ES', '.MI': 'IT',
  '.BR': 'BE', '.HE': 'FI', '.ST': 'SE', '.SW': 'CH', '.CO': 'DK', '.OL': 'NO',
  '.VI': 'AT', '.LS': 'PT', '.IR': 'IE', '.F': 'DE', '.HM': 'DE', '.MU': 'DE', '.SG': 'DE', '.DU': 'DE', '.BE': 'DE', '.HA': 'DE', '.T': 'JP', '.KS': 'KR', '.TW': 'TW', '.HK': 'HK',
  '.NS': 'IN', '.SA': 'BR', '.WA': 'PL', '.AT': 'GR', '.BK': 'TH', '.IS': 'TR',
}

export function countryCodeOf(ticker: string): string {
  const m = ticker.match(/\.[A-Z]+$/)
  return (m && COUNTRY_CODE_BY_SUFFIX[m[0]]) || 'US'
}

// Länder mit strukturell hoher Inlandsinflation: ein Teil der Landeswährungs-Kursgewinne
// gleicht dort nur Kaufkraftverlust aus, statt echte fundamentale Wertsteigerung zu sein.
// In EUR umgerechnet (wie hier überall) bleibt die Rendite für dich real – der Hinweis
// beugt nur Fehlinterpretation der auffällig hohen Prozentzahlen vor.
export const HIGH_INFLATION_COUNTRY_CODES = new Set(['TR'])
