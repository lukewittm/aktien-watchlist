// Kuratierte Ergänzungen für build-universe.mjs:
//  - Regionen, die pytickersymbols nicht abdeckt (Japan-Auswahl, MSCI-EM-Kernländer)
//  - europäische Länder außerhalb der genutzten pytickersymbols-Indizes
//    (Italien, Dänemark, Norwegen, Österreich, Schweiz-Fix für Roche)
//  - MUST_HAVE: Titel aus dem Screener-Screenshot, die garantiert drin sein sollen
// Alle Ticker sind gegen Yahoo geprüft. Doppelte (auch mit pytickersymbols) fallen
// im Builder per Ticker-Dedup wieder raus.

// Notierungswährung aus dem Yahoo-Suffix ableiten (für die Primärlisting-Auswahl)
const CCY_BY_SUFFIX = {
  '.DE': 'EUR', '.PA': 'EUR', '.AS': 'EUR', '.MI': 'EUR', '.MC': 'EUR', '.BR': 'EUR',
  '.HE': 'EUR', '.VI': 'EUR', '.LS': 'EUR', '.IR': 'EUR', '.AT': 'EUR',
  '.L': 'GBP', '.SW': 'CHF', '.ST': 'SEK', '.CO': 'DKK', '.OL': 'NOK',
  '.T': 'JPY', '.KS': 'KRW', '.TW': 'TWD', '.HK': 'HKD', '.NS': 'INR', '.SA': 'BRL',
  '.WA': 'PLN', '.BK': 'THB', '.IS': 'TRY',
}
function ccy(ticker) {
  const m = ticker.match(/\.[A-Z]+$/)
  if (m && CCY_BY_SUFFIX[m[0]]) return CCY_BY_SUFFIX[m[0]]
  return 'USD' // US-Ticker ohne Suffix
}
// de = geprüfter deutscher Handelsplatz-Ticker (Xetra/Frankfurt/regional), optional
const mk = (ticker, name, region, sector, de) => ({ ticker, name, region, sector, ccy: ccy(ticker), ...(de ? { de } : {}) })

// GICS-Sektor (S&P-500-CSV) -> deutsches Label
export const SECTOR_MAP = {
  'Information Technology': 'Technologie',
  Financials: 'Finanzen',
  'Health Care': 'Gesundheit',
  'Consumer Discretionary': 'Konsum',
  'Consumer Staples': 'Konsum',
  'Communication Services': 'Kommunikation',
  Industrials: 'Industrie',
  Energy: 'Energie',
  Materials: 'Rohstoffe',
  Utilities: 'Versorger',
  'Real Estate': 'Immobilien',
}

// pytickersymbols-Branchen (Keyword, erster Treffer gewinnt) -> deutsches Label
export const INDUSTRY_TO_SECTOR = {
  semiconductor: 'Technologie',
  software: 'Technologie',
  'it services': 'Technologie',
  computer: 'Technologie',
  electronic: 'Technologie',
  technology: 'Technologie',
  bank: 'Finanzen',
  insurance: 'Finanzen',
  financ: 'Finanzen',
  investment: 'Finanzen',
  pharmaceutical: 'Gesundheit',
  biotech: 'Gesundheit',
  healthcare: 'Gesundheit',
  'health care': 'Gesundheit',
  medical: 'Gesundheit',
  telecom: 'Kommunikation',
  media: 'Medien',
  oil: 'Energie',
  'gas ': 'Energie',
  energy: 'Energie',
  chemical: 'Chemie',
  utilit: 'Versorger',
  'real estate': 'Immobilien',
  metal: 'Rohstoffe',
  mining: 'Rohstoffe',
  material: 'Rohstoffe',
  automobile: 'Auto',
  'auto ': 'Auto',
  aerospace: 'Industrie',
  machinery: 'Industrie',
  industrial: 'Industrie',
  construction: 'Industrie',
  transport: 'Logistik',
  food: 'Konsum',
  beverage: 'Konsum',
  retail: 'Konsum',
  apparel: 'Konsum',
  footwear: 'Konsum',
  household: 'Konsum',
  consumer: 'Konsum',
}

