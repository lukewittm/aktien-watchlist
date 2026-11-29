// Gemeinsame Verschlüsselung für Depot-Dateien (muss zu src/depot.ts passen):
// PBKDF2-SHA256 (600 000 Runden) -> AES-256-GCM.
import { webcrypto as crypto } from 'node:crypto'

const ITER = 600_000
const b64 = (u8) => Buffer.from(u8).toString('base64')
const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'))

async function deriveKey(pin, salt, iter, usage) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [usage])
}

/** Beliebiges JSON-Objekt verschlüsseln -> Datei-Objekt {v, iter, salt, iv, ct} */
export async function encryptJson(pin, value) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(pin, salt, ITER, 'encrypt')
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))))
  return { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }
}

/** Datei-Objekt entschlüsseln; wirft bei falschem Code */
export async function decryptJson(pin, file) {
  const key = await deriveKey(pin, unb64(file.salt), file.iter, 'decrypt')
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.ct))
  return JSON.parse(new TextDecoder().decode(plain))
}
