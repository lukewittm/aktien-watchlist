// Faktencheck für die KI-Texte: Jede Zahl, die im Text mit Einheit (%, Punkte, Dollar, €, ...)
// oder mit Dezimal-/Tausendertrennzeichen steht, muss in den Eingabedaten oder in einer der
// Schlagzeilen vorkommen (mit kleiner Rundungstoleranz). Erfundene oder falsch übertragene
// Zahlen werden so erkannt und der betreffende Satz bzw. das Highlight verworfen.

// Deutsche Zahlenform: 1.234,5 / 1234,5 / 12 (Vorzeichen optional, auch Unicode-Minus)
const NUM = /[+\-−]?\d{1,3}(?:\.\d{3})+(?:,\d+)?|[+\-−]?\d+(?:,\d+)?/g
const UNIT_AFTER = /^\s*(?:%|Prozent|Pkt|Punkt|Prozentpunkt|US-Dollar|Dollar|USD|€|Euro|EUR|Mrd|Mio)/i

/** Alle Zahlen eines (verschachtelten) Objekts als Beträge sammeln. */
export function collectNumbers(value, out = []) {
  if (typeof value === 'number' && Number.isFinite(value)) out.push(Math.abs(value))
  else if (Array.isArray(value)) for (const v of value) collectNumbers(v, out)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) collectNumbers(v, out)
  return out
}

/** Zahlen aus Schlagzeilen (meist englische Schreibweise: 3.8%, $246,300). */
export function headlineNumbers(titles) {
  const out = []
  for (const t of titles) {
    for (const m of t.matchAll(/\d[\d.,]*/g)) {
      let s = m[0].replace(/[.,]+$/, '')
      s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
      const n = Number(s)
      if (Number.isFinite(n)) out.push(Math.abs(n))
    }
  }
  return out
}

// Toleranz nach der Genauigkeit der genannten Zahl: Rundung auf d Nachkommastellen erlaubt +-0,5*10^-d.
// Ganze Zahlen ab 100 (z. B. 3.640 oder 59.195) zusätzlich relativ 0,6 %, da dort meist gerundet wird.
const matches = (x, decimals, allowed) => {
  let tol = 0.5 * 10 ** -decimals * 1.02 + 1e-9
  if (decimals === 0 && x >= 100) tol = Math.max(tol, 0.006 * x)
  for (const a of allowed) if (Math.abs(a - x) <= tol) return true
  return false
}

/** Im Text vorkommende prüfpflichtige Zahlen, die in `allowed` nicht vorkommen. */
export function unmatchedNumbers(text, allowed) {
  const bad = []
  for (const m of text.matchAll(NUM)) {
    const tok = m[0]
    const rest = text.slice(m.index + tok.length)
    const checkable = UNIT_AFTER.test(rest) || tok.includes(',') || /\.\d{3}/.test(tok)
    if (!checkable) continue
    // Datum wie "20.11." und Bruchstücke davon nicht prüfen
    if (/^\.\d/.test(rest) || (m.index > 0 && /\d\.$/.test(text.slice(Math.max(0, m.index - 2), m.index)))) continue
    const x = Math.abs(Number(tok.replace('−', '-').replace(/\./g, '').replace(',', '.')))
    const decimals = tok.includes(',') ? tok.length - tok.indexOf(',') - 1 : 0
    if (Number.isFinite(x) && !matches(x, decimals, allowed)) bad.push(tok)
  }
  return bad
}

/** Sätze trennen (für das Entfernen einzelner falscher Sätze). */
export const splitSentences = (text) => text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ"„])/)
