// Realistic RU persona-based generators. No external libraries, no network.
// Every generator for the valid profiles reads the single persona from ctx.persona,
// so values of the same type are coherent across the whole plan.
import {
  CAR_MODELS_RU,
  EMAIL_DOMAINS,
  FEMALE_FIRST_NAMES,
  LAST_NAMES_MALE,
  LAST_NAMES_NEUTRAL,
  MALE_FIRST_NAMES,
  MIDDLE_NAME_BASES,
  PLATE_LETTERS_RU,
  PASSWORD_WORDS,
  INSURANCE_COMPANIES_RU,
  TEXT_PHRASES_RU,
  type CarModel,
} from '../data/dict';
import { TEXT_PHRASES_EN } from '../data/dict.en';
import { VIN_CHARS, vinCheckDigit } from '../validators/intl';
import { completeInn, completeOgrn, completeSnils } from '../validators/ru';
import { ALPHABET_ALNUM, ALPHABET_LOWER_DIGITS, type Rng } from '../rng';
import { deriveMiddleName, type Persona } from '../persona';
import {
  addMonths,
  fitMaxLength,
  formatCardNumber,
  formatDate,
  type Gender,
  type GeneratorContext,
  type ValueGenerator,
} from './types';

export { deriveMiddleName };

export interface Person {
  gender: Gender;
  firstName: string;
  lastName: string;
  middleName: string;
}

function requirePersona(ctx: GeneratorContext): Persona {
  if (!ctx.persona) throw new Error('Persona generator used without a persona');
  return ctx.persona;
}

function fit(value: string): (ctx: GeneratorContext) => string {
  return (ctx) => fitMaxLength(value, ctx.field);
}

function pickCity(rng: Rng): string {
  return rng.pick(['Москва', 'Санкт-Петербург', 'Новосибирск', 'Екатеринбург', 'Казань', 'Нижний Новгород', 'Самара', 'Краснодар']);
}

