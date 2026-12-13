import type { BarcodeSymbology } from '../types/pharmacology';
import { parseGS1Barcode } from './gs1Parser';

export interface GeneratedBarcodeSpec {
  inputCode: string;
  encodedValue: string;
  symbology: BarcodeSymbology;
  symbologyLabel: string;
  /** String of '1' (black bar) and '0' (white space) modules; excludes quiet zone */
  bits: string;
  quietZoneModules: number;
  checksumValid: boolean;
  checksumStatus: 'valid' | 'not_applicable' | 'invalid_fallback_code128';
  warningAr?: string;
}

export interface BarcodeSvgOptions {
  height?: number;
  barWidthPx?: number;
  showText?: boolean;
  fontSize?: number;
  paddingTop?: number;
  paddingBottom?: number;
}

// ============================================================================
// GS1 Check Digit Calculation (Shared by EAN-13, EAN-8, UPC-A, GTIN-14)
// ============================================================================

export function computeGs1CheckDigit(payloadWithoutCheck: string): string {
  let sum = 0;
  // Right-to-left: rightmost payload digit has weight 3, alternating 3, 1, 3, 1...
  for (let i = 0; i < payloadWithoutCheck.length; i++) {
    const ch = payloadWithoutCheck.charCodeAt(payloadWithoutCheck.length - 1 - i) - 48;
    const weight = i % 2 === 0 ? 3 : 1;
    sum += ch * weight;
  }
  return String((10 - (sum % 10)) % 10);
}

export function verifyGs1CheckDigit(fullDigits: string): boolean {
  if (!/^\d+$/.test(fullDigits) || fullDigits.length < 2) return false;
  const expected = computeGs1CheckDigit(fullDigits.slice(0, -1));
  return fullDigits[fullDigits.length - 1] === expected;
}

// ============================================================================
// EAN-13 / EAN-8 / UPC-A Encoding Tables
// ============================================================================

const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];

const EAN_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
];

const EAN_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
];

const EAN13_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

export function encodeEan13Bits(code: string): { bits: string; fullCode: string; checksumValid: boolean } | null {
  if (!/^\d{12,13}$/.test(code)) return null;
  const fullCode = code.length === 12 ? `${code}${computeGs1CheckDigit(code)}` : code;
  const checksumValid = verifyGs1CheckDigit(fullCode);
  if (!checksumValid) {
    return { bits: '', fullCode, checksumValid: false };
  }

  const firstDigit = Number(fullCode[0]);
  const parity = EAN13_PARITY[firstDigit];
  let bits = '101'; // Left guard

  for (let i = 0; i < 6; i++) {
    const d = Number(fullCode[i + 1]);
    bits += parity[i] === 'L' ? EAN_L[d] : EAN_G[d];
  }

  bits += '01010'; // Center guard

  for (let i = 7; i < 13; i++) {
    const d = Number(fullCode[i]);
    bits += EAN_R[d];
  }

  bits += '101'; // Right guard
  return { bits, fullCode, checksumValid: true };
}

export function encodeEan8Bits(code: string): { bits: string; fullCode: string; checksumValid: boolean } | null {
  if (!/^\d{7,8}$/.test(code)) return null;
  const fullCode = code.length === 7 ? `${code}${computeGs1CheckDigit(code)}` : code;
  const checksumValid = verifyGs1CheckDigit(fullCode);
  if (!checksumValid) {
    return { bits: '', fullCode, checksumValid: false };
  }

  let bits = '101';
  for (let i = 0; i < 4; i++) {
    bits += EAN_L[Number(fullCode[i])];
  }
  bits += '01010';
  for (let i = 4; i < 8; i++) {
    bits += EAN_R[Number(fullCode[i])];
  }
  bits += '101';
  return { bits, fullCode, checksumValid: true };
}

export function encodeUpcABits(code: string): { bits: string; fullCode: string; checksumValid: boolean } | null {
  if (!/^\d{11,12}$/.test(code)) return null;
  const fullCode = code.length === 11 ? `${code}${computeGs1CheckDigit(code)}` : code;
  const checksumValid = verifyGs1CheckDigit(fullCode);
  if (!checksumValid) {
    return { bits: '', fullCode, checksumValid: false };
  }

  let bits = '101';
  for (let i = 0; i < 6; i++) {
    bits += EAN_L[Number(fullCode[i])];
  }
  bits += '01010';
  for (let i = 6; i < 12; i++) {
    bits += EAN_R[Number(fullCode[i])];
  }
  bits += '101';
  return { bits, fullCode, checksumValid: true };
}