// Europa-Ergänzungen (Länder/Titel außerhalb der genutzten pytickersymbols-Indizes)
const EU = [
  // Schweiz (inkl. Roche-Fix RO.SW; ROG.SW liefert bei Yahoo keine Daten)
  mk('NESN.SW', 'Nestlé', 'EU', 'Konsum'),
  mk('RO.SW', 'Roche (Inhaber)', 'EU', 'Gesundheit'),
  mk('NOVN.SW', 'Novartis', 'EU', 'Gesundheit'),
  mk('UBSG.SW', 'UBS', 'EU', 'Finanzen'),
  mk('ZURN.SW', 'Zurich Insurance', 'EU', 'Finanzen'),
  mk('ABBN.SW', 'ABB', 'EU', 'Industrie'),
  mk('CFR.SW', 'Richemont', 'EU', 'Konsum'),
  mk('SIKA.SW', 'Sika', 'EU', 'Chemie'),
  mk('SREN.SW', 'Swiss Re', 'EU', 'Finanzen'),
  mk('LONN.SW', 'Lonza', 'EU', 'Gesundheit'),
  mk('GIVN.SW', 'Givaudan', 'EU', 'Chemie'),
  // Italien
  mk('ENEL.MI', 'Enel', 'EU', 'Versorger'),
  mk('ENI.MI', 'Eni', 'EU', 'Energie'),
  mk('ISP.MI', 'Intesa Sanpaolo', 'EU', 'Finanzen'),
  mk('UCG.MI', 'UniCredit', 'EU', 'Finanzen'),
  mk('RACE.MI', 'Ferrari', 'EU', 'Auto'),
  mk('G.MI', 'Generali', 'EU', 'Finanzen'),
  mk('STLAM.MI', 'Stellantis', 'EU', 'Auto'),
  mk('PRY.MI', 'Prysmian', 'EU', 'Industrie'),
  mk('MONC.MI', 'Moncler', 'EU', 'Konsum'),
  // Dänemark
  mk('NOVO-B.CO', 'Novo Nordisk', 'EU', 'Gesundheit'),
  mk('DSV.CO', 'DSV', 'EU', 'Logistik'),
  mk('MAERSK-B.CO', 'Maersk', 'EU', 'Logistik'),
  mk('ORSTED.CO', 'Ørsted', 'EU', 'Versorger'),
  mk('CARL-B.CO', 'Carlsberg', 'EU', 'Konsum'),
  mk('GMAB.CO', 'Genmab', 'EU', 'Gesundheit'),
  // Norwegen
  mk('EQNR.OL', 'Equinor', 'EU', 'Energie'),
  mk('DNB.OL', 'DNB Bank', 'EU', 'Finanzen'),
  mk('NHY.OL', 'Norsk Hydro', 'EU', 'Rohstoffe'),
  mk('TEL.OL', 'Telenor', 'EU', 'Kommunikation'),
  // Österreich (ATX)
  mk('EBS.VI', 'Erste Group', 'EU', 'Finanzen'),
  mk('OMV.VI', 'OMV', 'EU', 'Energie'),
  mk('VER.VI', 'Verbund', 'EU', 'Versorger'),
  mk('VOE.VI', 'voestalpine', 'EU', 'Industrie'),
  mk('ANDR.VI', 'Andritz', 'EU', 'Industrie'),
  mk('WIE.VI', 'Wienerberger', 'EU', 'Industrie'),
  mk('MMK.VI', 'Mayr-Melnhof Karton', 'EU', 'Industrie'),
  mk('PAL.VI', 'Palfinger', 'EU', 'Industrie'),
  mk('DOC.VI', 'DO & CO', 'EU', 'Konsum'),
  mk('FLU.VI', 'Flughafen Wien', 'EU', 'Industrie'),
  mk('RBI.VI', 'Raiffeisen Bank International', 'EU', 'Finanzen'),
  mk('FQT.VI', 'Frequentis', 'EU', 'Technologie'),
  mk('CAI.VI', 'CA Immobilien Anlagen', 'EU', 'Immobilien'),
  mk('UQA.VI', 'UNIQA Insurance Group', 'EU', 'Finanzen'),
  // Schweden – Werte, die durch die pytickersymbols-Listen fielen
  mk('VOLV-B.ST', 'Volvo', 'EU', 'Industrie'),
  mk('HM-B.ST', 'H&M Hennes & Mauritz', 'EU', 'Konsum'),
  mk('SEB-A.ST', 'SEB', 'EU', 'Finanzen'),
  mk('SHB-A.ST', 'Handelsbanken', 'EU', 'Finanzen'),
  mk('ERIC-B.ST', 'Ericsson', 'EU', 'Technologie'),
  mk('EVO.ST', 'Evolution', 'EU', 'Medien'),
]