export const RU_GENERATORS: readonly ValueGenerator[] = [
  {
    id: 'ru:firstName',
    title: 'Имя',
    generate: (ctx) => fit(requirePersona(ctx).firstName)(ctx),
  },
  {
    id: 'ru:lastName',
    title: 'Фамилия',
    generate: (ctx) => fit(requirePersona(ctx).lastName)(ctx),
  },
  {
    id: 'ru:middleName',
    title: 'Отчество',
    generate: (ctx) => fit(requirePersona(ctx).middleName)(ctx),
  },
  {
    id: 'ru:fullName',
    title: 'ФИО',
    generate: (ctx) => fit(requirePersona(ctx).fullName)(ctx),
  },
  {
    id: 'ru:email',
    title: 'Email',
    generate: (ctx) => fit(requirePersona(ctx).email)(ctx),
  },
  {
    id: 'ru:password',
    title: 'Пароль',
    generate: (ctx) => generatePassword(ctx.rng, ctx.field.maxLength),
  },
  {
    id: 'ru:phone',
    title: 'Телефон',
    generate: (ctx) => fit(requirePersona(ctx).phone.phone)(ctx),
  },
  {
    id: 'ru:birthDate',
    title: 'Дата рождения',
    generate: (ctx) => {
      const p = requirePersona(ctx);
      return formatDate(p.birthDay, p.birthMonth, p.birthYear, ctx.field, 'ru-RU');
    },
  },
  {
    id: 'ru:date',
    title: 'Дата',
    generate: (ctx) => {
      // A neutral date (not tied to the persona): tomorrow + 1..365 days from now.
      const date = addMonths(ctx.now + 86_400_000, ctx.rng.int(0, 11));
      return formatDate(date.day, date.month, date.year, ctx.field, 'ru-RU');
    },
  },
  {
    id: 'ru:city',
    title: 'Город',
    generate: (ctx) => fit(requirePersona(ctx).city)(ctx),
  },
  {
    id: 'ru:address',
    title: 'Адрес',
    generate: (ctx) => fit(requirePersona(ctx).addressFull)(ctx),
  },
  {
    id: 'ru:postalCode',
    title: 'Почтовый индекс',
    generate: (ctx) => fit(requirePersona(ctx).postalCode)(ctx),
  },
  {
    id: 'ru:login',
    title: 'Логин',
    generate: (ctx) => fit(requirePersona(ctx).login)(ctx),
  },
  {
    id: 'ru:organization',
    title: 'Организация',
    generate: (ctx) => fit(requirePersona(ctx).organization)(ctx),
  },
  {
    id: 'ru:inn',
    title: 'ИНН',
    generate: (ctx) => fit(requirePersona(ctx).inn)(ctx),
  },
  {
    id: 'ru:snils',
    title: 'СНИЛС',
    generate: (ctx) => fit(requirePersona(ctx).snils)(ctx),
  },
  {
    id: 'ru:ogrn',
    title: 'ОГРН',
    generate: (ctx) => fit(requirePersona(ctx).ogrn)(ctx),
  },
  {
    id: 'ru:ogrnip',
    title: 'ОГРНИП',
    generate: (ctx) => fit(requirePersona(ctx).ogrnip)(ctx),
  },
  {
    id: 'ru:kpp',
    title: 'КПП',
    generate: (ctx) => fit(requirePersona(ctx).kpp)(ctx),
  },
  {
    id: 'ru:bik',
    title: 'БИК',
    generate: (ctx) => fit(requirePersona(ctx).bik)(ctx),
  },
  {
    id: 'ru:passport',
    title: 'Паспорт',
    generate: (ctx) => fit(requirePersona(ctx).passport)(ctx),
  },
  // ---- Personal details ----
  {
    id: 'ru:title',
    title: 'Обращение',
    generate: (ctx) => fit(requirePersona(ctx).title)(ctx),
  },
  {
    id: 'ru:middleInitial',
    title: 'Инициал отчества',
    generate: (ctx) => fit(requirePersona(ctx).middleInitial)(ctx),
  },
  {
    id: 'ru:gender',
    title: 'Пол',
    generate: (ctx) => (requirePersona(ctx).gender === 'male' ? 'Мужской' : 'Женский'),
  },
  {
    id: 'ru:age',
    title: 'Возраст',
    generate: (ctx) => String(requirePersona(ctx).age(ctx.now)),
  },
  {
    id: 'ru:birthDay',
    title: 'День рождения',
    generate: (ctx) => String(requirePersona(ctx).birthDay).padStart(2, '0'),
  },
  {
    id: 'ru:birthMonth',
    title: 'Месяц рождения',
    generate: (ctx) => String(requirePersona(ctx).birthMonth).padStart(2, '0'),
  },
  {
    id: 'ru:birthYear',
    title: 'Год рождения',
    generate: (ctx) => String(requirePersona(ctx).birthYear),
  },
  {
    id: 'ru:jobTitle',
    title: 'Должность',
    generate: (ctx) => fit(requirePersona(ctx).jobTitle)(ctx),
  },
  {
    id: 'ru:income',
    title: 'Доход',
    generate: (ctx) => String(requirePersona(ctx).income),
  },
  // ---- Address parts ----
  {
    id: 'ru:addressLine1',
    title: 'Адрес, строка 1',
    generate: (ctx) => fit(requirePersona(ctx).addressLine1)(ctx),
  },
  {
    id: 'ru:addressLine2',
    title: 'Адрес, строка 2',
    generate: (ctx) => fit(requirePersona(ctx).addressLine2)(ctx),
  },
  {
    id: 'ru:addressLine3',
    title: 'Адрес, строка 3',
    generate: (ctx) => fit(requirePersona(ctx).addressLine3)(ctx),
  },
  {
    id: 'ru:addressLevel1',
    title: 'Регион',
    generate: (ctx) => fit(requirePersona(ctx).region)(ctx),
  },
  {
    id: 'ru:addressLevel3',
    title: 'Район',
    generate: (ctx) => fit(requirePersona(ctx).district)(ctx),
  },
  {
    id: 'ru:country',
    title: 'Код страны',
    generate: (ctx) => fit(requirePersona(ctx).country)(ctx),
  },
  {
    id: 'ru:countryName',
    title: 'Страна',
    generate: (ctx) => fit(requirePersona(ctx).countryName)(ctx),
  },
  // ---- Phone parts ----
  {
    id: 'ru:telCountryCode',
    title: 'Код страны телефона',
    generate: (ctx) => fit(requirePersona(ctx).phone.countryCode)(ctx),
  },
  {
    id: 'ru:telNational',
    title: 'Национальный номер',
    generate: (ctx) => fit(requirePersona(ctx).phone.national)(ctx),
  },
  {
    id: 'ru:telAreaCode',
    title: 'Код города/оператора',
    generate: (ctx) => fit(requirePersona(ctx).phone.areaCode)(ctx),
  },
  {
    id: 'ru:telLocal',
    title: 'Локальный номер',
    generate: (ctx) => fit(requirePersona(ctx).phone.local)(ctx),
  },
  {
    id: 'ru:telLocalPrefix',
    title: 'Префикс номера',
    generate: (ctx) => fit(requirePersona(ctx).phone.localPrefix)(ctx),
  },
  {
    id: 'ru:telLocalSuffix',
    title: 'Суффикс номера',
    generate: (ctx) => fit(requirePersona(ctx).phone.localSuffix)(ctx),
  },
  // ---- Payment card ----
  {
    id: 'ru:ccType',
    title: 'Тип карты',
    generate: (ctx) => requirePersona(ctx).card.brand === 'Visa' ? 'Visa' : 'MasterCard',
  },
  {
    id: 'ru:ccName',
    title: 'Имя на карте',
    generate: (ctx) => fit(requirePersona(ctx).ccName)(ctx),
  },
  {
    id: 'ru:ccGivenName',
    title: 'Имя на карте (имя)',
    generate: (ctx) => fit(requirePersona(ctx).ccGivenName)(ctx),
  },
  {
    id: 'ru:ccAdditionalName',
    title: 'Имя на карте (отчество)',
    generate: (ctx) => fit(requirePersona(ctx).ccAdditionalName)(ctx),
  },
  {
    id: 'ru:ccFamilyName',
    title: 'Имя на карте (фамилия)',
    generate: (ctx) => fit(requirePersona(ctx).ccFamilyName)(ctx),
  },
  {
    id: 'ru:ccNumber',
    title: 'Номер карты',
    generate: (ctx) => fit(formatCardNumber(requirePersona(ctx).card.number, ctx.field))(ctx),
  },
  {
    id: 'ru:ccExp',
    title: 'Срок действия карты',
    generate: (ctx) => fit(requirePersona(ctx).card.exp)(ctx),
  },
  {
    id: 'ru:ccExpMonth',
    title: 'Месяц окончания карты',
    generate: (ctx) => requirePersona(ctx).card.expMonthText,
  },
  {
    id: 'ru:ccExpYear',
    title: 'Год окончания карты',
    generate: (ctx) => fit(requirePersona(ctx).card.expYearText)(ctx),
  },
  {
    id: 'ru:ccCsc',
    title: 'CVC/CVV',
    generate: (ctx) => fit(requirePersona(ctx).card.cvc)(ctx),
  },
  {
    id: 'ru:ccIssuer',
    title: 'Банк-эмитент',
    generate: (ctx) => fit(requirePersona(ctx).card.issuer)(ctx),
  },
  {
    id: 'ru:ccSupportPhone',
    title: 'Телефон поддержки карты',
    generate: (ctx) => fit(requirePersona(ctx).card.supportPhone)(ctx),
  },
  // ---- Vehicle ----
  {
    id: 'ru:carMake',
    title: 'Марка автомобиля',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.make)(ctx),
  },
  {
    id: 'ru:carModel',
    title: 'Модель автомобиля',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.model)(ctx),
  },
  {
    id: 'ru:carYear',
    title: 'Год выпуска',
    generate: (ctx) => String(requirePersona(ctx).vehicle.year),
  },
  {
    id: 'ru:vin',
    title: 'VIN',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.vin)(ctx),
  },
  {
    id: 'ru:licensePlate',
    title: 'Госномер',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.licensePlate)(ctx),
  },
  {
    id: 'ru:engineNumber',
    title: 'Номер двигателя',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.engineNumber)(ctx),
  },
  {
    id: 'ru:vehicleRegistration',
    title: 'СТС',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.registration)(ctx),
  },
  {
    id: 'ru:vehicleTitle',
    title: 'ПТС',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.title)(ctx),
  },
  {
    id: 'ru:insurancePolicy',
    title: 'Полис ОСАГО',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.insurancePolicy)(ctx),
  },
  {
    id: 'ru:insuranceCompany',
    title: 'Страховая компания',
    generate: (ctx) => fit(requirePersona(ctx).vehicle.insuranceCompany)(ctx),
  },
  {
    id: 'ru:insuranceValidUntil',
    title: 'Полис действует до',
    generate: (ctx) => {
      const date = addMonths(ctx.now, ctx.rng.int(6, 12));
      return fitMaxLength(formatDate(date.day, date.month, date.year, ctx.field, 'ru-RU'), ctx.field);
    },
  },
  {
    id: 'ru:nextMaintenanceDate',
    title: 'Дата следующего ТО',
    generate: (ctx) => {
      const date = addMonths(ctx.now, ctx.rng.int(3, 12));
      return fitMaxLength(formatDate(date.day, date.month, date.year, ctx.field, 'ru-RU'), ctx.field);
    },
  },
  // ---- Identifiers and bank details ----
  {
    id: 'ru:driverLicense',
    title: 'Водительское удостоверение',
    generate: (ctx) => fit(requirePersona(ctx).driverLicense)(ctx),
  },
  {
    id: 'ru:iban',
    title: 'IBAN',
    generate: (ctx) => fit(requirePersona(ctx).iban)(ctx),
  },
  {
    id: 'ru:swift',
    title: 'SWIFT/BIC',
    generate: (ctx) => fit(requirePersona(ctx).swift)(ctx),
  },
  {
    id: 'ru:bankAccount',
    title: 'Расчётный счёт',
    generate: (ctx) => fit(requirePersona(ctx).bankAccount)(ctx),
  },
  {
    id: 'ru:nationalInsurance',
    title: 'National Insurance (UK)',
    generate: (ctx) => fit(requirePersona(ctx).nationalInsurance)(ctx),
  },
  {
    id: 'common:url',
    title: 'Сайт',
    generate: (ctx) => {
      const persona = requirePersona(ctx);
      return fit(`https://${persona.websiteWord}-${ctx.rng.int(10, 99)}.example.com/`)(ctx);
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
    id: 'common:time',
    title: 'Время (ЧЧ:ММ)',
    generate: (ctx) => {
      const hours = ctx.rng.int(0, 23);
      const minutes = ctx.rng.int(0, 59);
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    },
  },
  {
    id: 'common:month',
    title: 'Месяц (ГГГГ-ММ)',
    generate: (ctx) => {
      const date = addMonths(ctx.now + 86_400_000, ctx.rng.int(0, 23));
      return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}`;
    },
  },
  {
    id: 'common:range',
    title: 'Ползунок',
    generate: (ctx) => {
      const min = ctx.field.min !== null && Number.isFinite(ctx.field.min) ? Math.ceil(ctx.field.min) : 0;
      const max = ctx.field.max !== null && Number.isFinite(ctx.field.max) ? Math.floor(ctx.field.max) : 100;
      if (max <= min) return String(min);
      return String(ctx.rng.int(min, max));
    },
  },
  {
    id: 'common:color',
    title: 'Цвет (#RRGGBB)',
    generate: (ctx) => `#${ctx.rng.int(0, 0xffffff).toString(16).padStart(6, '0')}`,
  },
  {
    id: 'common:text',
    title: 'Текст',
    generate: (ctx) => {
      const phrases = ctx.persona?.locale === 'en-US' ? TEXT_PHRASES_EN : TEXT_PHRASES_RU;
      return fit(ctx.rng.pick(phrases))(ctx);
    },
  },
  {
    id: 'common:textarea',
    title: 'Многострочный текст',
    generate: (ctx) => {
      const rng = ctx.rng;
      const value = ctx.persona?.locale === 'en-US'
        ? [
            'Hello!',
            `I am writing about request #${rng.int(1000, 9999)}.`,
            'All fields are filled with test data; please check how the form handles it.',
          ].join('\n')
        : [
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
      return (rng.pick(PASSWORD_WORDS) + rng.string(6, ALPHABET_ALNUM)).split('').reverse().join('') + rng.int(10, 99);
    },
  },
];

/** Password generator shared by the valid profiles. */
export function generatePassword(rng: Rng, fieldMaxLength: number | null): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+';
  const all = upper + lower + digits + symbols;
  const length = fieldMaxLength !== null && fieldMaxLength > 0 ? Math.min(16, fieldMaxLength) : 16;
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
}

// Kept for tests and external callers that need independent sample data.
export function pickPerson(rng: Rng, gender: Gender): Person {
  return {
    gender,
    firstName: rng.pick(gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES),
    lastName: rng.bool(0.1)
      ? rng.pick(LAST_NAMES_NEUTRAL)
      : (() => {
          const male = rng.pick(LAST_NAMES_MALE);
          return gender === 'male' ? male : `${male}а`;
        })(),
    middleName: deriveMiddleName(rng.pick(MIDDLE_NAME_BASES), gender),
  };
}

export { ALPHABET_LOWER_DIGITS, EMAIL_DOMAINS };
export type { CarModel };
export { CAR_MODELS_RU, PLATE_LETTERS_RU, INSURANCE_COMPANIES_RU, VIN_CHARS, vinCheckDigit, completeInn, completeOgrn, completeSnils, pickCity };