// ============================================================================
// Code 128 ISO/IEC 15417 Complete Table (Code B + Code C Auto Switching)
// ============================================================================

const CODE128_PATTERNS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100',
];

const CODE128_STOP = '1100011101011';
const CODE128_CODE_C = 99;
const CODE128_CODE_B = 100;
const CODE128_START_B = 104;
const CODE128_START_C = 105;

function countConsecutiveDigits(text: string, start: number): number {
  let count = 0;
  while (start + count < text.length) {
    const code = text.charCodeAt(start + count);
    if (code < 48 || code > 57) break;
    count += 1;
  }
  return count;
}

function sanitizeCode128Text(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    if (ch >= 32 && ch <= 126) {
      out += raw[i];
    }
  }
  return out || raw.replace(/\s+/g, '');
}

export function encodeCode128Bits(rawText: string): { bits: string; encodedValue: string } {
  const safeText = sanitizeCode128Text(rawText.trim());
  const values: number[] = [];

  let i = 0;
  let currentSet: 'B' | 'C' = countConsecutiveDigits(safeText, 0) >= 4 || (safeText.length >= 2 && countConsecutiveDigits(safeText, 0) === safeText.length && safeText.length % 2 === 0)
    ? 'C'
    : 'B';

  values.push(currentSet === 'C' ? CODE128_START_C : CODE128_START_B);

  while (i < safeText.length) {
    if (currentSet === 'C') {
      const digits = countConsecutiveDigits(safeText, i);
      if (digits >= 2) {
        const pair = Number(safeText.slice(i, i + 2));
        values.push(pair);
        i += 2;
      } else {
        values.push(CODE128_CODE_B);
        currentSet = 'B';
      }
    } else {
      const digits = countConsecutiveDigits(safeText, i);
      // Switch to Code C if >= 4 consecutive digits (use even pair boundary)
      if (digits >= 4) {
        if (digits % 2 === 1) {
          values.push(safeText.charCodeAt(i) - 32);
          i += 1;
        }
        values.push(CODE128_CODE_C);
        currentSet = 'C';
      } else {
        const ascii = safeText.charCodeAt(i);
        values.push(Math.max(0, Math.min(94, ascii - 32)));
        i += 1;
      }
    }
  }

  // Weighted mod-103 checksum
  let weightedSum = values[0];
  for (let idx = 1; idx < values.length; idx++) {
    weightedSum += values[idx] * idx;
  }
  const checkValue = weightedSum % 103;
  values.push(checkValue);

  const bits = values.map((v) => CODE128_PATTERNS[v]).join('') + CODE128_STOP;
  return { bits, encodedValue: safeText };
}

// ============================================================================
// Public Symbology Detection & Unified Spec Generator
// ============================================================================

export function inferBarcodeSymbology(rawCode: string): BarcodeSymbology {
  const trimmed = rawCode.trim();
  if (!trimmed) return 'CODE_128';
  const gs1 = parseGS1Barcode(trimmed);
  if (gs1.isGS1 && gs1.ean13Equivalent && /^\d{13}$/.test(gs1.ean13Equivalent)) {
    return verifyGs1CheckDigit(gs1.ean13Equivalent) ? 'EAN_13' : 'CODE_128';
  }
  if (/^\d{13}$/.test(trimmed) && verifyGs1CheckDigit(trimmed)) {
    return 'EAN_13';
  }
  if (/^\d{8}$/.test(trimmed) && verifyGs1CheckDigit(trimmed)) {
    return 'EAN_8';
  }
  if (/^\d{12}$/.test(trimmed) && verifyGs1CheckDigit(trimmed)) {
    return 'UPC_A';
  }
  return 'CODE_128';
}

