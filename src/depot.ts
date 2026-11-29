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

/** Entschlüsselt das Depot. Wirft WrongPinError bei falschem Code. */
export async function decryptDepot(pin: string): Promise<Position[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/depot.enc.json`, { cache: 'no-cache' })
  if (!res.ok) throw new Error('Depot-Datei nicht gefunden')
  const f = (await res.json()) as EncFile
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64(f.salt) as BufferSource, iterations: f.iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  )
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) as BufferSource }, key, unb64(f.ct) as BufferSource)
  } catch {
    throw new WrongPinError('falscher Code')
  }
  const parsed = JSON.parse(new TextDecoder().decode(plain))
  return Array.isArray(parsed.positions) ? parsed.positions : []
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
