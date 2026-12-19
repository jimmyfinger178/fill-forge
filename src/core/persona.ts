// "Единая персона": one persona is derived deterministically from seed + profileId,
// independently of which fields the page contains. Every field of the same type in a
// plan therefore receives coherent data, and adding or removing fields never shifts
// the values of the remaining ones. The edge-cases profile is intentionally excluded:
// its generators stay independent and random per field.
import { fieldRng, type Rng } from './rng';
import {
  CAR_MODELS_RU,
  CITIES,
  CITY_POSTAL_PREFIXES,
  CITY_REGIONS,
  DISTRICTS,
  EMAIL_DOMAINS,
  FEMALE_FIRST_NAMES,
  INSURANCE_COMPANIES_RU,
  JOB_TITLES,
  LAST_NAMES_MALE,
  LAST_NAMES_NEUTRAL,
  MALE_FIRST_NAMES,
  MIDDLE_NAME_BASES,
  ORGANIZATION_NAMES,
  ORGANIZATION_PREFIXES,
  ORGANIZATION_SUFFIXES,
  PLATE_LETTERS_RU,
  PLATE_REGIONS_RU,
  STREET_NAMES,
  STREET_TYPES,
  VIN_WMI_RU,
  CARD_ISSUERS_RU,
} from './data/dict';
import {
  CAR_MODELS_EN,
  FEMALE_FIRST_NAMES_EN,
  INSURANCE_COMPANIES_EN,
  JOB_TITLES_EN,
  LAST_NAMES_EN,
  MALE_FIRST_NAMES_EN,
  MALE_MIDDLE_NAMES_EN,
  FEMALE_MIDDLE_NAMES_EN,
  ORGANIZATIONS_EN,
  PLATE_LETTERS_EN,
  STREET_NAMES_EN,
  US_CITIES,
  CARD_ISSUERS_EN,
  AREA_CODES_EN,
} from './data/dict.en';
import { completeInn, completeOgrn, completeSnils } from './validators/ru';
import { buildIban, completeLuhn, completeRouting, VIN_CHARS, vinCheckDigit } from './validators/intl';
import { type Gender } from './generators/types';

export type CardBrand = 'Visa' | 'MasterCard';

export interface PhoneParts {
  /** Full formatted number, e.g. "+7 (999) 123-45-67" or "+1 (415) 555-0134". */
  phone: string;
  countryCode: string;
  national: string;
  areaCode: string;
  local: string;
  localPrefix: string;
  localSuffix: string;
}

export interface CardInfo {
  brand: CardBrand;
  /** Digits only, without separators. */
  number: string;
  expMonth: number;
  expYear: number;
  /** "MM/YY" */
  exp: string;
  /** Month with leading zero: "01".."12". */
  expMonthText: string;
  /** Four-digit year: "2027".. */
  expYearText: string;
  cvc: string;
  issuer: string;
  supportPhone: string;
}

export interface VehicleInfo {
  make: string;
  model: string;
  year: number;
  vin: string;
  licensePlate: string;
  engineNumber: string;
  registration: string;
  title: string;
  insuranceCompany: string;
  insurancePolicy: string;
}

