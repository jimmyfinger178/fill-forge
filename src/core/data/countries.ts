// Country code <-> name <-> alias table used by the semantic option matcher.
// DOM-free and bundled locally; never fetched. Covers common countries in English
// and Russian plus frequent informal names (USA, UK, РФ, США ...).

export interface CountryEntry {
  /** ISO 3166-1 alpha-2. */
  readonly code: string;
  /** ISO 3166-1 alpha-3. */
  readonly alpha3: string;
  readonly nameEn: string;
  readonly nameRu: string;
  readonly aliases?: readonly string[];
}

export const COUNTRIES: readonly CountryEntry[] = [
  { code: 'RU', alpha3: 'RUS', nameEn: 'Russia', nameRu: 'Россия', aliases: ['Russian Federation', 'Российская Федерация', 'РФ'] },
  { code: 'US', alpha3: 'USA', nameEn: 'United States', nameRu: 'США', aliases: ['United States of America', 'USA', 'Соединенные Штаты', 'Соединённые Штаты Америки', 'Америка'] },
  { code: 'GB', alpha3: 'GBR', nameEn: 'United Kingdom', nameRu: 'Великобритания', aliases: ['UK', 'U.K.', 'Great Britain', 'England', 'Англия', 'Соединенное Королевство', 'Соединённое Королевство', 'Британия'] },
  { code: 'DE', alpha3: 'DEU', nameEn: 'Germany', nameRu: 'Германия', aliases: ['Deutschland', 'ФРГ'] },
  { code: 'FR', alpha3: 'FRA', nameEn: 'France', nameRu: 'Франция' },
  { code: 'IT', alpha3: 'ITA', nameEn: 'Italy', nameRu: 'Италия' },
  { code: 'ES', alpha3: 'ESP', nameEn: 'Spain', nameRu: 'Испания' },
  { code: 'PT', alpha3: 'PRT', nameEn: 'Portugal', nameRu: 'Португалия' },
  { code: 'NL', alpha3: 'NLD', nameEn: 'Netherlands', nameRu: 'Нидерланды', aliases: ['Holland', 'Голландия'] },
  { code: 'BE', alpha3: 'BEL', nameEn: 'Belgium', nameRu: 'Бельгия' },
  { code: 'CH', alpha3: 'CHE', nameEn: 'Switzerland', nameRu: 'Швейцария' },
  { code: 'AT', alpha3: 'AUT', nameEn: 'Austria', nameRu: 'Австрия' },
  { code: 'SE', alpha3: 'SWE', nameEn: 'Sweden', nameRu: 'Швеция' },
  { code: 'NO', alpha3: 'NOR', nameEn: 'Norway', nameRu: 'Норвегия' },
  { code: 'DK', alpha3: 'DNK', nameEn: 'Denmark', nameRu: 'Дания' },
  { code: 'FI', alpha3: 'FIN', nameEn: 'Finland', nameRu: 'Финляндия' },
  { code: 'IS', alpha3: 'ISL', nameEn: 'Iceland', nameRu: 'Исландия' },
  { code: 'IE', alpha3: 'IRL', nameEn: 'Ireland', nameRu: 'Ирландия' },
  { code: 'PL', alpha3: 'POL', nameEn: 'Poland', nameRu: 'Польша' },
  { code: 'CZ', alpha3: 'CZE', nameEn: 'Czech Republic', nameRu: 'Чехия', aliases: ['Czechia', 'Чешская Республика'] },
  { code: 'SK', alpha3: 'SVK', nameEn: 'Slovakia', nameRu: 'Словакия' },
  { code: 'HU', alpha3: 'HUN', nameEn: 'Hungary', nameRu: 'Венгрия' },
  { code: 'RO', alpha3: 'ROU', nameEn: 'Romania', nameRu: 'Румыния' },
  { code: 'BG', alpha3: 'BGR', nameEn: 'Bulgaria', nameRu: 'Болгария' },
  { code: 'GR', alpha3: 'GRC', nameEn: 'Greece', nameRu: 'Греция' },
  { code: 'HR', alpha3: 'HRV', nameEn: 'Croatia', nameRu: 'Хорватия' },
  { code: 'RS', alpha3: 'SRB', nameEn: 'Serbia', nameRu: 'Сербия' },
  { code: 'SI', alpha3: 'SVN', nameEn: 'Slovenia', nameRu: 'Словения' },
  { code: 'BA', alpha3: 'BIH', nameEn: 'Bosnia and Herzegovina', nameRu: 'Босния и Герцеговина' },
  { code: 'MK', alpha3: 'MKD', nameEn: 'North Macedonia', nameRu: 'Северная Македония' },
  { code: 'AL', alpha3: 'ALB', nameEn: 'Albania', nameRu: 'Албания' },
  { code: 'EE', alpha3: 'EST', nameEn: 'Estonia', nameRu: 'Эстония' },
  { code: 'LV', alpha3: 'LVA', nameEn: 'Latvia', nameRu: 'Латвия' },
  { code: 'LT', alpha3: 'LTU', nameEn: 'Lithuania', nameRu: 'Литва' },
  { code: 'MD', alpha3: 'MDA', nameEn: 'Moldova', nameRu: 'Молдова', aliases: ['Republic of Moldova', 'Республика Молдова'] },
  { code: 'UA', alpha3: 'UKR', nameEn: 'Ukraine', nameRu: 'Украина' },
  { code: 'BY', alpha3: 'BLR', nameEn: 'Belarus', nameRu: 'Беларусь', aliases: ['Белоруссия', 'Республика Беларусь'] },
  { code: 'KZ', alpha3: 'KAZ', nameEn: 'Kazakhstan', nameRu: 'Казахстан', aliases: ['Республика Казахстан'] },
  { code: 'UZ', alpha3: 'UZB', nameEn: 'Uzbekistan', nameRu: 'Узбекистан' },
  { code: 'KG', alpha3: 'KGZ', nameEn: 'Kyrgyzstan', nameRu: 'Кыргызстан', aliases: ['Kyrgyz Republic', 'Киргизия'] },
  { code: 'TJ', alpha3: 'TJK', nameEn: 'Tajikistan', nameRu: 'Таджикистан' },
  { code: 'TM', alpha3: 'TKM', nameEn: 'Turkmenistan', nameRu: 'Туркменистан' },
  { code: 'AZ', alpha3: 'AZE', nameEn: 'Azerbaijan', nameRu: 'Азербайджан' },
  { code: 'AM', alpha3: 'ARM', nameEn: 'Armenia', nameRu: 'Армения' },
  { code: 'GE', alpha3: 'GEO', nameEn: 'Georgia', nameRu: 'Грузия' },
  { code: 'TR', alpha3: 'TUR', nameEn: 'Turkey', nameRu: 'Турция', aliases: ['Türkiye', 'Turkiye'] },
  { code: 'CY', alpha3: 'CYP', nameEn: 'Cyprus', nameRu: 'Кипр' },
  { code: 'MT', alpha3: 'MLT', nameEn: 'Malta', nameRu: 'Мальта' },
  { code: 'LU', alpha3: 'LUX', nameEn: 'Luxembourg', nameRu: 'Люксембург' },
  { code: 'MC', alpha3: 'MCO', nameEn: 'Monaco', nameRu: 'Монако' },
  { code: 'LI', alpha3: 'LIE', nameEn: 'Liechtenstein', nameRu: 'Лихтенштейн' },
  { code: 'AD', alpha3: 'AND', nameEn: 'Andorra', nameRu: 'Андорра' },
  { code: 'SM', alpha3: 'SMR', nameEn: 'San Marino', nameRu: 'Сан-Марино' },
  { code: 'VA', alpha3: 'VAT', nameEn: 'Vatican City', nameRu: 'Ватикан', aliases: ['Holy See'] },
  { code: 'CN', alpha3: 'CHN', nameEn: 'China', nameRu: 'Китай', aliases: ["People's Republic of China", 'КНР', 'Китайская Народная Республика'] },
  { code: 'JP', alpha3: 'JPN', nameEn: 'Japan', nameRu: 'Япония' },
  { code: 'KR', alpha3: 'KOR', nameEn: 'South Korea', nameRu: 'Южная Корея', aliases: ['Korea, Republic of', 'Republic of Korea', 'Korea', 'Корея'] },
  { code: 'KP', alpha3: 'PRK', nameEn: 'North Korea', nameRu: 'Северная Корея', aliases: ['КНДР'] },
  { code: 'IN', alpha3: 'IND', nameEn: 'India', nameRu: 'Индия' },
  { code: 'ID', alpha3: 'IDN', nameEn: 'Indonesia', nameRu: 'Индонезия' },
  { code: 'MY', alpha3: 'MYS', nameEn: 'Malaysia', nameRu: 'Малайзия' },
  { code: 'SG', alpha3: 'SGP', nameEn: 'Singapore', nameRu: 'Сингапур' },
  { code: 'TH', alpha3: 'THA', nameEn: 'Thailand', nameRu: 'Таиланд' },
  { code: 'VN', alpha3: 'VNM', nameEn: 'Vietnam', nameRu: 'Вьетнам', aliases: ['Viet Nam'] },
  { code: 'PH', alpha3: 'PHL', nameEn: 'Philippines', nameRu: 'Филиппины' },
  { code: 'PK', alpha3: 'PAK', nameEn: 'Pakistan', nameRu: 'Пакистан' },
  { code: 'BD', alpha3: 'BGD', nameEn: 'Bangladesh', nameRu: 'Бангладеш' },
  { code: 'LK', alpha3: 'LKA', nameEn: 'Sri Lanka', nameRu: 'Шри-Ланка' },
  { code: 'NP', alpha3: 'NPL', nameEn: 'Nepal', nameRu: 'Непал' },
  { code: 'MN', alpha3: 'MNG', nameEn: 'Mongolia', nameRu: 'Монголия' },
  { code: 'AU', alpha3: 'AUS', nameEn: 'Australia', nameRu: 'Австралия' },
  { code: 'NZ', alpha3: 'NZL', nameEn: 'New Zealand', nameRu: 'Новая Зеландия' },
  { code: 'CA', alpha3: 'CAN', nameEn: 'Canada', nameRu: 'Канада' },
  { code: 'MX', alpha3: 'MEX', nameEn: 'Mexico', nameRu: 'Мексика' },
  { code: 'BR', alpha3: 'BRA', nameEn: 'Brazil', nameRu: 'Бразилия' },
  { code: 'AR', alpha3: 'ARG', nameEn: 'Argentina', nameRu: 'Аргентина' },
  { code: 'CL', alpha3: 'CHL', nameEn: 'Chile', nameRu: 'Чили' },
  { code: 'CO', alpha3: 'COL', nameEn: 'Colombia', nameRu: 'Колумбия' },
  { code: 'PE', alpha3: 'PER', nameEn: 'Peru', nameRu: 'Перу' },
  { code: 'VE', alpha3: 'VEN', nameEn: 'Venezuela', nameRu: 'Венесуэла' },
  { code: 'EC', alpha3: 'ECU', nameEn: 'Ecuador', nameRu: 'Эквадор' },
  { code: 'UY', alpha3: 'URY', nameEn: 'Uruguay', nameRu: 'Уругвай' },
  { code: 'PY', alpha3: 'PRY', nameEn: 'Paraguay', nameRu: 'Парагвай' },
  { code: 'BO', alpha3: 'BOL', nameEn: 'Bolivia', nameRu: 'Боливия' },
  { code: 'CR', alpha3: 'CRI', nameEn: 'Costa Rica', nameRu: 'Коста-Рика' },
  { code: 'PA', alpha3: 'PAN', nameEn: 'Panama', nameRu: 'Панама' },
  { code: 'CU', alpha3: 'CUB', nameEn: 'Cuba', nameRu: 'Куба' },
  { code: 'DO', alpha3: 'DOM', nameEn: 'Dominican Republic', nameRu: 'Доминиканская Республика' },
  { code: 'JM', alpha3: 'JAM', nameEn: 'Jamaica', nameRu: 'Ямайка' },
  { code: 'IL', alpha3: 'ISR', nameEn: 'Israel', nameRu: 'Израиль' },
  { code: 'AE', alpha3: 'ARE', nameEn: 'United Arab Emirates', nameRu: 'ОАЭ', aliases: ['UAE', 'Объединенные Арабские Эмираты', 'Объединённые Арабские Эмираты'] },
  { code: 'SA', alpha3: 'SAU', nameEn: 'Saudi Arabia', nameRu: 'Саудовская Аравия' },
  { code: 'QA', alpha3: 'QAT', nameEn: 'Qatar', nameRu: 'Катар' },
  { code: 'KW', alpha3: 'KWT', nameEn: 'Kuwait', nameRu: 'Кувейт' },
  { code: 'BH', alpha3: 'BHR', nameEn: 'Bahrain', nameRu: 'Бахрейн' },
  { code: 'OM', alpha3: 'OMN', nameEn: 'Oman', nameRu: 'Оман' },
  { code: 'JO', alpha3: 'JOR', nameEn: 'Jordan', nameRu: 'Иордания' },
  { code: 'LB', alpha3: 'LBN', nameEn: 'Lebanon', nameRu: 'Ливан' },
  { code: 'EG', alpha3: 'EGY', nameEn: 'Egypt', nameRu: 'Египет' },
  { code: 'MA', alpha3: 'MAR', nameEn: 'Morocco', nameRu: 'Марокко' },
  { code: 'TN', alpha3: 'TUN', nameEn: 'Tunisia', nameRu: 'Тунис' },
  { code: 'DZ', alpha3: 'DZA', nameEn: 'Algeria', nameRu: 'Алжир' },
  { code: 'NG', alpha3: 'NGA', nameEn: 'Nigeria', nameRu: 'Нигерия' },
  { code: 'KE', alpha3: 'KEN', nameEn: 'Kenya', nameRu: 'Кения' },
  { code: 'ZA', alpha3: 'ZAF', nameEn: 'South Africa', nameRu: 'ЮАР', aliases: ['Южно-Африканская Республика'] },
  { code: 'ET', alpha3: 'ETH', nameEn: 'Ethiopia', nameRu: 'Эфиопия' },
  { code: 'GH', alpha3: 'GHA', nameEn: 'Ghana', nameRu: 'Гана' },
  { code: 'TZ', alpha3: 'TZA', nameEn: 'Tanzania', nameRu: 'Танзания' },
  { code: 'UG', alpha3: 'UGA', nameEn: 'Uganda', nameRu: 'Уганда' },
  { code: 'ZW', alpha3: 'ZWE', nameEn: 'Zimbabwe', nameRu: 'Зимбабве' },
  { code: 'ZM', alpha3: 'ZMB', nameEn: 'Zambia', nameRu: 'Замбия' },
  { code: 'CM', alpha3: 'CMR', nameEn: 'Cameroon', nameRu: 'Камерун' },
  { code: 'CI', alpha3: 'CIV', nameEn: "Côte d'Ivoire", nameRu: "Кот-д'Ивуар", aliases: ['Ivory Coast', 'Cote dIvoire'] },
  { code: 'SN', alpha3: 'SEN', nameEn: 'Senegal', nameRu: 'Сенегал' },
  { code: 'LY', alpha3: 'LBY', nameEn: 'Libya', nameRu: 'Ливия' },
  { code: 'SD', alpha3: 'SDN', nameEn: 'Sudan', nameRu: 'Судан' },
  { code: 'IQ', alpha3: 'IRQ', nameEn: 'Iraq', nameRu: 'Ирак' },
  { code: 'IR', alpha3: 'IRN', nameEn: 'Iran', nameRu: 'Иран' },
  { code: 'AF', alpha3: 'AFG', nameEn: 'Afghanistan', nameRu: 'Афганистан' },
  { code: 'MM', alpha3: 'MMR', nameEn: 'Myanmar', nameRu: 'Мьянма', aliases: ['Burma', 'Бирма'] },
  { code: 'KH', alpha3: 'KHM', nameEn: 'Cambodia', nameRu: 'Камбоджа' },
  { code: 'LA', alpha3: 'LAO', nameEn: 'Laos', nameRu: 'Лаос' },
  { code: 'BN', alpha3: 'BRN', nameEn: 'Brunei', nameRu: 'Бруней' },
  { code: 'FJ', alpha3: 'FJI', nameEn: 'Fiji', nameRu: 'Фиджи' },
  { code: 'TW', alpha3: 'TWN', nameEn: 'Taiwan', nameRu: 'Тайвань' },
  { code: 'HK', alpha3: 'HKG', nameEn: 'Hong Kong', nameRu: 'Гонконг' },
  { code: 'MO', alpha3: 'MAC', nameEn: 'Macau', nameRu: 'Макао' },
  { code: 'PS', alpha3: 'PSE', nameEn: 'Palestine', nameRu: 'Палестина' },
  { code: 'XK', alpha3: 'XKX', nameEn: 'Kosovo', nameRu: 'Косово' },
  { code: 'MV', alpha3: 'MDV', nameEn: 'Maldives', nameRu: 'Мальдивы' },
  { code: 'BT', alpha3: 'BTN', nameEn: 'Bhutan', nameRu: 'Бутан' },
  { code: 'TL', alpha3: 'TLS', nameEn: 'Timor-Leste', nameRu: 'Восточный Тимор', aliases: ['East Timor'] },
  { code: 'PG', alpha3: 'PNG', nameEn: 'Papua New Guinea', nameRu: 'Папуа — Новая Гвинея' },
  { code: 'BS', alpha3: 'BHS', nameEn: 'Bahamas', nameRu: 'Багамские Острова' },
  { code: 'BB', alpha3: 'BRB', nameEn: 'Barbados', nameRu: 'Барбадос' },
  { code: 'TT', alpha3: 'TTO', nameEn: 'Trinidad and Tobago', nameRu: 'Тринидад и Тобаго' },
  { code: 'HT', alpha3: 'HTI', nameEn: 'Haiti', nameRu: 'Гаити' },
  { code: 'HN', alpha3: 'HND', nameEn: 'Honduras', nameRu: 'Гондурас' },
  { code: 'GT', alpha3: 'GTM', nameEn: 'Guatemala', nameRu: 'Гватемала' },
  { code: 'SV', alpha3: 'SLV', nameEn: 'El Salvador', nameRu: 'Сальвадор' },
  { code: 'NI', alpha3: 'NIC', nameEn: 'Nicaragua', nameRu: 'Никарагуа' },
  { code: 'BZ', alpha3: 'BLZ', nameEn: 'Belize', nameRu: 'Белиз' },
  { code: 'SR', alpha3: 'SUR', nameEn: 'Suriname', nameRu: 'Суринам' },
  { code: 'GY', alpha3: 'GUY', nameEn: 'Guyana', nameRu: 'Гайана' },
];

function keyOf(input: string): string {
  return input
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .trim();
}

const COUNTRY_INDEX = new Map<string, CountryEntry>();

function addKey(entry: CountryEntry, raw: string): void {
  const key = keyOf(raw);
  if (key && !COUNTRY_INDEX.has(key)) COUNTRY_INDEX.set(key, entry);
}

for (const entry of COUNTRIES) {
  addKey(entry, entry.code);
  addKey(entry, entry.alpha3);
  addKey(entry, entry.nameEn);
  addKey(entry, entry.nameRu);
  for (const alias of entry.aliases ?? []) addKey(entry, alias);
}

/** Resolves a country code, English/Russian name or informal alias to an entry, or null. */
export function findCountry(input: string): CountryEntry | null {
  const direct = COUNTRY_INDEX.get(keyOf(input));
  if (direct) return direct;
  // "Russia (RU)", "United States [US]" and similar decorated option texts.
  const stripped = input.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  if (stripped !== input) return COUNTRY_INDEX.get(keyOf(stripped)) ?? null;
  return null;
}