// Japan – bewusst nur eine Auswahl der größten Werte (Industrieland, nicht EM/US/EU)
const JP = [
  mk('7203.T', 'Toyota', 'JP', 'Auto'),
  mk('6758.T', 'Sony', 'JP', 'Technologie'),
  mk('8306.T', 'Mitsubishi UFJ', 'JP', 'Finanzen'),
  mk('6861.T', 'Keyence', 'JP', 'Technologie'),
  mk('9983.T', 'Fast Retailing', 'JP', 'Konsum'),
  mk('8035.T', 'Tokyo Electron', 'JP', 'Technologie'),
  mk('6501.T', 'Hitachi', 'JP', 'Industrie'),
  mk('9984.T', 'SoftBank Group', 'JP', 'Technologie'),
  mk('7974.T', 'Nintendo', 'JP', 'Medien'),
  mk('4063.T', 'Shin-Etsu Chemical', 'JP', 'Chemie'),
  mk('6098.T', 'Recruit Holdings', 'JP', 'Technologie'),
  mk('8058.T', 'Mitsubishi Corp', 'JP', 'Handel'),
  mk('7011.T', 'Mitsubishi Heavy', 'JP', 'Industrie'),
  mk('6367.T', 'Daikin', 'JP', 'Industrie'),
  mk('6981.T', 'Murata', 'JP', 'Technologie'),
  mk('9433.T', 'KDDI', 'JP', 'Kommunikation'),
  mk('4519.T', 'Chugai Pharma', 'JP', 'Gesundheit'),
  mk('7267.T', 'Honda Motor', 'JP', 'Auto'),
  mk('8316.T', 'Sumitomo Mitsui Financial', 'JP', 'Finanzen'),
  mk('8604.T', 'Nomura Holdings', 'JP', 'Finanzen'),
  mk('6954.T', 'Fanuc', 'JP', 'Technologie'),
  mk('4755.T', 'Rakuten Group', 'JP', 'Technologie'),
  mk('7751.T', 'Canon', 'JP', 'Technologie'),
  mk('6752.T', 'Panasonic Holdings', 'JP', 'Technologie'),
  mk('3382.T', 'Seven & I Holdings', 'JP', 'Konsum'),
]

