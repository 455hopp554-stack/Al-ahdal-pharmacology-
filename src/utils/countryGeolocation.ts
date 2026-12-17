import { getCountryMarketByCode, WORLD_COUNTRY_MARKETS, type CountryMarketInfo } from '../../shared/countryMarkets';

export interface SuggestedCountryResult {
  country: CountryMarketInfo;
  detectionMethod: 'gps_geolocation' | 'locale_timezone';
  detailAr: string;
}

function detectByTimezoneOrLocale(): CountryMarketInfo | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const tzMap: Record<string, string> = {
      'Asia/Riyadh': 'SA',
      'Asia/Dubai': 'AE',
      'Africa/Cairo': 'EG',
      'Asia/Kuwait': 'KW',
      'Asia/Amman': 'JO',
      'Asia/Qatar': 'QA',
      'Asia/Bahrain': 'BH',
      'Asia/Muscat': 'OM',
      'Asia/Baghdad': 'IQ',
      'Asia/Beirut': 'LB',
      'Asia/Damascus': 'SY',
      'Asia/Aden': 'YE',
      'Africa/Khartoum': 'SD',
      'Africa/Tripoli': 'LY',
      'Africa/Tunis': 'TN',
      'Africa/Algiers': 'DZ',
      'Africa/Casablanca': 'MA',
      'Europe/London': 'GB',
      'Europe/Berlin': 'DE',
      'Europe/Paris': 'FR',
      'Europe/Istanbul': 'TR',
      'America/New_York': 'US',
      'America/Chicago': 'US',
      'America/Denver': 'US',
      'America/Los_Angeles': 'US',
      'America/Toronto': 'CA',
      'Australia/Sydney': 'AU',
    };
    if (tzMap[tz]) {
      return getCountryMarketByCode(tzMap[tz]);
    }
    const lang = (navigator.language || '').trim();
    const parts = lang.split('-');
    if (parts.length >= 2) {
      const region = parts[1].toUpperCase();
      const found = WORLD_COUNTRY_MARKETS.find((c) => c.code === region);
      if (found) return found;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function suggestCountryByUserConsent(): Promise<SuggestedCountryResult> {
  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 600_000,
        });
      });
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const res = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
          String(lat)
        )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (res.ok) {
        const data = (await res.json()) as { countryCode?: string; city?: string };
        const code = (data.countryCode || '').trim().toUpperCase();
        if (code && WORLD_COUNTRY_MARKETS.some((c) => c.code === code)) {
          const country = getCountryMarketByCode(code);
          return {
            country,
            detectionMethod: 'gps_geolocation',
            detailAr: `تم التعرف عبر الموقع الجغرافي على: ${country.nameAr}${data.city ? ` (${data.city})` : ''}`,
          };
        }
      }
    } catch {
      // Fallback to timezone/locale cleanly if geolocation is denied or unavailable
    }
  }

  const fallback = detectByTimezoneOrLocale();
  if (fallback) {
    return {
      country: fallback,
      detectionMethod: 'locale_timezone',
      detailAr: `تم الاقتراح من المنطقة الزمنية وإعدادات الجهاز: ${fallback.nameAr}`,
    };
  }

  throw new Error('لم يتم السماح بالوصول إلى الموقع أو تعذر تحديد الدولة تلقائياً.');
}
