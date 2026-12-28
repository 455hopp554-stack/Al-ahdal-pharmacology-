export interface ParsedGS1Data {
  isGS1: boolean;
  rawValue: string;
  primaryCode: string; // GTIN if GS1, otherwise rawValue
  ean13Equivalent: string | null; // 13-digit EAN when GTIN-14 starts with '0'
  gtin: string | null;
  batchNumber: string | null;
  expiryDate: string | null; // YYYY-MM-DD or YYYY-MM
  serialNumber: string | null;
  productionDate: string | null;
}

const GS_CHAR = '\x1d';

// Fixed-length GS1 Application Identifiers (excluding the AI digits themselves)
const FIXED_LENGTH_AIS: Record<string, number> = {
  '00': 18, // SSCC
  '01': 14, // GTIN
  '02': 14, // CONTENT
  '11': 6,  // PROD DATE (YYMMDD)
  '12': 6,  // DUE DATE
  '13': 6,  // PACK DATE
  '15': 6,  // BEST BEFORE
  '16': 6,  // SELL BY
  '17': 6,  // EXPIRY (YYMMDD)
};

function formatGS1Date(yymmdd: string): string {
  if (!/^\d{6}$/.test(yymmdd)) return yymmdd;
  const yy = parseInt(yymmdd.slice(0, 2), 10);
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const fullYear = yy >= 50 ? 1900 + yy : 2000 + yy;
  if (dd === '00') {
    return `${fullYear}-${mm}`;
  }
  return `${fullYear}-${mm}-${dd}`;
}

function deriveEan13(gtin: string | null): string | null {
  if (!gtin) return null;
  const digits = gtin.replace(/\D/g, '');
  if (digits.length === 14 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  if (digits.length === 13) {
    return digits;
  }
  return null;
}

export function parseGS1Barcode(rawInput: string): ParsedGS1Data {
  const rawValue = rawInput.trim();
  const empty: ParsedGS1Data = {
    isGS1: false,
    rawValue,
    primaryCode: rawValue,
    ean13Equivalent: /^\d{13}$/.test(rawValue)
      ? rawValue
      : /^\d{14}$/.test(rawValue) && rawValue.startsWith('0')
        ? rawValue.slice(1)
        : null,
    gtin: null,
    batchNumber: null,
    expiryDate: null,
    serialNumber: null,
    productionDate: null,
  };

  if (!rawValue) return empty;

  // Strip AIM symbology identifier like ]d2, ]C1, ]Q3 if present
  let cleaned = rawValue.replace(/^\](d2|C1|Q3|e0)/i, '');

  // Case A: Parenthesized GS1 string e.g. (01)06281000123456(17)271231(10)LOT1(21)SER1
  if (/^\(\d{2,4}\)/.test(cleaned)) {
    const matches = Array.from(cleaned.matchAll(/\((\d{2,4})\)([^()]+)/g));
    if (matches.length > 0) {
      let gtin: string | null = null;
      let batchNumber: string | null = null;
      let expiryDate: string | null = null;
      let serialNumber: string | null = null;
      let productionDate: string | null = null;

      for (const m of matches) {
        const ai = m[1];
        const val = m[2].replace(new RegExp(GS_CHAR, 'g'), '').trim();
        if (ai === '01' || ai === '02') gtin = val;
        else if (ai === '10') batchNumber = val;
        else if (ai === '17') expiryDate = formatGS1Date(val);
        else if (ai === '11') productionDate = formatGS1Date(val);
        else if (ai === '21') serialNumber = val;
      }

      if (gtin || batchNumber || expiryDate || serialNumber) {
        return {
          isGS1: true,
          rawValue,
          primaryCode: gtin || rawValue,
          ean13Equivalent: deriveEan13(gtin),
          gtin,
          batchNumber,
          expiryDate,
          serialNumber,
          productionDate,
        };
      }
    }
  }

  // Case B: Raw GS1 machine string (starts with optional FNC1 '\x1d' + '01' + 14 digits)
  if (cleaned.startsWith(GS_CHAR)) {
    cleaned = cleaned.slice(1);
  }

  if (/^01\d{14}/.test(cleaned) && cleaned.length > 16) {
    let idx = 0;
    let gtin: string | null = null;
    let batchNumber: string | null = null;
    let expiryDate: string | null = null;
    let serialNumber: string | null = null;
    let productionDate: string | null = null;

    while (idx < cleaned.length) {
      if (cleaned[idx] === GS_CHAR) {
        idx += 1;
        continue;
      }

      const ai2 = cleaned.slice(idx, idx + 2);
      if (ai2 in FIXED_LENGTH_AIS) {
        const len = FIXED_LENGTH_AIS[ai2];
        const val = cleaned.slice(idx + 2, idx + 2 + len);
        idx += 2 + len;
        if (ai2 === '01' || ai2 === '02') gtin = val;
        else if (ai2 === '17') expiryDate = formatGS1Date(val);
        else if (ai2 === '11') productionDate = formatGS1Date(val);
        continue;
      }

      // Variable length AIs (10 = Batch, 21 = Serial, 30 = Var count, 240/241/710...)
      if (ai2 === '10' || ai2 === '21') {
        idx += 2;
        const gsPos = cleaned.indexOf(GS_CHAR, idx);
        const endPos = gsPos === -1 ? cleaned.length : gsPos;
        const val = cleaned.slice(idx, endPos);
        idx = gsPos === -1 ? cleaned.length : gsPos + 1;
        if (ai2 === '10') batchNumber = val;
        else if (ai2 === '21') serialNumber = val;
        continue;
      }

      // Unknown AI: stop parsing safely without corrupting already-parsed GTIN
      break;
    }

    if (gtin) {
      return {
        isGS1: true,
        rawValue,
        primaryCode: gtin,
        ean13Equivalent: deriveEan13(gtin),
        gtin,
        batchNumber,
        expiryDate,
        serialNumber,
        productionDate,
      };
    }
  }

  return empty;
}

