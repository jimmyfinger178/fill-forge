// Field classification: FieldDescriptor -> DataType.
// Rules are data: an ordered list of matchers per data type. Extending detection
// means adding a rule, not changing the engine.
import type { DataType, FieldDescriptor } from '../../shared/fields';
import { compactText } from '../../shared/text';

export interface ClassificationRule {
  type: DataType;
  /** Matcher receives the normalized structural fields of the descriptor. */
  test: (field: FieldDescriptor) => boolean;
  /** Higher priority wins; equal priority falls back to registration order. */
  priority: number;
}

export type SignalSource = 'autocomplete' | 'name' | 'id' | 'label' | 'placeholder' | 'ariaLabel';

function tokenize(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

interface Signals {
  auto: string;
  /** autocomplete tokens with section prefixes (billing/shipping/home/work/mobile/fax) removed. */
  autoTokens: string[];
  /** Tokens and raw text from name/id/label/autocomplete (reliable, author-written hints). */
  strongTokens: Set<string>;
  strongRaw: string;
  /** Tokens and raw text from placeholder/aria-label (weaker hints, often example text). */
  weakTokens: Set<string>;
  weakRaw: string;
  /** All tokens combined; used by exclusion lists and control semantics. */
  tokens: Set<string>;
  raw: string;
}

const AUTO_SECTION_PREFIXES = new Set(['billing', 'shipping', 'home', 'work', 'mobile', 'fax', 'pager']);

function normalizeAutoTokens(auto: string): string[] {
  return auto
    .split(/\s+/)
    .filter((part) => part.length > 0 && !AUTO_SECTION_PREFIXES.has(part));
}

function collectSignals(field: FieldDescriptor): Signals {
  const strongSources: SignalSource[] = ['name', 'id', 'label'];
  const weakSources: SignalSource[] = ['placeholder', 'ariaLabel'];
  const strongTokens = new Set<string>();
  const weakTokens = new Set<string>();
  let strongRaw = '';
  let weakRaw = '';
  const auto = field.autocomplete.trim().toLowerCase();
  const autoTokens = normalizeAutoTokens(auto);
  // autocomplete section prefixes (billing/shipping/home/...) are stripped: they are not field hints.
  for (const token of tokenize(autoTokens.join(' '))) strongTokens.add(token);
  for (const source of strongSources) {
    const value = field[source] ?? '';
    strongRaw += ' ' + value;
    for (const token of tokenize(value)) strongTokens.add(token);
  }
  strongTokens.delete('autocomplete');
  for (const source of weakSources) {
    const value = field[source] ?? '';
    weakRaw += ' ' + value;
    for (const token of tokenize(value)) weakTokens.add(token);
  }
  const tokens = new Set<string>([...strongTokens, ...weakTokens]);
  return {
    auto,
    autoTokens,
    strongTokens,
    strongRaw: strongRaw.toLowerCase(),
    weakTokens,
    weakRaw: weakRaw.toLowerCase(),
    tokens,
    raw: `${strongRaw} ${weakRaw}`.toLowerCase(),
  };
}

function hasAny(tokens: Set<string>, list: readonly string[]): boolean {
  return list.some((t) => tokens.has(t));
}

function hasAuto(autoTokens: readonly string[], list: readonly string[]): boolean {
  return list.some((item) => autoTokens.includes(item));
}

function hasAllTokenSet(tokens: Set<string>, sets: readonly (readonly string[])[] | undefined): boolean {
  if (!sets) return false;
  return sets.some((set) => set.every((t) => tokens.has(t)));
}

function isPasswordField(field: FieldDescriptor): boolean {
  return field.inputType === 'password' || field.autocomplete === 'new-password' || field.autocomplete === 'current-password';
}

interface TypeRule {
  type: DataType;
  priority: number;
  autos?: readonly string[];
  tokens?: readonly string[];
  tokenPatterns?: readonly RegExp[];
  /** True when every token of at least one set is present. */
  allTokenSets?: readonly (readonly string[])[];
  excludes?: readonly string[];
  extra?: (field: FieldDescriptor) => boolean;
  /** Additional gate: when it returns false the rule cannot fire on this tier. */
  when?: (field: FieldDescriptor, signals: Signals, tier: 'strong' | 'weak') => boolean;
  /** Refines the matched type (used to tell country code from country name). */
  resolve?: (field: FieldDescriptor, signals: Signals) => DataType;
}

const BIRTH_TOKENS = ['birth', 'birthday', 'birthdate', 'dob', 'рождения', 'рожден', 'рождён', 'рожд'] as const;

function hasBirthContext(signals: Signals): boolean {
  if (hasAny(signals.tokens, BIRTH_TOKENS)) return true;
  return signals.autoTokens.some((t) => t === 'bday' || t.startsWith('bday-'));
}

/** Detects which part of the birth date is asked for (month/day/year), or null. */
function birthPart(field: FieldDescriptor, signals: Signals): 'birthDay' | 'birthMonth' | 'birthYear' | 'birthDate' | null {
  if (signals.autoTokens.includes('bday-day')) return 'birthDay';
  if (signals.autoTokens.includes('bday-month')) return 'birthMonth';
  if (signals.autoTokens.includes('bday-year')) return 'birthYear';
  if (signals.autoTokens.includes('bday')) return 'birthDate';
  if (!hasBirthContext(signals)) return null;

  // name/id/autocomplete tokens and suffixes such as 66mm, 67dd, 68yy, birth_month, dob_year.
  const nameTokens = new Set<string>(tokenize(`${field.name} ${field.id} ${signals.autoTokens.join(' ')}`));
  for (const token of nameTokens) {
    if (token === 'year' || token === 'yyyy' || token === 'yy' || token === 'год' || /^\d+(?:yyyy|yy)$/.test(token)) return 'birthYear';
    if (token === 'month' || token === 'mm' || token === 'mon' || token === 'месяц' || /^\d+mm$/.test(token)) return 'birthMonth';
    if (token === 'day' || token === 'dd' || token === 'день' || /^\d+dd$/.test(token)) return 'birthDay';
  }

  // Label words: "Birth Month", "Day of birth", etc.
  const labelTokens = new Set<string>([
    ...tokenize(field.label),
    ...tokenize(field.placeholder),
    ...tokenize(field.ariaLabel),
  ]);
  if (hasAny(labelTokens, ['year', 'yyyy', 'yy', 'год'])) return 'birthYear';
  if (hasAny(labelTokens, ['month', 'mm', 'месяц'])) return 'birthMonth';
  if (hasAny(labelTokens, ['day', 'dd', 'день'])) return 'birthDay';
  return 'birthDate';
}

// Positive rules. Tuned for Russian and English attribute naming, HTML autocomplete
// tokens and common form builders (including the RoboForm all-fields test page).
const RULES: readonly TypeRule[] = [
  // ---- Payment card: highest priority so cc-* never leaks into person/phone/address rules ----
  {
    type: 'ccNumber',
    priority: 99,
    autos: ['cc-number'],
    tokens: ['ccnumber', 'cardnumber', 'creditcardnumber', 'cardnum', 'ccnum'],
    tokenPatterns: [/cc[_\- ]?num/, /card[_\- ]?num/, /credit[_\- ]?card[_\- ]?num/, /номер[_ ]+карт/],
    excludes: ['type', 'exp', 'cvc', 'cvv', 'csc', 'code', 'name', 'holder', 'issuer', 'bank', 'phone', 'customer', 'service'],
  },
  {
    type: 'ccCsc',
    priority: 99,
    autos: ['cc-csc'],
    tokens: ['cvc', 'cvv', 'csc', 'cvv2', 'cid', 'cvc2', 'securitycode', 'cardcode'],
    tokenPatterns: [/cvc/, /cvv/, /csc/, /security[_\- ]?code/, /защитн.*код/, /код[_ ]+безопасн/],
    allTokenSets: [['security', 'code'], ['card', 'verification', 'code'], ['card', 'security', 'code']],
    excludes: ['country', 'area', 'postal', 'zip', 'promo', 'coupon', 'sms'],
  },
  {
    type: 'ccExpMonth',
    priority: 99,
    autos: ['cc-exp-month'],
    tokens: ['expmonth', 'expirationmonth', 'expirymonth', 'ccexpmonth'],
    tokenPatterns: [/exp(?:ir(?:ation|y)?|ires?)?[_\- ]?(?:mm|month)/, /cc[_\- ]?exp[_\- ]?month/, /(?:mm|month)[_\- ]?(?:exp|expiry|expiration)/],
    allTokenSets: [
      ['month', 'expiration'], ['month', 'expiry'], ['month', 'exp'],
      ['месяц', 'срок'], ['месяц', 'действия'], ['месяц', 'окончания'],
    ],
    excludes: ['birth', 'bday', 'рожд', 'maintenance', 'insurance', 'policy', 'то'],
  },
  {
    type: 'ccExpYear',
    priority: 99,
    autos: ['cc-exp-year'],
    tokens: ['expyear', 'expirationyear', 'expiryyear', 'ccexpyear'],
    tokenPatterns: [/exp(?:ir(?:ation|y)?|ires?)?[_\- ]?(?:yy|yyyy|year)/, /cc[_\- ]?exp[_\- ]?year/, /(?:yy|yyyy|year)[_\- ]?(?:exp|expiry|expiration)/],
    allTokenSets: [
      ['year', 'expiration'], ['year', 'expiry'], ['year', 'exp'],
      ['год', 'срок'], ['год', 'действия'], ['год', 'окончания'],
    ],
    excludes: ['birth', 'bday', 'рожд', 'maintenance', 'insurance', 'policy', 'car', 'vehicle', 'выпуска', 'manufacture', 'то'],
  },
  {
    type: 'ccExp',
    priority: 99,
    autos: ['cc-exp'],
    tokens: ['ccexp', 'ccexpdate', 'cardexpiry', 'cardexpiration', 'expdate'],
    tokenPatterns: [/cc[_\- ]?exp(?!.*(?:mm|yy|month|year))/, /card[_\- ]?expir(?:y|ation)[_\- ]?date/],
    excludes: ['month', 'year', 'mm', 'yy', 'birth', 'bday', 'insurance', 'policy', 'maintenance', 'car', 'vehicle'],
  },
  {
    type: 'ccType',
    priority: 99,
    autos: ['cc-type'],
    tokens: ['cctype', 'cardtype', 'creditcardtype', 'cardbrand', 'ccbrand', 'cctyp'],
    tokenPatterns: [/cc[_\-]*type/, /card[_\- ]?type/, /credit[_\- ]?card[_\- ]?type/, /card[_\- ]?brand/, /cc[_\- ]?brand/, /тип[_ ]+карт/, /плат[её]жн.*систем/],
    excludes: ['account', 'name', 'holder', 'number', 'issuer', 'bank', 'exp', 'cvc', 'cvv', 'csc', 'code'],
  },
  {
    type: 'ccGivenName',
    priority: 98,
    autos: ['cc-given-name'],
    tokens: ['ccgivenname'],
    tokenPatterns: [/cc[_\- ]?given/],
  },
  {
    type: 'ccAdditionalName',
    priority: 98,
    autos: ['cc-additional-name'],
    tokens: ['ccadditionalname'],
    tokenPatterns: [/cc[_\- ]?additional/],
  },
  {
    type: 'ccFamilyName',
    priority: 98,
    autos: ['cc-family-name'],
    tokens: ['ccfamilyname'],
    tokenPatterns: [/cc[_\- ]?family/],
  },
  {
    type: 'ccName',
    priority: 98,
    autos: ['cc-name'],
    tokens: ['ccname', 'cardholder', 'cardholdername', 'nameoncard', 'cardname', 'ccuname'],
    tokenPatterns: [/cc[_\- ]?name/, /cc[_\- ]?uname/, /card[_\- ]?holder/, /card[_\- ]?user[_\- ]?name/, /holder[_\- ]?name/, /name[_\- ]?on[_\- ]?card/, /имя[_ ]+держател/, /держател[ья][_ ]+карт/],
    excludes: ['number', 'num', 'exp', 'cvc', 'cvv', 'csc', 'type', 'issuer', 'bank', 'company'],
  },
  {
    type: 'ccIssuer',
    priority: 97,
    tokens: ['ccissuer', 'issuingbank', 'cardissuer', 'cardbank', 'issuerbank', 'bankissuer', 'issuer'],
    tokenPatterns: [/cc[_\- ]?issuer/, /card[_\- ]?issuing[_\- ]?bank/, /card[_\- ]?issuer/, /issuing[_\- ]?bank/, /банк[_ ]+эмитент/, /банк[_ ]+издатель/],
    excludes: ['account', 'number', 'phone', 'support', 'customer', 'service', 'name', 'holder'],
  },
  {
    type: 'ccSupportPhone',
    priority: 98,
    tokens: ['cccstsvc', 'ccsupportphone', 'cardsupportphone', 'cardservicephone', 'cccstsvcphone'],
    tokenPatterns: [/card[_\- ]+customer[_\- ]+service/, /card[_\- ]+support[_\- ]+phone/, /cc[_\- ]?support/, /cccstsvc/, /телефон[_ ]+банка/, /горяч.*лини/],
    allTokenSets: [['card', 'customer', 'service', 'phone'], ['card', 'support', 'phone']],
  },
  // ---- Phone number parts (autocomplete tel-*) above the generic phone rule ----
  {
    type: 'telLocalPrefix',
    priority: 97,
    autos: ['tel-local-prefix'],
    tokens: ['tellocalprefix'],
    tokenPatterns: [/tel[_\- ]?local[_\- ]?prefix/],
  },
  {
    type: 'telLocalSuffix',
    priority: 97,
    autos: ['tel-local-suffix'],
    tokens: ['tellocalsuffix'],
    tokenPatterns: [/tel[_\- ]?local[_\- ]?suffix/],
  },
  {
    type: 'telCountryCode',
    priority: 97,
    autos: ['tel-country-code'],
    tokens: ['telcountrycode', 'countrycode', 'dialcode', 'phonecountrycode'],
    tokenPatterns: [/tel[_\- ]?country[_\- ]?code/, /(?:phone|tel)[_\- ]?country[_\- ]?code/, /код[_ ]+стран/],
  },
  {
    type: 'telNational',
    priority: 97,
    autos: ['tel-national'],
    tokens: ['telnational', 'nationalnumber', 'telnationalnumber'],
    tokenPatterns: [/tel[_\- ]?national/],
  },
  {
    type: 'telAreaCode',
    priority: 97,
    autos: ['tel-area-code'],
    tokens: ['telareacode', 'areacode', 'phoneareacode'],
    tokenPatterns: [/tel[_\- ]?area[_\- ]?code/, /area[_\- ]?code/, /код[_ ]+города/],
  },
  {
    type: 'telLocal',
    priority: 96,
    autos: ['tel-local'],
    tokens: ['tellocal'],
    tokenPatterns: [/tel[_\- ]?local(?![\s_\-]*(?:prefix|suffix))/],
    excludes: ['prefix', 'suffix'],
  },
  // ---- Email, phone, password ----
  {
    type: 'email',
    priority: 100,
    autos: ['email'],
    tokens: ['email', 'mail', 'почта', 'имейл', 'электронка'],
    tokenPatterns: [/e[-_]?mail/, /почт/],
  },
  {
    type: 'phone',
    priority: 95,
    autos: ['tel'],
    tokens: ['phone', 'tel', 'telephone', 'mobile', 'cell', 'fax', 'мобильный', 'телефон', 'сотовый'],
    tokenPatterns: [/^tel/, /phon/, /телефон/, /fax/],
    excludes: ['code', 'country', 'ext', 'extension', 'card', 'customer', 'support', 'local', 'prefix', 'suffix'],
  },
  {
    type: 'password',
    priority: 90,
    extra: (f) => isPasswordField(f),
  },
  // ---- Banking / government identifiers: before generic number/text ----
  {
    type: 'iban',
    priority: 90,
    tokens: ['iban', 'ibanumber', 'ibanaccount'],
    tokenPatterns: [/iban/],
  },
  {
    type: 'swift',
    priority: 90,
    tokens: ['swift', 'swiftbic', 'swiftcode', 'bic', 'biccode'],
    tokenPatterns: [/swift/, /(?:^|[^a-z])bic(?:[^a-z]|$)/],
    excludes: ['bik', 'бик'],
  },
  {
    type: 'nationalInsurance',
    priority: 90,
    autos: ['national-insurance-number'],
    tokens: ['nino', 'nationalinsurance', 'nationalinsurancenumber'],
    tokenPatterns: [/national[_\- ]?insurance/, /(?:^|[^a-z])nino(?:[^a-z]|$)/],
  },
  {
    type: 'ssn',
    priority: 90,
    tokens: ['ssn', 'socialsecurity', 'socialsecuritynumber', 'ssnnumber'],
    tokenPatterns: [/social[_\- ]?security/, /(?:^|[^a-z])ssn(?:[^a-z]|$)/, /сошиал/],
    excludes: ['last4', 'last', 'itin'],
  },
  {
    type: 'usRouting',
    priority: 88,
    tokens: ['routing', 'routingnumber', 'routingno', 'aba', 'abanumber', 'usarouting'],
    tokenPatterns: [/routing[_\- ]?(?:number|no|transit)/, /(?:^|[^a-z])aba[_\- ]?number/, /(?:^|[^a-z])aba[_\- ]?routing/],
  },
  {
    type: 'snils',
    priority: 90,
    tokens: ['snils', 'снилс'],
    tokenPatterns: [/снилс/],
  },
  {
    type: 'inn',
    priority: 90,
    tokens: ['inn', 'инн'],
    tokenPatterns: [/^inn$/, /инн/],
  },
  {
    type: 'ogrnip',
    priority: 92,
    tokens: ['ogrnip', 'огрнип'],
    tokenPatterns: [/огрнип/],
  },
  {
    type: 'ogrn',
    priority: 90,
    tokens: ['ogrn', 'огрн'],
    tokenPatterns: [/огрн/],
  },
  {
    type: 'kpp',
    priority: 90,
    tokens: ['kpp', 'кпп'],
  },
  {
    type: 'bik',
    priority: 90,
    tokens: ['bik', 'бик'],
    tokenPatterns: [/бик/],
  },
  {
    type: 'bankAccount',
    priority: 87,
    tokens: ['bankaccount', 'accountnumber', 'accountno', 'accnumber', 'bankaccountnumber', 'bankacct', 'checkingaccount', 'savingsaccount'],
    tokenPatterns: [/bank[_\- ]?account/, /account[_\- ]?(?:number|no|num)/, /расч[её]тн.*сч[её]т/, /номер[_ ]+сч[её]та/],
    excludes: ['card', 'cc', 'holder', 'name', 'email', 'user', 'login', 'type'],
  },
  {
    type: 'driverLicense',
    priority: 89,
    tokens: ['driverslicense', 'driverlicense', 'drivinglicense', 'drivlic', 'driverlic', 'driverlicensenumber', 'dlnumber', 'driverslicensenumber'],
    tokenPatterns: [/driver.?s?.?licen[cs]e/, /driving.?licen[cs]e/, /driv[_\- ]?lic/, /водительск/, /(?:^|[^a-z])dl[_\- ]?(?:number|no|num)/],
    excludes: ['file', 'scan', 'photo', 'image', 'upload', 'front', 'back'],
  },
  {
    type: 'passport',
    priority: 88,
    autos: ['passport-number'],
    tokens: ['passport', 'паспорт', 'passportnumber', 'passportseries', 'серия', 'выдан'],
    tokenPatterns: [/паспорт/, /passport/],
    excludes: ['file', 'scan', 'photo', 'image', 'upload'],
  },
  // ---- Vehicle ----
  {
    type: 'vin',
    priority: 90,
    autos: ['vin'],
    tokens: ['vin', 'vinnumber', 'vehicleidentificationnumber', 'vehicleid', 'chassisnumber'],
    tokenPatterns: [/(?:^|[^a-z])vin(?:[^a-z]|$)/, /vehicle[_\- ]?(?:id|identification)/, /идентификационн.*номер/, /номер[_ ]+кузова/],
    excludes: ['province', 'file', 'photo'],
  },
  {
    type: 'insuranceValidUntil',
    priority: 88,
    tokens: ['insurancevaliduntil', 'policyvaliduntil', 'policyexpiry', 'insuranceexpiry', 'insuranceexpiration', 'policyexpiration'],
    tokenPatterns: [/(?:insurance|policy).*(?:valid|expir)/, /(?:valid|expir).*(?:insurance|policy)/, /срок[_ ]+действия.*полис/, /полис.*действ/, /действует[_ ]+до/],
    allTokenSets: [
      ['insurance', 'valid'], ['insurance', 'until'], ['insurance', 'expiry'], ['insurance', 'expiration'],
      ['policy', 'valid'], ['policy', 'until'], ['policy', 'expiry'], ['policy', 'expiration'],
      ['полис', 'срок'], ['полис', 'действия'], ['полис', 'действует'],
    ],
  },
  {
    type: 'nextMaintenanceDate',
    priority: 88,
    tokens: ['nextmaintenancedate', 'nextservice', 'nextservicedate', 'maintenancedate', 'maintenancenext', 'nextmaintenance'],
    tokenPatterns: [/(?:next|upcoming)[_\- ]?(?:maintenance|service)/, /(?:maintenance|service)[_\- ]?(?:date|due|next)/, /техобслуживан/, /следующ.*[_ ]то(?:[^а-я]|$)/, /дата[_ ]+то(?:[^а-я]|$)/],
    allTokenSets: [
      ['maintenance', 'next'], ['maintenance', 'date'], ['maintenance', 'due'],
      ['service', 'next'], ['service', 'due'], ['service', 'date'],
      ['то', 'дата'], ['то', 'следующего'], ['техобслуживание', 'дата'], ['техобслуживание', 'следующего'],
    ],
  },
  {
    type: 'licensePlate',
    priority: 88,
    tokens: ['licenseplate', 'licenceplate', 'platenumber', 'plateno', 'numberplate', 'licensenumber', 'госномер', 'номернойзнак'],
    tokenPatterns: [/licen[cs]e[_\- ]?plate/, /plate[_\- ]?(?:number|no)/, /number[_\- ]?plate/, /гос[_\- ]?номер/, /номерной[_\- ]?знак/, /номер[_ ]+автомобиля/],
    excludes: ['card', 'name', 'country'],
  },
  {
    type: 'vehicleTitle',
    priority: 87,
    tokens: ['pts', 'птс', 'vehicletitle', 'cartitle', 'titlenumber'],
    tokenPatterns: [/(?:vehicle|car|auto|truck)[_\s\-]+title/, /vehicletitle/, /паспорт[_ ]+тс/, /техпаспорт/, /(?:^|[^а-я])птс(?:[^а-я]|$)/],
    excludes: ['job', 'position', 'page', 'book'],
  },
  {
    type: 'insuranceCompany',
    priority: 87,
    tokens: ['insurancecompany', 'insurer', 'insurancecarrier', 'страховая', 'страховщик', 'страховаякомпания'],
    tokenPatterns: [/insurance[_\- ]?(?:company|carrier)/, /insurer/, /страхов.*компан/, /страховщик/],
    allTokenSets: [['insurance', 'company'], ['страховая', 'компания']],
    excludes: ['policy', 'number', 'phone', 'valid', 'until', 'expir'],
  },
  {
    type: 'insurancePolicy',
    priority: 86,
    tokens: ['insurancepolicy', 'policynumber', 'policyno', 'policy', 'policycode', 'oms', 'osago', 'осаго', 'полис', 'полисосаго', 'страховойполис'],
    tokenPatterns: [/policy[_\- ]?(?:number|no|num|code)/, /insurance[_\- ]?policy/, /осаго/, /страхов.*полис/, /полис/, /(?:^|[^a-z])oms(?:[^a-z]|$)/],
    excludes: ['company', 'companyname', 'insurer', 'срок', 'date', 'expir', 'valid', 'until', 'holder', 'name'],
  },
  {
    type: 'carMake',
    priority: 85,
    tokens: ['carmake', 'carmanufacturer', 'automake', 'vehiclemanufacturer', 'маркаавто', 'маркатс'],
    tokenPatterns: [/(?:car|vehicle|auto)[_\- ]?(?:make|manufacturer)/, /make[_\- ]?of[_\- ]?(?:car|vehicle)/, /марка[_ ]+(?:авто|автомобиля|тс)/],
    allTokenSets: [['car', 'make'], ['vehicle', 'make'], ['car', 'manufacturer'], ['марка', 'автомобиля'], ['марка', 'авто'], ['марка', 'тс']],
    excludes: ['card', 'brand'],
  },
  {
    type: 'carModel',
    priority: 85,
    tokens: ['carmodel', 'automodel', 'vehiclemodel', 'модельавто'],
    tokenPatterns: [/(?:car|vehicle|auto)[_\- ]?model/, /модель[_ ]+(?:авто|автомобиля|тс)/],
    allTokenSets: [['car', 'model'], ['vehicle', 'model'], ['модель', 'автомобиля'], ['модель', 'авто'], ['модель', 'тс']],
    excludes: ['card', 'account'],
  },
  {
    type: 'engineNumber',
    priority: 86,
    tokens: ['enginenumber', 'engineno', 'engine', 'motornumber', 'двигатель', 'номердвигателя'],
    tokenPatterns: [/engine[_\- ]?(?:number|no|num)/, /motor[_\- ]?(?:number|no)/, /номер[_ ]+двигател/, /двигател/],
    excludes: ['type', 'size', 'volume', 'start', 'stop', 'search', 'объ[её]м'],
  },
  {
    type: 'carYear',
    priority: 86,
    tokens: ['caryear', 'vehicleyear', 'yearofmanufacture', 'годвыпуска'],
    tokenPatterns: [/year[_\- ]?of[_\- ]?manufactur/, /(?:car|vehicle)[_\- ]?year/, /год[_ ]+выпуска/],
    allTokenSets: [['car', 'year'], ['vehicle', 'year'], ['выпуска', 'год'], ['year', 'manufacture'], ['year', 'manufacturing'], ['manufacture', 'year']],
    excludes: ['birth', 'bday', 'exp', 'dob', 'рожд'],
  },
  {
    type: 'vehicleRegistration',
    priority: 84,
    tokens: ['sts', 'стс', 'vehicleregistration', 'registrationcertificate', 'vehiclecertificate', 'regcertificate', 'свидетельствотс'],
    tokenPatterns: [/vehicle[_\- ]?registration/, /registration[_\- ]?(?:certificate|number)/, /свидетельство[_ ]+о[_ ]+регистрации/, /свидетельство[_ ]+тс/, /(?:^|[^а-я])стс(?:[^а-я]|$)/],
    excludes: ['form', 'user', 'account', 'card', 'page', 'site', 'website', 'email', 'date'],
  },
  // ---- Personal details ----
  {
    type: 'gender',
    priority: 88,
    autos: ['sex'],
    tokens: ['gender', 'sex', 'пол'],
    tokenPatterns: [/(?:^|[^a-z])sex(?:[^a-z]|$)/, /(?<![а-я])пол(?![а-я])/],
    excludes: ['sexual', 'policy', 'income', 'phone', 'apol'],
  },
  {
    type: 'birthDay',
    priority: 84,
    when: (field, signals) => birthPart(field, signals) === 'birthDay',
    extra: (field) => field.autocomplete.trim().toLowerCase() === 'bday-day',
  },
  {
    type: 'birthMonth',
    priority: 84,
    when: (field, signals) => birthPart(field, signals) === 'birthMonth',
    extra: (field) => field.autocomplete.trim().toLowerCase() === 'bday-month',
  },
  {
    type: 'birthYear',
    priority: 84,
    when: (field, signals) => birthPart(field, signals) === 'birthYear',
    extra: (field) => field.autocomplete.trim().toLowerCase() === 'bday-year',
  },
  {
    type: 'age',
    priority: 80,
    tokens: ['age', 'возраст', 'ageyears'],
    tokenPatterns: [/(?:^|[^a-z])age(?:[^a-z]|$)/, /возраст/],
    excludes: ['page', 'stage', 'image', 'message', 'package', 'usage', 'language', 'manage', 'storage', 'average', 'coverage', 'passage', 'message', 'mileage', 'mortgage', 'useragent', 'agent', 'agency'],
  },
  {
    type: 'postalCode',
    priority: 85,
    autos: ['postal-code'],
    tokens: ['postal', 'zip', 'zipcode', 'postcode', 'индекс', 'почтовый'],
    tokenPatterns: [/индекс/, /postal/, /zip/],
  },
  {
    type: 'organization',
    priority: 80,
    autos: ['organization'],
    tokens: ['organization', 'organisation', 'company', 'companyname', 'org', 'организация', 'компания', 'фирма', 'работодатель', 'employer'],
    tokenPatterns: [/организац/, /компани/],
    excludes: ['type', 'form', 'size', 'kind', 'role', 'вид', 'title', 'position'],
  },
  {
    type: 'jobTitle',
    priority: 74,
    autos: ['organization-title'],
    tokens: ['jobtitle', 'position', 'occupation', 'job', 'должность', 'профессия'],
    tokenPatterns: [/job[_\- ]?title/, /organization[_\- ]?title/, /должност/, /position/],
    excludes: ['vehicle', 'car', 'page', 'book'],
  },
  {
    type: 'middleInitial',
    priority: 79,
    tokens: ['middleinitial', 'middleinitialname', 'middlenameinitial', 'initials'],
    tokenPatterns: [/middle[_\- ]?initial/, /middle[_\- ]?i(?:[^a-z]|$)/],
    excludes: ['name', 'card', 'company'],
  },
  {
    type: 'title',
    priority: 76,
    autos: ['honorific-prefix'],
    tokens: ['title', 'salutation', 'honorific', 'honorificprefix', 'обращение', 'титул'],
    tokenPatterns: [/(?:^|[^a-z])salutation(?:[^a-z]|$)/],
    excludes: ['job', 'position', 'occupation', 'vehicle', 'car', 'auto', 'page', 'book', 'document', 'site', 'web', 'meta', 'file', 'project', 'product', 'video', 'article', 'movie', 'post', 'photo', 'window', 'song', 'group', 'organization', 'company', 'tab', 'section', 'test', 'meta'],
  },
  {
    type: 'income',
    priority: 80,
    tokens: ['income', 'annualincome', 'salary', 'monthlyincome', 'заработок', 'доход'],
    tokenPatterns: [/income/, /salary/, /доход/],
    excludes: ['tax', 'налог'],
  },
  {
    type: 'birthDate',
    priority: 82,
    autos: ['bday'],
    tokens: ['birth', 'birthday', 'birthdate', 'dob', 'датарождения'],
    tokenPatterns: [/birth/, /(?<![а-я])дата[_ ]+рожд/, /(?<![а-я])др(?![а-я])/],
    excludes: ['place', 'city', 'country', 'town', 'место', 'город', 'страна', 'month', 'day', 'year', 'месяц', 'день', 'год'],
    when: (field, signals) => birthPart(field, signals) === 'birthDate',
  },
  {
    type: 'firstName',
    priority: 77,
    autos: ['given-name'],
    tokens: ['firstname', 'first', 'givenname', 'given', 'fname', 'имя'],
    tokenPatterns: [/first.?name/, /frst.?name/, /given.?name/, /(^|[^a-z])имя($|[^a-z])/],
    excludes: ['last', 'full', 'middle', 'company', 'org', 'file', 'folder', 'card', 'holder', 'product', 'project', 'group', 'channel', 'domain', 'host', 'nick', 'account', 'display', 'brand', 'game', 'pet', 'mother', 'father', 'street', 'city'],
  },
  {
    type: 'lastName',
    priority: 77,
    autos: ['family-name'],
    tokens: ['lastname', 'last', 'surname', 'familyname', 'family', 'lname', 'фамилия'],
    tokenPatterns: [/last.?name/, /family.?name/, /фамили/],
    excludes: ['card', 'holder'],
  },
  {
    type: 'middleName',
    priority: 77,
    autos: ['additional-name'],
    tokens: ['middlename', 'patronymic', 'patronym', 'отчество', 'отчества'],
    tokenPatterns: [/middle.?name/, /patronym/, /отчеств/],
    excludes: ['card', 'initial'],
  },
  {
    type: 'fullName',
    priority: 75,
    autos: ['name'],
    tokens: ['fullname', 'fio', 'фио', 'name', 'имя'],
    tokenPatterns: [/full.?name/, /фио/],
    excludes: ['user', 'login', 'company', 'org', 'file', 'folder', 'product', 'project', 'group', 'brand', 'pet', 'mother', 'father', 'display', 'nick', 'account', 'domain', 'host', 'city', 'street', 'card', 'holder', 'channel', 'first', 'last', 'middle', 'given', 'family'],
  },
  {
    type: 'addressLine1',
    priority: 78,
    autos: ['address-line1'],
    tokens: ['addressline1', 'address1', 'addr1', 'adress1', 'addressline'],
    tokenPatterns: [/address[_\- ]?line[_\- ]?1(?!\d)/, /address[_\- ]?1(?!\d)/, /addr[_\- ]?1(?!\d)/, /улица[_ ]+дом/],
    excludes: ['email', 'ip', 'mac', 'url', 'site', 'web', 'wallet', 'crypto', 'billing', 'shipping', 'delivery', 'legal', 'juridical', 'фактический', 'юридический', 'line[_\- ]?2', 'line[_\- ]?3', 'address[_\- ]?2', 'address[_\- ]?3'],
  },
  {
    type: 'addressLine2',
    priority: 78,
    autos: ['address-line2'],
    tokens: ['addressline2', 'address2', 'addr2', 'adress2'],
    tokenPatterns: [/address[_\- ]?line[_\- ]?2(?!\d)/, /address[_\- ]?2(?!\d)/, /addr[_\- ]?2(?!\d)/],
    excludes: ['email', 'ip', 'mac', 'url', 'site', 'web', 'wallet', 'crypto', 'billing', 'shipping', 'delivery', 'line[_\- ]?3', 'address[_\- ]?3'],
  },
  {
    type: 'addressLine3',
    priority: 78,
    autos: ['address-line3'],
    tokens: ['addressline3', 'address3', 'addr3', 'adress3'],
    tokenPatterns: [/address[_\- ]?line[_\- ]?3(?!\d)/, /address[_\- ]?3(?!\d)/, /addr[_\- ]?3(?!\d)/],
    excludes: ['email', 'ip', 'mac', 'url', 'site', 'web', 'wallet', 'crypto', 'billing', 'shipping', 'delivery'],
  },
  {
    type: 'addressLevel3',
    priority: 86,
    autos: ['address-level3'],
    tokens: ['addresslevel3', 'district', 'county', 'район', 'округ'],
    tokenPatterns: [/address[_\- ]?level[_\- ]?3/, /район/],
    excludes: ['country', 'страна'],
  },
  {
    type: 'addressLevel1',
    priority: 86,
    autos: ['address-level1'],
    tokens: ['addresslevel1', 'state', 'province', 'region', 'regionname', 'stateprovince', 'штат', 'область', 'регион', 'край'],
    tokenPatterns: [/address[_\- ]?level[_\- ]?1/, /adrstate/, /state[_\- ]?province/, /штат/, /област/, /регион/, /(?<![а-я])край(?![а-я])/],
    excludes: ['country', 'united', 'real', 'statement', 'страна'],
  },
  {
    type: 'countryName',
    priority: 86,
    autos: ['country', 'country-name'],
    tokens: ['country', 'countryname', 'countrycode', 'страна', 'страны', 'государство', 'countryofresidence'],
    tokenPatterns: [/country[_\- ]?name/, /название[_ ]+стран/, /страна/],
    resolve: (field, signals) => {
      if (signals.autoTokens.includes('country-name')) return 'countryName';
      if (signals.autoTokens.includes('country')) return 'country';
      if (field.control === 'select' || field.control === 'combobox') return 'country';
      if (field.maxLength === 2) return 'country';
      if (hasAny(signals.tokens, ['code', 'код', 'abbr', 'abbreviation', 'iso', 'iso2', 'alpha2', 'сокращенно'])) return 'country';
      if (hasAny(signals.tokens, ['countryname', 'название', 'name'])) return 'countryName';
      return 'countryName';
    },
  },
  {
    type: 'city',
    priority: 84,
    autos: ['address-level2'],
    tokens: ['city', 'town', 'город', 'города', 'населенный', 'cityname', 'birthplace', 'birthcity'],
    tokenPatterns: [/city/, /город/, /место[_ ]+рождения/, /birth[_\- ]?pl(?![a-z])/, /birth[_\- ]?place/],
    allTokenSets: [['birth', 'place'], ['birth', 'city'], ['место', 'рождения'], ['birth', 'город']],
  },
  {
    type: 'address',
    priority: 70,
    autos: ['street-address'],
    tokens: ['address', 'street', 'addr', 'адрес', 'улица', 'улицы'],
    tokenPatterns: [/address/, /адрес/, /street/, /улиц/],
    excludes: ['email', 'ip', 'mac', 'url', 'site', 'web', 'wallet', 'crypto', 'billing', 'shipping', 'delivery', 'legal', 'juridical', 'фактический', 'юридический'],
  },
  {
    type: 'login',
    priority: 72,
    autos: ['username', 'nickname'],
    tokens: ['login', 'username', 'nickname', 'nick', 'user', 'логин', 'пользователь', 'ник'],
    tokenPatterns: [/user.?name/, /^login/, /логин/],
    excludes: ['email'],
  },
  {
    type: 'url',
    priority: 72,
    autos: ['url', 'website'],
    tokens: ['url', 'website', 'site', 'web', 'homepage', 'сайт', 'ссылка'],
    tokenPatterns: [/website/, /homepage/],
  },
  {
    type: 'text',
    priority: 45,
    tokens: ['comment', 'comments', 'commnt', 'custom', 'custommessage', 'message', 'note', 'notes', 'комментарий', 'пожелания', 'сообщение'],
    tokenPatterns: [/custom[_\- ]?message/, /comments?/],
  },
  {
    type: 'date',
    priority: 60,
    extra: (f) =>
      f.inputType === 'date' ||
      ((f.control === 'select' || f.control === 'combobox') &&
        (/(?:^|[^a-z])date(?:[^a-z]|$)/.test(`${f.name} ${f.id} ${f.label} ${f.autocomplete}`.toLowerCase()) || f.autocomplete.trim().toLowerCase() === 'bday')),
  },
];

function ruleMatches(rule: TypeRule, field: FieldDescriptor, signals: Signals, tier: 'strong' | 'weak'): boolean {
  const tokens = tier === 'strong' ? signals.strongTokens : signals.weakTokens;
  const raw = tier === 'strong' ? signals.strongRaw : signals.weakRaw;
  if (rule.excludes && rule.excludes.some((t) => signals.tokens.has(t))) return false;
  if (rule.when && !rule.when(field, signals, tier)) return false;
  if (rule.extra && rule.extra(field)) return true;
  const hasPositive = Boolean(rule.autos || rule.tokens || rule.tokenPatterns || rule.allTokenSets);
  // A rule with only a `when` gate is a pure contextual predicate (e.g. birth date parts).
  if (!hasPositive) return Boolean(rule.when);
  if (tier === 'strong' && rule.autos && hasAuto(signals.autoTokens, rule.autos)) return true;
  if (rule.allTokenSets && hasAllTokenSet(tokens, rule.allTokenSets)) return true;
  if (rule.tokens && rule.tokens.some((t) => tokens.has(t))) return true;
  if (rule.tokenPatterns && rule.tokenPatterns.some((re) => re.test(raw))) return true;
  return false;
}

/** Data types that may be chosen from a native select or an ARIA combobox. */
const SELECT_TYPES: ReadonlySet<DataType> = new Set<DataType>([
  'city', 'addressLevel1', 'addressLevel3', 'country', 'countryName',
  'birthDay', 'birthMonth', 'birthYear', 'birthDate', 'date',
  'ccExpMonth', 'ccExpYear', 'ccType', 'gender', 'title',
]);

function pickBest(field: FieldDescriptor, signals: Signals, tier: 'strong' | 'weak'): TypeRule | null {
  let best: TypeRule | null = null;
  for (const rule of RULES) {
    if (!ruleMatches(rule, field, signals, tier)) continue;
    if (!best || rule.priority > best.priority) best = rule;
  }
  return best;
}

/** Chooses a data type for a descriptor, or null when there is no confident match. */
export function classifyField(field: FieldDescriptor): DataType | null {
  const signals = collectSignals(field);
  const typedField: FieldDescriptor = { ...field, autocomplete: signals.auto };

  // Password wins over everything by input type (never misclassify it as text).
  if (isPasswordField(field)) return 'password';

  // Controls with restricted semantics.
  if (field.control === 'checkbox') return 'consent';
  if (field.control === 'textarea') {
    if (field.inputType === 'password') return 'password';
    return 'textarea';
  }
  if (field.control === 'radio') {
    // Radio groups are semantic only when the group asks for gender or a salutation:
    // the persona then picks the matching option (or the field is honestly skipped).
    // Every other group is a free deterministic choice.
    const signalsForRadio: Signals = {
      ...signals,
      autoTokens: [],
      strongTokens: new Set([...tokenize(field.name), ...tokenize(field.id), ...tokenize(field.label)]),
      strongRaw: `${field.name} ${field.id} ${field.label}`.toLowerCase(),
    };
    const best = pickBest({ ...field, autocomplete: '' }, signalsForRadio, 'strong');
    if (best && (best.type === 'gender' || best.type === 'title')) return best.type;
    return 'choice';
  }
  if (field.control === 'contenteditable') {
    return 'textarea';
  }
  if (field.inputType === 'file') return null;

  // Fallback for inputs with dedicated semantics (they win over heuristic rules).
  const inputType = field.inputType ?? 'text';
  if (field.control === 'input') {
    if (inputType === 'email') return 'email';
    if (inputType === 'tel') return 'phone';
    if (inputType === 'url') return 'url';
    if (inputType === 'date') {
      // A date picker with autocomplete="bday" asks for the persona's birth date, not a neutral date.
      return signals.autoTokens.includes('bday') ? 'birthDate' : 'date';
    }
    if (inputType === 'time') return 'time';
    if (inputType === 'month') return 'month';
    if (inputType === 'range') return 'range';
    if (inputType === 'color') return 'color';
  }

  let best = pickBest(field, signals, 'strong');
  // Placeholder and aria-label are examples often written by the author of the form
  // ("Иван", "name@example.com", "Город, улица, дом"). They are used only when the
  // reliable hints (name, id, label, autocomplete) did not identify the field.
  if (!best) best = pickBest(field, signals, 'weak');

  const isList = field.control === 'select' || field.control === 'combobox';
  if (best) {
    const type = best.resolve ? best.resolve(typedField, signals) : best.type;
    if (isList && !SELECT_TYPES.has(type)) return null;
    if (isList && type === 'birthDate') return 'date';
    return type;
  }

  if (isList) {
    // Legacy list fallbacks for forms without explicit hints.
    if (/date|дата/i.test(`${field.name} ${field.id} ${field.label}`)) return 'date';
    return null;
  }

  // A bare "name"/"имя" attribute on a text input is usually a person's name.
  if (field.control === 'input' && (signals.tokens.has('name') || signals.tokens.has('имя'))) {
    if (!signals.tokens.has('название') && !signals.tokens.has('company') && !signals.tokens.has('user') && !signals.tokens.has('file')) {
      return 'firstName';
    }
  }

  if (field.control === 'input' && inputType === 'number') return 'number';

  if (inputType === 'text' || inputType === 'search') {
    // Unlabeled text inputs: only claim them when there is a clear signal.
    return null;
  }
  return null;
}

/** Dropdown entry for radio option values in the rules picker (plain label, never HTML). */
export function radioOptionTitle(raw: string | null | undefined): string {
  return compactText(raw, 60);
}

export { tokenize };