export function getSymbologyDisplayLabel(symbology: BarcodeSymbology): string {
  switch (symbology) {
    case 'EAN_13':
      return 'EAN-13';
    case 'EAN_8':
      return 'EAN-8';
    case 'UPC_A':
      return 'UPC-A';
    case 'CODE_128':
    default:
      return 'Code 128';
  }
}

/**
 * Generates an authentic, cashier-scannable 1D barcode bit sequence while NEVER
 * altering or stripping leading zeros from the user's code.
 */
export function generateBarcodeSpec(
  rawCode: string,
  preferredSymbology: BarcodeSymbology | 'AUTO' = 'AUTO'
): GeneratedBarcodeSpec | null {
  const inputCode = rawCode.trim();
  if (!inputCode) return null;

  // If GS1 parenthesized / raw AI string is passed and AUTO is active, extract laser-scannable GTIN/EAN-13
  let targetValue = inputCode;
  if (preferredSymbology === 'AUTO') {
    const gs1 = parseGS1Barcode(inputCode);
    if (gs1.isGS1) {
      targetValue = gs1.ean13Equivalent || gs1.primaryCode;
    }
  }

  const chosen: BarcodeSymbology =
    preferredSymbology === 'AUTO' ? inferBarcodeSymbology(targetValue) : preferredSymbology;

  if (chosen === 'EAN_13') {
    const res = encodeEan13Bits(targetValue);
    if (res && res.checksumValid) {
      return {
        inputCode,
        encodedValue: res.fullCode,
        symbology: 'EAN_13',
        symbologyLabel: 'EAN-13',
        bits: res.bits,
        quietZoneModules: 11,
        checksumValid: true,
        checksumStatus: 'valid',
      };
    }
    const c128 = encodeCode128Bits(targetValue);
    return {
      inputCode,
      encodedValue: c128.encodedValue,
      symbology: 'CODE_128',
      symbologyLabel: 'Code 128',
      bits: c128.bits,
      quietZoneModules: 11,
      checksumValid: false,
      checksumStatus: 'invalid_fallback_code128',
      warningAr: 'رقم التحقق لا يطابق معيار EAN-13؛ تم التوليد بصيغة Code 128 للحفاظ على الأرقام كما هي وقراءتها بالماسح.',
    };
  }

  if (chosen === 'EAN_8') {
    const res = encodeEan8Bits(targetValue);
    if (res && res.checksumValid) {
      return {
        inputCode,
        encodedValue: res.fullCode,
        symbology: 'EAN_8',
        symbologyLabel: 'EAN-8',
        bits: res.bits,
        quietZoneModules: 10,
        checksumValid: true,
        checksumStatus: 'valid',
      };
    }
    const c128 = encodeCode128Bits(targetValue);
    return {
      inputCode,
      encodedValue: c128.encodedValue,
      symbology: 'CODE_128',
      symbologyLabel: 'Code 128',
      bits: c128.bits,
      quietZoneModules: 11,
      checksumValid: false,
      checksumStatus: 'invalid_fallback_code128',
      warningAr: 'رقم التحقق لا يطابق معيار EAN-8؛ تم التوليد بصيغة Code 128 للحفاظ على الأرقام كما هي.',
    };
  }

  if (chosen === 'UPC_A') {
    const res = encodeUpcABits(targetValue);
    if (res && res.checksumValid) {
      return {
        inputCode,
        encodedValue: res.fullCode,
        symbology: 'UPC_A',
        symbologyLabel: 'UPC-A',
        bits: res.bits,
        quietZoneModules: 11,
        checksumValid: true,
        checksumStatus: 'valid',
      };
    }
    const c128 = encodeCode128Bits(targetValue);
    return {
      inputCode,
      encodedValue: c128.encodedValue,
      symbology: 'CODE_128',
      symbologyLabel: 'Code 128',
      bits: c128.bits,
      quietZoneModules: 11,
      checksumValid: false,
      checksumStatus: 'invalid_fallback_code128',
      warningAr: 'رقم التحقق لا يطابق معيار UPC-A؛ تم التوليد بصيغة Code 128 للحفاظ على الأرقام كما هي.',
    };
  }

  const c128 = encodeCode128Bits(targetValue);
  const digitsMismatchWarning =
    (/^\d{13}$/.test(targetValue) || /^\d{8}$/.test(targetValue) || /^\d{12}$/.test(targetValue)) &&
    !verifyGs1CheckDigit(targetValue)
      ? 'الباركود يحمل رقم تحقق غير قياسي؛ تم ترميزه بصيغة Code 128 ليقرأه جهاز الكاشير بالرقم الدقيق دون تغيير.'
      : undefined;

  return {
    inputCode,
    encodedValue: c128.encodedValue,
    symbology: 'CODE_128',
    symbologyLabel: 'Code 128',
    bits: c128.bits,
    quietZoneModules: 11,
    checksumValid: !digitsMismatchWarning,
    checksumStatus: digitsMismatchWarning ? 'invalid_fallback_code128' : 'not_applicable',
    warningAr: digitsMismatchWarning,
  };
}