export interface Persona {
  profileId: string;
  seed: string;
  locale: 'ru-RU' | 'en-US';
  gender: Gender;
  title: string;
  firstName: string;
  middleName: string;
  middleInitial: string;
  lastName: string;
  fullName: string;
  /** Name in Latin letters for payment cards (transliterated for the RU persona). */
  ccGivenName: string;
  ccFamilyName: string;
  ccAdditionalName: string;
  ccName: string;
  birthDay: number;
  birthMonth: number;
  birthYear: number;
  /** Age in full years at the reference date (now). */
  age: (now: number) => number;
  email: string;
  login: string;
  phone: PhoneParts;
  fax: PhoneParts;
  workPhone: PhoneParts;
  organization: string;
  jobTitle: string;
  income: number;
  /** First label for the synthetic website; the generator adds a number and the reserved example.com domain. */
  websiteWord: string;
  country: string;
  countryName: string;
  city: string;
  region: string;
  regionCode: string;
  district: string;
  street: string;
  house: string;
  building: string;
  apartment: string;
  addressLine1: string;
  addressLine2: string;
  addressLine3: string;
  addressFull: string;
  postalCode: string;
  inn: string;
  snils: string;
  ogrn: string;
  ogrnip: string;
  kpp: string;
  bik: string;
  passport: string;
  /** Null when the locale has no such identifier (e.g. SSN in the RU persona). */
  ssn: string | null;
  driverLicense: string;
  iban: string;
  swift: string;
  bankAccount: string;
  /** Null for locales without US routing numbers. */
  usRouting: string | null;
  nationalInsurance: string;
  card: CardInfo;
  vehicle: VehicleInfo;
}

const MIDDLE_NAME_EXCEPTIONS: Readonly<Record<string, readonly [string, string]>> = {
  'Пётр': ['Петрович', 'Петровна'],
  'Павел': ['Павлович', 'Павловна'],
  'Лев': ['Львович', 'Львовна'],
  'Илья': ['Ильич', 'Ильична'],
  'Никита': ['Никитич', 'Никитична'],
  'Дмитрий': ['Дмитриевич', 'Дмитриевна'],
  'Ярослав': ['Ярославович', 'Ярославовна'],
  'Даниил': ['Даниилович', 'Данииловна'],
  'Егор': ['Егорович', 'Егоровна'],
  'Фёдор': ['Фёдорович', 'Фёдоровна'],
};

/** Derives a patronymic from a base name. Pure and deterministic. */
export function deriveMiddleName(base: string, gender: Gender): string {
  const exception = MIDDLE_NAME_EXCEPTIONS[base];
  if (exception) return gender === 'male' ? exception[0] : exception[1];
  if (base.endsWith('ий')) {
    const stem = base.slice(0, -2);
    return gender === 'male' ? `${stem}ьевич` : `${stem}ьевна`;
  }
  if (base.endsWith('ей') || base.endsWith('ай')) {
    const stem = base.slice(0, -2);
    return gender === 'male' ? `${stem}еевич` : `${stem}еевна`;
  }
  if (base.endsWith('а')) {
    const stem = base.slice(0, -1);
    return gender === 'male' ? `${stem}ич` : `${stem}ична`;
  }
  return gender === 'male' ? `${base}ович` : `${base}овна`;
}

export const CYRILLIC_TO_LATIN: Readonly<Record<string, string>> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Lower-case Latin transliteration. */
export function transliterate(input: string): string {
  let out = '';
  for (const char of input.toLowerCase()) {
    out += CYRILLIC_TO_LATIN[char] ?? char;
  }
  return out;
}

export function capitalize(value: string): string {
  const first = value.charAt(0);
  return first ? first.toUpperCase() + value.slice(1) : value;
}

/** Title-cased Latin transliteration: "Александр" -> "Aleksandr". */
export function latinName(input: string): string {
  return transliterate(input)
    .split(/([\s-])/)
    .map((part) => (part === ' ' || part === '-' ? part : capitalize(part)))
    .join('');
}

function pickGender(rng: Rng): Gender {
  return rng.bool(0.5) ? 'male' : 'female';
}

function birthFromRng(rng: Rng): { day: number; month: number; year: number } {
  const year = rng.int(1960, 2005);
  const month = rng.int(1, 12);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = rng.int(1, daysInMonth);
  return { day, month, year };
}

/** Age in full years on the given date. */
export function ageAt(birthDay: number, birthMonth: number, birthYear: number, now: number): number {
  const date = new Date(now);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  let age = year - birthYear;
  if (month < birthMonth || (month === birthMonth && day < birthDay)) age -= 1;
  return Math.max(0, age);
}