/**
 * Matches a stored drug barcode against a scanned barcode or GS1 GTIN/EAN-13 equivalent.
 */
export function barcodesMatch(storedBarcode: string, scannedOrParsed: string | ParsedGS1Data): boolean {
  const stored = storedBarcode.trim().toLowerCase();
  if (!stored) return false;

  const parsed =
    typeof scannedOrParsed === 'string' ? parseGS1Barcode(scannedOrParsed) : scannedOrParsed;

  const candidates = new Set<string>();
  const addCandidate = (val?: string | null) => {
    const clean = (val || '').trim().toLowerCase();
    if (!clean) return;
    candidates.add(clean);
    if (/^\d{12}$/.test(clean)) {
      candidates.add(`0${clean}`);
    } else if (/^0\d{12}$/.test(clean)) {
      candidates.add(clean.slice(1));
    }
  };

  addCandidate(parsed.rawValue);
  addCandidate(parsed.primaryCode);
  addCandidate(parsed.gtin);
  addCandidate(parsed.ean13Equivalent);

  // Also normalize GTIN-14 vs EAN-13 on stored barcode side
  if (/^\d{13}$/.test(stored) && candidates.has(`0${stored}`)) {
    return true;
  }
  if (/^0\d{13}$/.test(stored) && candidates.has(stored.slice(1))) {
    return true;
  }
  if (/^\d{12}$/.test(stored) && candidates.has(`0${stored}`)) {
    return true;
  }
  if (/^0\d{12}$/.test(stored) && candidates.has(stored.slice(1))) {
    return true;
  }

  return candidates.has(stored);
}

/**
 * Generates canonical lookup keys matching `barcodesMatch` rules so IndexedDB
 * `by-barcode` / `by-code` index queries can resolve GTIN-14, EAN-13, and UPC-12
 * variants in O(1) per candidate without loading the entire store into RAM.
 */
export function buildBarcodeIndexCandidates(scannedOrParsed: string | ParsedGS1Data): string[] {
  const parsed =
    typeof scannedOrParsed === 'string' ? parseGS1Barcode(scannedOrParsed) : scannedOrParsed;

  const candidates = new Set<string>();
  const addVariant = (raw?: string | null) => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return;

    const addDigitsAndCasing = (val: string) => {
      if (!val) return;
      candidates.add(val);
      const lower = val.toLowerCase();
      if (lower !== val) candidates.add(lower);
      const upper = val.toUpperCase();
      if (upper !== val) candidates.add(upper);

      // UPC-12 <-> EAN-13 <-> GTIN-14 equivalence
      if (/^\d{12}$/.test(val)) {
        candidates.add(`0${val}`);
        candidates.add(`00${val}`);
      } else if (/^0\d{12}$/.test(val)) {
        candidates.add(val.slice(1));
        candidates.add(`0${val}`);
      } else if (/^\d{13}$/.test(val)) {
        candidates.add(`0${val}`);
      } else if (/^0\d{13}$/.test(val)) {
        const ean13 = val.slice(1);
        candidates.add(ean13);
        if (/^0\d{12}$/.test(ean13)) {
          candidates.add(ean13.slice(1));
        }
      }
    };

    addDigitsAndCasing(trimmed);
  };

  addVariant(parsed.primaryCode);
  addVariant(parsed.rawValue);
  addVariant(parsed.gtin);
  addVariant(parsed.ean13Equivalent);

  return Array.from(candidates);
}

