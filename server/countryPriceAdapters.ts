import {
  DEFAULT_COUNTRY_CODE,
  getCountryMarketByCode,
  getDefaultPriceSourceForCountry,
  getPriceSourcesForCountry,
  isValidSourceForCountry,
  normalizeCountryCode,
  type CountryPriceSourceId,
} from '../shared/countryMarkets.ts';
import {
  BROWSER_HEADERS,
  assertSafeExternalFetchUrl,
  buildEnglishBrandSearchCandidates,
  buildEnglishScientificSearchCandidates,
  buildSearchTermsForRetail,
  decodeHtmlEntities,
  deduplicatePriceOffers,
  extractPackDescriptorFromTitle,
  extractPackNumbers,
  extractStrengthDescriptorFromTitle,
  formatPriceNumber,
  normalizeSearchInputToEnglish,
  sanitizeHttpUrl,
  scoreRetailProductMatch,
  strengthsCompatible,
  stripTags,
  type AllowedPriceOffer,
  type PriceSearchSourceId,
  type PriceSourceAuditItem,
  type SfdaPriceLookupResultPayload,
  type SfdaPriceSearchInput,
} from './sfdaPriceEngine.ts';

const DATASET_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface EgyptDrugRow {
  commercial_name_en?: string;
  commercial_name_ar?: string;
  scientific_name?: string;
  manufacturer?: string;
  drug_class?: string;
  route?: string;
  price_egp?: number | string | null;
}

interface CostPlusDrugRow {
  medication_name?: string;
  brand_name?: string;
  form?: string;
  strength?: string;
  pill_size?: string;
  rx_otc?: string;
  sample_pack_size?: number | string;
  url?: string;
  cpd_channel?: {
    currency?: string;
    price_per_unit?: string | number;
    sample_pricing?: Array<{
      sample_pack_size?: number;
      sample_pack_price_total_to_patient_without_shipping?: string | number;
      sample_pack_price_with_shipping?: string | number;
    }>;
  };
}

let egyptDatasetCache: { data: EgyptDrugRow[]; loadedAt: number } | null = null;
let egyptDatasetInflight: Promise<EgyptDrugRow[]> | null = null;

let costPlusDatasetCache: { data: CostPlusDrugRow[]; loadedAt: number } | null = null;
let costPlusDatasetInflight: Promise<CostPlusDrugRow[]> | null = null;

export interface LiveFxLookupResult {
  available: boolean;
  base: string;
  target: string;
  rate: number | null;
  sourceName: string;
  sourceUrl: string;
  rateDate: string;
  fetchedAt: string;
  error?: string;
}

const fxServerCache = new Map<
  string,
  { rates: Record<string, number>; rateDate: string; fetchedAt: number }
>();
const fxServerInflight = new Map<
  string,
  Promise<{ rates: Record<string, number>; rateDate: string; fetchedAt: number } | null>
>();

function formatFxNumber(raw: number | string | null | undefined, currencyCode: string): string | null {
  const decimals = currencyCode === 'KWD' || currencyCode === 'JOD' || currencyCode === 'BHD' || currencyCode === 'OMR' ? 3 : 2;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0 || num > 1_000_000) return null;
  if (num < 1 && decimals === 2) {
    return num.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  }
  return formatPriceNumber(num, decimals);
}

function getSourceLabelAr(countryCode: string, sourceId: CountryPriceSourceId): string {
  const specs = getPriceSourcesForCountry(countryCode);
  return specs.find((s) => s.id === sourceId)?.label || specs[0]?.label || 'السوق الدوائي المحلي';
}

function getCurrencyDecimalCount(currencyCode: string): number {
  return currencyCode === 'KWD' || currencyCode === 'JOD' || currencyCode === 'BHD' || currencyCode === 'OMR'
    ? 3
    : 2;
}

function isCurrencyCodeCompatible(foundRaw: string | undefined | null, expectedCurrency: string): boolean {
  const clean = (foundRaw || '').trim().toUpperCase();
  if (!clean) return false;
  if (clean === expectedCurrency) return true;
  if (expectedCurrency === 'KWD' && (clean === 'KD' || clean === 'د.ك')) return true;
  if (expectedCurrency === 'AED' && (clean === 'DHS' || clean === 'د.إ')) return true;
  if (expectedCurrency === 'EGP' && (clean === 'LE' || clean === 'E.P' || clean === 'ج.م')) return true;
  if (expectedCurrency === 'JOD' && (clean === 'JD' || clean === 'د.أ')) return true;
  if (expectedCurrency === 'USD' && (clean === '$' || clean === 'US$')) return true;
  return false;
}

