/**
 * Smart, lightweight English auto-capitalization & medical casing formatter
 * for Pharmacology – Drug Encyclopedia.
 *
 * Design guarantees:
 * - Preserves Arabic text, numbers, barcodes, codes, URLs, emails, and dosages (e.g. 500 mg, 5 mg/ml).
 * - Preserves canonical medical abbreviations (API, NSAIDs, DNA, RNA, CYP450, IV, IM, ECG, HbA1c, etc.).
 * - O(1) window formatting around cursor during live typing (no full-text re-scan per keystroke).
 * - Full-text & HTML-tag-safe normalization for paste and database migration.
 */

const CANONICAL_MEDICAL_TERMS: Record<string, string> = {
  // Required by user brief
  api: 'API',
  apis: 'APIs',
  nsaid: 'NSAID',
  nsaids: 'NSAIDs',
  dna: 'DNA',
  rna: 'RNA',
  cyp450: 'CYP450',
  iv: 'IV',
  im: 'IM',
  ecg: 'ECG',
  hba1c: 'HbA1c',

  // Scientific / Mixed-case pharmacology terms
  egfr: 'eGFR',
  mrna: 'mRNA',
  sirna: 'siRNA',
  trna: 'tRNA',
  rrna: 'rRNA',
  mirna: 'miRNA',
  camp: 'cAMP',
  cgmp: 'cGMP',
  ph: 'pH',
  pka: 'pKa',
  pkb: 'pKb',
  ige: 'IgE',
  igg: 'IgG',
  igm: 'IgM',
  iga: 'IgA',
  igd: 'IgD',
  nacl: 'NaCl',
  kcl: 'KCl',
  hcl: 'HCl',
  cacl2: 'CaCl2',
  mgcl2: 'MgCl2',
  mgso4: 'MgSO4',
  caco3: 'CaCO3',
  nahco3: 'NaHCO3',
  feso4: 'FeSO4',
  h2o: 'H2O',
  co2: 'CO2',
  o2: 'O2',
  spo2: 'SpO2',
  pao2: 'PaO2',
  paco2: 'PaCO2',
  sao2: 'SaO2',
  vo2: 'VO2',
  coq10: 'CoQ10',
  hbf: 'HbF',
  hbs: 'HbS',
  rhd: 'RhD',
  g6pd: 'G6PD',
  cmax: 'Cmax',
  tmax: 'Tmax',
  ddpcr: 'ddPCR',
  qpcr: 'qPCR',

  // Common uppercase clinical & pharmacological acronyms
  fda: 'FDA',
  ema: 'EMA',
  nhs: 'NHS',
  sfda: 'SFDA',
  who: 'WHO',
  cdc: 'CDC',
  bnf: 'BNF',
  usp: 'USP',
  cns: 'CNS',
  pns: 'PNS',
  cvs: 'CVS',
  git: 'GIT',
  uti: 'UTI',
  icu: 'ICU',
  nicu: 'NICU',
  er: 'ER',
  xr: 'XR',
  sr: 'SR',
  cr: 'CR',
  mr: 'MR',
  dr: 'DR',
  xl: 'XL',
  la: 'LA',
  ds: 'DS',
  od: 'OD',
  bd: 'BD',
  bid: 'BID',
  tid: 'TID',
  qid: 'QID',
  hs: 'HS',
  prn: 'PRN',
  po: 'PO',
  sc: 'SC',
  sq: 'SQ',
  sl: 'SL',
  ivig: 'IVIG',
  otc: 'OTC',
  pom: 'POM',
  rx: 'Rx',
  gfr: 'GFR',
  bmi: 'BMI',
  bsa: 'BSA',
  bp: 'BP',
  hr: 'HR',
  ast: 'AST',
  alt: 'ALT',
  alp: 'ALP',
  cbc: 'CBC',
  wbc: 'WBC',
  rbc: 'RBC',
  inr: 'INR',
  ptt: 'PTT',
  aptt: 'aPTT',
  tsh: 'TSH',
  ldl: 'LDL',
  hdl: 'HDL',
  vldl: 'VLDL',
  bun: 'BUN',
  copd: 'COPD',
  dm: 'DM',
  htn: 'HTN',
  hf: 'HF',
  af: 'AF',
  mi: 'MI',
  dvt: 'DVT',
  pe: 'PE',
  gerd: 'GERD',
  pud: 'PUD',
  ibd: 'IBD',
  ibs: 'IBS',
  bph: 'BPH',
  ckd: 'CKD',
  aki: 'AKI',
  adhd: 'ADHD',
  ocd: 'OCD',
  gad: 'GAD',
  mdd: 'MDD',
  ssri: 'SSRI',
  ssris: 'SSRIs',
  snri: 'SNRI',
  snris: 'SNRIs',
  tca: 'TCA',
  tcas: 'TCAs',
  maoi: 'MAOI',
  maois: 'MAOIs',
  ace: 'ACE',
  acei: 'ACEI',
  arb: 'ARB',
  arbs: 'ARBs',
  ccb: 'CCB',
  ccbs: 'CCBs',
  ppi: 'PPI',
  ppis: 'PPIs',
  gaba: 'GABA',
  nmda: 'NMDA',
  atp: 'ATP',
  adp: 'ADP',
  nadh: 'NADH',
  cyp: 'CYP',
  mri: 'MRI',
  ct: 'CT',
  ekg: 'EKG',
  eeg: 'EEG',
  emg: 'EMG',
  auc: 'AUC',
  hiv: 'HIV',
  hbv: 'HBV',
  hcv: 'HCV',
  tb: 'TB',
  mrsa: 'MRSA',
  vre: 'VRE',
  sle: 'SLE',
  als: 'ALS',
  elisa: 'ELISA',
  ent: 'ENT',
  iu: 'IU',
  gtin: 'GTIN',
  ean: 'EAN',
  upc: 'UPC',
  gs1: 'GS1',
  cox: 'COX',
  covid: 'COVID',
  sar: 'SAR',
  usd: 'USD',
  eur: 'EUR',
  gbp: 'GBP',
};

