// Das Depot liegt nur verschlüsselt im Repo (public/data/depot.enc.json, erzeugt mit
// scripts/depot-encrypt.mjs). Entschlüsselt wird erst im Browser nach Eingabe des Codes.

export interface Position {
  ticker: string
  shares: number
  /** Kaufkurs je Stück in Euro */
  buyPrice: number
}

interface EncFile {
  v: number
  iter: number
  salt: string
  iv: string
  ct: string
}

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export class WrongPinError extends Error {}

/** Lädt und entschlüsselt eine verschlüsselte Datei aus data/. Null, wenn die Datei fehlt; WrongPinError bei falschem Code. */
export async function decryptFile<T>(pin: string, name: string): Promise<T | null> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${name}`, { cache: 'no-cache' })
  if (!res.ok) return null
  const f = (await res.json()) as EncFile
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(f.salt) as BufferSource, iterations: f.iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  )
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) as BufferSource }, key, unb64(f.ct) as BufferSource)
    return JSON.parse(new TextDecoder().decode(plain)) as T
  } catch {
    throw new WrongPinError('falscher Code')
  }
}

/** Entschlüsselt das Depot. Wirft WrongPinError bei falschem Code. */
export async function decryptDepot(pin: string): Promise<Position[]> {
  const parsed = await decryptFile<{ positions?: Position[] }>(pin, 'depot.enc.json')
  if (!parsed) throw new Error('Depot-Datei nicht gefunden')
  return Array.isArray(parsed.positions) ? parsed.positions : []
}

/** KI-Depotcheck (scripts/depot-brief.mjs); fehlt die Datei oder ist sie nicht lesbar, gibt es null. */
export interface DepotSignal {
  label: string
  tone: 'good' | 'warn' | 'bad' | 'neutral'
  text: string
}
export interface DepotPositionAnalysis {
  signale: DepotSignal[]
  einordnung: string
  dafuer: string[]
  dagegen: string[]
  beobachten: string
  frage: string
  news: { t: string; u: string; s: string }[]
}
export interface DepotAnalysis {
  generatedAt: string
  dataDate: string
  depot: { summary: string; klumpen: string[]; zusammenhaenge: string[] }
  positionen: Record<string, DepotPositionAnalysis>
  ideen: { ticker: string; name: string; sektor: string; perf6m: number | null; perf12m: number | null; warum: string }[]
}

export async function loadDepotAnalysis(pin: string): Promise<DepotAnalysis | null> {
  try {
    return await decryptFile<DepotAnalysis>(pin, 'depot-analysis.enc.json')
  } catch {
    return null
  }
}

const SESSION_KEY = 'depot-pin'

/** Code der aktuellen Sitzung bzw. des Geräts (wenn "merken" gewählt wurde) */
export function storedPin(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY)
  } catch {
    return null
  }
}

export function storePin(pin: string, remember: boolean) {
  try {
    sessionStorage.setItem(SESSION_KEY, pin)
    if (remember) localStorage.setItem(SESSION_KEY, pin)
  } catch {
    // Speicher nicht verfügbar: dann muss der Code bei jedem Besuch neu eingegeben werden
  }
}

export function clearPin() {
  try {
    sessionStorage.removeItem(SESSION_KEY)
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // nichts zu tun
  }
}