/** Days in a month for a real calendar date. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function makeRuPhone(rng: Rng, code: string): PhoneParts {
  const areaCode = code;
  const localPrefix = String(rng.int(100, 999));
  const localSuffix = `${String(rng.int(10, 99))}-${String(rng.int(10, 99))}`;
  const local = `${localPrefix}-${localSuffix}`;
  const phone = `+7 (${areaCode}) ${local}`;
  return {
    phone,
    countryCode: '+7',
    national: `${areaCode} ${local}`,
    areaCode,
    local,
    localPrefix,
    localSuffix,
  };
}

function makeUsPhone(rng: Rng, areaCode: string): PhoneParts {
  const localPrefix = '555';
  // 555-0100..555-0199 is the range reserved for fictional use.
  const localSuffix = `01${String(rng.int(0, 99)).padStart(2, '0')}`;
  const local = `${localPrefix}-${localSuffix}`;
  const phone = `+1 (${areaCode}) ${local}`;
  return {
    phone,
    countryCode: '+1',
    national: `(${areaCode}) ${local}`,
    areaCode,
    local,
    localPrefix,
    localSuffix,
  };
}

function makeCard(rng: Rng, issuer: string, supportPhone: string, now: number): CardInfo {
  const brand: CardBrand = rng.bool(0.5) ? 'Visa' : 'MasterCard';
  const body = brand === 'Visa' ? `411111${rng.string(9, '0123456789')}` : `555555${rng.string(9, '0123456789')}`;
  const number = completeLuhn(body);
  const currentYear = new Date(now).getUTCFullYear();
  const expYear = currentYear + rng.int(1, 4);
  const expMonth = rng.int(1, 12);
  const expMonthText = String(expMonth).padStart(2, '0');
  return {
    brand,
    number,
    expMonth,
    expYear,
    exp: `${expMonthText}/${String(expYear % 100).padStart(2, '0')}`,
    expMonthText,
    expYearText: String(expYear),
    cvc: rng.string(3, '0123456789'),
    issuer,
    supportPhone,
  };
}

function buildVin(rng: Rng, wmi: string, year: number): string {
  // Positions: WMI (1-3), descriptor (4-8), check digit (9), model year (10),
  // plant (11), sequential serial (12-17).
  const yearCodes = 'ABCDEFGHJKLMNPRST';
  const yearCode = yearCodes[year - 2010] ?? 'S';
  const plant = rng.pick(['A', 'C', 'E', 'F', 'G', 'H', 'K', 'L', 'N', 'T', 'U']);
  const serial = String(rng.int(100000, 999999));
  const head = `${wmi}${rng.string(5, VIN_CHARS)}0${yearCode}${plant}${serial}`;
  const check = vinCheckDigit(head) ?? '0';
  return `${head.slice(0, 8)}${check}${head.slice(9)}`;
}

function buildUsVin(rng: Rng, wmi: string, year: number): string {
  // US VINs carry a plant code in position 11 and a sequential serial in 12..17.
  const yearCodes = 'ABCDEFGHJKLMNPRST';
  const yearCode = yearCodes[year - 2010] ?? 'S';
  const plant = rng.pick(['A', 'C', 'E', 'F', 'G', 'H', 'K', 'L', 'N', 'T', 'U']);
  const serial = String(rng.int(100000, 999999));
  const head = `${wmi}${rng.string(5, VIN_CHARS)}0${yearCode}${plant}${serial}`;
  const check = vinCheckDigit(head) ?? '0';
  return `${head.slice(0, 8)}${check}${head.slice(9)}`;
}

function buildRuPersona(rng: Rng, profileId: string, seed: string, now: number): Persona {
  const gender = pickGender(rng);
  const firstName = rng.pick(gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
  let lastName: string;
  if (rng.bool(0.1)) {
    lastName = rng.pick(LAST_NAMES_NEUTRAL);
  } else {
    const male = rng.pick(LAST_NAMES_MALE);
    lastName = gender === 'male' ? male : `${male}а`;
  }
  const middleName = deriveMiddleName(rng.pick(MIDDLE_NAME_BASES), gender);
  const middleInitial = `${middleName.charAt(0)}.`;
  const fullName = `${lastName} ${firstName} ${middleName}`;
  const birth = birthFromRng(rng);

  const ccGivenName = latinName(firstName);
  const ccFamilyName = latinName(lastName);
  const ccAdditionalName = latinName(middleName);
  const ccName = `${ccFamilyName} ${ccGivenName}`.toUpperCase();

  const emailLocal = `${transliterate(firstName)}.${transliterate(lastName)}${rng.int(10, 99)}`;
  const email = `${emailLocal}@${rng.pick(EMAIL_DOMAINS)}`;
  const loginBase = `${transliterate(firstName)}_${transliterate(lastName)}`.replace(/[^a-z_]/g, '').slice(0, 24) || 'user';
  const login = `${loginBase}${rng.int(10, 999)}`;

  const workPhone = makeRuPhone(rng, rng.pick(['495', '499', '812', '383', '343']));
  const cellPhone = makeRuPhone(rng, rng.pick(['900', '903', '905', '906', '909', '911', '916', '925', '926', '929', '936', '962', '964', '965', '966', '977', '985', '986', '988', '999']));
  const faxPhone = makeRuPhone(rng, rng.pick(['495', '499', '812']));

  const city = rng.pick(CITIES);
  const region = CITY_REGIONS[city] ?? 'Московская область';
  const district = `${rng.pick(DISTRICTS)} район`;
  const street = `${rng.pick(STREET_TYPES)} ${rng.pick(STREET_NAMES)}`;
  const house = String(rng.int(1, 120));
  const building = String(rng.int(1, 8));
  const apartment = String(rng.int(1, 300));
  const addressLine1 = `${street}, д. ${house}`;
  const addressLine2 = `кв. ${apartment}`;
  const addressLine3 = `корп. ${building}`;
  const addressFull = `${city}, ${street}, д. ${house}, корп. ${building}, кв. ${apartment}`;
  const postalPrefixes = CITY_POSTAL_PREFIXES[city] ?? [String(rng.int(100, 699))];
  const postalCode = `${rng.pick(postalPrefixes)}${String(rng.int(0, 99)).padStart(2, '0')}`;

  const organization = `${rng.pick(ORGANIZATION_PREFIXES)} «${rng.pick(ORGANIZATION_NAMES)} ${rng.pick(ORGANIZATION_SUFFIXES)}»`;
  const jobTitle = rng.pick(JOB_TITLES);
  const income = rng.int(45000, 350000);
  const websiteWord = rng.pick(['vector', 'gorizont', 'impuls', 'kvant', 'meridian', 'orion', 'progress', 'sirius']);

  const innBody = String(rng.int(1, 92)).padStart(2, '0') + rng.string(8, '0123456789');
  const inn = completeInn(innBody) ?? `${innBody}00`;
  const snilsBody = rng.string(9, '0123456789');
  const snils = completeSnils(snilsBody) ?? `${snilsBody}00`;
  const ogrnFirst = rng.pick(['1', '5']);
  const ogrnBody = ogrnFirst + String(rng.int(0, 99)).padStart(2, '0') + rng.string(9, '0123456789');
  const ogrn = completeOgrn(ogrnBody) ?? `${ogrnBody}0`;
  const ogrnipBody = '3' + String(rng.int(4, 24)).padStart(2, '0') + rng.string(11, '0123456789');
  const ogrnip = completeOgrn(ogrnipBody) ?? `${ogrnipBody}0`;
  const kpp = `${String(rng.int(1, 92)).padStart(2, '0')}${rng.pick(['01', '02', '05', '43', '44', '45'])}${String(rng.int(1, 999)).padStart(3, '0')}`;
  const bik = `04${rng.string(7, '0123456789')}`;
  const passport = `${String(rng.int(10, 99))} ${String(rng.int(1, 20)).padStart(2, '0')} ${rng.int(100000, 999999)}`;
  const driverLicense = `${String(rng.int(10, 99))} ${String(rng.int(1, 20)).padStart(2, '0')} ${rng.int(100000, 999999)}`;

  // GB-format synthetic IBAN on a fictitious sort code / account; never a real bank.
  const bban = `NWBK${rng.string(6, '0123456789')}${rng.string(8, '0123456789')}`;
  const iban = buildIban('GB', bban);
  const swift = `NWBK${rng.pick(['GB', 'GB'])}2L`;
  const bankAccount = rng.string(20, '0123456789');
  const nationalInsurance = `${rng.pick(['AB', 'CE', 'EH', 'GJ', 'JX', 'KP', 'MN', 'PR', 'SW', 'YZ'])} ${String(rng.int(10, 99))} ${String(rng.int(10, 99))} ${String(rng.int(10, 99))} ${rng.pick(['A', 'B', 'C', 'D'])}`;

  const card = makeCard(rng, rng.pick(CARD_ISSUERS_RU), `8-800-555-${String(rng.int(10, 99))}-${String(rng.int(10, 99))}`, now);

  const car = rng.pick(CAR_MODELS_RU);
  const carYear = rng.int(2010, 2025);
  const vehicle: VehicleInfo = {
    make: car.make,
    model: car.model,
    year: carYear,
    vin: buildVin(rng, rng.pick(VIN_WMI_RU), carYear),
    licensePlate: `${rng.pick([...PLATE_LETTERS_RU])}${String(rng.int(100, 999))}${rng.pick([...PLATE_LETTERS_RU])}${rng.pick([...PLATE_LETTERS_RU])} ${rng.pick(PLATE_REGIONS_RU)}`,
    engineNumber: `${rng.string(6, '0123456789')}${rng.string(4, 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789')}`,
    registration: `${String(rng.int(10, 99))} ${String(rng.int(10, 99))} ${String(rng.int(100000, 999999))}`,
    title: `${String(rng.int(10, 99))} ${String(rng.pick(['АА', 'ВВ', 'ЕЕ', 'КК', 'ММ', 'НН', 'РР', 'ТТ', 'УУ', 'ХХ']))} ${String(rng.int(100000, 999999))}`,
    insuranceCompany: rng.pick(INSURANCE_COMPANIES_RU),
    insurancePolicy: `ХХХ ${String(rng.int(100, 999))} ${String(rng.int(100, 999))}`,
  };

  return {
    profileId,
    seed,
    locale: 'ru-RU',
    gender,
    title: gender === 'male' ? 'Г-н' : 'Г-жа',
    firstName,
    middleName,
    middleInitial,
    lastName,
    fullName,
    ccGivenName,
    ccFamilyName,
    ccAdditionalName,
    ccName,
    birthDay: birth.day,
    birthMonth: birth.month,
    birthYear: birth.year,
    age: (at) => ageAt(birth.day, birth.month, birth.year, at),
    email,
    login,
    phone: cellPhone,
    fax: faxPhone,
    workPhone,
    organization,
    jobTitle,
    income,
    websiteWord,
    country: 'RU',
    countryName: 'Россия',
    city,
    region,
    regionCode: '',
    district,
    street,
    house,
    building,
    apartment,
    addressLine1,
    addressLine2,
    addressLine3,
    addressFull,
    postalCode,
    inn,
    snils,
    ogrn,
    ogrnip,
    kpp,
    bik,
    passport,
    ssn: null,
    driverLicense,
    iban,
    swift,
    bankAccount,
    usRouting: null,
    nationalInsurance,
    card,
    vehicle,
  };
}

function buildUsBankAccount(rng: Rng): string {
  const length = rng.int(10, 12);
  return String(rng.int(1, 9)) + rng.string(length - 1, '0123456789');
}

function buildUsRouting(rng: Rng): string {
  // Valid ABA districts: 01..12, 21..32, 61..72 (first two digits).
  const district = rng.pick(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '61', '62', '63', '64', '65', '66', '67', '68', '69', '70', '71', '72']);
  const first8 = `${district}${String(rng.int(0, 99)).padStart(2, '0')}${String(rng.int(0, 99)).padStart(2, '0')}${rng.string(2, '0123456789')}`;
  return completeRouting(first8) ?? `${first8}0`;
}

function buildUsSsn(rng: Rng): string {
  let area = rng.int(100, 899);
  if (area === 666) area = 665;
  const group = String(rng.int(1, 99)).padStart(2, '0');
  const serial = String(rng.int(1, 9999)).padStart(4, '0');
  return `${String(area).padStart(3, '0')}-${group}-${serial}`;
}

function buildEnPersona(rng: Rng, profileId: string, seed: string, now: number): Persona {
  const gender = pickGender(rng);
  const firstName = rng.pick(gender === 'male' ? MALE_FIRST_NAMES_EN : FEMALE_FIRST_NAMES_EN);
  const lastName = rng.pick(LAST_NAMES_EN);
  const middleName = rng.pick(gender === 'male' ? MALE_MIDDLE_NAMES_EN : FEMALE_MIDDLE_NAMES_EN);
  const middleInitial = `${middleName.charAt(0)}.`;
  const fullName = `${firstName} ${middleName} ${lastName}`;
  const birth = birthFromRng(rng);
  const ccName = `${firstName} ${lastName}`;

  const email = `${transliterate(firstName).toLowerCase()}.${transliterate(lastName).toLowerCase()}${rng.int(10, 99)}@${rng.pick(EMAIL_DOMAINS)}`;
  const login = `${firstName.toLowerCase()}_${lastName.toLowerCase()}${rng.int(10, 999)}`;

  const workPhone = makeUsPhone(rng, rng.pick(AREA_CODES_EN));
  const cellPhone = makeUsPhone(rng, rng.pick(AREA_CODES_EN));
  const faxPhone = makeUsPhone(rng, rng.pick(AREA_CODES_EN));

  const place = rng.pick(US_CITIES);
  const street = `${rng.int(100, 9800)} ${rng.pick(STREET_NAMES_EN)}`;
  const apartment = String(rng.int(1, 40));
  const addressLine1 = `${rng.int(100, 9800)} ${street.replace(/^\d+ /, '')}`;
  const addressLine2 = `Apt ${apartment}`;
  const addressLine3 = `Unit ${rng.int(1, 9)}`;
  const postalCode = `${place.zip3}${String(rng.int(0, 99)).padStart(2, '0')}`;
  const addressFull = `${addressLine1}, ${addressLine2}, ${place.city}, ${place.stateName} ${postalCode}`;

  const organization = rng.pick(ORGANIZATIONS_EN);
  const jobTitle = rng.pick(JOB_TITLES_EN);
  const income = rng.int(45000, 220000);
  const websiteWord = rng.pick(['northwind', 'contoso', 'fabrikam', 'globex', 'initech', 'summit', 'harbor', 'clearwater']);

  const ssn = buildUsSsn(rng);
  const usRouting = buildUsRouting(rng);
  const bankAccount = buildUsBankAccount(rng);
  const bban = `NWBK${rng.string(6, '0123456789')}${rng.string(8, '0123456789')}`;
  const iban = buildIban('GB', bban);
  const swift = `NWBKGB2L`;
  const nationalInsurance = `${rng.pick(['AB', 'CE', 'EH', 'GJ', 'JX', 'KP', 'MN', 'PR', 'SW', 'YZ'])} ${String(rng.int(10, 99))} ${String(rng.int(10, 99))} ${String(rng.int(10, 99))} ${rng.pick(['A', 'B', 'C', 'D'])}`;
  // US passport: 9 digits starting with 5 (synthetic).
  const passport = `5${rng.string(8, '0123456789')}`;
  const driverLicense = `${rng.pick(['D', 'A', 'N', 'X'])}${rng.string(7, '0123456789')}`;

  const card = makeCard(rng, rng.pick(CARD_ISSUERS_EN), `1-800-555-01${String(rng.int(0, 99)).padStart(2, '0')}`, now);

  const car = rng.pick(CAR_MODELS_EN);
  const carYear = rng.int(2012, 2025);
  const vehicle: VehicleInfo = {
    make: car.make,
    model: car.model,
    year: carYear,
    vin: buildUsVin(rng, car.wmi, carYear),
    licensePlate: `${rng.int(1, 9)}${rng.pick([...PLATE_LETTERS_EN])}${rng.pick([...PLATE_LETTERS_EN])}${rng.pick([...PLATE_LETTERS_EN])}${String(rng.int(100, 999))}`,
    engineNumber: `${rng.pick(['ENG', 'MOT', 'VIN', 'BLK'])}${rng.string(8, '0123456789')}`,
    registration: `${rng.pick(['REG', 'TIT', 'CA', 'TX', 'NY'])}-${String(rng.int(1000000, 9999999))}`,
    title: `${rng.pick(['TIT', 'CA', 'TX', 'NY', 'FL'])}-${String(rng.int(10000000, 99999999))}`,
    insuranceCompany: rng.pick(INSURANCE_COMPANIES_EN),
    insurancePolicy: `${rng.pick(['CA', 'TX', 'NY', 'FL', 'WA', 'IL'])}-${String(rng.int(1000000, 9999999))}`,
  };

  return {
    profileId,
    seed,
    locale: 'en-US',
    gender,
    title: gender === 'male' ? 'Mr.' : 'Ms.',
    firstName,
    middleName,
    middleInitial,
    lastName,
    fullName,
    ccGivenName: firstName,
    ccFamilyName: lastName,
    ccAdditionalName: middleName,
    ccName,
    birthDay: birth.day,
    birthMonth: birth.month,
    birthYear: birth.year,
    age: (at) => ageAt(birth.day, birth.month, birth.year, at),
    email,
    login,
    phone: cellPhone,
    fax: faxPhone,
    workPhone,
    organization,
    jobTitle,
    income,
    websiteWord,
    country: 'US',
    countryName: 'United States',
    city: place.city,
    region: place.stateName,
    regionCode: place.state,
    district: '',
    street,
    house: (street.match(/^\d+/) ?? [''])[0],
    building: '',
    apartment,
    addressLine1,
    addressLine2,
    addressLine3,
    addressFull,
    postalCode,
    inn: '',
    snils: '',
    ogrn: '',
    ogrnip: '',
    kpp: '',
    bik: '',
    passport,
    ssn,
    driverLicense,
    iban,
    swift,
    bankAccount,
    usRouting,
    nationalInsurance,
    card,
    vehicle,
  };
}

/** Profile ids that use the "single persona" model. */
export const PERSONA_PROFILE_IDS: ReadonlySet<string> = new Set(['ru-valid', 'en-valid']);

export function isPersonaProfile(profileId: string): boolean {
  return PERSONA_PROFILE_IDS.has(profileId);
}

const personaCache = new Map<string, Persona>();

/**
 * Builds (and caches) the persona for a profile and seed. `now` only affects the
 * card expiry, which is always in the future relative to the current year.
 */
export function getPersona(profileId: string, seed: string, now: number = Date.now()): Persona {
  const key = `${profileId}|${seed}|${new Date(now).getUTCFullYear()}`;
  const cached = personaCache.get(key);
  if (cached) return cached;
  const rng = fieldRng(seed, profileId, 'persona');
  let persona: Persona;
  if (profileId === 'en-valid') persona = buildEnPersona(rng, profileId, seed, now);
  else if (profileId === 'ru-valid') persona = buildRuPersona(rng, profileId, seed, now);
  else throw new Error(`No persona for profile "${profileId}"`);
  if (personaCache.size > 32) personaCache.clear();
  personaCache.set(key, persona);
  return persona;
}