const PLURALIZABLE_ACRONYMS = new Set([
  'API',
  'NSAID',
  'SSRI',
  'SNRI',
  'TCA',
  'MAOI',
  'ARB',
  'CCB',
  'PPI',
  'ACEI',
]);

// Common short non-acronym English words (2-4 chars) so CapsLock words like "TAKE" or "WITH" normalize cleanly
const COMMON_SHORT_ENGLISH_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'have',
  'been',
  'will',
  'your',
  'take',
  'once',
  'each',
  'dose',
  'oral',
  'only',
  'when',
  'used',
  'into',
  'over',
  'also',
  'then',
  'than',
  'some',
  'such',
  'more',
  'most',
  'very',
  'well',
  'upon',
  'days',
  'week',
  'year',
  'pain',
  'mild',
  'drug',
  'care',
  'high',
  'low',
  'good',
  'side',
  'same',
  'both',
  'does',
  'must',
  'give',
  'kept',
  'keep',
  'form',
  'food',
  'meal',
  'milk',
  'body',
  'skin',
  'eyes',
  'ears',
  'nose',
  'neck',
  'lung',
  'bone',
  'rate',
  'test',
  'case',
  'type',
  'name',
  'note',
  'time',
  'hour',
  'life',
  'half',
  'less',
  'plus',
  'near',
  'none',
  'wait',
  'not',
  'are',
  'was',
  'but',
  'can',
  'all',
  'any',
  'may',
  'per',
  'one',
  'two',
  'six',
  'ten',
  'use',
  'see',
  'off',
  'out',
  'few',
  'too',
  'now',
  'new',
  'old',
  'bad',
  'red',
  'hot',
  'wet',
  'dry',
  'due',
  'via',
  'non',
  'pre',
  'sub',
  'anti',
  'post',
  'into',
  'onto',
  'they',
  'them',
  'their',
  'what',
  'whom',
  'were',
]);

// Dosage / scientific units that MUST preserve lowercase form in dosages like "500 mg" or "5 mg/ml"
const CANONICAL_DOSAGE_UNITS: Record<string, string> = {
  mg: 'mg',
  mcg: 'mcg',
  ug: 'ug',
  kg: 'kg',
  gm: 'gm',
  ml: 'ml',
  dl: 'dl',
  ul: 'ul',
  mmol: 'mmol',
  mol: 'mol',
  umol: 'umol',
  nmol: 'nmol',
  meq: 'mEq',
  kcal: 'kcal',
  cm: 'cm',
  mm: 'mm',
  um: 'um',
  nm: 'nm',
  hrs: 'hrs',
  min: 'min',
  mins: 'mins',
  sec: 'sec',
  secs: 'secs',
  wks: 'wks',
  mos: 'mos',
  yrs: 'yrs',
  iu: 'IU',
};

