// Own realistic RU data generators. No external libraries, no network.
import {
  CITIES,
  CITY_POSTAL_PREFIXES,
  EMAIL_DOMAINS,
  FEMALE_FIRST_NAMES,
  LAST_NAMES_MALE,
  LAST_NAMES_NEUTRAL,
  MALE_FIRST_NAMES,
  MIDDLE_NAME_BASES,
  ORGANIZATION_NAMES,
  ORGANIZATION_PREFIXES,
  ORGANIZATION_SUFFIXES,
  PASSWORD_WORDS,
  STREET_NAMES,
  STREET_TYPES,
} from '../data/dict';
import { completeInn, completeOgrn, completeSnils } from '../validators/ru';
import { ALPHABET_ALNUM, ALPHABET_LOWER_DIGITS, type Rng } from '../rng';
import { fitMaxLength, formatDate, transliterate, type Gender, type GeneratorContext, type ValueGenerator } from './types';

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

export interface Person {
  gender: Gender;
  firstName: string;
  lastName: string;
  middleName: string;
}

export function pickPerson(rng: Rng, gender: Gender): Person {
  const firstName = gender === 'male' ? rng.pick(MALE_FIRST_NAMES) : rng.pick(FEMALE_FIRST_NAMES);
  let lastName: string;
  if (rng.bool(0.1)) {
    lastName = rng.pick(LAST_NAMES_NEUTRAL);
  } else {
    const male = rng.pick(LAST_NAMES_MALE);
    lastName = gender === 'male' ? male : `${male}а`;
  }
  const middleName = deriveMiddleName(rng.pick(MIDDLE_NAME_BASES), gender);
  return { gender, firstName, lastName, middleName };
}

function fit(value: string): (ctx: GeneratorContext) => string {
  return (ctx) => fitMaxLength(value, ctx.field);
}

function pickCity(rng: Rng): string {
  return rng.pick(CITIES);
}

function randomBirthDate(rng: Rng): { day: number; month: number; year: number } {
  const year = rng.int(1960, 2005);
  const month = rng.int(1, 12);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = rng.int(1, daysInMonth);
  return { day, month, year };
}

