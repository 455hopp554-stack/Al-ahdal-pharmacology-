export type CountryPricingSupportTier = 'verified_direct' | 'web_assisted' | 'unsupported_direct';

export type CountryPriceSourceId =
  | 'sfda'
  | 'nahdi'
  | 'aldawaa'
  | 'lemon'
  | 'united'
  | 'google'
  | 'binsina_ae'
  | 'lifepharmacy_ae'
  | 'eg_drugs_db'
  | 'spirit_kw'
  | 'jfda_jo'
  | 'costplus_us'
  | 'medicaid_nadac_us'
  | 'country_web'
  | 'all';

export interface CountryPriceSourceSpec {
  id: CountryPriceSourceId;
  label: string;
  shortLabel: string;
  description: string;
  isOfficial?: boolean;
  verifiedDirect?: boolean;
}

export interface CountryMarketInfo {
  code: string; // ISO 3166-1 alpha-2 uppercase
  nameAr: string;
  nameEn: string;
  flag: string;
  currency: string; // ISO 4217 uppercase
  currencySymbolAr: string;
  currencySymbolEn: string;
  currencyNameAr: string;
  region: 'arab' | 'europe' | 'americas' | 'asia' | 'africa' | 'oceania';
  supportTier: CountryPricingSupportTier;
  supportNoteAr: string;
}

export const DEFAULT_COUNTRY_CODE = 'SA';

type RawCountryTuple = [
  code: string,
  nameAr: string,
  nameEn: string,
  flag: string,
  currency: string,
  currencySymbolAr: string,
  currencySymbolEn: string,
  currencyNameAr: string,
  region: CountryMarketInfo['region'],
];