export interface EmergencyBarcodeValidationResult {
  valid: boolean;
  normalizedCode: string;
  symbology?: BarcodeSymbology;
  spec?: GeneratedBarcodeSpec;
  warningAr?: string;
}

/**
 * Validates whether an emergency barcode is suitable for rendering as a real scannable
 * barcode image. Invalid barcodes (non-ASCII text, spaces, too short <4 chars, or failing
 * GS1 check digits on 8/12/13/14-digit codes) still preserve the verbatim code string
 * in storage while refusing to generate a misleading scannable barcode image.
 */
export function validateEmergencyBarcode(rawCode: string): EmergencyBarcodeValidationResult {
  const normalizedCode = String(rawCode ?? '').trim();
  if (!normalizedCode) {
    return {
      valid: false,
      normalizedCode: '',
      warningAr: 'الباركود فارغ — لا يمكن إنشاء صورة باركود.',
    };
  }

  if (/\s/.test(normalizedCode)) {
    return {
      valid: false,
      normalizedCode,
      warningAr: 'يحتوي الكود على مسافات ولا يطابق معيار الباركود التجاري؛ حُفظ الكود نصياً فقط دون توليد صورة باركود.',
    };
  }

  for (let i = 0; i < normalizedCode.length; i++) {
    const ch = normalizedCode.charCodeAt(i);
    if (ch < 33 || ch > 126) {
      return {
        valid: false,
        normalizedCode,
        warningAr: 'يحتوي الكود على أحرف غير قياسية لا تصلح للترميز بالليزر؛ حُفظ الكود كما هو مع تنبيه.',
      };
    }
  }

  const gs1 = parseGS1Barcode(normalizedCode);
  if (gs1.isGS1) {
    const gtinCandidate = gs1.ean13Equivalent || gs1.primaryCode;
    if (/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(gtinCandidate) && !verifyGs1CheckDigit(gtinCandidate)) {
      return {
        valid: false,
        normalizedCode,
        warningAr: 'رقم التحقق (Check Digit) في باركود GS1 غير صحيح؛ تم حفظ الرقم كما هو مع تنبيه دون توليد صورة باركود.',
      };
    }
    const spec = generateBarcodeSpec(normalizedCode, 'AUTO');
    if (!spec) {
      return {
        valid: false,
        normalizedCode,
        warningAr: 'تعذر توليد صورة باركود قياسية لهذا الرمز؛ تم حفظ الرقم كما هو.',
      };
    }
    return {
      valid: true,
      normalizedCode,
      symbology: spec.symbology,
      spec,
    };
  }

  // Check strict GS1 check digit for standard retail numeric lengths (EAN-8, UPC-A, EAN-13, GTIN-14)
  if (/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(normalizedCode) && !verifyGs1CheckDigit(normalizedCode)) {
    const expectedDigit = computeGs1CheckDigit(normalizedCode.slice(0, -1));
    return {
      valid: false,
      normalizedCode,
      warningAr: `رقم التحقق للباركود غير صحيح (الخانة الأخيرة ${normalizedCode.slice(-1)} والمتوقع ${expectedDigit})؛ تم حفظ الكود كما هو دون توليد صورة باركود.`,
    };
  }

  if (normalizedCode.length < 4) {
    return {
      valid: false,
      normalizedCode,
      warningAr: 'الكود أقصر من 4 خانات ولا يكفي لتوليد باركود قياسي؛ تم حفظ الرقم كما هو مع تنبيه.',
    };
  }

  if (normalizedCode.length > 128) {
    return {
      valid: false,
      normalizedCode,
      warningAr: 'طول الباركود يتجاوز الحد القياسي (128 خانة)؛ تم حفظه نصياً فقط.',
    };
  }

  const spec = generateBarcodeSpec(normalizedCode, 'AUTO');
  if (!spec || spec.checksumStatus === 'invalid_fallback_code128') {
    return {
      valid: false,
      normalizedCode,
      warningAr: spec?.warningAr || 'الباركود غير صالح لتوليد صورة قياسية؛ تم حفظ الرقم كما هو مع تنبيه.',
    };
  }

  return {
    valid: true,
    normalizedCode,
    symbology: spec.symbology,
    spec,
  };
}