// MSCI-EM-Kernländer. Ursprünglich nur in Deutschland handelbare Werte (geprüfter dt.
// Ticker), inzwischen um weitere lokale Top-Werte aus stark performenden Märkten
// (Korea, Taiwan, Polen, Griechenland, Thailand, Türkei) ergänzt – ohne dt. Zweitnotiz,
// da hier die Screening-Abdeckung wichtiger ist als die direkte dt. Handelbarkeit.
const EM = [
  // Südkorea (KOSPI)
  mk('005930.KS', 'Samsung Electronics', 'EM', 'Technologie', 'SSUN.F'),
  mk('000660.KS', 'SK Hynix', 'EM', 'Technologie', 'HY9H.F'),
  mk('006400.KS', 'Samsung SDI', 'EM', 'Technologie', 'XSDG.MU'),
  mk('005490.KS', 'POSCO Holdings', 'EM', 'Rohstoffe', 'PKX.F'),
  mk('105560.KS', 'KB Financial', 'EM', 'Finanzen', 'KBIA.F'),
  mk('055550.KS', 'Shinhan Financial', 'EM', 'Finanzen', 'KSF1.F'),
  mk('005380.KS', 'Hyundai Motor', 'EM', 'Auto'),
  mk('035420.KS', 'NAVER', 'EM', 'Technologie'),
  mk('035720.KS', 'Kakao', 'EM', 'Technologie'),
  mk('068270.KS', 'Celltrion', 'EM', 'Gesundheit'),
  mk('373220.KS', 'LG Energy Solution', 'EM', 'Technologie'),
  mk('000270.KS', 'Kia', 'EM', 'Auto'),
  mk('051910.KS', 'LG Chem', 'EM', 'Chemie'),
  mk('012330.KS', 'Hyundai Mobis', 'EM', 'Auto'),
  mk('207940.KS', 'Samsung Biologics', 'EM', 'Gesundheit'),
  mk('096770.KS', 'SK Innovation', 'EM', 'Energie'),
  mk('003670.KS', 'POSCO Future M', 'EM', 'Chemie'),
  mk('086790.KS', 'Hana Financial Group', 'EM', 'Finanzen'),
  mk('012450.KS', 'Hanwha Aerospace', 'EM', 'Industrie'),
  mk('032830.KS', 'Samsung Life Insurance', 'EM', 'Finanzen'),
  mk('066570.KS', 'LG Electronics', 'EM', 'Technologie'),
  mk('030200.KS', 'KT Corp', 'EM', 'Kommunikation'),
  mk('015760.KS', 'KEPCO', 'EM', 'Versorger'),
  // Taiwan (TAIEX)
  mk('2330.TW', 'TSMC', 'EM', 'Technologie', 'TSFA.F'),
  mk('2412.TW', 'Chunghwa Telecom', 'EM', 'Kommunikation', 'CHWD.F'),
  mk('2317.TW', 'Hon Hai Precision (Foxconn)', 'EM', 'Technologie'),
  mk('2454.TW', 'MediaTek', 'EM', 'Technologie'),
  mk('2308.TW', 'Delta Electronics', 'EM', 'Technologie'),
  mk('2303.TW', 'United Microelectronics', 'EM', 'Technologie'),
  mk('2382.TW', 'Quanta Computer', 'EM', 'Technologie'),
  mk('3008.TW', 'Largan Precision', 'EM', 'Technologie'),
  mk('2882.TW', 'Cathay Financial Holding', 'EM', 'Finanzen'),
  mk('2881.TW', 'Fubon Financial Holding', 'EM', 'Finanzen'),
  mk('2884.TW', 'E.Sun Financial Holdings', 'EM', 'Finanzen'),
  mk('2891.TW', 'CTBC Financial Holdings', 'EM', 'Finanzen'),
  mk('2002.TW', 'China Steel', 'EM', 'Rohstoffe'),
  mk('6505.TW', 'Formosa Petrochemical', 'EM', 'Energie'),
  mk('2885.TW', 'Yuanta Financial Holding', 'EM', 'Finanzen'),
  // Polen (WIG20)
  mk('PKN.WA', 'PKN Orlen', 'EM', 'Energie'),
  mk('PKO.WA', 'PKO Bank Polski', 'EM', 'Finanzen'),
  mk('KGH.WA', 'KGHM', 'EM', 'Rohstoffe'),
  mk('PZU.WA', 'PZU', 'EM', 'Finanzen'),
  mk('DNP.WA', 'Dino Polska', 'EM', 'Konsum'),
  mk('CDR.WA', 'CD Projekt', 'EM', 'Medien'),
  mk('SAN.WA', 'Santander Bank Polska', 'EM', 'Finanzen'),
  mk('ALE.WA', 'Allegro', 'EM', 'Konsum'),
  mk('LPP.WA', 'LPP', 'EM', 'Konsum'),
  mk('OPL.WA', 'Orange Polska', 'EM', 'Kommunikation'),
  mk('MBK.WA', 'mBank', 'EM', 'Finanzen'),
  mk('CPS.WA', 'Cyfrowy Polsat', 'EM', 'Kommunikation'),
  mk('TPE.WA', 'Tauron Polska Energia', 'EM', 'Versorger'),
  mk('JSW.WA', 'JSW', 'EM', 'Rohstoffe'),
  // Griechenland (Athex)
  mk('ETE.AT', 'National Bank of Greece', 'EM', 'Finanzen'),
  mk('TPEIR.AT', 'Piraeus Financial Holdings', 'EM', 'Finanzen'),
  mk('EUROB.AT', 'Eurobank', 'EM', 'Finanzen'),
  mk('HTO.AT', 'OTE', 'EM', 'Kommunikation'),
  mk('ALPHA.AT', 'Alpha Services and Holdings', 'EM', 'Finanzen'),
  mk('TITC.AT', 'Titan Cement', 'EM', 'Industrie'),
  mk('ELPE.AT', 'HellenIQ Energy', 'EM', 'Energie'),
  mk('PPC.AT', 'Public Power Corporation', 'EM', 'Versorger'),
  mk('AEGN.AT', 'Aegean Airlines', 'EM', 'Logistik'),
  mk('GEKTERNA.AT', 'GEK Terna', 'EM', 'Industrie'),
  // Thailand (SET)
  mk('PTT.BK', 'PTT', 'EM', 'Energie'),
  mk('ADVANC.BK', 'Advanced Info Service', 'EM', 'Kommunikation'),
  mk('CPALL.BK', 'CP All', 'EM', 'Konsum'),
  mk('SCC.BK', 'Siam Cement', 'EM', 'Industrie'),
  mk('KBANK.BK', 'Kasikornbank', 'EM', 'Finanzen'),
  mk('BBL.BK', 'Bangkok Bank', 'EM', 'Finanzen'),
  mk('AOT.BK', 'Airports of Thailand', 'EM', 'Industrie'),
  mk('GULF.BK', 'Gulf Development', 'EM', 'Versorger'),
  mk('CRC.BK', 'Central Retail', 'EM', 'Konsum'),
  mk('TRUE.BK', 'True Corporation', 'EM', 'Kommunikation'),
  mk('CPF.BK', 'Charoen Pokphand Foods', 'EM', 'Konsum'),
  mk('BDMS.BK', 'Bangkok Dusit Medical Services', 'EM', 'Gesundheit'),
  mk('TOP.BK', 'Thai Oil', 'EM', 'Energie'),
  mk('KTB.BK', 'Krung Thai Bank', 'EM', 'Finanzen'),
  mk('SCB.BK', 'SCB X', 'EM', 'Finanzen'),
  // Türkei (BIST 100)
  mk('THYAO.IS', 'Turkish Airlines', 'EM', 'Logistik'),
  mk('BIMAS.IS', 'BIM Birlesik Magazalar', 'EM', 'Konsum'),
  mk('KCHOL.IS', 'Koc Holding', 'EM', 'Industrie'),
  mk('AKBNK.IS', 'Akbank', 'EM', 'Finanzen'),
  mk('EREGL.IS', 'Eregli Demir ve Celik', 'EM', 'Rohstoffe'),
  mk('TCELL.IS', 'Turkcell', 'EM', 'Kommunikation'),
  mk('TUPRS.IS', 'Tupras', 'EM', 'Energie'),
  mk('SAHOL.IS', 'Sabanci Holding', 'EM', 'Industrie'),
  mk('SISE.IS', 'Sise Cam', 'EM', 'Chemie'),
  mk('FROTO.IS', 'Ford Otosan', 'EM', 'Auto'),
  mk('ASELS.IS', 'Aselsan', 'EM', 'Industrie'),
  mk('YKBNK.IS', 'Yapi Kredi Bank', 'EM', 'Finanzen'),
  mk('GARAN.IS', 'Garanti BBVA', 'EM', 'Finanzen'),
  mk('MGROS.IS', 'Migros', 'EM', 'Konsum'),
  mk('ENKAI.IS', 'Enka Insaat', 'EM', 'Industrie'),
  // China / Hongkong
  mk('0700.HK', 'Tencent', 'EM', 'Technologie', 'NNN1.F'),
  mk('9988.HK', 'Alibaba', 'EM', 'Konsum', 'AHL1.F'),
  mk('3690.HK', 'Meituan', 'EM', 'Konsum', '9MD2.F'),
  mk('1810.HK', 'Xiaomi', 'EM', 'Technologie', '3CP2.F'),
  mk('9618.HK', 'JD.com', 'EM', 'Konsum', '013A.F'),
  mk('1211.HK', 'BYD', 'EM', 'Auto', '4BY1.F'),
  mk('2318.HK', 'Ping An', 'EM', 'Finanzen', 'PZX.F'),
  // Indien
  mk('RELIANCE.NS', 'Reliance Industries', 'EM', 'Energie', 'RLI.F'),
  mk('HDFCBANK.NS', 'HDFC Bank', 'EM', 'Finanzen', 'HDFA.F'),
  mk('INFY.NS', 'Infosys', 'EM', 'Technologie', 'IOY.F'),
  mk('ICICIBANK.NS', 'ICICI Bank', 'EM', 'Finanzen', 'ICBA.F'),
  mk('LT.NS', 'Larsen & Toubro', 'EM', 'Industrie', 'LTO.F'),
  // Brasilien
  mk('VALE3.SA', 'Vale', 'EM', 'Rohstoffe', 'CVLC.SG'),
  mk('PETR4.SA', 'Petrobras', 'EM', 'Energie', 'PJXB.F'),
  mk('ITUB4.SA', 'Itaú Unibanco', 'EM', 'Finanzen', 'BVXB.SG'),
  mk('BBAS3.SA', 'Banco do Brasil', 'EM', 'Finanzen', 'BZLA.MU'),
  mk('WEGE3.SA', 'WEG', 'EM', 'Industrie'),
  mk('ABEV3.SA', 'Ambev', 'EM', 'Konsum'),
  mk('B3SA3.SA', 'B3', 'EM', 'Finanzen'),
  mk('RENT3.SA', 'Localiza', 'EM', 'Konsum'),
  mk('SUZB3.SA', 'Suzano', 'EM', 'Rohstoffe'),
  mk('ITSA4.SA', 'Itausa', 'EM', 'Finanzen'),
  mk('RDOR3.SA', "Rede D'Or", 'EM', 'Gesundheit'),
  mk('MGLU3.SA', 'Magazine Luiza', 'EM', 'Konsum'),
  mk('HAPV3.SA', 'Hapvida', 'EM', 'Gesundheit'),
  mk('SBSP3.SA', 'Sabesp', 'EM', 'Versorger'),
]