// Single-letter or ambiguous units only kept lowercase when clearly part of a dosage (digit before or unit slash)
const CONTEXTUAL_DOSAGE_UNITS = new Set(['g', 'l', 'u', 'hr', 'wk', 'mo', 'yr', 'tab', 'tabs', 'cap', 'caps']);

const KNOWN_TLDS = new Set([
  'com',
  'org',
  'net',
  'edu',
  'gov',
  'sa',
  'uk',
  'de',
  'fr',
  'io',
  'ai',
  'app',
  'dev',
  'info',
  'med',
  'html',
  'htm',
  'pdf',
  'php',
  'asp',
  'jsp',
]);

const URL_OR_EMAIL_SPAN_RE =
  /(?:https?:\/\/[^\s<>"']+|ftp:\/\/[^\s<>"']+|mailto:[^\s<>"']+|www\.[^\s<>"']+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:com|org|net|edu|gov|sa|uk|io|ai|app|dev|info)(?:\/[^\s<>"']*)?)/gi;

function isAllAsciiUpper(str: string): boolean {
  return /^[A-Z0-9-]+$/.test(str) && /[A-Z]/.test(str);
}

function isDosageSlashUnitSegment(fullText: string, wordStart: number, wordEnd: number, lowerWord: string): boolean {
  const before = fullText.slice(Math.max(0, wordStart - 16), wordStart);
  const after = fullText.slice(wordEnd, Math.min(fullText.length, wordEnd + 16));

  // e.g. "500 mg", "5.5 g", "2 l", "10 ml"
  const precededByNumber = /\d(?:\.\d+)?\s*$/.test(before);
  // e.g. "mg/ml", "mg/kg", "mcg/kg/min", "mmol/l"
  const slashBeforeUnit = /(?:^|[^A-Za-z])(mg|mcg|ug|g|kg|ml|dl|l|ul|mmol|meq|iu|units|w|v)\s*\/\s*$/i.test(before);
  const slashAfterUnit = /^\s*\/\s*(mg|mcg|ug|g|kg|ml|dl|l|ul|mmol|meq|hr|h|min|day|d|wk|v|w)\b/i.test(after);

  if (CANONICAL_DOSAGE_UNITS[lowerWord]) {
    if (lowerWord === 'iu') {
      // Only enforce 'IU' if clearly dosage/all-caps context or preceded by number
      return precededByNumber || slashBeforeUnit || slashAfterUnit;
    }
    // Always preserve medical dosage units like mg, mcg, ml, mmol, kg, kcal cleanly
    return true;
  }

  if (CONTEXTUAL_DOSAGE_UNITS.has(lowerWord)) {
    return precededByNumber || slashBeforeUnit || slashAfterUnit;
  }

  return false;
}

function matchDynamicMedicalCode(word: string): string | null {
  const lower = word.toLowerCase();
  // CYP enzymes: CYP450, CYP3A4, CYP2D6, CYP2C19, CYP1A2, CYP2C9, CYP2E1
  if (/^cyp\d[a-z]\d*$/i.test(lower) || /^cyp\d{2,4}$/i.test(lower)) {
    return word.toUpperCase();
  }
  // Vitamins like B12, B6, D3, B1, B2, K1, K2 when short
  if (/^[bdk]\d{1,2}$/i.test(lower)) {
    return word.toUpperCase();
  }
  // COX-1, COX-2, 5-HT3, IL-6, COVID-19
  if (/^cox-[12]$/i.test(lower)) {
    return word.toUpperCase();
  }
  if (/^covid-19$/i.test(lower)) {
    return 'COVID-19';
  }
  if (/^5-ht\d*$/i.test(lower)) {
    return word.toUpperCase();
  }
  return null;
}

/**
 * Formats a single Latin word token given its surrounding text context.
 */
function formatSingleEnglishToken(
  word: string,
  fullText: string,
  wordStart: number,
  wordEnd: number
): string {
  if (!word || !/[A-Za-z]/.test(word)) return word;

  // Skip tokens containing underscores (likely internal IDs/codes)
  if (word.includes('_')) return word;

  const lower = word.toLowerCase();

  // 1. Check canonical medical abbreviations & scientific terms first
  if (CANONICAL_MEDICAL_TERMS[lower]) {
    // Special care for short words in English text like "dr" vs "Dr.", "am"/"in" aren't in map
    return CANONICAL_MEDICAL_TERMS[lower];
  }

  const dynamicMed = matchDynamicMedicalCode(word);
  if (dynamicMed) return dynamicMed;

  // 2. Preserve dosage & metric units (500 mg, 5 mg/ml, 50 g, 2 l, etc.)
  if (isDosageSlashUnitSegment(fullText, wordStart, wordEnd, lower)) {
    if (CANONICAL_DOSAGE_UNITS[lower]) {
      return CANONICAL_DOSAGE_UNITS[lower];
    }
    return lower;
  }

  // 3. Skip alphanumeric codes / batch IDs / serials (e.g. "A12B", "LOT99", "X90", "500mg", "10ml")
  if (/\d/.test(word)) {
    // Handle attached dosage like "500mg" or "10ml" -> keep lowercase unit
    const attachedUnitMatch = /^(\d+(?:\.\d+)?)([a-zA-Z]+)$/.exec(word);
    if (attachedUnitMatch) {
      const unitLower = attachedUnitMatch[2].toLowerCase();
      if (CANONICAL_DOSAGE_UNITS[unitLower] || CONTEXTUAL_DOSAGE_UNITS.has(unitLower)) {
        return `${attachedUnitMatch[1]}${CANONICAL_DOSAGE_UNITS[unitLower] || unitLower}`;
      }
    }
    return word;
  }

  // 4. Skip TLD after dot like ".com", ".org" when part of a domain
  if (wordStart > 0 && fullText[wordStart - 1] === '.' && KNOWN_TLDS.has(lower)) {
    return word;
  }

  // 5. Handle contraction/possessive tail (e.g. "Parkinson's", "Crohn's", "don't")
  const apostropheIdx = word.indexOf("'");
  if (apostropheIdx > 0) {
    const head = word.slice(0, apostropheIdx);
    const tail = word.slice(apostropheIdx + 1);
    const formattedHead = formatSingleEnglishToken(head, fullText, wordStart, wordStart + head.length);
    // Keep standard English contractions/possessives ('s, 't, 're, 've, 'll, 'd, 'm) lowercase
    if (/^(s|t|re|ve|ll|d|m)$/i.test(tail)) {
      return `${formattedHead}'${tail.toLowerCase()}`;
    }
    const formattedTail = formatSingleEnglishToken(tail, fullText, wordStart + apostropheIdx + 1, wordEnd);
    return `${formattedHead}'${formattedTail}`;
  }

  // 6. Check prefix-acronym transition during live typing:
  // e.g. user typed "apixaban": keystroke 3 turned "api" -> "API", keystroke 4 produced "APIx"
  // If NOT a pluralizable acronym + 's' (like "APIs", "NSAIDs", "ARBs"), convert "APIx" -> "Apix".
  if (word.length >= 3 && /^[A-Z]{2,}[a-z]+$/.test(word)) {
    const stem = word.replace(/s$/, '');
    if (word.endsWith('s') && PLURALIZABLE_ACRONYMS.has(stem)) {
      return `${stem}s`;
    }
    // Check if prefix before trailing lowercase letters was an acronym and user kept typing a full word
    return `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}`;
  }

  // 7. Handle all-uppercase words (e.g. CapsLock typing or legacy ALL CAPS records)
  if (isAllAsciiUpper(word)) {
    // 1-letter uppercase is fine; 2-4 letter unknown acronyms stay uppercase UNLESS common English word
    if (word.length >= 2 && word.length <= 4 && !COMMON_SHORT_ENGLISH_WORDS.has(lower)) {
      return word;
    }
    // 5+ letter ALL-CAPS words (like METFORMIN, HYDROCHLORIDE, TABLETS) -> Title Case
    return `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}`;
  }

  // 8. Handle inverted CapsLock ("mETFORMIN", "pANADOL") or CapsLock continuation ("MetfoRM", "PanadOL") -> Title Case
  if (
    /^[a-z][A-Z]+$/.test(word) ||
    (/^[a-z]/.test(word) && /[A-Z]{2,}/.test(word)) ||
    /^[A-Z][a-z]+[A-Z]{2,}$/.test(word)
  ) {
    return `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}`;
  }

  // 8b. When a word is complete (followed by delimiter/space or full-text pass), also normalize a stray trailing capital ("TableT")
  const charAfter = fullText[wordEnd];
  const isWordFinalized = wordEnd >= fullText.length ? false : /[\s.?!,;:/)\]]/.test(charAfter);
  if (isWordFinalized && /^[A-Z][a-z]{3,}[A-Z]$/.test(word)) {
    return `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}`;
  }

  // 9. Preserve intentional CamelCase brand/manufacturer names that ALREADY start uppercase (e.g. AstraZeneca, GlaxoSmithKline)
  if (/^[A-Z]/.test(word)) {
    return word;
  }

  // 10. Standard lowercase English word (e.g. "metformin" -> "Metformin")
  return `${word[0].toUpperCase()}${word.slice(1)}`;
}