async function fetchPageProductSignalWithCurrency(
  url: string,
  expectedCurrency: string
): Promise<{
  title?: string;
  price?: string;
  currency?: string;
  matchedPack?: string;
} | null> {
  const safeUrl = await assertSafeExternalFetchUrl(url);
  if (!safeUrl) return null;
  try {
    const res = await fetch(safeUrl, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7500),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const decimals = getCurrencyDecimalCount(expectedCurrency);

    const ldScripts = [
      ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
    ];
    for (const m of ldScripts) {
      try {
        const parsed = JSON.parse(m[1].trim()) as unknown;
        const nodes = Array.isArray(parsed) ? parsed : [parsed];
        for (const node of nodes) {
          if (!node || typeof node !== 'object') continue;
          const n = node as Record<string, unknown>;
          const offers = n.offers as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
          const firstOffer = Array.isArray(offers) ? offers[0] : offers;
          const offerCur = String(firstOffer?.priceCurrency || '').toUpperCase();
          if (offerCur && isCurrencyCodeCompatible(offerCur, expectedCurrency)) {
            const p = formatPriceNumber(
              (firstOffer?.price as string | number | undefined) ??
                (firstOffer?.lowPrice as string | number | undefined),
              decimals
            );
            if (p) {
              return {
                title: typeof n.name === 'string' ? stripTags(n.name) : undefined,
                price: p,
                currency: expectedCurrency,
              };
            }
          }
        }
      } catch {
        // ignore invalid JSON-LD
      }
    }

    const metaAmount = html.match(
      /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([^"']+)["']/i
    )?.[1];
    const metaCurrency = html.match(
      /<meta[^>]+property=["']product:price:currency["'][^>]+content=["']([^"']+)["']/i
    )?.[1];
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
    if (metaAmount && isCurrencyCodeCompatible(metaCurrency, expectedCurrency)) {
      const p = formatPriceNumber(metaAmount, decimals);
      if (p) {
        return {
          title: ogTitle ? stripTags(ogTitle) : undefined,
          price: p,
          currency: expectedCurrency,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function derefNuxtNode(pool: unknown[], node: unknown, depth = 0, visited = new Set<number>()): unknown {
  if (depth > 8) return node;
  if (typeof node === 'number' && Number.isInteger(node) && node >= 0 && node < pool.length) {
    if (visited.has(node)) return undefined;
    visited.add(node);
    const val = pool[node];
    const resolved = derefNuxtNode(pool, val, depth + 1, visited);
    visited.delete(node);
    return resolved;
  }
  if (Array.isArray(node)) {
    // Nuxt special tagged tuples like ["ShallowReactive", 12] or ["Reactive", 12]
    if (
      node.length === 2 &&
      typeof node[0] === 'string' &&
      /^(ShallowReactive|Reactive|Ref|Set|EmptyRef)$/i.test(node[0])
    ) {
      return derefNuxtNode(pool, node[1], depth + 1, visited);
    }
    return node.map((item) => derefNuxtNode(pool, item, depth + 1, visited));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = derefNuxtNode(pool, v, depth + 1, visited);
    }
    return out;
  }
  return node;
}

function extractJsonArrayAfterKey(text: string, keyPattern: RegExp): string[] {
  const results: string[] = [];
  const rx = new RegExp(keyPattern.source, keyPattern.flags.includes('g') ? keyPattern.flags : `${keyPattern.flags}g`);
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    const startIdx = text.indexOf('[', m.index + m[0].length - 1);
    if (startIdx < 0) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIdx; i < text.length && i < startIdx + 250_000; i++) {
      const ch = text[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          results.push(text.slice(startIdx, i + 1));
          break;
        }
      }
    }
  }
  return results;
}

function extractExtendedPackNumbers(title: string): number[] {
  const base = extractPackNumbers(extractPackDescriptorFromTitle(title));
  if (base.length > 0) return base;
  const extraMatches = [
    ...title.matchAll(/(\d+)\s*(?:'s|s\b|(?:f\.?\s*c\.?\s*)?tabs?(?:lets?)?|(?:hard\s*)?caps?(?:ules?)?|sachets?|vials?|amps?|units?)/gi),
  ];
  return extraMatches.map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
}

// ─── UAE: BinSina AE & LifePharmacy AE ─────────────────────────────────────────

async function fetchBinSinaAeOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('AE', 'binsina_ae');
  const reqBrandCands = buildEnglishBrandSearchCandidates(input.brandName || '');
  const terms = [
    ...reqBrandCands.slice(0, 2),
    ...buildSearchTermsForRetail(input),
  ].filter((t, i, arr) => t && arr.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i).slice(0, 3);
  let lastUrl = 'https://www.binsina.ae/';
  const candidates: Array<{
    score: number;
    title: string;
    price: string;
    originalPrice?: string;
    brand?: string;
    url: string;
  }> = [];

  let anyConnected = false;
  let lastErr = '';

  for (const term of terms) {
    const searchUrl = `https://www.binsina.ae/en/catalogsearch/result/?q=${encodeURIComponent(term)}`;
    lastUrl = searchUrl;
    const safeUrl = await assertSafeExternalFetchUrl(searchUrl);
    if (!safeUrl) continue;

    try {
      const res = await fetch(safeUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      anyConnected = true;
      const html = await res.text();

      // Extract item href map by product name / anchor
      const hrefByLowerTitle = new Map<string, string>();
      const linkMatches = [
        ...html.matchAll(
          /<a[^>]+class=["'][^"']*product-item-link[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
        ),
      ];
      for (const lm of linkMatches) {
        const href = sanitizeHttpUrl(decodeHtmlEntities(lm[1]));
        const title = stripTags(lm[2]);
        if (href && title) {
          hrefByLowerTitle.set(title.toLowerCase(), href);
        }
      }

      // Extract GA4 ecommerce items JSON arrays reliably regardless of surrounding keys
      const ga4Arrays = extractJsonArrayAfterKey(html, /"items"\s*:\s*\[/g);
      for (const arrStr of ga4Arrays) {
        try {
          const items = JSON.parse(arrStr) as Array<{
            item_name?: string;
            price?: number | string;
            discount?: number | string;
            item_brand?: string;
            item_id?: string;
          }>;
          for (const item of items) {
            const title = (item.item_name || '').trim();
            const price = formatPriceNumber(item.price, 2);
            if (!title || !price) continue;
            const matchEval = scoreRetailProductMatch(title, input);
            if (matchEval.rejected) continue;
            let totalScore = matchEval.score;
            const titleLower = title.toLowerCase();
            if (reqBrandCands.some((b) => titleLower.includes(b.toLowerCase()))) {
              totalScore += 85;
            }
            const reqPacks = extractPackNumbers(input.packSize || '');
            const candPacks = extractExtendedPackNumbers(title);
            if (reqPacks.length > 0 && candPacks.length > 0) {
              if (reqPacks.some((n) => candPacks.includes(n))) totalScore += 55;
              else totalScore -= 50;
            }
            if (
              input.manufacturer &&
              item.item_brand &&
              item.item_brand.toLowerCase().includes(input.manufacturer.toLowerCase().slice(0, 5))
            ) {
              totalScore += 15;
            }
            const discountNum = Number(item.discount || 0);
            const priceNum = Number(price);
            const origPrice =
              Number.isFinite(discountNum) && discountNum > 0
                ? formatPriceNumber(priceNum + discountNum, 2) || undefined
                : undefined;
            const resolvedHref =
              hrefByLowerTitle.get(title.toLowerCase()) ||
              [...hrefByLowerTitle.entries()].find(([k]) => k.includes(title.toLowerCase().slice(0, 18)))?.[1] ||
              searchUrl;
            candidates.push({
              score: totalScore,
              title,
              price,
              originalPrice: origPrice,
              brand: item.item_brand,
              url: resolvedHref,
            });
          }
        } catch {
          // ignore malformed GA4 block
        }
      }
      if (candidates.length > 0) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message.slice(0, 120) : 'فشل الاتصال';
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topOffers: AllowedPriceOffer[] = candidates.slice(0, 3).map((c) => ({
    sourceId: 'binsina_ae',
    countryCode: 'AE',
    pharmacyName: 'صيدلية ابن سينا الإمارات (BinSina)',
    price: c.price,
    originalPrice: c.originalPrice,
    discountPrice: c.originalPrice ? c.price : undefined,
    hasDiscount: Boolean(c.originalPrice),
    currency: 'AED',
    priceUnitMode: 'pack',
    packTotalPrice: c.price,
    url: c.url,
    priceType: 'published_retail',
    matchedBrandName: c.title,
    matchedStrength: extractStrengthDescriptorFromTitle(c.title) || undefined,
    matchedPackSize: extractPackDescriptorFromTitle(c.title) || undefined,
    matchedManufacturer: c.brand || undefined,
    fetchedAt: checkedAt,
  }));

  if (topOffers.length > 0) {
    return {
      offers: topOffers,
      audit: {
        id: 'binsina_ae',
        nameAr: sourceLabel,
        status: 'matched',
        noteAr: `تم العثور على ${topOffers.length} سعر مطابق في صيدلية ابن سينا الإمارات (${topOffers[0].price} AED).`,
        url: topOffers[0].url,
      },
    };
  }

  return {
    offers: [],
    audit: {
      id: 'binsina_ae',
      nameAr: sourceLabel,
      status: anyConnected ? 'not_found' : 'error',
      noteAr: anyConnected
        ? 'لم يُعثر على منتج مطابق للاسم والتركيز والشكل في صيدلية ابن سينا الإمارات.'
        : `تعذر الوصول إلى صيدلية ابن سينا الإمارات (${lastErr || 'انقطاع اتصال'}).`,
      url: lastUrl,
    },
  };
}

async function fetchLifePharmacyAeOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('AE', 'lifepharmacy_ae');
  const terms = buildSearchTermsForRetail(input).slice(0, 2);
  let lastUrl = 'https://www.lifepharmacy.com/';
  let anyConnected = false;
  let lastErr = '';

  const candidates: Array<{
    score: number;
    title: string;
    price: string;
    originalPrice?: string;
    url: string;
  }> = [];

  for (const term of terms) {
    const searchUrl = `https://www.lifepharmacy.com/products?search=${encodeURIComponent(term)}`;
    lastUrl = searchUrl;
    const safeUrl = await assertSafeExternalFetchUrl(searchUrl);
    if (!safeUrl) continue;

    try {
      const res = await fetch(safeUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      anyConnected = true;
      const html = await res.text();
      const nuxtMatch = html.match(/<script[^>]+id=["']__NUXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!nuxtMatch?.[1]) continue;
      const pool = JSON.parse(nuxtMatch[1]) as unknown[];
      if (!Array.isArray(pool)) continue;

      for (let i = 0; i < pool.length; i++) {
        const entry = pool[i];
        if (
          entry &&
          typeof entry === 'object' &&
          !Array.isArray(entry) &&
          'title' in entry &&
          'slug' in entry &&
          'prices' in entry
        ) {
          const obj = derefNuxtNode(pool, entry) as Record<string, unknown>;
          const title = typeof obj.title === 'string' ? obj.title.trim() : '';
          const slug = typeof obj.slug === 'string' ? obj.slug.trim() : '';
          const prices = Array.isArray(obj.prices) ? obj.prices : [];
          const aedEntry =
            prices.find(
              (p) =>
                p &&
                typeof p === 'object' &&
                String((p as Record<string, unknown>).currency || '').toUpperCase() === 'AED'
            ) || prices[0];
          const priceBag =
            aedEntry && typeof aedEntry === 'object'
              ? ((aedEntry as Record<string, unknown>).price as Record<string, unknown> | undefined)
              : undefined;
          const regularPrice = formatPriceNumber(priceBag?.regular_price as number | string | undefined, 2);
          const offerPrice = formatPriceNumber(priceBag?.offer_price as number | string | undefined, 2);
          const effectivePrice = offerPrice || regularPrice;
          if (!title || !effectivePrice) continue;

          const matchEval = scoreRetailProductMatch(title, input);
          if (matchEval.rejected) continue;

          const prodUrl = slug
            ? sanitizeHttpUrl(`https://www.lifepharmacy.com/product/${slug.replace(/^\/+/, '')}`) || searchUrl
            : searchUrl;

          candidates.push({
            score: matchEval.score,
            title,
            price: effectivePrice,
            originalPrice:
              offerPrice && regularPrice && Number(regularPrice) > Number(offerPrice)
                ? regularPrice
                : undefined,
            url: prodUrl,
          });
        }
      }
      if (candidates.length > 0) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message.slice(0, 120) : 'فشل الاتصال';
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topOffers: AllowedPriceOffer[] = candidates.slice(0, 3).map((c) => ({
    sourceId: 'lifepharmacy_ae',
    countryCode: 'AE',
    pharmacyName: 'صيدلية لايف الإمارات (Life Pharmacy)',
    price: c.price,
    originalPrice: c.originalPrice,
    discountPrice: c.originalPrice ? c.price : undefined,
    hasDiscount: Boolean(c.originalPrice),
    currency: 'AED',
    priceUnitMode: 'pack',
    packTotalPrice: c.price,
    url: c.url,
    priceType: 'published_retail',
    matchedBrandName: c.title,
    matchedStrength: extractStrengthDescriptorFromTitle(c.title) || undefined,
    matchedPackSize: extractPackDescriptorFromTitle(c.title) || undefined,
    fetchedAt: checkedAt,
  }));

  if (topOffers.length > 0) {
    return {
      offers: topOffers,
      audit: {
        id: 'lifepharmacy_ae',
        nameAr: sourceLabel,
        status: 'matched',
        noteAr: `تم العثور على ${topOffers.length} سعر مطابق في صيدلية لايف الإمارات (${topOffers[0].price} AED).`,
        url: topOffers[0].url,
      },
    };
  }

  return {
    offers: [],
    audit: {
      id: 'lifepharmacy_ae',
      nameAr: sourceLabel,
      status: anyConnected ? 'not_found' : 'error',
      noteAr: anyConnected
        ? 'لم يُعثر على منتج مطابق في نتائج صيدلية لايف الإمارات.'
        : `تعذر الوصول إلى صيدلية لايف الإمارات (${lastErr || 'انقطاع اتصال'}).`,
      url: lastUrl,
    },
  };
}

// ─── Egypt: Official Registered Price JSON DB ───────────────────────────────────

async function loadEgyptDrugsDataset(): Promise<EgyptDrugRow[]> {
  if (egyptDatasetCache && Date.now() - egyptDatasetCache.loadedAt < DATASET_CACHE_TTL_MS) {
    return egyptDatasetCache.data;
  }
  if (!egyptDatasetInflight) {
    egyptDatasetInflight = (async () => {
      const url = await assertSafeExternalFetchUrl(
        'https://raw.githubusercontent.com/karem505/egyptian-drug-database/main/data/egyptian-drugs.json'
      );
      if (!url) throw new Error('Blocked dataset URL');
      const res = await fetch(url, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(18_000),
      });
      if (!res.ok) throw new Error(`Egyptian DB HTTP ${res.status}`);
      const json = (await res.json()) as EgyptDrugRow[];
      if (!Array.isArray(json)) throw new Error('Invalid Egyptian DB payload');
      egyptDatasetCache = { data: json, loadedAt: Date.now() };
      return json;
    })().finally(() => {
      egyptDatasetInflight = null;
    });
  }
  return egyptDatasetInflight;
}

async function fetchEgyptOfficialDbOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('EG', 'eg_drugs_db');
  const datasetUrl = 'https://github.com/karem505/egyptian-drug-database';
  try {
    const rows = await loadEgyptDrugsDataset();
    const brandCands = buildEnglishBrandSearchCandidates(input.brandName || '');
    const sciCands = buildEnglishScientificSearchCandidates(input.genericName || '');
    const reqBrandLower = (input.brandName || '').trim().toLowerCase();
    const reqSciLower = (input.genericName || '').trim().toLowerCase();
    const primaryBrand = (brandCands[0] || reqBrandLower).toLowerCase();
    const coreBrand = (brandCands[1] || brandCands[0] || '').toLowerCase();
    const primarySci = (sciCands[0] || reqSciLower).toLowerCase();
    const reqPacks = extractPackNumbers(input.packSize || '');

    const scored: Array<{ row: EgyptDrugRow; price: string; score: number }> = [];

    for (const row of rows) {
      const price = formatPriceNumber(row.price_egp, 2);
      if (!price) continue;

      const rowEn = (row.commercial_name_en || '').toLowerCase();
      const rowAr = (row.commercial_name_ar || '').toLowerCase();
      const rowSci = (row.scientific_name || '').toLowerCase();
      const rowRoute = (row.route || '').toLowerCase();

      let score = 0;
      let hasNameMatch = false;

      if (primaryBrand && primaryBrand.length >= 3) {
        if (rowEn.includes(primaryBrand)) {
          score += 85;
          hasNameMatch = true;
        } else if (coreBrand && coreBrand.length >= 3 && rowEn.includes(coreBrand)) {
          score += 55;
          hasNameMatch = true;
        }
      }

      if (reqBrandLower && /[\u0600-\u06FF]/.test(reqBrandLower) && rowAr.includes(reqBrandLower)) {
        score += 75;
        hasNameMatch = true;
      }

      if (sciCands.length > 0 && rowSci) {
        if (sciCands.some((sc) => rowSci.includes(sc.toLowerCase()))) {
          score += 55;
          hasNameMatch = true;
        }
      } else if (primarySci && rowSci.includes(primarySci)) {
        score += 50;
        hasNameMatch = true;
      }

      if (!hasNameMatch) continue;

      // Penalize distinct brand variants unless requested
      for (const vw of ['extra', 'night', 'sinus', 'cold', 'flu', 'advance', 'plus', 'forte', 'kids', 'baby', 'junior', 'sr', 'xr', 'extend', 'duo']) {
        const inReq = primaryBrand.includes(vw) || reqBrandLower.includes(vw);
        const inRow = rowEn.includes(vw);
        if (inReq && inRow) score += 20;
        else if (!inReq && inRow) score -= 35;
        else if (inReq && !inRow) score -= 28;
      }

      // Strength check
      if (input.strength) {
        const rowStrength = extractStrengthDescriptorFromTitle(rowEn);
        if (rowStrength) {
          const check = strengthsCompatible(input.strength, rowStrength);
          if (!check.compatible) continue;
          if (check.exact) score += 60;
        } else if (/\d+\s*(mg|g|mcg|iu)/i.test(input.strength)) {
          score -= 10;
        }
      }

      // Dosage form / route check
      if (input.dosageForm) {
        const f = input.dosageForm.toLowerCase();
        const isTopical = /cream|ointment|gel|كريم|مرهم|جل/.test(f);
        const isSyrup = /syrup|suspension|liquid|شراب|معلق/.test(f);
        const isInj = /injection|amp|vial|حقن|أمبول/.test(f);
        const isTabCap = /tablet|cap|قرص|أقراص|كبسول/.test(f);
        if (isTopical && !/cream|oint|gel|topical/i.test(`${rowEn} ${rowRoute}`)) score -= 80;
        if (isSyrup && !/susp|syrup|oral\.liquid|drops/i.test(`${rowEn} ${rowRoute}`)) score -= 70;
        if (isInj && !/vial|amp|inj|parenteral/i.test(`${rowEn} ${rowRoute}`)) score -= 80;
        if (isTabCap && /tab|cap/i.test(rowEn)) score += 35;
      }

      // Pack size check
      if (reqPacks.length > 0) {
        const candPacks = extractExtendedPackNumbers(rowEn);
        if (candPacks.length > 0) {
          if (reqPacks.some((n) => candPacks.includes(n))) score += 50;
          else score -= 45;
        }
      }

      // Manufacturer bonus
      if (
        input.manufacturer &&
        row.manufacturer &&
        row.manufacturer.toLowerCase().includes(input.manufacturer.toLowerCase().slice(0, 5))
      ) {
        score += 18;
      }

      if (score >= 45) {
        scored.push({ row, price, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const topBrandScore = scored[0]?.score || 0;
    const brandFiltered =
      primaryBrand && topBrandScore >= 130
        ? scored.filter((item) => {
            const en = (item.row.commercial_name_en || '').toLowerCase();
            return en.includes(primaryBrand) || (coreBrand && en.includes(coreBrand));
          })
        : scored;

    const topOffers: AllowedPriceOffer[] = brandFiltered.slice(0, 5).map(({ row, price }) => {
      const title = (row.commercial_name_en || row.commercial_name_ar || '').trim();
      return {
        sourceId: 'eg_drugs_db',
        countryCode: 'EG',
        pharmacyName: 'قاعدة أسعار الدواء المصرية (Egyptian Drugs DB)',
        price,
        currency: 'EGP',
        priceUnitMode: 'pack',
        packTotalPrice: price,
        url: datasetUrl,
        priceType: 'official',
        matchedBrandName: title,
        matchedStrength: extractStrengthDescriptorFromTitle(title) || undefined,
        matchedDosageForm: row.route || undefined,
        matchedPackSize: extractPackDescriptorFromTitle(title) || undefined,
        matchedManufacturer: row.manufacturer || undefined,
        fetchedAt: checkedAt,
      };
    });

    if (topOffers.length > 0) {
      return {
        offers: topOffers,
        audit: {
          id: 'eg_drugs_db',
          nameAr: sourceLabel,
          status: 'matched',
          noteAr: `تمت مطابقة ${topOffers.length} سجل دوائي في السوق المصري (${topOffers[0].matchedBrandName} · ${topOffers[0].price} EGP).`,
          url: datasetUrl,
        },
      };
    }

    return {
      offers: [],
      audit: {
        id: 'eg_drugs_db',
        nameAr: sourceLabel,
        status: 'not_found',
        noteAr: 'لم يُعثر على سجل مطابق للاسم والتركيز والشكل الصيدلاني في قاعدة أسعار الدواء المصرية.',
        url: datasetUrl,
      },
    };
  } catch (err) {
    return {
      offers: [],
      audit: {
        id: 'eg_drugs_db',
        nameAr: sourceLabel,
        status: 'error',
        noteAr: `تعذر تحميل قاعدة بيانات الدواء المصرية (${err instanceof Error ? err.message.slice(0, 90) : 'خطأ شبكة'}).`,
        url: datasetUrl,
      },
    };
  }
}

// ─── Kuwait: Spirit Healthcare (spirit.com.kw) ──────────────────────────────────

async function fetchSpiritKwOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('KW', 'spirit_kw');
  const terms = buildSearchTermsForRetail(input).slice(0, 2);
  let lastUrl = 'https://www.spirit.com.kw/en';
  let anyConnected = false;
  let lastErr = '';

  const candidates: Array<{
    score: number;
    title: string;
    price: string;
    originalPrice?: string;
    url: string;
    updatedAt?: string;
  }> = [];

  for (const term of terms) {
    const searchUrl = `https://www.spirit.com.kw/en/products?search=${encodeURIComponent(term)}`;
    lastUrl = searchUrl;
    const safeUrl = await assertSafeExternalFetchUrl(searchUrl);
    if (!safeUrl) continue;

    try {
      const res = await fetch(safeUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      anyConnected = true;
      const html = await res.text();
      const nextMatch = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
      if (!nextMatch?.[1]) continue;

      const parsed = JSON.parse(nextMatch[1]) as {
        props?: {
          pageProps?: {
            products?: {
              data?: Array<{
                name?: string;
                url_key?: string;
                price?: string | number;
                special_price?: string | number | null;
                active_ingredient?: string;
                updated_at?: string;
              }>;
            };
          };
        };
      };

      const rows = parsed?.props?.pageProps?.products?.data || [];
      for (const row of rows) {
        const title = (row.name || '').trim();
        if (!title) continue;

        const matchEval = scoreRetailProductMatch(
          `${title} ${row.active_ingredient || ''}`,
          input
        );
        if (matchEval.rejected) continue;

        const baseNum = formatPriceNumber(row.price, 3);
        const spNum = row.special_price ? formatPriceNumber(row.special_price, 3) : null;
        const effective =
          spNum && baseNum && Number(spNum) > 0 && Number(spNum) < Number(baseNum)
            ? spNum
            : baseNum;
        if (!effective) continue;

        const prodUrl = row.url_key
          ? sanitizeHttpUrl(`https://www.spirit.com.kw/en/product/${row.url_key.replace(/^\/+/, '')}`) || searchUrl
          : searchUrl;

        candidates.push({
          score: matchEval.score,
          title,
          price: effective,
          originalPrice:
            spNum && baseNum && Number(spNum) < Number(baseNum) ? baseNum : undefined,
          url: prodUrl,
          updatedAt: typeof row.updated_at === 'string' ? row.updated_at.slice(0, 10) : undefined,
        });
      }
      if (candidates.length > 0) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message.slice(0, 120) : 'فشل الاتصال';
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topOffers: AllowedPriceOffer[] = candidates.slice(0, 4).map((c) => ({
    sourceId: 'spirit_kw',
    countryCode: 'KW',
    pharmacyName: 'صيدلية سبيريت الكويت (Spirit Healthcare)',
    price: c.price,
    originalPrice: c.originalPrice,
    discountPrice: c.originalPrice ? c.price : undefined,
    hasDiscount: Boolean(c.originalPrice),
    currency: 'KWD',
    priceUnitMode: 'pack',
    packTotalPrice: c.price,
    url: c.url,
    priceType: 'published_retail',
    matchedBrandName: c.title,
    matchedStrength: extractStrengthDescriptorFromTitle(c.title) || undefined,
    matchedPackSize: extractPackDescriptorFromTitle(c.title) || undefined,
    updatedAt: c.updatedAt,
    fetchedAt: checkedAt,
  }));

  if (topOffers.length > 0) {
    return {
      offers: topOffers,
      audit: {
        id: 'spirit_kw',
        nameAr: sourceLabel,
        status: 'matched',
        noteAr: `تم العثور على ${topOffers.length} سعر مطابق في صيدلية سبيريت الكويت (${topOffers[0].price} KWD).`,
        url: topOffers[0].url,
      },
    };
  }

  return {
    offers: [],
    audit: {
      id: 'spirit_kw',
      nameAr: sourceLabel,
      status: anyConnected ? 'not_found' : 'error',
      noteAr: anyConnected
        ? 'لم يُعثر على منتج مطابق في صيدلية سبيريت الكويت.'
        : `تعذر الوصول إلى صيدلية سبيريت الكويت (${lastErr || 'انقطاع اتصال'}).`,
      url: lastUrl,
    },
  };
}

// ─── USA: Medicaid NADAC + Cost Plus Drugs ──────────────────────────────────────

async function fetchMedicaidNadacUsOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('US', 'medicaid_nadac_us');
  const datasetPage = 'https://data.medicaid.gov/dataset/99315a95-37ac-4eee-946a-3c523b4c481e';
  const terms = [
    ...buildEnglishScientificSearchCandidates(input.genericName || ''),
    ...buildEnglishBrandSearchCandidates(input.brandName || ''),
  ].filter(Boolean);

  const uniqueTerms = [...new Set(terms.map((t) => t.toUpperCase()))].slice(0, 2);
  let anyConnected = false;
  let lastErr = '';

  const candidates: Array<{
    score: number;
    desc: string;
    unitPriceStr: string;
    packTotalStr?: string;
    pricingUnit: string;
    asOfDate: string;
  }> = [];

  for (const term of uniqueTerms) {
    const apiUrl = `https://data.medicaid.gov/api/1/datastore/query/eb2a350a-ce8a-5855-822f-14cea6beb91f?conditions[0][property]=ndc_description&conditions[0][value]=${encodeURIComponent(term)}&conditions[0][operator]=contains&limit=18`;
    const safeUrl = await assertSafeExternalFetchUrl(apiUrl);
    if (!safeUrl) continue;
    try {
      const res = await fetch(safeUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      anyConnected = true;
      const json = (await res.json()) as {
        results?: Array<{
          ndc_description?: string;
          nadac_per_unit?: string | number;
          pricing_unit?: string;
          as_of_date?: string;
        }>;
      };
      const rows = Array.isArray(json.results) ? json.results : [];
      const reqPacks = extractPackNumbers(input.packSize || '');

      for (const r of rows) {
        const desc = (r.ndc_description || '').trim();
        const unitNum = Number(r.nadac_per_unit);
        if (!desc || !Number.isFinite(unitNum) || unitNum <= 0) continue;

        let score = 40;
        if (input.strength) {
          const strDesc = extractStrengthDescriptorFromTitle(desc);
          if (strDesc) {
            const chk = strengthsCompatible(input.strength, strDesc);
            if (!chk.compatible) continue;
            if (chk.exact) score += 60;
          }
        }
        if (input.dosageForm) {
          const f = input.dosageForm.toLowerCase();
          if (/tab|قرص|أقراص/.test(f) && /\bTAB(LET)?\b/i.test(desc)) score += 30;
          else if (/cap|كبسول/.test(f) && /\bCAP(SULE)?\b/i.test(desc)) score += 30;
          else if (/inj|حقن/.test(f) && /\b(INJ|VIAL|SOLN)\b/i.test(desc)) score += 25;
        }
        const unitPriceStr = formatFxNumber(unitNum, 'USD') || unitNum.toFixed(4);
        let packTotalStr: string | undefined;
        if (reqPacks.length > 0 && reqPacks[0] > 1 && reqPacks[0] <= 1000) {
          packTotalStr = formatPriceNumber(unitNum * reqPacks[0], 2) || undefined;
        }

        candidates.push({
          score,
          desc,
          unitPriceStr,
          packTotalStr,
          pricingUnit: (r.pricing_unit || 'EA').toUpperCase(),
          asOfDate: (r.as_of_date || '').slice(0, 10),
        });
      }
      if (candidates.length > 0) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message.slice(0, 120) : 'فشل الاتصال';
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topOffers: AllowedPriceOffer[] = candidates.slice(0, 4).map((c) => ({
    sourceId: 'medicaid_nadac_us',
    countryCode: 'US',
    pharmacyName: 'تسعيرة Medicaid NADAC الرسمية (USA)',
    price: c.unitPriceStr,
    currency: 'USD',
    priceUnitMode: 'unit',
    unitPrice: c.unitPriceStr,
    packTotalPrice: c.packTotalStr,
    url: datasetPage,
    priceType: 'official',
    matchedBrandName: c.desc,
    matchedStrength: extractStrengthDescriptorFromTitle(c.desc) || undefined,
    matchedPackSize: `سعر الوحدة (${c.pricingUnit})${c.packTotalStr ? ` · إجمالي تقديري للعبوة: $${c.packTotalStr}` : ''}`,
    updatedAt: c.asOfDate || checkedAt.slice(0, 10),
    fetchedAt: checkedAt,
  }));

  if (topOffers.length > 0) {
    return {
      offers: topOffers,
      audit: {
        id: 'medicaid_nadac_us',
        nameAr: sourceLabel,
        status: 'matched',
        noteAr: `تمت مطابقة سعر الوحدة الرسمي من Medicaid NADAC ($${topOffers[0].unitPrice || topOffers[0].price} / وحدة).`,
        url: datasetPage,
      },
    };
  }

  return {
    offers: [],
    audit: {
      id: 'medicaid_nadac_us',
      nameAr: sourceLabel,
      status: anyConnected ? 'not_found' : 'error',
      noteAr: anyConnected
        ? 'لم يُعثر على سجل مطابق في جدول Medicaid NADAC الأمريكي.'
        : `تعذر الوصول إلى بيانات Medicaid NADAC (${lastErr || 'خطأ اتصال'}).`,
      url: datasetPage,
    },
  };
}

async function loadCostPlusUsDataset(): Promise<CostPlusDrugRow[]> {
  if (costPlusDatasetCache && Date.now() - costPlusDatasetCache.loadedAt < DATASET_CACHE_TTL_MS) {
    return costPlusDatasetCache.data;
  }
  if (!costPlusDatasetInflight) {
    costPlusDatasetInflight = (async () => {
      const url = await assertSafeExternalFetchUrl('https://api.costplusdrugs.com/pricelist/cpd');
      if (!url) throw new Error('Blocked CostPlus URL');
      const res = await fetch(url, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(16_000),
      });
      if (!res.ok) throw new Error(`CostPlus HTTP ${res.status}`);
      const json = (await res.json()) as CostPlusDrugRow[];
      if (!Array.isArray(json)) throw new Error('Invalid CostPlus payload');
      costPlusDatasetCache = { data: json, loadedAt: Date.now() };
      return json;
    })().finally(() => {
      costPlusDatasetInflight = null;
    });
  }
  return costPlusDatasetInflight;
}

async function fetchCostPlusUsOffers(
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const sourceLabel = getSourceLabelAr('US', 'costplus_us');
  const baseUrl = 'https://www.costplusdrugs.com/medications/';
  try {
    const rows = await loadCostPlusUsDataset();
    const brandCands = buildEnglishBrandSearchCandidates(input.brandName || '');
    const sciCands = buildEnglishScientificSearchCandidates(input.genericName || '');
    const reqPacks = extractPackNumbers(input.packSize || '');

    const scored: Array<{
      row: CostPlusDrugRow;
      score: number;
      packPrice: string | null;
      unitPrice: string | null;
      packCount: number | null;
    }> = [];

    for (const row of rows) {
      const med = (row.medication_name || '').toLowerCase();
      const brand = (row.brand_name || '').toLowerCase();
      const rowStr = (row.strength || '').trim();
      const rowForm = (row.form || '').trim();
      const ch = row.cpd_channel;
      if (!ch) continue;

      let score = 0;
      let matched = false;
      if (brandCands.some((b) => brand.includes(b.toLowerCase()) || med.includes(b.toLowerCase()))) {
        score += 75;
        matched = true;
      }
      if (sciCands.some((s) => med.includes(s.toLowerCase()))) {
        score += 65;
        matched = true;
      }
      if (!matched) continue;

      if (input.strength && rowStr) {
        const chk = strengthsCompatible(input.strength, rowStr);
        if (!chk.compatible) continue;
        if (chk.exact) score += 60;
      }

      if (input.dosageForm && rowForm) {
        const reqF = input.dosageForm.toLowerCase();
        const rf = rowForm.toLowerCase();
        if (/tab|قرص/.test(reqF) && /tab/.test(rf)) score += 30;
        else if (/cap|كبسول/.test(reqF) && /cap/.test(rf)) score += 30;
        else if (/cream|gel|كريم|جل/.test(reqF) && /cream|gel|oint/.test(rf)) score += 25;
        else if (/tab|cap|قرص|كبسول/.test(reqF) && /cream|inject|sol|drop/.test(rf)) continue;
      }

      const samples = Array.isArray(ch.sample_pricing) ? ch.sample_pricing : [];
      let chosenSample = samples[0];
      if (reqPacks.length > 0 && samples.length > 0) {
        const exactSample = samples.find((s) =>
          s.sample_pack_size ? reqPacks.includes(Number(s.sample_pack_size)) : false
        );
        if (exactSample) {
          chosenSample = exactSample;
          score += 45;
        }
      }

      const packPrice = formatPriceNumber(
        chosenSample?.sample_pack_price_total_to_patient_without_shipping,
        2
      );
      const unitPrice = formatFxNumber(ch.price_per_unit, 'USD');
      const packCount = Number(chosenSample?.sample_pack_size || row.sample_pack_size || 0) || null;
      if (!packPrice && !unitPrice) continue;

      scored.push({ row, score, packPrice, unitPrice, packCount });
    }

    scored.sort((a, b) => b.score - a.score);
    const topOffers: AllowedPriceOffer[] = scored.slice(0, 4).map((item) => {
      const displayTitle = [item.row.medication_name, item.row.brand_name ? `(${item.row.brand_name})` : '']
        .filter(Boolean)
        .join(' ');
      const mode: 'pack' | 'unit' = item.packPrice ? 'pack' : 'unit';
      return {
        sourceId: 'costplus_us',
        countryCode: 'US',
        pharmacyName: 'Mark Cuban Cost Plus Drugs (USA)',
        price: item.packPrice || item.unitPrice!,
        currency: 'USD',
        priceUnitMode: mode,
        unitPrice: item.unitPrice || undefined,
        packTotalPrice: item.packPrice || undefined,
        url: sanitizeHttpUrl(item.row.url || '') || baseUrl,
        priceType: 'published_retail',
        matchedBrandName: displayTitle,
        matchedStrength: item.row.strength || undefined,
        matchedDosageForm: item.row.form || undefined,
        matchedPackSize: item.packCount ? `${item.packCount} Units/Pack` : undefined,
        fetchedAt: checkedAt,
      };
    });

    if (topOffers.length > 0) {
      return {
        offers: topOffers,
        audit: {
          id: 'costplus_us',
          nameAr: sourceLabel,
          status: 'matched',
          noteAr: `تم العثور على ${topOffers.length} سعر في Cost Plus Drugs ($${topOffers[0].price} ${topOffers[0].priceUnitMode === 'unit' ? '/ وحدة' : '/ عبوة'}).`,
          url: topOffers[0].url,
        },
      };
    }

    return {
      offers: [],
      audit: {
        id: 'costplus_us',
        nameAr: sourceLabel,
        status: 'not_found',
        noteAr: 'لم يُعثر على الدواء بنفس الاسم والتركيز في تسعيرة Cost Plus Drugs.',
        url: baseUrl,
      },
    };
  } catch (err) {
    return {
      offers: [],
      audit: {
        id: 'costplus_us',
        nameAr: sourceLabel,
        status: 'error',
        noteAr: `تعذر جلب قائمة أسعار Cost Plus Drugs (${err instanceof Error ? err.message.slice(0, 90) : 'خطأ اتصال'}).`,
        url: baseUrl,
      },
    };
  }
}

// ─── Honest Country Web / JFDA Verification ─────────────────────────────────────

async function fetchCountryWebOffers(
  countryCode: string,
  expectedCurrency: string,
  input: SfdaPriceSearchInput,
  checkedAt: string
): Promise<{
  offers: AllowedPriceOffer[];
  audit: PriceSourceAuditItem;
  webSources: SfdaPriceLookupResultPayload['sources'];
}> {
  const country = getCountryMarketByCode(countryCode);
  const terms = buildSearchTermsForRetail(input).slice(0, 1);
  const term = terms[0] || input.brandName || input.genericName || '';
  if (!term) {
    return {
      offers: [],
      audit: {
        id: 'country_web',
        nameAr: `بحث السوق المحلي (${country.nameAr})`,
        status: 'not_found',
        noteAr: 'لا يوجد اسم دوائي كافٍ للبحث.',
      },
      webSources: [],
    };
  }

  const query = `${term} ${input.strength || ''} pharmacy price ${expectedCurrency} ${country.nameEn}`.trim();
  const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  const safeBing = await assertSafeExternalFetchUrl(bingUrl);
  if (!safeBing) {
    return {
      offers: [],
      audit: {
        id: 'country_web',
        nameAr: `بحث السوق المحلي (${country.nameAr})`,
        status: 'error',
        noteAr: 'تعذر التحقق من رابط البحث.',
      },
      webSources: [],
    };
  }

  try {
    const res = await fetch(safeBing, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(8500),
    });
    if (!res.ok) {
      return {
        offers: [],
        audit: {
          id: 'country_web',
          nameAr: `بحث السوق المحلي (${country.nameAr})`,
          status: 'error',
          noteAr: `استجاب محرك البحث بالحالة HTTP ${res.status}`,
          url: bingUrl,
        },
        webSources: [],
      };
    }
    const html = await res.text();
    const hrefMatches = [...html.matchAll(/<h2[^>]*>\s*<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    const candidateUrls: Array<{ url: string; title: string }> = [];
    for (const m of hrefMatches) {
      let cleanUrl = decodeHtmlEntities(m[1]);
      if (cleanUrl.includes('bing.com/ck/a')) continue;
      cleanUrl = sanitizeHttpUrl(cleanUrl);
      if (!cleanUrl || /wikipedia|drugs\.com|webmd|mayoclinic|fda\.gov|youtube/i.test(cleanUrl)) continue;
      candidateUrls.push({ url: cleanUrl, title: stripTags(m[2]) });
      if (candidateUrls.length >= 4) break;
    }

    const offers: AllowedPriceOffer[] = [];
    const webSources: SfdaPriceLookupResultPayload['sources'] = [];

    const fetched = await Promise.all(
      candidateUrls.map(async (c) => ({
        c,
        sig: await fetchPageProductSignalWithCurrency(c.url, expectedCurrency),
      }))
    );

    for (const { c, sig } of fetched) {
      if (!sig?.price) continue;
      const evalTitle = sig.title || c.title;
      const matchEval = scoreRetailProductMatch(evalTitle, input);
      if (matchEval.rejected) continue;

      let hostLabel = country.nameAr;
      try {
        hostLabel = new URL(c.url).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }

      offers.push({
        sourceId: 'country_web',
        countryCode,
        pharmacyName: hostLabel,
        price: sig.price,
        currency: expectedCurrency,
        priceUnitMode: 'pack',
        packTotalPrice: sig.price,
        url: c.url,
        priceType: 'published_retail',
        matchedBrandName: evalTitle,
        matchedStrength: extractStrengthDescriptorFromTitle(evalTitle) || undefined,
        matchedPackSize: extractPackDescriptorFromTitle(evalTitle) || undefined,
        fetchedAt: checkedAt,
      });

      webSources.push({
        sourceName: hostLabel,
        sourceType: 'Other',
        publicationTitle: evalTitle,
        url: c.url,
        publishedDate: checkedAt.slice(0, 10),
        supportedSections: [`سعر السوق المحلي (${expectedCurrency})`],
      });
    }

    if (offers.length > 0) {
      return {
        offers,
        audit: {
          id: 'country_web',
          nameAr: `بحث السوق المحلي (${country.nameAr})`,
          status: 'matched',
          noteAr: `تم التحقق من ${offers.length} سعر حقيقي بعملة ${expectedCurrency} من صفحات متاحة.`,
          url: offers[0].url,
        },
        webSources,
      };
    }

    return {
      offers: [],
      audit: {
        id: 'country_web',
        nameAr: `بحث السوق المحلي (${country.nameAr})`,
        status: 'not_found',
        noteAr: `لم تُعثر صفحات منتجات مؤكدة السعر بعملة ${expectedCurrency} لهذا الدواء في ${country.nameAr}.`,
        url: bingUrl,
      },
      webSources: [],
    };
  } catch (err) {
    return {
      offers: [],
      audit: {
        id: 'country_web',
        nameAr: `بحث السوق المحلي (${country.nameAr})`,
        status: 'error',
        noteAr: `تعذر إتمام البحث المحلي (${err instanceof Error ? err.message.slice(0, 100) : 'خطأ شبكة'}).`,
        url: bingUrl,
      },
      webSources: [],
    };
  }
}

async function fetchJfdaJordanHonestCheck(
  checkedAt: string
): Promise<{ offers: AllowedPriceOffer[]; audit: PriceSourceAuditItem }> {
  const jfdaUrl = 'https://www.jfda.jo/';
  const sourceLabel = getSourceLabelAr('JO', 'jfda_jo');
  const safeUrl = await assertSafeExternalFetchUrl('https://services.jfda.jo/JFDA/');
  try {
    if (safeUrl) {
      const res = await fetch(safeUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(4500),
      });
      return {
        offers: [],
        audit: {
          id: 'jfda_jo',
          nameAr: sourceLabel,
          status: res.ok ? 'not_found' : 'error',
          noteAr: `استجابة خادم JFDA الأردنية بالحالة HTTP ${res.status} — لا تتيح JFDA استعلام أسعار عام بدون بوابة مصرح بها، ولن يتم تخمين أي سعر.`,
          url: jfdaUrl,
        },
      };
    }
  } catch {
    // ignore timeout / TLS block
  }
  return {
    offers: [],
    audit: {
      id: 'jfda_jo',
      nameAr: sourceLabel,
      status: 'error',
      noteAr:
        'تعذر الوصول المباشر إلى بوابة JFDA الأردنية من الخادم (قيود اتصال/تصريح خارجية). لن يتم افتراض أي سعر غير مؤكد.',
      url: jfdaUrl,
    },
  };
}

// ─── Unified Non-Saudi Country Router ───────────────────────────────────────────

export async function runCountryPriceLookup(
  input: SfdaPriceSearchInput
): Promise<SfdaPriceLookupResultPayload> {
  const checkedAt = new Date().toISOString();
  const countryCode = normalizeCountryCode(input.countryCode || DEFAULT_COUNTRY_CODE);
  const country = getCountryMarketByCode(countryCode);
  const barcode = (input.barcode || '').trim().slice(0, 128);
  const ean13 = (input.ean13 || '').trim().slice(0, 32);

  const requestedSource: PriceSearchSourceId =
    input.sourceMode && isValidSourceForCountry(input.sourceMode, countryCode)
      ? input.sourceMode
      : getDefaultPriceSourceForCountry(countryCode);

  if (
    !barcode &&
    !ean13 &&
    !input.brandName?.trim() &&
    !input.genericName?.trim() &&
    !input.registrationNumber?.trim()
  ) {
    return {
      countryCode,
      status: 'error',
      priceType: 'none',
      selectedSource: requestedSource,
      barcode,
      officialPrice: null,
      recommendedPrice: null,
      priceUnitMode: 'unknown',
      currency: country.currency,
      message: 'يرجى إدخال الاسم التجاري أو العلمي أو الباركود قبل البحث عن السعر.',
      failureReason: 'MISSING_QUERY',
      sourceName: getSourceLabelAr(countryCode, requestedSource),
      sourceUrl: '',
      updatedAt: '',
      lastCheckedAt: checkedAt,
      registrationNumber: '',
      matchedSpecs: null,
      product: null,
      pharmacyPrices: [],
      checkedSources: [],
      sources: [],
    };
  }

  const effectiveInput = await normalizeSearchInputToEnglish({ ...input, countryCode });
  const checkedSources: PriceSourceAuditItem[] = [];
  let allOffers: AllowedPriceOffer[] = [];
  const allWebSources: SfdaPriceLookupResultPayload['sources'] = [];
  let anyError = false;

  const tasks: Array<Promise<void>> = [];

  if (countryCode === 'AE') {
    if (requestedSource === 'binsina_ae' || requestedSource === 'all') {
      tasks.push(
        fetchBinSinaAeOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'lifepharmacy_ae' || requestedSource === 'all') {
      tasks.push(
        fetchLifePharmacyAeOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'country_web' || requestedSource === 'all') {
      tasks.push(
        fetchCountryWebOffers('AE', 'AED', effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          allWebSources.push(...r.webSources);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
  } else if (countryCode === 'EG') {
    if (requestedSource === 'eg_drugs_db' || requestedSource === 'all') {
      tasks.push(
        fetchEgyptOfficialDbOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'country_web' || requestedSource === 'all') {
      tasks.push(
        fetchCountryWebOffers('EG', 'EGP', effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          allWebSources.push(...r.webSources);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
  } else if (countryCode === 'KW') {
    if (requestedSource === 'spirit_kw' || requestedSource === 'all') {
      tasks.push(
        fetchSpiritKwOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'country_web' || requestedSource === 'all') {
      tasks.push(
        fetchCountryWebOffers('KW', 'KWD', effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          allWebSources.push(...r.webSources);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
  } else if (countryCode === 'US') {
    if (requestedSource === 'medicaid_nadac_us' || requestedSource === 'all') {
      tasks.push(
        fetchMedicaidNadacUsOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'costplus_us' || requestedSource === 'all') {
      tasks.push(
        fetchCostPlusUsOffers(effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'country_web' || requestedSource === 'all') {
      tasks.push(
        fetchCountryWebOffers('US', 'USD', effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          allWebSources.push(...r.webSources);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
  } else if (countryCode === 'JO') {
    if (requestedSource === 'jfda_jo' || requestedSource === 'all') {
      tasks.push(
        fetchJfdaJordanHonestCheck(checkedAt).then((r) => {
          allOffers.push(...r.offers);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
    if (requestedSource === 'country_web' || requestedSource === 'all') {
      tasks.push(
        fetchCountryWebOffers('JO', 'JOD', effectiveInput, checkedAt).then((r) => {
          allOffers.push(...r.offers);
          allWebSources.push(...r.webSources);
          checkedSources.push(r.audit);
          if (r.audit.status === 'error') anyError = true;
        })
      );
    }
  } else {
    tasks.push(
      fetchCountryWebOffers(countryCode, country.currency, effectiveInput, checkedAt).then((r) => {
        allOffers.push(...r.offers);
        allWebSources.push(...r.webSources);
        checkedSources.push(r.audit);
        if (r.audit.status === 'error') anyError = true;
      })
    );
  }

  await Promise.allSettled(tasks);
  // Deduplicate while preserving relevance order within official/retail tiers
  const seenOfferKeys = new Set<string>();
  const dedupedOffers: AllowedPriceOffer[] = [];
  for (const off of allOffers) {
    const cleanUrl = off.url.toLowerCase().replace(/\/+$/, '');
    const key = `${off.sourceId || off.pharmacyName}|${cleanUrl}|${off.price}|${off.matchedBrandName || ''}`;
    if (!seenOfferKeys.has(key)) {
      seenOfferKeys.add(key);
      dedupedOffers.push(off);
    }
  }
  allOffers = dedupedOffers;

  const officialOffer = allOffers.find((o) => o.priceType === 'official') || null;
  const primaryOffer = officialOffer || allOffers[0] || null;

  if (primaryOffer) {
    const isOfficial = primaryOffer.priceType === 'official';
    const unitMode = primaryOffer.priceUnitMode || 'pack';
    const unitLabelAr = unitMode === 'unit' ? 'للوحدة' : 'للعبوة';
    const displayPrice = primaryOffer.price;

    return {
      countryCode,
      status: isOfficial ? 'official_found' : 'commercial_found',
      priceType: primaryOffer.priceType,
      selectedSource: requestedSource,
      barcode,
      officialPrice: isOfficial ? displayPrice : null,
      recommendedPrice: displayPrice,
      originalPrice: primaryOffer.originalPrice || null,
      discountPrice: primaryOffer.discountPrice || null,
      hasDiscount: Boolean(primaryOffer.hasDiscount),
      priceUnitMode: unitMode,
      unitPrice: primaryOffer.unitPrice || null,
      packTotalPrice: primaryOffer.packTotalPrice || null,
      currency: country.currency,
      message: `${isOfficial ? 'تم العثور على تسعيرة رسمية' : 'تم العثور على سعر متاح'} في سوق ${country.nameAr} (${primaryOffer.pharmacyName}): ${displayPrice} ${country.currency} (${unitLabelAr})`,
      sourceName: primaryOffer.pharmacyName,
      sourceUrl: primaryOffer.url,
      updatedAt: primaryOffer.updatedAt || checkedAt.slice(0, 10),
      lastCheckedAt: checkedAt,
      registrationNumber: effectiveInput.registrationNumber || '',
      matchedSpecs: {
        brandName: primaryOffer.matchedBrandName || effectiveInput.brandName || '',
        genericName: effectiveInput.genericName || '',
        strength: primaryOffer.matchedStrength || effectiveInput.strength || '',
        dosageForm: primaryOffer.matchedDosageForm || effectiveInput.dosageForm || '',
        packSize: primaryOffer.matchedPackSize || effectiveInput.packSize || '',
        manufacturer: primaryOffer.matchedManufacturer || effectiveInput.manufacturer || '',
      },
      product: null,
      pharmacyPrices: allOffers,
      checkedSources,
      sources: [
        ...allOffers.slice(0, 3).map((o) => ({
          sourceName: o.pharmacyName,
          sourceType: 'Other' as const,
          publicationTitle: `${o.matchedBrandName || effectiveInput.brandName || effectiveInput.genericName} (${o.price} ${o.currency})`,
          url: o.url,
          publishedDate: o.updatedAt || checkedAt.slice(0, 10),
          supportedSections: [`سعر سوق ${country.nameAr} (${country.currency})`],
        })),
        ...allWebSources,
      ],
    };
  }

  const firstFailure = checkedSources.find((c) => c.status === 'error')?.noteAr;
  const unsupportedNotice =
    country.supportTier === 'unsupported_direct'
      ? `تنبيه صريح: ${country.supportNoteAr}`
      : '';

  return {
    countryCode,
    status: anyError ? 'error' : 'not_found',
    priceType: 'none',
    selectedSource: requestedSource,
    barcode,
    officialPrice: null,
    recommendedPrice: null,
    priceUnitMode: 'unknown',
    currency: country.currency,
    message: `لم يتم العثور على سعر مطابق في سوق ${country.nameAr} (${country.currency}) من مصدر ${getSourceLabelAr(countryCode, requestedSource)}.`,
    failureReason:
      firstFailure ||
      unsupportedNotice ||
      `لم يُعثر على سجل أو صفحة بسعر موثق بعملة ${country.currency} متطابقة مع الدواء والتركيز.`,
    sourceName: getSourceLabelAr(countryCode, requestedSource),
    sourceUrl: checkedSources[0]?.url || '',
    updatedAt: '',
    lastCheckedAt: checkedAt,
    registrationNumber: effectiveInput.registrationNumber || '',
    matchedSpecs: null,
    product: null,
    pharmacyPrices: [],
    checkedSources,
    sources: allWebSources,
  };
}

// ─── Live FX Lookup Endpoint Helper ─────────────────────────────────────────────

export async function lookupLiveFxRate(baseRaw: string, targetRaw: string): Promise<LiveFxLookupResult> {
  const base = (baseRaw || '').trim().toUpperCase();
  const target = (targetRaw || '').trim().toUpperCase();
  const fetchedAt = new Date().toISOString();

  if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(target)) {
    return {
      available: false,
      base,
      target,
      rate: null,
      sourceName: 'ExchangeRate-API (open.er-api.com)',
      sourceUrl: 'https://www.exchangerate-api.com/',
      rateDate: '',
      fetchedAt,
      error: 'رمز عملة غير صالح.',
    };
  }

  if (base === target) {
    return {
      available: true,
      base,
      target,
      rate: 1,
      sourceName: 'ExchangeRate-API (open.er-api.com)',
      sourceUrl: 'https://www.exchangerate-api.com/',
      rateDate: fetchedAt.slice(0, 10),
      fetchedAt,
    };
  }

  const cached = fxServerCache.get(base);
  if (cached && Date.now() - cached.fetchedAt < DATASET_CACHE_TTL_MS && typeof cached.rates[target] === 'number') {
    return {
      available: true,
      base,
      target,
      rate: cached.rates[target],
      sourceName: 'ExchangeRate-API (open.er-api.com)',
      sourceUrl: 'https://www.exchangerate-api.com/',
      rateDate: cached.rateDate,
      fetchedAt: new Date(cached.fetchedAt).toISOString(),
    };
  }

  let inflight = fxServerInflight.get(base);
  if (!inflight) {
    inflight = (async () => {
      const apiUrl = await assertSafeExternalFetchUrl(`https://open.er-api.com/v6/latest/${base}`);
      if (!apiUrl) return null;
      try {
        const res = await fetch(apiUrl, {
          headers: BROWSER_HEADERS,
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
          result?: string;
          time_last_update_utc?: string;
          rates?: Record<string, number>;
        };
        if (json.result !== 'success' || !json.rates) return null;
        const entry = {
          rates: json.rates,
          rateDate: (json.time_last_update_utc || fetchedAt).slice(0, 16),
          fetchedAt: Date.now(),
        };
        fxServerCache.set(base, entry);
        return entry;
      } catch {
        return null;
      } finally {
        fxServerInflight.delete(base);
      }
    })();
    fxServerInflight.set(base, inflight);
  }

  const loaded = await inflight;
  if (!loaded || typeof loaded.rates[target] !== 'number') {
    return {
      available: false,
      base,
      target,
      rate: null,
      sourceName: 'ExchangeRate-API (open.er-api.com)',
      sourceUrl: 'https://www.exchangerate-api.com/',
      rateDate: '',
      fetchedAt,
      error: `تعذر جلب سعر الصرف من ${base} إلى ${target} حالياً.`,
    };
  }

  return {
    available: true,
    base,
    target,
    rate: loaded.rates[target],
    sourceName: 'ExchangeRate-API (open.er-api.com)',
    sourceUrl: 'https://www.exchangerate-api.com/',
    rateDate: loaded.rateDate,
    fetchedAt: new Date(loaded.fetchedAt).toISOString(),
  };
}
