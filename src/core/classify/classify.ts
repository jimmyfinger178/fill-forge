// Field classification: FieldDescriptor -> DataType.
// Rules are data: an ordered list of matchers per data type. Extending detection
// means adding a rule, not changing the engine.
import type { DataType, FieldDescriptor } from '../../shared/fields';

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

function collectSignals(field: FieldDescriptor): Signals {
  const strongSources: SignalSource[] = ['autocomplete', 'name', 'id', 'label'];
  const weakSources: SignalSource[] = ['placeholder', 'ariaLabel'];
  const strongTokens = new Set<string>();
  const weakTokens = new Set<string>();
  let strongRaw = '';
  let weakRaw = '';
  for (const source of strongSources) {
    const value = field[source] ?? '';
    strongRaw += ' ' + value;
    for (const token of tokenize(value)) strongTokens.add(token);
  }
  // autocomplete is matched as whole tokens via hasAuto; keep it out of raw patterns
  // (the raw string deliberately omits it, as before), but its words are strong tokens.
  strongTokens.delete('autocomplete');
  for (const source of weakSources) {
    const value = field[source] ?? '';
    weakRaw += ' ' + value;
    for (const token of tokenize(value)) weakTokens.add(token);
  }
  const tokens = new Set<string>([...strongTokens, ...weakTokens]);
  return {
    auto: field.autocomplete.trim().toLowerCase(),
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

function hasAuto(auto: string, list: readonly string[]): boolean {
  if (!auto) return false;
  const parts = auto.split(/\s+/);
  return list.some((item) => parts.includes(item));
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
  excludes?: readonly string[];
  extra?: (field: FieldDescriptor) => boolean;
}

// Positive rules. Tuned for Russian and English attribute naming.
const RULES: readonly TypeRule[] = [
  {
    type: 'email',
    priority: 100,
    autos: ['email'],
    tokens: ['email', 'mail', 'почта', 'имейл', 'электронка'],
    tokenPatterns: [/^e[-_]?mail/, /почт/],
  },
  {
    type: 'phone',
    priority: 95,
    autos: ['tel', 'tel-national', 'tel-local'],
    tokens: ['phone', 'tel', 'telephone', 'mobile', 'cell', 'мобильный', 'телефон', 'сотовый'],
    tokenPatterns: [/^tel/, /phone/, /телефон/],
    excludes: ['home', 'code', 'country', 'ext', 'extension'],
  },
  {
    type: 'password',
    priority: 90,
    extra: (f) => isPasswordField(f),
  },
  // Banking / government identifiers: must come before generic number.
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
  },
  {
    type: 'passport',
    priority: 88,
    tokens: ['passport', 'паспорт', 'passportnumber', 'passportseries', 'серия', 'выдан'],
    tokenPatterns: [/паспорт/, /passport/],
    excludes: ['file', 'scan', 'photo', 'image', 'upload'],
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
    excludes: ['type', 'form', 'size', 'kind', 'role', 'вид'],
  },
  {
    type: 'birthDate',
    priority: 82,
    autos: ['bday', 'bday-day', 'bday-month', 'bday-year'],
    tokens: ['birth', 'birthday', 'birthdate', 'dob', 'рождения', 'рожден', 'датарождения'],
    tokenPatterns: [/birth/, /рожд/],
  },
  {
    type: 'firstName',
    priority: 77,
    autos: ['given-name'],
    tokens: ['firstname', 'first', 'givenname', 'given', 'fname', 'имя'],
    tokenPatterns: [/first.?name/, /given.?name/, /(^|[^a-z])имя($|[^a-z])/],
    excludes: ['last', 'full', 'middle', 'company', 'org', 'file', 'folder', 'card', 'holder', 'product', 'project', 'group', 'channel', 'domain', 'host', 'nick', 'account', 'display', 'brand', 'game', 'pet', 'mother', 'father', 'street', 'city'],
  },
  {
    type: 'lastName',
    priority: 77,
    autos: ['family-name'],
    tokens: ['lastname', 'last', 'surname', 'familyname', 'family', 'lname', 'фамилия'],
    tokenPatterns: [/last.?name/, /family.?name/, /фамили/],
  },
  {
    type: 'middleName',
    priority: 77,
    autos: ['additional-name'],
    tokens: ['middlename', 'patronymic', 'patronym', 'отчество', 'отчества'],
    tokenPatterns: [/middle.?name/, /patronym/, /отчеств/],
  },
  {
    type: 'fullName',
    priority: 75,
    autos: ['name'],
    tokens: ['fullname', 'fio', 'фио', 'name', 'имя'],
    tokenPatterns: [/full.?name/, /фио/],
    excludes: ['user', 'login', 'company', 'org', 'file', 'folder', 'product', 'project', 'group', 'brand', 'pet', 'mother', 'father', 'display', 'nick', 'account', 'domain', 'host', 'city', 'street', 'card', 'holder', 'channel'],
  },
  {
    type: 'city',
    priority: 84,
    autos: ['address-level2'],
    tokens: ['city', 'town', 'город', 'города', 'населенный', 'cityname'],
    tokenPatterns: [/city/, /город/],
  },
  {
    type: 'address',
    priority: 70,
    autos: ['street-address', 'address-line1', 'address-line2'],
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
    type: 'date',
    priority: 60,
    extra: (f) => f.inputType === 'date' || f.inputType === 'datetime-local' || f.inputType === 'month',
  },
];

function isLikelyNameToken(token: string): boolean {
  return token === 'фио' || token === 'fio';
}

function ruleMatches(rule: TypeRule, field: FieldDescriptor, signals: Signals, tier: 'strong' | 'weak'): boolean {
  if (rule.excludes && rule.excludes.some((t) => signals.tokens.has(t))) return false;
  if (rule.extra && rule.extra(field)) return true;
  const tokens = tier === 'strong' ? signals.strongTokens : signals.weakTokens;
  if (tier === 'strong' && rule.autos && hasAuto(signals.auto, rule.autos)) return true;
  if (rule.tokens && rule.tokens.some((t) => tokens.has(t))) return true;
  const raw = tier === 'strong' ? signals.strongRaw : signals.weakRaw;
  if (rule.tokenPatterns && rule.tokenPatterns.some((re) => re.test(raw))) return true;
  return false;
}

/** Chooses a data type for a descriptor, or null when there is no confident match. */
export function classifyField(field: FieldDescriptor): DataType | null {
  const signals = collectSignals(field);

  // Password wins over everything by input type (never misclassify it as text).
  if (isPasswordField(field)) return 'password';

  // Controls with restricted semantics.
  if (field.control === 'checkbox') return 'consent';
  if (field.control === 'textarea') {
    if (field.inputType === 'password') return 'password';
    return 'textarea';
  }
  if (field.control === 'radio') {
    return null;
  }
  if (field.control === 'select' || field.control === 'combobox') {
    if (hasAny(signals.tokens, ['city', 'город', 'города']) || hasAuto(signals.auto, ['address-level2'])) return 'city';
    if (signals.tokens.has('country') || signals.tokens.has('страна')) return null;
    if (hasAny(signals.tokens, ['date', 'дата']) || signals.auto === 'bday') return 'date';
    return null;
  }

  if (field.control === 'contenteditable') {
    return 'textarea';
  }

  if (field.inputType === 'file') return null;

  // Fallback for inputs without a specific match.
  const inputType = field.inputType ?? 'text';
  if (inputType === 'email') return 'email';
  if (inputType === 'tel') return 'phone';
  if (inputType === 'url') return 'url';
  if (inputType === 'date' || inputType === 'datetime-local' || inputType === 'month') return 'date';
  if (inputType === 'number') return 'number';

  let best: TypeRule | null = null;
  for (const rule of RULES) {
    if (!ruleMatches(rule, field, signals, 'strong')) continue;
    if (!best || rule.priority > best.priority) best = rule;
  }
  // Placeholder and aria-label are examples often written by the author of the form
  // ("Иван", "name@example.com", "Город, улица, дом"). They are used only when the
  // reliable hints (name, id, label, autocomplete) did not identify the field.
  if (!best) {
    for (const rule of RULES) {
      if (!ruleMatches(rule, field, signals, 'weak')) continue;
      if (!best || rule.priority > best.priority) best = rule;
    }
  }
  if (best) return best.type;

  // Heuristic: a bare "name" token with a Cyrillic-looking value is usually a person's name.
  if (signals.tokens.has('name') || signals.tokens.has('название')) {
    if (signals.tokens.has('название')) return 'text';
    if (inputType === 'text' && (signals.tokens.has('имя') || signals.tokens.has('фио') || isLikelyNameToken(signals.auto))) return 'firstName';
  }

  if (inputType === 'text' || inputType === 'search' || inputType === undefined) {
    // Unlabeled text inputs: only claim them when there is a clear signal.
    return null;
  }
  return null;
}