function formatPlainSegment(segment: string): string {
  if (!segment || !/[A-Za-z]/.test(segment)) return segment;

  // Match words including optional alphanumeric/apostrophe inside, separated cleanly from punctuation/Arabic/spaces
  return segment.replace(/[A-Za-z0-9]+(?:'[A-Za-z]+)*/g, (token, offset: number) => {
    return formatSingleEnglishToken(token, segment, offset, offset + token.length);
  });
}

/**
 * Full-text intelligent English capitalization preserving URLs, emails, dosages, medical acronyms, and Arabic text.
 */
export function formatEnglishMedicalText(input: string): string {
  if (!input || !/[a-zA-Z]/.test(input)) return input;

  // Protect GS1 / raw barcode prefixes or pure barcode-like strings
  const trimmed = input.trim();
  if (/^(?:\(01\)|\]d2)/i.test(trimmed)) return input;
  if (/^[0-9]{6,}$/.test(trimmed)) return input;

  let result = '';
  let lastIdx = 0;
  URL_OR_EMAIL_SPAN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_OR_EMAIL_SPAN_RE.exec(input)) !== null) {
    if (match.index > lastIdx) {
      result += formatPlainSegment(input.slice(lastIdx, match.index));
    }
    result += match[0];
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < input.length) {
    result += formatPlainSegment(input.slice(lastIdx));
  }

  return result;
}

