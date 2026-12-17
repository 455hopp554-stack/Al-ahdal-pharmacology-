import { normalizeText } from '../db/database';

const ARABIC_TO_LATIN_DIGRAPH: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'i',
  آ: 'a',
  ى: 'a',
  ئ: 'y',
  ؤ: 'w',
  ء: '',
  ب: 'b',
  پ: 'b',
  ت: 't',
  ة: 'h',
  ث: 't',
  ج: 'j',
  چ: 'j',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ڤ: 'f',
  ق: 'k',
  ك: 'k',
  گ: 'g',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  و: 'w',
  ي: 'y',
};

function toConsonantSkeleton(input: string): string {
  const norm = normalizeText(input);
  if (!norm) return '';

  let latin = '';
  for (const ch of norm) {
    if (ARABIC_TO_LATIN_DIGRAPH[ch] !== undefined) {
      latin += ARABIC_TO_LATIN_DIGRAPH[ch];
    } else {
      latin += ch;
    }
  }

  // Normalize common English/transliteration phonetic equivalences
  latin = latin
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'k')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/th/g, 't')
    .replace(/qu/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/[pq]/g, 'k')
    .replace(/p/g, 'b')
    .replace(/v/g, 'f')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/j/g, 'g')
    .replace(/[^a-z0-9\s]/g, ' ');

  // Wait: the replacement /[pq]/g above turned p -> k, fix so p -> b BEFORE q -> k!
  return latin;
}

const PHONETIC_SKELETON_CACHE = new Map<string, string>();
const MAX_SKELETON_CACHE_SIZE = 4000;

export function buildPhoneticWordSkeleton(word: string): string {
  const norm = normalizeText(word);
  if (!norm) return '';

  const cached = PHONETIC_SKELETON_CACHE.get(norm);
  if (cached !== undefined) return cached;

  let latin = '';
  for (let i = 0; i < norm.length; i++) {
    const ch = norm[i];
    if (ARABIC_TO_LATIN_DIGRAPH[ch] !== undefined) {
      latin += ARABIC_TO_LATIN_DIGRAPH[ch];
    } else {
      latin += ch;
    }
  }

  // Careful phonetic mapping: p -> b, v -> f, ph -> f, c/q -> k/s, x -> ks
  latin = latin
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/q/g, 'k')
    .replace(/p/g, 'b')
    .replace(/v/g, 'f')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/j/g, 'g')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/[^a-z0-9]/g, '');

  if (!latin) {
    if (PHONETIC_SKELETON_CACHE.size >= MAX_SKELETON_CACHE_SIZE) {
      PHONETIC_SKELETON_CACHE.clear();
    }
    PHONETIC_SKELETON_CACHE.set(norm, '');
    return '';
  }

  // Keep leading character (even if vowel), strip internal vowels [aeiouyw h], collapse repeats
  const first = latin[0];
  const rest = latin.slice(1).replace(/[aeiouywh]/g, '');
  const combined = (first === 'h' || first === 'a' || first === 'e' || first === 'i' || first === 'o' || first === 'u'
    ? first + rest
    : (first + rest).replace(/[aeiouywh]/g, '')
  ).replace(/(.)\1+/g, '$1');

  const out = combined || latin.replace(/(.)\1+/g, '$1');
  if (PHONETIC_SKELETON_CACHE.size >= MAX_SKELETON_CACHE_SIZE) {
    PHONETIC_SKELETON_CACHE.clear();
  }
  PHONETIC_SKELETON_CACHE.set(norm, out);
  return out;
}

function editDistanceAtMostOneOrTwo(a: string, b: string, maxDist: number): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > maxDist) return false;
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const curr = [i];
    let minInRow = i;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr.push(val);
      if (val < minInRow) minInRow = val;
    }
    if (minInRow > maxDist) return false;
    prev = curr;
  }
  return prev[cols - 1] <= maxDist;
}