export const CURATED = [...EU, ...JP, ...EM]

// Titel aus dem Screener-Screenshot – müssen garantiert enthalten sein
export const MUST_HAVE = [
  mk('285A.T', 'Kioxia Holdings', 'JP', 'Technologie'),
  mk('ATS.VI', 'AT&S', 'EU', 'Technologie'),
  mk('SNDK', 'SanDisk', 'US', 'Technologie'),
  mk('STX', 'Seagate Technology', 'US', 'Technologie'),
  mk('000660.KS', 'SK Hynix', 'EM', 'Technologie'),
  mk('WDC', 'Western Digital', 'US', 'Technologie'),
  mk('MU', 'Micron Technology', 'US', 'Technologie'),
  mk('AIXA.DE', 'AIXTRON', 'EU', 'Technologie'),
  mk('3711.TW', 'ASE Technology', 'EM', 'Technologie'),
  mk('LRCX', 'Lam Research', 'US', 'Technologie'),
  mk('6376.T', 'Nikkiso', 'JP', 'Industrie'),
  mk('NOKIA.HE', 'Nokia', 'EU', 'Technologie'),
  mk('COHR', 'Coherent', 'US', 'Technologie'),
  mk('AG1.DE', 'AUTO1 Group', 'EU', 'Konsum'),
  mk('S92.DE', 'SMA Solar Technology', 'EU', 'Industrie'),
  mk('TER', 'Teradyne', 'US', 'Technologie'),
  mk('CAT', 'Caterpillar', 'US', 'Industrie'),
  mk('ASML.AS', 'ASML', 'EU', 'Technologie'),
]

// Ticker, die trotz gültiger Kandidatenauflösung nicht ins Universum sollen – meist
// echte Delistings, bei denen Yahoo den Quote-Endpunkt noch (mit veraltetem Preis)
// bedient, der Chart-Endpunkt aber keine Historie mehr liefert. Mit Datum + Grund,
// damit spätere Rebuilds nachvollziehen können, warum der Ticker fehlt.
export const DELISTED = [
  { ticker: 'UNC.F', name: 'UCB (Frankfurt)', reason: 'Frankfurter Zweitnotiz von UCB.BR – sonst doppelt im Universum' },
  { ticker: 'N1N.F', name: 'Neoen', reason: 'Übernahme durch TotalEnergies, Squeeze-out abgeschlossen (2026-07)' },
  { ticker: 'SOW.F', name: 'Software AG', reason: 'Take-private durch Silver Lake (2023/2024), Delisting abgeschlossen' },
]
