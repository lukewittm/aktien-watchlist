// Verschlüsselt data/depot.private.json (nur lokal, nicht im Repo) mit einem Code zu
// public/data/depot.enc.json. Nur diese verschlüsselte Datei wird veröffentlicht.
//
//   DEPOT_PIN=… npm run depot      (oder ohne Variable: der Code wird abgefragt)
//
// Verfahren: PBKDF2-SHA256 (600 000 Runden) -> AES-256-GCM. Die Parameter müssen zu src/depot.ts passen.
// Hinweis: Bei einem kurzen Code (z. B. 4 Ziffern) schützt das nur gegen Neugierige, nicht gegen
// jemanden, der die Datei gezielt offline durchprobiert.
import { readFile, writeFile } from 'node:fs/promises'
import { webcrypto as crypto } from 'node:crypto'
import { createInterface } from 'node:readline/promises'

const ITER = 600_000
let pin = process.env.DEPOT_PIN
if (!pin) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  pin = await rl.question('Code für das Depot: ')
  rl.close()
}
if (!pin) throw new Error('kein Code angegeben')

const plain = await readFile(new URL('../data/depot.private.json', import.meta.url), 'utf8')
JSON.parse(plain) // nur prüfen, dass es gültiges JSON ist

const salt = crypto.getRandomValues(new Uint8Array(16))
const iv = crypto.getRandomValues(new Uint8Array(12))
const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)))
const b64 = (u8) => Buffer.from(u8).toString('base64')
await writeFile(new URL('../public/data/depot.enc.json', import.meta.url), JSON.stringify({ v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }) + '\n')
console.log('public/data/depot.enc.json geschrieben')