// ============================================================================
// Merged Bar Runs Helper & Vector / PNG Exporters
// ============================================================================

export function extractBarRuns(bits: string): Array<{ x: number; width: number }> {
  const runs: Array<{ x: number; width: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') {
        i += 1;
      }
      runs.push({ x: start, width: i - start });
    } else {
      i += 1;
    }
  }
  return runs;
}

function escapeXmlText(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderBarcodeSvgMarkup(
  spec: GeneratedBarcodeSpec,
  options: BarcodeSvgOptions = {}
): string {
  const {
    height = 56,
    barWidthPx = 2,
    showText = true,
    fontSize = 13,
    paddingTop = 6,
    paddingBottom = showText ? 20 : 6,
  } = options;

  const qz = spec.quietZoneModules;
  const totalModules = spec.bits.length + qz * 2;
  const svgWidth = totalModules * barWidthPx;
  const svgHeight = paddingTop + height + paddingBottom;
  const runs = extractBarRuns(spec.bits);

  const rects = runs
    .map(
      (r) =>
        `<rect x="${(qz + r.x) * barWidthPx}" y="${paddingTop}" width="${r.width * barWidthPx}" height="${height}" fill="#000000" />`
    )
    .join('');

  const textY = paddingTop + height + Math.max(13, fontSize + 2);
  const textEl = showText
    ? `<text x="${svgWidth / 2}" y="${textY}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="${fontSize}" font-weight="600" letter-spacing="1.2" fill="#000000">${escapeXmlText(spec.encodedValue)}</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}" shape-rendering="crispEdges" role="img" aria-label="Barcode ${escapeXmlText(spec.encodedValue)}"><rect x="0" y="0" width="${svgWidth}" height="${svgHeight}" fill="#FFFFFF" />${rects}${textEl}</svg>`;
}

export function renderBarcodeToCanvas(
  spec: GeneratedBarcodeSpec,
  options: BarcodeSvgOptions = {}
): HTMLCanvasElement {
  const {
    height = 140,
    barWidthPx = 4,
    showText = true,
    fontSize = 26,
    paddingTop = 20,
    paddingBottom = showText ? 46 : 20,
  } = options;

  const qz = spec.quietZoneModules;
  const totalModules = spec.bits.length + qz * 2;
  const width = totalModules * barWidthPx;
  const totalHeight = paddingTop + height + paddingBottom;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Pure white quiet-zone canvas
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);

  // Pure black sharp bars
  ctx.fillStyle = '#000000';
  const runs = extractBarRuns(spec.bits);
  for (const r of runs) {
    ctx.fillRect((qz + r.x) * barWidthPx, paddingTop, r.width * barWidthPx, height);
  }

  if (showText) {
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(spec.encodedValue, width / 2, paddingTop + height + 10);
  }

  return canvas;
}

export function downloadBarcodePng(
  rawCode: string,
  symbology: BarcodeSymbology | 'AUTO' = 'AUTO',
  fileNamePrefix?: string
): boolean {
  const spec = generateBarcodeSpec(rawCode, symbology);
  if (!spec) return false;
  const canvas = renderBarcodeToCanvas(spec, {
    height: 160,
    barWidthPx: 4,
    showText: true,
    fontSize: 28,
  });
  const dataUrl = canvas.toDataURL('image/png');
  const safeCode = spec.encodedValue.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safePrefix = fileNamePrefix ? `${fileNamePrefix.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_')}-` : 'barcode-';
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${safePrefix}${safeCode}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}