const RAW_COUNTRIES: RawCountryTuple[] = [
  // Arab & Middle East Markets (listed first for pharmacist convenience, then comprehensive world list)
  ['SA', 'المملكة العربية السعودية', 'Saudi Arabia', '🇸🇦', 'SAR', 'ر.س', 'SAR', 'ريال سعودي', 'arab'],
  ['AE', 'الإمارات العربية المتحدة', 'United Arab Emirates', '🇦🇪', 'AED', 'د.إ', 'AED', 'درهم إماراتي', 'arab'],
  ['EG', 'مصر', 'Egypt', '🇪🇬', 'EGP', 'ج.م', 'EGP', 'جنيه مصري', 'arab'],
  ['KW', 'الكويت', 'Kuwait', '🇰🇼', 'KWD', 'د.ك', 'KWD', 'دينار كويتي', 'arab'],
  ['JO', 'الأردن', 'Jordan', '🇯🇴', 'JOD', 'د.أ', 'JOD', 'دينار أردني', 'arab'],
  ['QA', 'قطر', 'Qatar', '🇶🇦', 'QAR', 'ر.ق', 'QAR', 'ريال قطري', 'arab'],
  ['BH', 'البحرين', 'Bahrain', '🇧🇭', 'BHD', 'د.ب', 'BHD', 'دينار بحريني', 'arab'],
  ['OM', 'سلطنة عُمان', 'Oman', '🇴🇲', 'OMR', 'ر.ع', 'OMR', 'ريال عُماني', 'arab'],
  ['IQ', 'العراق', 'Iraq', '🇮🇶', 'IQD', 'د.ع', 'IQD', 'دينار عراقي', 'arab'],
  ['LB', 'لبنان', 'Lebanon', '🇱🇧', 'LBP', 'ل.ل', 'LBP', 'ليرة لبنانية', 'arab'],
  ['PS', 'فلسطين', 'Palestine', '🇵🇸', 'ILS', '₪', 'ILS', 'شيكل جديد', 'arab'],
  ['SY', 'سوريا', 'Syria', '🇸🇾', 'SYP', 'ل.س', 'SYP', 'ليرة سورية', 'arab'],
  ['YE', 'اليمن', 'Yemen', '🇾🇪', 'YER', 'ر.ي', 'YER', 'ريال يمني', 'arab'],
  ['SD', 'السودان', 'Sudan', '🇸🇩', 'SDG', 'ج.س', 'SDG', 'جنيه سوداني', 'arab'],
  ['LY', 'ليبيا', 'Libya', '🇱🇾', 'LYD', 'د.ل', 'LYD', 'دينار ليبي', 'arab'],
  ['TN', 'تونس', 'Tunisia', '🇹🇳', 'TND', 'د.ت', 'TND', 'دينار تونسي', 'arab'],
  ['DZ', 'الجزائر', 'Algeria', '🇩🇿', 'DZD', 'د.ج', 'DZD', 'دينار جزائري', 'arab'],
  ['MA', 'المغرب', 'Morocco', '🇲🇦', 'MAD', 'د.م', 'MAD', 'درهم مغربي', 'arab'],
  ['MR', 'موريتانيا', 'Mauritania', '🇲🇷', 'MRU', 'أ.م', 'MRU', 'أوقية موريتانية', 'arab'],
  ['SO', 'الصومال', 'Somalia', '🇸🇴', 'SOS', 'ش.ص', 'SOS', 'شلن صومالي', 'arab'],
  ['DJ', 'جيبوتي', 'Djibouti', '🇩🇯', 'DJF', 'ف.ج', 'DJF', 'فرنك جيبوتي', 'arab'],
  ['KM', 'جزر القمر', 'Comoros', '🇰🇲', 'KMF', 'ف.ق', 'KMF', 'فرنك قمري', 'arab'],

  // Major Global Markets & All World Countries
  ['US', 'الولايات المتحدة الأمريكية', 'United States', '🇺🇸', 'USD', '$', 'USD', 'دولار أمريكي', 'americas'],
  ['GB', 'المملكة المتحدة', 'United Kingdom', '🇬🇧', 'GBP', '£', 'GBP', 'جنيه إسترليني', 'europe'],
  ['CA', 'كندا', 'Canada', '🇨🇦', 'CAD', 'C$', 'CAD', 'دولار كندي', 'americas'],
  ['AU', 'أستراليا', 'Australia', '🇦🇺', 'AUD', 'A$', 'AUD', 'دولار أسترالي', 'oceania'],
  ['DE', 'ألمانيا', 'Germany', '🇩🇪', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['FR', 'فرنسا', 'France', '🇫🇷', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['IT', 'إيطاليا', 'Italy', '🇮🇹', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['ES', 'إسبانيا', 'Spain', '🇪🇸', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['NL', 'هولندا', 'Netherlands', '🇳🇱', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['BE', 'بلجيكا', 'Belgium', '🇧🇪', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['CH', 'سويسرا', 'Switzerland', '🇨🇭', 'CHF', 'CHF', 'CHF', 'فرنك سويسري', 'europe'],
  ['AT', 'النمسا', 'Austria', '🇦🇹', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['SE', 'السويد', 'Sweden', '🇸🇪', 'SEK', 'kr', 'SEK', 'كرونة سويدية', 'europe'],
  ['NO', 'النرويج', 'Norway', '🇳🇴', 'NOK', 'kr', 'NOK', 'كرونة نرويجية', 'europe'],
  ['DK', 'الدنمارك', 'Denmark', '🇩🇰', 'DKK', 'kr', 'DKK', 'كرونة دنماركية', 'europe'],
  ['FI', 'فنلندا', 'Finland', '🇫🇮', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['IE', 'أيرلندا', 'Ireland', '🇮🇪', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['PT', 'البرتغال', 'Portugal', '🇵🇹', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['GR', 'اليونان', 'Greece', '🇬🇷', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['PL', 'بولندا', 'Poland', '🇵🇱', 'PLN', 'zł', 'PLN', 'زلوتي بولندي', 'europe'],
  ['CZ', 'التشيك', 'Czechia', '🇨🇿', 'CZK', 'Kč', 'CZK', 'كرونة تشيكية', 'europe'],
  ['HU', 'المجر', 'Hungary', '🇭🇺', 'HUF', 'Ft', 'HUF', 'فورنت مجري', 'europe'],
  ['RO', 'رومانيا', 'Romania', '🇷🇴', 'RON', 'lei', 'RON', 'ليو روماني', 'europe'],
  ['BG', 'بلغاريا', 'Bulgaria', '🇧🇬', 'BGN', 'лв', 'BGN', 'ليف بلغاري', 'europe'],
  ['HR', 'كرواتيا', 'Croatia', '🇭🇷', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['SK', 'سلوفاكيا', 'Slovakia', '🇸🇰', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['SI', 'سلوفينيا', 'Slovenia', '🇸🇮', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['LT', 'ليتوانيا', 'Lithuania', '🇱🇹', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['LV', 'لاتفيا', 'Latvia', '🇱🇻', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['EE', 'إستونيا', 'Estonia', '🇪🇪', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['CY', 'قبرص', 'Cyprus', '🇨🇾', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['MT', 'مالطا', 'Malta', '🇲🇹', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['LU', 'لوكسمبورغ', 'Luxembourg', '🇱🇺', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['IS', 'آيسلندا', 'Iceland', '🇮🇸', 'ISK', 'kr', 'ISK', 'كرونة آيسلندية', 'europe'],
  ['RS', 'صربيا', 'Serbia', '🇷🇸', 'RSD', 'RSD', 'RSD', 'دينار صربي', 'europe'],
  ['UA', 'أوكرانيا', 'Ukraine', '🇺🇦', 'UAH', '₴', 'UAH', 'هريفنيا أوكرانية', 'europe'],
  ['RU', 'روسيا', 'Russia', '🇷🇺', 'RUB', '₽', 'RUB', 'روبل روسي', 'europe'],
  ['TR', 'تركيا', 'Turkey', '🇹🇷', 'TRY', '₺', 'TRY', 'ليرة تركية', 'asia'],
  ['IN', 'الهند', 'India', '🇮🇳', 'INR', '₹', 'INR', 'روبية هندية', 'asia'],
  ['PK', 'باكستان', 'Pakistan', '🇵🇰', 'PKR', '₨', 'PKR', 'روبية باكستانية', 'asia'],
  ['BD', 'بنغلاديش', 'Bangladesh', '🇧🇩', 'BDT', '৳', 'BDT', 'تاكا بنغلاديشي', 'asia'],
  ['LK', 'سريلانكا', 'Sri Lanka', '🇱🇰', 'LKR', 'Rs', 'LKR', 'روبية سريلانكية', 'asia'],
  ['NP', 'نيبال', 'Nepal', '🇳🇵', 'NPR', 'Rs', 'NPR', 'روبية نيبالية', 'asia'],
  ['CN', 'الصين', 'China', '🇨🇳', 'CNY', '¥', 'CNY', 'يوان صيني', 'asia'],
  ['JP', 'اليابان', 'Japan', '🇯🇵', 'JPY', '¥', 'JPY', 'ين ياباني', 'asia'],
  ['KR', 'كوريا الجنوبية', 'South Korea', '🇰🇷', 'KRW', '₩', 'KRW', 'وون كوري جنوبي', 'asia'],
  ['MY', 'ماليزيا', 'Malaysia', '🇲🇾', 'MYR', 'RM', 'MYR', 'رينغيت ماليزي', 'asia'],
  ['ID', 'إندونيسيا', 'Indonesia', '🇮🇩', 'IDR', 'Rp', 'IDR', 'روبية إندونيسية', 'asia'],
  ['SG', 'سنغافورة', 'Singapore', '🇸🇬', 'SGD', 'S$', 'SGD', 'دولار سنغافوري', 'asia'],
  ['TH', 'تايلاند', 'Thailand', '🇹🇭', 'THB', '฿', 'THB', 'بات تايلاندي', 'asia'],
  ['VN', 'فيتنام', 'Vietnam', '🇻🇳', 'VND', '₫', 'VND', 'دونغ فيتنامي', 'asia'],
  ['PH', 'الفلبين', 'Philippines', '🇵🇭', 'PHP', '₱', 'PHP', 'بيسو فلبيني', 'asia'],
  ['IR', 'إيران', 'Iran', '🇮🇷', 'IRR', '﷼', 'IRR', 'ريال إيراني', 'asia'],
  ['AF', 'أفغانستان', 'Afghanistan', '🇦🇫', 'AFN', '؋', 'AFN', 'أفغاني', 'asia'],
  ['KZ', 'كازاخستان', 'Kazakhstan', '🇰🇿', 'KZT', '₸', 'KZT', 'تينغ كازاخستاني', 'asia'],
  ['UZ', 'أوزبكستان', 'Uzbekistan', '🇺🇿', 'UZS', 'soʻm', 'UZS', 'سوم أوزبكي', 'asia'],
  ['AZ', 'أذربيجان', 'Azerbaijan', '🇦🇿', 'AZN', '₼', 'AZN', 'مانات أذربيجاني', 'asia'],
  ['GE', 'جورجيا', 'Georgia', '🇬🇪', 'GEL', '₾', 'GEL', 'لاري جورجي', 'asia'],
  ['AM', 'أرمينيا', 'Armenia', '🇦🇲', 'AMD', '֏', 'AMD', 'درام أرميني', 'asia'],
  ['HK', 'هونغ كونغ', 'Hong Kong', '🇭🇰', 'HKD', 'HK$', 'HKD', 'دولار هونغ كونغ', 'asia'],
  ['TW', 'تايوان', 'Taiwan', '🇹🇼', 'TWD', 'NT$', 'TWD', 'دولار تايواني', 'asia'],
  ['NZ', 'نيوزيلندا', 'New Zealand', '🇳🇿', 'NZD', 'NZ$', 'NZD', 'دولار نيوزيلندي', 'oceania'],
  ['MX', 'المكسيك', 'Mexico', '🇲🇽', 'MXN', 'MX$', 'MXN', 'بيسو مكسيكي', 'americas'],
  ['BR', 'البرازيل', 'Brazil', '🇧🇷', 'BRL', 'R$', 'BRL', 'ريال برازيلي', 'americas'],
  ['AR', 'الأرجنتين', 'Argentina', '🇦🇷', 'ARS', 'AR$', 'ARS', 'بيسو أرجنتيني', 'americas'],
  ['CL', 'تشيلي', 'Chile', '🇨🇱', 'CLP', 'CL$', 'CLP', 'بيسو تشيلي', 'americas'],
  ['CO', 'كولومبيا', 'Colombia', '🇨🇴', 'COP', 'CO$', 'COP', 'بيسو كولومبي', 'americas'],
  ['PE', 'بيرو', 'Peru', '🇵🇪', 'PEN', 'S/', 'PEN', 'سول بيروفي', 'americas'],
  ['EC', 'الإكوادور', 'Ecuador', '🇪🇨', 'USD', '$', 'USD', 'دولار أمريكي', 'americas'],
  ['VE', 'فنزويلا', 'Venezuela', '🇻🇪', 'VES', 'Bs.', 'VES', 'بوليفار فنزويلي', 'americas'],
  ['UY', 'أوروغواي', 'Uruguay', '🇺🇾', 'UYU', '$U', 'UYU', 'بيسو أوروغواياني', 'americas'],
  ['PY', 'باراغواي', 'Paraguay', '🇵🇾', 'PYG', '₲', 'PYG', 'غواراني باراغواياني', 'americas'],
  ['BO', 'بوليفيا', 'Bolivia', '🇧🇴', 'BOB', 'Bs', 'BOB', 'بوليفيانو', 'americas'],
  ['CR', 'كوستاريكا', 'Costa Rica', '🇨🇷', 'CRC', '₡', 'CRC', 'كولون كوستاريكي', 'americas'],
  ['PA', 'بنما', 'Panama', '🇵🇦', 'PAB', 'B/.', 'PAB', 'بالبوا بنمي', 'americas'],
  ['CU', 'كوبا', 'Cuba', '🇨🇺', 'CUP', '$', 'CUP', 'بيسو كوبي', 'americas'],
  ['DO', 'جمهورية الدومينيكان', 'Dominican Republic', '🇩🇴', 'DOP', 'RD$', 'DOP', 'بيسو دومينيكاني', 'americas'],
  ['GT', 'غواتيمالا', 'Guatemala', '🇬🇹', 'GTQ', 'Q', 'GTQ', 'كتزال غواتيمالي', 'americas'],
  ['ZA', 'جنوب أفريقيا', 'South Africa', '🇿🇦', 'ZAR', 'R', 'ZAR', 'راند جنوب أفريقي', 'africa'],
  ['NG', 'نيجيريا', 'Nigeria', '🇳🇬', 'NGN', '₦', 'NGN', 'نيرة نيجيرية', 'africa'],
  ['KE', 'كينيا', 'Kenya', '🇰🇪', 'KES', 'KSh', 'KES', 'شلن كيني', 'africa'],
  ['ET', 'إثيوبيا', 'Ethiopia', '🇪🇹', 'ETB', 'Br', 'ETB', 'بير إثيوبي', 'africa'],
  ['GH', 'غانا', 'Ghana', '🇬🇭', 'GHS', 'GH₵', 'GHS', 'سيدي غاني', 'africa'],
  ['TZ', 'تنزانيا', 'Tanzania', '🇹🇿', 'TZS', 'TSh', 'TZS', 'شلن تنزاني', 'africa'],
  ['UG', 'أوغندا', 'Uganda', '🇺🇬', 'UGX', 'USh', 'UGX', 'شلن أوغندي', 'africa'],
  ['SN', 'السنغال', 'Senegal', '🇸🇳', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['CI', 'ساحل العاج', 'Côte d’Ivoire', '🇨🇮', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['CM', 'الكاميرون', 'Cameroon', '🇨🇲', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['AO', 'أنغولا', 'Angola', '🇦🇴', 'AOA', 'Kz', 'AOA', 'كوانزا أنغولي', 'africa'],
  ['ZM', 'زامبيا', 'Zambia', '🇿🇲', 'ZMW', 'ZK', 'ZMW', 'كواشا زامبي', 'africa'],
  ['ZW', 'زيمبابوي', 'Zimbabwe', '🇿🇼', 'ZWG', 'ZiG', 'ZWG', 'ذهب زيمبابوي', 'africa'],
  ['MU', 'موريشيوس', 'Mauritius', '🇲🇺', 'MUR', 'Rs', 'MUR', 'روبية موريشيوسية', 'africa'],
  ['BY', 'بيلاروسيا', 'Belarus', '🇧🇾', 'BYN', 'Br', 'BYN', 'روبل بيلاروسي', 'europe'],
  ['MD', 'مولدوفا', 'Moldova', '🇲🇩', 'MDL', 'L', 'MDL', 'ليو مولدوفي', 'europe'],
  ['BA', 'البوسنة والهرسك', 'Bosnia and Herzegovina', '🇧🇦', 'BAM', 'KM', 'BAM', 'مارك بوسني', 'europe'],
  ['AL', 'ألبانيا', 'Albania', '🇦🇱', 'ALL', 'L', 'ALL', 'ليك ألباني', 'europe'],
  ['MK', 'مقدونيا الشمالية', 'North Macedonia', '🇲🇰', 'MKD', 'ден', 'MKD', 'دينار مقدوني', 'europe'],
  ['ME', 'الجبل الأسود', 'Montenegro', '🇲🇪', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['XK', 'كوسوفو', 'Kosovo', '🇽🇰', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['AD', 'أندورا', 'Andorra', '🇦🇩', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['MC', 'موناكو', 'Monaco', '🇲🇨', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['LI', 'ليختنشتاين', 'Liechtenstein', '🇱🇮', 'CHF', 'CHF', 'CHF', 'فرنك سويسري', 'europe'],
  ['SM', 'سان مارينو', 'San Marino', '🇸🇲', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['VA', 'الفاتيكان', 'Vatican City', '🇻🇦', 'EUR', '€', 'EUR', 'يورو', 'europe'],
  ['MM', 'ميانمار', 'Myanmar', '🇲🇲', 'MMK', 'K', 'MMK', 'كيات ميانماري', 'asia'],
  ['KH', 'كمبوديا', 'Cambodia', '🇰🇭', 'KHR', '៛', 'KHR', 'ريال كمبودي', 'asia'],
  ['LA', 'لاوس', 'Laos', '🇱🇦', 'LAK', '₭', 'LAK', 'كيب لاوسي', 'asia'],
  ['BN', 'بروناي', 'Brunei', '🇧🇳', 'BND', 'B$', 'BND', 'دولار بروناي', 'asia'],
  ['MN', 'منغوليا', 'Mongolia', '🇲🇳', 'MNT', '₮', 'MNT', 'توغروغ منغولي', 'asia'],
  ['MV', 'المالديف', 'Maldives', '🇲🇻', 'MVR', 'Rf', 'MVR', 'روفيا مالديفية', 'asia'],
  ['BT', 'بوتان', 'Bhutan', '🇧🇹', 'BTN', 'Nu', 'BTN', 'نغولتروم بوتاني', 'asia'],
  ['TJ', 'طاجيكستان', 'Tajikistan', '🇹🇯', 'TJS', 'SM', 'TJS', 'سوموني طاجيكي', 'asia'],
  ['KG', 'قيرغيزستان', 'Kyrgyzstan', '🇰🇬', 'KGS', 'с', 'KGS', 'سوم قيرغيزي', 'asia'],
  ['TM', 'تركمانستان', 'Turkmenistan', '🇹🇲', 'TMT', 'm', 'TMT', 'مانات تركمانستاني', 'asia'],
  ['TL', 'تيمور الشرقية', 'Timor-Leste', '🇹🇱', 'USD', '$', 'USD', 'دولار أمريكي', 'asia'],
  ['FJ', 'فيجي', 'Fiji', '🇫🇯', 'FJD', 'FJ$', 'FJD', 'دولار فيجي', 'oceania'],
  ['PG', 'بابوا غينيا الجديدة', 'Papua New Guinea', '🇵🇬', 'PGK', 'K', 'PGK', 'كينا بابوا غينيا', 'oceania'],
  ['SB', 'جزر سليمان', 'Solomon Islands', '🇸🇧', 'SBD', 'SI$', 'SBD', 'دولار جزر سليمان', 'oceania'],
  ['VU', 'فانواتو', 'Vanuatu', '🇻🇺', 'VUV', 'VT', 'VUV', 'فاتو فانواتي', 'oceania'],
  ['WS', 'ساموا', 'Samoa', '🇼🇸', 'WST', 'WS$', 'WST', 'تالا ساموي', 'oceania'],
  ['TO', 'تونغا', 'Tonga', '🇹🇴', 'TOP', 'T$', 'TOP', 'بانغا تونغي', 'oceania'],
  ['HN', 'هندوراس', 'Honduras', '🇭🇳', 'HNL', 'L', 'HNL', 'ليمبيرا هندوراسي', 'americas'],
  ['SV', 'السلفادور', 'El Salvador', '🇸🇻', 'USD', '$', 'USD', 'دولار أمريكي', 'americas'],
  ['NI', 'نيكاراغوا', 'Nicaragua', '🇳🇮', 'NIO', 'C$', 'NIO', 'كوردوبا نيكاراغواي', 'americas'],
  ['JM', 'جامايكا', 'Jamaica', '🇯🇲', 'JMD', 'J$', 'JMD', 'دولار جامايكي', 'americas'],
  ['TT', 'ترينيداد وتوباغو', 'Trinidad and Tobago', '🇹🇹', 'TTD', 'TT$', 'TTD', 'دولار ترينيداد', 'americas'],
  ['BB', 'باربادوس', 'Barbados', '🇧🇧', 'BBD', 'Bds$', 'BBD', 'دولار باربادوسي', 'americas'],
  ['BS', 'الباهاما', 'Bahamas', '🇧🇸', 'BSD', 'B$', 'BSD', 'دولار بهامي', 'americas'],
  ['HT', 'هايتي', 'Haiti', '🇭🇹', 'HTG', 'G', 'HTG', 'غورد هايتي', 'americas'],
  ['BZ', 'بليز', 'Belize', '🇧🇿', 'BZD', 'BZ$', 'BZD', 'دولار بليزي', 'americas'],
  ['GY', 'غيانا', 'Guyana', '🇬🇾', 'GYD', 'G$', 'GYD', 'دولار غياني', 'americas'],
  ['SR', 'سورينام', 'Suriname', '🇸🇷', 'SRD', '$', 'SRD', 'دولار سورينامي', 'americas'],
  ['RW', 'رواندا', 'Rwanda', '🇷🇼', 'RWF', 'RF', 'RWF', 'فرنك رواندي', 'africa'],
  ['BI', 'بوروندي', 'Burundi', '🇧🇮', 'BIF', 'FBu', 'BIF', 'فرنك بوروندي', 'africa'],
  ['MW', 'مالاوي', 'Malawi', '🇲🇼', 'MWK', 'MK', 'MWK', 'كواشا مالاوي', 'africa'],
  ['MZ', 'موزمبيق', 'Mozambique', '🇲🇿', 'MZN', 'MT', 'MZN', 'متكال موزمبيقي', 'africa'],
  ['NA', 'ناميبيا', 'Namibia', '🇳🇦', 'NAD', 'N$', 'NAD', 'دولار ناميبي', 'africa'],
  ['BW', 'بوتسوانا', 'Botswana', '🇧🇼', 'BWP', 'P', 'BWP', 'بولا بوتسواني', 'africa'],
  ['MG', 'مدغشقر', 'Madagascar', '🇲🇬', 'MGA', 'Ar', 'MGA', 'أرياري مدغشقري', 'africa'],
  ['ML', 'مالي', 'Mali', '🇲🇱', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['NE', 'النيجر', 'Niger', '🇳🇪', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['BF', 'بوركينا فاسو', 'Burkina Faso', '🇧🇫', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['TD', 'تشاد', 'Chad', '🇹🇩', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['GA', 'الغابون', 'Gabon', '🇬🇦', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['CG', 'الكونغو', 'Republic of the Congo', '🇨🇬', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['CD', 'الكونغو الديمقراطية', 'DR Congo', '🇨🇩', 'CDF', 'FC', 'CDF', 'فرنك كونغولي', 'africa'],
  ['GN', 'غينيا', 'Guinea', '🇬🇳', 'GNF', 'FG', 'GNF', 'فرنك غيني', 'africa'],
  ['SL', 'سيراليون', 'Sierra Leone', '🇸🇱', 'SLE', 'Le', 'SLE', 'ليون سيراليوني', 'africa'],
  ['LR', 'ليبيريا', 'Liberia', '🇱🇷', 'LRD', 'L$', 'LRD', 'دولار ليبيري', 'africa'],
  ['TG', 'توغو', 'Togo', '🇹🇬', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['BJ', 'بنين', 'Benin', '🇧🇯', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['ER', 'إريتريا', 'Eritrea', '🇪🇷', 'ERN', 'Nfk', 'ERN', 'ناكفا إريترية', 'africa'],
  ['SS', 'جنوب السودان', 'South Sudan', '🇸🇸', 'SSP', 'SS£', 'SSP', 'جنيه جنوب سوداني', 'africa'],
  ['GM', 'غامبيا', 'Gambia', '🇬🇲', 'GMD', 'D', 'GMD', 'دالاسي غامبي', 'africa'],
  ['GW', 'غينيا بيساو', 'Guinea-Bissau', '🇬🇼', 'XOF', 'CFA', 'XOF', 'فرنك غرب أفريقي', 'africa'],
  ['GQ', 'غينيا الاستوائية', 'Equatorial Guinea', '🇬🇶', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['CF', 'أفريقيا الوسطى', 'Central African Republic', '🇨🇫', 'XAF', 'FCFA', 'XAF', 'فرنك وسط أفريقي', 'africa'],
  ['CV', 'الرأس الأخضر', 'Cabo Verde', '🇨🇻', 'CVE', '$', 'CVE', 'إسكودو الرأس الأخضر', 'africa'],
  ['ST', 'ساو تومي وبرينسيبي', 'São Tomé and Príncipe', '🇸🇹', 'STN', 'Db', 'STN', 'دوبرا', 'africa'],
  ['SC', 'سيشل', 'Seychelles', '🇸🇨', 'SCR', '₨', 'SCR', 'روبية سيشلية', 'africa'],
  ['LS', 'ليسوتو', 'Lesotho', '🇱🇸', 'LSL', 'L', 'LSL', 'لوتي ليسوتي', 'africa'],
  ['SZ', 'إسواتيني', 'Eswatini', '🇸🇿', 'SZL', 'L', 'SZL', 'ليلانغيني', 'africa'],
];

const VERIFIED_DIRECT_CODES = new Set(['SA', 'AE', 'EG', 'KW', 'US']);

function getSupportMeta(code: string): {
  supportTier: CountryPricingSupportTier;
  supportNoteAr: string;
} {
  switch (code) {
    case 'SA':
      return {
        supportTier: 'verified_direct',
        supportNoteAr: 'مصادر مباشرة: SFDA الرسمي، صيدلية النهدي، صيدلية الدواء، ليمون، المتحدة، وبحث Google.',
      };
    case 'AE':
      return {
        supportTier: 'verified_direct',
        supportNoteAr: 'مصادر مباشرة مختبرة: صيدلية ابن سينا (BinSina UAE) وصيدلية لايف (Life Pharmacy UAE) بالدرهم الإماراتي (AED).',
      };
    case 'EG':
      return {
        supportTier: 'verified_direct',
        supportNoteAr: 'مصدر مباشر مختبر: قاعدة أسعار الدواء المصرية المحدثة (Egyptian Drugs Pricing DB) بالجنيه المصري (EGP).',
      };
    case 'KW':
      return {
        supportTier: 'verified_direct',
        supportNoteAr: 'مصدر مباشر مختبر: صيدلية سبيريت الكويت (Spirit Healthcare Kuwait) بالدينار الكويتي (KWD).',
      };
    case 'US':
      return {
        supportTier: 'verified_direct',
        supportNoteAr: 'مصدران مباشران مختبران: تسعيرة Medicaid NADAC الرسمية 2026 وMark Cuban Cost Plus Drugs بالدولار (USD).',
      };
    case 'JO':
      return {
        supportTier: 'web_assisted',
        supportNoteAr:
          'يتوفر تحقق محدود عبر البحث لعدم إتاحة واجهة عامة مباشرة من المؤسسة العامة للغذاء والدواء الأردنية (JFDA) من الخادم؛ قد لا تتوفر أسعار لجميع الأدوية.',
      };
    default:
      if (VERIFIED_DIRECT_CODES.has(code)) {
        return {
          supportTier: 'verified_direct',
          supportNoteAr: 'تتوفر مصادر تسعير محلية مباشرة ومختبرة.',
        };
      }
      return {
        supportTier: 'unsupported_direct',
        supportNoteAr:
          'لا توجد قاعدة أسعار دوائية محلية مربوطة مباشرة لهذه الدولة حالياً؛ يمكنك حفظ الأسعار يدوياً بعملة الدولة أو التحقق عند توفر مصدر ويب موثوق.',
      };
  }
}

export const WORLD_COUNTRY_MARKETS: CountryMarketInfo[] = RAW_COUNTRIES.map(
  ([code, nameAr, nameEn, flag, currency, currencySymbolAr, currencySymbolEn, currencyNameAr, region]) => {
    const meta = getSupportMeta(code);
    return {
      code,
      nameAr,
      nameEn,
      flag,
      currency,
      currencySymbolAr,
      currencySymbolEn,
      currencyNameAr,
      region,
      supportTier: meta.supportTier,
      supportNoteAr: meta.supportNoteAr,
    };
  }
);

const COUNTRY_BY_CODE = new Map<string, CountryMarketInfo>(
  WORLD_COUNTRY_MARKETS.map((c) => [c.code.toUpperCase(), c])
);

export function normalizeCountryCode(code?: string | null): string {
  const clean = (code || '').trim().toUpperCase();
  return COUNTRY_BY_CODE.has(clean) ? clean : DEFAULT_COUNTRY_CODE;
}

export function getCountryMarketByCode(code?: string | null): CountryMarketInfo {
  const clean = (code || '').trim().toUpperCase();
  return COUNTRY_BY_CODE.get(clean) || COUNTRY_BY_CODE.get(DEFAULT_COUNTRY_CODE)!;
}

export function searchCountryMarkets(query: string): CountryMarketInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return WORLD_COUNTRY_MARKETS;
  return WORLD_COUNTRY_MARKETS.filter(
    (c) =>
      c.code.toLowerCase().includes(q) ||
      c.nameAr.toLowerCase().includes(q) ||
      c.nameEn.toLowerCase().includes(q) ||
      c.currency.toLowerCase().includes(q) ||
      c.currencyNameAr.toLowerCase().includes(q)
  );
}

export const SAUDI_PRICE_SOURCE_SPECS: CountryPriceSourceSpec[] = [
  {
    id: 'sfda',
    label: 'هيئة الغذاء والدواء السعودية SFDA',
    shortLabel: 'SFDA الرسمي',
    description: 'التسعيرة الرسمية المسجلة',
    isOfficial: true,
    verifiedDirect: true,
  },
  {
    id: 'nahdi',
    label: 'صيدلية النهدي Nahdi',
    shortLabel: 'النهدي',
    description: 'سعر البيع والعرض من متجر النهدي',
    verifiedDirect: true,
  },
  {
    id: 'aldawaa',
    label: 'صيدلية الدواء Al-Dawaa',
    shortLabel: 'الدواء',
    description: 'سعر البيع من صيدلية الدواء',
    verifiedDirect: true,
  },
  {
    id: 'lemon',
    label: 'ليمون Lemon',
    shortLabel: 'ليمون',
    description: 'سعر صيدلية ليمون الإلكتروني',
  },
  {
    id: 'united',
    label: 'صيدليات المتحدة United Pharmacy',
    shortLabel: 'المتحدة',
    description: 'سعر صيدليات المتحدة',
  },
  {
    id: 'google',
    label: 'محرك بحث Google',
    shortLabel: 'Google',
    description: 'بحث ويب مع قراءة صفحات المتاجر الرسمية',
  },
  {
    id: 'all',
    label: 'البحث الشامل من جميع المصادر السابقة',
    shortLabel: 'جميع المصادر',
    description: 'فحص ومقارنة كافة المصادر دفعة واحدة',
  },
];

export function getPriceSourcesForCountry(countryCode?: string | null): CountryPriceSourceSpec[] {
  const code = normalizeCountryCode(countryCode);
  switch (code) {
    case 'SA':
      return SAUDI_PRICE_SOURCE_SPECS;
    case 'AE':
      return [
        {
          id: 'binsina_ae',
          label: 'صيدلية ابن سينا الإمارات (BinSina UAE)',
          shortLabel: 'ابن سينا AE',
          description: 'أسعار البيع المنشورة بالدرهم الإماراتي (AED)',
          verifiedDirect: true,
        },
        {
          id: 'lifepharmacy_ae',
          label: 'صيدلية لايف الإمارات (Life Pharmacy UAE)',
          shortLabel: 'لايف فارمسي AE',
          description: 'بيانات المتجر الإلكتروني في الإمارات (AED)',
          verifiedDirect: true,
        },
        {
          id: 'country_web',
          label: 'بحث صفحات الصيدليات الإماراتية',
          shortLabel: 'بحث الإمارات',
          description: 'التحقق من صفحات المنتجات الإماراتية بالدرهم (AED)',
        },
        {
          id: 'all',
          label: 'البحث الشامل في سوق الإمارات (AED)',
          shortLabel: 'كل مصادر الإمارات',
          description: 'فحص جميع مصادر الإمارات دفعة واحدة',
        },
      ];
    case 'EG':
      return [
        {
          id: 'eg_drugs_db',
          label: 'قاعدة أسعار الدواء المصرية (تسعيرة السوق المصري)',
          shortLabel: 'دليل الدواء المصري',
          description: 'التسعيرة الرسمية المنشورة للأدوية المسجلة في مصر (EGP)',
          isOfficial: true,
          verifiedDirect: true,
        },
        {
          id: 'country_web',
          label: 'بحث مصادر الصيدليات المصرية',
          shortLabel: 'بحث مصر',
          description: 'التحقق من صفحات الأدوية في مصر بالجنيه المصري (EGP)',
        },
        {
          id: 'all',
          label: 'البحث الشامل في السوق المصري (EGP)',
          shortLabel: 'كل مصادر مصر',
          description: 'فحص قاعدة الدواء المصرية والمصادر الإضافية',
        },
      ];
    case 'KW':
      return [
        {
          id: 'spirit_kw',
          label: 'صيدلية سبيريت الكويت (Spirit Healthcare)',
          shortLabel: 'سبيريت الكويت',
          description: 'الأسعار الفعلية في سوق الكويت بالدينار الكويتي (KWD)',
          verifiedDirect: true,
        },
        {
          id: 'country_web',
          label: 'بحث مصادر الصيدليات الكويتية',
          shortLabel: 'بحث الكويت',
          description: 'التحقق من صفحات الصيدليات الكويتية (KWD)',
        },
        {
          id: 'all',
          label: 'البحث الشامل في سوق الكويت (KWD)',
          shortLabel: 'كل مصادر الكويت',
          description: 'فحص جميع مصادر الكويت دفعة واحدة',
        },
      ];
    case 'US':
      return [
        {
          id: 'medicaid_nadac_us',
          label: 'تسعيرة Medicaid NADAC الأمريكية الرسمية (2026)',
          shortLabel: 'NADAC الرسمي',
          description: 'سعر الوحدة الرسمي المعتمد من مراكز الرعاية الأمريكية (USD)',
          isOfficial: true,
          verifiedDirect: true,
        },
        {
          id: 'costplus_us',
          label: 'صيدلية Mark Cuban Cost Plus Drugs',
          shortLabel: 'Cost Plus US',
          description: 'أسعار البيع الفعلية للعبوة والوحدة بالدولار الأمريكي (USD)',
          verifiedDirect: true,
        },
        {
          id: 'country_web',
          label: 'بحث مصادر السوق الأمريكي (USD)',
          shortLabel: 'بحث أمريكا',
          description: 'التحقق من صفحات الأدوية في الولايات المتحدة',
        },
        {
          id: 'all',
          label: 'البحث الشامل في السوق الأمريكي (USD)',
          shortLabel: 'كل مصادر أمريكا',
          description: 'فحص NADAC وCost Plus Drugs دفعة واحدة',
        },
      ];
    case 'JO':
      return [
        {
          id: 'jfda_jo',
          label: 'المؤسسة العامة للغذاء والدواء الأردنية JFDA / البحث الأردني',
          shortLabel: 'JFDA / الأردن',
          description: 'محاولة التحقق من التسعيرة والصفحات الأردنية بالدينار (JOD)',
          isOfficial: true,
        },
        {
          id: 'country_web',
          label: 'بحث صفحات الصيدليات الأردنية',
          shortLabel: 'بحث الأردن',
          description: 'فحص صفحات المنتجات الأردنية المنشورة إن توفرت (JOD)',
        },
        {
          id: 'all',
          label: 'البحث الشامل في السوق الأردني (JOD)',
          shortLabel: 'كل مصادر الأردن',
          description: 'فحص المصادر الأردنية المتاحة بصدق',
        },
      ];
    default: {
      const country = getCountryMarketByCode(code);
      return [
        {
          id: 'country_web',
          label: `بحث السوق المحلي (${country.nameAr})`,
          shortLabel: `بحث ${country.code}`,
          description: `فحص صفحات أسعار الأدوية المتاحة بعملة ${country.currency} دون افتراض أسعار غير مؤكدة`,
        },
      ];
    }
  }
}

export function getDefaultPriceSourceForCountry(countryCode?: string | null): CountryPriceSourceId {
  const code = normalizeCountryCode(countryCode);
  if (code === 'SA') return 'sfda';
  const list = getPriceSourcesForCountry(code);
  return list[0]?.id || 'country_web';
}

export function isValidSourceForCountry(
  sourceId: string | undefined | null,
  countryCode?: string | null
): sourceId is CountryPriceSourceId {
  if (!sourceId) return false;
  return getPriceSourcesForCountry(countryCode).some((s) => s.id === sourceId);
}