export const RU_GENERATORS: readonly ValueGenerator[] = [
  {
    id: 'ru:firstName',
    title: 'Имя',
    generate: (ctx) => fit(ctx.rng.pick(ctx.gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES))(ctx),
  },
  {
    id: 'ru:lastName',
    title: 'Фамилия',
    generate: (ctx) => {
      if (ctx.rng.bool(0.1)) return fit(ctx.rng.pick(LAST_NAMES_NEUTRAL))(ctx);
      const male = ctx.rng.pick(LAST_NAMES_MALE);
      return fit(ctx.gender === 'male' ? male : `${male}а`)(ctx);
    },
  },
  {
    id: 'ru:middleName',
    title: 'Отчество',
    generate: (ctx) => fit(deriveMiddleName(ctx.rng.pick(MIDDLE_NAME_BASES), ctx.gender))(ctx),
  },
  {
    id: 'ru:fullName',
    title: 'ФИО',
    generate: (ctx) => {
      const person = pickPerson(ctx.rng, ctx.gender);
      return fit(`${person.lastName} ${person.firstName} ${person.middleName}`)(ctx);
    },
  },
  {
    id: 'ru:email',
    title: 'Email',
    generate: (ctx) => {
      const person = pickPerson(ctx.rng, ctx.gender);
      const local = `${transliterate(person.firstName)}.${transliterate(person.lastName)}${ctx.rng.int(10, 99)}`;
      const domain = ctx.rng.pick(EMAIL_DOMAINS);
      return fit(`${local}@${domain}`)(ctx);
    },
  },
  {
    id: 'ru:password',
    title: 'Пароль',
    generate: (ctx) => {
      const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      const lower = 'abcdefghijkmnopqrstuvwxyz';
      const digits = '23456789';
      const symbols = '!@#$%^&*-_=+';
      const all = upper + lower + digits + symbols;
      const max = ctx.field.maxLength;
      const length = max !== null && max > 0 ? Math.min(16, max) : 16;
      const rng = ctx.rng;
      const chars: string[] = [];
      if (length >= 4) {
        chars.push(rng.pick([...upper]), rng.pick([...lower]), rng.pick([...digits]), rng.pick([...symbols]));
      }
      while (chars.length < length) chars.push(rng.pick([...all]));
      // Ensure the first character is a letter so password managers and validators are happy.
      if (length >= 1 && !/^[A-Za-z]$/.test(chars[0] ?? '')) {
        const letterIndex = chars.findIndex((c) => /^[A-Za-z]$/.test(c));
        if (letterIndex > 0) {
          const first = chars[0];
          const letter = chars[letterIndex];
          if (first !== undefined && letter !== undefined) {
            chars[0] = letter;
            chars[letterIndex] = first;
          }
        } else if (letterIndex === -1) {
          chars[0] = rng.pick([...lower]);
        }
      }
      return rng.shuffle(chars).join('');
    },
  },
  {
    id: 'ru:phone',
    title: 'Телефон',
    generate: (ctx) => {
      const rng = ctx.rng;
      const code = rng.pick(['900', '901', '903', '905', '906', '908', '909', '910', '911', '912', '915', '916', '919', '925', '926', '929', '930', '936', '938', '950', '953', '958', '962', '963', '964', '965', '966', '967', '968', '977', '985', '986', '987', '988', '989', '991', '995', '996', '999']);
      const a = String(rng.int(0, 999)).padStart(3, '0');
      const b = String(rng.int(0, 99)).padStart(2, '0');
      const c = String(rng.int(0, 99)).padStart(2, '0');
      return fit(`+7 (${code}) ${a}-${b}-${c}`)(ctx);
    },
  },
  {
    id: 'ru:birthDate',
    title: 'Дата рождения',
    generate: (ctx) => {
      const { day, month, year } = randomBirthDate(ctx.rng);
      return formatDate(day, month, year, ctx.field);
    },
  },
  {
    id: 'ru:date',
    title: 'Дата',
    generate: (ctx) => {
      const { day, month, year } = randomBirthDate(ctx.rng);
      return formatDate(day, month, year, ctx.field);
    },
  },
  {
    id: 'ru:city',
    title: 'Город',
    generate: (ctx) => fit(pickCity(ctx.rng))(ctx),
  },
  {
    id: 'ru:address',
    title: 'Адрес',
    generate: (ctx) => {
      const rng = ctx.rng;
      const city = pickCity(rng);
      const street = `${rng.pick(STREET_TYPES)} ${rng.pick(STREET_NAMES)}`;
      const building = rng.int(1, 120);
      const apartment = rng.int(1, 300);
      return fit(`${city}, ${street}, д. ${building}, кв. ${apartment}`)(ctx);
    },
  },
  {
    id: 'ru:postalCode',
    title: 'Почтовый индекс',
    generate: (ctx) => {
      const rng = ctx.rng;
      const prefixes = CITY_POSTAL_PREFIXES[pickCity(rng)] ?? [String(rng.int(100, 699))];
      const prefix = rng.pick(prefixes);
      const tail = String(rng.int(0, 99)).padStart(2, '0');
      return fit(`${prefix}${tail}`)(ctx);
    },
  },
  {
    id: 'ru:login',
    title: 'Логин',
    generate: (ctx) => {
      const person = pickPerson(ctx.rng, ctx.gender);
      const base = `${transliterate(person.firstName)}_${transliterate(person.lastName)}`;
      const clean = base.replace(/[^a-z_]/g, '').slice(0, 24) || 'user';
      return fit(`${clean}${ctx.rng.int(10, 999)}`)(ctx);
    },
  },
  {
    id: 'ru:organization',
    title: 'Организация',
    generate: (ctx) => {
      const rng = ctx.rng;
      return fit(`${rng.pick(ORGANIZATION_PREFIXES)} «${rng.pick(ORGANIZATION_NAMES)} ${rng.pick(ORGANIZATION_SUFFIXES)}»`)(ctx);
    },
  },
  {
    id: 'ru:inn',
    title: 'ИНН',
    generate: (ctx) => {
      const rng = ctx.rng;
      // 12-digit ИНН of an individual: region code + 2 digits + 6 serial digits + 2 control digits.
      const region = String(rng.int(1, 92)).padStart(2, '0');
      const body = region + rng.string(8, '0123456789');
      return fit(completeInn(body) ?? body + '00')(ctx);
    },
  },
  {
    id: 'ru:innOrg',
    title: 'ИНН организации',
    generate: (ctx) => {
      const rng = ctx.rng;
      const region = String(rng.int(1, 92)).padStart(2, '0');
      const body = region + rng.string(7, '0123456789');
      return fit(completeInn(body) ?? body + '0')(ctx);
    },
  },
  {
    id: 'ru:snils',
    title: 'СНИЛС',
    generate: (ctx) => {
      const body = ctx.rng.string(9, '0123456789');
      return fit(completeSnils(body) ?? `${body}00`)(ctx);
    },
  },
  {
    id: 'ru:ogrn',
    title: 'ОГРН',
    generate: (ctx) => {
      const rng = ctx.rng;
      const first = rng.pick(['1', '5']);
      // Digits 3-4 encode the year of registration (00-99).
      const body = first + String(rng.int(0, 99)).padStart(2, '0') + rng.string(9, '0123456789');
      return fit(completeOgrn(body) ?? `${body}0`)(ctx);
    },
  },
  {
    id: 'ru:ogrnip',
    title: 'ОГРНИП',
    generate: (ctx) => {
      const rng = ctx.rng;
      const body = '3' + String(rng.int(4, 24)).padStart(2, '0') + rng.string(11, '0123456789');
      return fit(completeOgrn(body) ?? `${body}0`)(ctx);
    },
  },
  {
    id: 'ru:kpp',
    title: 'КПП',
    generate: (ctx) => {
      const rng = ctx.rng;
      const region = String(rng.int(1, 92)).padStart(2, '0');
      const code = rng.pick(['01', '02', '05', '43', '44', '45']);
      const serial = String(rng.int(1, 999)).padStart(3, '0');
      return fit(`${region}${code}${serial}`)(ctx);
    },
  },
  {
    id: 'ru:bik',
    title: 'БИК',
    generate: (ctx) => fit(`04${ctx.rng.string(7, '0123456789')}`)(ctx),
  },
  {
    id: 'ru:passport',
    title: 'Паспорт',
    generate: (ctx) => {
      const rng = ctx.rng;
      const series = `${String(rng.int(10, 99))} ${String(rng.int(1, 20)).padStart(2, '0')}`;
      const number = String(rng.int(100000, 999999));
      return fit(`${series} ${number}`)(ctx);
    },
  },
  {
    id: 'common:url',
    title: 'Сайт',
    generate: (ctx) => {
      const rng = ctx.rng;
      const word = rng.pick(PASSWORD_WORDS).toLowerCase();
      return fit(`https://${word}-${rng.int(10, 99)}.example.com/`)(ctx);
    },
  },
  {
    id: 'common:number',
    title: 'Число',
    generate: (ctx) => {
      const rng = ctx.rng;
      let value = rng.int(1, 1000);
      const min = ctx.field.min;
      const max = ctx.field.max;
      if (min !== null) value = Math.max(value, Math.ceil(min));
      if (max !== null) value = Math.min(value, Math.floor(max));
      if (min !== null && max !== null && value < min) value = min;
      return String(value);
    },
  },
  {
    id: 'common:text',
    title: 'Текст',
    generate: (ctx) => {
      const rng = ctx.rng;
      const phrases = [
        'Тестовое значение для проверки формы',
        'Проверка ввода произвольного текста',
        'Комментарий к заявке: всё работает как ожидается',
        'Пожалуйста, свяжитесь со мной после обеда',
        'Автотест: заполнено расширением FillForge',
      ];
      return fit(rng.pick(phrases))(ctx);
    },
  },
  {
    id: 'common:textarea',
    title: 'Многострочный текст',
    generate: (ctx) => {
      const rng = ctx.rng;
      const value = [
        'Добрый день!',
        `Пишу по поводу заявки №${rng.int(1000, 9999)}.`,
        'Все поля заполнены тестовыми данными, прошу проверить обработку.',
      ].join('\n');
      return fit(value)(ctx);
    },
  },
  {
    id: 'common:password',
    title: 'Пароль (латиница)',
    generate: (ctx) => {
      const rng = ctx.rng;
      return rng.shuffle((rng.pick(PASSWORD_WORDS) + rng.string(6, ALPHABET_ALNUM)).split('')).join('') + rng.int(10, 99);
    },
  },
];

export { ALPHABET_LOWER_DIGITS };
