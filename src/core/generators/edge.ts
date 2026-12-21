// Edge-case generators: boundary, malformed and hostile-looking values for QA.
// Values are deterministic for a given seed and field. The browser may sanitize
// some of them (e.g. text inside input[type=number]) — this is documented.
import type { DataType } from '../../shared/fields';
import type { FieldDescriptor } from '../../shared/fields';
import { FEMALE_FIRST_NAMES, LAST_NAMES_NEUTRAL } from '../data/dict';
import { completeInn, completeOgrn, completeSnils, corruptChecksum } from '../validators/ru';
import { type GeneratorContext, type ValueGenerator } from './types';

const LONG = 5000;

const XSS_SAMPLES = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  '\'><svg/onload=alert(1)>',
  '<iframe src=javascript:alert(1)>',
  '</textarea><script>alert(1)</script>',
] as const;

const SQL_SAMPLES = ["' OR '1'='1", "admin'--", '1; DROP TABLE users; --', '" OR ""="'] as const;

const UNICODE_SAMPLES = [
  'Тест\u200Bс\u200Bнулевой\u200Bшириной',
  'Смешанный\u202Eтекст\u202C',
  '😀🚀✨ Тест с эмодзи',
  '  Пробелы по краям  ',
  'Ĕlītĕ sëd dö dôlôr',
  '中文测试值',
  'يَا أَيُّهَا',
] as const;

function longString(rng: GeneratorContext['rng']): string {
  const unit = 'ДлинныйТекстДляПроверкиОграниченийВвода1234567890 ';
  let out = '';
  while (out.length < LONG) out += unit;
  return out.slice(0, LONG - 4) + String(rng.int(1000, 9999));
}

function textEdge(ctx: GeneratorContext, extra: readonly string[] = []): string[] {
  return [...XSS_SAMPLES, ...SQL_SAMPLES, ...UNICODE_SAMPLES, ...extra, longString(ctx.rng)];
}

function validInn12(rng: GeneratorContext['rng']): string {
  const body = String(rng.int(1, 92)).padStart(2, '0') + rng.string(8, '0123456789');
  return completeInn(body) ?? '770708389300';
}

function validInn10(rng: GeneratorContext['rng']): string {
  const body = String(rng.int(1, 92)).padStart(2, '0') + rng.string(7, '0123456789');
  return completeInn(body) ?? '7707083893';
}

function validSnils(rng: GeneratorContext['rng']): string {
  return completeSnils(rng.string(9, '0123456789')) ?? '11223344595';
}

function validOgrn(bodyLength: 12 | 14, rng: GeneratorContext['rng'], first: string): string {
  const body = first + rng.string(bodyLength - 1, '0123456789');
  return completeOgrn(body) ?? (bodyLength === 12 ? '1027700132195' : '304500116000157');
}

type EdgeBuilder = (ctx: GeneratorContext) => string[];

function dateEdge(field: FieldDescriptor): string[] {
  if (field.inputType === 'date') {
    // 2023-02-29 is not a real date: the browser will blank the field. That is honest edge behaviour.
    return ['2024-02-29', '2023-02-29', '1900-02-29', '2000-02-29', '0001-01-01'];
  }
  return ['29.02.2024', '29.02.2023', '31.04.2025', '30.02.2024', '00.00.0000', '32.13.2024', '01.01.1900', '31.12.9999'];
}