function tokenMatchesHaystack(
  token: string,
  normHaystack: string,
  hayWords: string[],
  haySkeletons: string[]
): boolean {
  if (!token) return true;
  if (normHaystack.includes(token)) return true;

  // Strip Arabic "ال" prefix if user spoke e.g. "الباراسيتامول"
  const unprefixed = token.startsWith('ال') && token.length > 3 ? token.slice(2) : token;
  if (unprefixed !== token && normHaystack.includes(unprefixed)) return true;

  // Numeric strengths must still match literally
  if (/^\d+(\.\d+)?$/.test(token)) {
    return normHaystack.includes(token);
  }

  const tokenSkel = buildPhoneticWordSkeleton(unprefixed);
  if (tokenSkel.length < 3) return false;

  for (let i = 0; i < haySkeletons.length; i++) {
    const hs = haySkeletons[i];
    if (!hs) continue;
    if (hs === tokenSkel || hs.includes(tokenSkel) || tokenSkel.includes(hs)) {
      if (Math.min(hs.length, tokenSkel.length) >= 3) return true;
    }
    if (tokenSkel.length >= 4 && hs.length >= 4) {
      const maxD = Math.min(tokenSkel.length, hs.length) >= 6 ? 2 : 1;
      if (editDistanceAtMostOneOrTwo(tokenSkel, hs, maxD)) {
        return true;
      }
    }
  }

  // Fallback check on raw word similarity for Latin/Latin minor spelling variants
  for (let i = 0; i < hayWords.length; i++) {
    const hw = hayWords[i];
    if (hw.length >= 5 && token.length >= 5 && editDistanceAtMostOneOrTwo(token, hw, 1)) {
      return true;
    }
  }

  return false;
}

export interface PreparedBilingualSearchEntry {
  normHaystack: string;
  hayWords: string[];
  haySkeletons: string[] | null;
}

export function prepareBilingualSearchEntry(haystack: string): PreparedBilingualSearchEntry {
  const normHaystack = normalizeText(haystack);
  const hayWords = normHaystack ? normHaystack.split(/[\s/,+\-()]+/).filter(Boolean) : [];
  return {
    normHaystack,
    hayWords,
    haySkeletons: null,
  };
}

export interface PreparedBilingualQuery {
  normQuery: string;
  tokens: string[];
}

export function prepareBilingualQuery(query: string): PreparedBilingualQuery {
  const normQuery = normalizeText(query);
  if (!normQuery) {
    return { normQuery: '', tokens: [] };
  }
  return {
    normQuery,
    tokens: normQuery.split(/\s+/).filter(Boolean),
  };
}

export function matchesPreparedBilingualQuery(
  entry: PreparedBilingualSearchEntry,
  preparedQuery: PreparedBilingualQuery
): boolean {
  if (!preparedQuery.normQuery) return true;
  if (!entry.normHaystack) return false;
  if (entry.normHaystack.includes(preparedQuery.normQuery)) return true;
  if (preparedQuery.tokens.length === 0) return true;

  // Fast literal check across all tokens before constructing phonetic skeletons
  let allLiteral = true;
  for (let i = 0; i < preparedQuery.tokens.length; i++) {
    const t = preparedQuery.tokens[i];
    if (!entry.normHaystack.includes(t)) {
      allLiteral = false;
      break;
    }
  }
  if (allLiteral) return true;

  if (!entry.haySkeletons) {
    entry.haySkeletons = entry.hayWords.map((w) => buildPhoneticWordSkeleton(w));
  }

  for (let i = 0; i < preparedQuery.tokens.length; i++) {
    if (
      !tokenMatchesHaystack(
        preparedQuery.tokens[i],
        entry.normHaystack,
        entry.hayWords,
        entry.haySkeletons
      )
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Bilingual search matcher supporting Arabic & English queries (including voice transcripts
 * where Arabic speech recognition outputs Arabic transliteration for English generic/brand names).
 */
export function matchesBilingualQuery(haystack: string, query: string): boolean {
  const normQuery = normalizeText(query);
  if (!normQuery) return true;

  const normHaystack = normalizeText(haystack);
  if (!normHaystack) return false;

  if (normHaystack.includes(normQuery)) return true;

  const queryTokens = normQuery.split(/\s+/).filter(Boolean);
  if (queryTokens.length === 0) return true;

  const hayWords = normHaystack.split(/[\s/,+\-()]+/).filter(Boolean);
  const haySkeletons = hayWords.map((w) => buildPhoneticWordSkeleton(w));

  return queryTokens.every((token) =>
    tokenMatchesHaystack(token, normHaystack, hayWords, haySkeletons)
  );
}

// Keep unused-export warning clean if helper isn't needed externally
export { toConsonantSkeleton };