/**
 * HTML-aware formatter: preserves all HTML tags, attributes, and HTML entities (&amp;, &nbsp;, etc.)
 * while formatting visible English text nodes inside HTML strings.
 */
export function formatRichHtmlEnglishText(input: string): string {
  if (!input || !/[a-zA-Z]/.test(input)) return input;

  // Fast path: no HTML tags at all
  if (!input.includes('<') && !input.includes('&')) {
    return formatEnglishMedicalText(input);
  }

  // Split by HTML tags or HTML character entities so neither tags nor &entities; are touched
  const parts = input.split(/(<[^>]*>|&[a-zA-Z0-9#]+;)/g);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (
      (part.startsWith('<') && part.endsWith('>')) ||
      (part.startsWith('&') && part.endsWith(';') && /^&[a-zA-Z0-9#]+;$/.test(part))
    ) {
      out += part;
    } else {
      out += formatEnglishMedicalText(part);
    }
  }
  return out;
}

function isIndexInsideProtectedSpan(text: string, index: number): boolean {
  URL_OR_EMAIL_SPAN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_OR_EMAIL_SPAN_RE.exec(text)) !== null) {
    if (index >= m.index && index <= m.index + m[0].length) {
      return true;
    }
    if (m.index > index) break;
  }
  return false;
}

/**
 * Incremental O(1) live-typing formatter around the active caret position.
 * Only inspects a small window around the cursor instead of scanning a multi-paragraph document.
 */
export function formatEnglishAroundCursor(
  value: string,
  cursorPos: number,
  inputType?: string
): { value: string; cursorPos: number; changed: boolean } {
  if (!value || cursorPos <= 0 || !/[A-Za-z]/.test(value)) {
    return { value, cursorPos, changed: false };
  }

  // Never alter text when user is actively deleting/backspacing or navigating
  if (inputType && inputType.startsWith('delete')) {
    return { value, cursorPos, changed: false };
  }

  // Skip raw GS1 / barcode prefixes
  if (/^\s*(?:\(01\)|\]d2)/i.test(value)) {
    return { value, cursorPos, changed: false };
  }

  // Handle paste or multi-character insert cleanly across full string while preserving caret offset
  if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') {
    const beforeCursor = value.slice(0, cursorPos);
    const formattedBefore = formatEnglishMedicalText(beforeCursor);
    const formattedAll = formatEnglishMedicalText(value);
    if (formattedAll === value) {
      return { value, cursorPos, changed: false };
    }
    return {
      value: formattedAll,
      cursorPos: Math.min(formattedAll.length, formattedBefore.length),
      changed: true,
    };
  }

  const clampedCursor = Math.max(0, Math.min(cursorPos, value.length));

  // Extract a bounded local window around the cursor (~48 chars left, ~24 chars right) aligned to token boundaries
  let winStart = Math.max(0, clampedCursor - 48);
  while (winStart > 0 && !/\s/.test(value[winStart - 1])) {
    winStart--;
  }
  let winEnd = Math.min(value.length, clampedCursor + 24);
  while (winEnd < value.length && !/\s/.test(value[winEnd])) {
    winEnd++;
  }

  // Quick bailout if the active local window looks like a URL or email
  const windowSlice = value.slice(winStart, winEnd);
  if (!/[A-Za-z]/.test(windowSlice)) {
    return { value, cursorPos, changed: false };
  }
  if (isIndexInsideProtectedSpan(windowSlice, clampedCursor - winStart)) {
    return { value, cursorPos, changed: false };
  }

  // Avoid breaking while user is typing the first chars of "www." or "https:"
  const tokenBeforeCursor = value.slice(winStart, clampedCursor).split(/\s+/).pop() || '';
  if (/^(?:https?:?|ftps?:?|www\.|mailto:)/i.test(tokenBeforeCursor) || tokenBeforeCursor.includes('@')) {
    return { value, cursorPos, changed: false };
  }

  // Find the active word token touching or just before cursor inside the window
  const leftPart = value.slice(winStart, clampedCursor);
  // Look backward to find token start (stop at whitespace, punctuation, Arabic, etc., allowing apostrophes inside word)
  let localTokenStart = leftPart.length;
  while (localTokenStart > 0 && /[A-Za-z0-9']/.test(leftPart[localTokenStart - 1])) {
    localTokenStart--;
  }

  // If user just typed a space or sentence delimiter (. ? !), also normalize the word immediately preceding it
  let scanEnd = clampedCursor;
  while (scanEnd < winEnd && /[A-Za-z0-9']/.test(value[scanEnd])) {
    scanEnd++;
  }

  let absStart = winStart + localTokenStart;
  if (localTokenStart === leftPart.length && leftPart.length > 0 && /[\s.?!,;:)]/.test(leftPart[leftPart.length - 1])) {
    // Cursor is right after space or delimiter; include the just-completed word immediately to the left
    let prevEnd = leftPart.length;
    while (prevEnd > 0 && /[\s.?!,;:)]/.test(leftPart[prevEnd - 1])) {
      prevEnd--;
    }
    let prevStart = prevEnd;
    while (prevStart > 0 && /[A-Za-z0-9']/.test(leftPart[prevStart - 1])) {
      prevStart--;
    }
    absStart = winStart + prevStart;
  }

  const targetSlice = value.slice(absStart, scanEnd);
  if (!/[A-Za-z]/.test(targetSlice)) {
    return { value, cursorPos, changed: false };
  }

  // Provide small preceding context (up to 18 chars) & trailing context (4 chars) so dosage & finalized-word checks are accurate
  const ctxLeadStart = Math.max(0, absStart - 18);
  const leadingCtx = value.slice(ctxLeadStart, absStart);
  const trailingCtx = value.slice(scanEnd, Math.min(value.length, scanEnd + 4));

  // Format targetSlice using leadingCtx + trailingCtx for dosage/URL/finalized-word context awareness
  const combined = leadingCtx + targetSlice + trailingCtx;
  const formattedTarget = targetSlice.replace(/[A-Za-z0-9]+(?:'[A-Za-z]+)*/g, (tok, offset: number) => {
    const tokStartInCombined = leadingCtx.length + offset;
    return formatSingleEnglishToken(tok, combined, tokStartInCombined, tokStartInCombined + tok.length);
  });

  if (formattedTarget === targetSlice) {
    return { value, cursorPos, changed: false };
  }

  const nextValue = `${value.slice(0, absStart)}${formattedTarget}${value.slice(scanEnd)}`;
  const lenDelta = formattedTarget.length - targetSlice.length;
  const nextCursor = Math.max(0, Math.min(nextValue.length, clampedCursor + lenDelta));
  return {
    value: nextValue,
    cursorPos: nextCursor,
    changed: true,
  };
}
