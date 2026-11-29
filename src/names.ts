/** Börsenzusätze wie "Inc. - Class A Common Stock" für die Anzeige kürzen (volle Namen bleiben im Tooltip). */
export const shortName = (n: string) =>
  n
    .replace(/\s*-?\s*(Class [A-Z]\s+)?(Common|Ordinary) (Stock|Shares).*$/i, '')
    .replace(/,?\s+(Inc|Corp|Corporation|Company|Ltd|Limited|plc|PLC|PBC|N\.V|S\.A|AG|SE)\.?$/i, '')
    .replace(/\s*\(The\)\s*/i, ' ')
    .trim() || n
