// Verschlüsselt data/depot.private.json (nur lokal, nicht im Repo) mit einem Code zu
// public/data/depot.enc.json. Nur diese verschlüsselte Datei wird veröffentlicht.
//
//   DEPOT_PIN=… npm run depot      (oder ohne Variable: der Code wird abgefragt)
//
// Hinweis: Bei einem kurzen Code (z. B. 4 Ziffern) schützt das nur gegen Neugierige, nicht gegen
// jemanden, der die Datei gezielt offline durchprobiert.
import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { encryptJson } from './depot-crypto.mjs'

let pin = process.env.DEPOT_PIN
if (!pin) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  pin = await rl.question('Code für das Depot: ')
  rl.close()
}
if (!pin) throw new Error('kein Code angegeben')

const plain = JSON.parse(await readFile(new URL('../data/depot.private.json', import.meta.url), 'utf8'))
await writeFile(new URL('../public/data/depot.enc.json', import.meta.url), JSON.stringify(await encryptJson(pin, plain)) + '\n')
console.log('public/data/depot.enc.json geschrieben')