// `choice` is a radio-only semantic without a generator, so it is intentionally absent.
const EDGE_BUILDERS: Record<Exclude<DataType, 'choice'>, EdgeBuilder> = {
  firstName: (ctx) => textEdge(ctx, ['А', 'Ярослава-Мария', '12345']),
  lastName: (ctx) => textEdge(ctx, ['Я', 'Иванов-Петров-Сидоров']),
  middleName: (ctx) => textEdge(ctx, ['О', 'Отчество\u0007с\u0000символом']),
  fullName: (ctx) => textEdge(ctx, ['И', `${ctx.rng.pick(FEMALE_FIRST_NAMES)} ${ctx.rng.pick(LAST_NAMES_NEUTRAL)}`]),
  email: (ctx) =>
    textEdge(ctx, [
      'not-an-email',
      'user@',
      '@example.com',
      'a..b@example.com',
      'user+tag@example.com',
      'USER@EXAMPLE.COM',
      `${'a'.repeat(240)}@example.com`,
      'user@example',
    ]),
  password: (ctx) => [
    'a',
    '      ',
    'ПарольСКириллицей1!',
    '😀🔒🚀' + ctx.rng.string(8, 'abc123'),
    'P@ssw0rd\u0000with\u0000null',
    'x'.repeat(LONG),
    '<script>alert(1)</script>',
  ],
  phone: (ctx) => textEdge(ctx, ['+7', '8', '+7 (000) 000-00-00', '12345', '8 (999) 999-99-99 доб. 123', '+7 (999) 999-99-99', `+7${'9'.repeat(30)}`, '+7 (abc) def-gh-ij']),
  birthDate: (ctx) => dateEdge(ctx.field),
  date: (ctx) => dateEdge(ctx.field),
  city: (ctx) => textEdge(ctx, ['г. Москва', 'Санкт-Петербург', 'Москва ']),
  address: (ctx) => textEdge(ctx, ['', '   ', 'д. 1']),
  postalCode: (ctx) => textEdge(ctx, ['000000', '12345', '1234567', 'abcde', '-1']),
  login: (ctx) => textEdge(ctx, ['a', 'user name', 'user@name', 'Ёжик', 'a'.repeat(300)]),
  organization: (ctx) => textEdge(ctx, ['ООО «»', 'ИП']),
  inn: (ctx) => [
    corruptChecksum(validInn12(ctx.rng)),
    corruptChecksum(validInn10(ctx.rng)),
    '12345',
    '000000000000',
    '12345678901234567890',
    'абвгдеёжзи',
    '7707083893',
    validInn10(ctx.rng),
  ],
  snils: (ctx) => [corruptChecksum(validSnils(ctx.rng)), '1234567890', '123456789012', '00000000000', 'абвгдеёжзий', validSnils(ctx.rng)],
  ogrn: (ctx) => [corruptChecksum(validOgrn(12, ctx.rng, '1')), '123456789012', '12345678901234', '0000000000000', 'abcdefghijklm', validOgrn(12, ctx.rng, '5')],
  ogrnip: (ctx) => [corruptChecksum(validOgrn(14, ctx.rng, '3')), '12345678901234', '123456789012', '000000000000000', 'abcdefghijklmno', validOgrn(14, ctx.rng, '3')],
  kpp: (ctx) => textEdge(ctx, ['0000AA000', '770701001', '12345', '77O1AB001']),
  bik: (ctx) => textEdge(ctx, ['000000000', '044525225', '12345678', '1234567890']),
  passport: (ctx) => textEdge(ctx, ['0000 000000', '1234 123456', '12 34 567890', '00 00 000000']),
  url: (ctx) => textEdge(ctx, ['javascript:alert(1)', 'not a url', 'ftp://example.com', 'https://example.com/' + 'a'.repeat(300)]),
  number: (ctx) => {
    const values = ['0', '-1', '1e309', '999999999999999999999', '1.5', '-0', 'abc'];
    if (ctx.field.min !== null) values.push(String(ctx.field.min), String(ctx.field.min - 1));
    if (ctx.field.max !== null) values.push(String(ctx.field.max), String(ctx.field.max + 1));
    return values;
  },
  time: (ctx) => textEdge(ctx, ['00:00', '23:59', '25:99', '12:34:56', 'abc']),
  month: (ctx) => textEdge(ctx, ['2024-02', '2024-13', '2024-00', '0000-00', 'abc']),
  range: (ctx) => {
    const values = ['0', '100', '-1', '101', '50.5', 'abc'];
    if (ctx.field.min !== null) values.push(String(ctx.field.min), String(ctx.field.min - 1));
    if (ctx.field.max !== null) values.push(String(ctx.field.max), String(ctx.field.max + 1));
    return values;
  },
  color: (ctx) => textEdge(ctx, ['#000000', '#ffffff', '#GGGGGG', 'red', '#12345']),
  text: (ctx) => textEdge(ctx, ['', '   ', 'a', '0', 'null', 'undefined', 'NaN']),
  textarea: (ctx) => [
    ...textEdge(ctx, ['', '   ']),
    Array.from({ length: 60 }, (_, i) => `Строка ${i + 1}: проверка многострочного ввода`).join('\n'),
  ],
  consent: () => [''],
  title: (ctx) => textEdge(ctx, ['', 'Доктор наук', 'Prof.']),
  middleInitial: (ctx) => textEdge(ctx, ['', 'А', 'A.', 'ЖЖ']),
  gender: (ctx) => textEdge(ctx, ['', 'Не указан', 'X', 'м/ж']),
  age: (ctx) => textEdge(ctx, ['0', '-1', '150', '999', 'abc']),
  birthDay: (ctx) => textEdge(ctx, ['00', '32', '31', '-1']),
  birthMonth: (ctx) => textEdge(ctx, ['00', '13', '0', 'abc']),
  birthYear: (ctx) => textEdge(ctx, ['0000', '9999', '1800', '2100', 'abcd']),
  jobTitle: (ctx) => textEdge(ctx, ['', 'Без должности', '<b>CEO</b>']),
  income: (ctx) => textEdge(ctx, ['0', '-100', '999999999999', '1e9', 'abc']),
  addressLine1: (ctx) => textEdge(ctx, ['', '   ', 'д. 1', 'ул. Тестовая, д. 0']),
  addressLine2: (ctx) => textEdge(ctx, ['', '   ', 'кв. 0', 'офис -1']),
  addressLine3: (ctx) => textEdge(ctx, ['', '   ', 'этаж 100']),
  addressLevel1: (ctx) => textEdge(ctx, ['', 'Неизвестный регион', 'область']),
  addressLevel3: (ctx) => textEdge(ctx, ['', 'Неизвестный район', 'округ']),
  country: (ctx) => textEdge(ctx, ['', 'XX', 'ZZZZ', '123']),
  countryName: (ctx) => textEdge(ctx, ['', 'Атлантида', 'Нигде']),
  telCountryCode: (ctx) => textEdge(ctx, ['', '+0', '000', '++7']),
  telNational: (ctx) => textEdge(ctx, ['', '0', '000000000000', 'abc']),
  telAreaCode: (ctx) => textEdge(ctx, ['', '000', 'abc', '12345']),
  telLocal: (ctx) => textEdge(ctx, ['', '0000000', 'abc-def', '12345678901234']),
  telLocalPrefix: (ctx) => textEdge(ctx, ['', '000', 'abc', '12345']),
  telLocalSuffix: (ctx) => textEdge(ctx, ['', '0000', 'abcd', '123456']),
  ccType: (ctx) => textEdge(ctx, ['', 'Неизвестная карта', 'Visa']),
  ccName: (ctx) => textEdge(ctx, ['', 'ИВАНОВ ИВАН', 'A B C']),
  ccGivenName: (ctx) => textEdge(ctx, ['', 'A', 'ИМЯ']),
  ccAdditionalName: (ctx) => textEdge(ctx, ['', 'B', 'ОТЧЕСТВО']),
  ccFamilyName: (ctx) => textEdge(ctx, ['', 'C', 'ФАМИЛИЯ']),
  ccNumber: (ctx) => textEdge(ctx, ['0000000000000000', '4111111111111112', '1234', 'abcd efgh ijkl mnop', '9999999999999999999']),
  ccExp: (ctx) => textEdge(ctx, ['00/00', '13/99', '01/20', 'mm/yy']),
  ccExpMonth: (ctx) => textEdge(ctx, ['00', '13', '0', 'abc']),
  ccExpYear: (ctx) => textEdge(ctx, ['0000', '1999', 'abcd']),
  ccCsc: (ctx) => textEdge(ctx, ['', '00', '12345', 'abc']),
  ccIssuer: (ctx) => textEdge(ctx, ['', 'Неизвестный банк', '<b>Bank</b>']),
  ccSupportPhone: (ctx) => textEdge(ctx, ['', '+0', 'abc', '8-800']),
  carMake: (ctx) => textEdge(ctx, ['', 'Неизвестная марка', '123']),
  carModel: (ctx) => textEdge(ctx, ['', 'Неизвестная модель', '<b>X</b>']),
  carYear: (ctx) => textEdge(ctx, ['0000', '1800', '2999', 'abcd']),
  vin: (ctx) => textEdge(ctx, ['', '00000000000000000', '1HGCM82633A004352', 'I' + 'O'.repeat(16), 'SHORT', '1HGCM82633A004353']),
  licensePlate: (ctx) => textEdge(ctx, ['', '000', 'A' + '0'.repeat(12), 'abc']),
  engineNumber: (ctx) => textEdge(ctx, ['', '0000000000', 'abcdefghij']),
  vehicleRegistration: (ctx) => textEdge(ctx, ['', '00 00 000000', 'abc']),
  vehicleTitle: (ctx) => textEdge(ctx, ['', '00 00 000000', 'abc']),
  insurancePolicy: (ctx) => textEdge(ctx, ['', '000', 'abc']),
  insuranceCompany: (ctx) => textEdge(ctx, ['', 'Неизвестная компания', '<b>Insurer</b>']),
  insuranceValidUntil: (ctx) => dateEdge(ctx.field),
  nextMaintenanceDate: (ctx) => dateEdge(ctx.field),
  driverLicense: (ctx) => textEdge(ctx, ['', '00 00 000000', 'abc']),
  ssn: (ctx) => textEdge(ctx, ['000-00-0000', '666-12-3456', '900-12-3456', '123-45-6789', 'abc']),
  iban: (ctx) => textEdge(ctx, ['', 'GB00NWBK60161331926819', '12345', 'GB82WEST12345698765432']),
  swift: (ctx) => textEdge(ctx, ['', 'SHORT', '12345678', 'TOOLONGSWIFTCODE']),
  bankAccount: (ctx) => textEdge(ctx, ['', '0000000000', 'abc']),
  usRouting: (ctx) => textEdge(ctx, ['', '000000000', '123456789', 'abcdefghi']),
  nationalInsurance: (ctx) => textEdge(ctx, ['', 'AB 12 34 56 C', '1234567890', 'abc']),
};

export function createEdgeGenerator(type: Exclude<DataType, 'choice'>): ValueGenerator {
  const build = EDGE_BUILDERS[type];
  return {
    id: `edge:${type}`,
    title: `Edge-cases: ${type}`,
    generate: (ctx) => {
      const values = build(ctx);
      if (values.length === 0) return '';
      return ctx.rng.pick(values);
    },
  };
}

export const EDGE_TYPES: readonly Exclude<DataType, 'choice'>[] = Object.keys(EDGE_BUILDERS) as Exclude<DataType, 'choice'>[];

export const EDGE_GENERATORS: readonly ValueGenerator[] = EDGE_TYPES.map(createEdgeGenerator);
